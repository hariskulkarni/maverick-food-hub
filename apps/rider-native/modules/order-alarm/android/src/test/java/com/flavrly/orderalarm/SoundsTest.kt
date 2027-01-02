package com.flavrly.orderalarm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SoundsTest {
  @Test fun `a new order is never silent and never too quiet`() {
    val c = Event.NEW.valid(Choice("silent", 1, 0))
    assertEquals("alarm", c.sound)
    assertEquals(3, c.level)
    assertEquals("silent", Event.MESSAGES.valid(Choice("silent", 1, 0)).sound)
    assertEquals(1, Event.CANCELLED.valid(Choice("horn", -4, 9)).level)
  }

  @Test fun `an unknown or tampered sound becomes the standard one`() {
    assertEquals("falling", Event.CANCELLED.valid(Choice("nothing", 5, 1)).sound)
    assertEquals("alarm", Event.NEW.valid(Choice("own:../x", 5, 1)).sound)
    assertEquals("own:k3", Event.NEW.valid(Choice("own:k3", 5, 1)).sound)
  }

  @Test fun `a choice survives saving, and damage gives nothing`() {
    val c = Choice("own:k3", 4, 1, "My song.mp3")
    assertEquals(c, Choice.read(c.save()))
    assertNull(Choice.read("bell"))
    assertNull(Choice.read("bell\nx\n1\n"))
    assertEquals("a b", Event.NEW.valid(c.copy(name = "a\nb")).name)
  }

  @Test fun `the sound of version 1 4 0 keeps its channel, and every other choice gets its own`() {
    assertEquals("orders_bell", Event.NEW.channel(Event.NEW.standard.copy(sound = "bell")))
    val all = Event.entries.flatMap { e -> (Event.BUILT_IN + "silent" + "own:k3").flatMap { s -> (1..5).flatMap { l -> (0..2).map { v -> e.channel(Choice(s, l, v)) } } } }
    assertEquals(all.size, all.toSet().size)
  }

  @Test fun `a cancelled order does not sound like a new one`() {
    assertNotEquals(Event.NEW.standard.sound, Event.CANCELLED.standard.sound)
  }

  @Test fun `each push has its event, also from an older server`() {
    assertEquals(Event.NEW, Event.ofPush("assigned", ""))
    assertEquals(Event.NEW, Event.ofPush("assigned", null))
    assertEquals(Event.CANCELLED, Event.ofPush("assigned", "cancelled"))
    assertEquals(Event.CHANGED, Event.ofPush("assigned", "reassigned"))
    assertEquals(Event.NEW, Event.ofPush("order:new", null))
    assertEquals(Event.NEW, Event.ofPush("batch:invitation", null))
    assertEquals(Event.MESSAGES, Event.ofPush("ticket", null))
  }

  @Test fun `the same order sounds once within two minutes`() {
    val s = Sounded(ms = 1000)
    assertTrue(s.first("a", 0))
    assertFalse(s.first("a", 900))
    assertTrue(s.first("b", 900))
    assertTrue(s.first("a", 1100))
  }

  @Test fun `own sounds are quieter by level and a damaged copy is noticed`() {
    val loud = Wav.write(shortArrayOf(0, 10000, -10000, 32767), 44100)
    val head = loud.copyOf(44)
    assertTrue(Wav.whole(head, loud.size.toLong()))
    assertFalse(Wav.whole(head, loud.size - 2L))
    assertFalse(Wav.whole(ByteArray(44), loud.size.toLong()))
    assertFalse(Wav.whole(ByteArray(0), 0))
    val three = Wav.quieter(loud, 3)
    assertTrue(Wav.whole(three.copyOf(44), three.size.toLong()))
    assertEquals(3162, (three[46].toInt() and 255) or (three[47].toInt() shl 8)) // -10 dB
    assertEquals(listOf<Short>(0, 16383, -32767), Wav.full(shortArrayOf(0, 2000, -4000)).toList())
    assertEquals(listOf<Short>(-32767), Wav.full(shortArrayOf(Short.MIN_VALUE)).toList())
    assertTrue(Wav.empty(shortArrayOf(0, 100, -200)))
    assertFalse(Wav.empty(shortArrayOf(0, 5000)))
  }
}
