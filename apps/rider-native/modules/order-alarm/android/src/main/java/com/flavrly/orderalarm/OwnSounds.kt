package com.flavrly.orderalarm

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.nio.ByteOrder

/** Lets Android's own notification player read the copies, and nobody else. */
class SoundProvider : FileProvider(R.xml.orderalarm_sounds)

/** Copies of the sounds a rider chose from the phone. They stay in the private files of the app and are never sent. */
object OwnSounds {
  private const val MAX_BYTES = 10 * 1024 * 1024L
  private const val MAX_SECONDS = 30
  private const val DECODE_MS = 20_000L

  /** `code`: big, unreadable, broken or quiet. */
  class Refused(val code: String) : Exception(code)

  private fun dir(context: Context) = File(context.filesDir, "sounds").apply { mkdirs() }
  private fun file(context: Context, id: String, level: Int) = File(dir(context), "${id}_$level.wav")

  /** Reads the chosen sound once and keeps what it plays. Gives back the id of the copy. */
  fun add(context: Context, from: Uri): String {
    val copy = File.createTempFile("sound", null, context.cacheDir)
    try {
      fetch(context, from, copy)
      val (samples, rate) = try { decode(copy) } catch (_: Exception) { throw Refused("broken") }
      if (samples.size < rate / 20) throw Refused("broken")
      if (Wav.empty(samples)) throw Refused("quiet")
      val id = System.currentTimeMillis().toString(36)
      put(file(context, id, MAX_LEVEL), Wav.write(Wav.full(samples), rate))
      return id
    } finally {
      copy.delete()
    }
  }

  private fun fetch(context: Context, from: Uri, to: File) {
    try {
      (context.contentResolver.openInputStream(from) ?: throw Refused("unreadable")).use { input ->
        to.outputStream().use { out ->
          val part = ByteArray(64 * 1024)
          var size = 0L
          while (true) {
            val n = input.read(part)
            if (n < 0) break
            size += n
            if (size > MAX_BYTES) throw Refused("big")
            out.write(part, 0, n)
          }
        }
      }
    } catch (e: Refused) { throw e } catch (_: Exception) { throw Refused("unreadable") }
  }

  /** Whole or not at all: an alarm may ring while this writes. */
  private fun put(to: File, bytes: ByteArray) {
    val part = File(to.path + ".part")
    part.writeBytes(bytes)
    if (!part.renameTo(to)) throw IOException("rename")
  }

  /** The first 30 seconds as mono samples. */
  private fun decode(file: File): Pair<ShortArray, Int> {
    val source = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      source.setDataSource(file.path)
      val track = (0 until source.trackCount).first { source.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("audio/") }
      source.selectTrack(track)
      val format = source.getTrackFormat(track)
      codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).apply { configure(format, null, null, 0); start() }
      var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      var float = false
      var samples = ShortArray(rate * 4)
      var count = 0
      var fed = false
      val info = MediaCodec.BufferInfo()
      val until = System.currentTimeMillis() + DECODE_MS
      while (count < rate * MAX_SECONDS) {
        if (System.currentTimeMillis() > until) throw IOException("slow")
        if (!fed) codec.dequeueInputBuffer(10_000).takeIf { it >= 0 }?.let { i ->
          val n = source.readSampleData(codec.getInputBuffer(i)!!, 0)
          fed = n < 0
          codec.queueInputBuffer(i, 0, maxOf(n, 0), maxOf(source.sampleTime, 0), if (fed) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
          if (!fed) source.advance()
        }
        val o = codec.dequeueOutputBuffer(info, 10_000)
        if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) codec.outputFormat.let {
          rate = it.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          channels = it.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          float = it.containsKey(MediaFormat.KEY_PCM_ENCODING) && it.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
        }
        if (o < 0) continue
        val data = codec.getOutputBuffer(o)!!.order(ByteOrder.nativeOrder())
        data.position(info.offset).limit(info.offset + info.size)
        val frames = info.size / (if (float) 4 else 2) / channels
        if (count + frames > samples.size) samples = samples.copyOf(maxOf(samples.size * 2, count + frames))
        repeat(frames) {
          var sum = 0f
          repeat(channels) { sum += if (float) data.getFloat() * 32767 else data.getShort().toFloat() }
          samples[count++] = (sum / channels).toInt().coerceIn(-32768, 32767).toShort()
        }
        codec.releaseOutputBuffer(o, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
      return samples.copyOf(minOf(count, rate * MAX_SECONDS)) to rate
    } finally {
      codec?.release()
      source.release()
    }
  }

  /** The file for this loudness, or null when the copy is gone or damaged. */
  fun file(context: Context, c: Choice): File? = try {
    val id = c.own!!
    val loud = file(context, id, MAX_LEVEL)
    val wanted = file(context, id, c.level)
    if (!whole(wanted) && c.level < MAX_LEVEL && whole(loud)) put(wanted, Wav.quieter(loud.readBytes(), c.level))
    wanted.takeIf(::whole)
  } catch (_: Exception) { null }

  private fun whole(file: File) = file.isFile && Wav.whole(file.inputStream().use { s -> ByteArray(44).also { s.read(it) } }, file.length())

  fun uri(context: Context, file: File): Uri = FileProvider.getUriForFile(context, "${context.packageName}.ordersounds", file).also {
    try { context.grantUriPermission("com.android.systemui", it, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
  }

  /** Deletes the copies that no event uses. */
  fun tidy(context: Context, used: List<Choice>) {
    val keep = used.mapNotNull { c -> c.own?.let { listOf("${it}_${c.level}.wav", "${it}_${MAX_LEVEL}.wav") } }.flatten()
    dir(context).listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
  }
}
