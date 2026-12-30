// The live phone check: the chat box as the live service serves it. Two parts, both free on GitHub from the public
// box-checker repository (.github/workflows/live-iphone.yml):
//   LIVE_PHONES=sizes  every phone size we support, in Safari's and Chrome's engines, on Linux (phone-sizes.ts)
//   (otherwise)        real iPhone Safari, Apple's iOS Simulator, on a Mac with Xcode (simulator.ts)
// By hand: LIVE_CHAT_KEY=<an Example test box's public key> npx tsx src/live-iphone.ts
// It serves a fictional sample website (Example Plumbing) on this machine, with the live chat box's one line in it,
// opens it on each phone, and the page checks itself (live-check.js) and reports back. It only opens
// and closes the chat: it never sends a message. Pictures go in live-iphone-shots/.
// Settings:
//   LIVE_CHAT_KEY  the public key of an Example test box whose allowed websites include 127.0.0.1:<port>
//   LIVE_ENGINE    the service's address (only https://<name>.scaileflorida.workers.dev; that one by default)
//   LIVE_PORT      the sample website's port on this machine (8765 by default; must match the box's allowed websites)
//   EARLY_WAIT     started before the version was up: which one to wait for (early.mjs)
//   IPHONES        Mac only: "iPhone 16e,iPhone 17 Pro Max" (names as Xcode lists them); otherwise the smallest
//                  and largest.
import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain script without types
import { sameVersion, versionIsUp } from './early.mjs';
import { pickIphones, phoneFor } from './simulator.ts';
import { phoneSizes, type SizedPhone } from './phone-sizes.ts';
import type { Phone } from './safari-stage.ts';
import { fail, say, summary } from './publiclog.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** A file next to this one (the public copy), or where it lives in the private source. */
const file = (name: string, source: string) => readFileSync(existsSync(join(HERE, name)) ? join(HERE, name) : join(HERE, source), 'utf8');
const CHECK = file('live-check.js', '../iphone-check/check.js');
const PAGE = file('live-page.html', '../../seed/sites/plumbing.html');
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = join(process.cwd(), 'live-iphone-shots');

type Check = { name: string; pass: boolean; detail: string };
const SIZES = process.env.LIVE_PHONES === 'sizes';
/** The name on GitHub's notes. */
const TITLE = SIZES ? 'Phone sizes check' : 'Real iPhone check';
/** `lost`: the page lost touch with this machine's own little website, so the check stopped halfway. */
type Report = { userAgent: string; screen: string; checks: Check[]; lost?: boolean };

/** How long a phone may take to start, and then to open the page and report back. Then this machine gives up. */
const START_MS = 660_000;
const REPORT_MS = SIZES ? 90_000 : 480_000;
/** Ends in time, whatever `work` does. */
function within<T>(work: Promise<T>, ms: number, late: string): Promise<T> {
  let clock: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, no) => { clock = setTimeout(() => no(new Error(late)), ms); })]).finally(() => clearTimeout(clock));
}

