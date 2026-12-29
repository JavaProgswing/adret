package dev.adret.mobile

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RectF
import android.text.InputType
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.animation.OvershootInterpolator
import android.view.inputmethod.EditorInfo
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
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** The circle that finishes a task: how many steps are ticked around it, a tick that draws itself inside. */
@SuppressLint("ViewConstructor")
class CheckRing(context: Context, private val ring: Int, private val fill: Int, private val ink: Int, private val steps: Float, done: Boolean) : View(context) {
    private val density = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val box = RectF()
    private val part = Path()
    private var at = if (done) 1f else 0f

    fun finish() {
        if (!Motion.on) { at = 1f; invalidate(); return }
        ValueAnimator.ofFloat(0f, 1f).apply { duration = 420; addUpdateListener { at = it.animatedValue as Float; invalidate() }; start() }
        scaleX = .72f; scaleY = .72f
        animate().scaleX(1f).scaleY(1f).setDuration(420).setInterpolator(OvershootInterpolator(3f)).start()
    }

    override fun onDraw(canvas: Canvas) {
        val c = width / 2f
        val r = c - 1.5f * density
        box.set(c - r, c - r, c + r, c + r)
        line.strokeWidth = 2f * density
        if (at < 1f) {
            line.color = ring
            line.alpha = if (steps > 0f) 80 else 255
            canvas.drawCircle(c, c, r, line)
            line.alpha = 255
            if (steps > 0f) canvas.drawArc(box, -90f, 360f * steps, false, line)
        }
        if (at <= 0f) return
        paint.color = fill
        canvas.drawCircle(c, c, (r + density) * (at / .5f).coerceAtMost(1f), paint)
        val drawn = ((at - .35f) / .65f).coerceIn(0f, 1f)
        if (drawn <= 0f) return
        val tick = Path().apply { moveTo(c - r * .42f, c + r * .04f); lineTo(c - r * .1f, c + r * .36f); lineTo(c + r * .46f, c - r * .3f) }
        val measure = PathMeasure(tick, false)
        part.reset()
        measure.getSegment(0f, measure.length * drawn, part, true)
        line.color = ink
        canvas.drawPath(part, line)
    }
}

/** One block for each task of the day, filled as they are finished. */
@SuppressLint("ViewConstructor")
class DayBar(context: Context, private val done: Int, private val total: Int, private val on: Int, private val off: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var grow = if (Motion.on) 0f else 1f
    init { if (Motion.on) ValueAnimator.ofFloat(0f, 1f).apply { duration = 520; startDelay = 260; addUpdateListener { grow = it.animatedValue as Float; invalidate() }; start() } }
    override fun onDraw(canvas: Canvas) {
        val gap = 4 * resources.displayMetrics.density
        val w = (width - gap * (total - 1)) / total
        for (i in 0 until total) {
            val x = i * (w + gap)
            paint.color = if (i < done - 1) on else off
            canvas.drawRoundRect(x, 0f, x + w, height.toFloat(), height / 2f, height / 2f, paint)
            if (i == done - 1) { paint.color = on; canvas.drawRoundRect(x, 0f, x + w * grow, height.toFloat(), height / 2f, height / 2f, paint) }
        }
    }
}

internal fun AdretTask.open() = status != "done" && status != "archived"
internal fun AdretTask.day(): String? = dueAt?.take(10)
internal fun AdretTask.doneDay(): LocalDate? = doneAt?.let { at ->
    runCatching { Instant.parse(at).atZone(ZoneId.systemDefault()).toLocalDate() }.getOrNull() ?: runCatching { LocalDate.parse(at.take(10)) }.getOrNull()
}

class TasksTab(private val a: MainActivity) {
    private var bar: LinearLayout? = null
    private var list: LinearLayout? = null
    private var showDone = false
    private var only: String? = null
    private var due: String? = null
    private var shownDone = 30
    private val picked = LinkedHashSet<String>()
    private var pickBar: View? = null

    val built get() = list != null
    val picking get() = picked.isNotEmpty()
    fun openForm() = quickAdd()
    val newDue get() = due

