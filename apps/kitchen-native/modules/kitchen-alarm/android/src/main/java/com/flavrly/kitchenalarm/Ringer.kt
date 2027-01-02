package com.flavrly.kitchenalarm

import android.annotation.SuppressLint
import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.io.File
import java.util.Locale

/** Makes the noise. Everything here runs on the thread of `handler`. */
class Ringer(private val context: Context, private val handler: Handler, private val store: AlarmStore) {
  private val audio = context.getSystemService(AudioManager::class.java)
  private val volume = VolumeKeeper({ store.volume }, { store.volume = it })
  private val players = ArrayList<MediaPlayer>()
  private val boosts = ArrayList<LoudnessEnhancer>()
  /** Counts the rings, so that a late callback of the last one changes nothing. */
  private var turn = 0
  private var focus: AudioFocusRequest? = null

  /** The last ring could not play its sound / Android did not let the volume be raised. */
  @Volatile var soundFailed = false
    private set
  @Volatile var volumeRefused = false
    private set
  /** Null: not known yet. */
  @Volatile var canSpeak: Boolean? = null
    private set

  init { volume.recover(level())?.let { set(it) } }

  private fun level() = audio.getStreamVolume(AudioManager.STREAM_ALARM)
  private fun set(level: Int) = try { audio.setStreamVolume(AudioManager.STREAM_ALARM, level, 0) } catch (e: RuntimeException) { Log.w(TAG, "volume", e) }
  /** What the person has set, also while a ring has raised it. 0 to 1. */
  fun ownLevel() = (volume.old ?: level()).toFloat() / audio.getStreamMaxVolume(AudioManager.STREAM_ALARM).coerceAtLeast(1)

  /** `backup`: the sound could not be played, so something else must ring. */
  fun play(sound: String, percent: Int, gain: Float, extra: Boolean, vibration: String, settings: AlarmSettings, speech: String?, backup: () -> Unit, done: () -> Unit) {
    stopSound()
    val mine = ++turn
    Log.i(TAG, "ring: $sound at $percent%, vibration $vibration, ${if (extra) "extra" else settings.boost}")
    takeFocus()
    raise(percent)
    if (volumeRefused) backup()
    val boost = if (extra) "extra" else settings.boost
    if (vibration != "off") vibrate(vibration == "strong")
    if (settings.flashLight) flash(mine, 0)
    speech?.let { prepareSpeech(mine, it, settings.speechLang) }

    fun end() { if (mine == turn) { stopSound(); done() } }
    fun afterSound() {
      if (mine != turn) return
      if (speech == null) end() else speak(mine, 0, settings, boost, ::end)
    }
    start(mine, source(sound), gain, settings.output, boost, failed = {
      soundFailed = true
      start(mine, source(FALLBACK), gain, settings.output, boost, failed = {
        backup()
        handler.postDelayed({ afterSound() }, BACKUP_MS)
      }, done = ::afterSound)
    }, started = { soundFailed = false }, done = ::afterSound)
  }

  /** The sound, not the volume: the next ring comes soon. */
  fun stopSound() {
    turn++
    boosts.forEach { try { it.release() } catch (_: RuntimeException) {} }
    boosts.clear()
    players.forEach { try { it.release() } catch (_: RuntimeException) {} }
    players.clear()
    torch(false)
    vibrator()?.cancel()
  }

  /** Nothing rings any more, or not for a while: other apps may play on, and the old volume comes back. */
  fun release() {
    stopSound()
    volume.release(level())?.let { set(it) }
    if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else @Suppress("DEPRECATION") audio.abandonAudioFocus(null)
    focus = null
  }

  // ── Sound ─────────────────────────────────────────────────────────────────
  private fun source(sound: String): Uri =
    // Also when the copy is gone: then the start fails, the standard alarm rings, and the alarm check says so.
    if (OwnSounds.isOwn(sound)) Uri.fromFile(OwnSounds.file(context.filesDir, sound))
    else Uri.parse("android.resource://${context.packageName}/${rawOf(sound)}")

  private fun raise(percent: Int) {
    if (audio.isVolumeFixed) return
    val max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
    val target = ((max * percent + 99) / 100).coerceIn(1, max)
    volume.raise(level(), target)?.let { set(it) }
    // Android 17 ignores the call without an error when it thinks that the app may not make a sound now.
    volumeRefused = level() < target
  }

