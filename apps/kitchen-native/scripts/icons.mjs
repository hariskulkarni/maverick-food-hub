/**
 * Draws the pictures in assets/images: the Flavrly "F" on the kitchen's green, with a bell where the other apps have a dot.
 * After a change: node scripts/icons.mjs (sharp comes from apps/web).
 */
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp');
const out = (name) => fileURLToPath(new URL(`../assets/images/${name}.png`, import.meta.url));

const letter = (fill) => `<g fill="${fill}"><rect x="304" y="256" width="128" height="480" rx="64"/><rect x="304" y="256" width="336" height="128" rx="64"/><rect x="304" y="448" width="240" height="112" rx="56"/></g>`;
const bell = (fill) => `<g fill="${fill}"><path d="M632 548a92 92 0 0 1 92 92v58l28 36a14 14 0 0 1-11 22H523a14 14 0 0 1-11-22l28-36v-58a92 92 0 0 1 92-92z"/><rect x="616" y="516" width="32" height="56" rx="16"/><path d="M596 770h72a36 36 0 0 1-72 0z"/></g>`;
const ground = (w, h = w) => `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f8f86"/><stop offset=".6" stop-color="#0a6660"/><stop offset="1" stop-color="#043c39"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`;
const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${body}</svg>`);
const save = (name, body, size = 1024) => sharp(svg(body)).resize(size, size).png({ compressionLevel: 9 }).toFile(out(name));

const sign = letter('#fff') + bell('#c8f250');
await save('icon', ground(1024) + sign);
// Android cuts a circle out of the middle two thirds.
await save('android-icon-foreground', `<g transform="translate(512 512) scale(.9) translate(-528 -531)">${sign}</g>`);
await save('android-icon-monochrome', `<g transform="translate(512 512) scale(.9) translate(-528 -531)">${letter('#fff')}${bell('#fff')}</g>`);
await save('splash-icon', `<defs><clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath></defs><g clip-path="url(#c)">${ground(1024)}${sign}</g>`, 512);