    fun build(): LinearLayout = a.tabColumn {
        bar = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, a.dp(2), 0, a.dp(4)) }
        addView(bar)
        list = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        addView(list)
    }

    /** A new task from the bottom of the screen, where the thumb is. */
    fun quickAdd(day: String? = null): Unit = with(a) {
        due = day
        var into = only
        // The day read from the words shows on the button, unless one was picked there afterwards.
        var said = TaskText.read("")
        var chosen = false
        fun on() = if (chosen) due?.let { it.take(10) + said.due.orEmpty().drop(10) } else said.dueOr(due)
        val sheet = openSheet("New task")
        val field = input("What needs doing?").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 17f)
            background = null; onFocusChangeListener = null
            setPadding(dp(2), dp(8), 0, dp(8))
        }
        fun save() {
            if (addTaskFromText(field.text.toString().trim(), list = into) { on() }) sheet.close()
        }
        field.setOnEditorActionListener { _, id, key -> if (id == EditorInfo.IME_ACTION_DONE || key?.action == android.view.KeyEvent.ACTION_DOWN) { save(); true } else false }
        sheet.body.addView(field, LinearLayout.LayoutParams(MATCH, WRAP))
        sheet.body.addView(meaningOf(field, day = false))
        val row = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(8), 0, 0) }
        fun drawRow() {
            row.removeAllViews()
            val today = LocalDate.now()
            val now = on()
            row.addView(chooser(now?.let { dueLabel(it) } ?: "No date") { at ->
                fun use(d: LocalDate?) { due = d?.toString(); chosen = true; drawRow() }
                menu(at, listOf(Pick("Today", on = now?.take(10) == "$today") { use(today) }, Pick("Tomorrow", on = now?.take(10) == "${today.plusDays(1)}") { use(today.plusDays(1)) },
                    Pick("Pick a day") { DatePickerDialog(this, { _, y, m, d -> use(LocalDate.of(y, m + 1, d)) }, today.year, today.monthValue - 1, today.dayOfMonth).show() },
                    Pick("No date", on = now == null) { use(null) }))
            })
            row.addView(chooser(into ?: "List", into?.let { listDot(it) }) { at -> menu(at, listNames().map { n -> Pick(n, on = n == into, dot = listDot(n)) { into = n; drawRow() } }) })
            row.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
            row.addView(ImageView(this).apply {
                setImageResource(R.drawable.ic_mic); imageTintList = ColorStateList.valueOf(muted); contentDescription = "Dictate"
                setPadding(dp(12), dp(12), dp(12), dp(12)); background = rippleRounded(Color.TRANSPARENT, dp(24), Color.TRANSPARENT); role()
                setOnClickListener { hapticTap(this); sheet.close(); launchVoiceTodo() }
            }, LinearLayout.LayoutParams(dp(48), dp(48)))
        }
        drawRow()
        field.onText { typed ->
            val was = on()
            val next = TaskText.read(typed)
            if (next.due != said.due) chosen = false
            said = next
            if (on() != was) drawRow()
        }
        sheet.body.addView(row)
        sheet.foot.addView(wideButton("Add task") { save() }.also { (it.layoutParams as LinearLayout.LayoutParams).setMargins(0, dp(6), 0, dp(12)) })
        sheet.show()
        focusAndType(field)
    }

    fun draw() { list?.let { box -> Motion.redraw(box) { fill(box) } } }

    private fun fill(box: LinearLayout): Unit = with(a) {
        box.removeAllViews()
        val today = "${LocalDate.now()}"
        val all = tasks.filter { it.status != "archived" }
        picked.retainAll(all.mapNotNull { it.id }.toSet())
        val open = all.filter { it.open() }
        val done = all.filter { !it.open() }
        val names = open.mapNotNull { it.category }.filter { it.isNotBlank() }.groupingBy { it }.eachCount().toList().sortedByDescending { it.second }
        if (showDone || names.none { it.first == only }) only = null
        bar?.let { row ->
            row.removeAllViews()
            fun choose(name: String?, finished: Boolean = false) { only = name; showDone = finished; clearPicks(); draw() }
            row.addView(chooser(if (showDone) "Done" else only ?: "All tasks", only?.let { listDot(it) }) { at ->
                menu(at, listOf(Pick("All tasks", "${open.size}", on = !showDone && only == null) { choose(null) }) +
                    names.map { (name, n) -> Pick(name, "$n", on = name == only, dot = listDot(name)) { choose(name) } } +
                    Pick("Done", "${done.size}", on = showDone, line = true) { choose(null, true) })
            })
            val finished = done.count { it.doneDay() == LocalDate.now() }
            val left = open.count { (it.day() ?: "9999") <= today }
            row.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
            if (!showDone && finished + left > 0) row.addView(label(if (left == 0) "Today is done" else "$finished of ${finished + left} today", 13.5f, if (left == 0) green else muted, false).apply { setPadding(0, 0, dp(4), 0) })
        }
        fun section(key: String, title: String, items: List<AdretTask>, opened: Boolean, late: Boolean = false) {
            if (items.isEmpty()) return
            val f = fold("tasks.$key", title, opened, list = true)
            f.summary.text = "${items.size}"
            if (late) f.summary.setTextColor(red)
            rowsInto(f.body, items, only == null, key != "today")
            if (late && items.size > 1 && !picking) f.body.addView(linkText("Move all to today") {
                changeTasks(items.map { it to it.copy(dueAt = today + it.dueAt.orEmpty().drop(10)) }, "Moved to today", "${items.size} tasks")
            }.apply { setPadding(dp(16), dp(10), 0, 0) })
            box.addView(f.view)
        }
        if (showDone) {
            if (done.isEmpty()) { box.addView(emptyState("Nothing finished yet", R.drawable.spot_camp)); return@with }
            val now = LocalDate.now()
            val sorted = done.sortedByDescending { it.doneAt.orEmpty() }
            sorted.take(shownDone).groupBy { it.doneDay() }.forEach { (day, rows) ->
                section(if (day == null || day < now.minusDays(1)) "done.old" else "done", when (day) { null -> "Earlier"; now.minusDays(1) -> "Yesterday"; else -> dayName(day) }, rows, true)
            }
            if (sorted.size > shownDone) box.addView(linkText("Show more") { shownDone += 40; draw() })
            return@with
        }
        val shown = open.filter { only == null || it.category == only }
        val week = "${LocalDate.now().plusDays(7)}"
        val later = shown.filter { (it.day() ?: "") > today }.sortedBy { it.dueAt }
        section("overdue", "Overdue", shown.filter { (it.day() ?: "9999") < today }.sortedBy { it.dueAt }, true, late = true)
        section("today", "Today", shown.filter { it.day() == today }.sortedWith(compareBy({ it.dueAt }, { it.priority ?: 3 })), true)
        section("week", "Next 7 days", later.filter { it.day()!! <= week }, true)
        section("someday", "No date", shown.filter { it.dueAt == null }.sortedBy { it.priority ?: 3 }, true)
        section("later", "Later", later.filter { it.day()!! > week }, false)
        if (shown.isEmpty()) box.addView(emptyState("Nothing to do", R.drawable.spot_summit))
    }

    // ── several at once ──────────────────────────────────────────────────────
    fun isPicked(t: AdretTask) = t.id in picked

    fun pick(t: AdretTask) {
        val id = t.id ?: return
        if (!picked.remove(id)) picked.add(id)
        drawPickBar()
        a.renderTasks()
    }

    fun clearPicks() { if (picking) { picked.clear(); drawPickBar(); a.renderTasks() } }

    private fun drawPickBar(): Unit = with(a) {
        val was = pickBar
        pickBar = null
        if (!picking) { was?.let { v -> v.animate().translationY(dp(90).toFloat()).alpha(0f).setDuration(180).withEndAction { stage.removeView(v) }.start() }; return@with }
        was?.let { stage.removeView(it) }
        val chosen = tasks.filter { it.id in picked }
        fun act(res: Int, text: String, color: Int = textColor, run: () -> Unit) = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            minimumHeight = dp(56)
            background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
            addView(ImageView(context).apply { setImageResource(res); imageTintList = ColorStateList.valueOf(color) }, LinearLayout.LayoutParams(dp(20), dp(20)))
            addView(label(text, 12.5f, color, false).apply { gravity = Gravity.CENTER }.fits(1.2f))
            role()
            setOnClickListener { hapticTap(this); run() }
            layoutParams = LinearLayout.LayoutParams(0, WRAP, 1f)
        }
        fun apply(said: String, tone: Int = accent, change: (AdretTask) -> AdretTask) {
            val pairs = chosen.map { it to change(it) }
            picked.clear(); drawPickBar()
            changeTasks(pairs, said, if (pairs.size == 1) pairs[0].first.title else "${pairs.size} tasks", tone = tone)
        }
        val view = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            isClickable = true
            background = rounded(panel2, dp(20), border2)
            elevation = dp(10).toFloat()
            setPadding(dp(8), dp(4), dp(8), dp(6))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10), 0, 0, 0)
                addView(label("${chosen.size} selected", 14.5f, textColor, true), LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(ImageView(context).apply {
                    setImageResource(R.drawable.ic_close); imageTintList = ColorStateList.valueOf(faint); contentDescription = "Clear selection"
                    setPadding(dp(12), dp(12), dp(12), dp(12)); setOnClickListener { hapticTap(this); clearPicks() }
                }, LinearLayout.LayoutParams(dp(44), dp(44)))
            })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                isBaselineAligned = false
                val finished = chosen.all { !it.open() }
                if (finished) addView(act(R.drawable.ic_nav_tasks, "Reopen") { apply("Reopened") { it.copy(status = "open", doneAt = null) } })
                else {
                    addView(act(R.drawable.ic_nav_tasks, "Done", green) { confetti.rain(); apply("Done", green) { it.copy(status = "done") } })
                    addView(act(R.drawable.ic_nav_today, "Move") { pickDate { day -> apply(if (day == null) "Date removed" else "Moved to ${midLine(dayName(day))}") { it.copy(dueAt = day?.let { d -> "$d" + it.dueAt.orEmpty().drop(10) }) } } })
                    addView(act(R.drawable.ic_kind_task, "List") { pickList(null) { name -> apply("Moved to $name") { it.copy(category = name) } } })
                }
                addView(act(R.drawable.ic_delete, "Delete", red) { apply("Deleted", red) { it.copy(status = "deleted") } })
            })
        }
        // One card at a time down there.
        hideDone(); cheers.clear()
        ViewGroupLess.bottom(stage, view, cheers.bottomOffsetPx + dp(10), dp(12))
        cheers.rides(view)
        pickBar = view
        if (was == null && Motion.on) { view.translationY = dp(90).toFloat(); view.alpha = 0f; view.animate().translationY(0f).alpha(1f).setDuration(260).setInterpolator(Motion.ease).start() }
    }
}

