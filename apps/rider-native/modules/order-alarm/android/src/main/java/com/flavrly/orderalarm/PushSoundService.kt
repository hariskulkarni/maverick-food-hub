package com.flavrly.orderalarm

import android.content.Intent
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject

/**
 * Every push passes here first, also with the app closed or the phone locked. The server names one channel for all
 * orders; this puts in the channel with the sound the rider chose. Everything else stays with expo-notifications.
 */
class PushSoundService : ExpoFirebaseMessagingService() {
  override fun handleIntent(intent: Intent) {
    try {
      // Expo sends the data of a push as JSON under "body".
      val data = JSONObject(intent.getStringExtra("body") ?: "{}")
      if (data.has("kind")) {
        val channel = OrderAlarm.pushChannel(this, data.optString("kind"), data.optString("event"), data.optString("orderId").ifEmpty { null })
        intent.putExtra("gcm.n.android_channel_id", channel).putExtra("channelId", channel)
      }
    } catch (e: Exception) {
      android.util.Log.w("OrderAlarm", "push keeps its channel", e) // it is shown with Android's own sound
    }
    super.handleIntent(intent)
  }
}
