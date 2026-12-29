package dev.adret.mobile

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.animation.DecelerateInterpolator
import androidx.core.graphics.PathParser
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** The landscapes, shared with the desktop (assets/scenes.json, written by tools/export-scenes.mjs), and which one to show. */
object Scenes {
    class Layer(val color: String, val path: Path, val alpha: Float, val line: Float, val at: Float, val `when`: String, val soft: Float, val move: String?, val delay: Float, midX: Float?, midY: Float?) {
        val bounds = RectF().also { @Suppress("DEPRECATION") path.computeBounds(it, true) }
        val midX = midX ?: bounds.centerX()
        val midY = midY ?: bounds.centerY()
        private var light: Shader? = null
        private var lightOf = 0
        /** Light that fades out from the middle. */
        fun glow(color: Int): Shader = light?.takeIf { lightOf == color } ?: RadialGradient(this.midX, this.midY, soft, color, color and 0xFFFFFF, Shader.TileMode.CLAMP).also { light = it; lightOf = color }
    }
    class Mover(val from: FloatArray, val to: FloatArray, val move: String?, val layers: List<Layer>)
    class Scene(val key: String, val name: String, val night: Boolean, val noMoon: Boolean, val weather: String, val parts: List<Any>)

    private var data: JSONObject? = null
    private val built = HashMap<String, Scene>()
    private val shades = HashMap<String, Int>()

    private fun root(c: Context): JSONObject = data ?: JSONObject(c.assets.open("scenes.json").bufferedReader().use { it.readText() }).also { data = it }
    private fun JSONArray.strings() = List(length()) { getString(it) }
    private fun JSONArray.floats() = FloatArray(length()) { getDouble(it).toFloat() }

    fun everyday(c: Context) = root(c).getJSONArray("everyday").strings() + "plain"
    fun festive(c: Context) = root(c).getJSONArray("festive").strings()

    fun get(c: Context, key: String): Scene = built.getOrPut(key) {
        val list = root(c).getJSONArray("scenes")
        val o = (0 until list.length()).map { list.getJSONObject(it) }.let { all -> all.firstOrNull { it.getString("key") == key } ?: all.first() }
        val rows = o.getJSONArray("layers")
        Scene(key, o.getString("name"), o.optInt("night") == 1, o.optInt("noMoon") == 1, o.optString("weather"), List(rows.length()) { i ->
            rows.optJSONArray(i)?.let(::layer) ?: rows.getJSONObject(i).let { m ->
                val inner = m.getJSONArray("layers")
                Mover(m.getJSONArray("from").floats(), m.getJSONArray("to").floats(), m.optJSONArray("move")?.getString(0), List(inner.length()) { layer(inner.getJSONArray(it)) })
            }
        })
    }

    private fun layer(row: JSONArray): Layer {
        val o = row.optJSONObject(2) ?: JSONObject()
        val move = o.optJSONArray("move")
        val mid = o.optJSONArray("mid")?.floats()
        val path = PathParser.createPathFromPathData(row.getString(1)) ?: Path()
        if (o.optInt("e") == 1) path.fillType = Path.FillType.EVEN_ODD
        return Layer(row.getString(0), path, o.optDouble("o", 1.0).toFloat(), o.optDouble("s", 0.0).toFloat(), o.optDouble("at", -1.0).toFloat(),
            o.optString("when"), o.optDouble("soft", 0.0).toFloat(), move?.optString(0), move?.optDouble(1, 0.0)?.toFloat() ?: 0f, mid?.get(0), mid?.get(1))
    }

    fun color(c: Context, name: String, phase: String): Int = shades.getOrPut("$name $phase") {
        Color.parseColor(if (name.startsWith("#")) name else root(c).getJSONObject("colors").getJSONObject(name).getString(phase))
    }
    fun dim(c: Context) = color(c, root(c).getString("dim"), "")
    fun sky(c: Context, phase: String) = root(c).getJSONObject("skies").getJSONArray(phase).strings().map(Color::parseColor).toIntArray()

    // The choice made on this phone.
    private fun prefs(c: Context) = c.getSharedPreferences("scenery", Context.MODE_PRIVATE)
    fun one(c: Context): String? = prefs(c).getString("one", null)
    fun setOne(c: Context, key: String?) = prefs(c).edit().putString("one", key).apply()
    fun flag(c: Context, key: String) = prefs(c).getBoolean(key, true)
    fun setFlag(c: Context, key: String, on: Boolean) = prefs(c).edit().putBoolean(key, on).apply()

