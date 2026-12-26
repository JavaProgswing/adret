package dev.yashasvi.apex.mobile

import android.content.Context
import android.provider.CallLog
import org.json.JSONArray
import org.json.JSONObject

// Who the user actually talks to, from the phone's call log: per saved
// contact, calls and minutes over the last 90 days and the last call date.
// Numbers and unsaved callers never leave the phone.
object HarborCalls {
    fun summarize(context: Context, days: Int = 90): JSONArray {
        val since = System.currentTimeMillis() - days * 86_400_000L
        data class Agg(var calls: Int = 0, var seconds: Long = 0, var last: Long = 0)
        val byName = LinkedHashMap<String, Agg>()
        context.contentResolver.query(
            CallLog.Calls.CONTENT_URI,
            arrayOf(CallLog.Calls.CACHED_NAME, CallLog.Calls.DURATION, CallLog.Calls.DATE, CallLog.Calls.TYPE),
            "${CallLog.Calls.DATE} >= ?", arrayOf(since.toString()), "${CallLog.Calls.DATE} DESC",
        )?.use { c ->
            while (c.moveToNext()) {
                val name = c.getString(0)?.trim().orEmpty()
                if (name.isBlank()) continue
                val type = c.getInt(3)
                // Count conversations, not rejected or missed rings.
                if (type == CallLog.Calls.MISSED_TYPE || type == CallLog.Calls.REJECTED_TYPE || type == CallLog.Calls.BLOCKED_TYPE) continue
                val a = byName.getOrPut(name) { Agg() }
                a.calls++
                a.seconds += c.getLong(1)
                a.last = maxOf(a.last, c.getLong(2))
            }
        }
        val out = JSONArray()
        byName.entries.sortedByDescending { it.value.calls }.take(60).forEach { (name, a) ->
            out.put(JSONObject().put("name", name).put("calls", a.calls).put("minutes", a.seconds / 60)
                .put("last", java.time.Instant.ofEpochMilli(a.last).toString().take(10)))
        }
        return out
    }
}
