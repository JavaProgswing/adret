package dev.adret.mobile

/** A page, a setting or a tool of this app, for search. `words` are other names people look for it by. */
internal class Place(val title: String, val where: String, val tile: String, private val words: String, val open: () -> Unit) {
    /** Every typed word has to start a word of the title or of the other names. */
    fun fits(typed: List<String>) = (" $title $words").lowercase().let { hay -> typed.all { " $it" in hay } }
}

/** Everything that can be opened from search. What needs the PC is left out on a phone without one. */
internal fun MainActivity.places(): List<Place> {
    val pc = lanLink.joined
    fun page(name: String) { activityTab.turnTo(name); selectTab("activity") }
    fun setting(title: String, section: String, tile: String, words: String) =
        Place(title, "Settings", tile, "$section settings $words") { openFold("settings", "settings.$section") }
    return listOfNotNull(
        Place("Plan my day", "", "calendar", "schedule today tomorrow plan blocks") { openDayPlan() }.takeIf { pc },
        Place("Focus timer", "Activity", "timer", "start block pomodoro session break") { page("Focus") },
        Place("Recaps", "Activity", "laptop", "recap session history screen drifted track summary") { page("Focus"); openFold("activity", "activity.recaps") }.takeIf { pc },
        Place("Protection on your PC", "Activity", "shield", "block lock distractions sites apps strict") { page("Focus"); openShield {} }.takeIf { pc },
        Place("Past days", "Activity", "calendar", "history past time log calendar") { page("Days") },
        Place("Screen time", "Activity", "phone", "apps usage opens wellbeing categories") { page("Phone") },
        Place("Points", "Activity", "medal", "streak score progress goal") { page("Points") },
        Place("Fitness", "", "foot", "health steps heart sleep stress watch") { showFitness() },
        Place("Alarms", "Today", "bell", "alarm wake morning routine") { openFold("today", "today.alarms") },
        Place("Sites in browsers", "Settings", "lock", "block websites browser chrome brave firefox instagram youtube cover accessibility permission") { explainSites() },
        setting("Permissions", "Permissions", "lock", "allow access notifications overlay display usage accessibility battery"),
        setting("Daily limits", "Daily limits", "phone", "limit stop apps social video games puzzle extra time"),
        setting("Follow blocks on your PC", "Focus", "timer", "guard blocker"),
        setting("Reminders", "Reminders", "bell", "notifications alerts deadlines contests"),
        setting("Desktop", "Desktop", "laptop", "pair link qr code scan server sync computer devices"),
        setting("Privacy", "Privacy", "shield", "share screen time call history background sync journal alarm pin passcode"),
        setting("Answer Lens", "Answer Lens", "help", "markers questions"),
        Place("Theme", "Settings", "moon", "dark light black colour color appearance") { selectTab("settings"); pickTheme() },
        Place("Scenery", "Settings", "spark", "picture landscape banner") { openScenePicker { renderScene() } },
        Place("Weather", "Settings", "sun", "city location forecast") { openWeather { renderScene() } },
    )
}
