package com.flavrly.logincode

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val REQUEST = 7341

/**
 * The login code from a text message (Google's SMS User Consent: the phone asks the rider, and the app gets only that
 * one message) or from the clipboard after "Copy code" in WhatsApp. No SMS permission.
 */
class LoginCodeModule : Module() {
  private var receiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("LoginCode")
    Events("onText")

    Function("listen") { listen() }
    Function("stop") { stop() }

    /** Text copied after this moment (ms), or null. The time is checked first, so an older copy is never read. */
    Function("copiedSince") { since: Double ->
      val clipboard = appContext.reactContext?.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
      val copiedAt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) clipboard?.primaryClipDescription?.timestamp ?: 0L else 0L
      if (copiedAt <= since) null else clipboard?.primaryClip?.getItemAt(0)?.text?.toString()
    }

    OnActivityResult { _, (requestCode, resultCode, data) ->
      if (requestCode != REQUEST) return@OnActivityResult
      val text = if (resultCode == Activity.RESULT_OK) data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE) else null
      // Refused, or another sender's code: wait for the next message.
      if (text == null) listen() else sendEvent("onText", mapOf("text" to text))
    }

    OnDestroy { stop() }
  }

  /** Google waits for one message, for five minutes. */
  private fun listen() {
    val context = appContext.reactContext ?: return
    stop()
    val next = object : BroadcastReceiver() {
      override fun onReceive(c: Context, intent: Intent) {
        if (receiver !== this) return
        val status = IntentCompat.getParcelableExtra(intent, SmsRetriever.EXTRA_STATUS, Status::class.java)
        if (status?.statusCode == CommonStatusCodes.TIMEOUT) return listen()
        val ask = IntentCompat.getParcelableExtra(intent, SmsRetriever.EXTRA_CONSENT_INTENT, Intent::class.java)
        if (status?.statusCode != CommonStatusCodes.SUCCESS || ask == null) return
        stop()
        // Without the question the rider can still type the code.
        runCatching { appContext.currentActivity?.startActivityForResult(ask, REQUEST) }
      }
    }
    receiver = next
    // Only Google Play services holds SEND_PERMISSION: no other app can hand us an intent to open.
    ContextCompat.registerReceiver(
      context, next, IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION), SmsRetriever.SEND_PERMISSION, null, ContextCompat.RECEIVER_EXPORTED
    )
    SmsRetriever.getClient(context).startSmsUserConsent(null)
  }

  private fun stop() {
    receiver?.let { old -> runCatching { appContext.reactContext?.unregisterReceiver(old) } }
    receiver = null
  }
}
