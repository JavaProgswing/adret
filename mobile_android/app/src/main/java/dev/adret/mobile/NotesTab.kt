package dev.adret.mobile

import android.graphics.Color
import android.graphics.Typeface
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.LinearLayout
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

internal suspend fun MainActivity.pc(what: String, body: JSONObject = JSONObject()): JSONObject = withContext(Dispatchers.IO) { lanLink.desk(what, body) }
internal fun JSONArray?.rows(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
internal fun MainActivity.away(e: Throwable) = if (e is java.io.IOException) lanLink.missing() else e.message ?: "That did not work"

/** What saving came to: null when it went in, or the text that is there now instead. */
internal class Clash(val now: String)

/** A page to write on. Closing it saves; text that could not be saved comes back. */
internal fun MainActivity.openEditor(title: String, base: String, hint: String = "Write", typed: String = base, save: suspend (base: String, text: String) -> Clash?) {
    lateinit var field: EditText
    val sheet = openSheet(title) {
        val text = field.text.toString()
        if (text.trimEnd() != base.trimEnd()) scope.launch {
            runCatching { save(base, text) }
                .onSuccess { clash ->
                    if (clash == null) cheers.show("Saved", "", title, green)
                    else android.app.AlertDialog.Builder(this@openEditor).setTitle("Changed on your PC").setMessage("“$title” was edited there after you opened it.")
                        .setPositiveButton("Keep mine") { _, _ -> scope.launch { runCatching { save(clash.now, text) }.onFailure { openEditor(title, clash.now, hint, text, save) } } }
                        .setNegativeButton("Keep the PC's", null)
                        .setNeutralButton("Edit again") { _, _ -> openEditor(title, clash.now, hint, text, save) }.show()
                }
                .onFailure { cheers.show(away(it), "", "Your text is still here.", red); openEditor(title, base, hint, text, save) }
        }
    }
    sheet.head.addView(LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(label(title, 17f, textColor, true).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, WRAP, 1f))
        addView(linkText("Save") { sheet.close() }.apply { setPadding(dp(18), dp(12), 0, dp(12)) })
    })
    field = EditText(this).apply {
        setText(typed)
        this.hint = hint
        setHintTextColor(faint)
        setTextColor(textColor)
        background = null
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
        setLineSpacing(dp(4).toFloat(), 1f)
        gravity = Gravity.TOP
        minHeight = dp(280)
        setPadding(0, dp(6), 0, dp(24))
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        imeOptions = android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
    }
    sheet.body.addView(field, LinearLayout.LayoutParams(MATCH, WRAP))
    sheet.show()
    field.setSelection(field.text.length)
    focusAndType(field)
}

/** Said under a list when the PC could not be asked. */
internal fun MainActivity.awayRow(problem: String, again: () -> Unit): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(0, dp(10), 0, 0)
    addView(label(problem, 13f, muted, false))
    addView(linkText("Try again") { LanLink.moved(); again() })
}

/** Notes of this phone and every note on the PC. */
class NotesTab(private val a: MainActivity) {
    private var list: LinearLayout? = null
    private var chips: LinearLayout? = null
    private lateinit var search: EditText
    private var pc: JSONObject? = null
    private var folder: String? = null
    private var asked: Job? = null
    /** Why the PC gave no notes. Empty until it was asked and did not answer. */
    private var problem = ""
    private var limit = 30

    private val BOX = Regex("^\\[[ xX]] ")
    private class Row(val id: String, val title: String, val preview: String, val where: String, val day: LocalDate?, val boxes: Int, val done: Int, val mine: AdretNote?)

