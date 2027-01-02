package com.flavrly.orderwatch

import org.junit.Assert.assertEquals
import org.junit.Test

class WatchLogicTest {
  private val order = WatchAlert("order-1", "order", "/admin/orders/1")
  private val late = WatchAlert("late-1", "late", "/admin/orders/1", repeatSec = 120)
  private val booking = WatchAlert("booking-1", "booking", "/admin/reservations")
  private val feed = listOf(order, late, booking)

  @Test fun ringsOnceAndRepeatsOnlyWhatRepeats() {
    val first = WatchLogic.due(feed, emptyMap(), emptySet(), 1_000)
    assertEquals(feed, first)
    val seen = WatchLogic.remember(feed, emptyMap(), first, 1_000)
    assertEquals(emptyList<WatchAlert>(), WatchLogic.due(feed, seen, emptySet(), 60_000))
    assertEquals(listOf(late), WatchLogic.due(feed, seen, emptySet(), 121_000))
  }

  @Test fun aKindSwitchedOffIsSilentAndStaysSilentForOldOnes() {
    assertEquals(listOf(late, booking), WatchLogic.due(feed, emptyMap(), setOf("order"), 1_000))
    val seen = WatchLogic.remember(feed, emptyMap(), listOf(late, booking), 1_000)
    assertEquals(emptyList<WatchAlert>(), WatchLogic.due(listOf(order), seen, emptySet(), 2_000))
  }

  @Test fun forgetsAnAcceptedOrderButNotABooking() {
    val seen = mapOf("order-1" to 1_000L, "booking-1" to 1_000L)
    assertEquals(setOf("booking-1"), WatchLogic.remember(emptyList(), seen, emptyList(), 2_000).keys)
    assertEquals(emptySet<String>(), WatchLogic.remember(emptyList(), seen, emptyList(), 26 * 3_600_000L).keys)
  }

  @Test fun waitsLongerAfterEachFailureUpToTwoMinutes() {
    assertEquals(listOf(12_000L, 15_000L, 30_000L, 60_000L, 120_000L, 120_000L), (0..5).map(WatchLogic::delayMs))
  }
}
