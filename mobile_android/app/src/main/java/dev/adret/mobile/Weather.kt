package dev.adret.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.view.Gravity
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.widget.doAfterTextChanged
import java.io.IOException
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume

private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val MIN = 60_000L

/**
 * The weather where this phone is, or in a city the user typed. The same service and rules as the desktop's
 * weather.cjs, asked by the phone itself, so each device shows its own place. Off until the user chooses one.
 */
object Weather {
    class City(val name: String, val area: String, val lat: Double, val lon: Double)

    private val http by lazy { OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(12, TimeUnit.SECONDS).build() }
    private fun prefs(c: Context) = c.getSharedPreferences("weather", Context.MODE_PRIVATE)
    private fun read(c: Context, key: String) = runCatching { JSONObject(prefs(c).getString(key, null) ?: "") }.getOrNull()
    private var failed = 0L

    /** Worded for the user, unlike what the network throws. */
    private class Said(message: String) : IOException(message)
    fun why(e: Throwable?): String = (e as? Said)?.message ?: "No connection"

    /** What was chosen and known, to go back to when the new place is not found. */
    fun kept(c: Context): Pair<String?, String?> = prefs(c).getString("place", null) to prefs(c).getString("now", null)
    fun back(c: Context, was: Pair<String?, String?>) = prefs(c).edit().putString("place", was.first).putString("now", was.second).apply()
    fun placed(c: Context) = read(c, "place")?.has("lat") == true

    /** "here", "city", "off", or empty while the user has not decided. */
    fun mode(c: Context): String = read(c, "place")?.optString("mode").orEmpty()
    fun city(c: Context): String = read(c, "place")?.optString("name").orEmpty()

    /** The last answer, unless it is more than three hours old. */
    fun now(c: Context): JSONObject? = read(c, "now")?.takeIf { System.currentTimeMillis() - it.optLong("at") < 180 * MIN }
    fun sky(c: Context): String = now(c)?.optString("sky").orEmpty()

    fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun choose(c: Context, mode: String, city: City? = null) {
        failed = 0
        val place = JSONObject().put("mode", mode)
        if (city != null) place.put("name", city.name).put("lat", tenth(city.lat)).put("lon", tenth(city.lon))
        prefs(c).edit().remove("now").putString("place", place.toString()).apply()
    }

    /** The code to go by: a trace of rain from a mostly open sky is a model's guess, not drizzle. `rate` is in millimetres an hour. Same rule as weather.cjs. */
    fun believed(code: Int, rate: Double, cloud: Int): Int {
        val rain = code in 51..65 || code in 80..82
        return if (!rain || cloud < 0 || !(rate < .4) || cloud >= 60) code else if (cloud < 20) 0 else if (cloud < 50) 1 else 2
    }

    /** WMO weather codes, https://open-meteo.com/en/docs */
    fun skyOf(code: Int): Pair<String, String> = when {
        code <= 0 -> "clear" to "Clear"
        code == 1 -> "clear" to "Mostly clear"
        code == 2 -> "partly" to "Partly cloudy"
        code == 3 -> "clouds" to "Overcast"
        code <= 48 -> "fog" to "Fog"
        code <= 57 -> "rain" to "Drizzle"
        code <= 61 -> "rain" to "Light rain"
        code <= 63 -> "rain" to "Rain"
        code <= 65 -> "rain" to "Heavy rain"
        code <= 67 -> "rain" to "Freezing rain"
        code <= 71 -> "snow" to "Light snow"
        code <= 73 -> "snow" to "Snow"
        code <= 75 -> "snow" to "Heavy snow"
        code <= 77 -> "snow" to "Snow grains"
        code <= 81 -> "rain" to "Showers"
        code <= 82 -> "rain" to "Heavy showers"
        code <= 86 -> "snow" to "Snow showers"
        else -> "thunder" to "Thunderstorm"
    }

    // About ten kilometres. The weather needs no more, so nothing more precise is kept or sent.
    private fun tenth(v: Double) = Math.round(v * 10) / 10.0

    private fun json(url: String): JSONObject = http.newCall(Request.Builder().url(url).header("User-Agent", "weather-client").build()).execute().use {
        if (!it.isSuccessful) throw Said("The weather service has no answer right now.")
        JSONObject(it.body?.string().orEmpty())
    }

