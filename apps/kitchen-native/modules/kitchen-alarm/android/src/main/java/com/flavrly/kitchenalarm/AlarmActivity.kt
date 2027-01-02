package com.flavrly.kitchenalarm

import android.app.Activity
import android.app.KeyguardManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Over the lock screen while something rings. Everybody in the room can read it, so it has no name and no address.
 * Accepting needs the app, and the ring goes on until then.
 */
class AlarmActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private val changed: () -> Unit = { main.post { draw() } }
  private var drawn = ""
  private var scroll: ScrollView? = null
  private var bright = false
  /** Once a second: see Ringer.flash. */
  private val flash = object : Runnable {
    override fun run() {
      bright = Engine.flashScreen && Engine.page.ringing && !bright
      scroll?.setBackgroundColor(if (bright) Color.rgb(176, 16, 48) else Color.BLACK)
      main.postDelayed(this, 500)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    Engine.init(this)
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT < 27) window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  override fun onStart() {
    super.onStart()
    Engine.onPage = changed
    drawn = ""
    draw()
    main.post(flash)
  }

  override fun onStop() {
    if (Engine.onPage === changed) Engine.onPage = null
    main.removeCallbacks(flash)
    super.onStop()
  }

  private fun draw() {
    val page = Engine.page
    val kind = page.kind
    if (kind == null) { finish(); return } // answered on some device, or quiet
    val now = "$kind ${page.number} ${page.orders.map { "${it.number} ${it.minutes}" }}"
    if (now == drawn) return
    drawn = now
    val text = Notices.local(this)
    val one = page.orders.size == 1
    val list = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(24), dp(40), dp(24), dp(40))
      addView(line(Notices.title(text, kind, page.orders.size.coerceAtLeast(1)), 34f, Color.rgb(255, 179, 192), true))
      Notices.body(text, kind)?.let { addView(line(it, 26f, Color.WHITE)) }
      page.number?.let { addView(line(Notices.short(it), 72f, Color.WHITE, true)) }
      page.orders.forEach {
        addView(line(it.number, if (one) 72f else 44f, Color.WHITE, true))
        addView(line(listOf(Notices.type(text, it.type), Notices.items(text, it.items), text.resources.getQuantityString(R.plurals.kitchenalarm_waiting_minutes, it.minutes, it.minutes), it.branch)
          .filter { part -> part.isNotEmpty() }.joinToString(" · "), if (one) 30f else 24f, Color.WHITE))
      }
      addView(button(text.getString(R.string.kitchenalarm_open), Color.rgb(209, 26, 60)) { open() })
      addView(button(text.getString(R.string.kitchenalarm_quiet), Color.rgb(64, 64, 64)) { Engine.quiet(60_000) })
    }
    val view = ScrollView(this).apply { isFillViewport = true; fitsSystemWindows = true; setBackgroundColor(Color.BLACK); addView(list, MATCH_PARENT, WRAP_CONTENT) }
    scroll = view
    setContentView(view)
  }

  private fun open() {
    val go = { startActivity(Notices.appIntent(this)); finish() }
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
    if (bold) setTypeface(typeface, Typeface.BOLD)
    setPadding(0, dp(6), 0, dp(6))
  }

  private fun button(label: String, color: Int, onClick: () -> Unit) = Button(this).apply {
    text = label
    isAllCaps = false
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
    setTextColor(Color.WHITE)
    background = GradientDrawable().apply { cornerRadius = dp(20).toFloat(); setColor(color) }
    minHeight = dp(96)
    setOnClickListener { onClick() }
    layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(20) }
  }
}
