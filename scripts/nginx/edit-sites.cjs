/**
 * Adds the "being updated" page and HTTP/2 to the https blocks of flavrly.in and portal.flavrly.in in one
 * nginx file, and lets nginx take in the rider app file before the app gets it. Everything else, and what is there already, stays byte for byte. Used by server-ops.sh web-server-*.
 *
 *   node scripts/nginx/edit-sites.cjs NGINX_VERSION PAGE_FOLDER NAME < old > new     # the plan goes to stderr
 */
const SITES = ['flavrly.in', 'www.flavrly.in', 'portal.flavrly.in'];

/** nginx text as a tree of { args: [{ text, end }], start, end, children }. Throws on what it cannot read. */
function parse(src) {
  let i = 0;
  const block = (nested) => {
    const out = [];
    let args = [];
    let start = 0;
    for (;;) {
      while (/\s/.test(src[i] ?? '')) i++;
      const c = src[i];
      if (c === undefined || c === '}') {
        if (args.length || nested !== (c === '}')) throw new Error(`cannot read it near line ${lineOf(src, i)}`);
        return out;
      }
      if (c === '#') {
        while (i < src.length && src[i] !== '\n') i++;
      } else if (c === ';' || c === '{') {
        if (!args.length) throw new Error(`cannot read it near line ${lineOf(src, i)}`);
        i++;
        const node = { args, start, end: i, children: null };
        if (c === '{') {
          node.children = block(true);
          node.end = ++i;
        }
        out.push(node);
        args = [];
      } else {
        if (!args.length) start = i;
        let text = '';
        if (c === '"' || c === "'") {
          for (i++; src[i] !== c; i++) {
            if (src[i] === '\\') i++;
            if (i >= src.length) throw new Error('a quote is not closed');
            text += src[i];
          }
          i++;
        } else {
          while (i < src.length && !/[\s;{]/.test(src[i])) {
            if (src[i] === '\\') text += src[i++];
            else if (src[i] === '$' && src[i + 1] === '{') text += src[i++];
            text += src[i++] ?? '';
          }
        }
        args.push({ text, end: i });
      }
    }
  };
  return block(false);
}

const lineOf = (src, at) => src.slice(0, at).split('\n').length;
const name = (n) => n.args[0].text;
const words = (n) => n.args.slice(1).map((a) => a.text);
const atLeast = (version, wanted) => {
  const [a, b] = [version, wanted].map((v) => v.split('.').map(Number));
  for (let k = 0; k < 3; k++) if (a[k] !== b[k]) return a[k] > b[k];
  return true;
};

function edit(src, version, folder) {
  const inserts = []; // { at, text, cut: characters to take out there }
  const plan = [];
  const found = [];
  const visit = (nodes) => {
    for (const n of nodes) {
      if (name(n) === 'http' && n.children) visit(n.children);
      if (name(n) !== 'server' || !n.children) continue;
      const own = (k) => n.children.filter((c) => name(c) === k);
      const sites = own('server_name').flatMap(words).filter((s) => SITES.includes(s));
      const tls = own('listen').filter((l) => /(^|:)443$/.test(words(l)[0]) && words(l).includes('ssl'));
      if (!sites.length || !tls.length) continue;
      for (const s of sites) { found.push(s); plan.push(`  site ${s}: https block at line ${lineOf(src, n.start)}`); }

      const add = [];
      const pages = own('error_page').filter((e) => words(e).some((w) => w === '502' || w === '503'));
      if (pages.some((e) => words(e).at(-1) !== '/updating.html')) throw new Error(`line ${lineOf(src, pages[0].start)}: it has another page for 502 or 503 already`);
      const missing = ['502', '503'].filter((code) => !pages.some((e) => words(e).includes(code)));
      if (missing.length) add.push(`error_page ${missing.join(' ')} /updating.html;`);
      if (!own('location').some((l) => words(l).join('') === '=/updating.html')) {
        add.push('location = /updating.html {', '    internal;', `    root ${folder};`, '    add_header Cache-Control "no-store" always;', '}');
      }

      // Passed on as it comes in, a slow upload is cut off by Node after 5 minutes, and HTTP/2 makes it slow.
      const unbuffered = own('location').filter((l) => words(l).join('') === '=/api/platform/app-releases/upload')
        .flatMap((l) => l.children).filter((c) => name(c) === 'proxy_request_buffering' && words(c)[0] === 'off');
      for (const c of unbuffered) {
        inserts.push({ at: c.args[1].end - 3, text: 'on', cut: 3 });
        plan.push(`    line ${lineOf(src, c.start)}: proxy_request_buffering on, for the upload of the rider app`);
      }

      const plain = tls.filter((l) => !words(l).includes('http2'));
      const http2 = own('http2')[0];
      if (http2 && words(http2)[0] !== 'on') throw new Error(`line ${lineOf(src, http2.start)}: HTTP/2 is switched off there on purpose`);
      if (plain.length && !http2) {
        if (atLeast(version, '1.25.1')) add.unshift('http2 on;');
        else for (const l of plain) {
          inserts.push({ at: l.args.find((a) => a.text === 'ssl').end, text: ' http2' });
          plan.push(`    line ${lineOf(src, l.start)}: add http2 to "listen ... 443 ssl"`);
        }
      }

      if (add.length) {
        const after = own('server_name')[0];
        const indent = /(?:^|\n)([ \t]*)$/.exec(src.slice(0, after.start))?.[1] ?? '    ';
        const at = after.end + /^(?:[ \t]*#[^\n]*)?/.exec(src.slice(after.end))[0].length;
        const text = add.map((l) => `\n${indent}${l}`).join('');
        inserts.push({ at, text: /^[ \t]*(\r?\n|$)/.test(src.slice(at)) ? text : `${text}\n` });
        plan.push(`    after line ${lineOf(src, at)}:`, ...add.map((l) => `      + ${l}`));
      }
      if (!add.length && !unbuffered.length && (http2 || !plain.length)) plan.push('    nothing to change');
    }
  };
  visit(parse(src));
  let out = src;
  for (const x of inserts.sort((a, b) => b.at - a.at)) out = out.slice(0, x.at) + x.text + out.slice(x.at + (x.cut ?? 0));
  return { out, plan, found };
}

module.exports = { edit };

if (require.main === module) {
  const [version, folder, file] = process.argv.slice(2);
  try {
    if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('the nginx version is unknown');
    const { out, plan, found } = edit(require('node:fs').readFileSync(0, 'utf8'), version, folder);
    if (found.length) console.error([file, ...plan].join('\n'));
    process.stdout.write(out);
  } catch (e) {
    console.error(`ERROR: ${file}: ${e.message}`);
    process.exitCode = 1;
  }
}