    /** Asks at most twice an hour. Throws when there is nothing to show and says why. */
    suspend fun refresh(c: Context, force: Boolean = false): JSONObject? {
        val place = read(c, "place") ?: return null
        val mode = place.optString("mode")
        if (mode != "here" && mode != "city") return null
        val time = System.currentTimeMillis()
        val old = now(c)
        if (!force && (old != null && time - old.optLong("at") < 30 * MIN || time - failed < 5 * MIN)) return old
        try {
            if (mode == "here" && time - place.optLong("found") > 60 * MIN) {
                val at = here(c)
                if (at != null) { place.put("lat", tenth(at.latitude)).put("lon", tenth(at.longitude)).put("found", time); prefs(c).edit().putString("place", place.toString()).apply() }
                else if (!place.has("lat")) throw Said("This phone could not find where it is. Turn location on, or type your city.")
            }
            return withContext(Dispatchers.IO) {
                val at = "&latitude=${place.getDouble("lat")}&longitude=${place.getDouble("lon")}"
                val sky = json("https://api.open-meteo.com/v1/forecast?current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,precipitation,cloud_cover" +
                    "&hourly=temperature_2m,precipitation_probability,weather_code,precipitation,cloud_cover&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max&timezone=auto&timeformat=unixtime&forecast_days=2$at")
                val air = runCatching { json("https://air-quality-api.open-meteo.com/v1/air-quality?current=us_aqi$at") }.getOrNull()
                shape(sky, air, time)
            }.also { prefs(c).edit().putString("now", it.toString()).apply(); failed = 0 }
        } catch (e: Exception) { failed = time; if (old != null) return old; throw e }
    }

    fun shape(r: JSONObject, air: JSONObject?, time: Long): JSONObject {
        val now = r.getJSONObject("current"); val day = r.getJSONObject("daily"); val hour = r.getJSONObject("hourly")
        val times = hour.getJSONArray("time")
        val from = (0 until times.length()).firstOrNull { times.getLong(it) * 1000 > time - 30 * MIN } ?: 0
        val (sky, text) = skyOf(believed(now.getInt("weather_code"), now.optDouble("precipitation") * 3600 / now.optInt("interval", 900), now.optInt("cloud_cover", -1)))
        fun first(key: String) = day.getJSONArray(key).optDouble(0)
        return JSONObject().put("at", time).put("offset", r.optInt("utc_offset_seconds")).put("sky", sky).put("text", text).put("night", now.optInt("is_day", 1) == 0)
            .put("temp", now.getDouble("temperature_2m")).put("feels", now.getDouble("apparent_temperature")).put("humidity", now.optInt("relative_humidity_2m")).put("wind", now.optDouble("wind_speed_10m", 0.0))
            .put("high", first("temperature_2m_max")).put("low", first("temperature_2m_min")).put("uv", first("uv_index_max"))
            .put("rise", day.getJSONArray("sunrise").getLong(0) * 1000).put("set", day.getJSONArray("sunset").getLong(0) * 1000)
            .put("air", air?.optJSONObject("current")?.optInt("us_aqi", -1) ?: -1)
            .put("hours", JSONArray((from until minOf(times.length(), from + 8)).map { i ->
                JSONObject().put("at", times.getLong(i) * 1000).put("temp", hour.getJSONArray("temperature_2m").getDouble(i)).put("rain", hour.getJSONArray("precipitation_probability").optInt(i)).put("sky", skyOf(believed(hour.getJSONArray("weather_code").getInt(i), hour.optJSONArray("precipitation")?.optDouble(i) ?: Double.NaN, hour.optJSONArray("cloud_cover")?.optInt(i, -1) ?: -1)).first)
            }))
    }

    @SuppressLint("MissingPermission")
    private suspend fun here(c: Context): Location? {
        if (!allowed(c)) return null
        val places = c.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val ways = places.getProviders(true)
        ways.mapNotNull { runCatching { places.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time }
            ?.takeIf { System.currentTimeMillis() - it.time < 180 * MIN }?.let { return it }
        val way = listOf("fused", LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER).firstOrNull { it in ways } ?: return null
        return withTimeoutOrNull(15_000) {
            suspendCancellableCoroutine { next ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val stop = CancellationSignal()
                    next.invokeOnCancellation { stop.cancel() }
                    places.getCurrentLocation(way, stop, c.mainExecutor) { if (next.isActive) next.resume(it) }
                } else @Suppress("DEPRECATION") places.requestSingleUpdate(way, { if (next.isActive) next.resume(it) }, c.mainLooper)
            }
        }
    }

