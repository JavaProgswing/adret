package dev.adret.mobile

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import javax.crypto.spec.SecretKeySpec

/**
 * Asks the PC through the user's own sync server, for when the two are on different
 * networks. The other half is electron/services/relay.cjs. Messages are sealed, so the
 * server only passes them on. Blocking calls.
 */
class Relay(private val base: String, private val token: String) {
    class Reply(val status: Int, val data: JSONObject, val at: List<String>)
    private class Session(val id: String, val key: SecretKeySpec, val lan: String?, val from: String) { val n = AtomicLong() }

    /** `lan` and `lanToken` are this phone's link to the PC, when it has one. */
    fun call(path: String, body: JSONObject, lan: String?, lanToken: String?): Reply {
        repeat(2) {
            val s = open(lan, lanToken)
            val n = s.n.incrementAndGet()
            val said = ask(JSONObject().put("id", s.id).put("box", Seal.seal(s.key, JSONObject().put("n", n).put("path", path).put("body", body))))
            val box = said.optString("box")
            val got = if (box.isBlank()) null else runCatching { Seal.unseal(s.key, box) }.getOrNull()?.takeIf { it.optLong("n") == n }
            if (got != null) return Reply(got.optInt("status"), got.optJSONObject("data") ?: JSONObject(), got.optJSONArray("at").let { a -> (0 until (a?.length() ?: 0)).map { a!!.getString(it) } })
            // The PC restarted, or no longer knows this visit.
            synchronized(lock) { if (session === s) session = null }
        }
        throw IOException("Your PC did not answer. Try again.")
    }

    private fun open(lan: String?, lanToken: String?): Session = synchronized(lock) {
        session?.takeIf { it.lan == lan && it.from == token }?.let { return it }
        val mine = Seal.pair()
        val said = ask(JSONObject().put("pub", Seal.pub(mine)).put("lan", lan ?: JSONObject.NULL))
        val known = said.optBoolean("known")
        if (!said.has("pub")) throw IOException("Your PC did not answer. Try again.")
        val key = Seal.agree(mine, said.getString("pub"), if (known) Seal.salt(lanToken.orEmpty()) else ByteArray(0), "adret relay")
        return Session(said.getString("id"), key, lan, token).also { session = it }
    }

    private fun ask(box: JSONObject): JSONObject {
        if (System.currentTimeMillis() < oldUntil) throw IOException(OLD)
        val until = System.currentTimeMillis() + 150_000
        var said = http("POST", "/relay/ask", JSONObject().put("box", box.toString()))
        while (said.isNull("box")) {
            if (System.currentTimeMillis() > until) throw IOException("Your PC did not answer. Try again.")
            said = http("GET", "/relay/answer/${said.getString("id")}", null)
        }
        return JSONObject(said.getString("box"))
    }

    private fun http(method: String, path: String, body: JSONObject?): JSONObject {
        val req = Request.Builder().url(base.trimEnd('/') + path).header("Authorization", "Bearer $token")
            .method(method, body?.toString()?.toRequestBody("application/json; charset=utf-8".toMediaType())).build()
        client.newCall(req).execute().use { res ->
            val text = res.body?.string().orEmpty()
            if (res.isSuccessful) return JSONObject(text)
            if (res.code == 404 && method == "POST") { oldUntil = System.currentTimeMillis() + 10 * 60_000; throw IOException(OLD) }
            throw IOException(if (res.code == 409) OFF else "Your PC did not answer. Try again.")
        }
    }

    companion object {
        const val OLD = "Your PC is on another network. Join the same one, or update your sync server."
        const val OFF = "Your PC is off, or Adret is closed on it."
        private val lock = Any()
        private var session: Session? = null
        @Volatile private var oldUntil = 0L
        private val client = OkHttpClient.Builder().connectTimeout(6, TimeUnit.SECONDS).readTimeout(40, TimeUnit.SECONDS).build()
        fun reset() { oldUntil = 0L }
    }
}
