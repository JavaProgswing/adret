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
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val PAGE = 12

/** The same ones the desktop asks. */
private val QUESTIONS = listOf(
    "What mattered today?", "What gave or drained energy?", "What should tomorrow know?",
    "What went better than expected?", "What are you still thinking about?",
)

/** The start of a page without the marks that shape it. */
private fun plain(text: String) = text.replace(Regex("""!?\[\[?([^\]]*)]]?(\([^)]*\))?"""), "$1").replace(Regex("""(?m)^\s*(#+|>|[-*+]( \[.])?|\d+\.)\s+"""), "")
    .replace(Regex("""\*\*(\d\d:\d\d)\*\*"""), "").replace(Regex("[*`]"), "").replace(Regex("""\s+"""), " ").trim()

/** One written day in the list of earlier ones. */
private class Past(val date: LocalDate, val text: String, val voice: Boolean, val files: Int)

/** The journal by day: what was written here, and the PC's own page once its passcode is given. */
class JournalTab(private val a: MainActivity) {
    val pc by lazy { PcJournal(a.lanLink) }
    private var column: LinearLayout? = null
    private var day: LocalDate = LocalDate.now()
    private var month = false
    private var pcDays: Map<String, JSONObject> = emptyMap()
    private var page: JSONObject? = null
    private var pageError: String? = null
    val built get() = column != null
    /** One lock for the whole journal: the PIN, or the PC's passcode, opens entries and the chat. */
    private val readable get() = a.journalUnlocked || pc.open
    val date get() = "$day"

    fun build(): LinearLayout = a.tabColumn { column = this }

    /** Leaving the app closes both locks. */
    fun lock() { page = null; pcDays = emptyMap(); pageError = null; if (pc.open) a.scope.launch { pc.lock() } }

    fun draw() {
        val col = column ?: return
        // A redraw while typing (sync, recording) must not lose the cursor.
        val typing = (a.currentFocus as? EditText)?.takeIf { it.tag == "journal" }
        val cursor = typing?.selectionStart ?: -1
        if (typing == null) Motion.redraw(col) { fill(col) } else fill(col)
        if (typing != null) col.findViewWithTag<EditText>("journal")?.let { it.requestFocus(); it.setSelection(cursor.coerceIn(0, it.text.length)) }
    }

    private fun show(d: LocalDate) { if (d > LocalDate.now()) return; day = d; page = null; pageError = null; draw(); if (pc.open) loadPage() }

    private var ask = LocalDate.now().dayOfMonth
    private var shown = PAGE

