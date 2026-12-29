package dev.adret.mobile

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.util.WeakHashMap
import kotlin.math.abs
import kotlin.math.sign

/** Every movement in the app: one curve, short times, and none at all when the phone has animations off. */
object Motion {
    val ease = PathInterpolator(.2f, 0f, 0f, 1f)
    val on: Boolean get() = ValueAnimator.areAnimatorsEnabled()
    private val sizing = WeakHashMap<View, ValueAnimator>()

    /** Opens or closes a view by its height, so what is below it slides instead of jumping. */
    fun expand(view: View, open: Boolean, after: (() -> Unit)? = null) {
        sizing.remove(view)?.cancel()
        val lp = view.layoutParams
        val room = (view.parent as? View)?.width ?: 0
        if (!on || !view.isAttachedToWindow || room == 0) {
            lp.height = ViewGroup.LayoutParams.WRAP_CONTENT
            view.layoutParams = lp
            view.visibility = if (open) View.VISIBLE else View.GONE
            view.alpha = 1f
            after?.invoke()
            return
        }
        val from = if (view.visibility == View.VISIBLE) view.height else 0
        val margins = lp as? ViewGroup.MarginLayoutParams
        view.measure(
            View.MeasureSpec.makeMeasureSpec(room - (margins?.leftMargin ?: 0) - (margins?.rightMargin ?: 0), View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED),
        )
        val full = view.measuredHeight.coerceAtLeast(1)
        val to = if (open) full else 0
        lp.height = from.coerceAtLeast(1)
        view.layoutParams = lp
        view.visibility = View.VISIBLE
        sizing[view] = ValueAnimator.ofInt(from, to).apply {
            duration = (140 + abs(to - from) / view.resources.displayMetrics.density * .28f).toLong().coerceIn(160, 300)
            interpolator = ease
            addUpdateListener {
                lp.height = (it.animatedValue as Int).coerceAtLeast(1)
                view.alpha = (lp.height / full.toFloat()).coerceIn(0f, 1f)
                view.layoutParams = lp
            }
            addListener(object : AnimatorListenerAdapter() {
                private var stopped = false
                override fun onAnimationCancel(animation: Animator) { stopped = true }
                override fun onAnimationEnd(animation: Animator) {
                    if (stopped) return
                    sizing.remove(view)
                    lp.height = ViewGroup.LayoutParams.WRAP_CONTENT
                    view.layoutParams = lp
                    view.alpha = 1f
                    view.visibility = if (open) View.VISIBLE else View.GONE
                    after?.invoke()
                }
            })
            start()
        }
    }

    /** An empty screen's drawing lands softly the first time it is seen. */
    fun arrive(view: View) {
        if (!on) return
        view.alpha = 0f; view.scaleX = .9f; view.scaleY = .9f
        view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) {
                v.removeOnAttachStateChangeListener(this)
                v.animate().alpha(1f).scaleX(1f).scaleY(1f).setStartDelay(80).setDuration(420).setInterpolator(android.view.animation.OvershootInterpolator(1.6f)).start()
            }
            override fun onViewDetachedFromWindow(v: View) {}
        })
    }

    // ── lists that are drawn again ───────────────────────────────────────────
    private const val ROW = "row:"
    fun key(view: View, id: String) { view.tag = ROW + id }

    private fun rows(root: ViewGroup, out: LinkedHashMap<String, View> = LinkedHashMap()): Map<String, View> {
        for (i in 0 until root.childCount) {
            val child = root.getChildAt(i)
            if (child.visibility != View.VISIBLE) continue
            val tag = child.tag
            if (tag is String && tag.startsWith(ROW)) out[tag] = child
            else if (child is ViewGroup) rows(child, out)
        }
        return out
    }

    private fun top(view: View): Int { val at = IntArray(2); view.getLocationInWindow(at); return at[1] - view.translationY.toInt() }

    /** Draws a list again, then slides every row from where it was and fades in the new ones. */
    fun redraw(root: ViewGroup, draw: () -> Unit) {
        val before = if (on && root.isAttachedToWindow) rows(root).mapValues { top(it.value) } else emptyMap()
        draw()
        if (before.isEmpty()) return
        root.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                root.viewTreeObserver.removeOnPreDrawListener(this)
                val height = root.rootView.height
                rows(root).forEach { (id, view) ->
                    val was = before[id]
                    val now = top(view)
                    if (was == null) {
                        view.alpha = 0f
                        view.scaleX = .97f; view.scaleY = .97f
                        view.animate().alpha(1f).scaleX(1f).scaleY(1f).setStartDelay(60).setDuration(220).setInterpolator(ease).start()
                    } else if (was != now && abs(was - now) < height) {
                        view.translationY = (was - now).toFloat()
                        view.animate().translationY(0f).setStartDelay(0).setDuration(280).setInterpolator(ease).start()
                    }
                }
                return true
            }
        })
    }
}

