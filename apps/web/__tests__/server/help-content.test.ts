import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseHelpMarkdown } from '@/lib/help-markdown';
import { loadFixtures } from '@/server/help/fixtures';

describe('help starter articles', () => {
  const { articles } = loadFixtures();
  const slugs = new Set(articles.map((a) => a.slug));

  it('links only to articles that exist', () => {
    for (const a of articles) {
      for (const s of [...a.relatedSlugs, ...[...a.body.matchAll(/\(help:([^)]+)\)/g)].map((m) => m[1])]) expect(slugs.has(s), `${a.slug} links to ${s}`).toBe(true);
    }
  });

  it('shows pictures that exist, and none to riders, whose older apps cannot show them', () => {
    let n = 0;
    for (const a of articles) {
      for (const b of parseHelpMarkdown(a.body)) {
        if (b.type !== 'img') continue;
        n++;
        expect(a.audience, a.slug).not.toContain('RIDER');
        expect(b.src).toMatch(/^\/tutorials\/[a-z0-9-]+\.webp$/);
        expect(existsSync(`public${b.src}`), b.src).toBe(true);
        expect(statSync(`public${b.src}`).size, b.src).toBeLessThan(100_000);
      }
      expect(a.body, `${a.slug}: a picture that would show as text`).not.toMatch(/!\[[^\]]*\]\((?!\/)/);
    }
    expect(n).toBeGreaterThan(0);
  });

  it('never loads a picture from another site', () => {
    expect(parseHelpMarkdown('![x](https://x.test/a.png)').some((b) => b.type === 'img')).toBe(false);
    expect(parseHelpMarkdown('![x](//x.test/a.png)').some((b) => b.type === 'img')).toBe(false);
  });
});