    suspend fun find(name: String): List<City> = withContext(Dispatchers.IO) {
        val found = json("https://geocoding-api.open-meteo.com/v1/search?count=5&name=" + URLEncoder.encode(name.trim().take(60), "UTF-8")).optJSONArray("results") ?: return@withContext emptyList()
        List(found.length()) { i -> found.getJSONObject(i).let { o -> City(o.getString("name"), listOf(o.optString("admin1"), o.optString("country")).filter { it.isNotEmpty() && it != o.getString("name") }.joinToString(", "), o.getDouble("latitude"), o.getDouble("longitude")) } }
    }

    private val warm = Regex("^(America/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Indiana|Kentucky|Menominee|North_Dakota)|Pacific/Honolulu)")
    fun degrees(c: Double) = (if (warm.containsMatchIn(TimeZone.getDefault().id)) c * 1.8 + 32 else c).roundToInt().toString() + "°"
    fun clock(at: Long, zone: ZoneId = ZoneId.systemDefault()): String = Instant.ofEpochMilli(at).atZone(zone).format(DateTimeFormatter.ofPattern("HH:mm"))
    /** The sun rises by the clock of the city, not by the one of a phone far away. */
    fun zone(now: JSONObject): ZoneId = if (now.has("offset")) ZoneOffset.ofTotalSeconds(now.getInt("offset")) else ZoneId.systemDefault()
    fun air(n: Int) = when { n <= 50 -> "Good"; n <= 100 -> "Fair"; n <= 150 -> "Poor for some"; n <= 200 -> "Unhealthy"; n <= 300 -> "Very unhealthy"; else -> "Hazardous" }
    fun icon(sky: String, night: Boolean) = when (sky) {
        "clear" -> if (night) R.drawable.ic_sky_clear_night else R.drawable.ic_sky_clear
        "partly" -> if (night) R.drawable.ic_sky_partly_night else R.drawable.ic_sky_partly
        "fog" -> R.drawable.ic_sky_fog
        "rain" -> R.drawable.ic_sky_rain
        "snow" -> R.drawable.ic_sky_snow
        "thunder" -> R.drawable.ic_sky_thunder
        else -> R.drawable.ic_sky_clouds
    }

    /** The one thing worth knowing about the next hours: rain on the way, or when it stops. */
    fun soon(now: JSONObject): String {
        val hours = now.getJSONArray("hours").let { a -> List(a.length()) { a.getJSONObject(it) } }.drop(1)
        // Between the two, neither is promised.
        val falls = setOf("rain", "thunder", "snow"); val raining = now.optString("sky") in falls
        val next = hours.firstOrNull { if (raining) it.optInt("rain") < 40 && it.optString("sky") !in falls else it.optInt("rain") >= 50 && it.optString("sky") in falls } ?: return if (raining) "Lasts the next few hours" else ""
        return (if (raining) "Drier from " else "Rain likely from ") + clock(next.getLong("at"), zone(now))
    }
}

/** The sky now, on the Today picture. Tap it for the next hours. */
@SuppressLint("ViewConstructor")
class WeatherChip(private val a: MainActivity, private val changed: () -> Unit) : LinearLayout(a) {
    private val icon = ImageView(a)
    private val text: TextView = a.label("", 14f, Color.WHITE, true)

    init {
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = a.dp(48)
        addView(LinearLayout(a).apply {
            gravity = Gravity.CENTER_VERTICAL
            background = a.rounded(0xB80C173A.toInt(), a.dp(11), Color.TRANSPARENT)
            setPadding(a.dp(9), a.dp(5), a.dp(12), a.dp(5))
            addView(icon, LayoutParams(a.dp(20), a.dp(20)).also { it.marginEnd = a.dp(7) })
            addView(text)
        })
        role()
        setOnClickListener { a.hapticTap(this); a.openWeather { draw(); changed() } }
        draw()
    }

    fun draw() {
        val now = Weather.now(a)
        visibility = if (Weather.mode(a) == "off") GONE else VISIBLE
        icon.setImageResource(if (now == null) R.drawable.ic_sky_partly else Weather.icon(now.optString("sky"), now.optBoolean("night")))
        text.text = if (now == null) "Weather" else Weather.degrees(now.optDouble("temp")) + " " + now.optString("text")
        contentDescription = if (now == null) "Weather" else "Weather: ${text.text}"
    }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); freshen() }
    override fun onWindowVisibilityChanged(visibility: Int) { super.onWindowVisibilityChanged(visibility); if (visibility == VISIBLE) freshen() }
    private fun freshen() { a.scope.launch { runCatching { Weather.refresh(a) }; draw(); changed() } }
}

