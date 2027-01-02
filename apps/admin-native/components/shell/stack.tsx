import { Stack } from 'expo-router';
import { useTheme } from '@/lib/theme';

export function AreaStack() {
  const { c } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
    </Stack>
  );
}
