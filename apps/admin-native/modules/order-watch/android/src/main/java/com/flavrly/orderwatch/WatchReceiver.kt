package com.flavrly.orderwatch

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The buttons of the notifications, and the start after a reboot or an update of the app. */
class WatchReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      SILENCE -> WatchAlerts.silence(context, intent.getStringExtra("key"))
      STOP -> OrderWatchService.stop(context)
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
        val store = WatchStore(context)
        if (store.wanted && store.problem.isEmpty() && !OrderWatchService.start(context)) WatchAlerts.ended(context, "stopped")
      }
    }
  }

  companion object {
    const val SILENCE = "com.flavrly.orderwatch.SILENCE"
    const val STOP = "com.flavrly.orderwatch.STOP"
  }
}
