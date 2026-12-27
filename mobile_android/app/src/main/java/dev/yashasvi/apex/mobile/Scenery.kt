package dev.yashasvi.apex.mobile

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.view.View
import android.view.animation.DecelerateInterpolator
import java.time.LocalTime
import kotlin.math.PI
import kotlin.math.sin

/** What a title is about, so its row can carry a matching icon and colour. Same rules as the desktop's kinds.mjs. */
object Kinds {
    class Look(val icon: Int, val hue: Float, val brand: Boolean = false)

    private val looks = mapOf(
        "codeforces" to Look(R.drawable.ic_kind_codeforces, 215f, true),
        "leetcode" to Look(R.drawable.ic_kind_leetcode, 38f, true),
        "codechef" to Look(R.drawable.ic_kind_codechef, 28f, true),
        "scan" to Look(R.drawable.ic_kind_scan, 350f),
        "research" to Look(R.drawable.ic_kind_research, 174f),
        "send" to Look(R.drawable.ic_kind_send, 42f),
        "dsa" to Look(R.drawable.ic_kind_dsa, 262f),
        "server" to Look(R.drawable.ic_kind_server, 24f),
        "net" to Look(R.drawable.ic_kind_net, 322f),
        "book" to Look(R.drawable.ic_kind_book, 212f),
        "pad" to Look(R.drawable.ic_kind_pad, 142f),
        "window" to Look(R.drawable.ic_kind_window, 195f),
        "pen" to Look(R.drawable.ic_kind_pen, 48f),
        "heart" to Look(R.drawable.ic_kind_heart, 352f),
        "sun" to Look(R.drawable.ic_kind_sun, 38f),
        "flame" to Look(R.drawable.ic_kind_flame, 20f),
        "medal" to Look(R.drawable.ic_kind_medal, 42f),
        "calendar" to Look(R.drawable.ic_kind_calendar, 152f),
        "help" to Look(R.drawable.ic_kind_help, 322f),
        "timer" to Look(R.drawable.ic_kind_timer, 212f),
        "phone" to Look(R.drawable.ic_kind_phone, 8f),
        "laptop" to Look(R.drawable.ic_kind_laptop, 195f),
        "lock" to Look(R.drawable.ic_kind_lock, 268f),
        "bell" to Look(R.drawable.ic_kind_bell, 42f),
        "moon" to Look(R.drawable.ic_kind_moon, 250f),
        "video" to Look(R.drawable.ic_kind_video, 8f),
        "chat" to Look(R.drawable.ic_kind_chat, 322f),
        "shield" to Look(R.drawable.ic_kind_shield, 152f),
        "task" to Look(R.drawable.ic_kind_task, 220f),
        "cube" to Look(R.drawable.ic_kind_cube, 262f),
        "bulb" to Look(R.drawable.ic_kind_bulb, 48f),
        "chart" to Look(R.drawable.ic_kind_chart, 174f),
        "link" to Look(R.drawable.ic_kind_link, 212f),
        "play" to Look(R.drawable.ic_kind_play, 352f),
        "spark" to Look(R.drawable.ic_kind_spark, 262f),
    )
    private val rules = listOf(
        "codeforces" to """codeforces|\bcf\b""",
        "leetcode" to "leetcode",
        "codechef" to "codechef",
        "scan" to """brats|tumou?r|medical|x-?ray|\bmri\b""",
        "research" to """research|paper|thesis|speaker|conference|asli\b""",
        "send" to """gsoc|submit|apply|application|internship|resume|\bcv\b""",
        "dsa" to """\bdsa\b|contest|algorithm|data structure|problem|practice rule""",
        "server" to """backend|spring|\bjava\b|system design|\bapi\b|server|\bsql\b|database|\brag\b|vector""",
        "net" to """\bml\b|\bdl\b|\bai\b|deep learning|machine learning|neural|transformer|embedding|data science""",
        "book" to """semester|course|exam|class|compiler|\bgpu\b|\bct\b|assignment|college|lecture|maths?\b""",
        "pad" to """\bbot\b|game|snake""",
        "window" to """web|front-?end|react|\bcss\b|\bui\b|site|android|app\b""",
        "pen" to "write|journal|blog|note",
        "heart" to """gym|run\b|walk|water|sleep|health|exercise""",
    ).map { (kind, words) -> kind to Regex(words, RegexOption.IGNORE_CASE) }