internal object ViewGroupLess {
    fun bottom(host: FrameLayout, view: View, up: Int, side: Int) {
        val spare = ((host.width - MainActivity.WIDEST * host.resources.displayMetrics.density) / 2).toInt().coerceAtLeast(0)
        host.addView(view, FrameLayout.LayoutParams(MATCH, WRAP, Gravity.BOTTOM).also { it.setMargins(side + spare, 0, side + spare, up) })
    }
}

/** A short list of days to move something to. */
internal fun MainActivity.pickDate(use: (LocalDate?) -> Unit) {
    val today = LocalDate.now()
    val sheet = openSheet("Move to")
    fun row(title: String, detail: String, run: () -> Unit) = sheet.body.addView(LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(52)
        background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
        addView(label(title, 15f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f))
        addView(label(detail, 13f, muted, false))
        setOnClickListener { hapticTap(this); sheet.close(); run() }
    }, LinearLayout.LayoutParams(MATCH, WRAP))
    listOf("Today" to today, "Tomorrow" to today.plusDays(1), "Weekend" to today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY)), "Next week" to today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)))
        .distinctBy { it.second }.forEach { (name, date) -> row(name, date.format(java.time.format.DateTimeFormatter.ofPattern("EEE d MMM"))) { use(date) } }
    row("Pick a day", "") { DatePickerDialog(this, { _, y, m, d -> use(LocalDate.of(y, m + 1, d)) }, today.year, today.monthValue - 1, today.dayOfMonth).show() }
    row("No date", "") { use(null) }
    sheet.show()
}

