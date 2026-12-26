package dev.yashasvi.apex.mobile

internal class UsageRanking(sessions: List<WellbeingSession>, filter: String, opens: Boolean, limit: Int) {
    val groups = sessions.groupBy { it.category ?: "neutral" }
    val category = filter.takeIf { it in groups }.orEmpty()
    val matching = groups[category] ?: sessions
    val visible = (if (opens) matching.sortedByDescending { it.launches }
        else matching.sortedByDescending { it.minutes }).take(limit.coerceAtLeast(1))
}
