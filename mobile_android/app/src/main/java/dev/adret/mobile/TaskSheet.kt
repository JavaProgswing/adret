package dev.adret.mobile

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

internal fun android.widget.TextView.onText(run: (String) -> Unit) = addTextChangedListener(object : TextWatcher {
    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
    override fun afterTextChanged(s: Editable?) = run(s?.toString().orEmpty())
})

private val HUES = listOf(212f, 174f, 142f, 46f, 24f, 352f, 322f, 262f)
private val ICONS = listOf("task", "book", "dsa", "research", "server", "net", "window", "pen", "pad", "cube", "send", "chat", "heart", "flame", "sun", "moon",
    "bulb", "chart", "calendar", "timer", "phone", "laptop", "medal", "video", "bell", "link", "lock", "play")
private val WEEK = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")

internal fun length(minutes: Int): String = when {
    minutes < 60 -> "$minutes min"
    minutes % 60 == 0 -> "${minutes / 60} h"
    else -> "${minutes / 60} h ${minutes % 60} min"
}

private fun lead(minutes: Int?): String = when {
    minutes == null -> "Usual"
    minutes < 0 -> "None"
    minutes == 0 -> "At the time"
    minutes < 60 -> "$minutes min before"
    minutes < 1440 -> "${minutes / 60} h before"
    else -> (minutes / 1440).let { if (it == 1) "1 day before" else "$it days before" }
}

private val PRIORITY = mapOf(1 to "High", 2 to "Medium", 3 to "Normal", 4 to "Low", 5 to "Lowest")

internal fun MainActivity.repeatLabel(rule: String?): String = when {
    rule.isNullOrBlank() -> "Never"
    rule == "daily" -> "Every day"
    rule == "weekdays" -> "Weekdays"
    rule.startsWith("monthly") -> "Monthly"
    rule.startsWith("weekly:") -> rule.split("|").joinToString(", ") { it.substringAfter(':').replaceFirstChar { c -> c.uppercase() } }
    rule.startsWith("every:") -> "Every ${rule.substringAfter(':')} days"
    else -> prettyRecurrence(rule).replaceFirstChar { it.uppercase() }
}

/** Choices in one line that scrolls sideways. */
internal fun MainActivity.chips(items: List<Triple<String, Boolean, () -> Unit>>): HorizontalScrollView = HorizontalScrollView(this).apply {
    isHorizontalScrollBarEnabled = false
    clipToPadding = false
    addView(LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        items.forEach { (text, on, run) ->
            addView(label(text, 13.5f, if (on) accent else muted, on).apply {
                gravity = Gravity.CENTER
                minHeight = dp(38)
                setPadding(dp(14), 0, dp(14), 0)
                background = rippleRounded(if (on) accentSoft else panel2, dp(12), Color.TRANSPARENT)
                layoutParams = LinearLayout.LayoutParams(WRAP, WRAP).also { it.marginEnd = dp(8) }
                setOnClickListener { hapticTap(this); run() }
            })
        }
    })
}

