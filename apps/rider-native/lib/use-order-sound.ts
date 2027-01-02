/**
 * The sound of the pop-ups inside the open app. Android: sound, loudness and vibration the rider chose for new
 * orders, at alarm volume. Elsewhere a short ping. Never throws.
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
    try {
      if (alarm) alarm.play('new');
      else {
        Vibration.vibrate(BUZZ);
        ping ??= createAudioPlayer(require('../assets/sounds/new-order.mp3'));
        void ping.seekTo(0).catch(() => {});
        ping.play();
      }
    } catch {
      // Vibration only.
    }
    return () => {
      if (alarm) alarm.stop();
      else Vibration.cancel();
    };
  }, [id]);
}