    class Day(val name: String, val date: String, val scene: String)
    fun own(c: Context): List<Day> = runCatching { JSONArray(prefs(c).getString("own", "[]")).let { a -> List(a.length()) { i -> a.getJSONObject(i).let { Day(it.getString("name"), it.getString("date"), it.getString("scene")) } } } }.getOrDefault(emptyList())
    fun setOwn(c: Context, days: List<Day>) = prefs(c).edit().putString("own", JSONArray(days.map { JSONObject().put("name", it.name).put("date", it.date).put("scene", it.scene) }).toString()).apply()

    /** The occasion on this date as name and scene. Your own days come first. */
    fun occasion(c: Context, date: LocalDate): Pair<String, String>? {
        val md = date.toString().substring(5)
        own(c).firstOrNull { it.date == md }?.let { return it.name to it.scene }
        if (!flag(c, "occasions")) return null
        val moving = root(c).getJSONArray("moving")
        for (i in 0 until moving.length()) moving.getJSONArray(i).let { if (it.getString(0) == date.toString()) return it.getString(2) to it.getString(1) }
        val fixed = root(c).getJSONArray("fixed")
        for (i in 0 until fixed.length()) fixed.getJSONArray(i).let { if (it.getString(0) == md) return it.getString(2) to it.getString(1) }
        return null
    }

    /** Same picks as the desktop's sceneFor. */
    fun pick(c: Context, date: LocalDate, turn: Int = 0, task: String? = null): String {
        if (task != null && flag(c, "tasks")) {
            if (task == "rest") return "island"
            root(c).getJSONObject("tasks").optString(task).takeIf { it.isNotEmpty() }?.let { return it }
        }
        occasion(c, date)?.let { return it.second }
        return one(c) ?: automatic(c, date, turn)
    }

    /** What is known about today: "date", "contest", "due", "classes", "off" and "focus", as the desktop writes them. */
    fun know(c: Context, facts: JSONObject) = prefs(c).edit().putString("day", facts.toString()).apply()
    private fun known(c: Context, date: LocalDate): JSONObject =
        runCatching { JSONObject(prefs(c).getString("day", null) ?: "{}") }.getOrDefault(JSONObject()).let { if (it.optString("date") == date.toString()) it else JSONObject() }

    /** Same picks as the desktop's smartScene. */
    fun automatic(c: Context, date: LocalDate, turn: Int = 0): String {
        val smart = root(c).getJSONObject("smart")
        val day = known(c, date)
        // The first due task that has a picture of its own kind.
        val due = day.optJSONArray("due")?.let { titles -> (0 until titles.length()).firstNotNullOfOrNull { i ->
            smart.getJSONObject("due").optJSONArray(root(c).getJSONObject("tasks").optString(Kinds.of(titles.optString(i)).orEmpty()))
        } }
        val list = when {
            day.optBoolean("contest") -> smart.getJSONArray("contest")
            due != null -> due
            day.optInt("classes") >= 4 -> smart.getJSONArray("classes")
            day.optBoolean("off") -> smart.getJSONArray("off")
            day.optInt("focus") >= 240 -> smart.getJSONArray("calm")
            else -> smart.getJSONArray("seasons").getJSONArray((date.monthValue - 1) / 2)
        }
        return list.getString(((date.toEpochDay() + turn) % list.length()).toInt())
    }

    /** The real sky when the weather is on, else clear on most days. Same picks as the desktop's weatherFor. */
    fun weather(c: Context, date: LocalDate, scene: Scene): String = when {
        scene.weather == "none" && scene.key != "plain" -> ""
        scene.weather.isNotEmpty() && scene.weather != "none" -> scene.weather
        Weather.now(c) != null -> Weather.sky(c).takeIf { it != "clear" && it != "partly" }.orEmpty()
        scene.key == "plain" -> ""
        scene.key in festive(c) -> ""
        else -> (date.toEpochDay() * 7919 % 100).let {
            val wet = if (date.monthValue in 6..9) 45 else 10
            if (it < wet) "rain" else if (it < wet + if (date.monthValue in 2..4) 25 else 6) "petals" else ""
        }
    }

