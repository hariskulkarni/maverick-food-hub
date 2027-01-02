package com.flavrly.orderalarm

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
 * Over the lock screen while an order for this rider rings. Anybody near the phone can read it, so it shows only the
 * order code. Accepting needs the unlocked app.
 */
class OrderAlarmActivity : Activity() {
  private val refresh: () -> Unit = { runOnUiThread { draw() } }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT < 27) window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  override fun onStart() {
    super.onStart()
    OrderAlarm.onChanged = refresh
    draw()
  }

  override fun onStop() {
    if (OrderAlarm.onChanged === refresh) OrderAlarm.onChanged = null
    super.onStop()
  }

  private fun draw() {
    val orders = OrderAlarm.ringing(this)
    if (orders.isEmpty()) { finish(); return } // accepted elsewhere, or silenced
    val text = OrderAlarm.local(this)
    val list = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(24), dp(48), dp(24), dp(48))
      addView(line(if (orders.size == 1) text.getString(R.string.orderalarm_assigned) else text.resources.getQuantityString(R.plurals.orderalarm_assigned_many, orders.size, orders.size), 22f, Color.rgb(255, 179, 192)))
      orders.forEach {
        addView(line(it.code, if (orders.size == 1) 40f else 28f, Color.WHITE, bold = true))
      }
      addView(button(text.getString(R.string.orderalarm_open), Color.rgb(209, 26, 60)) { open(OrderAlarm.path(orders)) })
      addView(button(text.getString(R.string.orderalarm_silence), Color.rgb(64, 64, 64)) { OrderAlarm.silence(this@OrderAlarmActivity) })
    }
    setContentView(ScrollView(this).apply { isFillViewport = true; setBackgroundColor(Color.BLACK); addView(list, MATCH_PARENT, WRAP_CONTENT) })
  }

  private fun open(path: String) {
    val go = {
      startActivity(OrderAlarm.appIntent(this, path))
      OrderAlarm.silence(this)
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
