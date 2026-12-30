package dev.adret.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.Shader
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate

private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private val DAY = java.time.format.DateTimeFormatter.ofPattern("EEE d MMM")

/** The day's walk as a path up a hill: the flag is the goal, the dot is you. The desktop draws the same one. */
@SuppressLint("ViewConstructor")
class TrailView(context: Context, private val round: Float) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var steps = 0
    private var goal = 8000
    private var walked = 0f
    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        clipToOutline = true
        outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) = o.setRoundRect(0, 0, v.width, v.height, round) }
    }
    fun show(steps: Int, goal: Int) {
        val to = (steps / goal.toFloat()).coerceIn(0f, 1f)
        this.steps = steps; this.goal = goal
        if (!Motion.on) { walked = to; invalidate(); return }
        android.animation.ValueAnimator.ofFloat(walked, to).apply { duration = 800; interpolator = Motion.ease; addUpdateListener { walked = it.animatedValue as Float; invalidate() } }.start()
    }
    private fun fill(color: Int) { paint.style = Paint.Style.FILL; paint.pathEffect = null; paint.color = color }
    override fun onDraw(c: Canvas) {
        val w = width.toFloat(); val h = height.toFloat(); val u = h / 150f
        paint.shader = LinearGradient(0f, 0f, 0f, h, intArrayOf(0xFF1C3A72.toInt(), 0xFF4A78BE.toInt(), 0xFF8FB4E6.toInt()), floatArrayOf(0f, .7f, 1f), Shader.TileMode.CLAMP)
        paint.style = Paint.Style.FILL; c.drawRect(0f, 0f, w, h, paint); paint.shader = null
        fill(0xBF3D68AB.toInt())
        c.drawPath(Path().apply { moveTo(0f, h * .66f); listOf(.1f to .42f, .2f to .62f, .34f to .34f, .47f to .6f, .58f to .46f, .74f to .66f, .87f to .4f, 1f to .56f).forEach { (x, y) -> lineTo(w * x, h * y) }; lineTo(w, h); lineTo(0f, h); close() }, paint)
        fun way(dy: Float) = Path().apply { moveTo(w * .05f, h * .86f + dy); cubicTo(w * .2f, h * .84f + dy, w * .25f, h * .7f + dy, w * .4f, h * .74f + dy); cubicTo(w * .56f, h * .79f + dy, w * .6f, h * .54f + dy, w * .74f, h * .53f + dy); cubicTo(w * .85f, h * .53f + dy, w * .86f, h * .38f + dy, w * .92f, h * .32f + dy) }
        fill(0xFF1F4B52.toInt())
        c.drawPath(way(-3 * u).apply { cubicTo(w * .96f, h * .27f, w, h * .3f, w, h * .3f); lineTo(w, h); lineTo(0f, h); lineTo(0f, h * .85f); close() }, paint)
        fill(0xFF153A3F.toInt())
        listOf(.13f to .81f, .33f to .7f, .37f to .71f, .66f to .55f).forEach { (x, y) ->
            c.drawPath(Path().apply { moveTo(w * x, h * y - 22 * u); rLineTo(8 * u, 15 * u); rLineTo(-4 * u, 0f); rLineTo(6 * u, 11 * u); rLineTo(-20 * u, 0f); rLineTo(6 * u, -11 * u); rLineTo(-4 * u, 0f); close() }, paint)
        }
        val path = way(4 * u); val measure = PathMeasure(path, false); val done = Path()
        paint.style = Paint.Style.STROKE; paint.strokeCap = Paint.Cap.ROUND; paint.strokeWidth = 4 * u
        paint.color = 0x52FFFFFF; paint.pathEffect = DashPathEffect(floatArrayOf(u, 9 * u), 0f); c.drawPath(path, paint)
        paint.pathEffect = null; paint.color = 0xFFFFD27A.toInt(); measure.getSegment(0f, measure.length * walked, done, true); c.drawPath(done, paint)
        val met = steps >= goal; val fx = w * .92f; val fy = h * .32f + 4 * u
        paint.strokeWidth = 2.2f * u; paint.color = if (met) Color.WHITE else 0xB3FFFFFF.toInt(); c.drawLine(fx, fy, fx, fy - 27 * u, paint)
        fill(if (met) 0xFFFFB454.toInt() else 0x8CFFFFFF.toInt())
        c.drawPath(Path().apply { moveTo(fx, fy - 27 * u); rCubicTo(-7 * u, -4 * u, -10 * u, 4 * u, -18 * u, 0f); rLineTo(0f, 12 * u); rCubicTo(8 * u, 4 * u, 11 * u, -4 * u, 18 * u, 0f); close() }, paint)
        val at = FloatArray(2); measure.getPosTan(measure.length * walked, at, null)
        fill(0x52FFD27A); c.drawCircle(at[0], at[1], 11 * u, paint)
        fill(0xFFE09A35.toInt()); c.drawCircle(at[0], at[1], 7 * u, paint); fill(Color.WHITE); c.drawCircle(at[0], at[1], 4.6f * u, paint)
    }
}