function settings() {
  const engine = (process.env.LIVE_ENGINE || 'https://scaile-engine.scaileflorida.workers.dev').replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.scaileflorida\.workers\.dev$/.test(engine)) throw new Error('LIVE_ENGINE must be https://<name>.scaileflorida.workers.dev');
  const key = (process.env.LIVE_CHAT_KEY ?? '').trim();
  if (!/^pk_[A-Za-z0-9_]{8,80}$/.test(key)) throw new Error('LIVE_CHAT_KEY is missing or not a chat box key');
  // Not secret (it sits in a website's page), but kept out of the public log all the same.
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${key}`);
  const port = Number(process.env.LIVE_PORT || 8765);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('LIVE_PORT must be a port number');
  return { engine, key, port };
}

async function main() {
  const { engine, key, port } = settings();
  mkdirSync(SHOTS, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'live-iphone-'));
  let phones: (Phone | SizedPhone)[];
  let where: string;
  let closeAll = async () => {};
  if (SIZES) {
    ({ phones, closeAll } = phoneSizes());
    where = "Safari's and Chrome's engines";
  } else {
    const { ios, sims } = pickIphones();
    phones = sims.map((s) => phoneFor(s, ios, tmp));
    where = `iOS ${ios}, Apple's simulator`;
  }
  say(`Live chat box from ${engine}, ${where}. Checking: ${phones.map((p) => p.name).join('; ')}.`);

  const wait = process.env.EARLY_WAIT;
  if (wait) {
    // The slow part first, while the version is still being built. A phone that doesn't start gets its second try below.
    for (const phone of phones) if ('start' in phone) await within(phone.start?.() ?? Promise.resolve(), START_MS, 'the iPhone did not start in time').catch((e: Error) => say(`(${phone.name}: ${e.message})`));
    if (!(await versionIsUp({ engine, wait }))) {
      await closeAll();
      say('Its build stopped, so there is nothing to check.');
      process.exit(0); // a simulator command that never ended would keep this Mac busy
    }
  }

  // The sample website and the check. The simulator shares the Mac's network, so 127.0.0.1 is this server.
  let current: { shots: Map<string, Promise<void>>; shot: (name: string) => Promise<void>; done: (r: Report) => void } | null = null;
  const site = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const send = (type: string, body: string) => { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    if (req.method === 'GET' && url.pathname === '/') {
      return send('text/html; charset=utf-8', PAGE.replace('<!--CHAT-BOX-->', `<script src="/check.js"></script><script src="${engine}/widget.js" data-key="${key}" async></script>`));
    }
    if (url.pathname === '/check.js') return send('text/javascript', CHECK);
    if (url.pathname === '/axe.js') return send('text/javascript', AXE);
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { if (body.length < 200_000) body += c; });
      req.on('end', () => {
        const now = current;
        if (!now) return send('text/plain', 'no check running');
        if (url.pathname === '/shot') {
          // A picture can take over a minute on a slow Mac, and Safari gives up on a request that long. So the page
          // hears "wait" every 20 seconds and asks again; the picture itself is taken once.
          const name = (url.searchParams.get('name') ?? 'shot').replace(/[^\w-]/g, '').slice(0, 20);
          if (!now.shots.has(name)) now.shots.set(name, now.shot(name).catch(() => { /* a picture is never a check */ }));
          void within(now.shots.get(name)!.then(() => 'ok'), 20_000, '').catch(() => 'wait').then((word) => send('text/plain', word));
          return;
        }
        if (url.pathname === '/result') {
          try { now.done(JSON.parse(body) as Report); } catch { /* a broken report: the timer reports it */ }
          return send('text/plain', 'ok');
        }
        send('text/plain', 'unknown');
      });
      return;
    }
    res.writeHead(404).end();
  });
  // Node hangs up on a quiet visitor after 5 seconds, sometimes just as Safari asks something: "Load failed".
  site.keepAliveTimeout = 300_000;
  await new Promise<void>((ok, no) => { site.once('error', no); site.listen(port, '127.0.0.1', ok); });

  const results: { phone: Phone; report: Report | null; error?: string }[] = [];
  const check = async (phone: Phone | SizedPhone): Promise<Report> => {
    try {
      if ('start' in phone && phone.start) await within(phone.start(), START_MS, 'the iPhone did not start in time');
      const reported = new Promise<Report>((done) => {
        current = {
          shots: new Map(),
          shot: async (name) => { const png = await phone.shot(name); if (png) writeFileSync(join(SHOTS, `${phone.name.replace(/[^\w]+/g, '-')}-${name}.png`), png); },
          done,
        };
      });
      // One clock for opening the page and its report: opening can hang too.
      const opened = phone.open(`http://127.0.0.1:${port}/?iphone=${encodeURIComponent(phone.name)}`);
      const report = await within(opened.then(() => reported), REPORT_MS, 'the page did not report back in time');
      if ('extra' in phone) {
        // Never a silent pass: the bars checks run while the open chat is photographed.
        report.checks.push(...(phone.extra.length ? phone.extra : [{ name: "the chat still fits when the browser's bars hide", pass: false, detail: 'this check did not run' }]));
      }
      return report;
    } finally {
      current = null;
      await within(phone.close(), 60_000, '').catch(() => { /* the machine is thrown away anyway */ });
    }
  };
  for (const phone of phones) {
    if (!SIZES) say(`\n${phone.name}: starting the simulator…`);
    let error = '';
    // A phone that never reported (a slow download, a browser that didn't start) gets one more try. A check that
    // ran and failed does not.
    for (let attempt = 1; attempt <= (SIZES ? 2 : 1); attempt++) {
      try { results.push({ phone, report: await check(phone) }); error = ''; break; } catch (e) { error = String((e as Error).message ?? e); }
    }
    if (error) results.push({ phone, report: null, error });
  }
  await closeAll();
  site.close();
  // An answer about another version is no answer.
  await sameVersion({ engine, wait });

  // The report: the log and the run's summary page. Only check names and results: nothing private.
  let failed = 0;
  const md: string[] = [`## Live chat box: ${SIZES ? 'every phone size' : 'real iPhone Safari'} (${where})`, ''];
  let broken = false;
  let lost = false;
  for (const { phone, report, error } of results) {
    md.push(`### ${phone.name}${report ? ` (screen ${report.screen})` : ''}`, '', '| Check | Result | Detail |', '|---|---|---|');
    if (!report) {
      failed++;
      md.push(`| The check ran | FAILED | ${(error ?? '').replace(/\|/g, '/')} |`);
      say(`::error title=${TITLE} (${phone.name})::${(error ?? '').replace(/[\r\n]+/g, ' ')}`);
    } else {
      for (const c of report.checks) {
        // "Lost touch" is about this machine, not the chat box, so another Mac may answer instead. Never a yes by itself.
        if (!c.pass) { failed++; if (report.lost && c.name === 'the check finished') lost = true; else broken = true; }
        const detail = String(c.detail ?? '').replace(/\|/g, '/').replace(/[\r\n]+/g, ' ');
        md.push(`| ${c.name} | ${c.pass ? 'passed' : 'FAILED'} | ${detail} |`);
        say(`${c.pass ? 'passed' : 'FAILED'}  ${phone.name}: ${c.name} (${detail})`);
        if (!c.pass) say(`::error title=${TITLE} (${phone.name})::${c.name}: ${detail}`);
      }
    }
    md.push('');
  }
  md.push(failed ? `**${failed} check(s) failed.**` : '**Every check passed.**', '', 'Pictures: at the bottom of the run\'s page.');
  summary(md);
  say(`::notice title=${TITLE}::${failed ? `${failed} check(s) failed` : 'every check passed'} on ${results.map((r) => r.phone.name).join('; ')} (${where})`);
  // For the workflow's last step: "failed" means the chat box failed a check on a phone. A Mac whose iPhone never
  // started or answered is "not checked": that says nothing about the chat box. "unfinished": the page lost touch with
  // the Mac halfway; a no, unless another Mac finished the check on the same iPhone.
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${broken ? 'failed' : lost ? 'unfinished' : failed ? 'not-checked' : 'passed'}\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => fail(TITLE, e));
