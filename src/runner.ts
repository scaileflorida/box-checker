// The design job's runner (the custom design add-on, stage 3): matches the chat box to a client's website
// and checks it on every kind of device, in real browsers (Playwright: Chromium, WebKit = Safari's engine,
// Firefox). Runs on GitHub's machines (the public box-checker repository's check-box.yml), or by hand
// (run.ts). Steps:
//   1. Asks the engine for the job (the website, and the box as it is now), with the job's one-time key.
//   2. Opens the website on a computer-sized and a phone-sized screen and reads its look (signals.js).
//   3. Sends that to the engine, which answers with the matching settings and the box drawn with them.
//      With the Claude designer (claude.ts; the owners' plan token is set): Claude makes the design from pictures
//      of the website, then judges it on the 5 main devices, chat closed and open (at most 3 rounds). On a fix
//      try, Claude sees the earlier design on the devices that failed and fixes it. The engine checks every
//      answer; a failed call keeps the rules design.
//   4. On each device (devices.ts), puts the new box on the website and checks it (check.js); takes pictures.
//   5. Sends the pictures and every device's checks. The engine emails the platform team a review link
//      (or puts the design live by itself when the business has auto-ship on and every device passed).
// The box is put on the website inside the test browser only: nothing on the website changes, the chat box
// already on it (if any) is left out, and the box talks to a pretend engine (nothing reaches the real one,
// so no "box is live" emails and no conversations).
// On GitHub the log is public: the website and business name are hidden (publiclog.ts) and pictures go to the
// engine only.
import { readFileSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PICTURES_PER_JOB, PICTURE_MAX_BYTES, type DesignSignals, type DeviceResult, type RunnerProgress } from './contract.ts';
import { PUBLIC_LOG, hide, redact } from './publiclog.ts';
import { declineCheck } from './decline.ts';
import type { Designer, DesignerCall, DesignerPicture, SkillBundle } from './claude.ts';
import { MOTION_JS, motionChecks, type Motion } from './motion.ts';
import { BROWSER_LABEL, DEVICES, READ_ON, contextOptions, deviceLabel, slug, type BrowserName, type Device } from './devices.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const HERE = fileURLToPath(new URL('.', import.meta.url));
const SIGNALS_JS = readFileSync(join(HERE, 'signals.js'), 'utf8').replace(/^(\s*\/\/.*\n)+/, '');
const CHECK_JS = readFileSync(join(HERE, 'check.js'), 'utf8').replace(/^(\s*\/\/.*\n)+/, '');
const AXE_JS = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** The pretend engine the box talks to during the check (never a real address: ".invalid" can't exist). */
const FAKE_HOST = 'chat-box.design-check.invalid';
const FAKE = `https://${FAKE_HOST}`;
const KEY = 'pk_design_check';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const BOX_SHOWS = `(() => { const h = document.querySelector('[data-front-desk-chat]'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('button.bubble')); })()`;
/** True when none of the page's animations is still running (endless ones, like a spinner, don't count). */
const CALM = `(() => !document.getAnimations || document.getAnimations().every((a) => { if (a.playState !== 'running') return true; const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !!t && t.iterations === Infinity; }))()`;
/** A short example chat in the open box (visitor, assistant, visitor), starters hidden: the pictures Claude judges show both message colours. */
const SAMPLE_CHAT = `(() => {
  const h = document.querySelector('[data-front-desk-chat]'); const r = h && h.shadowRoot; const log = r && r.querySelector('.log');
  if (!log) return false;
  const st = r.querySelector('.starters'); if (st) st.remove();
  const add = (role, text) => { const d = document.createElement('div'); d.className = 'm ' + role; d.textContent = text; log.appendChild(d); };
  add('customer', 'Hi! Do you have time this week?');
  add('assistant', 'Yes, we have openings on Thursday and Friday. Would you like me to book one for you?');
  add('customer', 'Friday morning, please.');
  log.scrollTop = log.scrollHeight;
  return true;
})()`;
/** Judge rounds in all (the skill's contract, step 4; the engine refuses a fourth). */
const JUDGE_ROUNDS = 3;
const OPEN_BUBBLE = `(() => { const h = document.querySelector('[data-front-desk-chat]'); const b = h && h.shadowRoot && h.shadowRoot.querySelector('button.bubble'); if (b) b.click(); return !!b; })()`;
const INJECT = `(function () {
  if (window.top !== window) return;
  var add = function () {
    if (document.querySelector('script[data-design-check]')) return;
    var s = document.createElement('script');
    s.src = ${JSON.stringify(`${FAKE}/widget.js`)}; s.async = true;
    s.setAttribute('data-key', ${JSON.stringify(KEY)}); s.setAttribute('data-design-check', '');
    // The same marks the dashboard's line carries (the engine's consent.ts CONSENT_MARKS), so cookie tools let it run.
    s.setAttribute('data-cookieconsent', 'ignore'); s.setAttribute('data-ot-ignore', ''); s.setAttribute('data-uc-allowed', 'true');
    s.setAttribute('data-categories', 'essential'); s.setAttribute('data-cmp-ab', '1');
    (document.body || document.documentElement).appendChild(s);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();`;

/**
 * The website's own chat that the box replaces (request 12): its CSS selectors, checked again here (the engine
 * checks them when they're saved): no braces, semicolons, "<", "@", backslashes or comments, quotes in pairs, at
 * most 10. Anything else is left out, so a selector can't add other rules or close a style tag.
 */
export function hideList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter((x) => x.length > 0 && x.length <= 200 && !/[{};<@\\\n\r]|\/\*/.test(x) && x.split('"').length % 2 === 1 && x.split("'").length % 2 === 1)
    .slice(0, 10);
}
/** The style that hides them: one rule per selector, each on its own line (a broken one drops only itself). */
export const hideCss = (sels: string[]) => sels.map((x) => `${x} { display: none !important; }`).join('\n');
/** Put on every page before the website's own scripts run: the style, as soon as the page has a root element. */
export const hideScript = (sels: string[]) => `(function () {
  var s = ${JSON.stringify(sels)}, css = '';
  for (var i = 0; i < s.length; i++) { try { document.querySelector(s[i]); css += s[i] + ' { display: none !important; }\\n'; } catch (e) {} }
  if (!css) return;
  var add = function () {
    if (document.querySelector('style[data-design-hide]')) return;
    var st = document.createElement('style'); st.setAttribute('data-design-hide', ''); st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  };
  if (document.documentElement) add();
  else new MutationObserver(function (m, o) { if (document.documentElement) { o.disconnect(); add(); } }).observe(document, { childList: true });
  document.addEventListener('DOMContentLoaded', add);
})();`;

