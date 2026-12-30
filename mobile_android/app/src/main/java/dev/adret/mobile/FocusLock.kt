package dev.adret.mobile

import android.content.Context
import java.time.LocalDate

/**
 * While a locked block runs, here or on the PC, nothing that would loosen it can be changed on this phone: the limits,
 * what counts as a distraction, the guard itself. It opens when the block ends, or with an emergency stop.
 */
object FocusLock {
    const val STOPS = 2
    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences("adret_lock", Context.MODE_PRIVATE)

    /** When the running lock ends, or 0. */
    fun until(context: Context, now: Long = System.currentTimeMillis()): Long {
        val here = PhoneFocus(context).running?.takeIf { it.mode == "locked" }?.endsAt ?: 0L
        return maxOf(here, onPc(context, now)).takeIf { it > now } ?: 0L
    }
    /** The same, only for a block on the PC. */
    fun onPc(context: Context, now: Long = System.currentTimeMillis()): Long =
        if (AdretStore(context).blockerEnabled) prefs(context).getLong("pc_until", 0L).takeIf { it > now } ?: 0L else 0L

    /** What the PC last said: when its locked block ends, or 0. Kept, so a restart or a lost connection opens nothing. */
    fun fromPc(context: Context, until: Long) {
        val p = prefs(context)
        if (p.getLong("pc_until", 0L) != until) p.edit().putLong("pc_until", until).apply()
    }

    fun says(until: Long) = "Locked until ${FocusDesk.clockTime(until)}"

    /** Emergency stops left today for blocks that run on this phone. The PC counts its own. */
    fun stopsLeft(context: Context): Int = prefs(context).run { STOPS - if (getString("stop_day", "") == "${LocalDate.now()}") getInt("stops", 0) else 0 }.coerceAtLeast(0)
    fun spendStop(context: Context): Boolean {
        val left = stopsLeft(context)
        if (left == 0) return false
        prefs(context).edit().putString("stop_day", "${LocalDate.now()}").putInt("stops", STOPS - left + 1).apply()
        return true
    }
}
