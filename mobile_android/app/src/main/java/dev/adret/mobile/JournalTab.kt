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

    private fun fill(col: LinearLayout): Unit = with(a) {
        col.removeAllViews()
        val entries = journal.all()
        val written = entries.map { it.date }.toSet() + pcDays.keys
        col.addView(calendar(written, journal.streak(entries)))
        col.addView(composeJournal(day))

        // Writing needs no PIN; reading does.
        val mine = entries.filter { it.date == "$day" && !(page != null && it.onDesktop) }
        if (mine.isNotEmpty()) {
            if (readable) mine.sortedBy { it.createdAt }.forEach { col.addView(entry(it)); col.addView(hairline()) }
            else col.addView(linkRow(if (mine.size == 1) "1 entry" else "${mine.size} entries", label("Locked", 13f, muted, false), "lock") { unlock { draw() } })
        }
        val there = page
        when {
            !lanLink.joined -> if (mine.isEmpty()) col.addView(emptyState(if (day == LocalDate.now()) "Nothing written today" else "Nothing written that day", R.drawable.spot_book))
            !pc.open -> col.addView(linkRow("Journal on your PC", label("Locked", 13f, muted, false), "laptop") { askPasscode() })
            there == null -> col.addView(label(pageError ?: "Opening the page on your PC…", 14f, muted, false).apply { setPadding(0, dp(16), 0, dp(16)) })
            else -> col.addView(LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(8), 0, dp(6))
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    addView(label("On your PC" + (there.optInt("files").let { if (it > 0) ", $it ${if (it == 1) "file" else "files"}" else "" }), 13f, muted, true), LinearLayout.LayoutParams(0, WRAP, 1f))
                    addView(linkText(if (there.optString("body").isBlank()) "Write" else "Edit") { edit(there) }.apply { setPadding(dp(18), dp(12), 0, dp(12)) })
                })
                if (there.optString("body").isBlank()) addView(label("Nothing written that day.", 14f, muted, false))
                else addView(markdown(there.optString("body")))
            })
        }
        // It answers from the PC, so it is only here once one is linked.
        if (lanLink.joined) col.addView(linkRow("Talk it through", label("", 13f, muted, false), "chat") { unlock { openTalk() } })
        if (readable && (journal.pinHash != null || pc.open)) col.addView(linkText("Lock now", muted) { journalUnlocked = false; lock(); draw() })
    }

    // ── days ─────────────────────────────────────────────────────────────────
    private fun calendar(written: Set<String>, streak: Int): View = with(a) {
        val today = LocalDate.now()
        fun arrow(back: Boolean) = ImageView(this).apply {
            setImageResource(R.drawable.ic_chevron); imageTintList = android.content.res.ColorStateList.valueOf(muted); rotation = if (back) 90f else -90f
            contentDescription = if (back) "Earlier" else "Later"
            setPadding(dp(13), dp(13), dp(13), dp(13)); role()
            val to = if (month) (if (back) day.minusMonths(1) else day.plusMonths(1)) else if (back) day.minusWeeks(1) else day.plusWeeks(1)
            val next = if (to > today) today else to
            isEnabled = back || day < today; alpha = if (isEnabled) 1f else .3f
            setOnClickListener { hapticTap(this); show(next) }
        }
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    minimumHeight = dp(46)
                    background = rippleRounded(Color.TRANSPARENT, dp(10), Color.TRANSPARENT)
                    addView(label(day.format(DateTimeFormatter.ofPattern("MMMM yyyy")), 16f, textColor, true))
                    addView(ImageView(context).apply { setImageResource(R.drawable.ic_chevron); imageTintList = android.content.res.ColorStateList.valueOf(faint); rotation = if (month) 180f else 0f }, LinearLayout.LayoutParams(dp(18), dp(18)).also { it.marginStart = dp(6) })
                    if (streak > 1) addView(label("$streak days in a row", 12.5f, green, false).apply { setPadding(dp(14), 0, 0, 0) })
                    role().state(if (month) "Month" else "Week")
                    setOnClickListener { hapticTap(this); month = !month; draw() }
                }, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(arrow(true)); addView(arrow(false).apply { (layoutParams as? LinearLayout.LayoutParams)?.marginEnd = -dp(8) })
            })
            val monday = day.minusDays((day.dayOfWeek.value - 1).toLong())
            val from = if (month) YearMonth.from(day).atDay(1).let { it.minusDays((it.dayOfWeek.value - 1).toLong()) } else monday
            val weeks = if (month) ((YearMonth.from(day).atEndOfMonth().toEpochDay() - from.toEpochDay()) / 7 + 1).toInt() else 1
            for (w in 0 until weeks) addView(LinearLayout(context).apply {
                for (i in 0..6) {
                    val d = from.plusDays((w * 7 + i).toLong())
                    val on = d == day
                    val dim = d > today || month && d.month != day.month
                    addView(LinearLayout(context).apply {
                        orientation = LinearLayout.VERTICAL
                        gravity = Gravity.CENTER_HORIZONTAL
                        setPadding(0, dp(if (w == 0) 6 else 5), 0, dp(7))
                        background = rippleRounded(if (on) accentSoft else Color.TRANSPARENT, dp(14), Color.TRANSPARENT)
                        if (w == 0) addView(label("MTWTFSS"[i].toString(), 12f, faint, false).apply { gravity = Gravity.CENTER }.fits(1.2f))
                        addView(label("${d.dayOfMonth}", 15f, if (on) accent else if (dim) tint(faint, 110) else textColor, on || d == today).apply { gravity = Gravity.CENTER }.fits(1.2f))
                        addView(View(context).apply { background = rounded(if ("$d" in written) (if (on) accent else green) else Color.TRANSPARENT, dp(3), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(5), dp(5)).also { it.topMargin = dp(3) })
                        contentDescription = d.format(DateTimeFormatter.ofPattern("EEEE d MMMM")) + if ("$d" in written) ", written" else ""
                        role(selected = on)
                        if (d <= today) setOnClickListener { hapticTap(this); show(d) }
                    }, LinearLayout.LayoutParams(0, WRAP, 1f))
                }
            })
            setPadding(0, 0, 0, dp(10))
        }
    }

    // ── what was written here ────────────────────────────────────────────────
    private fun entry(e: JournalEntry): View = with(a) {
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(10), 0, dp(10))
            background = rippleRounded(Color.TRANSPARENT, dp(10), Color.TRANSPARENT)
            addView(label(shortTime(e.createdAt) + if (unlinked || e.onDesktop || e.sentAt != null) "" else ", not on your PC yet", 12f, faint, false))
            if (e.text.isNotBlank()) addView(label(e.text, 15f, textColor, false).apply { setLineSpacing(dp(4).toFloat(), 1f); setPadding(0, dp(3), 0, 0) })
            e.audioFile?.let { name -> journal.audioFile(name).takeIf { it.exists() }?.let { f -> addView(linkText(if (playingFile == f.absolutePath) "Stop" else "Play voice note, ${clock(e.audioSeconds)}") { togglePlayback(f) }) } }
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
    private fun ask(title: String, hint: String, button: String, digits: Boolean, note: String = "", check: suspend (String) -> String?): Unit = with(a) {
        val sheet = openSheet(title)
        sheet.head.addView(label(title, 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(12)) })
        val field = input(hint).apply {
            inputType = if (digits) InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        }
        val under = label(note, 13f, muted, false).apply { setPadding(0, dp(8), 0, 0); visibility = if (note.isEmpty()) View.GONE else View.VISIBLE; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        lateinit var go: android.widget.Button
        fun submit() {
            val code = field.text.toString().trim()
            if (code.isEmpty() || !go.isEnabled) return
            go.isEnabled = false
            scope.launch {
                val wrong = check(code)
                go.isEnabled = true
                if (wrong == null) { hapticConfirm(); sheet.close() }
                else { field.setText(""); under.text = wrong; under.setTextColor(red); under.visibility = View.VISIBLE }
            }
        }
        go = actionButton(button) { submit() }
        field.setOnEditorActionListener { _, _, _ -> submit(); true }
        sheet.body.addView(field)
        sheet.body.addView(under)
        sheet.foot.addView(LinearLayout(this).apply { gravity = Gravity.END; setPadding(0, dp(4), 0, dp(12)); addView(go) })
        sheet.show()
        focusAndType(field)
    }

    /** Runs `then` with the journal open; asks for the PIN first, or for a new one. */
    private fun unlock(then: () -> Unit) {
        if (readable) then()
        else if (a.journal.pinHash == null) choosePin(then)
        else ask("Journal PIN", "Your PIN", "Unlock", true) { pin ->
            if (!a.journal.checkPin(pin)) "That is not the PIN." else { opened(then); null }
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
