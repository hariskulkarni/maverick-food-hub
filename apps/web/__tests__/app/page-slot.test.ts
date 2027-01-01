/** A page placed straight into an element of a layout redraws the whole document when it arrives late (error 418). */
import fs from 'node:fs';
import path from 'node:path';
import { Fragment } from 'react';
import { expect, it } from 'vitest';
import { PageSlot } from '@/components/page-slot';

it('the page sits in a fragment with a key', () => {
  expect(PageSlot({ children: 'x' })).toMatchObject({ type: Fragment, key: 'page' });
});

it('no layout puts the page straight into an element', () => {
  const src = path.resolve(__dirname, '../../src');
  const layouts = (fs.readdirSync(path.join(src, 'app'), { recursive: true }) as string[]).filter((f) => f.endsWith('layout.tsx')).map((f) => `app/${f}`);
  const bare = [...layouts, 'app/rider/_components/portal-shell.tsx', 'components/shell/admin-shell.tsx'].filter((f) =>
    /<(div|main|section|body)\b[^<]*>\s*\{children\}|\{children\}\s*<\/(div|main|section|body)>/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  expect(layouts.length).toBeGreaterThan(5);
  expect(bare).toEqual([]);
});