/** Every list in use, first the ones kept on the PC. */
internal fun MainActivity.listNames(): List<String> = (currentRoutine?.lists.orEmpty().map { it.name } + tasks.mapNotNull { it.category })
    .filter { it.isNotBlank() }.distinctBy { it.lowercase() }.ifEmpty { LocalDesk.LISTS.map { it.first } }

internal fun MainActivity.pickList(now: String?, use: (String) -> Unit) {
    val sheet = openSheet("List")
    listNames().forEach { name ->
        sheet.body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(52)
            background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
            addView(View(context).apply { background = rounded(listHue(name)?.let { Kinds.ink(it, paper) } ?: faint, dp(5), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(10), dp(10)).also { it.marginEnd = dp(14) })
            addView(label(name, 15f, if (name == now) accent else textColor, name == now))
            setOnClickListener { hapticTap(this); sheet.close(); use(name) }
        }, LinearLayout.LayoutParams(MATCH, WRAP))
    }
    sheet.body.addView(linkText("New list") { sheet.close(); newList(use) })
    sheet.show()
}

internal fun MainActivity.newList(use: (String) -> Unit) = askLine("New list", "Name", "Add") { use(it.take(40)) }

/** One line of text in a small sheet. */
internal fun MainActivity.askLine(title: String, hint: String, action: String, first: String = "", use: (String) -> Unit) {
    val sheet = openSheet(title)
    val field = input(hint).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES; setText(first); setSelection(first.length) }
    fun save() { val t = field.text.toString().trim(); if (t.isNotBlank()) { sheet.close(); use(t) } }
    field.setOnEditorActionListener { _, _, _ -> save(); true }
    sheet.head.addView(label(title, 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(12)) })
    sheet.body.addView(field)
    sheet.foot.addView(LinearLayout(this).apply {
        gravity = Gravity.END
        setPadding(0, dp(4), 0, dp(12))
        addView(actionButton(action) { save() })
    })
    sheet.show()
    focusAndType(field)
}