/** Everything about one task on one sheet. Closing it saves. */
internal fun MainActivity.openTaskSheet(first: AdretTask) {
    class Step(var text: String, var done: Boolean)
    val task = tasks.firstOrNull { it.id == first.id } ?: first
    var now = task
    val steps = task.steps.map { Step(it.text, it.done) }.toMutableList()
    var dropped = false
    lateinit var title: EditText

    fun result() = now.copy(
        title = title.text.toString().trim().ifBlank { task.title }.take(300),
        steps = steps.filter { it.text.isNotBlank() }.map { AdretStep(it.text.trim(), it.done) },
    )
    val sheet = openSheet(task.title) {
        val next = result()
        if (!dropped && next != task) changeTasks(listOf(task to next), "Saved", next.title)
    }
    fun leave(run: () -> Unit) { dropped = true; sheet.close(); run() }

    title = EditText(this).apply {
        setText(task.title)
        setTextColor(textColor)
        setHintTextColor(faint)
        hint = "Task"
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f)
        typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
        background = null
        setPadding(0, dp(4), 0, dp(10))
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        maxLines = 4
    }
    sheet.head.addView(title)

    // ── when ─────────────────────────────────────────────────────────────────
    val whenBox = FrameLayout(this)
    fun drawWhen() {
        val today = LocalDate.now()
        val day = now.dueAt?.take(10)
        val clock = now.dueAt.orEmpty().drop(10)
        fun set(date: LocalDate?) { now = now.copy(dueAt = date?.let { "$it$clock" }); drawWhen() }
        val near = listOf("Today" to today, "Tomorrow" to today.plusDays(1), "Weekend" to today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY)))
            .distinctBy { it.second }
        val other = day != null && near.none { "${it.second}" == day }
        whenBox.removeAllViews()
        whenBox.addView(chips(buildList {
            if (other) add(Triple(dueLabel(day!!), true) { pickDay(day) { set(it) } })
            near.forEach { (name, date) -> add(Triple(name, "$date" == day) { set(if ("$date" == day) null else date) }) }
            if (!other) add(Triple("Pick a day", false) { pickDay(day) { set(it) } })
            if (day != null) {
                add(Triple(clock.takeIf { it.length >= 6 }?.substring(1, 6) ?: "Add a time", clock.length >= 6) {
                    val at = runCatching { java.time.LocalTime.parse(clock.drop(1).take(5)) }.getOrDefault(java.time.LocalTime.of(18, 0))
                    TimePickerDialog(this@openTaskSheet, { _, h, m -> now = now.copy(dueAt = "%sT%02d:%02d:00".format(day, h, m)); drawWhen() }, at.hour, at.minute, true).show()
                })
                if (clock.length >= 6) add(Triple("All day", false) { now = now.copy(dueAt = day); drawWhen() })
                add(Triple("No date", false) { now = now.copy(dueAt = null); drawWhen() })
            }
        }))
    }
    drawWhen()
    sheet.body.addView(whenBox)

    // ── steps ────────────────────────────────────────────────────────────────
    if (task.rich) {
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(10), 0, 0) }
        fun stepRow(s: Step): View = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            val field = EditText(context)
            val ring = TextView(context).apply {
                gravity = Gravity.CENTER
                setTextColor(bg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            }
            fun draw() {
                ring.text = if (s.done) "✓" else ""
                ring.background = GradientDrawable().apply { shape = GradientDrawable.OVAL; if (s.done) setColor(green) else { setColor(Color.TRANSPARENT); setStroke(dp(2), faint) } }
                field.setTextColor(if (s.done) faint else textColor)
                field.paintFlags = if (s.done) field.paintFlags or Paint.STRIKE_THRU_TEXT_FLAG else field.paintFlags and Paint.STRIKE_THRU_TEXT_FLAG.inv()
            }
            addView(FrameLayout(context).apply {
                addView(ring, FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER_VERTICAL))
                layoutParams = LinearLayout.LayoutParams(dp(34), dp(44))
                contentDescription = "Step done"
                setOnClickListener {
                    s.done = !s.done
                    hapticConfirm(this)
                    draw()
                    if (Motion.on) { ring.scaleX = .5f; ring.scaleY = .5f; ring.animate().scaleX(1f).scaleY(1f).setDuration(240).setInterpolator(android.view.animation.OvershootInterpolator(2.5f)).start() }
                }
            })
            field.apply {
                setText(s.text)
                background = null
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
                setPadding(0, dp(10), 0, dp(10))
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                setSingleLine(true)
                layoutParams = LinearLayout.LayoutParams(0, WRAP, 1f)
                onText { s.text = it }
            }
            addView(field)
            addView(ImageView(context).apply {
                setImageResource(R.drawable.ic_close)
                imageTintList = ColorStateList.valueOf(faint)
                contentDescription = "Remove step"
                setPadding(dp(14), dp(14), 0, dp(14))
                layoutParams = LinearLayout.LayoutParams(dp(30), dp(44))
                setOnClickListener { hapticTap(this); steps.remove(s); Motion.expand(this@apply.parent as View, false) }
            })
            draw()
        }
        fun add(s: Step) {
            steps.add(s)
            val row = stepRow(s)
            row.visibility = View.GONE
            list.addView(row, LinearLayout.LayoutParams(MATCH, WRAP))
            list.post { Motion.expand(row, true) }
        }
        steps.forEach { list.addView(stepRow(it), LinearLayout.LayoutParams(MATCH, WRAP)) }
        sheet.body.addView(list)
        sheet.body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(ImageView(context).apply {
                setImageResource(R.drawable.ic_add)
                imageTintList = ColorStateList.valueOf(accent)
                layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).also { it.marginEnd = dp(14) }
            })
            addView(EditText(context).apply {
                hint = "Add a step"
                setHintTextColor(muted)
                setTextColor(textColor)
                background = null
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
                setPadding(0, dp(10), 0, dp(10))
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                setSingleLine(true)
                imeOptions = EditorInfo.IME_ACTION_NEXT or EditorInfo.IME_FLAG_NO_EXTRACT_UI
                layoutParams = LinearLayout.LayoutParams(0, WRAP, 1f)
                fun keep() { if (text.isNotBlank()) { add(Step(text.toString().trim(), false)); setText("") } }
                setOnEditorActionListener { _, _, _ -> keep(); true }
                setOnFocusChangeListener { _, has -> if (!has) keep() }
            })
            if (lanLink.joined && task.id != null && task.status != "done") {
                lateinit var ask: TextView
                ask = linkText("Suggest") {
                    ask.isEnabled = false
                    ask.text = "Thinking…"
                    scope.launch {
                        val got = withContext(Dispatchers.IO) { runCatching { lanLink.quick("steps", JSONObject().put("id", task.id)) } }
                        ask.isEnabled = true
                        ask.text = "Suggest"
                        got.onSuccess { json ->
                            val rows = json.optJSONArray("steps")
                            for (i in 0 until (rows?.length() ?: 0)) rows?.optJSONObject(i)?.optString("t")?.takeIf { it.isNotBlank() }?.let { add(Step(it, false)) }
                        }.onFailure { statusText.text = away(it); ask.text = "Try again" }
                    }
                }
                addView(ask)
            }
        }, LinearLayout.LayoutParams(MATCH, WRAP))
    }

    // ── the rest: a line each, opened one at a time ──────────────────────────
    sheet.body.addView(View(this).apply { setBackgroundColor(border) }, LinearLayout.LayoutParams(MATCH, dp(1)).also { it.topMargin = dp(8); it.bottomMargin = dp(4) })
    var opened: View? = null
    fun line(name: String, value: () -> String, options: (redraw: () -> Unit) -> View) {
        val shown = label(value(), 14f, muted, false)
        val holder = FrameLayout(this).apply { visibility = View.GONE; setPadding(0, 0, 0, dp(12)) }
        fun draw() { shown.text = value(); holder.removeAllViews(); holder.addView(options { draw() }) }
        sheet.body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(46)
            background = rippleRounded(Color.TRANSPARENT, dp(10), Color.TRANSPARENT)
            addView(label(name, 14.5f, textColor, false).apply { layoutParams = LinearLayout.LayoutParams(0, WRAP, 1f) })
            addView(shown)
            setOnClickListener {
                hapticTap(this)
                val open = opened !== holder
                opened?.let { Motion.expand(it, false) }
                opened = if (open) holder else null
                if (open) { draw(); Motion.expand(holder, true) }
            }
        }, LinearLayout.LayoutParams(MATCH, WRAP))
        sheet.body.addView(holder, LinearLayout.LayoutParams(MATCH, WRAP))
    }

    if (task.rich) sheet.body.addView(EditText(this).apply {
        setText(task.details.orEmpty())
        hint = "Details"
        setHintTextColor(faint)
        setTextColor(textColor)
        background = null
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
        setPadding(0, dp(10), 0, dp(10))
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        maxLines = 8
        onText { now = now.copy(details = it.trimEnd().take(4000).ifBlank { null }) }
    }, LinearLayout.LayoutParams(MATCH, WRAP))

    line("List", { now.category ?: "None" }) { redraw ->
        chips((listNames() + listOfNotNull(now.category)).distinctBy { it.lowercase() }.map { l -> Triple(l, l == now.category) { now = now.copy(category = l); redraw() } } +
            Triple("New list", false) {
                val field = input("Name").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES }
                android.app.AlertDialog.Builder(this).setTitle("New list").setView(FrameLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(field) })
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Add") { _, _ -> field.text.toString().trim().take(40).ifBlank { null }?.let { now = now.copy(category = it); redraw() } }
                    .show()
                focusAndType(field)
            })
    }
    line("Priority", { PRIORITY[now.priority ?: 3] ?: "Normal" }) { redraw ->
        chips((1..4).map { p -> Triple(PRIORITY.getValue(p), p == (now.priority ?: 3)) { now = now.copy(priority = p); redraw() } })
    }
    line("Repeat", { repeatLabel(now.recurrence) }) { redraw ->
        val day = now.dueAt?.take(10)?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: LocalDate.now()
        val rules = listOf(null, "daily", "weekdays", "weekly:" + WEEK[day.dayOfWeek.value - 1], "monthly:" + day.dayOfMonth)
        chips((if (now.recurrence in rules) rules else rules + now.recurrence).map { r ->
            Triple(if (r?.startsWith("weekly:") == true && !r.contains('|')) "Every " + repeatLabel(r) else repeatLabel(r), r == now.recurrence) {
                now = now.copy(recurrence = r, dueAt = if (r != null && now.dueAt == null) "$day" else now.dueAt)
                drawWhen(); redraw()
            }
        })
    }
    if (task.rich) {
        line("Length", { now.minutes?.let { length(it) } ?: "Not set" }) { redraw ->
            chips((listOf(null, 15, 30, 45, 60, 90, 120) + now.minutes).distinct().map { m -> Triple(m?.let { length(it) } ?: "Not set", m == now.minutes) { now = now.copy(minutes = m); redraw() } })
        }
        line("Reminder", { lead(now.remind) }) { redraw ->
            chips((listOf(null, 0, 10, 30, 60, 1440, -1) + now.remind).distinct().map { m -> Triple(lead(m), m == now.remind) { now = now.copy(remind = m); redraw() } })
        }
        line("Look", { if (now.icon == null && now.hue == null) "Automatic" else "Your own" }) { redraw ->
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                fun strip(views: List<View>) = HorizontalScrollView(context).apply {
                    isHorizontalScrollBarEnabled = false
                    addView(LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; views.forEach { addView(it) } })
                }
                val hue = now.hue ?: listHue(now.category)
                addView(strip((listOf<Float?>(null) + HUES).map { h ->
                    FrameLayout(context).apply {
                        val on = now.hue == h
                        addView(TextView(context).apply {
                            text = if (h == null) "A" else ""
                            gravity = Gravity.CENTER
                            setTextColor(muted)
                            background = rounded(if (h == null) panel2 else Kinds.ink(h, paper), dp(14), Color.TRANSPARENT)
                        }, FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER))
                        background = if (on) rounded(Color.TRANSPARENT, dp(19), textColor) else null
                        contentDescription = if (h == null) "Automatic colour" else "Colour"
                        layoutParams = LinearLayout.LayoutParams(dp(38), dp(38)).also { it.marginEnd = dp(4) }
                        setOnClickListener { hapticTap(this); now = now.copy(hue = h); redraw() }
                    }
                }))
                addView(strip(ICONS.map { k ->
                    FrameLayout(context).apply {
                        val on = now.icon == k
                        addView(tile(k, false, hue), FrameLayout.LayoutParams(dp(34), dp(34), Gravity.CENTER))
                        background = if (on) rounded(Color.TRANSPARENT, dp(13), textColor) else null
                        contentDescription = k
                        layoutParams = LinearLayout.LayoutParams(dp(42), dp(42)).also { it.marginEnd = dp(4); it.topMargin = dp(8) }
                        setOnClickListener { hapticTap(this); now = now.copy(icon = if (on) null else k); redraw() }
                    }
                }))
            }
        }
    }

    // ── what to do with it ───────────────────────────────────────────────────
    sheet.foot.addView(LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(4), 0, dp(10))
        addView(linkText("Delete", red) {
            leave { changeTasks(listOf(task to task.copy(status = "deleted")), "Deleted", task.title, tone = red) }
        })
        addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
        if (task.status == "done") {
            addView(actionButton("Reopen") { leave { changeTasks(listOf(task to result().copy(status = "open", doneAt = null)), "Reopened", task.title) } })
        } else {
            addView(linkText("Focus on it", muted) {
                val next = result()
                sheet.close()
                startFocusOn(next.title, next.minutes ?: 25, next.id)
            }.apply { setPadding(0, dp(12), dp(18), dp(12)) })
            addView(actionButton("Mark done") {
                val next = result()
                leave { if (next != task) changeTasks(listOf(task to next), null); finishTask(next) }
            })
        }
        // Three buttons share one line, so they stop growing where they would no longer fit.
        for (i in 0 until childCount) (getChildAt(i) as? android.widget.TextView)?.fits(1.35f)
    })
    sheet.show()
}