    /** Share of the moon that is lit, and whether it is growing. */
    fun moonOn(date: LocalDate): Pair<Double, Boolean> {
        val age = ((date.toEpochDay() + .75 - 10962.76) % 29.530588 + 29.530588) % 29.530588
        return (1 - cos(2 * PI * age / 29.530588)) / 2 to (age < 14.77)
    }

    /** The lit part of the moon around 0,0. A new moon is drawn as the thinnest crescent. */
    fun moon(date: LocalDate, r: Float): Path {
        val (now, growing) = moonOn(date)
        val lit = max(.07, now)
        val x = (abs(1 - 2 * lit) * r).toFloat()
        val half = Path().apply { addArc(RectF(-r, -r, r, r), -90f, if (growing) 180f else -180f); close() }
        val oval = Path().apply { addOval(RectF(-x, -r, x, r), Path.Direction.CW) }
        half.op(oval, if (lit < .5) Path.Op.DIFFERENCE else Path.Op.UNION)
        return half
    }
}

/** A living landscape. The sky follows the clock and the picture moves along with progress. */
class DayScene(context: Context, private val radius: Int = 18, private val shade: Boolean = true) : View(context) {
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val clip = Path()
    private val stars = java.util.Random(7).let { r -> List(26) { floatArrayOf(r.nextFloat(), r.nextFloat() * .72f, if (it % 3 == 0) 1.3f else .8f) } }
    private val drops = java.util.Random(3).let { r -> List(26) { floatArrayOf(r.nextFloat(), r.nextFloat(), .6f + r.nextFloat() * .5f) } }
    private var share = 0f
    private var restAt = SystemClock.uptimeMillis() + 20_000
    private var fade = 1f
    private var peek: String? = null

    /** Which kind of block is running, "rest" for a break. */
    var task: String? = null
    var turn = 0
    /** Fixed picture and hour, for previews and the welcome. */
    var scene: String? = null
        set(value) { if (field != value) { field = value; if (isAttachedToWindow && Motion.on) fadeIn() else invalidate() } }
    var hour: Float? = null
        set(value) { field = value; invalidate() }
    var lively = true
    /** Room under the ground, in dp, for something that overlaps the picture. */
    var lift = 0

    val shown: String get() = peek ?: scene ?: Scenes.pick(context, LocalDate.now(), turn, task)

    private fun fadeIn() = ValueAnimator.ofFloat(.15f, 1f).run { duration = 420; addUpdateListener { fade = it.animatedValue as Float; invalidate() }; start() }