/**
 * A page error that is the chat box's own (counted by "no errors from the chat box"), or null. The box's code is in
 * the stack (it is loaded from the pretend address); the website's own errors never count. Playwright's Safari
 * engine also reports Safari's "Fetch API cannot load <address> due to access control checks." as a page error:
 * for the pretend address that only means the robot's pretend engine didn't answer one request (seen on an iPad and
 * an iPhone, December 5; the box shrugs it off and asks again). A message that names a cross-site reason ("… is
 * not allowed by Access-Control-…") still counts: the live engine would refuse that request too.
 */
export function boxError(err: Error): string | null {
  const stack = String(err.stack ?? '');
  if (!stack.includes(FAKE_HOST)) return null;
  const msg = String(err.message);
  const fake = FAKE.replace(/[.]/g, '\\.');
  if (new RegExp(`^(Fetch API|XMLHttpRequest) cannot load ${fake}/\\S* due to access control checks\\.?$`).test(msg)) return null;
  return msg.slice(0, 200);
}

export interface RunnerOptions {
  /** The engine's address, e.g. https://engine.example. */
  engine: string;
  job: string;
  /** The job's one-time key (from the dispatch, or "Get a key" for a by-hand run). */
  key: string;
  /** The Playwright module. */
  pw: Any;
  devices?: Device[];
  /** A link to this run (GitHub's run page), shown on the review page. https only. */
  runUrl?: string | null;
  /** False when another stage (real iPhone Safari on a Mac) reports after this one. */
  done?: boolean;
  /** Devices checked at the same time. */
  concurrency?: number;
  /** Also keep the pictures and results here (a by-hand run, or GitHub's run download). */
  saveDir?: string;
  log?: (line: string) => void;
  /**
   * The Claude designer (run.ts makes it when the owners' plan token is set): given the skill the engine hands
   * over with the job, it runs one `claude -p` call at a time. Without it: the rules design, as before.
   */
  designer?: (skill: SkillBundle) => Designer;
  /** A public log (GitHub): no website, business, colours, fonts or problem details in it. Default: on, on GitHub. */
  publicLog?: boolean;
  fetch?: typeof fetch;
}

export interface RunnerOutcome {
  status: string;
  website: string;
  signals: DesignSignals;
  why: string[];
  changes: string[];
  results: DeviceResult[];
  pictures: string[];
  notes: string[];
  /** The job stopped before the devices (the Claude designer): "couldnt-finish" (no design), or "wait" (the plan's usage limit; the engine starts it again after the reset). Otherwise null. */
  stopped: 'wait' | 'couldnt-finish' | null;
}

interface Shot { name: string; data: Uint8Array }
/** One check. `unchecked`: the robot couldn't do it (never a failure, owner December 19: no false fails). */
type Check = { name: string; pass: boolean; detail: string; unchecked?: boolean };

