package com.flavrly.orderwatch

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** What the watch must still know after the app was closed or the phone restarted. No personal data and no cookie. */
class WatchStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("order_watch", Context.MODE_PRIVATE)

  var base by text("base", "")
  var userAgent by text("userAgent", "")
  var lang by text("lang", "en")
  var sound by text("sound", "alarm")
  /** Id of this phone on the server, when push is set up. */
  var device by text("device", "")
  /** Account that switched the alerts on. */
  var user by text("user", "")
  /** Why it does not run although it is switched on: "signin", "refused", or empty. */
  var problem by text("problem", "")
  /** `now` of the server's last answer. */
  var since by text("since", "")

  var wanted: Boolean
    get() = prefs.getBoolean("wanted", false)
    set(v) = prefs.edit { putBoolean("wanted", v) }
  var lastOk: Long
    get() = prefs.getLong("lastOk", 0)
    set(v) = prefs.edit { putLong("lastOk", v) }
  var off: Set<String>
    get() = prefs.getStringSet("off", null)?.toSet() ?: emptySet()
    set(v) = prefs.edit { putStringSet("off", v) }

  var seen: Map<String, Long>
    get() = JSONObject(prefs.getString("seen", null) ?: "{}").let { o -> o.keys().asSequence().associateWith { o.getLong(it) } }
    set(v) = prefs.edit { putString("seen", JSONObject(v).toString()) }
  /** Orders that ring now. */
  var ringing: List<WatchAlert>
    get() = parseAlerts(JSONArray(prefs.getString("ringing", null) ?: "[]"))
    set(v) = prefs.edit { putString("ringing", JSONArray(v.map(::toJson)).toString()) }

  /** Shows that a tap comes from the app's own notification. Random for each installation. */
  val tapKey: String
    get() = synchronized(WatchStore::class.java) {
      prefs.getString("tapKey", null) ?: UUID.randomUUID().toString().also { prefs.edit { putString("tapKey", it) } }
    }

  /** Another account, or nobody: nothing of the last one may ring or stay. */
  fun forget() = prefs.edit {
    listOf("wanted", "user", "problem", "since", "lastOk", "seen", "ringing", "device").forEach { remove(it) }
  }

  private fun text(key: String, default: String) = object : kotlin.properties.ReadWriteProperty<WatchStore, String> {
    override fun getValue(thisRef: WatchStore, property: kotlin.reflect.KProperty<*>) = thisRef.prefs.getString(key, default) ?: default
    override fun setValue(thisRef: WatchStore, property: kotlin.reflect.KProperty<*>, value: String) = thisRef.prefs.edit { putString(key, value) }
  }
}

fun parseAlerts(list: JSONArray): List<WatchAlert> = (0 until list.length()).map { i ->
  val o = list.getJSONObject(i)
  fun text(key: String) = if (o.isNull(key)) null else o.getString(key)
  fun whole(key: String) = if (o.isNull(key)) null else o.getInt(key)
  WatchAlert(
    key = o.getString("key"), kind = o.getString("kind"), path = o.getString("path"), code = text("code"),
    amount = if (o.isNull("amount")) null else o.getDouble("amount"), items = whole("items"), people = whole("people"),
    branch = text("branch"), at = text("at"), repeatSec = whole("repeatSec"),
  )
}

private fun toJson(a: WatchAlert) = JSONObject()
  .put("key", a.key).put("kind", a.kind).put("path", a.path).put("code", a.code).put("amount", a.amount)
  .put("items", a.items).put("people", a.people).put("branch", a.branch).put("at", a.at).put("repeatSec", a.repeatSec)
