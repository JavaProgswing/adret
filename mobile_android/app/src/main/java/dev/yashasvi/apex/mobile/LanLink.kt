package dev.yashasvi.apex.mobile

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit

// The Wi-Fi link to the desktop's hub (electron/services/lan-hub.cjs): the
// fallback route ApexApiClient takes when the cloud server can't be reached.
// Blocking calls - run them off the main thread.
/** Linked to a PC, through the server or over Wi-Fi alone. */
fun hasPc(context: Context) = !ApexStore(context).token.isNullOrBlank() || LanLink(context).linked

class LanLink(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("apex_lan", Context.MODE_PRIVATE)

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

    val linked get() = !base.isNullOrBlank() && !token.isNullOrBlank()

    // Ask every local network who runs an Apex hub. Updates the stored address
    // when the PC's IP changed. Null when nothing answers.
    fun rediscover(timeoutMs: Int = 1500): String? = runCatching {
        DatagramSocket().use { socket ->
            socket.broadcast = true
            socket.soTimeout = timeoutMs
            val msg = DISCOVER_MSG.toByteArray()
            broadcastAddresses().forEach { addr ->
                runCatching { socket.send(DatagramPacket(msg, msg.size, addr, DISCOVERY_PORT)) }
            }
            val buf = ByteArray(1024)
            val packet = DatagramPacket(buf, buf.size)
            try {
                socket.receive(packet)
            } catch (_: SocketTimeoutException) {
                return@runCatching null
            }
            val reply = JSONObject(String(packet.data, 0, packet.length))
            if (reply.optString("type") != "apex_hub") return@runCatching null
            val found = "http://${packet.address.hostAddress}:${reply.optInt("port", 8788)}"
            base = found
            reply.optString("name").takeIf { it.isNotBlank() }?.let { hubName = it }
            found
        }
    }.getOrNull()

    // Link without a code: the hub accepts our cloud token once the cloud
    // confirms it. Tried at most every 30 minutes, and only while unlinked.
    fun autoLink(cloudToken: String?, deviceName: String): Boolean {
        if (linked || cloudToken.isNullOrBlank()) return linked
        if (System.currentTimeMillis() - autoTriedAt < 30 * 60_000) return false
        autoTriedAt = System.currentTimeMillis()
        val hub = rediscover() ?: return false
        return runCatching {
            save(post("$hub/pair/cloud", JSONObject().put("cloud_token", cloudToken).put("device_name", deviceName)))
        }.isSuccess
    }

    fun linkWithCode(code: String, deviceName: String) {
        val hub = rediscover() ?: base ?: error("No Apex desktop found on this Wi-Fi. Is Apex open on the PC?")
        save(post("$hub/pair", JSONObject().put("code", code.trim()).put("device_name", deviceName)))
    }

    /** The PC's code names its addresses; one of them is on this network. Only private ones are tried. */
    fun linkAt(hosts: List<String>, code: String, deviceName: String) {
        val home = Regex("(10\\.\\d+|192\\.168|172\\.(1[6-9]|2\\d|3[01]))\\.\\d+\\.\\d+:\\d+")
        var last: Throwable? = null
        for (host in hosts.map { it.trim() }.filter { home.matches(it) }.take(4)) {
            val json = try { post("http://$host/pair", JSONObject().put("code", code).put("device_name", deviceName)) }
                catch (e: java.io.IOException) { last = e; continue }
            save(json)
            json.optString("name").takeIf { it.isNotBlank() }?.let { hubName = it }
            return
        }
        error(if (last == null) "That is not an Apex code." else "Your PC did not answer. Join the same Wi-Fi as the PC.")
    }

    fun forget() {
        prefs.edit().clear().apply()
    }

    // Harbor answers from the PC's local model, over Wi-Fi only - never the cloud.
    fun harborChat(messages: org.json.JSONArray): JSONObject = harborPost("/harbor/chat", JSONObject().put("messages", messages))

    fun harborCalls(calls: org.json.JSONArray): JSONObject = harborPost("/harbor/calls", JSONObject().put("calls", calls))

    // Search, changes, steps and answers from the PC's own engine: Wi-Fi only too.
    fun quick(what: String, body: JSONObject): JSONObject = harborPost("/quick/$what", body)

    /** Notes, days, protection and the journal, as the PC has them. */
    fun desk(what: String, body: JSONObject = JSONObject()): JSONObject = harborPost("/desk/$what", body)

    // The PC's own focus timer: state, start, extend, break, resume, stop.
    fun focus(body: JSONObject): JSONObject = harborPost("/focus/control", body)

    private fun harborPost(path: String, body: JSONObject): JSONObject {
        val hub = base ?: rediscover() ?: error("Your PC was not found. Join the same Wi-Fi as the PC.")
        val tok = token ?: error("Link this phone to your PC first, in Settings > Desktop.")
        fun attempt(b: String): JSONObject {
            val req = Request.Builder().url(b + path).header("Authorization", "Bearer $tok")
                .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType())).build()
            slowHttp.newCall(req).execute().use { res ->
                val text = res.body?.string().orEmpty()
                if (!res.isSuccessful) error(runCatching { JSONObject(text).optString("detail") }.getOrNull()?.ifBlank { null } ?: "PC answered ${res.code}")
                return JSONObject(text)
            }
        }
        return try { attempt(hub) } catch (e: java.io.IOException) { attempt(rediscover() ?: throw e) }
    }

    private fun save(json: JSONObject) {
        base = json.getString("api_base").trimEnd('/')
        token = json.getString("token")
        deviceId = json.optJSONObject("device")?.optString("id")
    }

    private fun post(url: String, body: JSONObject): JSONObject {
        val req = Request.Builder().url(url)
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        http.newCall(req).execute().use { res ->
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
        private const val DISCOVERY_PORT = 8789
        private const val DISCOVER_MSG = "APEX_HUB_DISCOVER"
        private val http = OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()
        private val slowHttp = OkHttpClient.Builder()
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(150, TimeUnit.SECONDS)
            .build()
    }
}