/** Bars side by side. With `pick`, a tap chooses one. */
@SuppressLint("ViewConstructor")
class PlainBars(context: Context, private val values: List<Int>, private val chosen: Int, private val goal: Int, private val ink: Int, private val soft: Int, private val line: Int, private val pick: ((Int) -> Unit)? = null) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val d = resources.displayMetrics.density
    override fun onDraw(c: Canvas) {
        val h = height - d; val slot = width / values.size.toFloat(); val top = maxOf(values.maxOrNull() ?: 0, goal, 1) * 1.05f; val gap = if (values.size > 20) 1.5f * d else 3 * d
        if (goal > 0) { paint.color = line; paint.strokeWidth = d; paint.style = Paint.Style.STROKE; paint.pathEffect = DashPathEffect(floatArrayOf(4 * d, 4 * d), 0f); val y = h - h * goal / top; c.drawLine(0f, y, width.toFloat(), y, paint); paint.pathEffect = null; paint.style = Paint.Style.FILL }
        paint.color = line; c.drawRect(0f, h, width.toFloat(), h + d, paint)
        values.forEachIndexed { i, v ->
            if (v <= 0) return@forEachIndexed
            paint.color = if (chosen < 0 || i == chosen) ink else soft
            val y = h - maxOf(3 * d, h * v / top); val x = i * slot + gap; val r = minOf(4 * d, slot / 3)
            c.drawPath(Path().apply { addRoundRect(x, y, (i + 1) * slot - gap, h, floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f), Path.Direction.CW) }, paint)
        }
    }
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        val go = pick ?: return super.onTouchEvent(e)
        if (e.actionMasked == MotionEvent.ACTION_UP) (e.x / width * values.size).toInt().coerceIn(values.indices).let { if (values[it] > 0) { performClick(); go(it) } }
        return true
    }
    override fun performClick(): Boolean { performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK); return super.performClick() }
}

