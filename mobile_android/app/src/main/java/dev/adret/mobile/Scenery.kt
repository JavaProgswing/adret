package dev.adret.mobile

import android.graphics.Color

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
        "foot" to Look(R.drawable.ic_kind_foot, 152f),
    )
    private val rules = listOf(
        "codeforces" to """codeforces|\bcf\b""",
        "leetcode" to "leetcode",
        "codechef" to "codechef",
        "scan" to """tumou?r|medical|x-?ray|\bmri\b""",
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

    fun ink(hue: Float, light: Boolean): Int = hsl(hue, .4f, if (light) .36f else .74f)
    fun fill(hue: Float, light: Boolean): Int = hsl(hue, .4f, if (light) .5f else .6f, if (light) .13f else .16f)

    /** A card in an icon's own colour. These steps read clearly (4.5:1 or more) on every hue. */
    class Card(val back: Int, val text: Int, val soft: Int, val button: Int, val label: Int)
    fun card(hue: Float, light: Boolean): Card =
        if (light) Card(hsl(hue, .45f, .89f), hsl(hue, .60f, .15f), hsl(hue, .45f, .27f), hsl(hue, .62f, .27f), Color.WHITE)
        else Card(hsl(hue, .20f, .19f), hsl(hue, .30f, .94f), hsl(hue, .25f, .82f), hsl(hue, .40f, .80f), hsl(hue, .50f, .13f))

    private fun hsl(h: Float, s: Float, l: Float, alpha: Float = 1f): Int =
        androidx.core.graphics.ColorUtils.setAlphaComponent(
            androidx.core.graphics.ColorUtils.HSLToColor(floatArrayOf(h, s, l)), (alpha * 255).toInt())
}