export async function runDesignJob(o: RunnerOptions): Promise<RunnerOutcome> {
  const pub = o.publicLog ?? PUBLIC_LOG;
  const log = (line: string) => (o.log ?? ((l: string) => console.log(l)))(pub ? redact(line) : line);
  const f = o.fetch ?? fetch;
  const base = o.engine.replace(/\/+$/, '');
  const api = async (method: string, path: string, body?: unknown, raw?: Uint8Array): Promise<Any> => {
    const headers: Record<string, string> = { Authorization: `Job ${o.key}` };
    if (raw) headers['Content-Type'] = 'image/png';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (o.runUrl && /^https:\/\//.test(o.runUrl)) headers['x-run-url'] = o.runUrl;
    const res = await f(`${base}/v1/design-jobs/${encodeURIComponent(o.job)}${path}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as Any;
    if (!res.ok) throw new Error(`The engine answered ${res.status} to ${method} ${path || 'the job'}${json.errors ? `: ${json.errors.join(' ')}` : json.error ? `: ${json.error}` : ''}`);
    return json;
  };

  const view = await api('GET', '');
  const website: string = view.website;
  // The website's own chat, hidden in every reading, picture and check (the selectors are never logged).
  const hidden = hideList(view.hide);
  const progress = progressReporter((p) => api('POST', '/progress', p));
  hide({ website: [website], business: [view.business] });
  log(pub ? 'Design job started (the website is hidden in this public log).' : `Design job for ${view.business}: ${website}`);
  if (hidden.length) log('The website’s own chat is hidden in every reading and picture (the chat box replaces it).');
  const notes: string[] = [];
  const launched = new Map<BrowserName, Promise<Any | null>>();
  const browser = (name: BrowserName) => {
    if (!launched.has(name)) {
      launched.set(name, o.pw[name].launch().catch((e: Error) => {
        notes.push(`${BROWSER_LABEL[name]} isn't installed on this machine (${String(e.message).split('\n')[0]!.slice(0, 120)}).`);
        return null;
      }));
    }
    return launched.get(name)!;
  };
  // A browser that stops loading pages (it happens on GitHub's machines after a while) gets replaced: a device
  // that failed is tried again in a fresh browser, and if that works, the fresh one is used from then on.
  const retired: Promise<Any | null>[] = [];
  const freshBrowser = (name: BrowserName) => o.pw[name].launch().catch(() => null) as Promise<Any | null>;

  try {
    const widget = await (await f(`${base}/widget.js`)).text();
    if (!widget.includes('data-front-desk-chat')) throw new Error('The engine did not send the chat box script.');

    // A page of the website as one device, with the chat box already on it left out, and (with `box`) the
    // box being checked put on it, talking to the pretend engine.
    const openPage = async (b: Any, name: BrowserName, device: Parameters<typeof contextOptions>[1], box: Any | null, motion: 'reduce' | 'no-preference' = 'reduce') => {
      // "Reduce motion": websites that honour it skip their intro animations, so pictures aren't caught mid-way (blurred).
      const ctx = await b.newContext({ ...contextOptions(o.pw, device, name), bypassCSP: true, serviceWorkers: 'block', reducedMotion: motion });
      await ctx.route((url: URL) => url.hostname === FAKE_HOST || /\/widget\.js$/.test(url.pathname) || url.href.startsWith(`${base}/v1/chat/`), async (route: Any) => {
        const url = new URL(route.request().url());
        if (url.hostname === FAKE_HOST) {
          if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
          if (url.pathname === '/widget.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: widget });
          if (url.pathname === `/v1/chat/${KEY}` && box) return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ...box, pages: null, nudge: null }) });
          return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '{}' });
        }
        if (url.href.startsWith(`${base}/v1/chat/`)) return route.abort();
        // Someone's widget.js: through, unless it's a copy of this chat box.
        try {
          const res = await route.fetch();
          const body = await res.text();
          if (body.includes('data-front-desk-chat')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* left out during the design check */' });
          return route.fulfill({ response: res, body });
        } catch {
          return route.continue().catch(() => {});
        }
      });
      if (hidden.length) await ctx.addInitScript({ content: hideScript(hidden) });
      if (box) await ctx.addInitScript({ content: INJECT });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (err: Error) => { const e = boxError(err); if (e) errors.push(e); });
      await page.goto(website, { waitUntil: 'load', timeout: 45_000 });
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      return { ctx, page, errors };
    };
    const shot = async (page: Any): Promise<Uint8Array> => new Uint8Array(await page.screenshot({ type: 'png', scale: 'css', animations: 'disabled', caret: 'hide', timeout: 20_000 }));
    // Calm before a picture: fonts loaded, and the page's own animations finished (at most 3 seconds; endless ones don't count).
    const settle = async (page: Any) => {
      await page.evaluate('document.fonts ? document.fonts.ready.then(() => true) : true').catch(() => {});
      await page.waitForFunction(CALM, undefined, { timeout: 3_000, polling: 200 }).catch(() => {});
      await page.waitForTimeout(500);
    };

    // One device for Claude: the box drawn on the website, chat closed, then open with the example chat, and the
    // device's checks. Its first browser, or Chromium when that one isn't on this machine.
    const preview = async (d: Device, box: Any, kind: 'judge' | 'failed', note?: string) => {
      let b = await browser(d.browsers[0]!);
      let used: BrowserName = d.browsers[0]!;
      let label = BROWSER_LABEL[used];
      if (!b) { b = await browser('chromium'); used = 'chromium'; label = `Chromium (no ${BROWSER_LABEL[d.browsers[0]!]} here)`; }
      const opts = contextOptions(o.pw, d, used);
      const vp = opts.viewport as { width: number; height: number };
      const pic = `${slug(d.name)}-${slug(BROWSER_LABEL[used])}`;
      const meta = { device: deviceLabel(d), group: d.group, browser: label, width: vp.width, height: vp.height, ...(note ? { note } : {}) };
      const failed: { name: string; detail: string }[] = [];
      const unchecked: { name: string; detail: string }[] = [];
      const pictures: DesignerPicture[] = [];
      let count = 0;
      const add = (checks: Check[]) => {
        for (const c of checks) {
          if (c.unchecked) unchecked.push({ name: c.name, detail: c.detail });
          else { count++; if (!c.pass) failed.push({ name: c.name, detail: c.detail }); }
        }
      };
      try {
        const { ctx, page, errors } = await openPage(b, used, d, box);
        try {
          if (!(await page.waitForFunction(BOX_SHOWS, undefined, { timeout: 15_000 }).then(() => true, () => false))) add([{ name: 'the chat box shows on the page', pass: false, detail: 'no chat bubble after 15 seconds' }]);
          else {
            await settle(page);
            pictures.push({ file: `${pic}-after-closed.png`, data: await shot(page), kind: kind === 'failed' ? 'failed' : 'closed', ...meta });
            await page.addScriptTag({ content: AXE_JS }).catch(() => {});
            add((await page.evaluate(`(${CHECK_JS})(${JSON.stringify({ phase: 'open', touch: !!opts.hasTouch })})`)) as Check[]);
            await page.evaluate(SAMPLE_CHAT).catch(() => false);
            await settle(page);
            pictures.push({ file: `${pic}-after-open.png`, data: await shot(page), kind: kind === 'failed' ? 'failed' : 'open', ...meta });
            add((await page.evaluate(`(${CHECK_JS})({ "phase": "close" })`)) as Check[]);
            add(await declineCheck(page, CHECK_JS, BOX_SHOWS));
            add([{ name: 'no errors from the chat box', pass: errors.length === 0, detail: errors.join(' | ') || 'none' }]);
          }
        } finally {
          await ctx.close();
        }
      } catch (e) {
        // The robot stopped (the website, the browser): nothing was measured, so it's "couldn't check", not a fail.
        unchecked.push({ name: 'the check finished', detail: String((e as Error).message ?? e).split('\n')[0]!.slice(0, 400) });
      }
      const result: DeviceResult = { ...meta, pass: failed.length === 0, checks: count, failed: failed.slice(0, 40), ...(unchecked.length ? { unchecked: unchecked.slice(0, 40) } : {}), picture: pic };
      delete (result as Any).note;
      return { pictures, result };
    };
    const previewAll = async (list: { d: Device; note?: string }[], box: Any, kind: 'judge' | 'failed') => {
      const out: Awaited<ReturnType<typeof preview>>[] = [];
      const queue = [...list];
      await Promise.all(Array.from({ length: Math.max(1, Math.min(o.concurrency ?? 3, 3)) }, async () => {
        for (let t = queue.shift(); t; t = queue.shift()) out.push(await preview(t.d, box, kind, t.note));
      }));
      const seen = new Set<string>();
      return {
        pictures: out.flatMap((x) => x.pictures).filter((p) => !seen.has(p.file) && seen.add(p.file)),
        results: out.map((x) => x.result),
      };
    };

    // The Claude designer's part (contract steps 2-4, or step 6 on a fix try). Claude only (owner, December 4): a
    // failed call is asked once more (not after the plan's usage limit). A first design that still fails stops the
    // job ("Claude couldn't finish"); after the limit, the job waits and the engine starts it again once it resets.
    // A failed judge call keeps Claude's last design; a failed fix keeps the design as it was. Either way it's checked.
    type Design = { box: Any; why: string[]; changes: string[] };
    type Stop = { kind: 'wait' | 'couldnt-finish'; retryAt: string | null };
    const designWithClaude = async (proposal: Any, start: Design): Promise<{ design: Design; stop?: Stop }> => {
      let design = start;
      let designer: Designer | null = null;
      let designed = false;
      const mode = proposal.designer.mode as 'design' | 'fix';
      const say = (r: Any) => {
        if (r.box) design = { box: r.box, why: r.why, changes: r.changes };
        return r;
      };
      // One call; a failed one is asked once more, unless the plan's usage limit stopped it.
      const ask = async (input: Record<string, unknown>, pictures: DesignerPicture[], what: string): Promise<DesignerCall> => {
        const c = await designer!.call(input, pictures);
        if (!c.failure || c.limit) return c;
        log(`Claude designer: ${what} didn’t work (${c.seconds} s); asking once more.`);
        const again = await designer!.call(input, pictures);
        return { ...again, seconds: c.seconds + again.seconds };
      };
      // The engine's answer to one call: Claude's answer, or why the call failed (the reason goes to the engine only).
      const send = (body: Record<string, unknown>, c: { answer?: unknown; failure?: string; limit?: DesignerCall['limit'] }) =>
        api('POST', '/designer', { ...body, ...(c.failure !== undefined || c.answer === undefined ? { failure: c.failure ?? 'no answer', ...(c.limit ? { limit: c.limit } : {}) } : { answer: c.answer }) });
      const told = (what: string, c: { seconds: number }, r: Any) => {
        if (r.used) return log(`Claude designer: ${what}, ${r.verdict} (${c.seconds} s).`);
        const then = r.stop === 'wait' ? 'the Claude plan’s usage limit, so the job waits for it to reset and the engine starts it again then'
          : r.stop === 'couldnt-finish' ? 'the job stops: “Claude couldn’t finish”'
          : mode === 'fix' ? 'the design stays as it was and every device is checked again'
          : 'its last design stays';
        log(`Claude designer: ${what} didn’t work (${c.seconds} s); ${then}${pub ? ' (the reason is on the review page)' : `: ${r.reason}`}.`);
      };
      const ended = (r: Any): { design: Design; stop?: Stop } => (r.stop ? { design, stop: { kind: r.stop, retryAt: r.retryAt ?? null } } : { design });
      try {
        const skill = (await api('GET', '/skill')) as SkillBundle;
        designer = o.designer!(skill);
        const all = o.devices ?? DEVICES;
        if (mode === 'fix') {
          // A fix try: the earlier design on the devices that failed (a real iPhone is drawn at its size here).
          const list: { d: Device; note?: string }[] = [];
          for (const f of (proposal.earlier?.devices ?? []) as { device: string; browser: string }[]) {
            const d = all.find((x) => deviceLabel(x) === f.device) ?? DEVICES.find((x) => deviceLabel(x) === f.device);
            if (d && !list.some((l) => l.d === d)) list.push({ d, note: /^(Chromium|WebKit|Firefox)/.test(f.browser) ? undefined : `failed in ${f.browser}; drawn here in ${BROWSER_LABEL[d.browsers[0]!]}` });
          }
          progress.set({ stage: 'designer', now: ['Claude: fixing what failed'], done: 0, total: tasks.length }, true);
          const drawn = proposal.earlier?.box ? await previewAll(list, proposal.earlier.box, 'failed') : { pictures: [], results: [] };
          const c = await ask(proposal.designer, drawn.pictures, 'the fix');
          const r = say(await send({ mode: 'fix' }, c));
          told('the fix', c, r);
          return ended(r);
        }
        // A first try: Claude's design from pictures of the website, then up to 3 rounds of judging it on the main devices.
        progress.set({ stage: 'designer', now: ['Claude: first design'], done: 0, total: tasks.length }, true);
        const first = await ask(proposal.designer, sitePictures, 'the first design');
        let r = say(await send({ mode: 'design' }, first));
        told('the first design', first, r);
        if (!r.used) return ended(r);
        designed = true;
        const leads = all.filter((d) => d.lead).map((d) => ({ d }));
        for (let round = 1; round <= JUDGE_ROUNDS && leads.length; round++) {
          progress.set({ stage: 'designer', now: [`Claude: checking its design (round ${round} of ${JUDGE_ROUNDS})`], done: 0, total: tasks.length }, true);
          const drawn = await previewAll(leads, r.box, 'judge');
          const c = await ask({ ...r.judge, round, checks: drawn.results }, drawn.pictures, `judging, round ${round}`);
          const next = say(await send({ mode: 'judge', round }, c));
          told(`judging, round ${round}`, c, next);
          if (!next.used || next.verdict !== 'adjusted') break;
          r = next;
        }
        return { design };
      } catch (e) {
        // The public log gets no details (an engine error can quote the design); a run by hand does. The engine gets them.
        const why = String((e as Error).message ?? e).split('\n')[0]!.slice(0, 300);
        if (mode === 'design' && !designed) {
          // No design yet: Claude couldn't finish (if the engine can't be told either, the job stops as any failed run).
          const r = await send({ mode: 'design' }, { failure: `the designer step stopped (${why})` });
          told('the designer step', { seconds: 0 }, r);
          return ended(r);
        }
        notes.push(`The Claude designer stopped${pub ? '' : ` (${why.slice(0, 160)})`}; ${mode === 'fix' ? 'the design stays as it was and' : 'Claude’s last design'} is checked.`);
        return { design };
      } finally {
        designer?.close();
      }
    };

    // 2-3. Read the website, get the matching design.
    const tasks = (o.devices ?? DEVICES).flatMap((d) => d.browsers.map((bn) => ({ d, bn })));
    progress.set({ stage: 'website', now: [], done: 0, total: tasks.length }, true);
    const chromium = await browser('chromium');
    if (!chromium) throw new Error('Chromium is needed to read the website, and it isn’t installed on this machine.');
    // With the Claude designer: pictures of the website alone (laptop, laptop one screen down, phone), taken as it's read.
    const sitePictures: DesignerPicture[] = [];
    const read = async (device: string | (typeof READ_ON)['phone'], picture?: 'laptop' | 'phone') => {
      const { ctx, page } = await openPage(chromium, 'chromium', device, null);
      try {
        await page.waitForTimeout(800);
        if (picture && o.designer) {
          try {
            const vp = (page.viewportSize() as { width: number; height: number } | null) ?? { width: 0, height: 0 };
            const meta = { kind: 'site' as const, device: picture === 'laptop' ? 'Laptop' : 'Phone', group: picture === 'laptop' ? 'Laptop' : 'Android', browser: 'Chromium', width: vp.width, height: vp.height };
            await settle(page);
            sitePictures.push({ file: `site-${picture}.png`, data: await shot(page), ...meta, note: 'the first screen' });
            if (picture === 'laptop') {
              await page.evaluate('window.scrollTo(0, window.innerHeight)');
              await settle(page);
              sitePictures.push({ file: 'site-laptop-scrolled.png', data: await shot(page), ...meta, note: 'one screen down' });
              await page.evaluate('window.scrollTo(0, 0)');
              await page.waitForTimeout(200);
            }
          } catch (e) {
            notes.push(`A picture of the website for Claude wasn’t taken${pub ? '' : ` (${String((e as Error).message ?? e).split('\n')[0]!.slice(0, 120)})`}.`);
          }
        }
        return (await page.evaluate(SIGNALS_JS)) as Any;
      } finally {
        await ctx.close();
      }
    };
    const computers: Any[] = [];
    for (const [i, device] of READ_ON.computer.entries()) computers.push(await read(device, i === 0 ? 'laptop' : undefined));
    const tablets: Any[] = [];
    for (const device of READ_ON.tablet) tablets.push(await read(device));
    const computer = computers[0];
    const phone = await read(READ_ON.phone, 'phone');
    const wide = [...computers, ...tablets];
    hide({ website: [computer.url, phone.url, ...wide.map((w) => w.url)] }); // where the website sent the browser, if elsewhere
    const colours = siteColours(computer, phone);
    const signals: DesignSignals = {
      url: computer.url, title: computer.title, background: computer.background, text: computer.text, brand: colours.brand, brandFrom: colours.brandFrom,
      candidates: colours.candidates, buttonRadius: computer.buttonRadius, font: computer.font, ...groupFacts(computers, tablets), surface: computer.surface ?? null, said: computer.said ?? [],
      phone: { blocked: phone.blocked, bottomBar: phone.bottomBar, otherChat: phone.otherChat || wide.some((w) => w.otherChat) },
    };
    log(pub ? 'Read the website.' : `Read the website: background ${signals.background ?? '?'}, brand ${signals.brand ?? '?'} (${signals.brandFrom ?? 'not found'}), buttons ${signals.buttonRadius ?? '?'}px, font ${signals.font?.family ?? '?'}${signals.font?.web ? ' (web font)' : ''}.`);
    // With the Claude designer, the engine makes no rules design: Claude makes it (owner, December 4).
    const proposal = await api('POST', o.designer ? '/signals?designer=claude' : '/signals', signals);
    // The design that gets checked: the rules design (no Claude designer), or Claude's.
    let design: Design = { box: proposal.box, why: proposal.why, changes: proposal.changes };
    if (o.designer && proposal.designer) {
      const r = await designWithClaude(proposal, design);
      design = r.design;
      if (r.stop) {
        // The engine has stopped this run's key: nothing more is sent, and the run's later stages skip the job.
        progress.stop();
        for (const n of notes) log(`Note: ${n}`);
        log(r.stop.kind === 'wait' ? `Job waits for the Claude plan’s usage limit to reset; the engine starts it again after ${r.stop.retryAt ?? 'that'}.` : 'Job status: failed (Claude couldn’t finish; nothing changed on the website).');
        return { status: r.stop.kind === 'wait' ? 'queued' : 'failed', website, signals, why: [], changes: [], results: [], pictures: [], notes, stopped: r.stop.kind };
      }
    }
    if (pub) log(`New design ready (${design.changes.length} change${design.changes.length === 1 ? '' : 's'}; the details are on the review page).`);
    else {
      log(`New design: ${design.changes.length ? design.changes.join(', ') : 'no changes'}.`);
      for (const w of design.why) log(`  - ${w}`);
    }

    // 4. Every device.
    const shots: Shot[] = [];
    const results: DeviceResult[] = [];
    const active = new Set<string>();
    let handled = 0; // checked, or skipped because that browser isn't on this machine
    const tell = (now = false) => progress.set({ stage: 'devices', now: [...active].slice(0, 8), done: handled, total: tasks.length }, now);
    tell(true);
    const checkOne = async ({ d, bn }: { d: Device; bn: BrowserName }) => {
      let b = await browser(bn);
      let label = BROWSER_LABEL[bn];
      let used: BrowserName = bn;
      if (!b && bn === 'webkit' && !d.browsers.includes('chromium')) {
        b = await browser('chromium');
        label = 'Chromium (no WebKit here)';
        used = 'chromium';
      }
      if (!b) { handled++; tell(); return; } // Firefox missing: Chromium already checks that screen.
      const opts = contextOptions(o.pw, d, used);
      const vp = opts.viewport as { width: number; height: number };
      const pic = `${slug(d.name)}-${slug(BROWSER_LABEL[used])}`;
      const lead = d.lead && d.browsers[0] === bn;
      const doing = `${d.name} · ${label}`.slice(0, 80);
      active.add(doing);
      tell();
      // One try on this device, in browser `b`: its checks, its problems and its pictures. `box` is the new design,
      // or (with `pictures` off) the box as it is now, to tell a new problem from one the box already had.
      const attempt = async (b: Any, box: Any = design.box, pictures = true) => {
        const failed: { name: string; detail: string }[] = [];
        const unchecked: { name: string; detail: string }[] = [];
        const mine: Shot[] = [];
        let beforeNote = '';
        let count = 0;
        const add = (checks: Check[]) => {
          for (const c of checks) {
            if (c.unchecked) unchecked.push({ name: c.name, detail: c.detail });
            else { count++; if (!c.pass) failed.push({ name: c.name, detail: c.detail }); }
          }
        };
        const snap = async (name: string, page: Any) => { if (pictures) mine.push({ name, data: await shot(page) }); };
        try {
          const { ctx, page, errors } = await openPage(b, used, d, box);
          try {
            const shown = await page.waitForFunction(BOX_SHOWS, undefined, { timeout: 15_000 }).then(() => true, () => false);
            if (!shown) add([{ name: 'the chat box shows on the page', pass: false, detail: 'no chat bubble after 15 seconds' }]);
            else {
              await settle(page);
              await snap(`${pic}-after-closed`, page);
              await page.addScriptTag({ content: AXE_JS }).catch(() => {});
              add((await page.evaluate(`(${CHECK_JS})(${JSON.stringify({ phase: 'open', touch: !!opts.hasTouch })})`)) as Check[]);
              await settle(page);
              await snap(`${pic}-after-open`, page);
              add((await page.evaluate(`(${CHECK_JS})({ "phase": "close" })`)) as Check[]);
              add(await declineCheck(page, CHECK_JS, BOX_SHOWS));
              add([{ name: 'no errors from the chat box', pass: errors.length === 0, detail: errors.join(' | ') || 'none' }]);
            }
          } finally {
            await ctx.close();
          }
          // The one visit with normal motion (every other one asks for less): on the main computer, the chat still opens
          // with its animation and the Home banner moves. A stumble here (a slow website) is no fail: nothing measured.
          if (lead && used === 'chromium' && !opts.hasTouch && vp.width > 1024) {
            const alive = await openPage(b, used, d, box, 'no-preference').catch(() => null);
            if (alive) {
              try {
                if (await alive.page.waitForFunction(BOX_SHOWS, undefined, { timeout: 15_000 }).then(() => true, () => false)) add(motionChecks((await alive.page.evaluate(MOTION_JS)) as Motion));
              } catch { /* not measured */ } finally {
                await alive.ctx.close().catch(() => {});
              }
            }
          }
          if (pictures && lead && !failed.length) {
            // The box as it is now, for the "before" pictures. Only pictures: a problem here is a note, never a failed device.
            const wanted = [`${pic}-before-closed`, `${pic}-before-open`];
            try {
              const now = await openPage(b, used, d, view.box);
              try {
                if (await now.page.waitForFunction(BOX_SHOWS, undefined, { timeout: 15_000 }).then(() => true, () => false)) {
                  await settle(now.page);
                  mine.push({ name: wanted[0]!, data: await shot(now.page) });
                  // Opened the way the checks open it (a click from inside the page), not by aiming the mouse at it.
                  await now.page.evaluate(OPEN_BUBBLE);
                  await now.page.waitForTimeout(1_000);
                  mine.push({ name: wanted[1]!, data: await shot(now.page) });
                }
              } finally {
                await now.ctx.close();
              }
            } catch (e) {
              beforeNote = String((e as Error).message ?? e).split('\n')[0]!.slice(0, 160);
            }
            const missing = wanted.filter((w) => !mine.some((m) => m.name === w));
            if (missing.length) beforeNote = `${deviceLabel(d)} · ${label}: no ${missing.length === 2 ? '“before” pictures' : '“before, open” picture'}${beforeNote ? ` (${beforeNote})` : ''}.`;
          }
        } catch (e) {
          // The robot stopped (the website, the browser): nothing was measured, so it's "couldn't check", not a fail.
          unchecked.push({ name: 'the check finished', detail: String((e as Error).message ?? e).split('\n')[0]!.slice(0, 400) });
        }
        return { failed, unchecked, count, shots: mine, beforeNote };
      };
      // A browser can stumble once (a request it drops, a slow start): a device that fails, or where the check
      // stopped, gets one more try, and the second try's result counts. A real problem fails both times.
      const stumbled = (t: Awaited<ReturnType<typeof attempt>>) => t.failed.length > 0 || t.unchecked.some((u) => u.name === 'the check finished');
      let tried = await attempt(b);
      if (stumbled(tried)) {
        const first = [...tried.failed, ...tried.unchecked].map((x) => x.name).join(', ');
        log(`(${d.name} · ${label}: failed (${first}); trying once more in a fresh browser)`);
        const fresh = await freshBrowser(used);
        tried = await attempt(fresh ?? b);
        if (!stumbled(tried)) {
          notes.push(`${deviceLabel(d)} · ${label} passed on the second try, in a fresh browser (the first try failed: ${first}).`);
          // The fresh browser works: the devices still to come use it. The old one closes at the end.
          if (fresh && launched.get(used) && (await launched.get(used)) === b) {
            retired.push(launched.get(used)!);
            launched.set(used, Promise.resolve(fresh));
          } else if (fresh) await fresh.close().catch(() => {});
        } else if (fresh) await fresh.close().catch(() => {});
      }
      if (tried.beforeNote) notes.push(tried.beforeNote);
      const { count, unchecked } = tried;
      let failed = tried.failed;
      // A fail the box as it is now has too (same check, same device) isn't the new design's doing: a note, not a fail.
      const already: { name: string; detail: string }[] = [];
      if (failed.length && view.box && JSON.stringify(view.box) !== JSON.stringify(design.box)) {
        const now = await attempt(b, view.box, false).catch(() => null);
        if (now && now.count > 0) {
          const before = new Set(now.failed.map((x) => x.name));
          already.push(...failed.filter((x) => before.has(x.name)));
          failed = failed.filter((x) => !before.has(x.name));
        }
      }
      shots.push(...tried.shots);
      const result: DeviceResult = { device: deviceLabel(d), group: d.group, browser: label, width: vp.width, height: vp.height, pass: failed.length === 0, checks: count, failed: failed.slice(0, 40), ...(unchecked.length ? { unchecked: unchecked.slice(0, 40) } : {}), ...(already.length ? { already: already.slice(0, 40) } : {}), picture: pic };
      results.push(result);
      const problems = failed.map((x) => (pub ? x.name : `${x.name} (${x.detail})`)).join('; ');
      const asides = [...(already.length ? [`already there before: ${already.map((x) => x.name).join(', ')}`] : []), ...(unchecked.length ? [`couldn’t check: ${unchecked.map((x) => x.name).join(', ')}`] : [])];
      log(`${!result.pass ? 'FAILED' : count === 0 ? 'NOT CHECKED' : 'passed'}  ${d.group} · ${result.device} · ${label} (${vp.width}×${vp.height}): ${count - failed.length} of ${count}${failed.length ? ` — ${problems}` : ''}${asides.length ? ` (${asides.join('; ')})` : ''}`);
      active.delete(doing);
      handled++;
      tell();
    };
    const queue = [...tasks];
    await Promise.all(Array.from({ length: Math.max(1, o.concurrency ?? 3) }, async () => {
      for (let t = queue.shift(); t; t = queue.shift()) await checkOne(t);
    }));

    // 5. Pictures, then every device's checks.
    progress.set({ stage: 'pictures', now: [], done: tasks.length, total: tasks.length }, true);
    // "The design at a glance": a computer and a phone side by side, chat open, as one picture.
    try {
      const card = await glanceCard(((await launched.get('chromium')) as Any) ?? chromium, o.devices ?? DEVICES, results, shots);
      if (card) shots.unshift({ name: 'glance', data: card });
      else notes.push('No “at a glance” picture: the main computer or phone has no open-chat picture.');
    } catch (e) {
      notes.push(`No “at a glance” picture (${String((e as Error).message ?? e).split('\n')[0]!.slice(0, 120)}).`);
    }
    // The most useful pictures go first, in case there are more than the engine keeps: the card, then "now and new"
    // on the main devices, then each device's chat closed, then open.
    const rank = (n: string) => (n === 'glance' ? 0 : /-before-/.test(n) || shots.some((x) => x.name === n.replace(/-after-/, '-before-')) ? 1 : /-after-closed$/.test(n) ? 2 : 3);
    shots.sort((a, b) => rank(a.name) - rank(b.name));
    const sent: string[] = [];
    for (const s of shots) {
      if (sent.length >= PICTURES_PER_JOB) { notes.push(`More than ${PICTURES_PER_JOB} pictures: the rest were not sent.`); break; }
      if (s.data.length > PICTURE_MAX_BYTES) { notes.push(`${s.name} was too big to send.`); continue; }
      await api('PUT', `/pictures/${s.name}`, undefined, s.data);
      sent.push(s.name);
    }
    const order = ['iPhone', 'Android', 'Foldable', 'Tablet', 'Laptop'];
    results.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.width - b.width || a.browser.localeCompare(b.browser));
    await progress.flush();
    const out = await api('POST', '/results', { checks: results, done: o.done ?? true });
    if (o.saveDir) {
      mkdirSync(o.saveDir, { recursive: true });
      for (const s of shots) writeFileSync(join(o.saveDir, `${s.name}.png`), s.data);
      writeFileSync(join(o.saveDir, 'results.json'), JSON.stringify({ website, signals, proposal: { why: design.why, changes: design.changes }, results, notes }, null, 2));
    }
    for (const n of notes) log(`Note: ${n}`);
    const passed = results.filter((r) => r.pass).length;
    log(`${passed} of ${results.length} device checks passed. ${sent.length} pictures sent. Job status: ${out.status}.`);
    return { status: out.status, website, signals, why: design.why, changes: design.changes, results, pictures: sent, notes, stopped: null };
  } catch (e) {
    const msg = String((e as Error).message ?? e).split('\n')[0]!.slice(0, 400);
    await api('POST', '/failed', { error: msg }).catch(() => {});
    throw e;
  } finally {
    progress.stop();
    for (const p of [...launched.values(), ...retired]) await p.then((b) => b?.close()).catch(() => {});
  }
}