    private fun fill(col: LinearLayout): Unit = with(a) {
        col.removeAllViews()
        val today = LocalDate.now()
        val entries = journal.all()
        val written = entries.map { it.date }.toSet() + pcDays.keys
        col.addView(calendar(written, streak(written)))

        val mine = entries.filter { it.date == "$day" && !(page != null && it.onDesktop) }
        if (day == today && "$day" !in written && !journalBusy) col.addView(question()) else col.addView(composeJournal(day))

        // Writing needs no PIN; reading does.
        if (!readable) {
            if (entries.isNotEmpty() || lanLink.joined) col.addView(locked(entries.size))
            else if (day != today) col.addView(emptyState("Nothing written that day", R.drawable.spot_book))
        } else {
            col.addView(sectionTitle(dayName(day), if (journal.pinHash != null || pc.open) "Lock" else null) { journalUnlocked = false; lock(); draw() }.apply { setPadding(dp(4), 0, dp(4), dp(2)) })
            if (mine.isNotEmpty()) col.addView(group { mine.sortedBy { it.createdAt }.forEach { addView(entry(it)) } }.apply { (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10) })
            val there = page
            when {
                !pc.open -> {
                    if (mine.isEmpty()) col.addView(emptyState("Nothing written here", R.drawable.spot_book))
                    if (lanLink.joined) col.addView(linkRow("The page on your PC", label("Locked", 13f, muted, false), "laptop") { askPasscode() })
                }
                there == null -> col.addView(if (pageError != null) awayRow(pageError!!) { pageError = null; draw(); loadPage() } else label("Opening the page…", 14f, faint, false).apply { setPadding(dp(4), dp(12), 0, dp(16)) })
                else -> col.addView(card {
                    setPadding(dp(16), dp(6), dp(16), dp(14))
                    (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
                    val blank = there.optString("body").isBlank()
                    addView(LinearLayout(context).apply {
                        gravity = Gravity.CENTER_VERTICAL
                        addView(label("On your PC" + there.optInt("files").let { if (it > 0) ", $it ${if (it == 1) "file" else "files"}" else "" }, 13f, muted, false), LinearLayout.LayoutParams(0, WRAP, 1f))
                        addView(linkText(if (blank) "Write" else "Edit") { edit(there) }.apply { setPadding(dp(18), dp(12), 0, dp(12)) })
                    })
                    addView(if (blank) label("Nothing written that day", 14f, muted, false) else markdown(there.optString("body")))
                })
            }
        }
        // It answers from the PC, so it is only here once one is linked.
        if (lanLink.joined) col.addView(linkRow("Talk it through", label("", 13f, muted, false), "chat") { unlock { openTalk() } })
        if (readable) earlier(col, entries)
    }

    /** Days in a row up to today, or to yesterday while today is still open. */
    private fun streak(written: Set<String>): Int {
        var d = LocalDate.now(); if ("$d" !in written) d = d.minusDays(1)
        var n = 0
        while ("$d" in written) { n++; d = d.minusDays(1) }
        return n
    }

    // ── starting ─────────────────────────────────────────────────────────────
    /** An empty day starts from a question, not from an empty box. */
    private fun question(): View = with(a) {
        val text = QUESTIONS[ask % QUESTIONS.size]
        card {
            setPadding(dp(18), dp(18), dp(18), dp(8))
            (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
            addView(label(text, 21f, textColor, true).apply { setLineSpacing(dp(4).toFloat(), 1f); minLines = 2; letterSpacing = -0.01f }.heading())
            addView(space(12))
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                fun pick(name: String, icon: Int, run: () -> Unit) = LinearLayout(context).apply {
                    gravity = Gravity.CENTER
                    minimumHeight = dp(48)
                    setPadding(dp(14), 0, dp(16), 0)
                    background = rippleRounded(panel2, dp(14), Color.TRANSPARENT)
                    addView(ImageView(context).apply { setImageResource(icon); imageTintList = android.content.res.ColorStateList.valueOf(accent) }, LinearLayout.LayoutParams(dp(18), dp(18)).also { it.marginEnd = dp(8) })
                    addView(label(name, 14f, textColor, true).apply { maxLines = 1 }.fits(1.15f))
                    role(); contentDescription = name
                    setOnClickListener { hapticTap(this); run() }
                }
                addView(pick("Write", R.drawable.ic_kind_pen) { writeJournal(text) }, LinearLayout.LayoutParams(WRAP, WRAP).also { it.marginEnd = dp(8) })
                addView(pick("Record", R.drawable.ic_mic) { writeJournal(text, record = true) })
                addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
                addView(linkText("Another", muted) { ask++; draw() }.apply { setPadding(dp(8), dp(12), 0, dp(12)); maxLines = 1 }.fits(1.15f))
            })
            addView(space(8))
        }
    }