    /** Share of today's points goal or of the timer, 0 to 1. */
    fun climbTo(to: Float, animate: Boolean = true) {
        val end = to.coerceIn(0f, 1f)
        if (end == share) return
        if (!animate || !Motion.on) { share = end; invalidate(); return }
        ValueAnimator.ofFloat(share, end).apply {
            duration = 900
            interpolator = DecelerateInterpolator()
            addUpdateListener { share = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    /** Two taps look through the other pictures, a long press opens the picker. */
    fun playful(openPicker: () -> Unit) {
        val taps = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean { wake(); return true }
            override fun onDoubleTap(e: MotionEvent): Boolean {
                val all = Scenes.everyday(context) + Scenes.festive(context)
                peek = all[(all.indexOf(shown) + 1) % all.size]
                performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP)
                fadeIn(); return true
            }
            override fun onLongPress(e: MotionEvent) { performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS); openPicker() }
        })
        @Suppress("ClickableViewAccessibility")
        setOnTouchListener { _, e -> taps.onTouchEvent(e) }
    }

    // Moves for a while after it comes on screen, then rests, so it costs no battery.
    fun wake() { restAt = SystemClock.uptimeMillis() + 20_000; invalidate() }
    override fun onWindowVisibilityChanged(visibility: Int) { super.onWindowVisibilityChanged(visibility); if (visibility == VISIBLE) wake() }

    // Takes the size of what it sits behind and never asks for more.
    override fun onMeasure(w: Int, h: Int) = setMeasuredDimension(getDefaultSize(0, w), if (MeasureSpec.getMode(h) == MeasureSpec.EXACTLY) MeasureSpec.getSize(h) else 0)

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w == 0f || h == 0f) return
        val today = LocalDate.now()
        val s = Scenes.get(context, shown)
        val outdoors = Weather.now(context)
        // By the clock of the place whose weather is shown, so the picture is dark when it is night there.
        val zone = outdoors?.let { Weather.zone(it) } ?: java.time.ZoneId.systemDefault()
        val hr = hour ?: LocalTime.now(zone).let { it.hour + it.minute / 60f }
        // The real sunrise and sunset when they are known. Near the poles the usual hours are kept.
        val sun = outdoors?.let { hourOf(it.optLong("rise"), zone) to hourOf(it.optLong("set"), zone) }?.takeIf { (up, down) -> down - up > 4 && up > 1.5f && down < 23 }
        val first = sun?.first?.minus(.75f) ?: 5f
        val last = sun?.second?.plus(.75f) ?: 20f
        val real = when { hr < first || hr >= last -> "night"; hr < (sun?.first?.plus(1.25f) ?: 8f) -> "dawn"; hr < (sun?.second?.minus(1.25f) ?: 17f) -> "day"; else -> "dusk" }
        val phase = if (s.night) "night" else real
        val way = if (s.night && real != "night") .55f else if (real == "night") ((hr - last + 24) % 24) / (24 - last + first) else (hr - first) / (last - first)
        val moving = lively && Motion.on && isShown && SystemClock.uptimeMillis() < restAt
        val t = if (lively && Motion.on) SystemClock.uptimeMillis() % 3_600_000 / 1000f else 2.2f

        canvas.save()
        if (radius > 0) { clip.reset(); clip.addRoundRect(0f, 0f, w, h, radius * d, radius * d, Path.Direction.CW); canvas.clipPath(clip) }
        val sky = Scenes.sky(context, phase)
        paint.style = Paint.Style.FILL
        paint.shader = LinearGradient(0f, 0f, 0f, h, sky, floatArrayOf(0f, .62f, 1f), Shader.TileMode.CLAMP)
        paint.alpha = 255
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null

        // The drawing: 150 units high on the ground, right edge near 1000, as much sky as fits. Small ones come closer.
        val small = w < 170 * d
        val unit = max(w / if (small) 330f else 430f, h / 480f)
        val right = if (s.key == "desk") 1022f else if (small) 1000f else if (w / unit < 400) 960f else 1000f
        // Rain, clouds and fog hide the sun, the moon and the stars.
        val outside = if (scene == null && peek == null) Scenes.weather(context, today, s) else ""
        val rain = outside in setOf("rain", "thunder", "clouds", "fog")
        if (rain) {
            set(if (phase == "night") 0xFF141D38.toInt() else if (outside == "fog") 0xFF8A97B1.toInt() else 0xFF4A5875.toInt(), when (outside) { "thunder" -> .76f; "rain" -> .6f; else -> .42f })
            canvas.drawRect(0f, 0f, w, h, paint)
        }
        if (phase == "night" && !rain) stars.forEachIndexed { i, p ->
            set(Color.WHITE, .45f + .4f * sin(t * 1.7f + i))
            canvas.drawCircle(p[0] * w, p[1] * h, p[2] * d, paint)
        }
        val sunX = w * (.42f + way * .5f)
        val sunY = h * (.44f - sin(way * PI).toFloat() * .24f)
        val size = min(14 * d, h * .09f)
        if (phase != "night" || rain) {
            if (!rain) { halo(canvas, sunX, sunY, size * 3f, 0xFFFFD98A.toInt(), .6f); set(0xFFFFD27A.toInt(), 1f); canvas.drawCircle(sunX, sunY, size, paint) }
            val gray = if (!rain) Color.WHITE else if (phase == "night") 0xFF33405F.toInt() else 0xFFAEBCD6.toInt()
            val apart = (s.key.hashCode() and 15) / 100f
            cloud(canvas, w * (.44f + apart) + drift(t), h * .24f, h * .0065f, .5f, gray)
            cloud(canvas, w * (.92f - apart / 2) - drift(t), h * .13f, h * .0048f, .36f, gray)
            if (rain) cloud(canvas, w * .7f + drift(t), h * .10f, h * .008f, .55f, gray)
        } else if (!s.noMoon) {
            halo(canvas, sunX, sunY, size * 3.2f, 0xFFDFE7FF.toInt(), .08f + .26f * Scenes.moonOn(today).first.toFloat())
            canvas.save(); canvas.translate(sunX, sunY); canvas.rotate(-18f)
            set(0xFF8B9ACB.toInt(), .75f); canvas.drawCircle(0f, 0f, size, paint)
            set(0xFFE8EDFF.toInt(), 1f); canvas.drawPath(Scenes.moon(today, size), paint)
            canvas.restore()
        }

        val layered = if (fade < 1f) canvas.saveLayerAlpha(0f, 0f, w, h, (fade * 255).toInt()) else -1
        canvas.save()
        if (lift > 0) { set(Scenes.color(context, s.parts.filterIsInstance<Scenes.Layer>().last { it.line == 0f }.color, phase), 1f); canvas.drawRect(0f, h - lift * d - 1, w, h, paint) }
        canvas.translate(w - right * unit, h - 150 * unit - lift * d)
        canvas.scale(unit, unit)
        s.parts.forEach { part ->
            if (part is Scenes.Layer) draw(canvas, part, phase, rain, t) else if (part is Scenes.Mover) {
                canvas.save()
                canvas.translate(part.from[0] + (part.to[0] - part.from[0]) * share, part.from[1] + (part.to[1] - part.from[1]) * share)
                if (part.move == "bob") canvas.translate(0f, bob(t))
                part.layers.forEach { draw(canvas, it, phase, rain, t) }
                canvas.restore()
            }
        }
        canvas.restore()
        if (layered != -1) canvas.restoreToCount(layered)
        weather(canvas, outside, w, h, t)
        if (shade) {
            paint.alpha = 255
            paint.shader = LinearGradient(0f, 0f, w * .7f, 0f, 0x990A1230.toInt(), 0x000A1230, Shader.TileMode.CLAMP)
            canvas.drawRect(0f, 0f, w, h, paint)
            paint.shader = null
        }
        canvas.restore()
        if (moving) postInvalidateDelayed(33)
    }

    private fun set(color: Int, alpha: Float) { paint.style = Paint.Style.FILL; paint.color = color; paint.alpha = (Color.alpha(color) * alpha.coerceIn(0f, 1f)).toInt() }
    private fun wave(t: Float, every: Float, delay: Float) = (1 - cos(2 * PI * ((t / every + delay) % 1f)).toFloat()) / 2
    private fun bob(t: Float, delay: Float = 0f) = -3f * wave(t, 4.5f, delay)
    private fun drift(t: Float) = sin(t / 9f) * 9 * d

    private fun draw(c: Canvas, l: Scenes.Layer, phase: String, rain: Boolean, t: Float) {
        if (when (l.`when`) { "dark" -> phase == "day"; "night" -> phase != "night"; "day" -> phase != "day" || rain; else -> false }) return
        val lit = l.at < 0 || share >= l.at
        val glow = l.alpha < 1f || l.line > 0 || l.move == "burst" || l.move == "flick"
        if (!lit && glow) return
        var alpha = if (lit) l.alpha else .16f
        val moved = l.move != null
        if (moved) {
            c.save()
            when (l.move) {
                "bob" -> c.translate(0f, bob(t, l.delay))
                "wave" -> { c.translate(l.bounds.left, l.midY); c.skew(0f, -.14f * wave(t, 1.8f, l.delay)); c.translate(-l.bounds.left, -l.midY) }
                "flick" -> { val k = wave(t, 1.1f, l.delay); c.scale(1f - .07f * k, .95f + .13f * k, l.midX, l.bounds.bottom) }
                "turn" -> c.rotate((t / 14f + l.delay) % 1f * 360f, l.midX, l.midY)
                "sway" -> c.rotate(3f * wave(t, 6f, l.delay) - 1.4f, l.midX, l.midY)
                "beam" -> { val k = wave(t, 9f, 0f); c.rotate(-9f * k, l.midX, l.midY); alpha *= 1f - .45f * k }
                "star" -> alpha *= .35f + .65f * wave(t, 3.6f, l.delay)
                "steam" -> { val k = (t / 2.6f + l.delay) % 1f; c.translate(4 - 34 * k, 2 - 14 * k); val z = .6f + .65f * k; c.scale(z, z, l.midX, l.midY); alpha *= 1 - k }
                "burst" -> {
                    val k = (t / 3f + l.delay) % 1f
                    val z = if (k < .55f) .15f + .85f * (1 - (1 - k / .55f) * (1 - k / .55f)) else 1f + .1f * (k - .55f)
                    alpha *= if (k < .14f) k / .14f else if (k < .55f) 1f else 1 - (k - .55f) / .45f
                    c.scale(z, z, l.midX, l.midY)
                }
            }
        }
        val color = if (lit) Scenes.color(context, l.color, phase) else Scenes.dim(context)
        set(color, alpha)
        if (l.soft > 0) paint.shader = l.glow(color)
        if (l.line > 0) { paint.style = Paint.Style.STROKE; paint.strokeWidth = l.line; paint.strokeCap = Paint.Cap.ROUND }
        c.drawPath(l.path, paint)
        paint.shader = null
        if (moved) c.restore()
    }

    private fun hourOf(at: Long, zone: java.time.ZoneId) = java.time.Instant.ofEpochMilli(at).atZone(zone).let { it.hour + it.minute / 60f }

    private fun weather(c: Canvas, kind: String, w: Float, h: Float, t: Float) {
        if (kind.isEmpty() || kind == "clouds") return
        if (kind == "fog") {
            // Soft bands that drift across the land.
            floatArrayOf(.52f, .7f, .86f).forEachIndexed { i, at ->
                val y = h * at; val tall = h * .15f
                paint.style = Paint.Style.FILL
                paint.shader = LinearGradient(0f, y - tall, 0f, y + tall, intArrayOf(0x00DFE6F3, 0x7ADFE6F3, 0x00DFE6F3), null, Shader.TileMode.CLAMP)
                paint.alpha = (255 * (.62f + .3f * sin(t / 7f + i * 2))).toInt()
                c.drawRect(0f, y - tall, w, y + tall, paint)
            }
            paint.shader = null
            return
        }
        if (kind == "thunder") {
            val flash = t % 11f
            if (flash in 6f..6.12f || flash in 6.24f..6.42f) {
                val x = w * .72f; val y = h * .16f; val u = h / 150f
                set(0xFFFFF3B8.toInt(), .95f)
                c.drawPath(Path().apply { moveTo(x, y); lineTo(x - 14 * u, y + 30 * u); lineTo(x - 3 * u, y + 30 * u); lineTo(x - 11 * u, y + 58 * u); lineTo(x + 14 * u, y + 21 * u); lineTo(x + 3 * u, y + 21 * u); lineTo(x + 12 * u, y); close() }, paint)
            }
            weather(c, "rain", w, h, t)
            return
        }
        drops.forEachIndexed { i, p ->
            val y = ((p[1] + t / ((if (kind == "rain") 1.1f else 9f) * p[2])) % 1.08f - .04f) * h
            val x = p[0] * w + (if (kind == "rain") 0f else sin(t * .7f + i) * 9 * d)
            when (kind) {
                "rain" -> { set(0xFFDCEBFF.toInt(), .5f); paint.style = Paint.Style.STROKE; paint.strokeWidth = d; c.drawLine(x, y, x - 2 * d, y + 9 * d, paint) }
                "snow" -> { set(Color.WHITE, .85f); c.drawCircle(x, y, (.8f + p[2]) * d, paint) }
                else -> { set(if (i % 3 == 0) 0xFFFFE0EA.toInt() else 0xFFFFC2D4.toInt(), .9f); c.save(); c.rotate(t * 40 + i * 50, x, y); c.drawOval(x - 3.4f * d, y - 1.7f * d, x + 3.4f * d, y + 1.7f * d, paint); c.restore() }
            }
        }
    }

    private fun halo(c: Canvas, x: Float, y: Float, r: Float, color: Int, alpha: Float) {
        set(color, alpha)
        paint.shader = RadialGradient(x, y, r, intArrayOf(color, color, color and 0xFFFFFF), floatArrayOf(0f, .25f, 1f), Shader.TileMode.CLAMP)
        c.drawCircle(x, y, r, paint)
        paint.shader = null
    }

    private fun cloud(c: Canvas, x: Float, y: Float, u: Float, alpha: Float, color: Int) {
        val shape = Path().apply { addRoundRect(x - 22 * u, y, x + 22 * u, y + 9 * u, 5 * u, 5 * u, Path.Direction.CW) }
        shape.op(Path().apply { addCircle(x - 6 * u, y, 9 * u, Path.Direction.CW) }, Path.Op.UNION)
        shape.op(Path().apply { addCircle(x + 8 * u, y + u, 7 * u, Path.Direction.CW) }, Path.Op.UNION)
        set(color, alpha); c.drawPath(shape, paint)
    }
}
