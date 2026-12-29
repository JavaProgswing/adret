package dev.adret.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.MotionEvent
import android.view.View
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.abs

/** Five steps of one hue, weak to strong. The desktop's fitness.css has the same ones. */
internal enum class Shades(private val dark: IntArray, private val light: IntArray) {
    GREEN(of(0x233F2F, 0x295F42, 0x35835B, 0x49AB79, 0x71D69F), of(0xD3F1DE, 0xA5DDBB, 0x6DBF91, 0x349867, 0x077045)),
    VIOLET(of(0x38344D, 0x534A78, 0x7366A7, 0x9787D9, 0xBFAFFF), of(0xE8E4FF, 0xCEC6FC, 0xAC9FE8, 0x8574C5, 0x605096)),
    ROSE(of(0x4C2E32, 0x764047, 0xA35762, 0xD47481, 0xFF9BA8), of(0xFFDEE1, 0xFBBAC1, 0xE58F99, 0xC06270, 0x91404D)),
    AMBER(of(0x46351C, 0x6B4C1D, 0x936823, 0xC08933, 0xEDB25A), of(0xF8E5CB, 0xEBC797, 0xD2A15B, 0xAD771B, 0x815200)),
    TEAL(of(0x173F43, 0x005E66, 0x00828D, 0x00AAB8, 0x39D4E4), of(0xCAF0F5, 0x92DCE5, 0x48BECA, 0x0097A5, 0x006E7B)),
    BLUE(of(0x1F3C4C, 0x215976, 0x287AA3, 0x3AA0D4, 0x62CAFF), of(0xCFEDFF, 0x9ED6F8, 0x62B5E4, 0x208DC0, 0x006692));

    /** `level` from 1 to 5. */
    fun at(level: Int, paper: Boolean) = (if (paper) light else dark)[level.coerceIn(1, 5) - 1]
}
private fun of(vararg rgb: Int) = IntArray(rgb.size) { rgb[it] or (0xFF shl 24) }

/** How strong a value looks: 1 to 5, or 0 for nothing. With a goal the strongest means reached. Without one, or when it is hardly ever reached, every shade gets a fifth of the values. Same rules as heat.mjs. */
internal class Scale(values: List<Int>, mark: Int, private val from: Int) {
    private val goal = if (values.count { it >= mark } * 10 >= values.count { it > 0 }) mark else 0
    val low: Int
    val high: Int
    private val cuts: List<Double>
    init {
        val s = values.filter { it > 0 }.sorted()
        fun at(q: Double) = s[((s.size - 1) * q).toInt()]
        if (goal > 0 || s.isEmpty()) { low = if (goal > 0) from else 0; high = goal; cuts = emptyList() }
        else {
            low = at(.05); val apart = at(.95) >= low * 1.15
            high = if (apart) at(.95) else (low * 1.15).toInt() + 1
            cuts = (1..4).map { if (apart) s[((s.size - 1) * it + 4) / 5].toDouble() else low + (high - low) * it / 5.0 }
        }
    }
    fun level(v: Int) = when {
        v <= 0 -> 0
        goal > 0 -> if (v >= goal) 5 else (1 + (v - from) * 4 / (goal - from)).coerceIn(1, 4)
        // A value many days share sits on several cuts: it gets the shade in their middle.
        else -> 1 + (cuts.count { v > it } + cuts.count { v >= it } + 1) / 2
    }
}

/** Days as squares, a column for every week from Monday. Sliding says each day, a tap opens it. */
@SuppressLint("ViewConstructor")
internal class HeatDays(context: Context, private val first: LocalDate, private val today: LocalDate, private val level: (LocalDate) -> Int, private val shades: Shades, private val paper: Boolean,
                        private val empty: Int, private val ink: Int, private val mark: Int, private var chosen: LocalDate, private val on: (LocalDate?) -> Unit, private val open: (LocalDate) -> Unit) : View(context) {
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; textSize = 12 * resources.displayMetrics.scaledDensity.coerceAtMost(d * 1.3f) }
    private val weeks = ((today.toEpochDay() - first.toEpochDay()) / 7 + 1).toInt()
    private val side = words.measureText("Wed") + 8 * d
    private val head = words.textSize + 7 * d
    private var slot = 0f
    private var from = 0f to 0f

    override fun onMeasure(w: Int, h: Int) { val wide = MeasureSpec.getSize(w); slot = (wide - side) / weeks; setMeasuredDimension(wide, (head + slot * 7).toInt()) }
    override fun onDraw(c: Canvas) {
        val gap = 1.5f * d; val r = minOf(4 * d, slot / 4)
        listOf(0 to "Mon", 2 to "Wed", 4 to "Fri", 6 to "Sun").forEach { (i, t) -> c.drawText(t, 0f, head + slot * (i + .5f) + words.textSize * .36f, words) }
        var free = side
        for (w in 0 until weeks) for (i in 0..6) {
            val date = first.plusDays(w * 7L + i); val x = side + w * slot; val y = head + i * slot
            if (date > today) break
            if (date.dayOfMonth == 1 || (w == 0 && i == 0 && date.dayOfMonth < 15)) date.format(MONTH).let { if (x >= free && x + words.measureText(it) <= width) { c.drawText(it, x, words.textSize, words); free = x + words.measureText(it) + 8 * d } }
            val n = level(date)
            paint.style = Paint.Style.FILL; paint.color = if (n == 0) empty else shades.at(n, paper)
            c.drawRoundRect(x + gap, y + gap, x + slot - gap, y + slot - gap, r, r, paint)
            if (date == chosen) { paint.style = Paint.Style.STROKE; paint.strokeWidth = 2 * d; paint.color = mark; c.drawRoundRect(x + gap, y + gap, x + slot - gap, y + slot - gap, r, r, paint) }
        }
    }
    private fun at(e: MotionEvent): LocalDate? = first.plusDays(((e.x - side) / slot).toInt().coerceIn(0, weeks - 1) * 7L + ((e.y - head) / slot).toInt().coerceIn(0, 6)).takeIf { it <= today }
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> { from = e.x to e.y; show(at(e)) }
            MotionEvent.ACTION_MOVE -> {
                // Sideways is for the squares; up and down still scrolls the page.
                if (abs(e.x - from.first) > 10 * d) parent?.requestDisallowInterceptTouchEvent(true)
                show(at(e))
            }
            MotionEvent.ACTION_UP -> if (abs(e.x - from.first) < 10 * d && abs(e.y - from.second) < 10 * d) at(e)?.let { performClick(); open(it) }
            MotionEvent.ACTION_CANCEL -> on(null)
        }
        return true
    }
    private fun show(date: LocalDate?) { if (date != null && date != chosen) { chosen = date; performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK); invalidate() }; if (date != null) on(date) }
    override fun performClick(): Boolean = super.performClick()
    private companion object { val MONTH: DateTimeFormatter = DateTimeFormatter.ofPattern("MMM") }
}
