package dev.adret.mobile

import android.graphics.Color
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

private const val FULL = ViewGroup.LayoutParams.MATCH_PARENT
private const val FIT = ViewGroup.LayoutParams.WRAP_CONTENT

/** A change the PC worked out, still to be confirmed. */
private class Change(val label: String, val note: String, val changes: JSONArray, val add: JSONArray)

/** Find, add, change or ask from one line. The phone does the first three alone; the PC adds the rest. */
internal fun MainActivity.openSearch() {
    val sheet = openSheet("Search")
    val field = input("Search, add or say a change")
    val results = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; minimumHeight = dp(260); setPadding(0, dp(10), 0, 0) }
    var asked: Job? = null
    var thread: String? = null
    var remote: Pair<String, List<Change>> = "" to emptyList()
    var canPlan = false
    var slot: JSONObject? = null
    var planFor: String? = null
    var nextAsk: (String) -> Unit = {}
    var asking = ""
    var redrawAll: () -> Unit = {}
    var typed = ""
    val places = places()

    fun row(id: String, kind: String, title: String, detail: String, action: String? = null, hue: Float? = null, run: () -> Unit) {
        results.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(54)
            background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
            addView(tile(kind, false, hue))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, FIT, 1f)
                addView(label(title, 14.5f, textColor, false).apply { maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END })
                if (detail.isNotBlank()) addView(label(detail, 12f, muted, false).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
            })
            if (action != null) addView(label(action, 13.5f, accent, true).apply { setPadding(dp(12), 0, dp(2), 0) })
            Motion.key(this, id)
            setOnClickListener { hapticTap(this); run() }
        }, LinearLayout.LayoutParams(FULL, FIT))
    }

    fun pc(what: String, body: JSONObject, waiting: String, use: (JSONObject) -> Unit) {
        asked?.cancel()
        hideKeyboard()
        results.removeAllViews()
        val wait = label(waiting, 14f, muted, false).apply { setPadding(0, dp(16), 0, dp(16)) }
        results.addView(wait)
        if (Motion.on) wait.animate().alpha(.45f).setDuration(700).withEndAction(object : Runnable {
            override fun run() { if (wait.isAttachedToWindow) wait.animate().alpha(if (wait.alpha < .7f) 1f else .45f).setDuration(700).withEndAction(this).start() }
        }).start()
        asked = scope.launch {
            val got = withContext(Dispatchers.IO) { runCatching { lanLink.quick(what, body) } }
            if (!sheet.isAttachedToWindow) return@launch
            results.removeAllViews()
            got.onSuccess(use).onFailure { e -> results.addView(awayRow(away(e)) { pc(what, body, waiting, use) }) }
        }
    }

    fun apply(c: Change) = pc("apply", JSONObject().put("label", c.label).put("changes", c.changes).put("add", c.add), "Changing…") {
        sheet.close()
        takeTasks(it)
        cheers.show(c.label, tone = accent, undo = { scope.launch { withContext(Dispatchers.IO) { runCatching { lanLink.quick("undo", JSONObject()) } }.onSuccess { r -> takeTasks(r) } } })
    }

    fun preview(c: Change) {
        hideKeyboard()
        asked?.cancel()
        Motion.redraw(results) {
            results.removeAllViews()
            results.addView(label(c.label, 16f, textColor, true).apply { setPadding(0, dp(6), 0, dp(4)) })
            if (c.note.isNotBlank()) results.addView(label(c.note, 13f, muted, false).apply { setPadding(0, 0, 0, dp(4)) })
            fun line(id: String, title: String, detail: String) = results.addView(LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(8), 0, dp(8))
                addView(label(title, 14.5f, textColor, false))
                if (detail.isNotBlank()) addView(label(detail, 12.5f, accent, false))
                Motion.key(this, id)
            })
            for (i in 0 until c.changes.length()) c.changes.optJSONObject(i)?.let { o ->
                line("c${o.optInt("id")}", o.optString("title"), listOf(o.optString("from"), o.optString("to")).filter { it.isNotBlank() && it != "null" }.joinToString("  →  "))
            }
            for (i in 0 until c.add.length()) c.add.optJSONObject(i)?.let { o -> line("a$i", o.optString("title"), "New, " + (o.optString("deadline").takeIf { it.length >= 10 }?.let { dueLabel(it) } ?: "no date")) }
            results.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL or Gravity.END
                setPadding(0, dp(8), 0, dp(4))
                addView(linkText("Not now", muted) { redrawAll() }.apply { setPadding(0, dp(12), dp(18), dp(12)) })
                addView(actionButton("Apply") { apply(c) })
            }, LinearLayout.LayoutParams(FULL, FIT))
        }
    }

    fun changes(json: JSONObject): List<Change> {
        val arr = json.optJSONArray("edits") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map {
            Change(it.optString("label"), it.optString("note"), it.optJSONArray("changes") ?: JSONArray(), it.optJSONArray("add") ?: JSONArray())
        }
    }

    /** A receipt with a way back, for what went into the schedule. */
    fun saved(json: JSONObject) {
        sheet.close()
        takeBlocks(json)
        if (json.has("tasks")) takeTasks(json)
        val ids = json.optJSONArray("ids")
        cheers.show(json.optString("label"), tone = accent, undo = if (ids == null) null else ({
            scope.launch { withContext(Dispatchers.IO) { runCatching { lanLink.desk("plan/undo", JSONObject().put("ids", ids)) } }.onSuccess { takeBlocks(it) } }
        }))
    }

    /** What an answer proposed: a day, a change, a timer, a task to open, or one thing to save. */
    fun offer(d: JSONObject, reply: String) {
        val title = d.optString("title")
        when (d.optString("kind")) {
            "plan" -> { sheet.close(); openDayPlan(d.optString("date")) }
            "edit" -> preview(Change(d.optString("label"), d.optString("note"), d.optJSONArray("changes") ?: JSONArray(), d.optJSONArray("add") ?: JSONArray()))
            "timer" -> row("offer", "timer", title, "${d.optInt("minutes")} min", "Start") { sheet.close(); startFocusOn(title, d.optInt("minutes", 25)) }
            "open" -> tasks.firstOrNull { it.id == d.optString("id") }.let { t ->
                if (t == null) results.addView(label("“$title” is not on this phone yet. Sync, then try again.", 14f, muted, false).apply { setPadding(0, dp(16), 0, dp(16)) })
                else row("offer", "task", t.title, "Break it into steps there", "Open") { sheet.close(); openTaskSheet(t) }
            }
            "do" -> row("offer", d.optString("tile"), title, d.optString("detail"), d.optString("action").ifBlank { "Add" }) { pc("do", JSONObject().put("reply", reply), "Saving…") { saved(it) } }
            else -> results.addView(label("That one is done on your PC.", 14f, muted, false).apply { setPadding(0, dp(16), 0, dp(16)) })
        }
    }

    fun nothing(line: String, again: String) {
        results.addView(label(line, 14.5f, textColor, false).apply { setPadding(0, dp(12), 0, dp(4)) })
        results.addView(linkText("Ask again") { nextAsk(again) }.apply { setPadding(0, dp(12), 0, dp(12)) })
    }

    fun ask(text: String) {
        asking = text
        pc("ask", JSONObject().put("text", text).apply { thread?.let { put("thread", it) } }, "Asking your PC…") { json ->
            thread = json.optString("thread").ifBlank { null }
            json.optJSONObject("draft")?.let { offer(it, json.optString("reply")); return@pc }
            if (json.optString("text").isBlank()) { nothing("Your PC had no answer to that.", text); return@pc }
            results.addView(label("", 14.5f, textColor, false).apply {
                this.text = styled(json.optString("text").trim())
                setTextIsSelectable(true)
                setPadding(0, dp(12), 0, dp(12))
                setLineSpacing(dp(4).toFloat(), 1f)
                if (Motion.on) { alpha = 0f; animate().alpha(1f).setDuration(260).start() }
            })
            val next = json.optJSONArray("next")
            for (i in 0 until (next?.length() ?: 0)) next?.optJSONObject(i)?.let { n ->
                results.addView(linkText(n.optString("label")) { nextAsk(n.optString("send")) }.apply { setPadding(0, dp(12), 0, dp(12)) })
            }
        }
    }
    nextAsk = { ask(it) }

    fun draw(text: String) = Motion.redraw(results) {
        results.removeAllViews()
        val open = tasks.filter { it.status != "done" && it.status != "archived" }
        if (text.isBlank()) {
            if (lanLink.joined && open.isNotEmpty()) row("day", "calendar", "Plan my day", "") { sheet.close(); openDayPlan() }
            open.sortedWith(compareBy({ it.dueAt ?: "9" }, { it.priority ?: 3 })).take(5).forEach { t ->
                row("t${t.id}", t.icon ?: Kinds.of(t.title, t.courseCode) ?: "task", t.title, t.dueAt?.let { dueLabel(it) }.orEmpty(), hue = t.hue ?: listHue(t.category)) { sheet.close(); openTaskSheet(t) }
            }
            return@redraw
        }
        val edits = if (remote.first == text) remote.second else emptyList()
        edits.forEachIndexed { i, c ->
            row("e$i", "spark", c.label, c.note, if (c.changes.length() + c.add.length() > 1) "See" else "Apply") { if (c.changes.length() + c.add.length() > 1) preview(c) else apply(c) }
        }
        val more = TaskText.more(text)
        val on = focus.open
        if (more != null && on != null) { row("more", "timer", "$more more minutes", on, "Extend") { sheet.close(); focus.extend(more) }; return@redraw }
        val here = focus.phone.running
        if (here != null && TaskText.asksLeft(text)) {
            val left = ((here.endsAt - System.currentTimeMillis() + 59_999) / 60_000).coerceAtLeast(0)
            row("left", "timer", "$left min left", here.title) { sheet.close(); activityTab.turnTo("Focus"); selectTab("activity") }
            return@redraw
        }
        val fresh = remote.first == text
        if (fresh) planFor?.let { day -> row("day", "calendar", "Plan the day", "", "See") { sheet.close(); openDayPlan(day) } }
        if (fresh) slot?.let { s -> row("slot", "calendar", s.optString("title"), s.optString("detail"), "Schedule") { pc("slot", JSONObject().put("text", text), "Saving…") { saved(it) } } }
        val order = if (edits.isEmpty()) TaskText.order(text, tasks) else null
        order?.let { o ->
            val what = if (o.tasks.size == 1) o.tasks[0].title else "${o.tasks.size} tasks"
            row("order", "spark", if (o.verb == "done") "Mark $what done" else "Move $what to ${midLine(dueLabel(o.due!!))}", "", "Apply") {
                sheet.close()
                if (o.verb == "done" && o.tasks.size == 1) finishTask(o.tasks[0])
                else changeTasks(o.tasks.map { t ->
                    t to if (o.verb == "done") t.copy(status = "done") else t.copy(dueAt = if (o.due!!.length > 10) o.due else o.due + t.dueAt.orEmpty().drop(10))
                }, if (o.verb == "done") "Marked done" else "Moved to ${midLine(dueLabel(o.due!!))}", what)
            }
        }
        val words = text.lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }
        fun hit(vararg on: String?) = on.joinToString(" ") { it.orEmpty() }.lowercase().let { all -> words.all { it in all } }
        tasks.filter { it.status != "archived" && hit(it.title, it.category, it.courseCode, it.steps.joinToString(" ") { s -> s.text }) }
            .sortedBy { it.status == "done" }.take(6).forEach { t ->
                row("t${t.id}", t.icon ?: Kinds.of(t.title, t.courseCode) ?: "task", t.title, if (t.status == "done") "Done" else t.dueAt?.let { dueLabel(it) }.orEmpty(), hue = t.hue ?: listHue(t.category)) { sheet.close(); openTaskSheet(t) }
            }
        notes.filter { hit(it.title, it.body) }.take(4).forEach { n ->
            row("n${n.id}", "pen", n.title ?: n.body.take(60), "Note, " + dayLabel(n.date)) { sheet.close(); selectTab("notes"); notesTab.open(n) }
        }
        if (text.length > 1) places.filter { it.fits(words) }.sortedByDescending { it.title.startsWith(text, ignoreCase = true) }.take(4).forEach { p ->
            row("p${p.title}", p.tile, p.title, p.where) { sheet.close(); p.open() }
        }
        val question = text.endsWith("?") || Regex("^(?:what|when|where|why|how|which|who|am i|do i|did i|should i|is|are|explain|summari[sz]e)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)
        val read = TaskText.read(text)
        if (edits.isEmpty() && order == null && !canPlan && !(fresh && (planFor != null || slot != null)) && !(question && lanLink.joined)) row("add", "task", "Add “${read.title}”", meaning(read), "Add") { if (addTaskFromText(text)) sheet.close() }
        if (lanLink.joined) {
            if (canPlan && edits.isEmpty()) row("plan", "calendar", "Change my plan", "Shows the changes first") {
                pc("read", JSONObject().put("text", text).put("think", true), "Working out a plan…") { json ->
                    changes(json).firstOrNull()?.let { preview(it) } ?: results.addView(label("Nothing needs to move.", 14f, muted, false).apply { setPadding(0, dp(16), 0, dp(16)) })
                }
            }
            row("ask", "chat", "Ask", "“$text”") { ask(text) }
        }
    }

    redrawAll = { draw(field.text.toString().trim()) }
    field.imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_EXTRACT_UI
    field.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
    field.onText { raw ->
        val text = raw.trim()
        // Some keyboards write the last word again when they close. That is no new search and must not end the one that runs.
        if (text == typed) return@onText
        typed = text
        asked?.cancel()
        canPlan = false; slot = null; planFor = null; asking = ""
        draw(text)
        if (lanLink.joined && text.length > 3) asked = scope.launch {
            delay(260)
            val got = withContext(Dispatchers.IO) { runCatching { lanLink.quick("read", JSONObject().put("text", text)) } }.getOrNull() ?: return@launch
            if (field.text.toString().trim() != text) return@launch
            remote = text to changes(got)
            canPlan = got.optBoolean("plan")
            slot = got.optJSONObject("slot")
            planFor = got.optString("day").takeIf { it.length == 10 }
            if (remote.second.isNotEmpty() || canPlan || slot != null || planFor != null) draw(text)
        }
    }
    // The first thing found. Under an answer that would be a follow-up, so there it asks the same again.
    field.setOnEditorActionListener { _, _, _ ->
        val text = field.text.toString().trim()
        if (text.isNotEmpty()) { if (text == asking) ask(text) else results.getChildAt(0)?.performClick() }
        true
    }
    sheet.head.addView(field, LinearLayout.LayoutParams(FULL, FIT))
    sheet.body.addView(results, LinearLayout.LayoutParams(FULL, FIT))
    draw("")
    sheet.show()
    focusAndType(field)
}