/** The stages of a night in four lanes, or the pulse of a day as a line. */
@SuppressLint("ViewConstructor")
private class Night(context: Context, private val sleep: JSONObject, private val colors: Map<String, Int>, private val track: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val d = resources.displayMetrics.density
    override fun onDraw(c: Canvas) {
        val stages = sleep.optJSONArray("stages") ?: return
        val lanes = colors.keys.toList(); val tall = (height - 9 * d) / 4; val from = sleep.getLong("start"); val all = (sleep.getLong("end") - from).coerceAtLeast(1).toFloat()
        lanes.indices.forEach { i -> paint.color = track; val y = i * (tall + 3 * d); c.drawRoundRect(0f, y, width.toFloat(), y + tall, 6 * d, 6 * d, paint) }
        for (i in 0 until stages.length()) stages.getJSONArray(i).let { s ->
            val y = lanes.indexOf(s.getString(0)) * (tall + 3 * d); if (y < 0) return@let
            paint.color = colors.getValue(s.getString(0)); val x = (s.getLong(1) - from) / all * width; val end = maxOf(x + 2.5f * d, (s.getLong(2) - from) / all * width)
            c.drawRoundRect(x, y, end, y + tall, 3 * d, 3 * d, paint)
        }
    }
}
@SuppressLint("ViewConstructor")
private class PulseLine(context: Context, private val points: List<Pair<Int, Int>>, private val rest: Int, private val ink: Int, private val line: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val d = resources.displayMetrics.density
    override fun onDraw(c: Canvas) {
        val low = minOf(points.minOf { it.second }, if (rest > 0) rest else 999) - 6; val high = points.maxOf { it.second } + 6
        fun x(m: Int) = m / 1440f * width
        fun y(b: Int) = height - (b - low) / (high - low).toFloat() * height
        paint.style = Paint.Style.STROKE; paint.strokeCap = Paint.Cap.ROUND; paint.strokeJoin = Paint.Join.ROUND
        if (rest > 0) { paint.color = line; paint.strokeWidth = d; paint.pathEffect = DashPathEffect(floatArrayOf(3 * d, 4 * d), 0f); c.drawLine(0f, y(rest), width.toFloat(), y(rest), paint); paint.pathEffect = null }
        paint.color = ink; paint.strokeWidth = 2 * d
        // A gap of more than two hours without a reading is a gap in the line too.
        val path = Path(); points.forEachIndexed { i, p -> if (i == 0 || p.first - points[i - 1].first > 120) { path.moveTo(x(p.first), y(p.second)); path.lineTo(x(p.first) + .1f, y(p.second)) } else path.lineTo(x(p.first), y(p.second)) }
        c.drawPath(path, paint)
    }
}

/** On Today: the steps so far and last night, or the way to connect. */
@SuppressLint("ViewConstructor")
class FitnessCard(private val a: MainActivity) : LinearLayout(a) {
    init { orientation = VERTICAL; layoutParams = LayoutParams(MATCH, WRAP); draw() }
    fun draw(): Unit = with(a) {
        this@FitnessCard.removeAllViews()
        val day = Fitness.day(a, LocalDate.now()); val offer = day == null && !Fitness.allowed(a) && Fitness.available(a) && !Fitness.declined(a)
        this@FitnessCard.visibility = if (day == null && !offer) GONE else VISIBLE
        if (day == null && !offer) return@with
        this@FitnessCard.addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(58)
            background = rippleRounded(panel, dp(18), edge)
            setPadding(dp(14), dp(6), dp(if (offer) 4 else 14), dp(6))
            layoutParams = LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
            addView(tile("foot"))
            if (offer) {
                addView(label("Steps and sleep", 15f, textColor, true), LayoutParams(0, WRAP, 1f))
                addView(linkText("Connect") { connectFitness { draw() } }.apply { setPadding(dp(12), dp(12), dp(8), dp(12)) })
                addView(ImageView(context).apply { setImageResource(R.drawable.ic_close); setColorFilter(muted); setPadding(dp(12), dp(12), dp(12), dp(12)); contentDescription = "No thanks"; role(); setOnClickListener { hapticTap(this); Fitness.decline(a); draw() } }, LayoutParams(dp(44), dp(44)))
                return@apply
            }
            val steps = day!!.optInt("steps"); val slept = day.optJSONObject("sleep")?.optInt("minutes") ?: 0; val goal = Fitness.goal(a)
            addView(LinearLayout(context).apply {
                orientation = VERTICAL
                val wide = resources.configuration.fontScale <= 1.3f
                addView(LinearLayout(context).apply {
                    if (!wide) orientation = VERTICAL
                    addView(label("${Fitness.number(steps)} steps", 15f, textColor, true), if (wide) LayoutParams(0, WRAP, 1f) else LayoutParams(MATCH, WRAP))
                    if (slept > 0) addView(label("${Fitness.long(slept)} slept", 14f, muted, false))
                })
                addView(PlainMeter(context, steps / goal.toFloat(), accent, panel2), LayoutParams(MATCH, dp(5)).also { it.topMargin = dp(7) })
            }, LayoutParams(0, WRAP, 1f))
            oneVoice(this); role()
            setOnClickListener { hapticTap(this); openFitness { draw() } }
        })
    }
    override fun onWindowVisibilityChanged(visibility: Int) { super.onWindowVisibilityChanged(visibility); if (visibility == VISIBLE) a.scope.launch { if (runCatching { Fitness.refresh(a) }.getOrDefault(false)) draw() } }
}
@SuppressLint("ViewConstructor")
private class PlainMeter(context: Context, private val share: Float, private val ink: Int, private val track: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    override fun onDraw(c: Canvas) {
        val r = height / 2f; paint.color = track; c.drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), r, r, paint)
        if (share > 0) { paint.color = ink; c.drawRoundRect(0f, 0f, maxOf(height.toFloat(), width * share.coerceAtMost(1f)), height.toFloat(), r, r, paint) }
    }
}

