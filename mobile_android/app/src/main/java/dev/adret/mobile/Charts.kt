package dev.adret.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/**
 * What time went to. The order is also the order they are stacked in, and it is what keeps
 * neighbours apart for colour-blind eyes, so a new kind goes last and gets checked again.
 */
internal enum class Went(val title: String, private val dark: Int, private val light: Int) {
    PRODUCTIVE("Work", 0xFF12A37A.toInt(), 0xFF1A9170.toInt()),
    LEISURE("Leisure", 0xFFC4731A.toInt(), 0xFFB8700A.toInt()),
    REST("Rest", 0xFF5B8FE8.toInt(), 0xFF3F6FC4.toInt()),
    DISTRACTION("Distraction", 0xFFE0605C.toInt(), 0xFFC8453F.toInt()),
    OTHER("Other", 0xFF7C7C85.toInt(), 0xFF8A8D95.toInt());

    val key = name.lowercase()
    fun color(paper: Boolean) = if (paper) light else dark
    companion object { fun of(key: String?) = entries.firstOrNull { it.key == key } ?: OTHER }
}

/** The hours of one day as stacked bars. Touching an hour says what it held. */
@SuppressLint("ViewConstructor", "ClickableViewAccessibility")
internal class HourBars(context: Context, private val hours: Map<Went, IntArray>, private val paper: Boolean, private val ink: Int, private val track: Int, private val picked: (Int?) -> Unit) : View(context) {
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; textSize = 12 * resources.displayMetrics.scaledDensity.coerceAtMost(d * 1.3f) }
    private val box = RectF()
    private var at: Int? = null

    override fun onMeasure(w: Int, h: Int) = setMeasuredDimension(MeasureSpec.getSize(w), (112 * d).toInt())
    override fun onDraw(c: Canvas) {
        val foot = height - 20 * d
        val step = width / 24f
        val wide = step - 3 * d
        for (h in 0..23) {
            val x = h * step + 1.5f * d
            val dim = at != null && at != h
            paint.color = track; paint.alpha = 255
            box.set(x, foot - 3 * d, x + wide, foot); c.drawRoundRect(box, 1.5f * d, 1.5f * d, paint)
            var y = foot
            Went.entries.forEach { kind ->
                val m = hours[kind]?.get(h) ?: 0
                if (m == 0) return@forEach
                val tall = maxOf(2 * d, foot * minOf(m, 60) / 60f)
                paint.color = kind.color(paper); paint.alpha = if (dim) 90 else 255
                box.set(x, y - tall, x + wide, y - if (y < foot) d else 0f)
                c.drawRoundRect(box, 2 * d, 2 * d, paint)
                y -= tall
            }
        }
        for (h in 0..18 step 6) c.drawText("%02d:00".format(h), h * step + 1.5f * d, height - 3 * d, words)
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                val h = (e.x / width * 24).toInt().coerceIn(0, 23)
                if (h != at) { at = h; picked(h); invalidate() }
                if (e.actionMasked == MotionEvent.ACTION_MOVE) parent?.requestDisallowInterceptTouchEvent(true)
            }
            MotionEvent.ACTION_CANCEL -> { at = null; picked(null); invalidate() }
        }
        return true
    }
}

/** Seven days as bars, with the way to the week before and after. The picked day says its number. */
internal fun MainActivity.weekCard(end: LocalDate, date: LocalDate, minutes: (LocalDate) -> Int, small: String, arrows: Boolean, title: (() -> Unit)?, pick: (LocalDate) -> Unit): LinearLayout = card {
    setPadding(dp(16), dp(10), dp(12), dp(12))
    val today = LocalDate.now()
    val days = (6 downTo 0).map { end.minusDays(it.toLong()) }
    val name = when (date) { today -> "Today"; today.minusDays(1) -> "Yesterday"; else -> date.format(DateTimeFormatter.ofPattern("EEEE d MMMM")) }
    fun arrow(back: Boolean) = ImageView(context).apply {
        setImageResource(R.drawable.ic_chevron); imageTintList = android.content.res.ColorStateList.valueOf(muted); rotation = if (back) 90f else -90f
        contentDescription = if (back) "Day before" else "Day after"
        layoutParams = LinearLayout.LayoutParams(dp(48), dp(48)); setPadding(dp(14), dp(14), dp(14), dp(14)); role()
        background = rippleRounded(Color.TRANSPARENT, dp(24), Color.TRANSPARENT)
        val to = if (back) date.minusDays(1) else date.plusDays(1)
        isEnabled = to <= today && (arrows || to >= days.first()); alpha = if (isEnabled) 1f else .3f
        setOnClickListener { hapticTap(this); pick(to) }
    }
    addView(LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            addView(label(name, 13.5f, muted, false).apply { maxLines = 1 })
            addView(label(minutes(date).let { fmtMins(it) }, 28f, textColor, true).apply { letterSpacing = -0.02f; maxLines = 1 }.fits(1.3f))
            if (title != null) { role(tap = "pick a day"); setOnClickListener { hapticTap(this); title() } }
        }, LinearLayout.LayoutParams(0, WRAP, 1f))
        addView(arrow(true)); addView(arrow(false))
    })
    val most = maxOf(30, days.maxOf(minutes))
    addView(LinearLayout(context).apply {
        gravity = Gravity.BOTTOM
        setPadding(0, dp(10), dp(4), 0)
        days.forEach { d ->
            val on = d == date
            val n = minutes(d)
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM
                minimumHeight = dp(48)
                background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
                addView(View(context).apply { background = rounded(if (n == 0) panel2 else if (on) accent else tint(accent, 90), dp(if (n == 0) 2 else 7), Color.TRANSPARENT) }, LinearLayout.LayoutParams(MATCH, if (n == 0) dp(4) else dp(8) + dp(68) * n / most).also { it.setMargins(dp(6), 0, dp(6), 0) })
                addView(label(d.format(DateTimeFormatter.ofPattern("EEE")).take(3), 13f, if (on) accent else faint, on).apply { gravity = Gravity.CENTER; maxLines = 1; setPadding(0, dp(6), 0, dp(2)) }.fits(1.1f))
                contentDescription = "${dayName(d)}, ${if (n == 0) "none" else fmtMins(n)}"
                role(selected = on)
                setOnClickListener { hapticTap(this); pick(d) }
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
        }
    })
    if (small.isNotBlank()) addView(label(small, 13f, muted, false).apply { setPadding(0, dp(8), 0, 0) })
}

/** A coloured dot with its name and, when there is one, its number. */
internal fun MainActivity.legend(items: List<Triple<String, Int, String>>): LinearLayout = LinearLayout(this).apply {
    items.forEach { (name, color, value) -> addView(LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(View(context).apply { background = rounded(color, dp(5), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(9), dp(9)).also { it.marginEnd = dp(7) })
        addView(label(listOf(name, value).filter { it.isNotBlank() }.joinToString(" "), 13f, muted, false).apply { maxLines = 1 }.fits(1.2f))
    }, LinearLayout.LayoutParams(WRAP, WRAP).also { it.marginEnd = dp(16) }) }
}