// ── a row ────────────────────────────────────────────────────────────────────
internal fun MainActivity.taskRow(t: AdretTask, list: Boolean = true, day: Boolean = true): View {
    val isDone = !t.open()
    val today = LocalDate.now()
    val isOverdue = !isDone && (t.day() ?: "9999") < "$today"
    val chosen = tasksTab.isPicked(t)
    val ring = CheckRing(this, if (isOverdue) red else if (t.priority == 1) amber else faint, green, bg, if (t.steps.isEmpty()) 0f else t.steps.count { it.done }.toFloat() / t.steps.size, isDone)
    val name = label(t.title, 15.5f, if (isDone) faint else textColor, false).apply { if (isDone) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG }
    val row = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(56)
        setPadding(0, dp(6), dp(10), dp(6))
        background = rippleRounded(if (chosen) accentSoft else Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, WRAP, 1f)
            addView(name)
            val detail = listOfNotNull(
                if (isDone) null else t.dueAt?.let { if (isOverdue) "Was due " + midLine(dueLabel(it)) else if (day && t.day() != "$today") dueLabel(it) else hhmmOf(it).trim().ifBlank { null } },
                t.steps.takeIf { it.isNotEmpty() && !isDone }?.let { s -> "${s.count { it.done }} of ${s.size} steps" },
                "High priority".takeIf { t.priority == 1 && !isDone }, t.courseCode,
                t.category?.takeIf { list && it.isNotBlank() }, t.recurrence?.let { repeatLabel(it) },
            ).joinToString("  ·  ")
            // Only the part that is late is red.
            if (detail.isNotBlank()) addView(label(detail, 13f, muted, false).apply {
                maxLines = 1; ellipsize = TextUtils.TruncateAt.END
                if (isOverdue) text = android.text.SpannableString(detail).apply { setSpan(android.text.style.ForegroundColorSpan(red), 0, detail.indexOf("  ·  ").let { if (it < 0) length else it }, 0) }
            })
        })
        // Only an icon someone chose is worth the room.
        if (t.icon != null && !isDone) addView(tile(t.icon, false, t.hue ?: listHue(t.category)).apply { layoutParams = LinearLayout.LayoutParams(dp(34), dp(34)).also { it.marginStart = dp(12) } })
    }
    lateinit var swipe: SwipeRow
    row.addView(FrameLayout(this).apply {
        layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
        addView(ring, FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER))
        contentDescription = t.title
        role(android.widget.CheckBox::class.java.name, checked = isDone, tap = if (isDone) "reopen" else "mark done")
        setOnClickListener {
            when {
                tasksTab.picking -> { hapticTap(this); tasksTab.pick(t) }
                isDone -> { hapticTap(this); changeTasks(listOf(t to t.copy(status = "open", doneAt = null)), "Reopened") }
                else -> {
                    hapticConfirm(ring)
                    ring.finish()
                    name.paintFlags = name.paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
                    name.animate().alpha(.5f).setDuration(260).start()
                    burstFrom(ring)
                    isClickable = false
                    swipe.postDelayed({ swipe.leave { finishTask(t) } }, 520)
                }
            }
        }
    }, 0)
    row.role(tap = "open", selected = if (tasksTab.picking) chosen else null)
    row.setOnClickListener { hapticTap(it); if (tasksTab.picking) tasksTab.pick(t) else openTaskSheet(t) }
    row.setOnLongClickListener { if (currentTab != "tasks") return@setOnLongClickListener false; hapticConfirm(it); tasksTab.pick(t); true }

    val due = t.day()?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val next = if (due != null && due > today) due.plusDays(1) else today.plusDays(1)
    val right = if (isDone) SwipeRow.Side("Reopen", accent, bg) { it.leave { changeTasks(listOf(t to t.copy(status = "open", doneAt = null)), "Reopened") } }
        else SwipeRow.Side("Done", green, bg) { burstFrom(it); it.leave { finishTask(t) } }
    val when2 = dayName(next)
    val left = if (isDone) null else SwipeRow.Side(when2, amber, bg) { r ->
        r.leave { changeTasks(listOf(t to t.copy(dueAt = "$next" + t.dueAt.orEmpty().drop(10))), "Moved to ${midLine(when2)}", t.title) }
    }
    swipe = SwipeRow(this, row, right, left) { held -> swipeLayouts.forEach { it.isEnabled = !held } }
    // What a swipe does, for anyone who can't swipe.
    row.alsoCan(if (isDone) "Reopen" else "Mark done") { right.run(swipe) }
    if (left != null) {
        row.alsoCan("Move to ${midLine(when2)}") { left.run(swipe) }
        row.alsoCan("Focus on it") { startFocusOn(t.title, t.minutes ?: 25, t.id) }
    }
    Motion.key(swipe, t.id ?: t.title)
    return swipe
}

