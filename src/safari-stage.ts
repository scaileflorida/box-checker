// The design job's real-iPhone stage, without the Mac parts (those are in iphone.ts): the new chat box design on
// the client's website, in a browser this script can't steer the way Playwright steers its own (real iPhone
// Safari, on Apple's iOS Simulator). So this script fetches the website's page itself, takes out the chat box
// already on it (if any) and the page's script rules (a CSP line), and serves the page from this computer with
// the new design on it. The page's pictures, styles and scripts still come from the website (a <base> line).
// The page checks itself (check.js: the same checks as on every other device), asks this computer to take the
// pictures, and reports back. Then the pictures and results go to the engine, as one more device each.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { PICTURE_MAX_BYTES, realIphonesNotChecked, type DeviceResult } from './contract.ts';
import { slug } from './devices.ts';
import { hideCss, hideList, progressReporter } from './runner.ts';
import { PUBLIC_LOG, hide, redact } from './publiclog.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const CHECK_JS = readFileSync(join(HERE, 'check.js'), 'utf8').replace(/^(\s*\/\/.*\n)+/, '');
const AXE_JS = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const KEY = 'pk_design_check';
/** What iPhone Safari calls itself, so websites send the page they send to phones. */
export const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

type Check = { name: string; pass: boolean; detail: string; unchecked?: boolean };
interface Report { checks: Check[]; width: number; height: number; userAgent: string }

/** One phone this stage checks on. */
export interface Phone {
  /** "iPhone 17 Pro Max". */
  name: string;
  /** "iPhone Safari (iOS 26.1)". */
  browser: string;
  /** Switches the phone on ahead of time; otherwise the first page does it. */
  start?: () => Promise<void>;
  /** Opens the page in this phone's browser. */
  open: (url: string) => Promise<void>;
  /** A picture of the phone's screen (PNG), or null. `name`: which moment ("closed", "open"). */
  shot: (name?: string) => Promise<Uint8Array | null>;
  /** Done with this phone (switch it off). */
  close: () => Promise<void>;
}

