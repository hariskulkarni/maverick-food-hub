package com.flavrly.orderwatch

import android.annotation.SuppressLint
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick settings: order alerts on and off. */
class OrderTileService : TileService() {
  override fun onStartListening() = draw()

  override fun onClick() {
    val store = WatchStore(this)
    if (store.wanted && store.problem.isEmpty()) {
      // Anybody can reach the tile of a locked phone; switching alerts off needs the owner.
      unlockAndRun { OrderWatchService.stop(this); draw() }
      return
    }
    if (store.user.isNotEmpty() && store.problem.isEmpty()) {
      store.wanted = true
      if (OrderWatchService.start(this)) { draw(); return }
      store.wanted = false
    }
    openApp()
  }

  private fun draw() {
    val store = WatchStore(this)
    qsTile?.apply {
      state = if (store.wanted && store.problem.isEmpty()) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
      label = WatchAlerts.local(this@OrderTileService).getString(R.string.orderwatch_tile)
      updateTile()
    }
  }

  @Suppress("DEPRECATION")
  @SuppressLint("StartActivityAndCollapseDeprecated")
  private fun openApp() {
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(WatchAlerts.openApp(this, "/alerts"))
    else startActivityAndCollapse(WatchAlerts.appIntent(this, "/alerts"))
  }
}
