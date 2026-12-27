package dev.yashasvi.apex.mobile

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.UUID

/**
 * What a phone without a PC talks to: the same calls and answers as the sync
 * API, kept in one file on this phone. It also holds the edits made while a
 * linked PC could not be reached, until they can be sent.
 */
class LocalDesk(context: Context) {
    private val app = context.applicationContext
    private val deskFile = File(app.filesDir, "desk.json")
    private val queueFile = File(app.filesDir, "outbox.json")

    class Refused(status: Int, detail: String) : IllegalStateException("Apex API $status: $detail")

    companion object {
        private val lock = Any()
        private val sending = Any()
        private const val KEEP_DONE = 400
        private const val KEEP_SESSIONS = 2000
        const val GOAL = 60
        val LISTS = listOf("Personal" to null, "Study" to null, "Work" to null, "Health" to null)
        fun newId(kind: String) = "phone-$kind-${UUID.randomUUID()}"

        /** The date a repeating task is due next, after [after]. Rules as in electron/services/repeat.cjs. */
        fun nextDate(rule: String?, after: LocalDate): LocalDate? {
            val names = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
            fun next(match: (LocalDate) -> Boolean) = (1L..40L).map { after.plusDays(it) }.firstOrNull(match)
            return rule.orEmpty().lowercase().split('|').mapNotNull { part ->
                val value = part.substringAfter(':', "").trim()
                val n = value.toIntOrNull() ?: 0
                when (part.substringBefore(':').trim()) {
                    "daily" -> after.plusDays(1)
                    "weekdays" -> next { it.dayOfWeek < DayOfWeek.SATURDAY }
                    "every" -> if (n in 1..365) after.plusDays(n.toLong()) else null
                    "weekly" -> names.indexOf(value).takeIf { it >= 0 }?.let { d -> next { it.dayOfWeek.value == d + 1 } }
                    "biweekly" -> names.indexOf(value).takeIf { it >= 0 }?.let { d ->
                        next { it.dayOfWeek.value == d + 1 }?.let { if (after.dayOfWeek.value == d + 1) it.plusDays(7) else it }
                    }
                    "monthly" -> if (n in 1..31) (0L..2L).map { after.withDayOfMonth(1).plusMonths(it) }
                        .map { it.withDayOfMonth(minOf(n, it.lengthOfMonth())) }.firstOrNull { it > after } else null
                    else -> null
                }
            }.minOrNull()
        }
    }