    // ── the days before ──────────────────────────────────────────────────────
    private fun earlier(col: LinearLayout, entries: List<JournalEntry>): Unit = with(a) {
        val own = entries.groupBy { it.date }
        val all = (own.keys + pcDays.keys).mapNotNull { key ->
            val d = runCatching { LocalDate.parse(key) }.getOrNull() ?: return@mapNotNull null
            val there = pcDays[key]; val here = own[key].orEmpty()
            Past(d, plain(there?.optString("preview").orEmpty()).ifBlank { plain(here.minByOrNull { it.createdAt }?.text.orEmpty()) }, here.any { it.audioFile != null }, there?.optInt("files") ?: 0)
        }.sortedByDescending { it.date }

        // What this day held before.
        val now = LocalDate.now()
        val back = if (day != now) emptyList() else (listOf("A month ago" to now.minusMonths(1)) + (1L..10L).map { (if (it == 1L) "A year ago" else "$it years ago") to now.minusYears(it) })
            .mapNotNull { (name, d) -> all.firstOrNull { it.date == d }?.let { name to it } }
        if (back.isNotEmpty()) {
            col.addView(sectionTitle("On this day"))
            col.addView(group { back.forEach { (name, p) -> addView(pastRow(p, name)) } }.apply { (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10) })
        }
        val list = all.filter { it.date != day }
        list.take(shown).groupBy { YearMonth.from(it.date) }.forEach { (m, days) ->
            col.addView(sectionTitle(m.format(DateTimeFormatter.ofPattern(if (m.year == now.year) "MMMM" else "MMMM yyyy"))))
            col.addView(group { days.forEach { addView(pastRow(it, null)) } })
        }
        if (list.size > shown) col.addView(linkText("Show more") { shown += PAGE * 2; draw() }.apply { setPadding(dp(4), dp(12), 0, dp(12)) })
    }

