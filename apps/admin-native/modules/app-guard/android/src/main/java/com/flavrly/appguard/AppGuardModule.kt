package com.flavrly.appguard

import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** What the app lock needs from Android: its random numbers and PBKDF2, a clock nobody can set, and hidden windows. */
class AppGuardModule : Module() {
  @Volatile private var coverColor: Int? = null
  private var cover: Dialog? = null

  override fun definition() = ModuleDefinition {
    Name("AppGuard")

    Function("random") { bytes: Int -> encode(ByteArray(bytes).also { SecureRandom().nextBytes(it) }) }

    /** Kept beside a hash, so that it can still be checked after an update of Android. */
    Function("algorithm") { if (Build.VERSION.SDK_INT >= 26) "PBKDF2WithHmacSHA256" else "PBKDF2WithHmacSHA1" }
    AsyncFunction("derive") { secret: String, salt: String, rounds: Int, algorithm: String ->
      val spec = PBEKeySpec(secret.toCharArray(), Base64.decode(salt, FLAGS), rounds, 256)
      try { encode(SecretKeyFactory.getInstance(algorithm).generateSecret(spec).encoded) } finally { spec.clearPassword() }
    }

    /** Time since the start of the phone, which the date settings do not change, and the number of that start. */
    Function("clock") {
      val resolver = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).contentResolver
      mapOf<String, Any>("elapsed" to SystemClock.elapsedRealtime().toDouble(), "boot" to Settings.Global.getInt(resolver, Settings.Global.BOOT_COUNT, 0))
    }

    /** No screenshots, recordings or casts. Before Android 13 the window is always like this (plugins/hide-in-recents). */
    Function("setSecure") { on: Boolean ->
      onScreen {
        if (on) it.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else if (Build.VERSION.SDK_INT >= 33) it.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
      }
    }

    /** The colour that covers everything as soon as the app leaves the front, until `uncover`. Null: no cover. */
    Function("setCover") { color: String? ->
      coverColor = color?.let { Color.parseColor(it) }
    }
    Function("uncover") { onScreen { hideCover() } }
    OnActivityEntersBackground { appContext.currentActivity?.let { showCover(it) } }
    OnActivityDestroys { hideCover() }
  }

  private fun onScreen(block: (Activity) -> Unit) {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread { block(activity) }
  }

  /** A window of its own: an open sheet is a window too, and lies above every view of the screen. */
  private fun showCover(activity: Activity) {
    val color = coverColor ?: return
    if (cover != null || activity.isFinishing || activity.isDestroyed) return
    cover = Dialog(activity, android.R.style.Theme_Material_NoActionBar).apply {
      setCancelable(false)
      setContentView(View(activity))
      window?.apply {
        setBackgroundDrawable(ColorDrawable(color))
        setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setWindowAnimations(0)
        clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
      }
      show()
    }
  }

  private fun hideCover() {
    try { cover?.dismiss() } catch (_: IllegalArgumentException) {} // its activity is gone already
    cover = null
  }

  private companion object {
    const val FLAGS = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
    fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, FLAGS)
  }
}