    /** First match wins; earlier texts count before later ones. */
    fun of(vararg texts: String?): String? =
        texts.firstNotNullOfOrNull { text -> text?.let { t -> rules.firstOrNull { it.second.containsMatchIn(t) }?.first } }

    fun look(kind: String?): Look = looks[kind] ?: looks.getValue("task")

    fun ink(hue: Float, light: Boolean): Int = hsl(hue, if (light) .62f else .7f, if (light) .38f else .74f)
    fun fill(hue: Float, light: Boolean): Int = hsl(hue, .7f, if (light) .5f else .6f, if (light) .13f else .16f)

    /** A card in an icon's own colour. These steps read clearly (4.5:1 or more) on every hue. */
    class Card(val back: Int, val text: Int, val soft: Int, val button: Int, val label: Int)
    fun card(hue: Float, light: Boolean): Card =
        if (light) Card(hsl(hue, .78f, .87f), hsl(hue, .60f, .15f), hsl(hue, .45f, .27f), hsl(hue, .62f, .27f), Color.WHITE)
        else Card(hsl(hue, .42f, .25f), hsl(hue, .80f, .95f), hsl(hue, .55f, .84f), hsl(hue, .80f, .82f), hsl(hue, .60f, .14f))

    private fun hsl(h: Float, s: Float, l: Float, alpha: Float = 1f): Int =
        androidx.core.graphics.ColorUtils.setAlphaComponent(
            androidx.core.graphics.ColorUtils.HSLToColor(floatArrayOf(h, s, l)), (alpha * 255).toInt())
}

/** Today's landscape. The sky follows the clock; the flag climbs with today's points. */
class DayScene(context: Context) : View(context) {
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val clip = Path()
    private val shape = Path()
    private var climbed = 0f

