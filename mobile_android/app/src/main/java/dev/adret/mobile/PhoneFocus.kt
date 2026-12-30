package dev.adret.mobile

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

// A focus block timed on the phone. The running block lives in prefs so it
// survives the app being closed; finished blocks queue until the desktop has
// them (as focus-timer time, which also earns points there).
class PhoneFocus(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("adret_focus", Context.MODE_PRIVATE)

    data class Running(val id: String, val title: String, val startedAt: Long, val minutes: Int, val isBreak: Boolean = false, val mode: String = "relaxed") {
        val endsAt get() = startedAt + minutes * 60_000L
        fun remainingMs(now: Long = System.currentTimeMillis()) = (endsAt - now).coerceAtLeast(0)
    }

    var running: Running?
        get() {
            val id = prefs.getString("id", null) ?: return null
            return Running(id, prefs.getString("title", "Focus") ?: "Focus", prefs.getLong("started", 0), prefs.getInt("minutes", 25), prefs.getBoolean("break", false), prefs.getString("mode", "relaxed") ?: "relaxed")
        }
        private set(value) {
            prefs.edit().apply {
                if (value == null) { remove("id"); remove("title"); remove("started"); remove("minutes"); remove("break"); remove("mode") }
                else {
                    putString("id", value.id); putString("title", value.title); putLong("started", value.startedAt)
                    putInt("minutes", value.minutes); putBoolean("break", value.isBreak); putString("mode", value.mode)
                }
            }.apply()
        }

    /** The block a break interrupted. It stays on offer for a while after the break. */
    val paused: PausedBlock?
        get() {
            val title = prefs.getString("paused_title", null) ?: return null
            val r = running
            if (r != null && !r.isBreak) return null
            if (r == null && System.currentTimeMillis() > prefs.getLong("paused_until", 0)) return null
            return PausedBlock(title, prefs.getInt("paused_minutes", 25))
        }

    private fun pause(title: String?, minutes: Int = 0) {
        prefs.edit().apply {
            if (title == null) { remove("paused_title"); remove("paused_minutes"); remove("paused_until") }
            else { putString("paused_title", title); putInt("paused_minutes", minutes) }
        }.apply()
    }
    private fun keepPausedUntil(breakEnds: Long) = prefs.edit().putLong("paused_until", breakEnds + KEEP_MS).apply()

    var lastMinutes: Int
        get() = prefs.getInt("last_minutes", 25)
        set(value) = prefs.edit().putInt("last_minutes", value).apply()

    /** Where a new block runs: here, or on the PC. */
    var onPc: Boolean
        get() = prefs.getBoolean("on_pc", false)
        set(value) = prefs.edit().putBoolean("on_pc", value).apply()

    /** What happens when you drift in a block on this phone: a reminder, a cover, or a cover and no way to stop early. */
    var guard: String
        get() = prefs.getString("guard", "relaxed") ?: "relaxed"
        set(value) = prefs.edit().putString("guard", value).apply()

    fun start(title: String, minutes: Int): Running {
        lastMinutes = minutes
        pause(null)
        return begin(title, minutes)
    }

    private fun begin(title: String, minutes: Int, isBreak: Boolean = false) =
        Running(UUID.randomUUID().toString(), title.ifBlank { "Focus" }, System.currentTimeMillis(), minutes, isBreak, if (isBreak) "relaxed" else guard).also { running = it }

    fun extend(minutes: Int): Running? = running?.let { r ->
        r.copy(minutes = r.minutes + minutes).also { running = it; if (it.isBreak) keepPausedUntil(it.endsAt) }
    }

    fun takeBreak(minutes: Int): Running? {
        val r = running?.takeIf { !it.isBreak && it.mode != "locked" } ?: return null
        val left = kotlin.math.ceil(r.remainingMs() / 60_000.0).toInt().coerceAtLeast(5)
        finish(false)
        pause(r.title, left)
        return begin("Break", minutes, true).also { keepPausedUntil(it.endsAt) }
    }

    fun resume(): Running? {
        val p = paused ?: return null
        pause(null)
        return begin(p.title, p.minutes)
    }

    // Ends the running block. Under a minute is dropped; otherwise it is queued.
    // A break is not focus time, so it is only cleared.
    fun finish(completed: Boolean): Int {
        val r = running ?: return 0
        running = null
        if (r.isBreak) return 0
        val end = if (completed) r.endsAt else System.currentTimeMillis()
        val minutes = ((end - r.startedAt) / 60_000L).toInt()
        if (minutes < 1) return 0
        val q = pending()
        q.put(JSONObject()
            .put("id", r.id).put("title", r.title)
            .put("started_at", Instant.ofEpochMilli(r.startedAt).toString())
            .put("ended_at", Instant.ofEpochMilli(end).toString())
            .put("minutes", minutes).put("completed", completed))
        noteTime(r.title, minutes)
        prefs.edit().putString("pending", q.toString())
            .putInt("today_minutes_" + java.time.LocalDate.now(), todayMinutes() + minutes).apply()
        return minutes
    }

    fun forgetPaused() = pause(null)

    /** Minutes a timer here already gave this today. */
    fun minutesFor(title: String): Int = prefs.getInt("on_" + java.time.LocalDate.now() + title.lowercase().hashCode(), 0)
    private fun noteTime(title: String, minutes: Int) {
        val today = "on_" + java.time.LocalDate.now()
        prefs.edit().apply { prefs.all.keys.filter { it.startsWith("on_20") && !it.startsWith(today) }.forEach { remove(it) } }
            .putInt(today + title.lowercase().hashCode(), minutesFor(title) + minutes).apply()
    }

    /** Time that was logged by hand. */
    fun count(title: String, minutes: Int, end: Long) {
        val day = Instant.ofEpochMilli(end).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
        if (day != java.time.LocalDate.now()) return
        noteTime(title, minutes)
        prefs.edit().putInt("today_minutes_$day", todayMinutes() + minutes).apply()
    }

    fun todayMinutes(): Int = prefs.getInt("today_minutes_" + java.time.LocalDate.now(), 0)

    private fun pending(): JSONArray = runCatching { JSONArray(prefs.getString("pending", "[]")) }.getOrDefault(JSONArray())

    // Sends queued sessions; keeps the ones that fail for next time.
    suspend fun sync(client: AdretApiClient): Int {
        val q = pending()
        val left = JSONArray()
        var sent = 0
        for (i in 0 until q.length()) {
            val s = q.getJSONObject(i)
            if (runCatching { client.pushFocusSession(s) }.isSuccess) sent++ else left.put(s)
        }
        prefs.edit().putString("pending", left.toString()).apply()
        return sent
    }

    companion object { private const val KEEP_MS = 45 * 60_000L }
}
