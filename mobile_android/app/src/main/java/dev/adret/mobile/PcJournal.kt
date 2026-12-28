package dev.adret.mobile

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import javax.crypto.spec.SecretKeySpec

/**
 * The other half of electron/services/phone-journal.cjs. Every message is sealed
 * with AES-256-GCM under a key that lives only as long as this visit. The
 * passcode and the text never travel or rest in the clear, and nothing read
 * here is written to the phone.
 */
class PcJournal(private val link: LanLink) {
    private var id: String? = null
    private var key: SecretKeySpec? = null
    private var n = 0L
    private val turn = Mutex()
    val open get() = key != null

    private fun box(k: SecretKeySpec, value: JSONObject) = Seal.seal(k, value.put("n", ++n))

    suspend fun unlock(passcode: String) = turn.withLock { withContext(Dispatchers.IO) {
        forget()
        val hello = link.desk("journal/hello")
        if (!hello.optBoolean("passcode")) error("Set a journal passcode on your PC first.")
        val pair = Seal.pair()
        // The link token is part of the key, so both sides prove they hold it.
        val k = Seal.agree(pair, hello.getString("pub"), Seal.salt(link.token.orEmpty()), "adret journal")
        val session = hello.getString("id")
        val said = link.desk("journal/open", JSONObject().put("id", session).put("pub", Seal.pub(pair)).put("box", box(k, JSONObject().put("passcode", passcode))))
        if (!Seal.unseal(k, said.getString("box")).optBoolean("ok")) error("Wrong passcode.")
        id = session; key = k
    } }

    private suspend fun call(what: String, more: JSONObject = JSONObject()): JSONObject = turn.withLock { withContext(Dispatchers.IO) {
        val k = key ?: error("The journal is locked again.")
        try { Seal.unseal(k, link.desk("journal/call", JSONObject().put("id", id).put("box", box(k, more.put("do", what)))).getString("box")) }
        catch (e: IllegalStateException) { if (e.message.orEmpty().contains("locked again")) forget(); throw e }
    } }

    suspend fun days(): List<JSONObject> = call("days").optJSONArray("days").rows()
    suspend fun day(date: String): JSONObject = call("day", JSONObject().put("date", date))
    suspend fun save(date: String, base: String, body: String): JSONObject = call("save", JSONObject().put("date", date).put("base", base).put("body", body))
    suspend fun lock() { if (open) runCatching { call("lock") }; forget() }
    fun forget() { id = null; key = null; n = 0 }
}
