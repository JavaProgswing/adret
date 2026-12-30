package dev.adret.mobile

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

// org.json's optString turns an explicit JSON null into the literal string
// "null" - which is how "due null" ended up in the task list. This reads a
// string field as a real nullable.
private fun JSONObject.str(key: String): String? {
    if (!has(key) || isNull(key)) return null
    return optString(key).ifBlank { null }
}

data class AdretPairResult(
    val apiBase: String,
    val token: String,
    val deviceId: String,
    val deviceName: String,
)

data class AdretRoutine(
    val id: String?,
    val date: String,
    val wakeTime: String?,
    val sleepTime: String?,
    val objective: String?,
    val linkedTaskId: String?,
    // When the wake/sleep times were last deliberately edited (payload.editedAt).
    // Lets the phone compare a local offline edit against the server copy.
    val editedAt: String? = null,
    // Preformatted "Work week 12h 30m / 35h - on pace" line the desktop pushes
    // in payload.weekWork. Null when no weekly target is set.
    val weekWorkLine: String? = null,
    val study: List<AdretSitting> = emptyList(),
    val contests: List<AdretContest> = emptyList(),
    val blocks: List<AdretBlock> = emptyList(),
    val tips: List<AdretTip> = emptyList(),
    val lists: List<AdretList> = emptyList(),
)

data class AdretSitting(val title: String, val detail: String)

data class AdretContest(val id: String, val title: String, val start: String, val url: String)

data class AdretReminder(
    val kind: String,
    val title: String,
    val overdue: Boolean = false,
    val task: AdretTask? = null,
)

data class AdretTask(
    val id: String?,
    val title: String,
    val status: String?,
    val dueAt: String?,
    val source: String? = null,
    val recurrence: String? = null,
    val priority: Int? = null,
    val courseCode: String? = null,
    val category: String? = null,
    val minutes: Int? = null,
    val steps: List<AdretStep> = emptyList(),
    val icon: String? = null,
    val hue: Float? = null,
    /** Minutes before the due time; -1 for no reminder, null for the usual one. */
    val remind: Int? = null,
    /** When this phone last changed it. The desktop applies each edit once. */
    val editedAt: String? = null,
    val details: String? = null,
    val doneAt: String? = null,
    /** False for rows from a desktop that does not know steps and looks yet. */
    val rich: Boolean = true,
)

data class AdretStep(val text: String, val done: Boolean = false)

data class AdretList(val name: String, val hue: Float?)

/** A suggestion from the desktop. It carries what it would change, so it also works away from the PC. */
data class AdretTip(
    val id: String, val title: String, val detail: String, val tone: String, val tile: String, val action: String,
    val label: String?, val changes: List<Pair<String, JSONObject>>, val startTitle: String?, val startMinutes: Int, val open: String?,
)

data class AdretNote(
    val id: String?,
    val date: String,
    val title: String?,
    val body: String,
    val kind: String = "day_note",
    val source: String = "mobile",
    val updatedAt: String? = null,
)

data class DeviceInfo(
    val id: String,
    val name: String,
    val type: String,
    val createdAt: String?,
    val lastSeenAt: String?,
)

data class FocusState(
    val active: Boolean,
    val title: String?,
    val mode: String?,
    // notify (plain timer) < relaxed < strict < locked. Drives how hard the
    // mobile blocker enforces the block.
    val intensity: String,
    val endsAt: String?,
    /** When the PC's daily limits last changed. 0 when the answer came from somewhere that does not know. */
    val limitsAt: Long = 0L,
) {
    // `mode` is the discriminator the desktop has ALWAYS set correctly
    // (a plain timer publishes mode="timer"; Zen publishes its mode —
    // relaxed/strict/locked). The separate `intensity` field was historically
    // left at its "strict" default by the desktop, which made a gentle focus
    // timer enforce like strict Zen. Derive enforcement from `mode` first,
    // falling back to the explicit intensity, then strict.
    val effectiveIntensity: String
        get() = when (mode) {
            "timer" -> "notify"
            "relaxed", "strict", "locked" -> mode
            else -> intensity
        }
}

