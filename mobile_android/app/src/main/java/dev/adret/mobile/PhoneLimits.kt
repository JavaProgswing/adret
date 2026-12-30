package dev.adret.mobile

import android.content.Context
import android.content.pm.ApplicationInfo
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

// Daily limits for games, feeds, videos and movies on this phone. Lowering a
// limit applies at once; raising it starts tomorrow, so a limit cannot be
// lifted in the moment it bites. ZenWatchService enforces them. The linked PC
// has the same limits: the later change wins, and each counts its own minutes.
class PhoneLimits(private val context: Context) {
    data class Group(val key: String, val label: String, val minutes: Int)

    private val prefs = context.applicationContext.getSharedPreferences("adret_limits", Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", true)
        set(value) = change { putBoolean("enabled", value) }

    /** Ask a short puzzle before extra time. */
    var puzzle: Boolean
        get() = prefs.getBoolean("puzzle", true)
        set(value) = change { putBoolean("puzzle", value) }

    /** When the limits were last changed, here or on the PC. */
    val at: Long get() = prefs.getLong("at", if (prefs.all.keys.any { it != "extra" && it != "web" }) 1L else 0L)
    /** A change made here that the PC has not heard yet. */
    private val unsent: Boolean get() = at > prefs.getLong("sent", 0L)

    private fun change(edit: android.content.SharedPreferences.Editor.() -> Unit) {
        if (FocusLock.until(context) > 0) return
        prefs.edit().apply(edit).putLong("at", System.currentTimeMillis()).apply()
        if (hasPc(context)) outside.launch { trade() }
    }

    /**
     * Keeps up with the PC. `theirs` is when the PC says its limits changed, or 0 where it does not say. The guard only
     * runs while there is something to guard, so the open app and the background work ask too. True when they changed.
     */
    suspend fun follow(theirs: Long = 0L, rest: Long = REST_MS): Boolean {
        val now = System.currentTimeMillis()
        val due = unsent || if (theirs > 0) theirs != at else now - asked > rest
        // Nothing is loosened from the PC either while a block here is locked.
        if (!hasPc(context) || !due || now - asked < 12_000L || FocusLock.until(context) > 0) return false
        asked = now
        val was = prefs.all
        withContext(Dispatchers.IO) { trade() }
        if (prefs.all.minus(STAMPS) == was.minus(STAMPS)) return false
        withContext(Dispatchers.Main) { ZenWatchService.ensure(context) }
        return true
    }

    /** Tells the PC what this phone has and takes what the PC answers. False when it was not reached. */
    fun trade(): Boolean = runCatching {
        val mine = JSONObject(); val next = JSONObject(); var from: String? = null
        for (g in GROUPS) {
            mine.put(g.key, plain(limit(g.key)))
            tomorrow(g.key)?.let { next.put(g.key, plain(it)); from = prefs.getString("next_from_${g.key}", null) }
        }
        val asked = at
        val r = LanLink(context).desk("limits", JSONObject().put("at", asked).put("enabled", enabled).put("puzzle", puzzle).put("limits", mine)
            .put("next", from?.let { JSONObject().put("from", it).put("limits", next) } ?: JSONObject.NULL))
        // Changed again while the PC was answering: the next trade tells it.
        if (at != asked) return@runCatching true
        val limits = r.getJSONObject("limits"); val later = r.optJSONObject("next")
        prefs.edit().apply {
            putBoolean("enabled", r.optBoolean("enabled", true)).putBoolean("puzzle", r.optBoolean("puzzle", true))
            for (g in GROUPS) {
                if (limits.has(g.key)) putInt("limit_${g.key}", if (limits.isNull(g.key)) NONE else limits.getInt(g.key))
                val soon = later?.optJSONObject("limits")
                if (soon?.has(g.key) == true) putInt("next_${g.key}", if (soon.isNull(g.key)) NONE else soon.getInt(g.key)).putString("next_from_${g.key}", later.getString("from"))
                else remove("next_${g.key}").remove("next_from_${g.key}")
            }
            putLong("at", r.optLong("at")).putLong("sent", r.optLong("at"))
        }.apply()
        true
    }.getOrDefault(false)
    private fun plain(minutes: Int): Any = if (minutes == NONE) JSONObject.NULL else minutes

    // Minutes a day; NONE means no limit.
    fun limit(key: String, today: LocalDate = LocalDate.now()): Int {
        val current = prefs.getInt("limit_$key", GROUPS.first { it.key == key }.minutes)
        val from = prefs.getString("next_from_$key", null) ?: return current
        if (LocalDate.parse(from).isAfter(today)) return current
        val next = prefs.getInt("next_$key", current)
        prefs.edit().putInt("limit_$key", next).remove("next_$key").remove("next_from_$key").apply()
        return next
    }

    fun tomorrow(key: String): Int? {
        limit(key)
        return if (prefs.contains("next_from_$key")) prefs.getInt("next_$key", 0) else null
    }

    fun setLimit(key: String, minutes: Int, today: LocalDate = LocalDate.now()) {
        val current = limit(key, today)
        change {
            if (rank(minutes) > rank(current)) {
                putInt("next_$key", minutes).putString("next_from_$key", today.plusDays(1).toString())
            } else {
                putInt("limit_$key", minutes).remove("next_$key").remove("next_from_$key")
            }
        }
    }

    private fun extras(): JSONObject {
        val saved = runCatching { JSONObject(prefs.getString("extra", "{}") ?: "{}") }.getOrDefault(JSONObject())
        return if (saved.optString("date") == LocalDate.now().toString()) saved else JSONObject().put("date", LocalDate.now().toString())
    }

    fun extrasLeft(key: String): Int = (EXTRA_MAX - extras().optInt(key)).coerceAtLeast(0)

    fun extend(key: String): Boolean {
        if (extrasLeft(key) == 0) return false
        val e = extras()
        prefs.edit().putString("extra", e.put(key, e.optInt(key) + 1).toString()).apply()
        return true
    }

    // Today's allowance including extra minutes, or NONE.
    fun allowance(key: String): Int {
        val base = limit(key)
        return if (base == NONE) NONE else base + extras().optInt(key) * EXTRA_MINUTES
    }

    fun groupOf(pkg: String): String? {
        // An app the user marked as useful is never limited.
        when (WellbeingReader.categoryOverrides[pkg]) { "productive", "neutral", "rest" -> return null }
        byName(pkg)?.let { return it }
        val category = runCatching { context.packageManager.getApplicationInfo(pkg, 0).category }.getOrDefault(-1)
        return if (category == ApplicationInfo.CATEGORY_GAME && !pkg.contains("matiks", true)) "games" else null
    }

    fun usedMinutes(): Map<String, Double> {
        val out = HashMap<String, Double>()
        for (s in WellbeingReader.readToday(context)) {
            val g = groupOf(s.packageName) ?: continue
            out[g] = (out[g] ?: 0.0) + s.minutes
        }
        val sites = web()
        for (g in GROUPS) sites.optDouble(g.key, 0.0).takeIf { it > 0 }?.let { out[g.key] = (out[g.key] ?: 0.0) + it }
        return out
    }

    // Time on the same sites in a browser, which Android only counts as time in the browser.
    private fun web(): JSONObject {
        val saved = runCatching { JSONObject(prefs.getString("web", "{}") ?: "{}") }.getOrDefault(JSONObject())
        return if (saved.optString("date") == LocalDate.now().toString()) saved else JSONObject().put("date", LocalDate.now().toString())
    }
    fun addWeb(key: String, minutes: Double) = prefs.edit().putString("web", web().let { it.put(key, it.optDouble(key, 0.0) + minutes) }.toString()).apply()

    companion object {
        /** Between two questions when the PC cannot say that something changed. */
        private const val REST_MS = 15 * 60_000L
        private val STAMPS = setOf("at", "sent", "web")
        @Volatile private var asked = 0L
        private val outside = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        const val NONE = -1
        const val EXTRA_MINUTES = 10
        const val EXTRA_MAX = 2
        val CHOICES = listOf(0, 10, 15, 20, 30, 45, 60, 90, 120, 180, NONE)
        val GROUPS = listOf(
            Group("games", "Games", 45),
            Group("social", "Reels & social feeds", 30),
            Group("video", "YouTube & streams", 45),
            Group("movies", "Movies & series", 120),
        )
        private val GAMES = Regex("supercell|ninjakiwi|chess|\\.pubg|dts\\.freefire|activision|kiloo|roblox|mojang|mihoyo|hoyoverse|ludo|king\\.candy|miniclip")
        private val SOCIAL = Regex("instagram|twitter|reddit|tiktok|musically|snapchat|facebook\\.(katana|lite)|pinterest|sharechat|barcelona|moj")
        private val MOVIES = Regex("netflix\\.mediaclient|hotstar|avod|primevideo|disney|jiocinema|crunchyroll|sonyliv|zee5|mxtech")
        private val VIDEO = Regex("android\\.youtube|twitch|kick\\.mobile")

        // Games shipped by Netflix carry its name, so games are matched first.
        fun byName(pkg: String): String? {
            val p = pkg.lowercase()
            return when {
                GAMES.containsMatchIn(p) || (p.contains("netflix") && !p.contains("mediaclient")) -> "games"
                SOCIAL.containsMatchIn(p) -> "social"
                MOVIES.containsMatchIn(p) -> "movies"
                VIDEO.containsMatchIn(p) -> "video"
                else -> null
            }
        }

        private fun rank(minutes: Int) = if (minutes == NONE) Int.MAX_VALUE else minutes

        fun describe(minutes: Int): String = when {
            minutes == NONE -> "No limit"
            minutes == 0 -> "Blocked"
            else -> time(minutes)
        }

        fun time(minutes: Int): String =
            if (minutes < 60) "$minutes min" else "${minutes / 60} h" + if (minutes % 60 > 0) " ${minutes % 60} min" else ""
    }
}
