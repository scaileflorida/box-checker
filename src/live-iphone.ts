// The live iPhone check: the chat box as the live service serves it, in real iPhone Safari (Apple's iOS
// Simulator on a Mac). Runs free on GitHub's Mac machines from the public box-checker repository
// (.github/workflows/live-iphone.yml), or on any Mac with Xcode:
//   LIVE_CHAT_KEY=<an Example test box's public key> npx tsx src/live-iphone.ts
// It serves a fictional sample website (Example Plumbing) on this Mac, with the live chat box's one line in it,
// opens it in Safari on each iPhone, and the page checks itself (live-check.js) and reports back. It only opens
// and closes the chat: it never sends a message. Pictures go in live-iphone-shots/.
// Settings:
//   LIVE_CHAT_KEY  the public key of an Example test box whose allowed websites include 127.0.0.1:<port>
//   LIVE_ENGINE    the service's address (only https://<name>.scaileflorida.workers.dev; that one by default)
//   LIVE_PORT      the sample website's port on this Mac (8765 by default; must match the box's allowed websites)
//   IPHONES        "iPhone 16e,iPhone 17 Pro Max" (names as Xcode lists them); otherwise the smallest and largest.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickIphones, phoneFor, type Sim } from './simulator.ts';
import { fail, say, summary } from './publiclog.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** A file next to this one (the public copy), or where it lives in the private source. */
const file = (name: string, source: string) => readFileSync(existsSync(join(HERE, name)) ? join(HERE, name) : join(HERE, source), 'utf8');
const CHECK = file('live-check.js', '../iphone-check/check.js');
const PAGE = file('live-page.html', '../../seed/sites/plumbing.html');
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = join(process.cwd(), 'live-iphone-shots');

type Check = { name: string; pass: boolean; detail: string };
type Report = { userAgent: string; screen: string; checks: Check[] };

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
  const { ios, sims } = pickIphones();
  say(`Live chat box from ${engine}, iOS ${ios}. Checking: ${sims.map((s) => s.name).join(', ')}.`);

  // The sample website and the check. The simulator shares the Mac's network, so 127.0.0.1 is this server.
  let current: { sim: Sim; shot: (name: string) => Promise<void>; done: (r: Report) => void } | null = null;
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
        if (url.pathname === '/shot') { void now.shot((url.searchParams.get('name') ?? 'shot').replace(/[^\w-]/g, '').slice(0, 20)).then(() => send('text/plain', 'ok')); return; }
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
  await new Promise<void>((ok, no) => { site.once('error', no); site.listen(port, '127.0.0.1', ok); });

  const tmp = mkdtempSync(join(tmpdir(), 'live-iphone-'));
  const results: { sim: Sim; report: Report | null; error?: string }[] = [];
  for (const sim of sims) {
    say(`\n${sim.name}: starting the simulator…`);
    const phone = phoneFor(sim, ios, tmp);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reported = new Promise<Report>((done, no) => {
        // Starting the iPhone takes up to 10 minutes on GitHub's Mac; the page then has 4 minutes.
        timer = setTimeout(() => no(new Error('Safari did not report back in time')), 840_000);
        current = {
          sim,
          shot: async (name) => { const png = await phone.shot(); if (png) writeFileSync(join(SHOTS, `${sim.name.replace(/[^\w]+/g, '-')}-${name}.png`), png); },
          done: (r) => { clearTimeout(timer); done(r); },
        };
      });
      reported.catch(() => {});
      await phone.open(`http://127.0.0.1:${port}/?iphone=${encodeURIComponent(sim.name)}`);
      results.push({ sim, report: await reported });
    } catch (e) {
      results.push({ sim, report: null, error: String((e as Error).message ?? e) });
    } finally {
      clearTimeout(timer);
      current = null;
      await phone.close();
    }
  }
  site.close();

  // The report: the log and the run's summary page. Only check names and results: nothing private.
  let failed = 0;
  const md: string[] = [`## Live chat box in real iPhone Safari (iOS ${ios}, Apple's simulator)`, ''];
  for (const { sim, report, error } of results) {
    md.push(`### ${sim.name}${report ? ` (screen ${report.screen})` : ''}`, '', '| Check | Result | Detail |', '|---|---|---|');
    if (!report) {
      failed++;
      md.push(`| The check ran | FAILED | ${(error ?? '').replace(/\|/g, '/')} |`);
      say(`::error title=Live iPhone check (${sim.name})::${(error ?? '').replace(/[\r\n]+/g, ' ')}`);
    } else {
      for (const c of report.checks) {
        if (!c.pass) failed++;
        const detail = String(c.detail ?? '').replace(/\|/g, '/').replace(/[\r\n]+/g, ' ');
        md.push(`| ${c.name} | ${c.pass ? 'passed' : 'FAILED'} | ${detail} |`);
        say(`${c.pass ? 'passed' : 'FAILED'}  ${sim.name}: ${c.name} (${detail})`);
        if (!c.pass) say(`::error title=Live iPhone check (${sim.name})::${c.name}: ${detail}`);
      }
    }
    md.push('');
  }
  md.push(failed ? `**${failed} check(s) failed.**` : '**Every check passed.**', '', 'Pictures: the run\'s "live-iphone-shots" download.');
  summary(md);
  say(`::notice title=Live iPhone check::${failed ? `${failed} check(s) failed` : 'every check passed'} on ${results.map((r) => r.sim.name).join(' and ')} (iOS ${ios})`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => fail('Live iPhone check', e));
