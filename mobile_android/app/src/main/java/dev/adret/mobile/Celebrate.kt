package dev.adret.mobile

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

// Confetti over the whole screen — the phone twin of the desktop's
// src/lib/celebrate.js. Skipped entirely when the system has animations off.
class ConfettiView(context: Context) : View(context) {
    private class Part(
        var x: Float, var y: Float, var vx: Float, var vy: Float,
        val size: Float, val color: Int, var rot: Float, val spin: Float,
        val circle: Boolean, var life: Int,
    )

    private val parts = ArrayList<Part>()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val density = resources.displayMetrics.density
    private var running = false

    init {
        isClickable = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    private fun motionOff(): Boolean = runCatching {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)

    private fun add(list: List<Part>) {
        if (motionOff()) return
        parts.addAll(list)
        if (parts.size > 600) parts.subList(0, parts.size - 600).clear()
        if (!running) { running = true; postInvalidateOnAnimation() }
    }

    private fun r(a: Float, b: Float) = a + Random.nextFloat() * (b - a)

    // A burst from a point (a checkbox, a button). power ~1 small, ~2 big.
    fun burst(x: Float, y: Float, count: Int = 36, power: Float = 1f, colors: IntArray = COLORS) {
        add(List(count) {
            val a = r(0f, (2 * PI).toFloat())
            val speed = r(4f, 11f) * power * density / 2.4f
            Part(x, y, cos(a) * speed, sin(a) * speed - 3f * density / 2.4f,
                r(5f, 10f) * density / 2f, colors.random(), r(0f, 6f), r(-0.3f, 0.3f),
                Random.nextFloat() < 0.35f, r(55f, 95f).toInt())
        })
    }

    // Falls from the top edge across the whole width.
    fun rain(count: Int = 140, colors: IntArray = COLORS) {
        val w = width.toFloat().coerceAtLeast(1f)
        add(List(count) {
            Part(r(0f, w), r(-height * 0.3f, 0f), r(-1.5f, 1.5f) * density / 2.4f, r(2f, 6f) * density / 2.4f,
                r(6f, 11f) * density / 2f, colors.random(), r(0f, 6f), r(-0.25f, 0.25f),
                Random.nextFloat() < 0.3f, r(140f, 220f).toInt())
        })
    }

    // Two cannons from the bottom corners — for level-ups and badges.
    fun cannons(colors: IntArray = COLORS) {
        val w = width.toFloat(); val h = height.toFloat()
        for (side in listOf(-1f, 1f)) {
            val x = if (side < 0) 0f else w
            add(List(70) {
                val a = (-PI / 2 + side * r(0.25f, 0.75f)).toFloat()
                val speed = r(12f, 22f) * density / 2.4f
                Part(x, h * 0.85f, cos(a) * speed, sin(a) * speed, r(6f, 11f) * density / 2f,
                    colors.random(), r(0f, 6f), r(-0.3f, 0.3f), Random.nextFloat() < 0.3f, r(110f, 170f).toInt())
            })
        }
    }

    override fun onDraw(canvas: Canvas) {
        val g = 0.32f * density / 2.4f
        val it = parts.iterator()
        while (it.hasNext()) {
            val p = it.next()
            p.vx *= 0.985f
            p.vy = p.vy * 0.985f + g
            p.x += p.vx; p.y += p.vy
            p.rot += p.spin
            p.life -= 1
            if (p.life <= 0 || p.y > height + 40) { it.remove(); continue }
            paint.color = p.color
            paint.alpha = (255 * (p.life / 30f).coerceAtMost(1f)).toInt()
            canvas.save()
            canvas.translate(p.x, p.y)
            canvas.rotate(Math.toDegrees(p.rot.toDouble()).toFloat())
            if (p.circle) {
                canvas.drawCircle(0f, 0f, p.size / 2, paint)
            } else {
                // Flat ribbons flutter by squashing one axis with the rotation.
                canvas.scale(1f, abs(cos(p.rot * 1.7f)) + 0.15f)
                canvas.drawRect(-p.size / 2, -p.size / 4, p.size / 2, p.size / 4, paint)
            }
            canvas.restore()
        }
        if (parts.isNotEmpty()) postInvalidateOnAnimation() else running = false
    }

    companion object {
        val COLORS = intArrayOf(
            Color.parseColor("#8B7CF6"), Color.parseColor("#5EEAD4"), Color.parseColor("#FBBF24"),
            Color.parseColor("#F472B6"), Color.parseColor("#60A5FA"), Color.parseColor("#A3E635"),
        )
        val FIRE = intArrayOf(
            Color.parseColor("#F97316"), Color.parseColor("#FB923C"), Color.parseColor("#FBBF24"),
            Color.parseColor("#EF4444"), Color.parseColor("#FDE68A"),
        )
    }
}

// Short "cheer" cards that slide up above the nav bar and read the moment.
class Cheers(private val host: FrameLayout, private val panel: Int, private val ink: Int, private val inkMuted: Int, private val shown: () -> Unit = {}) {
    private val ctx = host.context
    private val density = ctx.resources.displayMetrics.density
    private var current: View? = null
    /** How far up a card sits. It moves when the keyboard comes or goes, and the cards with it. */
    var bottomOffsetPx = 0
        set(value) {
            if (field == value) return
            val by = value - field
            field = value
            (listOfNotNull(current) + riders.filter { it.parent === host }).forEach { v ->
                v.layoutParams = (v.layoutParams as FrameLayout.LayoutParams).also { it.bottomMargin += by }
            }
        }
    private val riders = ArrayList<View>()

