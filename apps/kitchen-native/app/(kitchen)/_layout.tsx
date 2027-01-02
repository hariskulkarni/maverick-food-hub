import { Stack } from 'expo-router';
import { Frame } from '@/components/shell/frame';
import { BoardProvider } from '@/lib/board';
import { useTheme } from '@/lib/theme';

export { ErrorBoundary } from '@/components/shell/gates';
/** The board lies below every other screen. */
export const unstable_settings = { initialRouteName: 'board' };

export default function KitchenLayout() {
  const { c } = useTheme();
  return (
    <BoardProvider>
      <Frame>
        <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: c.bg } }}>
          <Stack.Screen name="board" />
        </Stack>
      </Frame>
    </BoardProvider>
  );
}
