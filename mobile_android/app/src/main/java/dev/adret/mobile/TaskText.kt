package dev.adret.mobile

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.temporal.TemporalAdjusters

/** Reads a task the way it is said: "lab report friday 5pm urgent" → title, day, time, priority. */
object TaskText {
    data class Read(val title: String, val due: String?, val priority: Int?, val minutes: Int?, val recurrence: String?, private val dated: Boolean = true) {
        /** The day said in the text wins; a time alone joins the day already chosen. */
        fun dueOr(chosen: String?): String? = when {
            due == null -> chosen
            dated || chosen == null -> due
            else -> chosen.take(10) + due.drop(10)
        }

        val plain get() = due == null && priority == null && minutes == null && recurrence == null
    }

    private const val DAY = "(mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?"
    private const val FULL = "(monday|tuesday|wednesday|thursday|friday|saturday|sunday)"
    private const val MONTH = "(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*"
    private val order = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
    private fun rx(p: String) = Regex("(?<![\\w])(?:$p)(?![\\w])", RegexOption.IGNORE_CASE)
    private fun weekday(s: String) = DayOfWeek.of(order.indexOf(s.lowercase().take(3)) + 1)
    private fun month(s: String) = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec").indexOf(s.lowercase().take(3)) + 1

    /** The hour meant by "at 7", by the same rule as on the desktop: the next one that makes sense. */
    private fun hour(h: Int, part: String, date: LocalDate?, now: LocalDateTime): Int {
        require(h in 0..23)
        return when {
            h > 12 -> h
            part.equals("morning", true) -> h % 12
            part.isNotBlank() -> h % 12 + 12
            h in 1..6 -> h + 12
            h < 12 && (date == null || date == now.toLocalDate()) && h <= now.hour && h + 12 > now.hour -> h + 12
            else -> h
        }
    }

