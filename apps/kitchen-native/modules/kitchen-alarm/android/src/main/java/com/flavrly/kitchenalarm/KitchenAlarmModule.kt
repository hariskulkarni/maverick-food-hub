package com.flavrly.kitchenalarm

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The calls of index.ts, which also explains them. */
class KitchenAlarmModule : Module() {
  private val context: Context get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private val store get() = AlarmStore(context)
  private val listener: (Map<String, Any?>) -> Unit = { sendEvent("onState", it) }
  private var picking: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("KitchenAlarm")
    Events("onState")

    OnCreate { Engine.init(context) }
    OnStartObserving("onState") { Engine.onState = listener }
    OnStopObserving("onState") { if (Engine.onState === listener) Engine.onState = null }
    OnDestroy { if (Engine.onState === listener) Engine.onState = null; Engine.setInFront(false) }
    OnActivityEntersForeground { Engine.setInFront(true) }
    OnActivityEntersBackground { Engine.setInFront(false) }
    OnActivityDestroys { Engine.setInFront(false) }

    Function("start") { base: String, lang: String ->
      store.let { it.base = base.trimEnd('/'); it.lang = if (lang in AlarmSettings.LANGS) lang else "en"; it.wanted = true }
      Notices.createChannels(context) // their names follow the language
      AlarmService.start(context)
    }
    Function("stop") { AlarmService.stop(context) }
    Function("getState") { Engine.state() }
    Function("refresh") { AlarmService.running?.askNow(); Unit }
    Function("quiet") { seconds: Double -> Engine.quiet((seconds * 1000).toLong()) }

    Function("sounds") { Ringer.list(Notices.local(context)) }
    Function("getSettings") { settings() }
    Function("setSettings") { change: Map<String, Any?> ->
      // What is chosen now is what was heard until now, also when that came from the restaurant.
      store.let { it.own = it.settings.change(change) }
      Engine.settingsChanged()
      settings()
    }
    Function("preview") { sound: String, level: Double -> Engine.preview(sound, level.toInt()) }
    Function("stopSound") { Engine.stopSound() }
    Function("test") { kind: String, inSeconds: Double -> Kind.of(kind)?.let { Engine.test(it, (inSeconds * 1000).toLong().coerceIn(0, 60_000)) }; Unit }

    Function("fix") { problem: String -> Checks.fix(activity(), problem) }
    AsyncFunction("askPermission") { promise: Promise ->
      val manager = appContext.permissions
      if (Build.VERSION.SDK_INT < 33 || manager == null) { askBattery(); promise.resolve(true) }
      else manager.askForPermissions({ answer ->
        askBattery()
        promise.resolve(answer[Manifest.permission.POST_NOTIFICATIONS]?.status == PermissionsStatus.GRANTED)
      }, Manifest.permission.POST_NOTIFICATIONS)
    }

    AsyncFunction("pickOwnSound") { promise: Promise ->
      picking?.resolve(mapOf("error" to "cancelled"))
      picking = promise
      val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
      try { activity().startActivityForResult(pick, PICK) } catch (_: RuntimeException) { picking = null; promise.resolve(mapOf("error" to "unreadable")) }
    }
    OnActivityResult { _, result ->
      if (result.requestCode == PICK) {
        val promise = picking
        picking = null
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) promise?.resolve(mapOf("error" to "cancelled"))
        else Thread { promise?.resolve(copy(uri)) }.start()
      }
    }

    AsyncFunction("saveLogin") Coroutine { base: String -> withContext(Dispatchers.IO) { KitchenLogin.save(context, base.trimEnd('/')) } }
    AsyncFunction("renewLogin") Coroutine { base: String -> withContext(Dispatchers.IO) { KitchenLogin.renew(context, base.trimEnd('/')).id } }
    AsyncFunction("endLogin") Coroutine { base: String -> withContext(Dispatchers.IO) { KitchenLogin.end(context, base.trimEnd('/')) } }
    Function("hasSavedLogin") { KitchenLogin.saved(context) }
  }

  private fun activity(): Activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()

  private fun settings(): Map<String, Any?> {
    val own = if (Ringer.ownFile(context).exists()) mapOf("name" to store.ownSoundName, "seconds" to store.ownSoundSeconds) else null
    return store.settings.toMap() + ("ownSound" to own)
  }

  private fun askBattery() {
    if (store.askedBattery || Checks.isFreeOfBatteryLimits(context)) return
    store.askedBattery = true
    try { activity().startActivity(Checks.batteryIntent(context)) } catch (_: Exception) {} // the alarm check shows it
  }

  private fun copy(uri: Uri): Map<String, Any?> {
    val part = File(context.cacheDir, "kitchen_own_sound.part")
    try {
      val input = context.contentResolver.openInputStream(uri) ?: return mapOf("error" to "unreadable")
      input.use { from ->
        part.outputStream().use { to ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val n = from.read(buffer)
            if (n < 0) break
            total += n
            if (total > MAX_BYTES) return mapOf("error" to "tooBig")
            to.write(buffer, 0, n)
          }
        }
      }
      val seconds = Ringer.seconds(context, Uri.fromFile(part))?.toInt()?.coerceIn(1, Ringer.OWN_MS / 1000) ?: return mapOf("error" to "unreadable")
      val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "?"
      part.copyTo(Ringer.ownFile(context), overwrite = true)
      store.let { it.ownSoundName = name.take(80); it.ownSoundSeconds = seconds }
      return mapOf("name" to store.ownSoundName, "seconds" to seconds)
    } catch (_: IOException) {
      return mapOf("error" to "unreadable")
    } catch (_: RuntimeException) { // what other apps' file providers throw
      return mapOf("error" to "unreadable")
    } finally {
      part.delete()
    }
  }

  private companion object {
    const val PICK = 7511
    const val MAX_BYTES = 5L * 1024 * 1024
  }
}