/** Android's own page lists what may be read. Background reading is asked for once the rest is allowed. */
internal fun MainActivity.connectFitness(done: () -> Unit) {
    if (!Fitness.available(this)) return
    activityResultRegistry.register("fitness", ActivityResultContracts.RequestMultiplePermissions()) {
        if (Fitness.allowed(this)) {
            scope.launch { runCatching { Fitness.refresh(this@connectFitness, true) }; done() }
            if (!Fitness.behind(this)) moreFitness(done)
        } else runCatching { startActivity(Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS").putExtra(Intent.EXTRA_PACKAGE_NAME, packageName)) }
    }.launch(Fitness.PERMISSIONS)
}

/** Reading while the app is closed, and the days from before today. Android asks for both on one page. */
private fun MainActivity.moreFitness(done: () -> Unit) = activityResultRegistry.register("fitness-more", ActivityResultContracts.RequestMultiplePermissions()) {
    HealthWorker.enqueue(this)
    if (Fitness.older(this) == true) scope.launch { runCatching { Fitness.refresh(this@moreFitness, true) }; done() } else done()
}.launch(listOfNotNull(Fitness.BEHIND, Fitness.HISTORY.takeIf { Fitness.older(this) != null }).toTypedArray())

internal fun MainActivity.openFitness(changed: () -> Unit = {}) {
    val sheet = openSheet("Fitness") { changed() }
    val today = LocalDate.now()
    var date = today
    var measure = Measured.STEPS
    var alerts = false
    val trail = TrailView(this, dp(18).toFloat())
    val big = label("", 32f, Color.WHITE, true).apply { includeFontPadding = false }.fits(1.2f)
    val under = label("", 14f, Color.WHITE, false).fits(1.2f)
    // The picture stays in view on a tall screen. On a short one it would leave no room for the rest.
    val top = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val stays = resources.configuration.screenHeightDp >= 600
    if (stays) sheet.head.addView(top)
    top.addView(FrameLayout(this).apply {
        addView(trail, FrameLayout.LayoutParams(MATCH, MATCH))
        addView(LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(14), dp(16), 0); addView(big); addView(under) })
    }, LinearLayout.LayoutParams(MATCH, dp(158)).also { it.bottomMargin = dp(12) })
    fun part(title: String, side: String, fill: LinearLayout.() -> Unit) = sheet.body.addView(LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = rounded(panel2, dp(16), Color.TRANSPARENT)
        setPadding(dp(14), dp(12), dp(14), dp(14))
        layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
        addView(LinearLayout(context).apply { setPadding(0, 0, 0, dp(10)); addView(label(title, 15f, textColor, true).heading(), LinearLayout.LayoutParams(0, WRAP, 1f)); addView(label(side, 13.5f, muted, false)) })
        fill()
    })
    fun hoursUnder(box: LinearLayout) = box.addView(LinearLayout(this).apply { setPadding(0, dp(5), 0, 0); listOf("00", "06", "12", "18", "24").forEachIndexed { i, t -> addView(label(t, 13f, muted, false).apply { gravity = if (i == 0) Gravity.START else if (i == 4) Gravity.END else Gravity.CENTER }, LinearLayout.LayoutParams(0, WRAP, if (i == 0 || i == 4) .5f else 1f)) } })
    lateinit var open: (LocalDate) -> Unit
    lateinit var draw: () -> Unit
    fun heatCard() {
        val far = Fitness.squares(this)
        val first = today.minusDays(today.dayOfWeek.value - 1L).minusWeeks(16); val days = generateSequence(first) { it.plusDays(1) }.takeWhile { it <= today }.toList()
        val mine = days.associateWith { Fitness.day(this, it) }
        val all = Measured.entries.associateWith { m -> days.associateWith { on -> mine[on]?.let(m.read)?.takeIf { it > 0 } ?: far(m.key, on) } }
        val offered = Measured.entries.filter { m -> all.getValue(m).values.count { it > 0 } > 1 }
        if (offered.isEmpty()) return
        if (measure !in offered) measure = offered.first()
        val m = measure; val of = all.getValue(m); val month = days.filter { it < today && it >= today.minusDays(30) }.mapNotNull { of[it]?.takeIf { n -> n > 0 } }
        val scale = Scale(of.values.toList(), if (m == Measured.STEPS) Fitness.goal(this) else if (m == Measured.SLEEP) 420 else 0, if (m == Measured.SLEEP) 300 else 0)
        sheet.body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = rounded(panel2, dp(16), Color.TRANSPARENT)
            setPadding(dp(14), dp(6), dp(14), dp(14))
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
            val said = label("", 16f, textColor, true); val usual = if (month.isEmpty()) m.title else "${m.say(month.average().toInt())} ${m.per}"
            said.text = usual
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(said, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(chooser(m.title) { v -> menu(v, offered.map { o -> Pick(o.title, on = o == m) { measure = o; draw() } }) }.apply { background = rippleRounded(Color.TRANSPARENT, dp(14), Color.TRANSPARENT); setPadding(dp(10), 0, 0, 0) })
            })
            fun words(on: LocalDate) = (if (on == today) "Today" else on.format(DAY)) + " · " + (of[on]?.takeIf { it > 0 }?.let(m::say) ?: "nothing")
            addView(HeatDays(context, first, today, { scale.level(of[it] ?: 0) }, m.shades, paper, tint(textColor, 16), muted, textColor, date, { said.text = it?.let(::words) ?: usual }, { open(it) }).apply {
                contentDescription = "${m.title} by day, $usual"
                days.takeLast(14).reversed().filter { (of[it] ?: 0) > 0 }.forEach { on -> androidx.core.view.ViewCompat.addAccessibilityAction(this, words(on)) { _, _ -> open(on); true } }
            }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(4) })
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(10), 0, 0)
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
                addView(label(m.say(scale.low), 12.5f, muted, false).apply { setPadding(0, 0, dp(7), 0) })
                for (n in 1..5) addView(View(context).apply { background = rounded(m.shades.at(n, paper), dp(3), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(12), dp(12)).also { it.marginEnd = dp(3) })
                addView(label(m.say(scale.high) + if (m == Measured.STEPS || m == Measured.SLEEP) "+" else "", 12.5f, muted, false).apply { setPadding(dp(4), 0, 0, 0) })
            })
        })
        val doing = if (m == Measured.PULSE || m == Measured.STRESS) Fitness.moments(this).filter { it.optInt(m.key) > 0 } else emptyList()
        if (doing.size > 1) part("By what you do", "last 5 weeks") {
            val top = doing.maxOf { it.optInt(m.key) }; val low = doing.minOf { it.optInt(m.key) } * .6f
            doing.forEach { x -> addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(5), 0, dp(5))
                addView(label(x.optString("name"), 14f, textColor, false), LinearLayout.LayoutParams(dp(104), WRAP))
                addView(PlainMeter(context, (x.optInt(m.key) - low) / (top - low), m.shades.at(4, paper), Color.TRANSPARENT), LinearLayout.LayoutParams(0, dp(9), 1f))
                addView(label(m.say(x.optInt(m.key)), 14f, textColor, true).apply { gravity = Gravity.END }, LinearLayout.LayoutParams(dp(66), WRAP))
                oneVoice(this)
            }) }
        }
    }
    draw = {
        sheet.body.removeAllViews()
        if (!stays) sheet.body.addView(top)
        val d = Fitness.day(this, date) ?: JSONObject(); val goal = Fitness.goal(this)
        // Of a day from months ago only its totals are here.
        val old = if (d.length() == 0) Fitness.squares(this).let { far -> Measured.entries.associateWith { far(it.key, date) }.filterValues { it > 0 } } else emptyMap()
        val steps = old[Measured.STEPS] ?: d.optInt("steps")
        big.text = Fitness.number(steps)
        under.text = listOfNotNull("of ${Fitness.number(goal)} steps" + if (date == today) "" else ", " + if (date == today.minusDays(1)) "yesterday" else date.format(DAY), d.optInt("meters").takeIf { it > 0 }?.let { Fitness.far(it) }).joinToString(" · ")
        trail.show(steps, goal)
        val hr = d.optJSONObject("hr"); val sleep = d.optJSONObject("sleep")
        val near = (29L downTo 0L).map { Fitness.day(this, today.minusDays(it)) }
        if (date == today) Fitness.plan(this)?.let { p -> part(p.optString("title"), "") {
            val items = p.optJSONArray("items") ?: org.json.JSONArray()
            for (i in 0 until items.length()) items.getJSONObject(i).let { addView(planRow(it.optString("name"), it.optString("text"), null, it.optString("icon")).also(::oneVoice)) }
        } }
        val facts = listOfNotNull((hr?.optInt("rest")?.takeIf { it > 0 }?.let { "$it" to "Resting bpm" } ?: hr?.optInt("avg")?.takeIf { it > 0 }?.let { "$it" to "Average bpm" }),
            d.optInt("stress").takeIf { it > 0 }?.let { "$it" to "Stress" }, d.optInt("spo2").takeIf { it > 0 }?.let { "$it%" to "Oxygen" }) + old.filterKeys { it != Measured.STEPS }.map { (m, n) -> (if (m == Measured.PULSE) "$n" else m.say(n)) to (if (m == Measured.PULSE) "bpm" else m.title) }
        // Four in a row leave no room for "7h 12m".
        facts.chunked(if (facts.size == 4) 2 else 3).forEach { row -> sheet.body.addView(stats(*row.toTypedArray()).apply { for (i in 0 until childCount) getChildAt(i).background = rounded(panel2, dp(16), Color.TRANSPARENT) }) }

        // They are about now, so they do not belong under a day from months ago.
        val found = if (old.isNotEmpty()) emptyList() else FitnessInsights.of({ on -> near.getOrNull(29 - java.time.temporal.ChronoUnit.DAYS.between(on, today).toInt()) }, today, goal, AdretStore(this).lastWakeTime)
        if (found.isNotEmpty()) sheet.body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(2), 0, dp(10))
            found.forEach { f -> addView(planRow(f.value, f.text, null, f.icon).also(::oneVoice)) }
        })
        heatCard()
        if (sleep != null) part("Slept ${Fitness.long(sleep.optInt("minutes"))}", Weather.clock(sleep.getLong("start")) + " to " + Weather.clock(sleep.getLong("end"))) {
            val colors = linkedMapOf("awake" to Shades.AMBER.at(4, paper), "rem" to Shades.BLUE.at(4, paper), "light" to Shades.VIOLET.at(3, paper), "deep" to Shades.VIOLET.at(5, paper))
            if (sleep.has("stages")) addView(Night(context, sleep, colors, panel), LinearLayout.LayoutParams(MATCH, dp(92)).also { it.bottomMargin = dp(12) })
            // Two and two: four in a row do not fit a phone.
            listOf("awake" to "Awake", "rem" to "REM", "light" to "Light", "deep" to "Deep").filter { sleep.optInt(it.first) > 0 }.chunked(2).forEachIndexed { row, pair ->
                addView(LinearLayout(context).apply {
                    if (row > 0) setPadding(0, dp(6), 0, 0)
                    pair.forEach { (k, name) -> addView(legend(listOf(Triple(name, colors.getValue(k), Fitness.long(sleep.optInt(k))))), LinearLayout.LayoutParams(0, WRAP, 1f)) }
                    if (pair.size == 1) addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
                })
            }
            listOfNotNull(d.optInt("hrv").takeIf { it > 0 }?.let { "$it ms variability" }, d.optInt("breath").takeIf { it > 0 }?.let { "$it breaths a minute" }).takeIf { it.isNotEmpty() }?.let { addView(label(it.joinToString(" · "), 13.5f, muted, false).apply { setPadding(0, dp(10), 0, 0) }) }
        }
        d.optJSONArray("hours")?.let { h -> part("Steps by the hour", "") { addView(PlainBars(context, List(24) { h.optInt(it) }, -1, 0, Shades.GREEN.at(4, paper), accent, border2).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }, LinearLayout.LayoutParams(MATCH, dp(84))); hoursUnder(this) } }
        d.optJSONArray("pulse")?.takeIf { it.length() > 1 }?.let { p -> part("Heart rate", if (hr?.has("min") == true) "${hr.optInt("min")} to ${hr.optInt("max")} bpm" else "") {
            addView(PulseLine(context, List(p.length()) { p.getJSONArray(it).let { v -> v.getInt(0) to v.getInt(1) } }, hr?.optInt("rest") ?: 0, Shades.ROSE.at(4, paper), border2), LinearLayout.LayoutParams(MATCH, dp(84))); hoursUnder(this) } }
        d.optJSONArray("strain")?.takeIf { it.length() > 3 }?.let { p -> part("Stress", "") {
            val by = IntArray(48); for (i in 0 until p.length()) p.getJSONArray(i).let { v -> by[(v.getInt(0) / 30).coerceIn(0, 47)] = v.getInt(1) }
            addView(PlainBars(context, by.toList(), -1, 0, Shades.AMBER.at(4, paper), accent, border2).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }, LinearLayout.LayoutParams(MATCH, dp(64))); hoursUnder(this) } }
        d.optJSONArray("workouts")?.let { all -> part("Workouts", "") { for (i in 0 until all.length()) all.getJSONObject(i).let { w -> addView(LinearLayout(context).apply { setPadding(0, dp(5), 0, dp(5)); addView(label(w.optString("name"), 14.5f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f)); addView(label(Fitness.long(w.optInt("minutes")), 14.5f, textColor, true)) }) } } }
        if (d.length() == 0 && old.isEmpty()) sheet.body.addView(label(if (date == today) "Nothing measured yet" else "Nothing measured", 14.5f, muted, false).apply { gravity = Gravity.CENTER; setPadding(0, dp(18), 0, dp(18)) })
        fun row(name: String, value: String, tap: () -> Unit) = sheet.body.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(52)
            background = rippleRounded(panel2, dp(16), Color.TRANSPARENT)
            setPadding(dp(14), 0, dp(14), 0)
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
            addView(label(name, 15f, textColor, true), LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(label(value, 14f, accent, true))
            oneVoice(this); role()
            setOnClickListener { hapticTap(this); tap() }
        })
        row("Goal", "${Fitness.number(goal)} steps a day") { askGoal { changed(); draw() } }
        Fitness.watch(this)?.let { w ->
            val away = w.optBoolean("away")
            row(w.optString("name"), if (away) "Let the PC read it" else "Disconnect from PC") {
                scope.launch { runCatching { Fitness.share(this@openFitness, away) }.onFailure { android.widget.Toast.makeText(this@openFitness, "Your PC did not answer", android.widget.Toast.LENGTH_SHORT).show() }; draw() }
            }
        }
        if (Fitness.older(this) == false) row("Older days", "Bring in") { moreFitness { draw() } }
        if (Fitness.allowed(this) || Fitness.any(this)) row("Alerts", HealthAlerts.count(this).let { if (it == 0) "Off" else "$it on" }) { alerts = !alerts; draw() }
        if (alerts) sheet.body.addView(alertCard { draw() })
        if (!Fitness.allowed(this) && Fitness.available(this)) sheet.body.addView(wideButton("Connect Health Connect") { connectFitness { draw() } })
        sheet.body.addView(space(6))
    }
    open = { date = it; draw(); sheet.scroll.smoothScrollTo(0, 0) }
    draw()
    sheet.show()
    scope.launch { if (runCatching { Fitness.refresh(this@openFitness, true) }.getOrDefault(false)) draw() }
}

