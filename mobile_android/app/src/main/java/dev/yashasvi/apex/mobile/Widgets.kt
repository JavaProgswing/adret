package dev.yashasvi.apex.mobile

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import android.view.animation.DecelerateInterpolator

// Progress ring (level XP, focus countdown). Animates to each new value.
class RingView(context: Context, private val trackColor: Int, var color: Int, private val strokeDp: Float = 7f, private val deep: Int = color) : View(context) {
    private val density = resources.displayMetrics.density
    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private val box = RectF()
    private var shown = 0f

    fun setProgress(value: Float, animate: Boolean = true) {
        val target = value.coerceIn(0f, 1f)
        if (!animate) { shown = target; invalidate(); return }
        ValueAnimator.ofFloat(shown, target).apply {
            duration = 900
            interpolator = DecelerateInterpolator()
            addUpdateListener { shown = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        val sw = strokeDp * density
        box.set(sw / 2, sw / 2, width - sw / 2, height - sw / 2)
        track.strokeWidth = sw; track.color = trackColor
        arc.strokeWidth = sw; arc.color = color
        if (deep != color) arc.shader = android.graphics.LinearGradient(0f, 0f, width.toFloat(), height.toFloat(), color, deep, android.graphics.Shader.TileMode.CLAMP)
        canvas.drawArc(box, 0f, 360f, false, track)
        if (shown > 0f) canvas.drawArc(box, -90f, 360f * shown, false, arc)
    }
}

// Tiny bar chart of daily totals; today's bar in the accent, the rest dimmed.
class MiniBars(context: Context, private val barColor: Int, private val dimColor: Int) : View(context) {
    private val density = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rect = RectF()
    private var values: List<Int> = emptyList()
    private var grow = 0f

    fun setValues(v: List<Int>) {
        values = v
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 700
            interpolator = DecelerateInterpolator()
            addUpdateListener { grow = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        if (values.isEmpty()) return
        val max = values.maxOrNull()?.coerceAtLeast(1) ?: 1
        val gap = 4 * density
        val w = (width - gap * (values.size - 1)) / values.size
        values.forEachIndexed { i, v ->
            val h = ((v.toFloat() / max) * height * grow).coerceAtLeast(3 * density)
            val x = i * (w + gap)
            rect.set(x, height - h, x + w, height.toFloat())
            paint.color = if (i == values.lastIndex) barColor else dimColor
            canvas.drawRoundRect(rect, 3 * density, 3 * density, paint)
        }
    }
}

// A ring split into coloured shares, for where the time went.
class DonutView(context: Context, private val trackColor: Int, private val strokeDp: Float = 12f) : View(context) {
    private val density = resources.displayMetrics.density
    private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private val box = RectF()
    private var parts: List<Pair<Int, Float>> = emptyList()
    private var grow = 1f

    /** Colours with their amounts. The ring grows in only when asked, so a tap on a filter does not replay it. */
    fun setParts(next: List<Pair<Int, Float>>, animate: Boolean) {
        parts = next.filter { it.second > 0f }
        if (!animate) { invalidate(); return }
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 700
            interpolator = DecelerateInterpolator()
            addUpdateListener { grow = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        val sw = strokeDp * density
        box.set(sw / 2, sw / 2, width - sw / 2, height - sw / 2)
        arc.strokeWidth = sw
        val total = parts.sumOf { it.second.toDouble() }.toFloat()
        if (total <= 0f) { arc.color = trackColor; canvas.drawOval(box, arc); return }
        // Round ends reach past each share, so leave room for them.
        val cap = Math.toDegrees((sw / box.width()).toDouble()).toFloat()
        val gap = if (parts.size > 1) cap * 2 + 3f else 0f
        var from = -90f
        for ((color, value) in parts) {
            val sweep = 360f * value / total * grow
            arc.color = color
            if (parts.size == 1) canvas.drawArc(box, from, sweep, false, arc)
            else canvas.drawArc(box, from + gap / 2, (sweep - gap).coerceAtLeast(.1f), false, arc)
            from += sweep
        }
    }
}