data class WellbeingSession(
    val date: String,
    val packageName: String,
    val appName: String?,
    val category: String?,
    val startedAt: String?,
    val endedAt: String?,
    val minutes: Double,
    val launches: Int = 0,
)

data class RecallFrame(val ts: String?, val b64: String, val mime: String)

data class RecallRecap(
    val id: String?,
    val date: String,
    val startedAt: String?,
    val endedAt: String?,
    val frameCount: Int,
    val audioSeconds: Int,
    val model: String?,
    val transcribeModel: String?,
    val summary: String,
    val transcript: String?,
    val frames: List<RecallFrame>,
)

data class RecallLive(
    val active: Boolean,
    val startedAt: String?,
    val endsAt: String?,
    val framesKept: Int,
    val audio: Boolean,
    val task: String? = null,
)

class AdretApiClient(
    private val apiBase: String,
    private val tokenProvider: () -> String?,
    private val http: OkHttpClient = cloudHttp,
    // Wi-Fi link to the desktop hub, tried when the cloud can't be reached.
    private val lan: LanLink? = null,
    // The last answer to the calls Today is built from, so the app opens with
    // the plan already there and still has it without a connection.
    private val cache: android.content.SharedPreferences? = null,
    // Answers on this phone while there is no PC, and holds edits made offline.
    private val desk: LocalDesk? = null,
) {
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    companion object {
        private val cloudHttp = OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()
        private val lanHttp = OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()

        // "cloud" or "wifi": which route answered last, for the UI.
        @Volatile var lastRoute = "cloud"
            private set
        // After the cloud fails, go to the hub first for a minute instead of
        // waiting out the cloud timeout on every call.
        @Volatile private var cloudDownUntil = 0L

        fun forStore(context: android.content.Context, store: AdretStore) =
            AdretApiClient(store.apiBase, tokenProvider = { store.token }, lan = LanLink(context), cache = cacheOf(context), desk = LocalDesk(context))

        fun cacheOf(context: android.content.Context): android.content.SharedPreferences =
            context.getSharedPreferences("adret_cache", android.content.Context.MODE_PRIVATE)

        private val KEPT = setOf("/tasks", "/notes", "/routine/today")
    }

    suspend fun health(): JSONObject = withContext(Dispatchers.IO) {
        request("GET", "$apiBase/health", auth = false)
    }

    suspend fun pair(code: String, deviceName: String): AdretPairResult = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("code", code.trim())
            .put("device_name", deviceName.trim())
            .put("device_type", "android")
            .toString()
            .toRequestBody(jsonType)
        val json = request("POST", "$apiBase/pair", body, auth = false, cloudOnly = true)
        val device = json.getJSONObject("device")
        AdretPairResult(
            apiBase = json.getString("api_base"),
            token = json.getString("token"),
            deviceId = device.getString("id"),
            deviceName = device.getString("name"),
        )
    }

    suspend fun bootstrap(): JSONObject = withContext(Dispatchers.IO) {
        request("GET", "$apiBase/bootstrap")
    }

    // Current device for this token - confirms the pairing is still valid.
    // Cloud only: the Settings badge must show a revoked pairing even when the
    // Wi-Fi link would answer.
    suspend fun me(): JSONObject = withContext(Dispatchers.IO) {
        request("GET", "$apiBase/me", cloudOnly = true)
    }

    // Every paired device + which one is us. Powers the Settings device list.
    suspend fun devices(): Pair<String?, List<DeviceInfo>> = withContext(Dispatchers.IO) {
        val json = request("GET", "$apiBase/devices")
        val selfId = json.str("self")
        val arr = json.optJSONArray("devices") ?: org.json.JSONArray()
        val list = (0 until arr.length()).map { i ->
            val d = arr.getJSONObject(i)
            DeviceInfo(
                id = d.getString("id"),
                name = d.optString("name", "device"),
                type = d.optString("type", "unknown"),
                createdAt = d.str("created_at"),
                lastSeenAt = d.str("last_seen_at"),
            )
        }
        selfId to list
    }

    suspend fun revokeDevice(id: String): JSONObject = withContext(Dispatchers.IO) {
        request("DELETE", "$apiBase/devices/$id")
    }

    // Desktop's focus (Zen) state - drives the mobile distraction blocker.
    suspend fun focus(): FocusState = withContext(Dispatchers.IO) {
        val json = request("GET", "$apiBase/focus")
        FocusState(
            active = json.optBoolean("active", false),
            title = json.str("title"),
            mode = json.str("mode"),
            intensity = json.str("intensity") ?: "strict",
            endsAt = json.str("ends_at"),
            limitsAt = json.optLong("limits_at"),
        )
    }

    // [sentinel] Desktop speech capture: read state, arm or disarm. The desktop
    // only obeys when "Phone control" is on in its Settings → Sentinel.
    suspend fun sentinel(): JSONObject = withContext(Dispatchers.IO) {
        request("GET", "$apiBase/sentinel")
    }

    suspend fun setSentinel(armed: Boolean, minutes: Int? = null): JSONObject = withContext(Dispatchers.IO) {
        val body = JSONObject().put("armed", armed)
        if (minutes != null) body.put("minutes", minutes)
        request("PUT", "$apiBase/sentinel", body.toString().toRequestBody(jsonType))
    }

    // Desktop points: level, streaks, achievements (published by the desktop).
    suspend fun progress(): JSONObject = withContext(Dispatchers.IO) {
        request("GET", "$apiBase/progress")
    }

    /** Saved blocks. Only kept here while no PC is linked. */
    suspend fun focusSessions(): List<JSONObject> = withContext(Dispatchers.IO) { requestArray("GET", "$apiBase/focus/sessions").rows() }

    // A focus block timed on the phone, logged on the desktop as focus time.
    suspend fun pushFocusSession(session: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        request("POST", "$apiBase/focus/sessions", session.toString().toRequestBody(jsonType))
    }

    // Phone-started focus: the phone's own blocker reads this back from /focus.
    suspend fun setFocus(active: Boolean, title: String?, endsAt: String?): JSONObject = withContext(Dispatchers.IO) {
        val body = JSONObject().put("active", active).put("title", title).put("mode", "phone")
            .put("intensity", "relaxed").put("ends_at", endsAt)
        request("PUT", "$apiBase/focus", body.toString().toRequestBody(jsonType))
    }

    // Journal: entries queue in the cloud inbox until the desktop imports them.
    suspend fun pushJournalEntry(entry: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        request("POST", "$apiBase/journal/inbox", entry.toString().toRequestBody(jsonType))
    }

    suspend fun journalPendingIds(): Set<String> = withContext(Dispatchers.IO) {
        val arr = requestArray("GET", "$apiBase/journal/inbox?meta=1&limit=100")
        (0 until arr.length()).map { arr.getJSONObject(it).optString("id") }.toSet()
    }

    // Activity recall (P5): laptop recaps + a live "recording now" indicator.
    suspend fun recall(limit: Int = 50): List<RecallRecap> = withContext(Dispatchers.IO) {
        val arr = requestArray("GET", "$apiBase/recall?limit=$limit")
        (0 until arr.length()).map { i -> recapFromJson(arr.getJSONObject(i)) }
    }

    suspend fun recallLive(): RecallLive = withContext(Dispatchers.IO) {
        val j = request("GET", "$apiBase/recall/live")
        RecallLive(
            active = j.optBoolean("active", false),
            startedAt = j.str("started_at"),
            endsAt = j.str("ends_at"),
            framesKept = j.optInt("frames_kept", 0),
            audio = j.optBoolean("audio", false),
            task = j.str("task"),
        )
    }

    // Clear all laptop recaps (mirrors deleteTask/deleteNote → DELETE).
    suspend fun clearRecalls(): JSONObject = withContext(Dispatchers.IO) {
        request("DELETE", "$apiBase/recall")
    }

    private fun recapFromJson(o: JSONObject): RecallRecap {
        val framesArr = o.optJSONArray("frames") ?: JSONArray()
        val frames = (0 until framesArr.length()).mapNotNull { i ->
            val f = framesArr.optJSONObject(i) ?: return@mapNotNull null
            val b = f.str("b64") ?: return@mapNotNull null
            RecallFrame(ts = f.str("ts"), b64 = b, mime = f.optString("mime", "image/jpeg"))
        }
        return RecallRecap(
            id = o.str("id"),
            date = o.optString("date", ""),
            startedAt = o.str("started_at"),
            endedAt = o.str("ended_at"),
            frameCount = o.optInt("frame_count", 0),
            audioSeconds = o.optInt("audio_seconds", 0),
            model = o.str("model"),
            transcribeModel = o.str("transcribe_model"),
            summary = o.optString("summary", ""),
            transcript = o.str("transcript"),
            frames = frames,
        )
    }

    suspend fun todayRoutine(): AdretRoutine = withContext(Dispatchers.IO) {
        routineFrom(request("GET", "$apiBase/routine/today"))
    }

    private fun routineFrom(json: JSONObject): AdretRoutine {
        val payload = json.optJSONObject("payload")
        return AdretRoutine(
            id = json.str("id"),
            date = json.getString("date"),
            wakeTime = json.str("wake_time"),
            sleepTime = json.str("sleep_time"),
            objective = payload?.str("objective"),
            linkedTaskId = json.str("linked_task_id"),
            editedAt = payload?.str("editedAt"),
            weekWorkLine = weekWorkLine(payload),
            study = rows(payload, "study") { o ->
                AdretSitting(o.optString("title"), listOfNotNull(
                    o.str("track"), o.optInt("minutes").takeIf { it > 0 }?.let { "$it min" }, o.str("left"),
                ).joinToString("  ·  "))
            },
            contests = rows(payload, "contests") { o ->
                AdretContest(o.optString("id"), o.optString("title"), o.optString("start"), o.optString("url"))
            },
            blocks = readBlocks(payload?.optJSONObject("day")?.optJSONArray("blocks")),
            tips = rows(payload, "tips") { o ->
                val changes = o.optJSONArray("changes")
                val start = o.optJSONObject("start")
                AdretTip(o.optString("id"), o.optString("title"), o.optString("detail"), o.optString("tone"), o.optString("tile"), o.optString("action"),
                    o.str("label"),
                    (0 until (changes?.length() ?: 0)).mapNotNull { i -> changes?.optJSONObject(i)?.let { it.optString("id") to (it.optJSONObject("patch") ?: JSONObject()) } },
                    start?.str("title"), start?.optInt("minutes") ?: 0, o.str("open") ?: start?.str("id"))
            },
            lists = rows(payload, "lists") { o -> AdretList(o.optString("name"), o.num("hue")?.toFloat()) },
        )
    }

    // payload.day.<key>, which older desktops do not send.
    private fun <T> rows(payload: JSONObject?, key: String, read: (JSONObject) -> T): List<T> {
        val arr = payload?.optJSONObject("day")?.optJSONArray(key) ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(read) }
    }

    // "Work week 12h 30m / 35h - 2h 15m behind" from the desktop's snapshot.
    private fun weekWorkLine(payload: JSONObject?): String? {
        val ww = payload?.optJSONObject("weekWork") ?: return null
        val mins = ww.optInt("minutes", -1)
        val target = ww.optInt("targetHours", 0)
        if (mins < 0 || target <= 0) return null
        val pace = if (ww.optBoolean("onPace", true)) {
            "on pace"
        } else {
            val b = ww.optInt("behindMin", 0)
            "${b / 60}h ${b % 60}m behind"
        }
        return "Work week ${mins / 60}h ${mins % 60}m / ${target}h - $pace"
    }

    private fun taskFromJson(item: JSONObject): AdretTask {
        val payload = item.optJSONObject("payload")
        return AdretTask(
            id = item.str("id"),
            title = item.optString("title", "Untitled"),
            status = item.str("status"),
            dueAt = item.str("due_at"),
            source = item.str("source"),
            recurrence = payload?.str("recurrence"),
            priority = payload?.takeIf { it.has("priority") && !it.isNull("priority") }?.optInt("priority"),
            courseCode = payload?.str("course_code"),
            category = payload?.str("category"),
            minutes = payload?.num("minutes")?.toInt(),
            steps = payload?.optJSONArray("steps")?.let { arr ->
                (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map { AdretStep(it.optString("t"), it.optInt("d") == 1) }
            }.orEmpty(),
            icon = payload?.optJSONObject("look")?.str("icon"),
            hue = payload?.optJSONObject("look")?.num("hue")?.toFloat(),
            remind = payload?.num("remind_minutes")?.toInt(),
            editedAt = payload?.str("edited_at"),
            details = payload?.str("details"),
            doneAt = payload?.str("completed_at"),
            rich = payload?.has("steps") == true,
        )
    }

    private fun JSONObject.num(key: String): Double? = if (isNull(key)) null else optDouble(key).takeIf { !it.isNaN() }

    private fun noteFromJson(item: JSONObject): AdretNote =
        AdretNote(
            id = item.str("id"),
            date = item.optString("date", java.time.LocalDate.now().toString()),
            title = item.str("title"),
            body = item.optString("body", ""),
            kind = item.optString("kind", "day_note"),
            source = item.optString("source", "mobile"),
            updatedAt = item.str("updated_at"),
        )

    suspend fun tasks(): List<AdretTask> = withContext(Dispatchers.IO) {
        tasksFrom(requestArray("GET", "$apiBase/tasks"))
    }

    fun readTasks(arr: JSONArray): List<AdretTask> = tasksFrom(arr)

    private fun tasksFrom(arr: JSONArray) = (0 until arr.length()).map { taskFromJson(arr.getJSONObject(it)) }.filter { it.status != "deleted" }
    private fun notesFrom(arr: JSONArray) = (0 until arr.length()).map { noteFromJson(arr.getJSONObject(it)) }

    // Create or update a task. Omitting id lets the server mint one; passing an
    // existing id upserts (used to flip status to done from the phone).
    suspend fun saveTask(task: AdretTask): AdretTask = withContext(Dispatchers.IO) {
        // Priority/category travel in the payload — the desktop import reads
        // them when turning phone todos into full Adret tasks.
        val payload = JSONObject()
        task.priority?.let { payload.put("priority", it) }
        task.category?.let { payload.put("category", it) }
        task.recurrence?.let { payload.put("recurrence", it) }
        task.courseCode?.let { payload.put("course_code", it) }
        if (task.recurrence == null && task.editedAt != null) payload.put("recurrence", JSONObject.NULL)
        if (task.rich) {
            payload.put("minutes", task.minutes ?: JSONObject.NULL)
            payload.put("steps", JSONArray().apply { task.steps.forEach { s -> put(JSONObject().put("t", s.text).apply { if (s.done) put("d", 1) }) } })
            payload.put("look", if (task.icon == null && task.hue == null) JSONObject.NULL else JSONObject().apply {
                task.icon?.let { put("icon", it) }
                task.hue?.let { put("hue", it.toDouble()) }
            })
            payload.put("remind_minutes", task.remind ?: JSONObject.NULL)
            payload.put("details", task.details ?: JSONObject.NULL)
        }
        if (task.status == "done") task.doneAt?.let { payload.put("completed_at", it) }
        task.editedAt?.let { payload.put("edited_at", it) }
        // The id is made here, so sending the same task twice never makes two.
        val body = JSONObject()
            .put("id", task.id ?: LocalDesk.newId("task"))
            .put("title", task.title)
            .put("status", task.status ?: "open")
            .put("due_at", task.dueAt)
            .put("source", task.source ?: "mobile")
            .put("payload", payload)
            .toString()
            .toRequestBody(jsonType)
        val json = request("POST", "$apiBase/tasks", body)
        taskFromJson(json)
    }

    suspend fun deleteTask(id: String): JSONObject = withContext(Dispatchers.IO) {
        request("DELETE", "$apiBase/tasks/$id")
    }

    suspend fun notes(limit: Int = 20): List<AdretNote> = withContext(Dispatchers.IO) {
        notesFrom(requestArray("GET", "$apiBase/notes?limit=$limit"))
    }

    suspend fun saveNote(note: AdretNote): AdretNote = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("id", note.id ?: LocalDesk.newId("note"))
            .put("date", note.date)
            .put("title", note.title)
            .put("body", note.body)
            .put("kind", note.kind)
            .put("source", note.source)
            .put("payload", JSONObject())
            .toString()
            .toRequestBody(jsonType)
        noteFromJson(request("POST", "$apiBase/notes", body))
    }

    suspend fun deleteNote(id: String): JSONObject = withContext(Dispatchers.IO) {
        request("DELETE", "$apiBase/notes/$id")
    }

    suspend fun dueReminders(): List<AdretReminder> = withContext(Dispatchers.IO) {
        val arr = requestArray("GET", "$apiBase/reminders/due")
        (0 until arr.length()).map { i ->
            val item = arr.getJSONObject(i)
            AdretReminder(
                kind = item.getString("kind"),
                title = item.optString("title", item.getString("kind")),
                overdue = item.optBoolean("overdue", false),
                task = item.optJSONObject("task")?.let { taskFromJson(it) },
            )
        }
    }

    suspend fun markEvent(kind: String, payload: JSONObject = JSONObject()): JSONObject = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("kind", kind)
            .put("payload", payload)
            .toString()
            .toRequestBody(jsonType)
        request("POST", "$apiBase/events", body)
    }

    // Emergency stop: kill the active focus block. The desktop's watcher honours
    // this and force-ends even a locked Zen; the phone's banner clears too.
    suspend fun stopFocus(): JSONObject = withContext(Dispatchers.IO) {
        request("POST", "$apiBase/focus/stop", "".toRequestBody(jsonType))
    }

    // `deviceId` makes the row id deterministic per (device, day, package) so a
    // re-sync UPSERTs the same row instead of piling up duplicates - the phone
    // reports each day's running total, not deltas.
    suspend fun pushWellbeing(sessions: List<WellbeingSession>, deviceId: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val prefix = deviceId?.takeIf { it.isNotBlank() } ?: "dev"
        val arr = JSONArray()
        sessions.forEach { session ->
            arr.put(
                JSONObject()
                    .put("id", "wb_${prefix}_${session.date}_${session.packageName}")
                    .put("date", session.date)
                    .put("package_name", session.packageName)
                    .put("app_name", session.appName)
                    .put("category", session.category)
                    .put("started_at", session.startedAt)
                    .put("ended_at", session.endedAt)
                    .put("minutes", session.minutes)
                    .put("payload", JSONObject().put("launches", session.launches)),
            )
        }
        request("POST", "$apiBase/wellbeing", arr.toString().toRequestBody(jsonType))
    }

    // Update today's wake/sleep from the phone. Marks the edit as mobile-made
    // so the desktop adopts the new times instead of overwriting them on its
    // next push.
    suspend fun saveRoutineTimes(routine: AdretRoutine): AdretRoutine = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .apply { routine.id?.let { put("id", it) } }
            .put("date", routine.date)
            .put("name", "Adret daily routine")
            .put("wake_time", routine.wakeTime)
            .put("sleep_time", routine.sleepTime)
            .put("linked_task_id", routine.linkedTaskId)
            .put("payload", JSONObject()
                .put("objective", routine.objective ?: "")
                .put("lastEditedBy", "mobile")
                .put("editedAt", java.time.Instant.now().toString()))
            .toString()
            .toRequestBody(jsonType)
        val json = request("PUT", "$apiBase/routine/today", body)
        val payload = json.optJSONObject("payload")
        AdretRoutine(
            id = json.str("id"),
            date = json.optString("date", routine.date),
            wakeTime = json.str("wake_time"),
            sleepTime = json.str("sleep_time"),
            objective = payload?.str("objective"),
            linkedTaskId = json.str("linked_task_id"),
            editedAt = payload?.str("editedAt"),
            weekWorkLine = routine.weekWorkLine,
            study = routine.study,
            contests = routine.contests,
            blocks = routine.blocks,
        )
    }

    suspend fun pushRoutineState(routine: AdretRoutine, objectiveDone: Boolean = false): JSONObject =
        withContext(Dispatchers.IO) {
            val routineJson = JSONObject()
                .put("id", routine.id)
                .put("date", routine.date)
                .put("name", "Adret mobile routine")
                .put("wake_time", routine.wakeTime)
                .put("sleep_time", routine.sleepTime)
                .put("linked_task_id", routine.linkedTaskId)
                .put("payload", JSONObject().put("objective", routine.objective))

            val events = JSONArray()
            if (objectiveDone) {
                events.put(JSONObject().put("kind", "objective_done").put("payload", JSONObject()))
            }

            val body = JSONObject()
                .put("routines", JSONArray().put(routineJson))
                .put("objectives", JSONArray())
                .put("tasks", JSONArray())
                .put("events", events)
                .put("wellbeing", JSONArray())
                .toString()
                .toRequestBody(jsonType)
            request("POST", "$apiBase/sync/push", body)
        }

    private class CloudDown(cause: Throwable) : java.io.IOException(cause.message, cause)

    private fun request(
        method: String,
        url: String,
        body: RequestBody? = null,
        auth: Boolean = true,
        cloudOnly: Boolean = false,
    ): JSONObject {
        val text = execute(method, url.removePrefix(apiBase), body, auth, cloudOnly)
        return if (text.isBlank()) JSONObject() else JSONObject(text)
    }

    private fun requestArray(method: String, url: String): JSONArray {
        val text = execute(method, url.removePrefix(apiBase), null, auth = true, cloudOnly = false)
        return if (text.isBlank()) JSONArray() else JSONArray(text)
    }

    // Cloud first; on a network failure or a gateway error (server down),
    // the same call goes to the desktop hub over Wi-Fi. Errors the server
    // actually answered (401, 404, 422...) are returned as-is.
    private fun execute(method: String, path: String, body: RequestBody?, auth: Boolean, cloudOnly: Boolean): String {
        val key = path.substringBefore('?')
        val d = desk
        val alone = tokenProvider().isNullOrBlank() && lan?.linked != true
        val text = when {
            d == null || cloudOnly -> route(method, path, body, auth, cloudOnly)
            alone -> d.answer(method, path, body?.text())
            else -> {
                if (d.holdsWork) d.handOver()
                val canWait = d.canWait(method, key)
                try {
                    // Older edits first, or this answer would not include them.
                    if (d.waiting > 0 && (canWait || key in KEPT)) d.flush { route(it.method, it.path, it.body?.toRequestBody(jsonType), true, false) }
                    route(method, path, body, auth, false)
                } catch (e: Throwable) {
                    if (!canWait || !unreachable(e)) throw e
                    d.hold(method, path, body?.text())
                }
            }
        }
        if (method == "GET" && key in KEPT && text.isNotBlank()) cache?.edit()?.putString(key, text)?.apply()
        else if (method != "GET") keep(method, key, text)
        return text
    }

    private fun RequestBody.text(): String = okio.Buffer().also { writeTo(it) }.readUtf8()

    private fun unreachable(e: Throwable) = e is java.io.IOException || Regex("API (5\\d\\d|401)").containsMatchIn(e.message.orEmpty())

    // The kept lists follow every edit, so the app opens with it even when offline.
    private fun keep(method: String, path: String, text: String) {
        val list = listOf("/tasks", "/notes").firstOrNull { path == it || path.startsWith("$it/") } ?: return
        val old = cache?.getString(list, null)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: JSONArray()
        val row = if (method == "POST") runCatching { JSONObject(text) }.getOrNull()?.takeIf { it.has("id") } ?: return else null
        val id = row?.optString("id") ?: path.removePrefix("$list/")
        val rows = (0 until old.length()).mapNotNull { old.optJSONObject(it) }
        val at = rows.indexOfFirst { it.optString("id") == id }
        val next = when {
            row == null || row.optString("status") == "deleted" -> rows.filter { it.optString("id") != id }
            at < 0 -> listOf(row) + rows
            else -> rows.map { if (it.optString("id") == id) row else it }
        }
        cache?.edit()?.putString(list, JSONArray().apply { next.forEach { put(it) } }.toString())?.apply()
    }

    fun keptTasks(): List<AdretTask>? = kept("/tasks") { tasksFrom(JSONArray(it)) }
    fun keptNotes(): List<AdretNote>? = kept("/notes") { notesFrom(JSONArray(it)) }

    // Yesterday's goal and sittings are not today's; the alarm times still are.
    fun keptRoutine(): AdretRoutine? = kept("/routine/today") { routineFrom(JSONObject(it)) }?.let { r ->
        if (r.date == java.time.LocalDate.now().toString()) r else r.copy(objective = null, linkedTaskId = null, study = emptyList(), tips = emptyList())
    }

    private fun <T> kept(path: String, read: (String) -> T): T? =
        cache?.getString(path, null)?.let { runCatching { read(it) }.getOrNull() }

    private fun route(method: String, path: String, body: RequestBody?, auth: Boolean, cloudOnly: Boolean): String {
        val wifiReady = !cloudOnly && lan?.linked == true
        // Linked by code alone: there is no server to ask first.
        if (wifiReady && tokenProvider().isNullOrBlank()) return viaWifi(method, path, body, auth)
        val wifiFirst = wifiReady && System.currentTimeMillis() < cloudDownUntil
        if (wifiFirst) {
            runCatching { return viaWifi(method, path, body, auth) }
        }
        return try {
            viaCloud(method, path, body, auth).also { cloudDownUntil = 0L; lastRoute = "cloud" }
        } catch (down: CloudDown) {
            cloudDownUntil = System.currentTimeMillis() + 60_000
            if (!wifiReady || wifiFirst) throw down.cause ?: down
            try {
                viaWifi(method, path, body, auth)
            } catch (_: java.io.IOException) {
                throw down.cause ?: down
            }
        }
    }

    private fun viaCloud(method: String, path: String, body: RequestBody?, auth: Boolean): String {
        val builder = Request.Builder().url(apiBase + path)
        if (auth) tokenProvider()?.takeIf { it.isNotBlank() }?.let { builder.header("Authorization", "Bearer $it") }
        try {
            http.newCall(builder.method(method, body).build()).execute().use { response ->
                val text = response.body?.string().orEmpty()
                // 401 here means this phone's pairing is gone (e.g. a rebuilt server):
                // the desktop can still take the call over Wi-Fi until it is re-paired.
                if (response.code in 502..504 || response.code in 520..530 || response.code == 401) {
                    throw CloudDown(IllegalStateException("Adret API ${response.code}: $text"))
                }
                if (!response.isSuccessful) error("Adret API ${response.code}: $text")
                return text
            }
        } catch (e: java.io.IOException) {
            throw if (e is CloudDown) e else CloudDown(e)
        }
    }

    private fun viaWifi(method: String, path: String, body: RequestBody?, auth: Boolean): String {
        val link = lan ?: throw java.io.IOException("No Wi-Fi link")
        fun attempt(base: String): String {
            val builder = Request.Builder().url(base + path)
            if (auth) link.token?.let { builder.header("Authorization", "Bearer $it") }
            link.send(lanHttp, builder.method(method, body).build()).use { response ->
                val text = response.body?.string().orEmpty()
                if (!response.isSuccessful) error("Desktop (nearby) ${response.code}: $text")
                lastRoute = "wifi"
                return text
            }
        }
        val base = link.near() ?: throw java.io.IOException(link.missing())
        return try {
            attempt(base)
        } catch (e: java.io.IOException) {
            // The PC may have a new address on this network; ask, then retry once.
            val now = link.rediscover() ?: throw e
            attempt(now)
        }
    }
}