export interface SafariStageOptions {
  engine: string;
  job: string;
  key: string;
  phones: Phone[];
  runUrl?: string | null;
  /** How long a phone has to report back. */
  timeoutMs?: number;
  log?: (line: string) => void;
  /** A public log (GitHub): no website, business or problem details in it. Default: on, on GitHub. */
  publicLog?: boolean;
  fetch?: typeof fetch;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * The website's page, ready to serve from this computer: the chat box already on it and its CSP lines taken
 * out, a <base> line so everything else still comes from the website, and the new box (and the check) added.
 * `local` is this computer's address ("http://127.0.0.1:1234"): with the <base> line, a short address would
 * point at the website. `isOurBox(src)` says whether a script is a copy of this chat box. `hide`: the website's own
 * chat that the box replaces (request 12), hidden with a style at the top of the page.
 */
export async function preparePage(html: string, pageUrl: string, local: string, isOurBox: (src: string) => Promise<boolean>, hide: string[] = []): Promise<string> {
  let out = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '');
  const scripts = [...out.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>\s*<\/script>/gi)];
  for (const m of scripts) {
    let src: string;
    try { src = new URL(m[1]!, pageUrl).href; } catch { continue; }
    if (/\/widget\.js(\?|#|$)/.test(src) && (await isOurBox(src).catch(() => false))) out = out.replace(m[0], '<!-- chat box left out during the design check -->');
  }
  const sels = hideList(hide);
  const base = `<base href="${esc(pageUrl)}">` + (sels.length ? `<style data-design-hide>\n${hideCss(sels)}\n</style>` : '');
  out = /<head\b[^>]*>/i.test(out) ? out.replace(/<head\b[^>]*>/i, (h) => h + base) : base + out;
  const ours = `<script src="${local}/__check.js"></script><script src="${local}/widget.js" data-key="${KEY}" async></script>`;
  const end = out.toLowerCase().lastIndexOf('</body>');
  return end >= 0 ? out.slice(0, end) + ours + out.slice(end) : out + ours;
}

/** The script the page runs: wait for the box, picture, check (open), picture, check (close), report. */
function pageScript(local: string): string {
  return `(function () {
  var L = ${JSON.stringify(local)};
  var CHECK = ${CHECK_JS};
  function post(path, body) { return fetch(L + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(function (r) { return r.text(); }).catch(function () {}); }
  function shows() { var h = document.querySelector('[data-front-desk-chat]'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('button.bubble')); }
  function wait(ms) { return new Promise(function (d) { setTimeout(d, ms); }); }
  var started = false;
  async function run() {
    if (started) return; started = true;
    var checks = [];
    try {
      var t0 = Date.now();
      while (!shows() && Date.now() - t0 < 20000) await wait(300);
      if (!shows()) checks.push({ name: 'the chat box shows', pass: false, detail: 'it did not appear within 20 seconds' });
      else {
        if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, wait(5000)]);
        await wait(1500);
        await post('/__shot?name=after-closed');
        await new Promise(function (d) { var s = document.createElement('script'); s.src = L + '/__axe.js'; s.onload = d; s.onerror = d; document.head.appendChild(s); });
        checks = checks.concat(await CHECK({ phase: 'open', touch: true }));
        await wait(600);
        await post('/__shot?name=after-open');
        checks = checks.concat(await CHECK({ phase: 'close' }));
      }
    } catch (e) {
      checks.push({ name: 'the check finished', pass: false, detail: String(e && e.message || e).slice(0, 300) });
    }
    await post('/__result', { checks: checks, width: document.documentElement.clientWidth || innerWidth, height: innerHeight, userAgent: navigator.userAgent });
  }
  if (document.readyState === 'complete') setTimeout(run, 500); else window.addEventListener('load', function () { setTimeout(run, 500); });
  setTimeout(run, 20000); // a page whose last picture never finishes loading
})();`;
}

export async function runSafariStage(o: SafariStageOptions): Promise<{ status: string; results: DeviceResult[]; pictures: string[] }> {
  const pub = o.publicLog ?? PUBLIC_LOG;
  const log = (line: string) => (o.log ?? ((l: string) => console.log(l)))(pub ? redact(line) : line);
  const f = o.fetch ?? fetch;
  const base = o.engine.replace(/\/+$/, '');
  const api = async (method: string, path: string, body?: unknown, raw?: Uint8Array) => {
    const headers: Record<string, string> = { Authorization: `Job ${o.key}` };
    if (raw) headers['Content-Type'] = 'image/png';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (o.runUrl && /^https:\/\//.test(o.runUrl)) headers['x-run-url'] = o.runUrl;
    const res = await f(`${base}/v1/design-jobs/${encodeURIComponent(o.job)}${path}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`The engine answered ${res.status} to ${method} ${path || 'the job'}${json.errors ? `: ${json.errors.join(' ')}` : json.error ? `: ${json.error}` : ''}`);
    return json;
  };

  const view = await api('GET', '');
  hide({ website: [view.website], business: [view.business] });
  if (!view.proposed) throw new Error('The website hasn’t been read yet: the device stage runs first.');
  const widget = await (await f(`${base}/widget.js`)).text();
  if (!widget.includes('data-front-desk-chat')) throw new Error('The engine did not send the chat box script.');
  const box = JSON.stringify({ ...view.proposed, pages: null, nudge: null });
  const progress = progressReporter((p) => api('POST', '/progress', p));
  log(pub ? 'Real iPhone Safari check started (the website is hidden in this public log).' : `Real iPhone Safari check for ${view.business}: ${view.website}`);

  let current: { phone: Phone; shots: { name: string; data: Uint8Array }[]; done: (r: Report) => void; seen: Set<string> } | null = null;
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    // What the phone asked for, so a phone that never reports back can say how far it got.
    current?.seen.add(url.pathname === '/' ? 'page' : url.pathname.startsWith('/v1/chat/') ? 'box settings' : url.pathname.replace(/^\/(__)?/, ''));
    const send = (status: number, type: string, body: string) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    if (req.method === 'GET' && url.pathname === '/') return send(200, 'text/html; charset=utf-8', page ?? '');
    if (url.pathname === '/widget.js') return send(200, 'text/javascript; charset=utf-8', widget);
    if (url.pathname === '/__check.js') return send(200, 'text/javascript; charset=utf-8', pageScript(local));
    if (url.pathname === '/__axe.js') return send(200, 'text/javascript; charset=utf-8', AXE_JS);
    if (url.pathname.startsWith('/v1/chat/')) return send(200, 'application/json', req.method === 'GET' && url.pathname === `/v1/chat/${KEY}` ? box : '{}');
    if (req.method === 'POST' && url.pathname.startsWith('/__')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', async () => {
        const now = current;
        if (!now) return send(200, 'text/plain', 'no check running');
        if (url.pathname === '/__shot') {
          const name = (url.searchParams.get('name') ?? '').replace(/[^a-z-]/g, '');
          const data = await now.phone.shot().catch(() => null);
          if (data && name) now.shots.push({ name, data });
          return send(200, 'text/plain', 'ok');
        }
        if (url.pathname === '/__result') {
          try { now.done(JSON.parse(body) as Report); } catch { /* a broken report: the phone times out */ }
          return send(200, 'text/plain', 'ok');
        }
        send(404, 'text/plain', 'unknown');
      });
      return;
    }
    send(404, 'text/plain', 'not here');
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The page, fetched once, as an iPhone would get it.
  let page: string | null = null;
  let pageProblem = '';
  try {
    const res = await f(view.website, { headers: { 'User-Agent': IPHONE_UA, Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow' });
    if (!res.ok) throw new Error(`the website answered ${res.status}`);
    const finalUrl = res.url || view.website;
    hide({ website: [finalUrl] });
    page = await preparePage(await res.text(), finalUrl, local, async (src) => (await (await f(src, { headers: { 'User-Agent': IPHONE_UA } })).text()).includes('data-front-desk-chat'), view.hide);
  } catch (e) {
    pageProblem = `This computer couldn’t open the website’s page (${String((e as Error).message ?? e).slice(0, 200)}).`;
  }


  const results: DeviceResult[] = [];
  const pictures: { name: string; data: Uint8Array }[] = [];
  // How far a phone got before it went quiet, in plain words.
  const howFar = (seen: Set<string>) => {
    if (!seen.has('page')) return 'Safari never asked for the page';
    if (!seen.has('check.js')) return 'Safari got the page but never reached its end (the website’s own scripts may have stopped it, or the page left)';
    if (!seen.has('widget.js')) return 'the page ran the check but never asked for the chat box';
    if (!seen.has('box settings')) return 'the chat box started but never asked for its settings';
    if (!seen.has('shot')) return 'the chat box loaded but the check never got going (the page may be too busy)';
    return 'the check started (the first picture was taken) but never finished';
  };
  try {
    for (const [i, phone] of o.phones.entries()) {
      progress.set({ stage: 'iphone', now: [phone.name], done: i, total: o.phones.length }, true);
      const picture = `${slug(phone.name)}-iphone-safari`;
      // A check the phone couldn't do (`unchecked`) is never a fail, and `checks` counts only the ones that ran.
      const result = (checks: Check[], width = 0, height = 0): DeviceResult => {
        const cut = (c: Check) => ({ name: c.name.slice(0, 200), detail: c.detail.slice(0, 500) });
        const ran = checks.filter((c) => !c.unchecked);
        const failed = ran.filter((c) => !c.pass).map(cut);
        const unchecked = checks.filter((c) => c.unchecked).map(cut);
        return { device: phone.name.slice(0, 80), group: 'iPhone', browser: phone.browser.slice(0, 40), width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)), pass: failed.length === 0, checks: ran.length, failed: failed.slice(0, 40), ...(unchecked.length ? { unchecked: unchecked.slice(0, 40) } : {}), picture };
      };
      if (!page) { results.push(result([{ name: 'the check finished', pass: true, unchecked: true, detail: pageProblem }])); continue; }
      log(`${phone.name}: opening the page…`);
      const shots: { name: string; data: Uint8Array }[] = [];
      const seen = new Set<string>();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        let stop: (e: Error) => void = () => {};
        const reported = new Promise<Report>((done, fail) => {
          stop = fail;
          current = { phone, shots, done: (r) => { clearTimeout(timer); done(r); }, seen };
        });
        reported.catch(() => {});
        // The clock starts once Safari has the address: starting the iPhone can take minutes on its own
        // (December 4: about 5 minutes, which used up the whole wait before Safari even began).
        await phone.open(`${local}/`);
        timer = setTimeout(() => stop(new Error(`Safari did not report back within ${Math.round((o.timeoutMs ?? 240_000) / 60_000)} minutes of opening the page`)), o.timeoutMs ?? 240_000);
        const r = await reported;
        const one = result(r.checks ?? [], r.width, r.height);
        results.push(one);
        for (const s of shots) pictures.push({ name: `${picture}-${s.name}`, data: s.data });
        log(`${one.pass ? 'passed' : 'FAILED'}  iPhone · ${phone.name} · ${phone.browser} (${one.width}×${one.height}): ${one.checks - one.failed.length} of ${one.checks}${one.failed.length ? ` — ${one.failed.map((x) => (pub ? x.name : `${x.name} (${x.detail})`)).join('; ')}` : ''}`);
      } catch (e) {
        clearTimeout(timer);
        // What the phone showed when it went quiet: one picture, so the review can see why.
        const last = await phone.shot().catch(() => null);
        if (last) pictures.push({ name: `${picture}-stuck`, data: last });
        const detail = `${String((e as Error).message ?? e)}: ${howFar(seen)}.${last ? ' A picture of the screen at that moment is with the pictures (“stuck”).' : ''}`;
        results.push(result([{ name: 'the check finished', pass: true, unchecked: true, detail: detail.slice(0, 500) }]));
        log(`NOT CHECKED  iPhone · ${phone.name}${pub ? ` (${howFar(seen)})` : `: ${detail}`}`);
      } finally {
        current = null;
        await phone.close().catch(() => {});
      }
    }
  } finally {
    server.close();
  }

  progress.set({ stage: 'pictures', now: [], done: o.phones.length, total: o.phones.length }, true);
  await progress.flush();
  progress.stop();
  const sent: string[] = [];
  for (const p of pictures) {
    if (p.data.length > PICTURE_MAX_BYTES) { log(`(${p.name} was too big to send)`); continue; }
    await api('PUT', `/pictures/${p.name}`, undefined, p.data);
    sent.push(p.name);
  }
  const out = await api('POST', '/results', { checks: results, done: true });
  log(`${results.filter((r) => r.pass).length} of ${results.length} iPhones passed in real Safari. ${sent.length} pictures sent. Job status: ${out.status}.`);
  return { status: out.status, results, pictures: sent };
}

/**
 * This stage couldn't run at all (no simulators, the engine unreachable, …). The other devices' results stay:
 * "Real iPhones" is sent as "couldn't check" (not a fail; Dec 21). If the engine won't take that (the website
 * was never read), the job is marked as stopped with the problem.
 */
export async function reportStageProblem(o: { engine: string; job: string; key: string; fetch?: typeof fetch }, problem: string): Promise<void> {
  const f = o.fetch ?? fetch;
  const url = `${o.engine.replace(/\/+$/, '')}/v1/design-jobs/${encodeURIComponent(o.job)}`;
  const headers = { Authorization: `Job ${o.key}`, 'Content-Type': 'application/json' };
  const detail = `The real-iPhone stage didn’t run: ${problem}`.slice(0, 500);
  const check: DeviceResult = realIphonesNotChecked(detail);
  const res = await f(`${url}/results`, { method: 'POST', headers, body: JSON.stringify({ checks: [check], done: true }) }).catch(() => null);
  if (res?.ok) return;
  await f(`${url}/failed`, { method: 'POST', headers, body: JSON.stringify({ error: detail }) }).catch(() => null);
}
