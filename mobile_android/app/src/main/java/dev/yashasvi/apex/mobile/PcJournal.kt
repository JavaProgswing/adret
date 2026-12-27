package dev.yashasvi.apex.mobile

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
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

    private fun mac(k: ByteArray, data: ByteArray) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(k, "HmacSHA256")); doFinal(data) }
    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

    private fun seal(k: SecretKeySpec, value: JSONObject): String {
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, k, GCMParameterSpec(128, iv)) }
        return b64(iv + c.doFinal(value.put("n", ++n).toString().toByteArray()))
    }
    private fun unseal(k: SecretKeySpec, box: String): JSONObject {
        val all = Base64.decode(box, Base64.DEFAULT)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, all, 0, 12)) }
        return JSONObject(String(c.doFinal(all, 12, all.size - 12)))
    }

    suspend fun unlock(passcode: String) = turn.withLock { withContext(Dispatchers.IO) {
        forget()
        val hello = link.desk("journal/hello")
        if (!hello.optBoolean("passcode")) error("Set a journal passcode on your PC first.")
        val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val theirs = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.decode(hello.getString("pub"), Base64.DEFAULT)))
        val secret = KeyAgreement.getInstance("ECDH").run { init(pair.private); doPhase(theirs, true); generateSecret() }
        // HKDF-SHA256, one block. The link token is part of it, so both sides prove they hold it.
        val salt = MessageDigest.getInstance("SHA-256").digest(link.token.orEmpty().toByteArray())
        val k = SecretKeySpec(mac(mac(salt, secret), "apex journal".toByteArray() + 1.toByte()), "AES")
        val session = hello.getString("id")
        val said = link.desk("journal/open", JSONObject().put("id", session).put("pub", b64(pair.public.encoded)).put("box", seal(k, JSONObject().put("passcode", passcode))))
        if (!unseal(k, said.getString("box")).optBoolean("ok")) error("Wrong passcode.")
        id = session; key = k
    } }

    private suspend fun call(what: String, more: JSONObject = JSONObject()): JSONObject = turn.withLock { withContext(Dispatchers.IO) {
        val k = key ?: error("The journal is locked again.")
        try { unseal(k, link.desk("journal/call", JSONObject().put("id", id).put("box", seal(k, more.put("do", what)))).getString("box")) }
        catch (e: IllegalStateException) { if (e.message.orEmpty().contains("locked again")) forget(); throw e }
    } }

    suspend fun days(): List<JSONObject> = call("days").optJSONArray("days").rows()
    suspend fun day(date: String): JSONObject = call("day", JSONObject().put("date", date))
    suspend fun save(date: String, base: String, body: String): JSONObject = call("save", JSONObject().put("date", date).put("base", base).put("body", body))
    suspend fun lock() { if (open) runCatching { call("lock") }; forget() }
    fun forget() { id = null; key = null; n = 0 }
}
