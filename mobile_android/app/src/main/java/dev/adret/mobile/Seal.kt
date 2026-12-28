package dev.adret.mobile

import android.util.Base64
import org.json.JSONObject
import java.security.KeyFactory
import java.security.KeyPair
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

/** The other half of electron/services/seal.cjs: messages only this phone and the PC can read. */
object Seal {
    fun pair(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    fun pub(pair: KeyPair): String = b64(pair.public.encoded)
    /** What the link token adds to the key, so each side proves it holds it. */
    fun salt(token: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(token.toByteArray())

    fun agree(mine: KeyPair, theirs: String, salt: ByteArray, label: String): SecretKeySpec {
        val pub = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.decode(theirs, Base64.DEFAULT)))
        val secret = KeyAgreement.getInstance("ECDH").run { init(mine.private); doPhase(pub, true); generateSecret() }
        // HKDF-SHA256, one block. An empty salt counts as 32 zero bytes there.
        return SecretKeySpec(mac(mac(if (salt.isEmpty()) ByteArray(32) else salt, secret), label.toByteArray() + 1.toByte()), "AES")
    }
    fun seal(key: SecretKeySpec, value: JSONObject): String {
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv)) }
        return b64(iv + c.doFinal(value.toString().toByteArray()))
    }
    fun unseal(key: SecretKeySpec, box: String): JSONObject {
        val all = Base64.decode(box, Base64.DEFAULT)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, all, 0, 12)) }
        return JSONObject(String(c.doFinal(all, 12, all.size - 12)))
    }

    private fun mac(k: ByteArray, data: ByteArray) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(k, "HmacSHA256")); doFinal(data) }
    private fun b64(b: ByteArray): String = Base64.encodeToString(b, Base64.NO_WRAP)
}
