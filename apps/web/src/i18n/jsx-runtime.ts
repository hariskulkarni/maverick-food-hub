/**
 * The JSX runtime of the app (tsconfig `jsxImportSource`): React's own, after putting the text of the
 * element into the reader's language. See docs/TRANSLATIONS.md.
 */
import * as React from 'react/jsx-runtime';
import './t';

export type { JSX } from 'react/jsx-runtime';
export const Fragment = React.Fragment;

type Jsx = typeof React.jsx;
type Props = Record<string, unknown>;
const local = (type: unknown, props: unknown) =>
  globalThis.__flavrlyI18n ? globalThis.__flavrlyI18n.props(type, props as Props) : (props as Props);

export const jsx: Jsx = (type, props, key) => React.jsx(type, local(type, props), key);
export const jsxs: Jsx = (type, props, key) => React.jsxs(type, local(type, props), key);