    /** Another card that floats at the same height. */
    fun rides(view: View) { riders.removeAll { it.parent !== host }; riders += view }

    fun show(title: String, emoji: String = "", sub: String = "", tone: Int = Color.parseColor("#8B7CF6"), undo: (() -> Unit)? = null) {
        current?.let { host.removeView(it) }
        shown()
        val card = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            val pad = (14 * density).toInt()
            setPadding(pad, (12 * density).toInt(), pad + (4 * density).toInt(), (12 * density).toInt())
            background = GradientDrawable().apply {
                setColor(panel)
                cornerRadius = 18 * density
                setStroke((1 * density).toInt(), Color.argb(110, Color.red(tone), Color.green(tone), Color.blue(tone)))
            }
            elevation = 12 * density
            if (emoji.isNotBlank()) addView(TextView(ctx).apply {
                setText(emoji)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
                setPadding(0, 0, (12 * density).toInt(), 0)
            })
            addView(LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                addView(TextView(ctx).apply {
                    setText(title)
                    if (undo != null) maxWidth = (232 * density).toInt()
                    setTextColor(ink)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
                    typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
                })
                if (sub.isNotBlank()) addView(TextView(ctx).apply {
                    setText(sub)
                    if (undo != null) maxWidth = (232 * density).toInt()
                    setTextColor(inkMuted)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                })
            })
            if (undo != null) addView(TextView(ctx).apply {
                setText("Undo")
                minHeight = (48 * density).toInt()
                gravity = Gravity.CENTER_VERTICAL
                role()
                setTextColor(tone)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
                setPadding((18 * density).toInt(), (10 * density).toInt(), (6 * density).toInt(), (10 * density).toInt())
                setOnClickListener { dismiss(whole()); undo() }
            })
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
            ).also { it.bottomMargin = bottomOffsetPx + (12 * density).toInt(); it.leftMargin = (16 * density).toInt(); it.rightMargin = (16 * density).toInt() }
            translationY = 80 * density
            alpha = 0f
            setOnClickListener { dismiss(this) }
        }
        card.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        host.addView(card)
        current = card
        card.animate().translationY(0f).alpha(1f).setDuration(380).setInterpolator(OvershootInterpolator(1.4f)).start()
        card.postDelayed({ dismiss(card) }, readingTime(ctx, if (undo != null) 5200 else 3800, undo != null))
    }

    fun clear() { current?.let { host.removeView(it) }; current = null }

    private fun View.whole(): View { var v = this; while (v.parent !== host && v.parent is View) v = v.parent as View; return v }

    private fun dismiss(card: View) {
        if (card.parent == null) return
        card.animate().translationY(60 * density).alpha(0f).setDuration(220).withEndAction {
            host.removeView(card)
            if (current === card) current = null
        }.start()
    }
}

// Words for the moment, so a cheer isn't the same "Great job!" every time.
object CheerLines {
    private val hour get() = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)

    fun taskDone(title: String, left: Int): Pair<String, String> {
        val head = when {
            left == 0 -> "Inbox zero!"
            hour < 9 -> listOf("Early win", "Morning momentum", "Off to a flying start").random()
            hour >= 22 -> listOf("Late-night closer", "Done before bed", "Night owl win").random()
            else -> listOf("Nice, that's done", "One down", "Checked off", "Clean finish", "Momentum").random()
        }
        val sub = if (left == 0) "Every open task is done." else "${title.take(40)} · $left left"
        return head to sub
    }

    fun journal(streak: Int): Pair<String, String> = when {
        streak in setOf(3, 7, 14, 21, 30, 50, 100) -> "$streak-day journal streak!" to "Keep showing up for yourself."
        streak > 1 -> listOf("Written down", "Captured", "Noted, safely").random() to "$streak days in a row"
        else -> "Journal started" to "Day one of the streak."
    }

    fun focus(minutes: Int): Pair<String, String> =
        listOf("Deep work done", "Focus block complete", "You stayed with it").random() to "$minutes minutes of focus"
}

// Count-up for headline numbers: "0 → 420".
fun TextView.countTo(target: Int, suffix: String = "", ms: Long = 700) {
    ValueAnimator.ofInt(0, target).apply {
        duration = ms
        addUpdateListener { text = "${it.animatedValue}$suffix" }
        start()
    }
}
