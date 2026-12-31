/** Takes the picture for "Report a bug" in the browser. Loaded on tap only: the library is large. */
import { domToBlob } from 'modern-screenshot';

/**
 * Painted over in the picture: passwords, one-time codes, card fields, embedded frames (payment pages,
 * documents), and anything marked data-bug-mask (keys, authenticator QR, bank and identity details).
 */
export const BUG_MASK = [
  '[data-bug-mask]', 'iframe', 'input[type="password"]', 'input[autocomplete="one-time-code"]',
  'input[autocomplete$="-password"]', 'input[autocomplete^="cc-"]',
].join(',');

const TIMEOUT_MS = 12_000;

/** Makes the library read this value from the element. The page itself is not changed; undone by `restore`. */
const pretend = (el: Element, name: 'src' | 'currentSrc' | 'poster', value: string) =>
  Object.defineProperty(el, name, { value, configurable: true });
const restore = (el: Element) => ['src', 'currentSrc', 'poster'].forEach((name) => Reflect.deleteProperty(el, name));

/**
 * The library downloads every video again to copy it. It uses the poster of a video without a source,
 * so each one gets the frame now on screen as its poster. False = nothing to show, leave the video out.
 */
function freezeVideo(video: HTMLVideoElement): boolean {
  let frame = video.poster;
  if (video.readyState >= 2 && video.videoWidth) {
    const canvas = document.createElement('canvas');
    canvas.width = video.offsetWidth;
    canvas.height = video.offsetHeight;
    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
    const [w, h] = [video.videoWidth * scale, video.videoHeight * scale];
    try {
      canvas.getContext('2d')!.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      frame = canvas.toDataURL('image/jpeg', 0.85);
    } catch { /* a video from another site cannot be copied: its poster is used */ }
  }
  pretend(video, 'src', '');
  pretend(video, 'currentSrc', '');
  if (frame) pretend(video, 'poster', frame);
  return !!frame;
}

/** What is on the screen now as a JPEG, or null when the browser cannot do it in time. */
export async function takePicture(): Promise<Blob | null> {
  const body = document.body;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const all = [...body.querySelectorAll<HTMLElement>('*')];
  const sticky: HTMLElement[] = [];
  const holdsFixed = new Set<Element>();
  for (const el of all) {
    const { position } = getComputedStyle(el);
    if (position !== 'fixed' && position !== 'sticky') continue;
    if (position === 'sticky') sticky.push(el);
    for (let p: Element | null = el; p && p !== body; p = p.parentElement) holdsFixed.add(p);
  }
  // The copy has no scrolling, so a stuck header needs the distance it has travelled.
  const stuckAt = sticky.map((el) => el.getBoundingClientRect().top);
  const inline = sticky.map((el) => el.style.position);
  sticky.forEach((el) => { el.style.position = 'static'; });
  const natural = sticky.map((el) => el.getBoundingClientRect().top);
  sticky.forEach((el, i) => {
    el.style.position = inline[i]!;
    el.setAttribute('data-bug-moved', String(Math.round(stuckAt[i]! - natural[i]!)));
  });

  const offScreen = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.bottom < -50 || r.top > height + 50 || r.right < -50 || r.left > width + 50;
  };
  const videos = [...body.querySelectorAll('video')];
  const noFrame = new Set<Node>(videos.filter((v) => !freezeVideo(v) || offScreen(v)));
  // Pictures further down load only on scrolling; the library would wait its whole time limit for them.
  const unloaded = [...body.querySelectorAll('img')].filter((img) => !img.complete);
  for (const img of unloaded) {
    pretend(img, 'src', '');
    pretend(img, 'currentSrc', '');
  }
  const picture = domToBlob(body, {
    width, height, type: 'image/jpeg', quality: 0.85, scale: Math.min(window.devicePixelRatio || 1, 1.5),
    backgroundColor: getComputedStyle(body).backgroundColor || '#fff',
    style: { marginTop: `${-window.scrollY}px`, height: `${body.offsetHeight}px` },
    timeout: 5000,
    features: { restoreScrollPosition: true },
    // The size of a block above or below the screen is kept and its contents are left out, which makes long pages quick.
    filter: (node) => {
      const parent = node.parentElement;
      if (node instanceof Element && node.hasAttribute('data-bug-ui')) return false;
      if (noFrame.has(node)) return false;
      if (!parent || parent === body) return true;
      if (parent.closest(BUG_MASK)) return false;
      return holdsFixed.has(node as Element) || !offScreen(parent);
    },
    onCloneEachNode: (copy) => {
      if (!(copy instanceof HTMLElement || copy instanceof SVGElement)) return;
      const moved = copy.getAttribute('data-bug-moved');
      if (moved && moved !== '0') {
        copy.style.setProperty('position', 'relative', 'important');
        copy.style.setProperty('top', `${moved}px`, 'important');
      }
      if (!copy.matches(BUG_MASK)) return;
      for (const a of ['value', 'placeholder', 'src', 'srcset', 'srcdoc']) copy.removeAttribute(a);
      copy.style.setProperty('background', '#8a8a8a', 'important');
      copy.style.setProperty('color', 'transparent', 'important');
    },
  });
  try {
    return await Promise.race([picture, new Promise<null>((done) => setTimeout(() => done(null), TIMEOUT_MS))]);
  } catch {
    return null;
  } finally {
    sticky.forEach((el) => el.removeAttribute('data-bug-moved'));
    [...videos, ...unloaded].forEach(restore);
  }
}

/** A picture the person chose, made smaller and stripped of its metadata. Null = not a picture this browser reads. */
export async function shrinkPicture(file: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / bitmap.width, 3200 / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  } catch {
    return null;
  }
}
