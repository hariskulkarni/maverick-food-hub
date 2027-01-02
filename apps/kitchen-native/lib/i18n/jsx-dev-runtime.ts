import * as React from 'react/jsx-dev-runtime';
import { localProps } from './index';

export const Fragment = React.Fragment;
export const jsxDEV = (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) =>
  (React as unknown as { jsxDEV: (...args: unknown[]) => unknown }).jsxDEV(type, localProps(type, props), ...rest);