/**
 * A list row that can be pushed aside: right for one thing, left for another.
 * What lets go is what the words behind it say; a short push springs back.
 */
@SuppressLint("ViewConstructor", "ClickableViewAccessibility")
class SwipeRow(
    context: Context, private val front: View,
    private val right: Side?, private val left: Side?,
    private val held: (Boolean) -> Unit,
) : FrameLayout(context) {
    class Side(val text: String, val fill: Int, val ink: Int, val run: (SwipeRow) -> Unit)

    private val density = resources.displayMetrics.density
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val box = RectF()
    private var downX = 0f
    private var downY = 0f
    private var dragging = false
    private var armed = false
    private var speed: VelocityTracker? = null

    init {
        addView(front, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        setWillNotDraw(false)
        paint.typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        paint.textSize = 13.5f * resources.displayMetrics.scaledDensity
    }

    private val reach get() = width * .3f

    override fun onDraw(canvas: Canvas) {
        val dx = front.translationX
        if (abs(dx) < 1f) return
        val side = (if (dx > 0) right else left) ?: return
        val pull = (abs(dx) / reach).coerceIn(0f, 1f)
        val gap = 6 * density
        if (dx > 0) box.set(0f, gap / 2, dx - gap, height - gap / 2) else box.set(width + dx + gap, gap / 2, width.toFloat(), height - gap / 2)
        if (box.width() <= 0) return
        canvas.save()
        canvas.clipRect(box)
        paint.color = side.fill
        paint.alpha = (70 + 185 * pull * pull).toInt().coerceAtMost(255)
        canvas.drawRoundRect(box, 12 * density, 12 * density, paint)
        paint.color = side.ink
        paint.alpha = (255 * pull).toInt()
        val words = paint.measureText(side.text)
        val x = if (dx > 0) 16 * density else width - 16 * density - words
        canvas.drawText(side.text, x, height / 2f - (paint.ascent() + paint.descent()) / 2, paint)
        canvas.restore()
    }

    override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = e.rawX; downY = e.rawY; dragging = false; armed = false
                front.animate().cancel()
                speed?.recycle()
                speed = VelocityTracker.obtain()
                speed?.addMovement(e)
            }
            MotionEvent.ACTION_MOVE -> {
                speed?.addMovement(e)
                val dx = e.rawX - downX
                val dy = e.rawY - downY
                if (!dragging && abs(dx) > slop && abs(dx) > abs(dy) * 1.6f) {
                    dragging = true
                    downX += slop * sign(dx)
                    parent?.requestDisallowInterceptTouchEvent(true)
                    held(true)
                    return true
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> letGo(false)
        }
        return dragging
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        speed?.addMovement(e)
        when (e.actionMasked) {
            MotionEvent.ACTION_MOVE -> if (dragging) {
                val dx = e.rawX - downX
                val side = if (dx > 0) right else left
                front.translationX = if (side == null) dx * .15f else dx
                val past = side != null && abs(dx) > reach
                if (past != armed) {
                    armed = past
                    if (past) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                }
                invalidate()
            }
            MotionEvent.ACTION_UP -> {
                speed?.computeCurrentVelocity(1000)
                val v = speed?.xVelocity ?: 0f
                val dx = front.translationX
                val flung = abs(v) > 900 * density && sign(v) == sign(dx) && abs(dx) > reach * .4f
                letGo(dragging && (armed || flung))
            }
            MotionEvent.ACTION_CANCEL -> letGo(false)
        }
        return dragging
    }

    private fun letGo(act: Boolean) {
        speed?.recycle(); speed = null
        if (!dragging) return
        dragging = false
        parent?.requestDisallowInterceptTouchEvent(false)
        held(false)
        val dx = front.translationX
        val side = if (dx > 0) right else left
        val move = front.animate().setInterpolator(Motion.ease).setUpdateListener { invalidate() }
        if (act && side != null) {
            performHapticFeedback(HapticFeedbackConstants.CONFIRM)
            move.translationX(sign(dx) * width).setDuration(180).withEndAction { side.run(this) }.start()
        } else move.translationX(0f).setDuration(220).start()
    }

    /** Folds the emptied row away, then goes on. */
    fun leave(after: () -> Unit) = Motion.expand(this, false, after)
}

/** A panel that rises from the bottom edge. Drag it down, tap outside or press back to close it. */
@SuppressLint("ViewConstructor")
class Sheet(private val host: FrameLayout, fill: Int, handle: Int, private val closed: () -> Unit) : FrameLayout(host.context) {
    private val density = resources.displayMetrics.density
    private val scrim = View(context).apply { setBackgroundColor(0x99000000.toInt()); alpha = 0f }
    val body = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    val head = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    val foot = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    val scroll = ScrollView(context).apply { isVerticalScrollBarEnabled = false; addView(body) }
    private val panel = Panel(context)
    private var leaving = false
    private var below = 0

