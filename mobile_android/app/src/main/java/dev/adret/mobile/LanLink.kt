package dev.adret.mobile

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import okhttp3.Call
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

// The link to the desktop's hub (electron/services/lan-hub.cjs). Straight to the PC when
// both share a network: Wi-Fi, a hotspot or USB tethering. Otherwise through the user's
// own server (Relay.kt). Blocking calls - run them off the main thread.
/** Linked to a PC, straight or through the server. */
fun hasPc(context: Context) = LanLink(context).joined

/** The last lists the PC sent, shown at once and while it is out of reach. Never the journal. */
class Kept(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("adret_pc_kept", Context.MODE_PRIVATE)
    fun get(key: String): JSONObject? = prefs.getString(key, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    fun put(key: String, value: JSONObject) = prefs.edit().putString(key, value.toString()).apply()
    /** Keeps only the newest dates of keys like `time:2026-01-31`. */
    fun trim(prefix: String, most: Int) = prefs.edit().apply { prefs.all.keys.filter { it.startsWith(prefix) }.sortedDescending().drop(most).forEach { remove(it) } }.apply()
    fun clear() = prefs.edit().clear().apply()
}

/** What the PC's code says: one number, where the PC listens, and the server it syncs with. */
class PairingCode(val code: String, val hosts: List<String>, val server: String?, val serverCode: String?) {
    companion object {
        internal val home = Regex("(10\\.\\d+|192\\.168|172\\.(1[6-9]|2\\d|3[01]))\\.\\d+\\.\\d+:\\d+")
        private val server = Regex("#(\\d{6})@(https://\\S+|http://${home.pattern})")

        fun read(raw: String): PairingCode? {
            val m = Regex("adret:(\\d{6})@(.+)").matchEntire(raw.trim()) ?: return null
            val parts = m.groupValues[2].split(",").map { it.trim() }
            val joins = parts.firstNotNullOfOrNull { server.matchEntire(it) }
            // Only addresses on a home network are ever tried.
            return PairingCode(m.groupValues[1], parts.filter { home.matches(it) }.take(4), joins?.groupValues?.get(2)?.trimEnd('/'), joins?.groupValues?.get(1))
        }
    }
}

class LanLink(context: Context) {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("adret_lan", Context.MODE_PRIVATE)

    private val cm get() = app.getSystemService(ConnectivityManager::class.java)

    /**
     * The Wi-Fi itself. Android sends traffic over mobile data or a VPN when the
     * Wi-Fi has no internet, and a PC at home can't be found that way.
     */
    private fun wifi(): Network? = runCatching {
        @Suppress("DEPRECATION")
        cm.allNetworks.firstOrNull { n ->
            val c = cm.getNetworkCapabilities(n) ?: return@firstOrNull false
            !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
                (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
        }
    }.getOrNull()

    /** The PC hangs on this phone: it uses its hotspot or its USB tethering, which the Wi-Fi does not reach. */
    private fun beside(host: String, wifi: Network): Boolean = runCatching {
        val name = cm.getLinkProperties(wifi)?.interfaceName
        val to = InetAddress.getByName(host).address
        NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback && it.name != name }.any { nif ->
            nif.interfaceAddresses.any { it.address is Inet4Address && it.networkPrefixLength in 8..30 && sameNet(it.address.address, to, it.networkPrefixLength.toInt()) }
        }
    }.getOrDefault(false)

    /** Runs one call over the network the PC is on, and over the other one if nobody is there. */
    fun send(client: OkHttpClient, request: Request): Response {
        val net = wifi()
        val host = request.url.host
        val ways: List<Network?> = when {
            net == null -> listOf(null)
            throughWifi[host] ?: !beside(host, net) -> listOf(net, null)
            else -> listOf(null, net)
        }
        var first: IOException? = null
        for (way in ways) {
            val reached = AtomicBoolean()
            val call = client.newBuilder().apply { way?.let { socketFactory(it.socketFactory) } }
                .eventListener(object : EventListener() { override fun connectionAcquired(call: Call, connection: Connection) { reached.set(true) } })
                .build().newCall(request)
            try { return call.execute().also { throughWifi[host] = way != null } } catch (e: IOException) {
                // Once something was sent, asking again could do the work twice.
                if (reached.get()) throw e
                throughWifi.remove(host)
                first = first ?: e
            }
        }
        throw first!!
    }

    /** Why the PC did not answer, in words that say what to do. */
    fun missing(): String = "${hubName ?: "Your PC"} is not answering. Is Adret open on it?"

    var base: String?
        get() = prefs.getString("base", null)
        private set(value) = prefs.edit().putString("base", value).apply()
    var token: String?
        get() = prefs.getString("token", null)
        private set(value) = prefs.edit().putString("token", value).apply()
    var hubName: String?
        get() = prefs.getString("hub_name", null)
        private set(value) = prefs.edit().putString("hub_name", value).apply()
    var deviceId: String?
        get() = prefs.getString("device_id", null)
        private set(value) = prefs.edit().putString("device_id", value).apply()
    private var autoTriedAt: Long
        get() = prefs.getLong("auto_tried_at", 0L)
        set(value) = prefs.edit().putLong("auto_tried_at", value).apply()

    /** Which PC this is, so another one on the same network is never taken for it. */
    private var hubId: String?
        get() = prefs.getString("hub_id", null)
        set(value) = prefs.edit().putString("hub_id", value).apply()

    val linked get() = !token.isNullOrBlank()
    /** Linked straight to a PC or through the server: either way it can be asked. */
    val joined get() = linked || !AdretStore(app).token.isNullOrBlank()

    private fun ours(id: String, name: String) = !linked || (if (hubId != null && id.isNotBlank()) id == hubId else hubName == null || name.isBlank() || name == hubName)

    // Ask every local network who runs an Adret hub. Updates the stored address
    // when the PC's IP changed. Null when nothing answers.
    fun rediscover(): String? = runCatching {
        val net = wifi()
        // One for the Wi-Fi, one for whatever hangs on this phone.
        val sockets = listOfNotNull(DatagramSocket(), net?.let { n -> DatagramSocket().also { s -> runCatching { n.bindSocket(s) } } })
        try {
            sockets.forEach { it.broadcast = true; it.soTimeout = 700 / sockets.size }
            val msg = DISCOVER_MSG.toByteArray()
            // Broadcasts get lost while a phone saves power, so it asks three times.
            repeat(3) {
                broadcastAddresses().forEach { addr -> sockets.forEach { s -> runCatching { s.send(DatagramPacket(msg, msg.size, addr, DISCOVERY_PORT)) } } }
                for (s in sockets) while (true) {
                    val packet = DatagramPacket(ByteArray(1024), 1024)
                    try { s.receive(packet) } catch (_: IOException) { break }
                    val reply = runCatching { JSONObject(String(packet.data, 0, packet.length)) }.getOrNull() ?: continue
                    if (reply.optString("type") != "adret_hub" || !ours(reply.optString("id"), reply.optString("name"))) continue
                    val found = "http://${packet.address.hostAddress}:${reply.optInt("port", 8788)}"
                    base = found
                    reply.optString("name").takeIf { it.isNotBlank() }?.let { hubName = it }
                    return@runCatching found
                }
            }
            null
        } finally { sockets.forEach { it.close() } }
    }.getOrNull()

    /** The PC's address when it is near, or null. What was found holds for a while, and so does finding nothing. */
    fun near(): String? {
        fun known(): String? = base?.takeIf { System.currentTimeMillis() < goodUntil }
        known()?.let { return it }
        if (System.currentTimeMillis() < awayUntil) return null
        synchronized(looking) {
            known()?.let { return it }
            if (System.currentTimeMillis() < awayUntil) return null
            val pool = Executors.newFixedThreadPool(2)
            val found = try {
                val last = (listOfNotNull(base?.removePrefix("http://")) + prefs.getString("at", "").orEmpty().split(",")).filter { it.isNotBlank() }.distinct()
                pool.invokeAny(listOf(Callable { answering(last) ?: error("") }, Callable { rediscover() ?: error("") }), 6, TimeUnit.SECONDS)
            } catch (_: ExecutionException) { null } catch (_: TimeoutException) { null } finally { pool.shutdownNow() }
            if (found == null) awayUntil = System.currentTimeMillis() + 60_000 else { base = found; heard() }
            return found
        }
    }
    private fun heard() { goodUntil = System.currentTimeMillis() + 5 * 60_000; awayUntil = 0L }

    // Link without a code: the PC lets in a phone its server vouches for.
    fun autoLink(): Boolean = linked || runCatching { join(); true }.getOrDefault(false)

    private fun join() = synchronized(joining) {
        if (linked) return@synchronized
        val store = AdretStore(app)
        val cloud = store.token?.takeIf { it.isNotBlank() } ?: error("Link this phone to your PC first, in Settings > Desktop.")
        near()?.let { hub ->
            if (runCatching { save(post("$hub/pair/cloud", JSONObject().put("cloud_token", cloud).put("device_name", store.deviceName))) }.isSuccess) return@synchronized
        }
        val said = Relay(store.apiBase, cloud).call("/join", JSONObject(), null, null)
        if (said.status !in 200..299) error(said.data.optString("detail").ifBlank { "PC answered ${said.status}" })
        save(said.data)
        remember(said.at)
    }

    fun linkWithCode(code: String, deviceName: String) {
        moved()
        val hub = rediscover() ?: base ?: error(missing())
        save(post("$hub/pair", JSONObject().put("code", code.trim()).put("device_name", deviceName)))
    }

    /** The PC's code names its addresses; one of them is on this network. */
    fun linkAt(hosts: List<String>, code: String, deviceName: String) {
        // A Wi-Fi that was asleep can miss the first try.
        moved()
        val hub = answering(hosts) ?: rediscover() ?: answering(hosts)
            ?: error("Your PC did not answer. Keep Adret open on it.")
        save(post("$hub/pair", JSONObject().put("code", code).put("device_name", deviceName)))
        heard()
    }

    /** All addresses at once, so one that leads nowhere costs no time. The first PC to answer wins. */
    private fun answering(hosts: List<String>): String? {
        if (hosts.isEmpty()) return null
        val pool = Executors.newFixedThreadPool(hosts.size)
        return try {
            pool.invokeAny(hosts.map { host -> Callable {
                send(http, Request.Builder().url("http://$host/health").build()).use { val said = JSONObject(it.body?.string().orEmpty()); check(said.optBoolean("hub") && ours(said.optString("id"), said.optString("host"))) }
                "http://$host"
            } }, 5, TimeUnit.SECONDS)
        } catch (_: ExecutionException) { null } catch (_: TimeoutException) { null } finally { pool.shutdownNow() }
    }

    /** The server the PC syncs with and a one-time code for it, or null when it has none. */
    fun serverOfPc(): Pair<String, String>? = runCatching {
        val json = harborPost("/server", JSONObject())
        json.getString("api_base") to json.getString("code")
    }.getOrNull()

    fun forget() {
        prefs.edit().clear().apply()
        Kept(app).clear()
        moved()
    }

    // Harbor answers from the PC's local model, never from the cloud.
    fun harborChat(messages: org.json.JSONArray): JSONObject = harborPost("/harbor/chat", JSONObject().put("messages", messages))

    fun harborCalls(calls: org.json.JSONArray): JSONObject = harborPost("/harbor/calls", JSONObject().put("calls", calls))

    // Search, changes, steps and answers from the PC's own engine.
    fun quick(what: String, body: JSONObject): JSONObject = harborPost("/quick/$what", body)

    /** Notes, days, protection and the journal, as the PC has them. */
    fun desk(what: String, body: JSONObject = JSONObject()): JSONObject = harborPost("/desk/$what", body)

    // The PC's own focus timer: state, start, extend, break, resume, stop.
    fun focus(body: JSONObject): JSONObject = harborPost("/focus/control", body)

    /** Ends a protected block. Asked here first, because only the PC knows whether it may end. */
    fun stopBlock(): JSONObject = harborPost("/focus/stop", JSONObject())

    private fun harborPost(path: String, body: JSONObject): JSONObject {
        join()
        // Twice, because the PC may have a new address since the last time.
        for (turn in 1..2) try {
            val hub = near() ?: break
            val req = Request.Builder().url(hub + path).header("Authorization", "Bearer $token")
                .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType())).build()
            send(slowHttp, req).use { res -> heard(); return read(res.code, res.body?.string().orEmpty()) }
        } catch (e: IOException) {
            goodUntil = 0L
            // It was reached and may have done the work already.
            if (e is SocketTimeoutException && e.message != null && !e.message!!.contains("connect", true)) throw IOException(missing(), e)
        }
        val store = AdretStore(app)
        val cloud = store.token?.takeIf { it.isNotBlank() }
            ?: throw IOException(missing())
        val said = Relay(store.apiBase, cloud).call(path, body, deviceId, token)
        remember(said.at)
        return read(said.status, said.data.toString())
    }

    private fun read(code: Int, text: String): JSONObject {
        if (code in 200..299) return JSONObject(text)
        // The PC does not know this phone any more. The next try links it again, if it may.
        if (code == 401 && text.contains("Not linked")) prefs.edit().remove("token").remove("device_id").apply()
        error(runCatching { JSONObject(text).optString("detail") }.getOrNull()?.ifBlank { null } ?: "PC answered $code")
    }

    /** Where the PC says it listens. Tried before asking the network, which some routers do not pass on. */
    private fun remember(at: List<String>) {
        val hosts = at.filter { PairingCode.home.matches(it) }.joinToString(",")
        if (hosts.isBlank() || hosts == prefs.getString("at", null)) return
        prefs.edit().putString("at", hosts).apply()
        awayUntil = 0L
    }

    private fun save(json: JSONObject) {
        json.optString("api_base").takeIf { it.isNotBlank() }?.let { base = it.trimEnd('/') }
        json.optString("name").takeIf { it.isNotBlank() }?.let { hubName = it }
        json.optString("hub").takeIf { it.isNotBlank() }?.let { hubId = it }
        deviceId = json.optJSONObject("device")?.optString("id")
        token = json.getString("token")
    }

    private fun post(url: String, body: JSONObject): JSONObject {
        val req = Request.Builder().url(url)
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        send(http, req).use { res ->
            val text = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val detail = runCatching { JSONObject(text).optString("detail") }.getOrNull()
                error(detail?.takeIf { it.isNotBlank() } ?: "Desktop hub ${res.code}")
            }
            return JSONObject(text)
        }
    }

    private fun broadcastAddresses(): List<InetAddress> {
        val out = mutableListOf<InetAddress>()
        runCatching {
            NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
                .filter { it.isUp && !it.isLoopback }
                .forEach { nif -> nif.interfaceAddresses.mapNotNullTo(out) { it.broadcast } }
        }
        out.add(InetAddress.getByName("255.255.255.255"))
        return out.distinct()
    }

    companion object {
        /** After a change of network everything known about the way there is stale. */
        fun moved() { goodUntil = 0L; awayUntil = 0L; throughWifi.clear(); Relay.reset() }
        internal fun sameNet(a: ByteArray, b: ByteArray, bits: Int): Boolean {
            if (a.size != b.size) return false
            for (i in 0 until bits) if (((a[i / 8].toInt() xor b[i / 8].toInt()) shr (7 - i % 8)) and 1 != 0) return false
            return true
        }
        private val looking = Any()
        private val joining = Any()
        @Volatile private var goodUntil = 0L
        @Volatile private var awayUntil = 0L
        private val throughWifi = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
        private const val DISCOVERY_PORT = 8789
        private const val DISCOVER_MSG = "ADRET_HUB_DISCOVER"
        private val http = OkHttpClient.Builder()
            .connectTimeout(2, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()
        private val slowHttp = OkHttpClient.Builder()
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(150, TimeUnit.SECONDS)
            .build()
    }
}
