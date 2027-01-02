/** Plays a kitchen sound on this phone, one at a time. */
import { useCallback, useEffect, useRef } from 'react';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { API_BASE } from '@/lib/api';
import { wavOf, type Tone } from '@/lib/kitchen';

function source(tone: Tone): string {
  if (tone === 'classic') return `${API_BASE}/sounds/kitchen.mp3`;
  const file = new File(Paths.cache, `kitchen-${tone}.wav`);
  if (!file.exists) { file.create(); file.write(wavOf(tone)); }
  return file.uri;
}
export function useTone() {
  const last = useRef<AudioPlayer | null>(null);
  useEffect(() => () => last.current?.remove(), []);
  return useCallback(async (tone: Tone, volume: number) => {
    last.current?.remove();
    last.current = null;
    await setAudioModeAsync({ playsInSilentMode: true });
    const player = createAudioPlayer(source(tone));
    last.current = player;
    player.volume = volume / 100;
    player.play();
  }, []);
}
