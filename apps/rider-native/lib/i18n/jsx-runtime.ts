import * as React from 'react/jsx-runtime';
import { localProps } from './index';

export type { JSX } from 'react/jsx-runtime';
export const Fragment = React.Fragment;

type Jsx = typeof React.jsx;
type Props = Record<string, unknown>;
export const jsx: Jsx = (type, props, key) => React.jsx(type, localProps(type, props as Props), key);
export const jsxs: Jsx = (type, props, key) => React.jsxs(type, localProps(type, props as Props), key);
