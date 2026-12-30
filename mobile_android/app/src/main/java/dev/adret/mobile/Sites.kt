package dev.adret.mobile

import android.content.Context

/** A site that is a distraction in a browser, as its app would be. `app` ties it to your own choice for that app. */
data class Site(val name: String, val group: String?, val app: String?) {
    /** Marked as useful by you, so it is left alone here too. */
    fun allowed() = app != null && WellbeingReader.categoryOverrides[app] in setOf("productive", "neutral", "rest")
}

object Sites {
    // host | name | limit group, or "other" for no limit of its own | its app
    private val LIST = """
        instagram.com|Instagram|social|com.instagram.android
        facebook.com|Facebook|social|com.facebook.katana
        x.com|X|social|com.twitter.android
        twitter.com|X|social|com.twitter.android
        reddit.com|Reddit|social|com.reddit.frontpage
        tiktok.com|TikTok|social|com.zhiliaoapp.musically
        snapchat.com|Snapchat|social|com.snapchat.android
        pinterest.com|Pinterest|social|com.pinterest
        pinterest.*|Pinterest|social|com.pinterest
        threads.net|Threads|social|com.instagram.barcelona
        threads.com|Threads|social|com.instagram.barcelona
        bsky.app|Bluesky|social|
        9gag.com|9GAG|social|
        sharechat.com|ShareChat|social|in.mohalla.sharechat
        youtube.com|YouTube|video|com.google.android.youtube
        youtu.be|YouTube|video|com.google.android.youtube
        twitch.tv|Twitch|video|tv.twitch.android.app
        kick.com|Kick|video|
        dailymotion.com|Dailymotion|video|
        rumble.com|Rumble|video|
        bilibili.com|Bilibili|video|
        netflix.com|Netflix|movies|com.netflix.mediaclient
        primevideo.com|Prime Video|movies|com.amazon.avod.thirdpartyclient
        hotstar.com|JioHotstar|movies|in.startv.hotstar
        jiocinema.com|JioCinema|movies|
        disneyplus.com|Disney+|movies|
        crunchyroll.com|Crunchyroll|movies|com.crunchyroll.crunchyroid
        sonyliv.com|SonyLIV|movies|com.sonyliv
        zee5.com|ZEE5|movies|com.graymatrix.did
        mxplayer.in|MX Player|movies|
        hianime.*|HiAnime|movies|
        9animetv.to|9anime|movies|
        animepahe.*|AnimePahe|movies|
        chess.com|Chess.com|games|com.chess
        lichess.org|Lichess|games|org.lichess.mobileapp
        poki.com|Poki|games|
        crazygames.com|CrazyGames|games|
        coolmathgames.com|Coolmath Games|games|
        krunker.io|Krunker|games|
        slither.io|slither.io|games|
        agar.io|agar.io|games|
        skribbl.io|skribbl.io|games|
        roblox.com|Roblox|games|com.roblox.client
        miniclip.com|Miniclip|games|
        geoguessr.com|GeoGuessr|games|
        discord.com|Discord|other|com.discord
        quora.com|Quora|other|com.quora.android
        tumblr.com|Tumblr|other|com.tumblr
        imgur.com|Imgur|other|
        amazon.*|Amazon|other|in.amazon.mShop.android.shopping
        flipkart.com|Flipkart|other|com.flipkart.android
        myntra.com|Myntra|other|com.myntra.android
        cricbuzz.com|Cricbuzz|other|com.cricbuzz.android
        espncricinfo.com|ESPNcricinfo|other|com.july.cricinfo
        mangadex.org|MangaDex|other|
        webtoons.com|Webtoon|other|com.naver.linewebtoon
        omegle.com|Omegle|other|
        pornhub.com|Adult site|other|
        xvideos.com|Adult site|other|
        xnxx.com|Adult site|other|
        xhamster.com|Adult site|other|
    """.trimIndent().lines().map { it.split("|") }
    private val HOST = Regex("^(?:https?://)?(?:[^/@\\s]*@)?((?:[a-z0-9-]+\\.)+[a-z]{2,})(?::\\d+)?(?:[/?#].*)?$", RegexOption.IGNORE_CASE)

    /** The host of what a browser shows in its address field, or null for a search or an empty tab. */
    fun host(text: CharSequence?): String? = HOST.find(text?.toString()?.replace("\u200E", "")?.trim().orEmpty())?.groupValues?.get(1)?.lowercase()

    fun of(host: String): Site? = LIST.firstOrNull { (known) ->
        if (known.endsWith(".*")) Regex("(^|\\.)" + Regex.escape(known.dropLast(2)) + "\\.[a-z]{2,3}(\\.[a-z]{2})?$").containsMatchIn(host)
        else host == known || host.endsWith(".$known")
    }?.let { Site(it[1], it[2].takeIf { g -> g != "other" }, it[3].ifBlank { null }) }

    /** Browsers, and where each keeps its address. */
    val BARS = mapOf(
        "com.android.chrome" to "url_bar", "com.chrome.beta" to "url_bar", "com.brave.browser" to "url_bar", "com.microsoft.emmx" to "url_bar",
        "com.vivaldi.browser" to "url_bar", "com.kiwibrowser.browser" to "url_bar", "com.opera.browser" to "url_field", "com.opera.gx" to "addressbarEdit",
        "com.opera.mini.native" to "url_field", "com.sec.android.app.sbrowser" to "location_bar_edit_text", "org.mozilla.firefox" to "mozac_browser_toolbar_url_view",
        "org.mozilla.firefox_beta" to "mozac_browser_toolbar_url_view", "org.mozilla.focus" to "mozac_browser_toolbar_url_view",
        "com.duckduckgo.mobile.android" to "omnibarTextInput", "com.mi.globalbrowser" to "url", "com.heytap.browser" to "url",
    )
    fun isBrowser(pkg: String) = BARS.containsKey(pkg)

    /** Whether Android lets Adret see which site is open. You turn it on in the phone's accessibility settings. */
    fun canSee(context: Context) = BrowserWatch.on(context)
}