  /** One player, or two when the sound must come from two places: each is tied to its own. */
  private fun start(mine: Int, uri: Uri, gain: Float, output: String, boost: String, failed: () -> Unit, started: () -> Unit = {}, done: () -> Unit) {
    if (mine != turn) return
    val targets = targets(output)
    var over = false
    var began = 0L
    var length = 0
    // It sounds after all. When Android refused the volume, its own sound must go on beside this one.
    fun sounded() { started(); if (!volumeRefused) Notices.cancelBackup(context) }
    fun finish() { if (mine == turn && !over) { over = true; done() } }
    fun fail(why: String) {
      if (mine != turn || over) return
      over = true
      Log.w(TAG, "sound failed: $why")
      players.forEach { try { it.release() } catch (_: RuntimeException) {} }
      players.clear()
      failed()
    }
    try {
      targets.forEachIndexed { i, device ->
        val p = MediaPlayer()
        players += p
        p.setAudioAttributes(ALARM)
        p.setDataSource(context, uri)
        p.setVolume(gain, gain)
        // The first decides: the built-in speaker, whenever it takes part.
        if (i == 0) {
          p.setOnErrorListener { _, what, _ -> fail("error $what"); true }
          p.setOnCompletionListener {
            // Android ends a file that is damaged inside early, without an error.
            if (uri.scheme == "file" && OwnSounds.brokeOff(SystemClock.elapsedRealtime() - began, length)) fail("ended early")
            else { if (mine == turn && !over) sounded(); finish() }
          }
        } else p.setOnErrorListener { _, _, _ -> true }
        p.prepare()
        if (Build.VERSION.SDK_INT >= 28 && device != null) p.setPreferredDevice(device)
        boost(p, boost)
      }
      val first = players.first()
      length = first.duration.coerceIn(200, OWN_MS)
      began = SystemClock.elapsedRealtime()
      players.forEach { it.start() }
      // A player can also stand still without an error. On a slow tablet the first sound after a pause takes more than a second.
      handler.postDelayed({
        if (mine == turn && !over) {
          if (try { first.currentPosition > 0 || !first.isPlaying } catch (_: IllegalStateException) { false }) sounded() else fail("no progress")
        }
      }, STALLED_MS)
      // The end of a long own sound, and of a player that never says that it has ended.
      handler.postDelayed({ finish() }, if (first.duration > OWN_MS) OWN_MS.toLong() else length + STALLED_MS + 500)
    } catch (e: Exception) { // IOException, IllegalStateException, and what makers of devices add
      fail(e.javaClass.simpleName)
    }
  }

  private fun boost(p: MediaPlayer, boost: String) {
    val gain = when (boost) { "loud" -> 800; "extra" -> 1500; else -> return } // hundredths of a dB
    try { boosts += LoudnessEnhancer(p.audioSessionId).apply { setTargetGain(gain); enabled = true } }
    catch (_: RuntimeException) {} // this device has none: as loud as without
  }

  private fun outputs() = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
  /** Null: as Android wants it, which for an alarm includes the built-in speaker. */
  private fun targets(output: String): List<AudioDeviceInfo?> {
    val all = outputs()
    val speaker = all.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
    val other = all.firstOrNull { it.type in CONNECTED }
    return when {
      other == null || Build.VERSION.SDK_INT < 28 -> listOf(null)
      output == "connected" || speaker == null -> listOf(other)
      output == "speaker" -> listOf(speaker)
      else -> listOf(speaker, other)
    }
  }
  fun hasOutput() = outputs().any { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER || it.type in CONNECTED }

  /** Pauses music. An alarm rings also when Android refuses this, for example during a call. */
  private fun takeFocus() {
    if (Build.VERSION.SDK_INT >= 26) {
      if (focus != null) return
      focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(ALARM).setOnAudioFocusChangeListener({}, handler).build().also { audio.requestAudioFocus(it) }
    } else @Suppress("DEPRECATION") audio.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
  }

