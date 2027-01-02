package com.flavrly.kitchenalarm

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import android.util.Log
import android.webkit.CookieManager
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.InvalidKeyException
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Requests with the session cookie of the app, which React Native keeps in the CookieManager too. */
object Server {
  class Answer(val status: Int, val body: String)

  /** Throws an IOException without an answer. Nothing of a request is ever logged. */
  fun call(context: Context, base: String, path: String, method: String = "GET", json: JSONObject? = null): Answer {
    val cookies = CookieManager.getInstance()
    val before = cookies.getCookie(base)
    val c = URL(base + path).openConnection() as HttpURLConnection
    try {
      c.requestMethod = method
      c.connectTimeout = 8_000
      c.readTimeout = 10_000
      c.instanceFollowRedirects = false
      c.useCaches = false
      c.setRequestProperty("Accept", "application/json")
      c.setRequestProperty("User-Agent", userAgent(context))
      if (before != null) c.setRequestProperty("Cookie", before)
      if (json != null) {
        c.setRequestProperty("Content-Type", "application/json")
        c.setRequestProperty("X-Auth-Return-Redirect", "1") // answer with the address instead of redirecting to a web page
        c.doOutput = true
        c.outputStream.use { it.write(json.toString().toByteArray()) }
      }
      val status = c.responseCode
      val body = (if (status < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
      // Signed out or in again meanwhile: the old session must not come back.
      if (cookies.getCookie(base) == before) {
        val fresh = c.headerFields.filterKeys { it.equals("Set-Cookie", ignoreCase = true) }.values.flatten()
        if (fresh.isNotEmpty()) { fresh.forEach { cookies.setCookie(base, it) }; cookies.flush() }
      }
      return Answer(status, body)
    } finally {
      c.disconnect()
    }
  }
}

/**
 * The saved login: a token that is good for one new session. The server takes the same token with another partner for a
 * theft and signs the tablet out, so everything here runs under one lock, and nobody else may exchange it.
 */
object KitchenLogin {
  private const val ROUTE = "/api/app/kitchen/saved-login"
  private const val KEY = "kitchen_login"
  private const val FLAGS = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
  private const val TAG = "KitchenAlarm"
  enum class Result(val id: String) { OK("ok"), NONE("none"), ENDED("ended"), LATER("later") }

  fun saved(context: Context) = file(context).baseFile.exists()

  /** After a full sign-in, whose cookie is there already. */
  @Synchronized fun save(context: Context, base: String): Boolean = try {
    val token = random()
    write(context, JSONObject().put("token", token))
    val status = Server.call(context, base, ROUTE, "POST", JSONObject().put("token", token)).status
    // Without a clear answer it stays: the server may know it, and a wrong one only leads to the sign-in.
    if (status in 400..499) wipe(context)
    status == 200
  } catch (e: Exception) {
    Log.i(TAG, "login not saved: ${e.javaClass.simpleName}")
    false
  }

  /** A new session. Two who ask at the same time get one: the second finds the session of the first. */
  @Synchronized fun renew(context: Context, base: String): Result = try {
    val saved = read(context)
    if (saved == null) Result.NONE
    else if (Server.call(context, base, "/api/app/kitchen/session").status == 200) Result.OK
    else {
      // Written down before it is sent: after a lost answer the same pair must go out again.
      if (!saved.has("next")) write(context, saved.put("next", random()))
      val csrf = JSONObject(Server.call(context, base, "/api/auth/csrf").body).getString("csrfToken")
      val answer = Server.call(context, base, "/api/auth/callback/saved-login", "POST",
        JSONObject().put("token", saved.getString("token")).put("next", saved.getString("next")).put("csrfToken", csrf).put("callbackUrl", "/"))
      val url = if (answer.status == 200) JSONObject(answer.body).optString("url") else ""
      when {
        Regex("[?&]code=ended(&|$)").containsMatchIn(url) -> { wipe(context); Result.ENDED }
        url.isEmpty() || Regex("[?&]error=").containsMatchIn(url) -> Result.LATER
        else -> { write(context, JSONObject().put("token", saved.getString("next"))); Result.OK }
      }
    }
  } catch (e: Exception) {
    Log.i(TAG, "login not renewed: ${e.javaClass.simpleName}")
    Result.LATER
  }

  /** Forgotten here in any case, and on the server if it can be reached. */
  @Synchronized fun end(context: Context, base: String) {
    val saved = try { read(context) } catch (_: Exception) { null }
    wipe(context)
    // After a lost answer the server may know either of the two.
    listOfNotNull(saved?.optString("token"), saved?.optString("next")).filter { it.isNotEmpty() }.forEach {
      try { Server.call(context, base, ROUTE, "DELETE", JSONObject().put("token", it)) } catch (_: IOException) {}
    }
  }

  // ── The store: a file that only a key inside the Keystore opens, and that no backup takes along ─────────────
  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "kitchen_login"))
  private fun wipe(context: Context) = file(context).delete()
  private fun random() = Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, FLAGS)

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }

  private fun write(context: Context, o: JSONObject) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    val bytes = cipher.iv + cipher.doFinal(o.toString().toByteArray())
    val file = file(context)
    val out = file.startWrite()
    try { out.write(bytes); file.finishWrite(out) } catch (e: IOException) { file.failWrite(out); throw e }
  }

  private fun read(context: Context): JSONObject? {
    if (!saved(context)) return null
    return try {
      val bytes = file(context).readFully()
      val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12)) }
      JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12)))
    } catch (e: Exception) {
      // The key is gone or another one: only the password helps. Anything else, like a busy Keystore, may pass.
      if (e !is AEADBadTagException && e !is InvalidKeyException && e !is JSONException) throw e
      Log.w(TAG, "saved login not readable: ${e.javaClass.simpleName}")
      wipe(context)
      null
    }
  }
}