// ── done ─────────────────────────────────────────────────────────────────────
internal fun MainActivity.finishTask(t: AdretTask) {
    val done = t.copy(status = "done", doneAt = Instant.now().toString())
    changeTasks(listOf(t to done), null, quiet = true)
    val left = tasks.count { it.id != t.id && it.open() }
    if (left == 0) confetti.rain()
    showDone(t, done, left)
}

/** What a finished task leaves behind: the day so far, how long it took, and what comes next. */
private fun MainActivity.showDone(t: AdretTask, done: AdretTask, left: Int) {
    hideDone()
    cheers.clear()
    val today = LocalDate.now()
    val finished = tasks.count { !it.open() && it.doneDay() == today }.coerceAtLeast(1)
    val due = tasks.filter { it.open() && it.id != t.id && (it.day() ?: "9999") <= "$today" }.sortedWith(compareBy({ it.priority ?: 3 }, { it.dueAt }))
    val again = t.recurrence?.let { rule -> LocalDesk.nextDate(rule, t.day()?.let { runCatching { LocalDate.parse(it) }.getOrNull() }?.takeIf { it >= today } ?: today) }
    val head = CheerLines.taskDone(t.title, left).first
    lateinit var card: LinearLayout
    var gone = false
    val leave = object : Runnable {
        override fun run() {
            if (gone) return
            gone = true
            if (doneCard === card) doneCard = null
            card.animate().translationY(dp(70).toFloat()).alpha(0f).setDuration(200).withEndAction { stage.removeView(card) }.start()
        }
    }
    fun stay(ms: Long) { card.removeCallbacks(leave); card.postDelayed(leave, ms) }

    card = object : LinearLayout(this) {
        private var y0 = 0f
        override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
            if (e.actionMasked == MotionEvent.ACTION_DOWN) { y0 = e.rawY; stay(12_000) }
            return e.actionMasked == MotionEvent.ACTION_MOVE && e.rawY - y0 > dp(14)
        }
        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(e: MotionEvent): Boolean {
            if (e.actionMasked == MotionEvent.ACTION_MOVE) translationY = (e.rawY - y0).coerceAtLeast(0f)
            if (e.actionMasked == MotionEvent.ACTION_UP || e.actionMasked == MotionEvent.ACTION_CANCEL) if (translationY > dp(40)) leave.run() else animate().translationY(0f).setDuration(180).start()
            return true
        }
    }.apply {
        orientation = LinearLayout.VERTICAL
        background = rounded(panel2, dp(22), border2)
        elevation = dp(12).toFloat()
        setPadding(dp(16), dp(14), dp(16), dp(6))
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        val ring = CheckRing(context, faint, green, panel2, 0f, false)
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(ring, LinearLayout.LayoutParams(dp(34), dp(34)).also { it.marginEnd = dp(12) })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(head, 15.5f, textColor, true))
                addView(label(t.title + (again?.let { ", again ${midLine(dayName(it))}" } ?: ""), 13f, muted, false).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(linkText("Undo", accent) { leave.run(); changeTasks(listOf(done to t), null, canUndo = false) }.apply { setPadding(dp(14), dp(12), dp(4), dp(12)) })
        })
        ring.postDelayed({ ring.finish() }, if (Motion.on) 160 else 0)
        val total = finished + due.size
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(6))
            if (total in 2..14) addView(DayBar(context, finished, total, green, tint(green, 50)), LinearLayout.LayoutParams(0, dp(6), 1f).also { it.marginEnd = dp(12) })
            addView(label(if (due.isEmpty()) "$finished done today, nothing left" else "$finished of $total today", 13f, if (due.isEmpty()) green else muted, false))
        })

        // How long it took, unless a timer already knows.
        if (focus.phone.minutesFor(t.title) == 0) {
            val line = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            line.addView(label("Took", 13.5f, muted, false).apply { setPadding(0, 0, dp(10), 0) })
            (listOf(15, 30, 60, 120) + listOfNotNull(t.minutes)).distinct().sorted().forEach { m ->
                line.addView(label(length(m), 13.5f, textColor, false).apply {
                    gravity = Gravity.CENTER; minHeight = dp(36); setPadding(dp(13), 0, dp(13), 0); role()
                    background = rippleRounded(panel, dp(12), Color.TRANSPARENT)
                    layoutParams = LinearLayout.LayoutParams(WRAP, WRAP).also { it.marginEnd = dp(8) }
                    setOnClickListener {
                        hapticTap(this)
                        stay(5_000)
                        line.removeAllViews()
                        val said = label("Saving…", 13.5f, muted, false).apply { gravity = Gravity.CENTER_VERTICAL; minHeight = dp(36) }
                        line.addView(said)
                        logTime(t.title, m, taskId = t.id) { error -> said.text = error ?: "${length(m)} logged"; said.setTextColor(if (error == null) green else red) }
                    }
                })
            }
            addView(HorizontalScrollView(context).apply { isHorizontalScrollBarEnabled = false; addView(line) }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(2) })
        }

        val rest = t.steps.filter { !it.done }
        val next = due.firstOrNull()
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            fun link(text: String, run: () -> Unit) = addView(linkText(text, accent) { leave.run(); run() }.apply { setPadding(0, dp(12), dp(20), dp(12)); maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            if (rest.isNotEmpty()) link(if (rest.size == 1) "Keep the open step" else "Keep ${rest.size} open steps") {
                createTask(AdretTask(null, "${t.title}, the rest".take(220), "open", "${today.plusDays(1)}", "mobile", priority = t.priority, category = t.category, steps = rest, icon = t.icon, hue = t.hue)) { openTaskSheet(it) }
            } else if (again == null) link("Follow up") {
                createTask(AdretTask(null, "Follow up: ${t.title}".take(220), "open", "${today.plusDays(1)}", "mobile", priority = t.priority, category = t.category)) { openTaskSheet(it) }
            }
            if (next != null && !focus.running) link("Start “${next.title.take(22).trim()}${if (next.title.length > 22) "…" else ""}”") { startFocusOn(next.title, next.minutes ?: 25, next.id) }
        })
    }
    doneCard = card
    ViewGroupLess.bottom(stage, card, cheers.bottomOffsetPx + dp(10), dp(12))
    cheers.rides(card)
    if (Motion.on) { card.translationY = dp(90).toFloat(); card.alpha = 0f; card.animate().translationY(0f).alpha(1f).setDuration(360).setInterpolator(OvershootInterpolator(1.1f)).start() }
    stay(readingTime(this, 8_000, true))
}

