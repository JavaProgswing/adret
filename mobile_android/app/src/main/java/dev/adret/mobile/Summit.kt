package dev.adret.mobile

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.Shader
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
import java.time.LocalTime
import org.json.JSONArray
import kotlin.math.PI
import kotlin.math.cos

/** Lines for the block screen, the same ones the desktop shows (electron/limits/quotes.json). */
object Quotes {
    private var last = -1

    fun next(context: Context): Pair<String, String> = runCatching {
        val all = JSONArray(context.assets.open("quotes.json").bufferedReader().use { it.readText() })
        var i = (0 until all.length()).random()
        if (i == last) i = (i + 1) % all.length()
        last = i
        all.getJSONArray(i).let { it.getString(0) to it.getString(1) }
    }.getOrDefault("Well begun is half done." to "Greek proverb")
}

/**
 * The mountain behind the block screen. The flag stands as far up as [share], 0 to 1.
 * The sun, or the moon at night, grows and shrinks at the pace of a slow breath.
 */
class SummitView(context: Context, private val share: Float, private val breathing: Boolean = true) : View(context) {
    private class Look(sky: String, land: String, snow: String, light: String) {
        val sky = colors(sky); val land = colors(land); val snow = colors(snow); val light = Color.parseColor(light)
        private fun colors(list: String) = list.split(" ").map { Color.parseColor(it) }.toIntArray()
    }

