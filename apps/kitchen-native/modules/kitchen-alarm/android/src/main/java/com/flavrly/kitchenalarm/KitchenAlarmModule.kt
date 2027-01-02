package com.flavrly.kitchenalarm

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.RingtoneManager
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
  /** The question that is open, and the event it is for. */
  private var picking: Pair<Promise, Kind>? = null

  override fun definition() = ModuleDefinition {
    Name("KitchenAlarm")
    Events("onState")

    OnCreate { Engine.init(context); tidy() }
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
      change { it.choose(change) }
      settings()
    }
    Function("reset") { change { AlarmSettings() }; tidy(); settings() }
    Function("removeSound") { id: String -> change { it.without(id) }; tidy(); settings() }
    Function("tidySounds") { tidy(); settings() }
    Function("preview") { sound: String, level: Double, vibration: String -> Engine.preview(sound, level.toInt(), vibration) }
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

    AsyncFunction("pickSound") { kind: String, from: String, promise: Promise ->
      picking?.first?.resolve(mapOf("error" to "cancelled"))
      picking = promise to (Kind.of(kind) ?: Kind.NEW_ORDER)
      // Neither needs a permission.
      val pick = if (from == "file") Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
        else Intent(RingtoneManager.ACTION_RINGTONE_PICKER).putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALL)
          .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false).putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, false)
      try { activity().startActivityForResult(pick, if (from == "file") PICK_FILE else PICK_TONE) } catch (_: RuntimeException) { picking = null; promise.resolve(mapOf("error" to "noPicker")) }
    }
    OnActivityResult { _, result ->
      if (result.requestCode == PICK_FILE || result.requestCode == PICK_TONE) {
        val (promise, kind) = picking ?: return@OnActivityResult
        picking = null
        val tone = result.requestCode == PICK_TONE
        @Suppress("DEPRECATION") val uri = if (tone) result.data?.getParcelableExtra<Uri>(RingtoneManager.EXTRA_RINGTONE_PICKED_URI) else result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) promise.resolve(mapOf("error" to "cancelled"))
        else Thread { promise.resolve(copy(uri, tone, kind)) }.start()
      }
    }

    AsyncFunction("saveLogin") Coroutine { base: String -> withContext(Dispatchers.IO) { KitchenLogin.save(context, base.trimEnd('/')) } }
    AsyncFunction("renewLogin") Coroutine { base: String -> withContext(Dispatchers.IO) { KitchenLogin.renew(context, base.trimEnd('/')).id } }
    AsyncFunction("endLogin") Coroutine { base: String -> withContext(Dispatchers.IO) { KitchenLogin.end(context, base.trimEnd('/')) } }
    Function("hasSavedLogin") { KitchenLogin.saved(context) }
  }

  private fun activity(): Activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()

  private fun settings(): Map<String, Any?> {
    return store.settings.toMap() + mapOf("canVibrate" to Engine.canVibrate, "ownSounds" to store.ownSounds.all.map { mapOf("id" to it.id, "name" to it.name, "seconds" to it.seconds) })
  }
  /** One at a time: a sound that was just copied is chosen on a thread of its own. */
  private fun change(f: (AlarmSettings) -> AlarmSettings) {
    synchronized(LOCK) { store.let { it.own = f(it.settings) } }
    Engine.settingsChanged()
  }
  private fun tidy() = synchronized(LOCK) { store.let { it.ownSounds.keep(it.own.ownSounds) } }

  private fun askBattery() {
    if (store.askedBattery || Checks.isFreeOfBatteryLimits(context)) return
    store.askedBattery = true
    try { activity().startActivity(Checks.batteryIntent(context)) } catch (_: Exception) {} // the alarm check shows it
  }

  /** Copies it, checks that it plays, and lets `kind` ring with it. */
  private fun copy(uri: Uri, tone: Boolean, kind: Kind): Map<String, Any?> {
    val part = File.createTempFile("sound", null, context.cacheDir)
    try {
      val copy = context.contentResolver.openInputStream(uri)?.use { OwnSounds.copy(it, part, Ringer::playable) } ?: OwnSounds.Copy.Refused("unreadable")
      if (copy !is OwnSounds.Copy.Good) return mapOf("error" to (copy as OwnSounds.Copy.Refused).why)
      val name = if (tone) toneName(uri) else fileName(uri)
      synchronized(LOCK) { // nothing may tidy it up before it is chosen
        val sound = store.ownSounds.add(part, name, copy.seconds) ?: return mapOf("error" to "noSpace")
        change { it.choose(mapOf("events" to mapOf(kind.id to mapOf("sound" to sound.id)))) }
        return mapOf("id" to sound.id, "name" to sound.name, "seconds" to sound.seconds)
      }
    } catch (_: IOException) {
      return mapOf("error" to if (context.filesDir.usableSpace < OwnSounds.MAX_BYTES) "noSpace" else "unreadable")
    } catch (_: RuntimeException) { // what other apps' file providers throw; and a sound that Android shows but does not give
      return mapOf("error" to "unreadable")
    } finally {
      part.delete()
    }
  }
  private fun fileName(uri: Uri) = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: ""
  private fun toneName(uri: Uri): String = RingtoneManager.getRingtone(context, uri)?.getTitle(context) ?: ""

  private companion object {
    const val PICK_FILE = 7511
    const val PICK_TONE = 7512
    val LOCK = Any()
  }
}