internal fun MainActivity.createTask(task: AdretTask, then: (AdretTask) -> Unit = {}) = runTask("") {
    val made = client().saveTask(task)
    tasks = listOf(made) + tasks
    TaskReminderScheduler.reconcile(this, tasks)
    renderTasks()
    then(made)
}

/** Time that has passed already. The PC keeps it with the task; away from it, work still reaches it later. */
internal fun MainActivity.logTime(title: String, minutes: Int, end: Long = System.currentTimeMillis(), kind: String = "focus", taskId: String? = null, said: (error: String?) -> Unit) {
    scope.launch {
        val session = JSONObject().put("id", java.util.UUID.randomUUID().toString()).put("title", title.take(180))
            .put("started_at", Instant.ofEpochMilli(end - minutes * 60_000L).toString()).put("ended_at", Instant.ofEpochMilli(end).toString())
            .put("minutes", minutes).put("completed", true).put("kind", kind).put("task_id", taskId ?: JSONObject.NULL)
        val error = runCatching {
            if (lanLink.joined) try {
                withContext(Dispatchers.IO) { lanLink.desk("log", JSONObject().put("title", title).put("minutes", minutes).put("end", Instant.ofEpochMilli(end).toString()).put("kind", kind).put("task_id", taskId ?: JSONObject.NULL)) }
                return@runCatching
            } catch (away: java.io.IOException) { if (kind != "focus") throw away }
            client().pushFocusSession(session)
        }.exceptionOrNull()
        if (error == null) { if (kind == "focus") focus.phone.count(title, minutes, end); if (unlinked) loadProgress(); days.load() }
        said(error?.let { if (it is java.io.IOException) "Your PC can't be reached" else it.message ?: "That did not work" })
    }
}

/** The colour someone gave a list, if any. */
internal fun MainActivity.listInk(name: String): Int? = listHue(name)?.let { Kinds.ink(it, paper) }
/** A list without a colour of its own has a grey dot. */
internal fun MainActivity.listDot(name: String): Int = listInk(name) ?: faint

/** Tasks as one group. The rings sit a little closer to the edge, as their touch area is wider than they are. */
internal fun MainActivity.rowsInto(box: LinearLayout, tasks: List<AdretTask>, list: Boolean = true, day: Boolean = true) {
    if (tasks.isNotEmpty()) box.addView(group(0) { setPadding(dp(4), 0, dp(4), 0); tasks.forEach { addView(taskRow(it, list, day)) } })
}