/** What may be announced, the same switches as on the PC. */
private fun MainActivity.alertCard(redraw: () -> Unit) = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    background = rounded(panel2, dp(16), Color.TRANSPARENT)
    setPadding(dp(14), dp(4), dp(14), dp(4))
    layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
    fun choose(key: String, value: Any) { HealthAlerts.choose(context, key, value); scope.launch { runCatching { Fitness.refresh(this@alertCard, true) } } }
    // Without this Android lets nothing be read while the app is closed, so nothing could be said.
    if (Fitness.allowed(context) && !Fitness.behind(context)) addView(planRow("Only while Adret is open", "Let it read in the background too", "Allow", null) { moreFitness(redraw) })
    addView(toggleRow("A walk while the goal is in reach", "", HealthAlerts.on(context, "move")) { choose("move", it) })
    addView(toggleRow("Time for bed", "", HealthAlerts.on(context, "bed")) { choose("bed", it) })
    addView(toggleRow("Resting pulse above usual", "", HealthAlerts.on(context, "rest")) { choose("rest", it) })
    listOf(Triple("pulse", "High pulse while sitting still", "From %d bpm"), Triple("stress", "High stress", "From %d"), Triple("oxygen", "Low oxygen", "Below %d%%")).forEach { (key, name, words) ->
        fun say(n: Int) = if (n == 0) "Off" else words.format(n)
        addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(52)
            addView(label(name, 14f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f))
            val value = label(say(HealthAlerts.from(context, key)), 14f, accent, true).also(::addView)
            oneVoice(this); role()
            setOnClickListener { hapticTap(this); val now = HealthAlerts.from(context, key); menu(this, (HealthAlerts.CHOICES.getValue(key) + 0).map { n -> Pick(say(n), on = n == now) { value.text = say(n); choose(key, n); oneVoice(this) } }) }
        })
    }
}

private fun MainActivity.askGoal(done: () -> Unit) {
    val field = input("Steps a day").apply { inputType = android.text.InputType.TYPE_CLASS_NUMBER; filters = arrayOf(android.text.InputFilter.LengthFilter(5)); setText(Fitness.goal(context).toString()); selectAll() }
    android.app.AlertDialog.Builder(this).setTitle("Steps a day").setView(FrameLayout(this).apply { setPadding(dp(20), dp(10), dp(20), 0); addView(field) }).setNegativeButton("Cancel", null)
        .setPositiveButton("Save") { _, _ -> field.text.toString().toIntOrNull()?.let { Fitness.setGoal(this, it); scope.launch { runCatching { Fitness.refresh(this@askGoal, true) } }; done() } }.show().window?.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
    field.requestFocus()
}
/** The numbers, or the way to connect them when there are none yet. */
internal fun MainActivity.showFitness(changed: () -> Unit = {}) = if (Fitness.allowed(this) || Fitness.any(this)) openFitness(changed) else connectFitness(changed)
internal fun MainActivity.fitnessState(): String = when { Fitness.allowed(this) -> "Connected"; Fitness.any(this) -> "From your PC"; Fitness.available(this) -> "Connect"; else -> "Needs Android 14" }