internal fun MainActivity.startFocusOn(title: String, minutes: Int, taskId: String? = null) {
    focus.prepare(title, minutes, taskId)
    selectTab("activity")
    focus.start()
}

private fun Context.pickDay(from: String?, use: (LocalDate) -> Unit) {
    val at = runCatching { LocalDate.parse(from!!.take(10)) }.getOrDefault(LocalDate.now())
    DatePickerDialog(this, { _, y, m, d -> use(LocalDate.of(y, m + 1, d)) }, at.year, at.monthValue - 1, at.dayOfMonth).show()
}

/** Under an input: what Adret understood from the words, while they are typed. */
/** What was understood from the words. `day` is off where a button shows it already. */
internal fun MainActivity.meaningOf(field: EditText, day: Boolean = true): TextView = label("", 12.5f, accent, false).apply {
    visibility = View.GONE
    setPadding(dp(2), dp(8), 0, 0)
    field.onText { typed ->
        val means = meaning(TaskText.read(typed), day)
        val show = typed.isNotBlank() && means.isNotBlank()
        if (show) text = means
        if (show != (visibility == View.VISIBLE)) visibility = if (show) View.VISIBLE else View.GONE
    }
}

internal fun MainActivity.meaning(read: TaskText.Read, day: Boolean = true): String = listOfNotNull(
    read.due?.takeIf { day }?.let { dueLabel(it) }, read.priority?.let { PRIORITY.getValue(it) + " priority" }, read.minutes?.let { length(it) },
    read.recurrence?.let { if (it.startsWith("weekly:")) "Every " + repeatLabel(it) else repeatLabel(it) },
).joinToString("  ·  ")

