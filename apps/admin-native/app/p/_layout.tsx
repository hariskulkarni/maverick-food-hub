import { Frame } from '@/components/shell/frame';
import { AreaStack } from '@/components/shell/stack';

export { ErrorBoundary } from '@/components/shell/gates';
export const unstable_settings = { initialRouteName: '(tabs)' };

export default function PlatformArea() {
  return <Frame><AreaStack /></Frame>;
}