  // ── Vibration and light ───────────────────────────────────────────────────
  @Suppress("DEPRECATION") private fun vibrator() = (context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator)?.takeIf { it.hasVibrator() }
  fun canVibrate() = vibrator() != null
  @Suppress("DEPRECATION") private fun vibrate(strong: Boolean) {
    val times = if (strong) STRONG_BUZZ else BUZZ
    try {
      if (Build.VERSION.SDK_INT < 26) vibrator()?.vibrate(times, -1, ALARM)
      else vibrator()?.vibrate(if (strong) VibrationEffect.createWaveform(times, IntArray(times.size) { if (it % 2 == 0) 0 else 255 }, -1) else VibrationEffect.createWaveform(times, -1), ALARM)
    } catch (_: RuntimeException) {}
  }

  private val cameras = context.getSystemService(CameraManager::class.java)
  private val lamp by lazy {
    try { cameras.cameraIdList.firstOrNull { cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } } catch (_: Exception) { null }
  }
  private var lit = false
  private fun torch(on: Boolean) {
    if (on == lit) return
    lit = on
    try { lamp?.let { cameras.setTorchMode(it, on) } } catch (_: Exception) {} // the camera is in use
  }
  /** Twice a second at most: faster flashes can be dangerous for people with epilepsy. */
  private fun flash(mine: Int, n: Int) {
    if (mine != turn) return
    torch(n % 2 == 0)
    handler.postDelayed({ flash(mine, n + 1) }, 250)
  }

  // ── Speaking ──────────────────────────────────────────────────────────────
  // Into a file and not aloud: so it gets the same boost and speaker, and Android does not count it as another app.
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var said: File? = null
  private var wanted: Triple<Int, String, String>? = null

  /** Starts the voice before it is needed: that can take seconds. */
  fun warmUp(settings: AlarmSettings) {
    if (!settings.speakOrders && !settings.speakWaiting) return
    val voice = tts
    if (voice == null) {
      tts = try {
        TextToSpeech(context) { status -> handler.post {
          ttsReady = status == TextToSpeech.SUCCESS
          if (ttsReady) { check(settings.speechLang); wanted?.let { (turn, text, lang) -> prepareSpeech(turn, text, lang) } } else { canSpeak = false; tts = null }
        } }
      } catch (_: RuntimeException) { canSpeak = false; null }
    } else if (ttsReady) check(settings.speechLang)
  }
  private fun locale(lang: String): Locale = Locale.forLanguageTag("$lang-IN")
  private fun check(lang: String) { canSpeak = try { tts!!.isLanguageAvailable(locale(lang)) >= TextToSpeech.LANG_AVAILABLE } catch (_: RuntimeException) { false } }

