import { jsxDEV as reactJsxDEV } from 'react/jsx-dev-runtime';
import './t';

export type { JSX } from 'react/jsx-runtime';
export { Fragment } from 'react/jsx-runtime';

export const jsxDEV = (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) =>
  (reactJsxDEV as (...args: unknown[]) => unknown)(type, globalThis.__flavrlyI18n ? globalThis.__flavrlyI18n.props(type, props) : props, ...rest);
