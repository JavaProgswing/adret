package dev.adret.mobile

import android.content.Context
import android.content.res.Configuration

/** The four themes of the desktop (src/lib/themes.js there): the same surfaces, text and status colours. */
class Theme(
    val id: String, val name: String, val light: Boolean, val style: Int,
    val bg: Int, val card: Int, val control: Int, val line: Int, val strong: Int, val text: Int, val dim: Int, val faint: Int,
    val accent: Int, val good: Int, val play: Int, val bad: Int, val rose: Int,
)

object Themes {
    private fun c(hex: Long) = (0xFF000000 or hex).toInt()
    private fun dark(id: String, name: String, style: Int, vararg s: Long) = Theme(id, name, false, style, c(s[0]), c(s[1]), c(s[2]), c(s[3]), c(s[4]), c(s[5]), c(s[6]), c(s[7]),
        c(0x93B4EC), c(0x83C5A5), c(0xDCB880), c(0xE59A96), c(0xE7A0B1))

    val all = listOf(
        dark("black", "Black", R.style.AdretBlack, 0x000000, 0x0F0F11, 0x1B1B1E, 0x232327, 0x3B3B41, 0xE6E6E8, 0xA8A8AF, 0x87878F),
        dark("dark", "Dark", R.style.AdretDark, 0x16171A, 0x1E1F23, 0x292B30, 0x303238, 0x4A4D55, 0xE5E6E9, 0xB2B5BC, 0x9296A0),
        Theme("light", "Light", true, R.style.AdretLight, c(0xF6F6F7), c(0xFFFFFF), c(0xEDEDEF), c(0xE0E1E4), c(0xBFC1C7), c(0x1F2125), c(0x53565E), c(0x696C75),
            c(0x2F5FAE), c(0x226B4B), c(0x85560F), c(0xA9373A), c(0xA23A5A)),
        Theme("warm", "Paper", true, R.style.AdretWarm, c(0xF2EFE4), c(0xFFFCF0), c(0xE9E5D7), c(0xDEDACB), c(0xBFBAA8), c(0x282726), c(0x575653), c(0x6A6862),
            c(0x205EA6), c(0x3F6212), c(0x8A4B12), c(0xA32C27), c(0xA23A5A)),
    )
    private fun prefs(context: Context) = context.getSharedPreferences("appearance", Context.MODE_PRIVATE)
    private fun find(id: String?) = all.firstOrNull { it.id == when (id) { "graphite" -> "dark"; "paper" -> "light"; else -> id } }

    /** A theme's id, or "system". */
    fun chosen(context: Context): String = prefs(context).getString("mode", null).let { find(it)?.id } ?: "system"

    fun now(context: Context): Theme = find(prefs(context).getString("mode", null)) ?: run {
        val day = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_NO
        // Following the phone keeps whichever dark and light theme was picked last.
        find(prefs(context).getString(if (day) "light" else "dark", null)) ?: all.first { it.id == if (day) "light" else "dark" }
    }

    fun choose(context: Context, id: String) = prefs(context).edit().putString("mode", id).apply { find(id)?.let { putString(if (it.light) "light" else "dark", it.id) } }.apply()
}