    // ── the file ─────────────────────────────────────────────────────────────
    private fun read(file: File): String? = runCatching { file.takeIf { it.exists() }?.readText() }.getOrNull()
    private fun write(file: File, text: String) {
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) }
    }
    private fun load(): JSONObject = read(deskFile)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()
    private fun JSONObject.list(key: String): MutableList<JSONObject> {
        val arr = optJSONArray(key) ?: return mutableListOf()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.toMutableList()
    }
    private fun JSONObject.text(key: String): String? = if (isNull(key)) null else optString(key).ifBlank { null }
    private fun List<JSONObject>.array() = JSONArray().also { a -> forEach { a.put(it) } }
    private fun JSONObject.copy() = JSONObject(toString())

    /** Nothing kept here has moved to a PC yet. */
    val holdsWork: Boolean get() = synchronized(lock) { load().let { it.list("tasks").isNotEmpty() || it.list("notes").isNotEmpty() || it.list("sessions").isNotEmpty() } }

    // ── answers ──────────────────────────────────────────────────────────────
    fun answer(method: String, full: String, body: String?): String = synchronized(lock) {
        val path = full.substringBefore('?')
        val query = full.substringAfter('?', "").split('&').filter { '=' in it }.associate { it.substringBefore('=') to it.substringAfter('=') }
        val desk = load()
        fun sent() = JSONObject(body?.ifBlank { null } ?: "{}")
        fun keep(value: Any): String { write(deskFile, desk.toString()); return value.toString() }
        when {
            path == "/health" -> JSONObject().put("ok", true).toString()
            path == "/tasks" && method == "GET" -> {
                val rows = desk.list("tasks")
                (rows.filter { it.text("status") != "done" } + rows.filter { it.text("status") == "done" }.sortedByDescending { it.doneAt() }.take(120)).array().toString()
            }
            path == "/tasks" && method == "POST" -> keep(saveTask(desk, sent()))
            path.startsWith("/tasks/") && method == "DELETE" -> {
                val id = path.removePrefix("/tasks/")
                desk.put("tasks", desk.list("tasks").filter { it.optString("id") != id }.array())
                keep(JSONObject().put("ok", true).put("deleted", id))
            }
            path == "/notes" && method == "GET" -> desk.list("notes").sortedByDescending { it.optString("updated_at") }
                .take(query["limit"]?.toIntOrNull() ?: 60).array().toString()
            path == "/notes" && method == "POST" -> {
                val note = sent()
                val id = note.text("id") ?: newId("note")
                note.put("id", id).put("updated_at", Instant.now().toString())
                desk.put("notes", (listOf(note) + desk.list("notes").filter { it.optString("id") != id }).array())
                keep(note)
            }
            path.startsWith("/notes/") && method == "DELETE" -> {
                val id = path.removePrefix("/notes/")
                desk.put("notes", desk.list("notes").filter { it.optString("id") != id }.array())
                keep(JSONObject().put("ok", true).put("deleted", id))
            }
            path == "/routine/today" && method == "PUT" -> { desk.put("routine", sent()); keep(routine(desk)) }
            path == "/routine/today" -> routine(desk).toString()
            path == "/reminders/due" -> reminders(desk).toString()
            path == "/events" -> {
                val e = sent().put("date", LocalDate.now().toString())
                desk.put("events", (desk.list("events").filter { it.optString("date") >= "${LocalDate.now().minusDays(2)}" } + e).array())
                keep(e)
            }
            path == "/focus/sessions" && method == "POST" -> {
                val s = sent()
                desk.put("sessions", (desk.list("sessions").filter { it.optString("id") != s.optString("id") } + s).takeLast(KEEP_SESSIONS).array())
                keep(JSONObject().put("ok", true).put("id", s.optString("id")))
            }
            path == "/focus/sessions" -> desk.list("sessions").array().toString()
            path == "/lists" -> { desk.put("lists", sent().optJSONArray("lists") ?: JSONArray()); keep(JSONObject().put("ok", true)) }
            path == "/progress" -> progress(desk).toString()
            path == "/recall" -> "[]"
            path == "/recall/live" || path == "/focus" || path == "/focus/stop" -> JSONObject().put("active", false).toString()
            path == "/devices" -> JSONObject().put("devices", JSONArray()).toString()
            path == "/wellbeing" || path == "/sync/push" -> JSONObject().put("ok", true).toString()
            // Entries stay marked as unsent, so they still go over once a PC is linked.
            path.startsWith("/journal/") -> throw java.io.IOException("Kept on this phone")
            else -> throw Refused(404, "Needs your PC")
        }
    }

    // ── tasks ────────────────────────────────────────────────────────────────
    private fun JSONObject.doneAt(): String = optJSONObject("payload")?.text("completed_at").orEmpty()

    private fun saveTask(desk: JSONObject, sent: JSONObject): JSONObject {
        if (sent.text("title") == null) throw Refused(422, "Task title required")
        var rows: List<JSONObject> = desk.list("tasks")
        val id = sent.text("id") ?: newId("task")
        val before = rows.firstOrNull { it.optString("id") == id }
        val payload = (before?.optJSONObject("payload")?.copy() ?: JSONObject()).also { old -> sent.optJSONObject("payload")?.let { p -> p.keys().forEach { old.put(it, p.get(it)) } } }
        val row = JSONObject().put("id", id).put("title", sent.optString("title")).put("status", sent.text("status") ?: "open")
            .put("due_at", sent.text("due_at") ?: JSONObject.NULL).put("source", "mobile").put("payload", payload).put("updated_at", Instant.now().toString())
        val status = row.optString("status")
        val wasDone = before?.optString("status") == "done"
        if (status == "deleted") { desk.put("tasks", rows.filter { it.optString("id") != id }.array()); return row }
        if (status == "done" && !wasDone) {
            payload.put("completed_at", Instant.now().toString())
            repeat(row, payload)?.let { rows = listOf(it) + rows; payload.put("next_id", it.optString("id")) }
        } else if (status == "open" && wasDone) {
            // The next one was only made because this one was done.
            payload.text("next_id")?.let { next -> rows = rows.filter { it.optString("id") != next || it.optString("status") == "done" } }
            payload.remove("next_id"); payload.remove("completed_at")
        }
        rows = if (before == null) listOf(row) + rows else rows.map { if (it.optString("id") == id) row else it }
        val old = rows.filter { it.optString("status") == "done" || it.optString("status") == "archived" }.sortedByDescending { it.doneAt() }.drop(KEEP_DONE).map { it.optString("id") }.toSet()
        desk.put("tasks", rows.filter { it.optString("id") !in old }.array())
        return row
    }

    private fun repeat(row: JSONObject, payload: JSONObject): JSONObject? {
        val rule = payload.text("recurrence") ?: return null
        val today = LocalDate.now()
        val due = row.text("due_at")
        val from = due?.take(10)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }?.takeIf { it >= today } ?: today
        val date = nextDate(rule, from) ?: return null
        val next = payload.copy().apply { remove("completed_at"); remove("next_id"); put("steps", list("steps").onEach { it.remove("d") }.array()) }
        return JSONObject().put("id", newId("task")).put("title", row.optString("title")).put("status", "open")
            .put("due_at", "$date" + due.orEmpty().drop(10)).put("source", "mobile").put("payload", next).put("updated_at", Instant.now().toString())
    }

    // ── the day ──────────────────────────────────────────────────────────────
    private fun routine(desk: JSONObject): JSONObject {
        val r = desk.optJSONObject("routine")?.copy() ?: JSONObject()
        val store = ApexStore(app)
        val payload = r.optJSONObject("payload") ?: JSONObject()
        if (r.text("date") != LocalDate.now().toString()) payload.remove("objective")
        payload.put("day", JSONObject().put("study", JSONArray()).put("contests", JSONArray()).put("lists", lists(desk)).put("tips", tips(desk)))
        return r.put("id", "phone").put("date", LocalDate.now().toString())
            .put("wake_time", r.text("wake_time") ?: store.lastWakeTime ?: JSONObject.NULL)
            .put("sleep_time", r.text("sleep_time") ?: store.lastSleepTime ?: JSONObject.NULL).put("payload", payload)
    }

    private fun lists(desk: JSONObject): JSONArray =
        desk.optJSONArray("lists")?.takeIf { it.length() > 0 } ?: JSONArray().also { a -> LISTS.forEach { a.put(JSONObject().put("name", it.first).put("hue", it.second ?: JSONObject.NULL)) } }

    /** Suggestions worked out here, in the shape the PC sends. */
    private fun tips(desk: JSONObject): JSONArray {
        val today = LocalDate.now().toString()
        val open = desk.list("tasks").filter { it.optString("status") == "open" }
        val out = JSONArray()
        val late = open.filter { (it.text("due_at")?.take(10) ?: "9999") < today }
        if (late.isNotEmpty()) out.put(JSONObject().put("id", "late:$today:${late.size}").put("tone", "warn").put("tile", "calendar")
            .put("title", if (late.size == 1) "“${late[0].optString("title")}” is late" else "${late.size} tasks are late")
            .put("detail", if (late.size == 1) "" else late.take(2).joinToString(", ") { it.optString("title") }).put("action", "Move to today").put("label", "Moved to today")
            .put("changes", late.map { JSONObject().put("id", it.optString("id")).put("patch", JSONObject().put("due_at", today + it.text("due_at").orEmpty().drop(10))) }.array()))
        open.firstOrNull { t -> t.optJSONObject("payload")?.list("steps").orEmpty().let { s -> s.size > 1 && s.all { it.optInt("d") == 1 } } }?.let { t ->
            out.put(JSONObject().put("id", "steps:${t.optString("id")}").put("tone", "good").put("tile", "task").put("title", "“${t.optString("title")}” has every step ticked").put("detail", "")
                .put("action", "Mark it done").put("label", "Marked done").put("changes", listOf(JSONObject().put("id", t.optString("id")).put("patch", JSONObject().put("done", true))).array()))
        }
        if (late.isEmpty() && open.none { it.text("due_at")?.take(10) == today }) open.filter { it.text("due_at") == null }
            .minByOrNull { it.optJSONObject("payload")?.optInt("priority", 3) ?: 3 }?.let { t ->
                out.put(JSONObject().put("id", "empty:$today").put("tone", "idea").put("tile", "bulb").put("title", "Nothing planned today").put("detail", "“${t.optString("title")}” has no date yet.")
                    .put("action", "Do it today").put("label", "Moved to today").put("changes", listOf(JSONObject().put("id", t.optString("id")).put("patch", JSONObject().put("due_at", today))).array()))
            }
        return out
    }

    private fun reminders(desk: JSONObject): JSONArray {
        val out = JSONArray()
        val r = routine(desk)
        val today = LocalDate.now().toString()
        val done = desk.list("events").filter { it.optString("date") == today }.map { it.optString("kind") }.toSet()
        val now = LocalTime.now()
        fun at(key: String) = r.text(key)?.let { runCatching { LocalTime.parse(it.take(5)) }.getOrNull() }
        at("wake_time")?.let { if ("wake_done" !in done && now >= it && ChronoUnit.MINUTES.between(it, now) <= 240) out.put(JSONObject().put("kind", "wake").put("title", "Morning check-in")) }
        at("sleep_time")?.let { if ("sleep_done" !in done && (now >= it && it.hour >= 12)) out.put(JSONObject().put("kind", "sleep").put("title", "Night wind-down")) }
        val stamp = LocalDateTime.now().toString().take(19)
        desk.list("tasks").filter { it.optString("status") == "open" }.forEach { t ->
            val due = t.text("due_at") ?: return@forEach
            if (due.take(10) > today) return@forEach
            out.put(JSONObject().put("kind", "task").put("title", t.optString("title")).put("overdue", due.take(10) < today || (due.length > 10 && due < stamp)).put("due_at", due).put("task", t))
        }
        return out
    }

    // ── points, by the rules of electron/services/points/score.cjs ───────────
    private fun day(iso: String?): String? = iso?.let { runCatching { Instant.parse(it).atZone(ZoneId.systemDefault()).toLocalDate().toString() }.getOrNull() }

    private fun progress(desk: JSONObject): JSONObject {
        val today = LocalDate.now()
        val points = HashMap<String, Int>()
        fun add(d: String, n: Int) { points[d] = (points[d] ?: 0) + n }
        var finished = 0
        desk.list("tasks").forEach { t ->
            val at = t.doneAt().ifBlank { null } ?: return@forEach
            val d = day(at) ?: return@forEach
            finished++
            val due = t.text("due_at")?.let { TaskReminderScheduler.parseDue(if (it.length == 10) it + "T23:59:59" else it) }
            add(d, 10 + (if ((t.optJSONObject("payload")?.optInt("priority", 3) ?: 3) <= 2) 5 else 0) + (if (due != null && Instant.parse(at).toEpochMilli() <= due) 5 else 0))
        }
        val focus = HashMap<String, Int>()
        val focusPoints = HashMap<String, Int>()
        desk.list("sessions").forEach { s ->
            val d = day(s.text("started_at")) ?: return@forEach
            val minutes = s.optInt("minutes")
            focus[d] = (focus[d] ?: 0) + minutes
            focusPoints[d] = minOf(60, (focusPoints[d] ?: 0) + minutes / 10 * 2 + if (s.optBoolean("completed")) 3 else 0)
        }
        focusPoints.forEach { (d, n) -> add(d, n) }
        val wrote = HashSet<String>()
        JournalStore(app).all().forEach { e ->
            val words = e.text.split(Regex("\\s+")).count { it.isNotBlank() }
            if (words >= 20 || e.audioSeconds >= 10) { wrote += e.date; add(e.date, if (words >= 150) 15 else 10) }
        }
        fun run(days: Set<String>, end: LocalDate): Int { var n = 0; var d = end; while ("$d" in days) { n++; d = d.minusDays(1) }; return n }
        fun current(days: Set<String>) = run(days, if ("$today" in days) today else today.minusDays(1))
        fun best(days: Set<String>) = days.maxOfOrNull { run(days, LocalDate.parse(it)) } ?: 0
        wrote.forEach { d -> run(wrote, LocalDate.parse(d)).let { n -> if (n > 1) add(d, minOf(10, (n - 1) * 2)) } }
        val total = points.values.sum()
        var level = 1
        while (50 * (level + 1) * level <= total) level++
        val floor = 50 * level * (level - 1)
        val active = points.filter { it.value >= 40 }.keys
        val focused = focus.filter { it.value >= 25 }.keys
        fun of(d: LocalDate) = points["$d"] ?: 0
        fun badge(id: String, label: String, detail: String, earned: Boolean) = JSONObject().put("id", id).put("label", label).put("detail", detail).put("earned", earned)
        fun streak(days: Set<String>) = JSONObject().put("current", current(days)).put("best", best(days))
        return JSONObject().put("total", total).put("goal", GOAL).put("week", (0L..6L).sumOf { of(today.minusDays(it)) })
            .put("level", JSONObject().put("level", level).put("into", total - floor).put("span", 50 * (level + 1) * level - floor))
            .put("today", JSONObject().put("date", "$today").put("total", of(today)))
            .put("streaks", JSONObject().put("active", streak(active)).put("journal", streak(wrote)).put("focus", streak(focused)))
            .put("days", (13L downTo 0L).map { today.minusDays(it) }.map { JSONObject().put("date", "$it").put("total", of(it)) }.array())
            .put("achievements", listOf(
                badge("first-steps", "First steps", "Earn your first 100 points", total >= 100),
                badge("journal-7", "Week of words", "7-day journal streak", best(wrote) >= 7),
                badge("focus-10h", "Deep worker", "10 hours of focus timers", focus.values.sum() >= 600),
                badge("active-14", "Unbroken", "14 active days in a row", best(active) >= 14),
                badge("tasks-100", "Closer", "Finish 100 tasks", finished >= 100),
                badge("journal-30", "Diarist", "30-day journal streak", best(wrote) >= 30),
                badge("focus-50h", "Flow state", "50 hours of focus timers", focus.values.sum() >= 3000),
                badge("big-day", "Big day", "200 points in one day", (points.values.maxOrNull() ?: 0) >= 200),
            ).array())
    }

    // ── edits waiting for the PC ─────────────────────────────────────────────
    data class Waiting(val method: String, val path: String, val body: String?)

    private fun queue(): List<Waiting> = read(queueFile)?.let { text ->
        runCatching { JSONArray(text).let { a -> (0 until a.length()).map { a.getJSONObject(it) }.map { Waiting(it.getString("m"), it.getString("p"), it.text("b")) } } }.getOrNull()
    }.orEmpty()
    private fun saveQueue(rows: List<Waiting>) {
        if (rows.isEmpty()) queueFile.delete()
        else write(queueFile, rows.map { JSONObject().put("m", it.method).put("p", it.path).put("b", it.body ?: JSONObject.NULL) }.array().toString())
    }
    private fun Waiting.subject(): String? = if (method == "POST" && (path == "/tasks" || path == "/notes")) path + "/" + JSONObject(body ?: "{}").optString("id")
        else if (method == "DELETE" || method == "PUT") path else null

    val waiting: Int get() = synchronized(lock) { queue().size }

    fun canWait(method: String, path: String) = method != "GET" && (path == "/tasks" || path == "/notes" || path.startsWith("/tasks/") || path.startsWith("/notes/") || path == "/events" || path == "/routine/today")

    /** Keeps an edit for later. Only the last edit of the same thing is kept. */
    fun hold(method: String, path: String, body: String?): String = synchronized(lock) {
        val row = Waiting(method, path, body)
        val same = row.subject()
        saveQueue(queue().filter { same == null || it.subject() != same } + row)
        OutboxWorker.enqueue(app)
        body?.ifBlank { null } ?: "{}"
    }

    /**
     * Sends what waited, oldest first. An edit the other side refuses for good is
     * dropped; a lost connection leaves the rest for next time.
     */
    fun flush(send: (Waiting) -> Unit): Unit = synchronized(sending) {
        while (true) {
            val row = synchronized(lock) { queue().firstOrNull() } ?: return@synchronized
            try { send(row) } catch (e: Throwable) {
                val code = Regex("(?:API|Wi-Fi\\)) (\\d{3})").find(e.message.orEmpty())?.groupValues?.get(1)?.toInt()
                if (code == null || code == 401 || code == 403 || code == 408 || code == 429 || code >= 500) throw e
            }
            synchronized(lock) { saveQueue(queue().let { rows -> val i = rows.indexOf(row); if (i < 0) rows else rows.filterIndexed { n, _ -> n != i } }) }
        }
    }

    fun forgetWaiting() = synchronized(lock) { queueFile.delete() }

    /** A PC is linked now: everything kept here is queued for it, once. */
    fun handOver() = synchronized(lock) {
        val desk = load()
        val rows = queue().toMutableList()
        desk.list("tasks").filter { it.optString("status") != "archived" }.reversed().forEach { t ->
            // A finished one must not make its next date a second time.
            if (t.optString("status") == "done") t.optJSONObject("payload")?.remove("recurrence")
            rows += Waiting("POST", "/tasks", t.toString())
        }
        desk.list("notes").reversed().forEach { rows += Waiting("POST", "/notes", it.toString()) }
        desk.list("sessions").forEach { rows += Waiting("POST", "/focus/sessions", it.toString()) }
        desk.optJSONObject("routine")?.optJSONObject("payload")?.text("editedAt")?.let { ApexStore(app).routineLocalEditAt = it }
        saveQueue(rows)
        deskFile.delete()
        Unit
    }
}
