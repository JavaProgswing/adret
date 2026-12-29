package dev.adret.mobile

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject

/** Something the days say when they are put side by side. */
internal class Finding(val weight: Double, val icon: String, val value: String, val text: String, val about: String = icon)

/** One thing that can be looked at over months. `key` is its name in what the PC sends, `per` how an average is said. */
internal enum class Measured(val title: String, val key: String, val shades: Shades, val per: String, val read: (JSONObject) -> Int) {
    STEPS("Steps", "steps", Shades.GREEN, "a day", { it.optInt("steps") }),
    SLEEP("Sleep", "sleep", Shades.VIOLET, "a night", { it.optJSONObject("sleep")?.optInt("minutes") ?: 0 }),
    PULSE("Pulse", "pulse", Shades.ROSE, "on average", { it.optJSONObject("hr")?.let { h -> h.optInt("rest").takeIf { n -> n > 0 } ?: h.optInt("avg") } ?: 0 }),
    STRESS("Stress", "stress", Shades.AMBER, "on average", { it.optInt("stress") }),
    WORK("Work", "work", Shades.TEAL, "a day", { 0 });

    fun say(n: Int) = when (this) { SLEEP, WORK -> Fitness.long(n); PULSE -> "$n bpm"; else -> Fitness.number(n) }
}

internal object FitnessInsights {
    private const val NIGHT = 450
    private fun clock(min: Double) = ((min / 5).roundToInt() * 5).let { ((it % 1440) + 1440) % 1440 }.let { "%02d:%02d".format(it / 60, it % 60) }

    private fun middle(all: List<Int>): Double = all.sorted().let { (it[(it.size - 1) / 2] + it[it.size / 2]) / 2.0 }

    /** The most useful first. Nothing is said without enough days for it. The desktop's insights.mjs has the same rules. */
    fun of(day: (LocalDate) -> JSONObject?, today: LocalDate, goal: Int, wake: String?): List<Finding> {
        val out = ArrayList<Finding>()
        fun values(what: Measured, from: Int, count: Int) = (from until from + count).mapNotNull { day(today.minusDays(it.toLong()))?.let(what.read)?.takeIf { n -> n > 0 } }
        val nights = values(Measured.SLEEP, 0, 7); val up = (wake ?: "07:00").split(":").let { it[0].toInt() * 60 + it[1].toInt() }
        if (nights.size >= 4) nights.average().roundToInt().let { n ->
            out += if (n < 420) Finding(if (n < 360) 10.0 else 8.0, "moon", "${Fitness.long(n)} a night this week", "In bed by ${clock(up - NIGHT.toDouble())} leaves 7h 30m")
            else Finding(2.0, "moon", "${Fitness.long(n)} a night this week", "Enough for most adults")
        }
        val rest = (0L..24L).mapNotNull { day(today.minusDays(it))?.optJSONObject("hr")?.optInt("rest")?.takeIf { n -> n > 0 } }
        // One odd reading is no change: the middle of three days has to move, and the newest day has to agree.
        if (rest.size >= 10) { val now = middle(rest.take(3)); val usual = middle(rest.drop(3)); val last = rest[0] - usual; if (abs(now - usual) >= 4 && abs(last) >= 4 && last * (now - usual) > 0) out += Finding(if (now > usual) 9.0 else 4.0, "heart", "Resting pulse ${if (now > usual) "up" else "down"} ${abs(now - usual).roundToInt()} bpm", "${now.roundToInt()} lately, usually ${usual.roundToInt()}") }
        // Minutes after noon, so a bedtime past midnight comes after one before it.
        val beds = (0L..13L).mapNotNull { day(today.minusDays(it))?.optJSONObject("sleep")?.takeIf { s -> s.optInt("minutes") >= 180 } }.map { s -> Instant.ofEpochMilli(s.getLong("start")).atZone(ZoneId.systemDefault()).let { (it.hour * 60 + it.minute + 720) % 1440 } }.sorted()
        if (beds.size >= 6) { val low = beds[1]; val high = beds[beds.size - 2]; if (high - low >= 90) out += Finding(6.0, "moon", "Bedtimes ${Fitness.long(((high - low) / 5f).roundToInt() * 5)} apart", "From ${clock(low - 720.0)} to ${clock(high - 720.0)} in two weeks", "bed") }
        val last = values(Measured.STEPS, 1, 7); val prior = values(Measured.STEPS, 8, 7)
        if (last.size >= 4 && prior.size >= 4) { val by = last.average() / prior.average() - 1; if (abs(by) >= .15) out += Finding(if (by < 0) 6.0 else 4.0, "chart", "${(abs(by) * 100).roundToInt()}% ${if (by > 0) "more" else "fewer"} steps", "${Fitness.number((last.average() / 100).roundToInt() * 100)} a day, ${Fitness.number((prior.average() / 100).roundToInt() * 100)} the week before") }
        val week = values(Measured.STEPS, 0, 7); val met = week.count { it >= goal }
        if (week.size >= 3) out += Finding(if (met == week.size) 4.5 else 3.0, "foot", "$met of ${week.size} days", "Reached the goal this week")
        return out.sortedByDescending { it.weight }.distinctBy { it.about }.take(2)
    }
}