    fun build(): LinearLayout = a.tabColumn {
        with(a) {
            search = input("Search notes").apply { onText { limit = 30; draw(); if (lanLink.joined) load(350) } }
            addView(search, LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(6) })
            chips = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, 0, 0, dp(10)) }
            addView(chips)
            list = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
            addView(list)
        }
        draw()
    }

    fun shown() {
        if (pc == null && a.lanLink.joined) pc = kept.get("notes")
        draw()
        if (a.lanLink.joined) load(0)
    }
    private val kept by lazy { Kept(a) }

    private fun load(wait: Long) {
        asked?.cancel()
        asked = a.scope.launch {
            delay(wait)
            val q = search.text.toString().trim()
            runCatching { a.pc("notes/list", JSONObject().apply { if (q.isNotBlank()) put("q", q); folder?.let { put("folder", it) } }) }
                .onSuccess { pc = it; problem = ""; if (q.isBlank() && folder == null) kept.put("notes", it); draw() }
                // The list that is already here stays: old notes help more than none.
                .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; problem = a.away(it); draw() }
        }
    }

    private fun day(iso: String?) = iso?.let { s -> runCatching { Instant.parse(s).atZone(ZoneId.systemDefault()).toLocalDate() }.getOrNull() ?: runCatching { LocalDate.parse(s.take(10)) }.getOrNull() }

    private fun rows(): List<Row> {
        val q = search.text.toString().trim().lowercase()
        val there = pc?.optJSONArray("notes").rows().map {
            Row(it.optString("id"), it.optString("title"), it.optString("preview"), it.optString("folder"), day(it.optString("updated_at")), it.optInt("boxes"), it.optInt("done"), null)
        }
        // A phone note that already reached the PC is that one.
        val filed = there.filter { it.where == "Phone" }.map { it.title.lowercase() }.toSet()
        val here = a.notes.filter { it.body.isNotBlank() && folder == null && (q.isBlank() || q in it.body.lowercase() || q in it.title.orEmpty().lowercase()) }.map { n ->
            val title = titleOf(n)
            val boxes = n.body.lines().mapIndexedNotNull { i, l -> Notes.box(i, l) }
            Row(n.id.orEmpty(), title, n.body.lines().map { it.trim().trimStart('#', '-', '*', '>', ' ').replace(BOX, "") }.filter { it.isNotBlank() && it != title }.joinToString(" ").take(140), "", day(n.updatedAt) ?: day(n.date), boxes.size, boxes.count { it.done }, n)
        }.filter { it.title.lowercase() !in filed }
        return if (q.isBlank()) (here + there).sortedByDescending { it.day ?: LocalDate.MIN } else here + there
    }

    fun draw() {
        val box = list ?: return
        Motion.redraw(box) { with(a) {
            box.removeAllViews()
            val rows = rows()
            chips?.let { bar ->
                bar.removeAllViews()
                val folders = pc?.optJSONArray("folders").rows()
                if (folders.size > 1) {
                    fun name(path: String) = path.substringAfterLast('/')
                    fun choose(path: String?) { folder = path; limit = 30; draw(); load(0) }
                    bar.addView(chooser(folder?.let { name(it) } ?: "All notes") { at ->
                        menu(at, listOf(Pick("All notes", on = folder == null) { choose(null) }) +
                            folders.map { f -> f.optString("name").let { p -> Pick(name(p), "${f.optInt("count")}", on = p == folder) { choose(p) } } })
                    })
                }
            }
            val q = search.text.toString().trim()
            search.visibility = if (rows.size > 5 || q.isNotBlank() || pc != null) View.VISIBLE else View.GONE
            if (pc != null && (pc?.optInt("total") ?: 0) > 0) box.addView(linkRow(if (q.isBlank()) "Ask your notes" else "Ask “${q.take(28)}”", label("", 13f, muted, false), "spark") { ask(null, null, q) })
            if (rows.isEmpty()) box.addView(emptyState(if (q.isBlank()) "No notes yet" else "No notes match", if (q.isBlank()) R.drawable.spot_note else 0))
            rows.take(limit).forEach { box.addView(row(it)) }
            if (rows.size > limit) box.addView(linkText("Show more") { limit += 40; draw() })
            if (lanLink.joined && problem.isNotBlank()) box.addView(awayRow(problem) { problem = ""; draw(); load(0) })
        } }
    }

    private fun row(r: Row): View = with(a) {
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = rippleRounded(panel, dp(18), edge)
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(16), dp(12), dp(16), dp(12))
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    addView(label(r.title, 15f, textColor, true).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, WRAP, 1f))
                    r.day?.let { addView(label(prettyDay("$it"), 12f, faint, false).apply { setPadding(dp(12), 0, 0, 0) }) }
                })
                if (r.preview.isNotBlank()) addView(label(r.preview, 13f, muted, false).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
                val small = listOfNotNull(r.where.substringAfterLast('/').ifBlank { null }, if (r.boxes > 0) "${r.done} of ${r.boxes} ticked" else null)
                if (small.isNotEmpty()) addView(label(small.joinToString("  ·  "), 12f, faint, false).apply { setPadding(0, dp(2), 0, 0) })
            })
            Motion.key(this, (if (r.mine != null) "m" else "p") + r.id)
            setOnClickListener { hapticTap(this); if (r.mine != null) open(r.mine) else openPc(r.id, r.title) }
        }
    }

    private fun titleOf(n: AdretNote) = n.title?.takeIf { it.isNotBlank() } ?: n.body.trim().lines().firstOrNull().orEmpty().trimStart('#', ' ').take(60).ifBlank { "Untitled" }

    // ── one note ─────────────────────────────────────────────────────────────
    private fun page(title: String, small: String, body: String, tick: (Box) -> Unit, actions: List<Triple<String, Int, () -> Unit>>) = with(a) {
        val sheet = openSheet(title)
        sheet.head.addView(label(title, 20f, textColor, true).apply { setPadding(0, dp(4), 0, dp(if (small.isBlank()) 8 else 0)) })
        if (small.isNotBlank()) sheet.head.addView(label(small, 12.5f, faint, false).apply { setPadding(0, 0, 0, dp(8)) })
        val holder = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; minimumHeight = dp(240) }
        fun show(text: String) { holder.removeAllViews(); holder.addView(if (text.isBlank()) label("Nothing written yet", 14f, muted, false) else markdown(text, title, tick)) }
        show(body)
        sheet.body.addView(holder, LinearLayout.LayoutParams(MATCH, WRAP))
        sheet.foot.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(10))
            actions.forEachIndexed { i, (name, color, run) ->
                if (i == actions.lastIndex) { addView(View(context), LinearLayout.LayoutParams(0, 1, 1f)); addView(actionButton(name) { sheet.close(); run() }) }
                else addView(linkText(name, color) { sheet.close(); run() }.apply { setPadding(0, dp(12), dp(22), dp(12)) }.fits(1.35f))
            }
        })
        sheet.show()
        ::show
    }

    fun open(note: AdretNote): Unit = with(a) {
        var now = note
        lateinit var show: (String) -> Unit
        show = page(titleOf(note), prettyDay(note.date), note.body, { box ->
            now = now.copy(body = Notes.ticked(now.body, box))
            show(now.body)
            runTask("") { keep(client().saveNote(now)) }
        }, listOf(
            Triple("Delete", red) { runTask("") { note.id?.let { client().deleteNote(it) }; notes = notes.filter { it.id != note.id }; draw()
                cheers.show("Deleted", "", titleOf(note), red, undo = { runTask("") { keep(client().saveNote(note)) } }) } },
            Triple("Make a task", muted) { addTaskFromText(titleOf(note), "Task added") },
            Triple("Edit", accent) { edit(now) },
        ))
    }

    private fun keep(saved: AdretNote) { a.notes = listOf(saved) + a.notes.filter { it.id != saved.id }; draw() }

    private fun edit(note: AdretNote) = a.openEditor(titleOf(note), note.body) { _, text -> keep(a.client().saveNote(note.copy(body = text.trim()))); null }

    fun create() = with(a) {
        val name = input("Title").apply {
            background = null; onFocusChangeListener = null; setPadding(0, 0, 0, 0)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f); typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        }
        val field = EditText(this).apply {
            hint = "Write"; setHintTextColor(faint); setTextColor(textColor); background = null; gravity = Gravity.TOP; minHeight = dp(260)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f); setLineSpacing(dp(4).toFloat(), 1f); setPadding(0, dp(6), 0, dp(24))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        }
        // Kept until it is saved, so a closed app or a call does not lose it.
        val draft = getSharedPreferences("drafts", 0)
        name.setText(draft.getString("title", "")); field.setText(draft.getString("body", ""))
        fun hold(title: String, body: String) = draft.edit().putString("title", title).putString("body", body).apply()
        name.onText { hold(it, field.text.toString()) }
        field.onText { hold(name.text.toString(), it) }
        val into = folder
        val sheet = openSheet("New note") {
            val body = field.text.toString().trim(); val title = name.text.toString().trim()
            if (body.isNotBlank() || title.isNotBlank()) scope.launch {
                val made = runCatching {
                    val there = if (pc == null) null else runCatching { pc("notes/create", JSONObject().put("title", title).put("body", body).apply { into?.let { put("folder", it) } }) }.onFailure { if (it !is java.io.IOException) throw it }.getOrNull()
                    if (there == null) keep(client().saveNote(AdretNote(null, "${LocalDate.now()}", title.ifBlank { body.lines().first().trimStart('#', ' ').take(80) }, body.ifBlank { title }, "day_note", "mobile", null)))
                    else load(0)
                }
                made.onSuccess { hold("", ""); cheers.show("Saved", "", title.ifBlank { body.lines().first().take(40) }, green) }.onFailure { cheers.show(away(it), "", "Your draft is kept.", red) }
            }
        }
        sheet.head.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(name, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(linkText("Save") { sheet.close() }.apply { setPadding(dp(18), dp(12), 0, dp(12)) })
        })
        sheet.body.addView(field, LinearLayout.LayoutParams(MATCH, WRAP))
        sheet.show()
        focusAndType(if (name.text.isBlank()) name else field)
    }

    private fun openPc(id: String, title: String): Unit = with(a) {
        scope.launch {
            val note = runCatching { pc("notes/open", JSONObject().put("id", id)) }.getOrElse { cheers.show(away(it), "", title, red); return@launch }
            var body = note.optString("body")
            lateinit var show: (String) -> Unit
            show = page(note.optString("title"), listOf(note.optString("folder"), note.optString("updated_at").let { day(it) }?.let { prettyDay("$it") }.orEmpty()).filter { it.isNotBlank() }.joinToString("  ·  "), body, { box ->
                scope.launch {
                    runCatching { pc("notes/line", JSONObject().put("id", id).put("action", "tick").put("line", box.line).put("raw", box.raw)) }
                        .onSuccess { body = it.getJSONObject("note").optString("body"); if (it.optBoolean("changed")) cheers.show("This note changed on your PC", "", "Showing it as it is now.", accent); show(body); load(0) }
                        .onFailure { cheers.show(away(it), "", "", red); show(body) }
                }
            }, listOf(
                Triple("Ask", accent) { ask(id, title, "") },
                Triple("Add to it", accent) { openEditor("Add to $title", "", "Goes at the end of the note") { _, text -> pc("notes/append", JSONObject().put("id", id).put("text", text)); load(0); null } },
                Triple("Edit", accent) { openEditor(title, body) { base, text ->
                    val r = pc("notes/save", JSONObject().put("id", id).put("base", base).put("body", text))
                    if (r.optBoolean("changed")) Clash(r.getJSONObject("note").optString("body")) else { load(0); null }
                } },
            ))
        }
    }

    // ── questions, answered on the PC ────────────────────────────────────────
    private fun ask(id: String?, title: String?, first: String): Unit = with(a) {
        val sheet = openSheet("Ask")
        sheet.head.addView(label(title ?: "Ask your notes", 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(10)); maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; minimumHeight = dp(200); setPadding(0, dp(10), 0, 0) }
        val field = input(if (id == null) "What do you want to know?" else "Ask about this note").apply { setText(first) }
        var job: Job? = null
        fun send(task: String?) {
            val q = field.text.toString().trim()
            if (task == null && q.isBlank()) return
            hideKeyboard()
            job?.cancel()
            out.removeAllViews()
            out.addView(label("Reading your notes…", 14f, muted, false).apply { if (Motion.on) android.animation.ObjectAnimator.ofFloat(this, "alpha", 1f, .4f).apply { duration = 700; repeatMode = android.animation.ValueAnimator.REVERSE; repeatCount = -1; start() } })
            job = scope.launch {
                val got = runCatching { pc("notes/ask", JSONObject().apply { id?.let { put("id", it) }; if (task != null) put("task", task) else put("question", q) }) }
                if (!sheet.isAttachedToWindow) return@launch
                out.removeAllViews()
                got.onSuccess { r ->
                    val text = r.optString("text").trim()
                    out.addView(markdown(text))
                    r.optJSONArray("sources").rows().forEach { s -> out.addView(linkText(s.optString("title"), accent) { sheet.close(); openPc(s.optString("id"), s.optString("title")) }) }
                    if (id != null) out.addView(linkText("Add this to the note") {
                        scope.launch { runCatching { pc("notes/append", JSONObject().put("id", id).put("text", (r.optString("heading").ifBlank { q }).let { h -> if (h.isBlank()) text else "## $h\n\n$text" })) }
                            .onSuccess { sheet.close(); cheers.show("Added", "", title.orEmpty(), green); load(0) }.onFailure { cheers.show(away(it), "", "", red) } }
                    })
                }.onFailure { out.addView(label(away(it), 14f, muted, false)) }
            }
        }
        field.setOnEditorActionListener { _, _, _ -> send(null); true }
        sheet.head.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(field, LinearLayout.LayoutParams(0, WRAP, 1f).also { it.marginEnd = dp(8) })
            addView(actionButton("Ask") { send(null) })
        })
        if (id != null) sheet.head.addView(chips(listOf("Summary" to "summary", "Quiz me" to "quiz", "What is missing" to "gaps").map { (n, t) -> Triple(n, false) { send(t) } }).apply { setPadding(0, dp(10), 0, 0) })
        sheet.body.addView(out, LinearLayout.LayoutParams(MATCH, WRAP))
        sheet.show()
        if (first.isNotBlank()) send(null) else if (id == null) focusAndType(field)
    }
}
