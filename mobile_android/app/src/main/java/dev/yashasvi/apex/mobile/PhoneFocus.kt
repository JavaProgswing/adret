package dev.yashasvi.apex.mobile

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

// A focus block timed on the phone. The running block lives in prefs so it
// survives the app being closed; finished blocks queue until the desktop has
// them (as focus-timer time, which also earns points there).
class PhoneFocus(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("apex_focus", Context.MODE_PRIVATE)

    data class Running(val id: String, val title: String, val startedAt: Long, val minutes: Int) {
        val endsAt get() = startedAt + minutes * 60_000L
        fun remainingMs(now: Long = System.currentTimeMillis()) = (endsAt - now).coerceAtLeast(0)
    }

    var running: Running?
        get() {
            val id = prefs.getString("id", null) ?: return null
            return Running(id, prefs.getString("title", "Focus") ?: "Focus", prefs.getLong("started", 0), prefs.getInt("minutes", 25))
        }
        private set(value) {
            prefs.edit().apply {
                if (value == null) { remove("id"); remove("title"); remove("started"); remove("minutes") }
                else { putString("id", value.id); putString("title", value.title); putLong("started", value.startedAt); putInt("minutes", value.minutes) }
            }.apply()
        }

    var lastMinutes: Int
        get() = prefs.getInt("last_minutes", 25)
        set(value) = prefs.edit().putInt("last_minutes", value).apply()

    fun start(title: String, minutes: Int): Running {
        lastMinutes = minutes
        return Running(UUID.randomUUID().toString(), title.ifBlank { "Focus" }, System.currentTimeMillis(), minutes).also { running = it }
    }

    // Ends the running block. Under a minute is dropped; otherwise it is queued.
    fun finish(completed: Boolean): Int {
        val r = running ?: return 0
        running = null
        val end = if (completed) r.endsAt else System.currentTimeMillis()
        val minutes = ((end - r.startedAt) / 60_000L).toInt()
        if (minutes < 1) return 0
        val q = pending()
        q.put(JSONObject()
            .put("id", r.id).put("title", r.title)
            .put("started_at", Instant.ofEpochMilli(r.startedAt).toString())
            .put("ended_at", Instant.ofEpochMilli(end).toString())
            .put("minutes", minutes).put("completed", completed))
        prefs.edit().putString("pending", q.toString())
            .putInt("today_minutes_" + java.time.LocalDate.now(), todayMinutes() + minutes).apply()
        return minutes
    }

    fun todayMinutes(): Int = prefs.getInt("today_minutes_" + java.time.LocalDate.now(), 0)

    private fun pending(): JSONArray = runCatching { JSONArray(prefs.getString("pending", "[]")) }.getOrDefault(JSONArray())

    // Sends queued sessions; keeps the ones that fail for next time.
    suspend fun sync(client: ApexApiClient): Int {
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
}
