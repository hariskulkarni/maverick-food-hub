/**
 * The sound of the pop-ups inside the open app. Android: the alarm sound the rider chose, at alarm volume.
 * Elsewhere a short ping. Never throws.
 */
import { useEffect } from 'react';
import { Vibration } from 'react-native';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { alarm } from './order-watch';

const BUZZ = [0, 200, 100, 200, 100, 400];
let ping: AudioPlayer | null = null;

/** Plays once for each new `id`, and stops when the pop-up closes. */
export function useOrderSound(id: string | null) {
  useEffect(() => {
    if (!id) return;
    Vibration.vibrate(BUZZ);
    try {
      if (alarm) alarm.cue(true);
      else {
        ping ??= createAudioPlayer(require('../assets/sounds/new-order.mp3'));
        void ping.seekTo(0).catch(() => {});
        ping.play();
      }
    } catch {
      // Vibration only.
    }
    return () => {
      Vibration.cancel();
      try {
        alarm?.cue(false);
      } catch {
        // Nothing plays.
      }
    };
  }, [id]);
}
