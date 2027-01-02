import { requireOptionalNativeModule } from 'expo';
import type { Clock } from './lock-rules';

interface AppGuard {
  random(bytes: number): string;
  algorithm(): string;
  derive(secret: string, salt: string, rounds: number, algorithm: string): Promise<string>;
  clock(): Clock;
  setSecure(on: boolean): void;
  setCover(color: string | null): void;
  uncover(): void;
}
/** modules/app-guard. Null in a build without it: then there is no PIN, no pattern and no saved login. */
export const guard = requireOptionalNativeModule<AppGuard>('AppGuard');
export const clock = (): Clock => guard?.clock() ?? { elapsed: Date.now(), boot: 0 };