    private fun pastRow(p: Past, name: String?): View = with(a) {
        LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(64)
            setPadding(0, dp(10), 0, dp(10))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                addView(label("${p.date.dayOfMonth}", 19f, textColor, true).apply { gravity = Gravity.CENTER; includeFontPadding = false }.fits(1.2f))
                addView(label(p.date.format(DateTimeFormatter.ofPattern("EEE")).take(3), 13f, muted, false).apply { gravity = Gravity.CENTER; includeFontPadding = false; setPadding(0, dp(3), 0, 0) }.fits(1.1f))
            }, LinearLayout.LayoutParams(dp(34), WRAP).also { it.marginEnd = dp(16) })
            val marks = listOfNotNull(name, if (p.voice) "Voice note" else null, if (p.files > 0) "${p.files} ${if (p.files == 1) "file" else "files"}" else null).joinToString("  ·  ")
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                if (p.text.isNotBlank()) addView(label(p.text, 14.5f, textColor, false).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
                if (marks.isNotBlank()) addView(label(marks, 13f, muted, false).apply { setPadding(0, dp(2), 0, 0) })
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            oneVoice(this); contentDescription = listOf(p.date.format(DateTimeFormatter.ofPattern("EEEE d MMMM")), p.text, marks).filter { it.isNotBlank() }.joinToString(". ")
            role(tap = "open")
            setOnClickListener { hapticTap(this); show(p.date); column?.pageTop() }
        }
    }

    // ── days ─────────────────────────────────────────────────────────────────
    private fun calendar(written: Set<String>, streak: Int): View = with(a) {
        val today = LocalDate.now()
        fun arrow(back: Boolean) = ImageView(this).apply {
            setImageResource(R.drawable.ic_chevron); imageTintList = android.content.res.ColorStateList.valueOf(muted); rotation = if (back) 90f else -90f
            contentDescription = if (back) "Earlier" else "Later"
            layoutParams = LinearLayout.LayoutParams(dp(48), dp(48)); setPadding(dp(14), dp(14), dp(14), dp(14)); role()
            background = rippleRounded(Color.TRANSPARENT, dp(24), Color.TRANSPARENT)
            val to = if (month) (if (back) day.minusMonths(1) else day.plusMonths(1)) else if (back) day.minusWeeks(1) else day.plusWeeks(1)
            val next = if (to > today) today else to
            isEnabled = back || day < today; alpha = if (isEnabled) 1f else .3f
            setOnClickListener { hapticTap(this); show(next) }
        }
        card {
            setPadding(dp(8), dp(4), dp(8), dp(8))
            (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    minimumHeight = dp(48)
                    setPadding(dp(8), 0, dp(8), 0)
                    background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
                    addView(label(day.format(DateTimeFormatter.ofPattern(if (day.year == today.year) "MMMM" else "MMMM yyyy")), 15.5f, textColor, true))
                    addView(ImageView(context).apply { setImageResource(R.drawable.ic_chevron); imageTintList = android.content.res.ColorStateList.valueOf(faint); rotation = if (month) 180f else 0f }, LinearLayout.LayoutParams(dp(18), dp(18)).also { it.marginStart = dp(6) })
                    role().state(if (month) "Month" else "Week")
                    setOnClickListener { hapticTap(this); month = !month; draw() }
                })
                if (streak > 1) addView(label("$streak days in a row", 13f, green, false).apply { maxLines = 1; setPadding(dp(6), 0, 0, 0) }.fits(1.2f))
                addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
                addView(arrow(true)); addView(arrow(false))
            })
            // Seven days that end today, so none of them are still to come. A month keeps its weeks.
            val from = if (month) YearMonth.from(day).atDay(1).let { it.minusDays((it.dayOfWeek.value - 1).toLong()) }
                else today.minusDays((today.toEpochDay() - day.toEpochDay()) / 7 * 7 + 6)
            val weeks = if (month) ((YearMonth.from(day).atEndOfMonth().toEpochDay() - from.toEpochDay()) / 7 + 1).toInt() else 1
            for (w in 0 until weeks) addView(LinearLayout(context).apply {
                for (i in 0..6) {
                    val d = from.plusDays((w * 7 + i).toLong())
                    val on = d == day
                    val dim = d > today || month && d.month != day.month
                    val filled = "$d" in written
                    addView(LinearLayout(context).apply {
                        orientation = LinearLayout.VERTICAL
                        gravity = Gravity.CENTER_HORIZONTAL
                        if (w == 0) addView(label(d.format(DateTimeFormatter.ofPattern("EEE")).take(3), 13f, faint, false).apply { gravity = Gravity.CENTER; maxLines = 1; setPadding(0, dp(4), 0, dp(4)) }.fits(1.1f))
                        // A written day is a filled one.
                        addView(label("${d.dayOfMonth}", 15f, if (on) bg else if (dim) tint(faint, 110) else if (filled) accent else textColor, on || filled || d == today).apply {
                            gravity = Gravity.CENTER; includeFontPadding = false
                            background = rounded(if (on) accent else if (filled) accentSoft else Color.TRANSPARENT, dp(20), if (d == today && !on) border2 else Color.TRANSPARENT)
                        }.fits(1.2f), LinearLayout.LayoutParams(dp(38), dp(38)).also { it.topMargin = dp(3); it.bottomMargin = dp(3) })
                        contentDescription = d.format(DateTimeFormatter.ofPattern("EEEE d MMMM")) + if (filled) ", written" else ""
                        role(selected = on)
                        if (d <= today) setOnClickListener { hapticTap(this); show(d) }
                    }, LinearLayout.LayoutParams(0, WRAP, 1f))
                }
            })
        }
    }

    // ── what was written here ────────────────────────────────────────────────
    private fun entry(e: JournalEntry): View = with(a) {
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12), 0, dp(12))
            addView(label(shortTime(e.createdAt) + if (unlinked || e.onDesktop || e.sentAt != null) "" else ", not on your PC yet", 13f, muted, false))
            if (e.text.isNotBlank()) addView(label(e.text, 15f, textColor, false).apply { setLineSpacing(dp(4).toFloat(), 1f); setPadding(0, dp(3), 0, 0) })
            e.audioFile?.let { name -> journal.audioFile(name).takeIf { it.exists() }?.let { addView(voiceRow(it, e.audioSeconds)) } }
            Motion.key(this, e.id)
            role(tap = "edit or delete")
            setOnClickListener { hapticTap(this); actions(e) }
        }
    }

    private fun actions(e: JournalEntry): Unit = with(a) {
        val sheet = openSheet("Entry")
        sheet.head.addView(label("${prettyDay(e.date)}, ${shortTime(e.createdAt)}", 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(8)) })
        if (e.text.isNotBlank()) sheet.body.addView(label(e.text, 15f, textColor, false).apply { setTextIsSelectable(true); setLineSpacing(dp(4).toFloat(), 1f) })
        val gone = e.sentAt != null
        if (gone) sheet.body.addView(label("Your PC keeps its own copy.", 13f, muted, false).apply { setPadding(0, dp(10), 0, 0) })
        sheet.foot.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(10))
            addView(linkText(if (gone) "Delete from this phone" else "Delete", red) {
                sheet.close()
                android.app.AlertDialog.Builder(this@with).setTitle("Delete this entry?").setMessage(if (gone) "The copy on your PC stays." else "It is only on this phone and cannot be brought back.")
                    .setPositiveButton("Delete") { _, _ -> journal.delete(e.id); draw() }.setNegativeButton("Cancel", null).show()
            })
            addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
            if (!gone) addView(actionButton("Edit") { sheet.close(); openEditor(prettyDay(e.date), e.text) { _, text ->
                if (text.isBlank() && e.audioFile == null) error("An empty entry can be deleted instead.")
                journal.update(e.id) { it.copy(text = text.trim()) }; draw(); null
            } })
        })
        sheet.show()
    }

    // ── the lock ─────────────────────────────────────────────────────────────
    /** One field and one button. `check` says what is wrong, or null when it is done with the sheet. */
    internal fun ask(
        title: String, hint: String, button: String, digits: Boolean, note: String = "", other: Pair<String, () -> Unit>? = null,
        secret: Boolean = true, busy: String = "", gaveUp: () -> Unit = {}, check: suspend (String) -> String?,
    ): Unit = with(a) {
        var right = false
        val sheet = openSheet(title) { if (!right) gaveUp() }
        sheet.head.addView(label(title, 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(12)) })
        val field = input(hint).apply {
            inputType = if (!secret) (if (digits) InputType.TYPE_CLASS_NUMBER else InputType.TYPE_CLASS_TEXT) else if (digits) InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        }
        val under = label(note, 13f, muted, false).apply { setPadding(0, dp(8), 0, 0); visibility = if (note.isEmpty()) View.GONE else View.VISIBLE; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        lateinit var go: android.widget.Button
        fun submit() {
            val code = field.text.toString().trim()
            if (code.isEmpty() || !go.isEnabled) return
            go.isEnabled = false
            if (busy.isNotEmpty()) { under.text = busy; under.setTextColor(muted); under.visibility = View.VISIBLE }
            scope.launch {
                val wrong = check(code)
                go.isEnabled = true
                if (wrong == null) { right = true; hapticConfirm(); sheet.close() }
                else { if (secret) field.setText(""); under.text = wrong; under.setTextColor(red); under.visibility = View.VISIBLE }
            }
        }
        go = actionButton(button) { submit() }
        field.setOnEditorActionListener { _, _, _ -> submit(); true }
        sheet.body.addView(field)
        sheet.body.addView(under)
        sheet.foot.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL or Gravity.END
            setPadding(0, dp(4), 0, dp(12))
            if (other != null) { addView(linkText(other.first, muted) { sheet.close(); contentFrame.post { other.second() } }); addView(View(context), LinearLayout.LayoutParams(0, 1, 1f)) }
            addView(go)
        })
        sheet.show()
        focusAndType(field)
    }

    /** One card for everything that is closed, wherever it is kept. */
    private fun locked(here: Int): View = with(a) {
        card {
            gravity = Gravity.CENTER_HORIZONTAL
            (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
            addView(ImageView(context).apply { setImageResource(R.drawable.ic_kind_lock); imageTintList = android.content.res.ColorStateList.valueOf(Kinds.ink(268f, paper)); background = rounded(Kinds.fill(268f, paper), dp(24), Color.TRANSPARENT); setPadding(dp(13), dp(13), dp(13), dp(13)); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }, LinearLayout.LayoutParams(dp(48), dp(48)))
            addView(label("What you wrote is locked", 16f, textColor, true).apply { gravity = Gravity.CENTER; setPadding(0, dp(12), 0, dp(2)) })
            addView(label(listOfNotNull(if (here > 0) "$here ${if (here == 1) "entry" else "entries"} on this phone" else null, if (lanLink.joined) (if (here > 0) "the rest on your PC" else "It is on your PC") else null).joinToString(", "), 14f, muted, false).apply { gravity = Gravity.CENTER; setPadding(0, 0, 0, dp(14)) })
            addView(quietButton("Unlock") { unlock {} }, LinearLayout.LayoutParams(dp(180), WRAP))
        }
    }

    /**
     * Runs `then` with the journal open. One question: the PC's passcode opens everything,
     * this phone's PIN what was written here. Without either, a PIN is chosen first.
     */
    private fun unlock(then: () -> Unit) {
        val pin = a.journal.pinHash != null
        when {
            readable -> then()
            !a.lanLink.joined -> if (!pin) choosePin(then) else ask("Journal PIN", "Your PIN", "Unlock", true) { code ->
                if (!a.journal.checkPin(code)) "That is not the PIN." else { opened(then); null }
            }
            else -> ask("Unlock the journal", if (pin) "Passcode or PIN" else "Passcode", "Unlock", false, if (pin) "The passcode from your PC, or this phone's PIN." else "The passcode from your PC.", if (pin) null else "Use a PIN instead" to { choosePin(then) }) { code ->
                if (a.journal.checkPin(code)) { opened(then); null }
                else runCatching { pc.unlock(code) }.fold({ loadDays(); loadPage(); opened(then); null }, { a.away(it) })
            }
        }
    }

    private fun opened(then: () -> Unit) { a.journalUnlocked = true; draw(); then() }

    private fun choosePin(then: () -> Unit) = ask("Choose a journal PIN", "4 to 8 digits", "Next", true, "It opens what you wrote. It cannot be reset.") { pin ->
        if (!pin.matches(Regex("\\d{4,8}"))) "Use 4 to 8 digits."
        else {
            a.contentFrame.post { ask("Repeat the PIN", "The same digits", "Save", true) { again -> if (again != pin) "Those are different." else { a.journal.setPin(pin); opened(then); null } } }
            null
        }
    }

    fun changePin() = when {
        a.journal.pinHash == null || a.journalUnlocked -> choosePin {}
        else -> ask("Journal PIN", "Your PIN now", "Next", true) { pin ->
            if (!a.journal.checkPin(pin)) "That is not the PIN." else { a.contentFrame.post { choosePin {} }; null }
        }
    }

    // ── the page on the PC ───────────────────────────────────────────────────
    private fun askPasscode() = ask("Journal passcode", "The one you use on your PC", "Open", false) { code ->
        runCatching { pc.unlock(code) }.fold({ loadDays(); loadPage(); draw(); null }, { a.away(it) })
    }

    private fun loadDays() { a.scope.launch { runCatching { pc.days() }.onSuccess { rows -> pcDays = rows.filter { it.optInt("chars") > 0 || it.optInt("files") > 0 }.associateBy { it.optString("date") }; draw() } } }

    private fun loadPage() {
        val want = day
        a.scope.launch {
            runCatching { pc.day("$want") }.onSuccess { if (day == want) { page = it; pageError = null; draw() } }
                .onFailure { if (day == want) { page = null; pageError = a.away(it); draw() } }
        }
    }

    private fun edit(there: JSONObject) {
        val date = there.optString("date")
        a.openEditor(a.prettyDay(date), there.optString("body")) { base, text ->
            val r = pc.save(date, base, text)
            if (r.optBoolean("changed")) Clash(r.optString("body")) else { if (this.date == date) page = r; loadDays(); draw(); null }
        }
    }
}