    private val hour = LocalTime.now().hour
    private val night = hour < 5 || hour >= 20
    private val look = when {
        night -> Look("#070c20 #16264f #3a5594", "#2a4079 #182752 #0b1330", "#dfe7fb #7f95c9", "#e8edff")
        hour < 8 -> Look("#1d2c60 #b7667c #ffc08a", "#8a6291 #4d4276 #1d1d46", "#fff1ea #c99bb0", "#ffdf9e")
        hour < 17 -> Look("#174fa8 #4c8ddf #b3d8ff", "#7ba6dc #3a6cab #10284e", "#f6faff #9db9ea", "#ffd98a")
        else -> Look("#1f2057 #9c4b78 #ffab6c", "#7d4c80 #483566 #1b173c", "#ffece0 #b98aae", "#ffc777")
    }
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE; textAlign = Paint.Align.CENTER
        textSize = android.util.TypedValue.applyDimension(android.util.TypedValue.COMPLEX_UNIT_SP, 13f, resources.displayMetrics)
    }
    private val shape = Path()
    private val route = Path()
    private val done = Path()
    private val measure = PathMeasure()
    private val spot = FloatArray(2)
    private var climbed = share

    /** Where the words begin, in pixels. The view darkens from just above there. */
    var wordsTop = 0
        set(value) { if (field != value) { field = value; invalidate() } }
    private var breath = 0f
    private val moving = ValueAnimator.areAnimatorsEnabled()
    private val running = ArrayList<ValueAnimator>()

    init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (!moving) return
        climbed = 0f
        running += ValueAnimator.ofFloat(0f, share).apply {
            duration = 2000; startDelay = 250; interpolator = DecelerateInterpolator(1.6f)
            addUpdateListener { climbed = it.animatedValue as Float; invalidate() }
        }
        running += ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 10_000; repeatCount = ValueAnimator.INFINITE; interpolator = LinearInterpolator()
            addUpdateListener { breath = it.animatedValue as Float; invalidate() }
        }
        running.forEach { it.start() }
    }

    override fun onDetachedFromWindow() {
        running.forEach { it.cancel() }
        running.clear()
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        val x = w.toFloat(); val y = h.toFloat()
        route.reset()
        route.moveTo(.06f * x, .60f * y)
        route.cubicTo(.16f * x, .555f * y, .26f * x, .56f * y, .33f * x, .52f * y)
        route.cubicTo(.40f * x, .48f * y, .44f * x, .465f * y, .47f * x, .42f * y)
        route.cubicTo(.50f * x, .375f * y, .54f * x, .36f * y, .555f * x, .31f * y)
        route.cubicTo(.565f * x, .28f * y, .575f * x, .26f * y, .58f * x, .235f * y)
        measure.setPath(route, false)
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat(); val h = height.toFloat()
        if (w == 0f) return
        paint.shader = LinearGradient(0f, 0f, 0f, h * .66f, look.sky, floatArrayOf(0f, .55f, 1f), Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        if (night) for (i in 0 until 22) {
            paint.color = if (i % 4 == 0) 0xE6FFFFFF.toInt() else 0x99FFFFFF.toInt()
            canvas.drawCircle((i * 61 % 100) / 100f * w, (4 + i * 37 % 34) / 100f * h, (if (i % 3 == 0) 1.4f else .9f) * d, paint)
        }

        // In for four seconds, out for six.
        val wave = if (breath < .4f) breath / .4f else 1f - (breath - .4f) / .6f
        val size = .62f + .88f * (1f - cos(wave * PI).toFloat()) / 2f
        val sunX = w * .8f; val sunY = h * .145f
        paint.color = look.light
        paint.alpha = 40; canvas.drawCircle(sunX, sunY, 44 * d * size, paint)
        paint.alpha = 62; canvas.drawCircle(sunX, sunY, 31 * d * size, paint)
        paint.alpha = 255; canvas.drawCircle(sunX, sunY, 18 * d, paint)
        if (moving && breathing) {
            val edge = minOf(breath, kotlin.math.abs(breath - .4f), 1f - breath)
            words.alpha = (255 * (edge / .04f).coerceIn(0f, 1f)).toInt()
            canvas.drawText(if (breath < .4f) "Breathe in" else "Breathe out", sunX, sunY + 86 * d, words)
        }

        ridge(canvas, look.land[0], w, h, floatArrayOf(.52f, .45f, .49f, .42f, .50f, .44f, .47f))
        val topX = w * .58f; val topY = h * .225f; val foot = h * .66f
        paint.color = look.snow[0]
        shape.reset(); shape.moveTo(topX, topY); shape.lineTo(-w * .22f, foot); shape.lineTo(w * 1.38f, foot); shape.close()
        canvas.drawPath(shape, paint)
        paint.color = look.snow[1]
        shape.reset(); shape.moveTo(topX, topY); shape.lineTo(w * 1.38f, foot); shape.lineTo(w * .82f, foot)
        shape.lineTo(w * .74f, h * .52f); shape.lineTo(w * .60f, h * .44f); shape.lineTo(w * .68f, h * .37f); shape.lineTo(w * .57f, h * .30f); shape.close()
        canvas.drawPath(shape, paint)

        line.color = 0x700C1A3C; line.strokeWidth = 3 * d
        line.pathEffect = android.graphics.DashPathEffect(floatArrayOf(.1f, 9 * d), 0f)
        canvas.drawPath(route, line)
        line.pathEffect = null; line.color = 0xFFFF7A2F.toInt(); line.strokeWidth = 3.6f * d
        val far = measure.length * climbed.coerceIn(0f, 1f)
        done.reset(); measure.getSegment(0f, far, done, true)
        canvas.drawPath(done, line)

        paint.shader = LinearGradient(0f, h * .5f, 0f, h * .7f, look.land[1], look.land[2], Shader.TileMode.CLAMP)
        shape.reset(); shape.moveTo(0f, h * .585f)
        shape.cubicTo(w * .3f, h * .545f, w * .6f, h * .60f, w, h * .55f); shape.lineTo(w, h); shape.lineTo(0f, h); shape.close()
        canvas.drawPath(shape, paint)
        // The words sit on this.
        val from = if (wordsTop > 0) wordsTop.toFloat() else h * .62f
        // Large text can reach the flag. It then stands behind the shade.
        measure.getPosTan(far, spot, null)
        val covered = spot[1] > from - 4 * d
        if (covered) { paint.shader = null; flag(canvas, far) }
        paint.shader = LinearGradient(0f, from - 80 * d, 0f, from + 12 * d, 0x00050A1C, 0xB8050A1C.toInt(), Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        if (!covered) flag(canvas, far)
    }

    private fun flag(canvas: Canvas, far: Float) {
        measure.getPosTan(far, spot, null)
        val (x, y) = spot
        line.color = Color.WHITE; line.strokeWidth = 2.6f * d
        canvas.drawLine(x, y, x, y - 30 * d, line)
        paint.color = 0xFFFF7A2F.toInt()
        shape.reset(); shape.moveTo(x + d, y - 30 * d); shape.lineTo(x + 21 * d, y - 23 * d); shape.lineTo(x + d, y - 16 * d); shape.close()
        canvas.drawPath(shape, paint)
        canvas.drawCircle(x, y, 4.5f * d, paint)
        canvas.drawCircle(x, y, 5.5f * d, line)
    }

    private fun ridge(c: Canvas, color: Int, w: Float, h: Float, tops: FloatArray) {
        paint.color = color
        shape.reset(); shape.moveTo(0f, h)
        tops.forEachIndexed { i, y -> shape.lineTo(w * i / (tops.size - 1), h * y) }
        shape.lineTo(w, h); shape.close()
        c.drawPath(shape, paint)
    }
}