  private fun prepareSpeech(mine: Int, text: String, lang: String) {
    said = null
    wanted = Triple(mine, text, lang)
    val voice = tts
    if (voice == null) { warmUp(AlarmSettings(speakOrders = true, speechLang = lang)); return }
    if (!ttsReady) return
    wanted = null
    try {
      if (voice.setLanguage(locale(lang)) < TextToSpeech.LANG_AVAILABLE) { canSpeak = false; return }
      canSpeak = true
      voice.setSpeechRate(0.9f)
      val file = File(context.cacheDir, "kitchen_speech_${mine % 2}.wav")
      voice.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(id: String?) {}
        override fun onDone(id: String?) { handler.post { if (id == turn.toString()) said = file } }
        @Deprecated("Deprecated in Java") override fun onError(id: String?) {}
      })
      if (voice.synthesizeToFile(text, null, file, mine.toString()) != TextToSpeech.SUCCESS) { ttsReady = false; tts = null; voice.shutdown() }
    } catch (e: RuntimeException) {
      Log.w(TAG, "speech: ${e.javaClass.simpleName}")
    }
  }

  /** Waits up to three seconds for the voice; the next ring is more important than the sentence. */
  private fun speak(mine: Int, waited: Int, settings: AlarmSettings, boost: String, end: () -> Unit) {
    if (mine != turn) return
    val file = said
    if (file == null) {
      if (waited >= 3_000 || canSpeak == false) end() else handler.postDelayed({ speak(mine, waited + 100, settings, boost, end) }, 100)
      return
    }
    said = null
    boosts.forEach { try { it.release() } catch (_: RuntimeException) {} }
    boosts.clear()
    players.forEach { try { it.release() } catch (_: RuntimeException) {} }
    players.clear()
    start(mine, Uri.fromFile(file), 1f, settings.output, boost, failed = end, done = end)
  }

  companion object {
    private const val TAG = "KitchenAlarm"
    private const val FALLBACK = "alarm"
    private const val BACKUP_MS = 6_000L
    private const val STALLED_MS = 2_500L
    const val OWN_MS = OwnSounds.MAX_SECONDS * 1_000
    private val BUZZ = longArrayOf(0, 700, 200, 700, 200, 700)
    private val STRONG_BUZZ = longArrayOf(0, 1_500, 100, 1_500, 100, 1_500)
    val ALARM: AudioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    @SuppressLint("InlinedApi") private val CONNECTED = setOf(
      AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_AUX_LINE, AudioDeviceInfo.TYPE_USB_DEVICE,
      AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_DOCK, AudioDeviceInfo.TYPE_HDMI,
    )

    private val RAW = mapOf(
      "classic" to R.raw.kitchen_classic, "bell" to R.raw.kitchen_bell, "chime" to R.raw.kitchen_chime, "beep" to R.raw.kitchen_beep, "alarm" to R.raw.kitchen_alarm,
      "doubleBell" to R.raw.kitchen_double_bell, "schoolBell" to R.raw.kitchen_school_bell, "siren" to R.raw.kitchen_siren, "buzzer" to R.raw.kitchen_buzzer,
      "horn" to R.raw.kitchen_horn, "marimba" to R.raw.kitchen_marimba, "phone" to R.raw.kitchen_phone, "whistle" to R.raw.kitchen_whistle, "arcade" to R.raw.kitchen_arcade,
      "gong" to R.raw.kitchen_gong, "sonar" to R.raw.kitchen_sonar, "cuckoo" to R.raw.kitchen_cuckoo, "trumpet" to R.raw.kitchen_trumpet, "knock" to R.raw.kitchen_knock,
      "falling" to R.raw.kitchen_falling,
    )
    private val NAMES = mapOf(
      "classic" to R.string.kitchenalarm_sound_classic, "bell" to R.string.kitchenalarm_sound_bell, "chime" to R.string.kitchenalarm_sound_chime,
      "beep" to R.string.kitchenalarm_sound_beep, "alarm" to R.string.kitchenalarm_sound_alarm, "doubleBell" to R.string.kitchenalarm_sound_double_bell,
      "schoolBell" to R.string.kitchenalarm_sound_school_bell, "siren" to R.string.kitchenalarm_sound_siren, "buzzer" to R.string.kitchenalarm_sound_buzzer,
      "horn" to R.string.kitchenalarm_sound_horn, "marimba" to R.string.kitchenalarm_sound_marimba, "phone" to R.string.kitchenalarm_sound_phone,
      "whistle" to R.string.kitchenalarm_sound_whistle, "arcade" to R.string.kitchenalarm_sound_arcade,
      "gong" to R.string.kitchenalarm_sound_gong, "sonar" to R.string.kitchenalarm_sound_sonar, "cuckoo" to R.string.kitchenalarm_sound_cuckoo,
      "trumpet" to R.string.kitchenalarm_sound_trumpet, "knock" to R.string.kitchenalarm_sound_knock, "falling" to R.string.kitchenalarm_sound_falling,
    )
    private fun rawOf(sound: String) = RAW[sound] ?: RAW.getValue("classic")
    /** `text`: a context in the language of the app. */
    fun list(text: Context) = AlarmSettings.BUILT_IN.map { mapOf("id" to it, "name" to text.getString(NAMES.getValue(it)), "seconds" to (seconds(text, Uri.parse("android.resource://${text.packageName}/${rawOf(it)}")) ?: 2.0)) }

    /** Opens the file as a ring does. Null when Android cannot play it, or when it is a film without sound. */
    fun playable(file: File): Int? = try {
      val p = MediaPlayer()
      try {
        p.setAudioAttributes(ALARM)
        p.setDataSource(file.path)
        p.prepare()
        val kinds = p.trackInfo.map { it.trackType }
        if (p.duration <= 0 || (MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_VIDEO in kinds && MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO !in kinds)) null else (p.duration + 999) / 1000
      } finally { p.release() }
    } catch (_: Exception) { null }

    /** Null when Android cannot play it. */
    fun seconds(context: Context, uri: Uri): Double? = try {
      val r = MediaMetadataRetriever()
      try { r.setDataSource(context, uri); r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull()?.takeIf { it > 0 }?.let { it / 1000 } } finally { r.release() }
    } catch (_: Exception) { null }
  }
}