/**
 * "The design at a glance": the main computer's and the main phone's pictures with the chat open, side by side
 * on one card (PNG). Null when either picture is missing.
 */
export async function glanceCard(chromium: Any, devices: Device[], results: DeviceResult[], shots: Shot[]): Promise<Uint8Array | null> {
  const pick = (groups: string[]) => {
    for (const g of groups) {
      for (const d of devices.filter((x) => x.lead && x.group === g)) {
        const r = results.find((x) => x.device === deviceLabel(d) && x.picture);
        const s = r && shots.find((x) => x.name === `${r.picture}-after-open`);
        if (r && s) return { r, s, name: d.name };
      }
    }
    return null;
  };
  const computer = pick(['Laptop']);
  const phone = pick(['iPhone', 'Android']);
  if (!computer || !phone) return null;
  const H = 640; // both pictures this tall on the card
  const w = (r: DeviceResult) => Math.round((r.width / r.height) * H);
  const src = (s: Shot) => `data:image/png;base64,${Buffer.from(s.data).toString('base64')}`;
  const fig = (x: NonNullable<typeof computer>, kind: string) =>
    `<figure><img src="${src(x.s)}" width="${w(x.r)}" height="${H}" alt=""><figcaption>${kind} · ${esc(x.name)} · ${x.r.width}×${x.r.height}</figcaption></figure>`;
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#eef0f3;font:15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2329}
    main{display:inline-flex;gap:32px;align-items:flex-end;padding:28px 32px 24px}
    figure{margin:0} img{display:block;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.18),0 8px 24px rgba(0,0,0,.12);background:#fff}
    figcaption{margin-top:10px;color:#4b5260}
    h1{font-size:17px;font-weight:600;margin:0 0 -8px;padding:24px 32px 0}
  </style><h1>The new design at a glance (chat open)</h1><main>${fig(computer, 'Computer')}${fig(phone, 'Phone')}</main>`;
  const ctx = await chromium.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const box = await page.evaluate(`(() => { const m = document.querySelector('main'); return { w: m.offsetWidth, h: m.offsetTop + m.offsetHeight }; })()`) as { w: number; h: number };
    await page.setViewportSize({ width: Math.ceil(box.w), height: Math.ceil(box.h) });
    return new Uint8Array(await page.screenshot({ type: 'png', timeout: 20_000 }));
  } finally {
    await ctx.close();
  }
}
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Playwright, wherever it is: this project, NODE_PATH, or the machine's global copy. */
/**
 * Tells the engine what the robot is doing, at most every 10 seconds (the latest news wins; `now` sends at once).
 * It never holds the check up: a problem sending is ignored (an older engine without this simply says no).
 */
type Colour = { color: string; weight: number; from: string };
type ReadColours = { brand: string | null; brandFrom?: string; candidates: Colour[] };

type GroupRead = { blocked?: Record<string, unknown>; bottomBar?: boolean; header?: { background?: string | null; fixedHeight?: number; bottom?: number; scrollsAway?: { bottom?: number; button?: string | null } } | null };
/**
 * The header and corner facts for each group of the box's places (request 13, December 5): computer-size screens
 * (1200 px and wider) and tablet-size ones (above phone mode, under 1200 px), each the biggest over the screens read
 * in that group. The header's colour comes from the first computer screen (the laptop).
 */
export function groupFacts(computers: GroupRead[], tablets: GroupRead[]): Pick<DesignSignals, 'header' | 'computer' | 'tablet'> {
  const most = (rs: GroupRead[], side: 'bottom-right' | 'bottom-left') => Math.max(0, ...rs.map((r) => Number(r.blocked?.[side]) || 0));
  const corners = (rs: GroupRead[]) => ({ 'bottom-right': most(rs, 'bottom-right'), 'bottom-left': most(rs, 'bottom-left') });
  const top = (rs: GroupRead[], k: 'fixedHeight' | 'bottom') => Math.max(0, ...rs.map((r) => Number(r.header?.[k]) || 0));
  // A top bar that stays on screen: how far down it reaches, and where it ends at the top of the page (only when it stays).
  const bar = (rs: GroupRead[]) => { const fixedHeight = top(rs, 'fixedHeight'); return { fixedHeight, bottom: fixedHeight ? top(rs, 'bottom') : 0 }; };
  const c = bar(computers);
  const first = computers[0];
  // A header that scrolls away on every computer screen: where it ends at the top of the page (the lowest) and its
  // button (the laptop's first), so the designer can keep its "Order now" clear of the open chat (December 19).
  const away = c.fixedHeight ? [] : computers.map((r) => r.header?.scrollsAway).filter((a) => Number(a?.bottom) > 0);
  const scrollsAway = away.length ? { bottom: Math.min(2000, Math.max(...away.map((a) => Math.round(Number(a!.bottom))))), button: away.find((a) => typeof a!.button === 'string' && a!.button)?.button?.slice(0, 40) ?? null } : null;
  return {
    header: first?.header || c.fixedHeight ? { background: first?.header?.background ?? null, ...c, ...(scrollsAway ? { scrollsAway } : {}) } : null,
    computer: { blocked: corners(computers), bottomBar: computers.some((r) => !!r.bottomBar) },
    ...(tablets.length ? { tablet: { blocked: corners(tablets), bottomBar: tablets.some((r) => !!r.bottomBar), header: bar(tablets) } } : {}),
  };
}
/**
 * The website's colours: the laptop's first, then colours that only show on phones (a "Call now" bar shown up to
 * 768 px), marked "(on phones)". When the laptop shows no colour at all, the phone's main colour is the brand.
 */
export function siteColours(computer: ReadColours, phone: ReadColours): ReadColours {
  const seen = new Set(computer.candidates.map((c) => c.color));
  const onPhones = (from: string) => `${from} (on phones)`.slice(0, 120);
  const phoneOnly = phone.candidates.filter((c) => !seen.has(c.color)).map((c) => ({ ...c, from: onPhones(c.from) }));
  const candidates = [...computer.candidates, ...phoneOnly].slice(0, 12);
  if (computer.brand || !phone.brand) return { brand: computer.brand, brandFrom: computer.brandFrom, candidates };
  return { brand: phone.brand, brandFrom: onPhones(phone.brandFrom ?? 'the website’s buttons'), candidates };
}

export function progressReporter(send: (p: RunnerProgress) => Promise<unknown>, everyMs = 10_000) {
  let last = 0;
  let latest: RunnerProgress | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sending: Promise<unknown> = Promise.resolve();
  const go = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!latest) return;
    const body = latest;
    latest = null;
    last = Date.now();
    sending = sending.then(() => send(body)).catch(() => {});
  };
  return {
    set(p: RunnerProgress, now = false) {
      latest = { ...p, now: p.now.map((x) => x.slice(0, 80)).slice(0, 8), done: Math.min(p.done, p.total) };
      if (now || Date.now() - last >= everyMs) go();
      else if (!timer) timer = setTimeout(go, everyMs - (Date.now() - last));
    },
    /** Sends any news still waiting, and waits until it's sent. */
    async flush() { go(); await sending; },
    /** No more news (the check ended). */
    stop() { if (timer) clearTimeout(timer); timer = null; latest = null; },
  };
}

export function findPlaywright(): Any | null {
  for (const dir of [process.cwd(), ...(process.env.NODE_PATH ?? '').split(':'), '/usr/local/lib/node_modules_global'].filter(Boolean)) {
    try {
      return createRequire(join(dir, 'noop.js'))('playwright');
    } catch {
      /* not here */
    }
  }
  return null;
}
