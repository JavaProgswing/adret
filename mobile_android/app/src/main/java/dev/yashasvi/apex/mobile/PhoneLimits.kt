package dev.yashasvi.apex.mobile

import android.content.Context
import android.content.pm.ApplicationInfo
import org.json.JSONObject
import java.time.LocalDate

// Daily limits for games, feeds, videos and movies on this phone. Lowering a
// limit applies at once; raising it starts tomorrow, so a limit cannot be
// lifted in the moment it bites. ZenWatchService enforces them.
class PhoneLimits(private val context: Context) {
    data class Group(val key: String, val label: String, val minutes: Int)

    private val prefs = context.applicationContext.getSharedPreferences("apex_limits", Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", true)
        set(value) = prefs.edit().putBoolean("enabled", value).apply()

    /** Ask a short puzzle before extra time. */
    var puzzle: Boolean
        get() = prefs.getBoolean("puzzle", true)
        set(value) = prefs.edit().putBoolean("puzzle", value).apply()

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
        prefs.edit().apply {
            if (rank(minutes) > rank(current)) {
                putInt("next_$key", minutes).putString("next_from_$key", today.plusDays(1).toString())
            } else {
                putInt("limit_$key", minutes).remove("next_$key").remove("next_from_$key")
            }
        }.apply()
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
        return out
    }

    companion object {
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
