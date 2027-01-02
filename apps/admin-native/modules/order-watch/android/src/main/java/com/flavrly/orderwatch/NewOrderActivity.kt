package com.flavrly.orderwatch

import android.app.Activity
import android.app.KeyguardManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Over the lock screen while a new order rings. Anybody near the phone can read it, so it shows only number, amount and
 * number of items. Accepting needs the unlocked app.
 */
class NewOrderActivity : Activity() {
  private val refresh: () -> Unit = { runOnUiThread { draw() } }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT < 27) window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  override fun onStart() {
    super.onStart()
    WatchAlerts.onRingingChanged = refresh
    draw()
  }

  override fun onStop() {
    if (WatchAlerts.onRingingChanged === refresh) WatchAlerts.onRingingChanged = null
    super.onStop()
  }

  private fun draw() {
    val orders = WatchStore(this).ringing
    if (orders.isEmpty()) { finish(); return } // accepted elsewhere, or silenced
    val text = WatchAlerts.local(this)
    val list = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(24), dp(48), dp(24), dp(48))
      addView(line(if (orders.size == 1) text.getString(R.string.orderwatch_new_order) else text.resources.getQuantityString(R.plurals.orderwatch_new_orders, orders.size, orders.size), 22f, Color.rgb(255, 179, 192)))
      orders.forEach {
        addView(line(it.code.orEmpty(), if (orders.size == 1) 40f else 28f, Color.WHITE, bold = true))
        addView(line(WatchAlerts.summary(text, it), 22f, Color.WHITE))
      }
      addView(button(text.getString(R.string.orderwatch_open), Color.rgb(209, 26, 60)) { open(WatchAlerts.orderPath(orders)) })
      addView(button(text.getString(R.string.orderwatch_silence), Color.rgb(64, 64, 64)) { WatchAlerts.silence(this@NewOrderActivity) })
    }
    setContentView(ScrollView(this).apply { isFillViewport = true; setBackgroundColor(Color.BLACK); addView(list, MATCH_PARENT, WRAP_CONTENT) })
  }

  private fun open(path: String) {
    val go = {
      startActivity(WatchAlerts.appIntent(this, path, true))
      WatchAlerts.silence(this)
      finish()
    }
    val lock = getSystemService(KeyguardManager::class.java)
    if (Build.VERSION.SDK_INT < 26 || !lock.isKeyguardLocked) { go(); return }
    lock.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
      override fun onDismissSucceeded() = go()
    })
  }

  private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

  private fun line(value: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    setTextColor(color)
    gravity = Gravity.CENTER
    if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    setPadding(0, dp(6), 0, dp(6))
  }

  private fun button(label: String, color: Int, onClick: (View) -> Unit) = Button(this).apply {
    text = label
    isAllCaps = false
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
    setTextColor(Color.WHITE)
    background = GradientDrawable().apply { cornerRadius = dp(18).toFloat(); setColor(color) }
    minHeight = dp(64)
    setOnClickListener(onClick)
    layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(20) }
  }
}