    fun read(text: String, now: LocalDateTime = LocalDateTime.now()): Read {
        var rest = " " + text.trim() + " "
        val today = now.toLocalDate()
        var date: LocalDate? = null
        var time: LocalTime? = null
        var priority: Int? = null
        var minutes: Int? = null
        var rule: String? = null
        fun take(p: String, use: (List<String>) -> Unit): Boolean {
            val m = rx(p).find(rest) ?: return false
            if (runCatching { use(m.groupValues) }.isFailure) return false
            rest = rest.removeRange(m.range).replace(Regex("\\s{2,}"), " ")
            return true
        }

        take("every ?day|daily") { rule = "daily" } || take("every weekday|(?:on )?weekdays") { rule = "weekdays" } ||
            take("every $DAY") { rule = "weekly:" + it[1].lowercase().take(3); date = today.with(TemporalAdjusters.nextOrSame(weekday(it[1]))) } ||
            take("every (\\d{1,2}) days") { rule = "every:" + it[1] } ||
            take("weekly|every week") { rule = "weekly:" + order[today.dayOfWeek.value - 1] } ||
            take("monthly|every month") { rule = "monthly:" + today.dayOfMonth }

        take("p([1-4])") { priority = it[1].toInt() } || take("urgent|asap|high priority|top priority") { priority = 1 } ||
            take("low priority") { priority = 4 }

        if (date == null) take("(?:by |on |due )?(?:the )?day after tomorrow") { date = today.plusDays(2) } ||
            take("(?:by |due )?(?:tomorrow|tmrw?|tmw)") { date = today.plusDays(1) } ||
            take("(?:by |due )?today") { date = today } ||
            take("tonight") { date = today; time = LocalTime.of(20, 0) } ||
            take("(?:this |on the )?weekend") { date = today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SATURDAY)) } ||
            take("next week") { date = today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)) } ||
            take("in (\\d{1,2}) days?") { date = today.plusDays(it[1].toLong()) } ||
            take("in (\\d|a) weeks?") { date = today.plusWeeks(if (it[1] == "a") 1 else it[1].toLong()) } ||
            take("next $DAY") { date = today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)).with(TemporalAdjusters.nextOrSame(weekday(it[1]))) } ||
            take("(?:by|on|this|due|due on) $DAY") { date = today.with(TemporalAdjusters.nextOrSame(weekday(it[1]))) } ||
            take(FULL) { date = today.with(TemporalAdjusters.nextOrSame(weekday(it[1]))) } ||
            take("(?:by |on |due )?(\\d{1,2})(?:st|nd|rd|th)? $MONTH") { date = ahead(today, month(it[2]), it[1].toInt()) } ||
            take("(?:by |on |due )?$MONTH (\\d{1,2})(?:st|nd|rd|th)?") { date = ahead(today, month(it[1]), it[2].toInt()) }

        take("(?:at |by )?(\\d{1,2})(?:[:.](\\d{2}))? ?(am|pm)") {
            val h = it[1].toInt() % 12 + if (it[3].equals("pm", true)) 12 else 0
            require(it[1].toInt() in 1..12)
            time = LocalTime.of(h, it[2].ifBlank { "0" }.toInt())
        } || take("(?:at |by )?([01]?\\d|2[0-3]):([0-5]\\d)") { time = LocalTime.of(it[1].toInt(), it[2].toInt()) } ||
            take("at noon|noon") { time = LocalTime.NOON } ||
            (time == null && take("at (\\d{1,2})(?: (?:in the )?(morning|afternoon|evening|night))?") { time = LocalTime.of(hour(it[1].toInt(), it[2], date, now), 0) }) ||
            (date != null && time == null && take("(?:in the )?(morning|afternoon|evening|night)") {
                time = LocalTime.of(when (it[1].lowercase()) { "morning" -> 9; "afternoon" -> 14; "evening" -> 18; else -> 21 }, 0)
            })

        take("(?:for |takes? |about )?(\\d{1,3}) ?(mins?|minutes?|m|hrs?|hours?|h)") {
            minutes = (it[1].toInt() * if (it[2].startsWith("h", true)) 60 else 1).coerceIn(1, 720)
        }
        val dated = date != null
        if (date == null && time != null) date = if (time!!.isAfter(now.toLocalTime())) today else today.plusDays(1)
        if (date == null && rule != null) date = today
        val title = rest.trim().trim(',', '-', ' ').replace(Regex("\\s+(?:by|on|at|due|for)$", RegexOption.IGNORE_CASE), "").ifBlank { text.trim() }
        val due = date?.let { d -> if (time == null) "$d" else "${d}T${time!!.format(DateTimeFormatter.ofPattern("HH:mm"))}:00" }
        return Read(title.replaceFirstChar { it.uppercase() }, due, priority, minutes, rule, dated)
    }

    private fun ahead(today: LocalDate, month: Int, day: Int): LocalDate =
        LocalDate.of(today.year, month, day).let { if (it.isBefore(today)) it.plusYears(1) else it }

    private val LEFT = Regex("^(?:how (?:long|much time)\\b.{0,12}\\b(?:left|remaining|to go)|(?:how much|what) time is left)\\W*$", RegexOption.IGNORE_CASE)
    /** "How long is left": about the block that runs. With "today" after it the question is about the day. */
    fun asksLeft(text: String) = LEFT.containsMatchIn(text.trim())

    /** "10 more minutes", "extend by 15", "another 10 min": how many, or null when it says something else. */
    fun more(text: String): Int? = listOf(
        "^(?:(?:give me|add|just|another) )*(\\d{1,2}) (?:more )?(?:minutes?|mins?|m)(?: more)?(?: (?:to|on) .{2,20})?$",
        "^extend(?: .{0,16}?)?(?: by)? (\\d{1,2}) ?(?:minutes?|mins?|m)?$",
    ).firstNotNullOfOrNull { Regex(it, RegexOption.IGNORE_CASE).find(text.trim())?.groupValues?.get(1)?.toInt() }?.takeIf { it in 1..60 }

    class Order(val verb: String, val tasks: List<AdretTask>, val due: String?)

    /** "done lab report", "move gym to friday", "everything today to tomorrow": works without the PC. */
    fun order(text: String, tasks: List<AdretTask>): Order? {
        val open = tasks.filter { it.status == "open" || it.status == null }
        Regex("^(?:done|did|finish(?:ed)?|completed?|tick(?: off)?)(?: with)?\\s+(.{2,})$", RegexOption.IGNORE_CASE).find(text.trim())?.let { m ->
            return pick(m.groupValues[1], open)?.let { Order("done", it, null) }
        }
        Regex("^(?:move|push|shift|postpone|reschedule|delay)\\s+(.{2,}?)\\s+(?:to|until|till|by|for)\\s+(.+)$", RegexOption.IGNORE_CASE).find(text.trim())?.let { m ->
            val due = read("x " + m.groupValues[2]).due ?: read("x on " + m.groupValues[2]).due ?: return null
            return pick(m.groupValues[1], open)?.let { Order("move", it, due) }
        }
        return null
    }

    private fun pick(name: String, open: List<AdretTask>): List<AdretTask>? {
        val today = LocalDate.now().toString()
        val group = when {
            Regex("^(?:all |my )*(?:overdue|late)(?: tasks| ones)?$", RegexOption.IGNORE_CASE).matches(name) -> open.filter { (it.dueAt?.take(10) ?: "9") < today }
            Regex("^(?:everything|all|all tasks|today'?s tasks)(?: (?:due |for )?today)?$", RegexOption.IGNORE_CASE).matches(name) -> open.filter { it.dueAt?.take(10) == today }
            else -> null
        }
        if (group != null) return group.ifEmpty { null }
        val words = name.lowercase().split(Regex("[^\\p{L}\\d]+")).filter { it.length > 1 && it !in setOf("the", "my", "task") }
        if (words.isEmpty()) return null
        return open.map { t -> t to words.count { w -> t.title.lowercase().split(Regex("[^\\p{L}\\d]+")).any { it.startsWith(w) } } }
            .filter { it.second == words.size }.minByOrNull { it.first.title.length }?.let { listOf(it.first) }
    }
}