internal fun MainActivity.openWeather(changed: () -> Unit) {
    val sheet = openSheet("Weather") { changed() }
    var asking: Job? = null

    fun ask(mode: String, city: Weather.City?, note: TextView, shown: () -> Unit) {
        val was = Weather.kept(this)
        Weather.choose(this, mode, city)
        note.text = "Looking…"
        scope.launch {
            runCatching { Weather.refresh(this@openWeather, true) }
                .onSuccess { shown() }
                // A place that was found stays, even when only its weather is missing.
                .onFailure { if (!Weather.placed(this@openWeather)) Weather.back(this@openWeather, was); note.text = Weather.why(it) }
            changed()
        }
    }
    lateinit var draw: (Boolean) -> Unit
    var turn = 0
    /** A place is chosen, but its last weather is too old to show. */
    fun look() {
        val mine = turn
        sheet.head.addView(label(Weather.city(this).ifEmpty { "Weather" }, 20f, textColor, true).apply { setPadding(0, 0, 0, dp(12)) })
        val line = label("Looking…", 14.5f, muted, false).apply { setPadding(0, dp(12), 0, dp(12)) }
        sheet.body.addView(line)
        sheet.body.addView(linkText("Change") { draw(true) })
        scope.launch {
            val problem = runCatching { Weather.refresh(this@openWeather, true) }.exceptionOrNull()
            changed()
            if (mine != turn) return@launch
            if (Weather.now(this@openWeather) != null) draw(false) else { sheet.body.removeView(line); sheet.body.addView(awayRow(Weather.why(problem)) { draw(false) }.apply { background = rounded(panel2, dp(16), Color.TRANSPARENT) }, 0) }
        }
    }
    fun pick() {
        sheet.head.addView(label("Weather", 20f, textColor, true).apply { setPadding(0, 0, 0, dp(12)) })
        val note = label("", 13.5f, muted, false).apply { setPadding(0, dp(8), 0, 0) }
        val found = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        sheet.body.addView(wideButton("Use this phone’s location") {
            fun go() = ask("here", null, note) { draw(false) }
            if (Weather.allowed(this)) go()
            else activityResultRegistry.register("weather-place", ActivityResultContracts.RequestPermission()) { yes -> if (yes) go() else note.text = "Without location, type your city." }.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
        })
        sheet.body.addView(space(10))
        sheet.body.addView(input("Or type a city").apply {
            setSingleLine()
            doAfterTextChanged { typed ->
                asking?.cancel()
                note.text = ""
                val name = typed?.toString()?.trim().orEmpty()
                if (name.length < 3) { found.removeAllViews(); return@doAfterTextChanged }
                asking = scope.launch {
                    delay(350)
                    val cities = runCatching { Weather.find(name) }.getOrElse { note.text = "No connection"; return@launch }
                    found.removeAllViews()
                    if (cities.isEmpty()) note.text = "No city with that name"
                    cities.forEach { city ->
                        found.addView(LinearLayout(context).apply {
                            orientation = LinearLayout.VERTICAL
                            gravity = Gravity.CENTER_VERTICAL
                            minimumHeight = dp(54)
                            addView(label(city.name, 15.5f, textColor, true))
                            addView(label(city.area, 13f, muted, false))
                            oneVoice(this); role()
                            setOnClickListener { hapticTap(this); ask("city", city, note) { draw(false) } }
                        })
                    }
                }
            }
        })
        sheet.body.addView(found)
        sheet.body.addView(note)
        if (Weather.mode(this) != "off") sheet.body.addView(linkText(if (Weather.mode(this).isEmpty()) "No thanks" else "Turn off") { Weather.choose(this, "off"); sheet.close() }.apply { setPadding(0, dp(14), 0, dp(14)) })
    }
    // The moon is drawn for the dark picture on Today; on a white sheet it would hardly show.
    fun picture(sky: String, night: Boolean) = ImageView(this).apply { setImageResource(Weather.icon(sky, night)); if (paper && night && sky == "clear") setColorFilter(0xFF6673C4.toInt()) }
    fun show(now: JSONObject) {
        val night = now.optBoolean("night")
        sheet.body.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(14))
            addView(picture(now.optString("sky"), night), LinearLayout.LayoutParams(dp(54), dp(54)).also { it.marginEnd = dp(14) })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(Weather.degrees(now.optDouble("temp")), 32f, textColor, true).apply { includeFontPadding = false })
                addView(label(now.optString("text"), 14f, muted, false))
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(label(listOf(Weather.city(context), "Feels " + Weather.degrees(now.optDouble("feels")), Weather.degrees(now.optDouble("low")) + " to " + Weather.degrees(now.optDouble("high"))).filter { it.isNotEmpty() }.joinToString("\n"), 14f, muted, false).apply { gravity = Gravity.END; setLineSpacing(dp(3).toFloat(), 1f) })
            oneVoice(this)
        })
        sheet.body.addView(LinearLayout(this).apply {
            background = rounded(panel2, dp(16), Color.TRANSPARENT)
            setPadding(dp(6), dp(12), dp(6), dp(10))
            val hours = now.getJSONArray("hours"); val wet = (0 until minOf(6, hours.length())).any { hours.getJSONObject(it).optInt("rain") >= 20 }
            fun TextView.middle() = apply { gravity = Gravity.CENTER; maxLines = 1 }.fits(1.2f)
            for (i in 0 until minOf(6, hours.length())) hours.getJSONObject(i).let { h ->
                val at = h.getLong("at")
                addView(LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER_HORIZONTAL
                    addView(label(if (i == 0) "Now" else Weather.clock(at, Weather.zone(now)), 13f, muted, false).middle())
                    addView(picture(h.optString("sky"), at < now.getLong("rise") || at > now.getLong("set")), LinearLayout.LayoutParams(dp(26), dp(26)).also { it.topMargin = dp(5); it.bottomMargin = dp(5) })
                    addView(label(Weather.degrees(h.optDouble("temp")), 14.5f, textColor, true).middle())
                    if (wet) addView(label(if (h.optInt("rain") >= 20) "${h.optInt("rain")}%" else "", 13f, accent, false).middle())
                    oneVoice(this)
                }, LinearLayout.LayoutParams(0, WRAP, 1f))
            }
        })
        Weather.soon(now).takeIf { it.isNotEmpty() }?.let { sheet.body.addView(label(it, 14.5f, textColor, false).apply { setPadding(0, dp(14), 0, 0) }) }
        sheet.body.addView(space(8))
        listOfNotNull("Sunrise" to Weather.clock(now.getLong("rise"), Weather.zone(now)), "Sunset" to Weather.clock(now.getLong("set"), Weather.zone(now)),
            now.optInt("air", -1).takeIf { it >= 0 }?.let { "Air" to "${Weather.air(it)}, $it" }, "Humidity" to "${now.optInt("humidity")}%",
            "Wind" to "${now.optDouble("wind").roundToInt()} km/h", "UV" to "${now.optDouble("uv").roundToInt()}").chunked(2).forEach { pair ->
            sheet.body.addView(LinearLayout(this).apply {
                setPadding(0, dp(7), 0, dp(7))
                pair.forEachIndexed { i, (name, value) ->
                    addView(LinearLayout(context).apply {
                        addView(label(name, 14f, muted, false).apply { setPadding(0, 0, dp(8), 0) })
                        addView(label(value, 14f, textColor, true).apply { gravity = Gravity.END }, LinearLayout.LayoutParams(0, WRAP, 1f))
                        oneVoice(this)
                    }, LinearLayout.LayoutParams(0, WRAP, 1f).also { if (i > 0) it.marginStart = dp(24) })
                }
            })
        }
        sheet.body.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(linkText("Weather data by Open-Meteo.com", muted) { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://open-meteo.com/"))) }.apply { textSize = 13f; setPadding(0, dp(14), 0, dp(14)) }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(linkText("Change") { draw(true) }.apply { setPadding(dp(14), dp(14), 0, dp(14)) })
        })
    }
    draw = { choose ->
        turn++
        sheet.head.removeAllViews(); sheet.body.removeAllViews()
        val now = Weather.now(this)
        if (choose || Weather.mode(this).let { it.isEmpty() || it == "off" }) pick() else if (now != null) show(now) else look()
        changed()
    }
    draw(false)
    sheet.show()
}