/** One suggestion at a time on Today, with the button that does it. */
internal fun MainActivity.renderTip(box: LinearLayout) {
    val hidden = getSharedPreferences("tips", Context.MODE_PRIVATE)
    val old = System.currentTimeMillis() - 3 * 86_400_000L
    val busy = FocusDesk.live(this) != null || focus.running
    val tip = currentRoutine?.tips.orEmpty().firstOrNull { t ->
        // Nothing to start while a block runs.
        !(busy && t.startTitle != null) &&
        // What was changed here since the PC wrote this is no longer what it talks about.
        hidden.getLong(t.id, 0L) < old && t.changes.none { it.first in touched } && t.open !in touched && t.changes.all { (id, _) -> tasks.any { it.id == id && it.status != "done" } } && (t.open == null || tasks.any { it.id == t.open && it.status != "done" })
    }
    if (box.tag == tip?.id && (tip == null || box.childCount > 0)) return
    val fresh = box.childCount == 0 && box.isLaidOut
    box.tag = tip?.id
    box.removeAllViews()
    tip ?: return
    fun gone(then: () -> Unit) {
        hidden.edit().apply { hidden.all.forEach { (k, v) -> if ((v as? Long ?: 0L) < old) remove(k) } }.putLong(tip.id, System.currentTimeMillis()).apply()
        val card = box.getChildAt(0)
        if (card == null) then() else Motion.expand(card, false) { box.removeAllViews(); box.tag = null; then(); if (box.childCount == 0) renderTip(box) }
    }
    // About one task: its subject gives the icon and colour. About the day: the suggestion's own.
    val about = if (!tip.title.startsWith("“")) null
        else tasks.firstOrNull { it.id == (tip.open ?: tip.changes.singleOrNull()?.first) || it.title == tip.startTitle }
    val look = Kinds.look(about?.let { it.icon ?: Kinds.of(it.title, it.courseCode) } ?: tip.tile)
    val c = Kinds.card(about?.let { it.hue ?: listHue(it.category) } ?: look.hue, paper)
    val card = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(16), dp(16), dp(6), dp(16))
            background = rounded(c.back, dp(20), Color.TRANSPARENT)
            addView(ImageView(context).apply {
                setImageResource(look.icon)
                if (!look.brand) imageTintList = ColorStateList.valueOf(c.soft)
                background = rounded(tint(c.soft, 38), dp(13), Color.TRANSPARENT)
                setPadding(dp(10), dp(10), dp(10), dp(10))
                layoutParams = LinearLayout.LayoutParams(dp(44), dp(44)).also { it.marginEnd = dp(14) }
            })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, WRAP, 1f)
                addView(label(tip.title, 15.5f, c.text, true))
                if (tip.detail.isNotBlank()) addView(label(tip.detail, 13f, c.soft, false).apply { setPadding(0, dp(1), 0, 0) })
                addView(linkText(tip.action, c.label) {
                    when {
                        tip.startTitle != null -> gone { startFocusOn(tip.startTitle, tip.startMinutes) }
                        tip.open != null -> tasks.firstOrNull { it.id == tip.open }?.let { t -> gone { openTaskSheet(t) } }
                        else -> gone { changeTasks(tip.changes.mapNotNull { (id, patch) -> tasks.firstOrNull { it.id == id }?.let { it to patched(it, patch) } }, tip.label ?: "Done") }
                    }
                }.apply {
                    // 48dp to press, a slimmer pill to look at.
                    background = android.graphics.drawable.InsetDrawable(rounded(c.button, dp(20), Color.TRANSPARENT), 0, dp(8), 0, 0)
                    setPadding(dp(18), dp(8), dp(18), 0)
                }, LinearLayout.LayoutParams(WRAP, WRAP).also { it.topMargin = dp(4) })
            })
            addView(ImageView(context).apply {
                setImageResource(R.drawable.ic_close)
                imageTintList = ColorStateList.valueOf(c.soft)
                contentDescription = "Dismiss suggestion"
                setPadding(dp(14), dp(14), dp(14), dp(14))
                layoutParams = LinearLayout.LayoutParams(dp(48), dp(48)).also { it.topMargin = -dp(12) }
                setOnClickListener { hapticTap(this); gone {} }
            })
        }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(12) })
    }
    if (fresh) card.visibility = View.GONE
    box.addView(card, LinearLayout.LayoutParams(MATCH, WRAP))
    if (fresh) box.post { Motion.expand(card, true) }
}

internal fun patched(t: AdretTask, patch: JSONObject): AdretTask {
    var out = t
    if (patch.has("due_at")) out = out.copy(dueAt = if (patch.isNull("due_at")) null else patch.optString("due_at"))
    if (patch.has("priority")) out = out.copy(priority = patch.optInt("priority"))
    if (patch.has("minutes")) out = out.copy(minutes = patch.optInt("minutes").takeIf { it > 0 })
    if (patch.optBoolean("done")) out = out.copy(status = "done")
    return out
}