    /** Share of today's points goal, 0 to 1. */
    fun climbTo(share: Float, animate: Boolean = true) {
        val end = share.coerceIn(0f, 1f)
        if (end == climbed) return
        if (!animate) { climbed = end; invalidate(); return }
        ValueAnimator.ofFloat(climbed, end).apply {
            duration = 800
            interpolator = DecelerateInterpolator()
            addUpdateListener { climbed = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    private class Look(val sky: IntArray, val land: IntArray)

    private fun colors(vararg hex: String) = IntArray(hex.size) { Color.parseColor(hex[it]) }
    private val night = Look(colors("#0b1230", "#1d2f63", "#37508f"), colors("#22346b", "#16244f", "#0c1638"))
    private val dawn = Look(colors("#23356f", "#c76f7f", "#ffc58a"), colors("#7d5c8c", "#4b4275", "#2b2b57"))
    private val day = Look(colors("#1f5fc4", "#5b9ae8", "#b9dcff"), colors("#7ba6dc", "#3f73b5", "#234f88"))
    private val dusk = Look(colors("#2a2a66", "#b3577f", "#ffb070"), colors("#7b4c80", "#4a3568", "#292250"))

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w == 0f) return
        val now = LocalTime.now()
        val hour = now.hour + now.minute / 60f
        val dark = hour < 5 || hour >= 20
        val look = when { dark -> night; hour < 8 -> dawn; hour < 17 -> day; else -> dusk }
        val way = if (dark) ((hour + 4) % 24) / 9f else (hour - 5) / 15f

        clip.reset()
        clip.addRoundRect(0f, 0f, w, h, 18 * d, 18 * d, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clip)
        paint.shader = LinearGradient(0f, 0f, 0f, h, look.sky, floatArrayOf(0f, .62f, 1f), Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        if (dark) {
            paint.color = 0xCCFFFFFF.toInt()
            for (i in 0 until 16) canvas.drawCircle((i * 61 % 100) / 100f * w, (6 + i * 37 % 52) / 100f * h, (if (i % 3 == 0) 1.3f else .8f) * d, paint)
        }
        paint.color = if (dark) 0xFFE8EDFF.toInt() else 0xFFFFD27A.toInt()
        canvas.drawCircle(w * (.42f + way * .5f), h * (.58f - sin(way * PI).toFloat() * .36f), (if (dark) 11 else 14) * d, paint)
        if (!dark) {
            paint.color = 0x66FFFFFF
            cloud(canvas, w * .52f, h * .24f, 1f)
            cloud(canvas, w * .9f, h * .15f, .75f)
        }

        ridge(canvas, look.land[0], w, h, floatArrayOf(.80f, .62f, .74f, .55f, .76f, .66f, .78f))
        // The peak, lit from the left as in the app icon.
        val topX = w * .74f
        val topY = h * .24f
        val foot = h * 1.02f
        val half = (foot - topY) * 1.02f
        paint.color = 0xFFF4F8FF.toInt()
        triangle(canvas, topX, topY, topX - half, foot, topX + half, foot)
        paint.color = 0xFF9DB9EA.toInt()
        shape.reset()
        shape.moveTo(topX, topY); shape.lineTo(topX + half, foot); shape.lineTo(topX + half * .2f, foot)
        shape.lineTo(topX - half * .1f, topY + (foot - topY) * .62f); shape.lineTo(topX + half * .08f, topY + (foot - topY) * .42f)
        shape.close(); canvas.drawPath(shape, paint)

        val x = topX - half * (.86f - climbed * .86f)
        val y = topY + (foot - topY) * (.86f - climbed * .86f)
        paint.color = Color.WHITE; paint.strokeWidth = 1.8f * d; paint.strokeCap = Paint.Cap.ROUND
        canvas.drawLine(x, y + d, x, y - 17 * d, paint)
        paint.color = 0xFFFF7A2F.toInt()
        triangle(canvas, x + d, y - 17 * d, x + 13 * d, y - 12.5f * d, x + d, y - 8 * d)

        ridge(canvas, look.land[1], w, h, floatArrayOf(.94f, .84f, .90f, .93f, .90f, .94f, .88f))
        ridge(canvas, look.land[2], w, h, floatArrayOf(.95f, .97f, .93f, .96f, .97f, .94f, .97f))
        paint.shader = LinearGradient(0f, 0f, w * .7f, 0f, 0x8C0A1230.toInt(), 0x000A1230, Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        canvas.restore()
    }

    private fun triangle(c: Canvas, ax: Float, ay: Float, bx: Float, by: Float, cx: Float, cy: Float) {
        shape.reset()
        shape.moveTo(ax, ay); shape.lineTo(bx, by); shape.lineTo(cx, cy); shape.close()
        c.drawPath(shape, paint)
    }

    private fun ridge(c: Canvas, color: Int, w: Float, h: Float, tops: FloatArray) {
        paint.color = color
        shape.reset()
        shape.moveTo(0f, h)
        tops.forEachIndexed { i, y -> shape.lineTo(w * i / (tops.size - 1), h * y) }
        shape.lineTo(w, h); shape.close()
        c.drawPath(shape, paint)
    }

    private fun cloud(c: Canvas, x: Float, y: Float, size: Float) {
        val u = d * size
        shape.reset()
        shape.addRoundRect(x - 22 * u, y, x + 22 * u, y + 9 * u, 5 * u, 5 * u, Path.Direction.CW)
        shape.op(Path().apply { addCircle(x - 6 * u, y, 9 * u, Path.Direction.CW) }, Path.Op.UNION)
        shape.op(Path().apply { addCircle(x + 8 * u, y + u, 7 * u, Path.Direction.CW) }, Path.Op.UNION)
        c.drawPath(shape, paint)
    }
}
