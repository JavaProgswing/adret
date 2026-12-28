package dev.adret.mobile

import android.content.Context
import android.telephony.TelephonyManager

/** Who to call, by the country of the network, else of the phone. The desktop has the same list in harbor/helplines.cjs. */
object Helplines {
    class Line(val name: String, val number: String, val note: String, val shown: String = number)

    private val lines = mapOf(
        "IN" to listOf(Line("Tele-MANAS", "14416", "Free, any hour"), Line("KIRAN", "18005990019", "Free, any hour", "1800-599-0019")),
        "US" to listOf(Line("988 Lifeline", "988", "Call or text, any hour")),
        "CA" to listOf(Line("988 Helpline", "988", "Call or text, any hour")),
        "GB" to listOf(Line("Samaritans", "116123", "Free, any hour", "116 123")),
        "IE" to listOf(Line("Samaritans", "116123", "Free, any hour", "116 123")),
        "AU" to listOf(Line("Lifeline", "131114", "Any hour", "13 11 14")),
    )
    private val emergency = mapOf("US" to "911", "CA" to "911", "GB" to "999", "AU" to "000")

    fun of(country: String): List<Line> =
        (lines[country] ?: listOf(Line("findahelpline.com", "", "Free lines in your country"))) +
            Line("Emergency", emergency[country] ?: "112", "If you might act on these thoughts")

    fun here(c: Context): List<Line> {
        val network = (c.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager)?.networkCountryIso.orEmpty()
        return of(network.ifEmpty { java.util.Locale.getDefault().country }.uppercase())
    }
}
