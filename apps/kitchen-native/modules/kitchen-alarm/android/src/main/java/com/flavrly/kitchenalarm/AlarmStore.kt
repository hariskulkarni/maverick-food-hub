package com.flavrly.kitchenalarm

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject

/** Readable before the first unlock after a restart. Only the language, and only while somebody is signed in. */
fun beforeUnlock(context: Context): SharedPreferences = context.createDeviceProtectedStorageContext().getSharedPreferences("kitchen_alarm_locked", Context.MODE_PRIVATE)

/** What the alarm must still know after a kill or a restart of the tablet. No customer data, no cookie, no token. */
class AlarmStore(context: Context) {
  private val app = context.applicationContext
  private val prefs = app.getSharedPreferences("kitchen_alarm", Context.MODE_PRIVATE)

  /** Somebody is signed in, so it must run. */
  var wanted: Boolean
    get() = prefs.getBoolean("wanted", false)
    set(v) {
      prefs.edit { putBoolean("wanted", v) }
      beforeUnlock(app).edit { if (v) putString("lang", lang) else clear() }
    }
  var base: String
    get() = prefs.getString("base", "")!!
    set(v) = prefs.edit { putString("base", v) }
  var lang: String
    get() = prefs.getString("lang", "en")!!
    set(v) = prefs.edit { putString("lang", v) }
  var cursor: String
    get() = prefs.getString("cursor", "")!!
    set(v) = prefs.edit { putString("cursor", v) }
  /** Events that have rung: the server may send one twice. */
  var doneEvents: List<String>
    get() = prefs.getString("doneEvents", "")!!.split('\n').filter { it.isNotEmpty() }
    set(v) = prefs.edit { putString("doneEvents", v.joinToString("\n")) }
  var lastOk: Long
    get() = prefs.getLong("lastOk", 0)
    set(v) = prefs.edit { putLong("lastOk", v) }
  var askedBattery: Boolean
    get() = prefs.getBoolean("askedBattery", false)
    set(v) = prefs.edit { putBoolean("askedBattery", v) }
  /** The sounds chosen from this tablet. Until something is saved here, the one of version 1.0.0. */
  val ownSounds = OwnSounds(app.filesDir, {
    val saved = prefs.getString("ownSounds", null)
    if (saved != null) try { JSONArray(saved).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.map { OwnSound(it.getString("id"), it.getString("name"), it.getInt("seconds")) } } catch (_: org.json.JSONException) { emptyList() }
    else prefs.getString("ownSoundName", "")!!.takeIf { it.isNotEmpty() }?.let { listOf(OwnSound(OwnSounds.FIRST, it, prefs.getInt("ownSoundSeconds", 1))) } ?: emptyList()
  }) { all -> prefs.edit { putString("ownSounds", JSONArray(all.map { JSONObject(mapOf("id" to it.id, "name" to it.name, "seconds" to it.seconds)) }).toString()) } }
  var firstSeen: Map<String, Long>
    get() = json("firstSeen").let { o -> o.keys().asSequence().associateWith { o.getLong(it) } }
    set(v) = prefs.edit { putString("firstSeen", JSONObject(v).toString()) }
  /** Written at once: it is needed after a kill. */
  var volume: VolumeKeeper.Saved?
    get() = if (prefs.contains("volumeOld")) VolumeKeeper.Saved(prefs.getInt("volumeOld", 0), prefs.getInt("volumeSet", 0)) else null
    set(v) = prefs.edit(commit = true) {
      if (v == null) { remove("volumeOld"); remove("volumeSet") } else { putInt("volumeOld", v.old); putInt("volumeSet", v.set) }
    }

  /** Chosen on this tablet. */
  var own: AlarmSettings
    get() = AlarmSettings().change(toMap(json("settings")))
    set(v) = prefs.edit { putString("settings", JSONObject(v.toMap()).toString()) }
  /** `sounds` of the restaurant's kitchen settings. */
  var restaurant: JSONObject
    get() = json("restaurant")
    set(v) { if (v.toString() != prefs.getString("restaurant", "")) prefs.edit { putString("restaurant", v.toString()) } }
  val settings get() = own.withRestaurant(toMap(restaurant))

  /** After the sign-out. The choices of the tablet stay. */
  fun forget() {
    wanted = false
    prefs.edit { listOf("cursor", "doneEvents", "lastOk", "firstSeen", "restaurant").forEach { remove(it) } }
  }

  private fun json(key: String) = try { JSONObject(prefs.getString(key, null) ?: "{}") } catch (_: org.json.JSONException) { JSONObject() }
}

fun toMap(o: JSONObject): Map<String, Any?> = o.keys().asSequence().associateWith { plain(o.get(it)) }
private fun plain(v: Any): Any? = when (v) {
  JSONObject.NULL -> null
  is JSONObject -> toMap(v)
  is JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
  else -> v
}

/** The name by which the server knows a tablet of this app. */
fun userAgent(context: Context): String {
  val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0"
  return "FlavrlyKitchen/$version (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})".replace(Regex("[^\\x20-\\x7e]"), "")
}