    init {
        val side = (18 * density).toInt()
        isClickable = true
        addView(scrim, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        scrim.setOnClickListener { close() }
        panel.orientation = LinearLayout.VERTICAL
        panel.isClickable = true
        panel.background = GradientDrawable().apply {
            setColor(fill)
            val r = 24 * density
            cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
        }
        panel.addView(View(context).apply {
            background = GradientDrawable().apply { setColor(handle); cornerRadius = 2 * density }
            layoutParams = LinearLayout.LayoutParams((36 * density).toInt(), (4 * density).toInt()).also {
                it.gravity = Gravity.CENTER_HORIZONTAL; it.topMargin = (10 * density).toInt(); it.bottomMargin = (10 * density).toInt()
            }
        })
        head.setPadding(side, 0, side, 0)
        body.setPadding(side, 0, side, (12 * density).toInt())
        foot.setPadding(side, 0, side, 0)
        panel.addView(head)
        panel.addView(scroll, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, 1f))
        panel.addView(foot)
        addView(panel, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            // As wide as the pages, also on a phone held sideways.
            val side = ((resources.displayMetrics.widthPixels - bars.left - bars.right - MainActivity.WIDEST * density) / 2).toInt().coerceAtLeast(0)
            panel.layoutParams = (panel.layoutParams as LayoutParams).also { it.setMargins(bars.left + side, bars.top + (12 * density).toInt(), bars.right + side, 0) }
            val next = maxOf(bars.bottom, ime)
            val grew = next - below
            below = next
            panel.setPadding(0, 0, 0, next)
            // The keyboard moves the panel; let it glide with it.
            if (Motion.on && !leaving && isLaidOut && grew != 0 && panel.translationY == 0f) {
                panel.translationY = grew.toFloat()
                panel.animate().translationY(0f).setDuration(230).setInterpolator(Motion.ease).start()
            }
            WindowInsetsCompat.CONSUMED
        }
    }

    fun show() {
        // Nothing behind the panel can be reached while it is open.
        for (i in 0 until host.childCount) host.getChildAt(i).importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        scrim.contentDescription = "Close"
        host.addView(this, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        ViewCompat.requestApplyInsets(this)
        if (!Motion.on) { scrim.alpha = 1f; return }
        panel.visibility = View.INVISIBLE
        post {
            panel.visibility = View.VISIBLE
            panel.translationY = panel.height.toFloat()
            panel.animate().translationY(0f).setDuration(300).setInterpolator(Motion.ease).start()
            scrim.animate().alpha(1f).setDuration(220).start()
        }
    }

    fun close() {
        if (leaving) return
        leaving = true
        for (i in 0 until host.childCount) host.getChildAt(i).importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_AUTO
        closed()
        if (!Motion.on) { host.removeView(this); return }
        scrim.animate().alpha(0f).setDuration(200).start()
        panel.animate().translationY(panel.height.toFloat()).setDuration(220).setInterpolator(Motion.ease)
            .withEndAction { host.removeView(this) }.start()
    }

    private inner class Panel(context: Context) : LinearLayout(context) {
        private val slop = ViewConfiguration.get(context).scaledTouchSlop
        private var downX = 0f
        private var downY = 0f
        private var pulling = false
        private var speed: VelocityTracker? = null

        override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = e.rawX; downY = e.rawY; pulling = false; speed?.recycle(); speed = VelocityTracker.obtain() }
                MotionEvent.ACTION_MOVE -> {
                    val dy = e.rawY - downY
                    if (dy > slop && dy > abs(e.rawX - downX) * 1.4f && scroll.scrollY == 0) { pulling = true; downY += slop; return true }
                }
            }
            return false
        }

        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(e: MotionEvent): Boolean {
            if (e.actionMasked == MotionEvent.ACTION_DOWN) return true
            val dy = e.rawY - downY
            if (!pulling && e.actionMasked == MotionEvent.ACTION_MOVE && dy > slop) { pulling = true; downY += slop }
            if (!pulling) return true
            speed?.addMovement(e)
            when (e.actionMasked) {
                MotionEvent.ACTION_MOVE -> { translationY = (e.rawY - downY).coerceAtLeast(0f); scrim.alpha = 1f - (translationY / height).coerceIn(0f, 1f) }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    pulling = false
                    speed?.computeCurrentVelocity(1000)
                    val v = speed?.yVelocity ?: 0f
                    speed?.recycle(); speed = null
                    if (translationY > height * .3f || v > 1100 * density) close()
                    else { animate().translationY(0f).setDuration(220).setInterpolator(Motion.ease).start(); scrim.animate().alpha(1f).setDuration(220).start() }
                }
            }
            return true
        }
    }
}