/** The few marks an answer uses: bold, headings and bullets. */
private fun styled(markdown: String): CharSequence {
    val out = android.text.SpannableStringBuilder()
    markdown.lines().forEachIndexed { i, raw ->
        if (i > 0) out.append("\n")
        val heading = raw.trimStart().startsWith("#")
        val line = raw.trimEnd().replace(Regex("^\\s*#+ *"), "").replace(Regex("^\\s*[-*] +"), "•  ")
        line.split("**").forEachIndexed { n, part ->
            val from = out.length
            out.append(part.replace(Regex("\\\\([\\\\*_\\[\\]<>~`])"), "$1").replace("`", ""))
            if ((n % 2 == 1 || heading) && out.length > from) out.setSpan(android.text.style.StyleSpan(android.graphics.Typeface.BOLD), from, out.length, 0)
        }
    }
    return out
}

/** The PC answers a change with its fresh task list, so the phone does not wait for the next sync. */
private fun MainActivity.takeTasks(json: JSONObject) {
    val rows = json.optJSONArray("tasks") ?: run { refreshFromServer(); return }
    val was = tasks.associate { it.id to it.dueAt }
    tasks = client().readTasks(rows)
    tasks.filter { was[it.id] != it.dueAt }.forEach { t -> t.id?.let { touched.add(it) } }
    TaskReminderScheduler.reconcile(this, tasks)
    renderTasks()
}
