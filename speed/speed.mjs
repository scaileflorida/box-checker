// The chat box speed check: opens the sample website (src/live-page.html) with and without the live chat box, as a
// phone and as a computer, with Lighthouse, the tool behind Google's page speed scores, and compares.
// Too slow = the run fails, so that version doesn't go live. The limits are in rules.mjs. It never sends a message.
// By hand: cd speed && npm ci && LIVE_CHAT_KEY=<an Example test box's public key> node speed.mjs
// Settings: LIVE_ENGINE and LIVE_CHAT_KEY, as in src/live-iphone.ts. SPEED_RUNS: runs per page (3; 6 more when a limit is passed).
import { createServer } from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { launch } from 'chrome-launcher';
import lighthouse, { desktopConfig } from 'lighthouse';
import { decide } from './rules.mjs';

const engine = (process.env.LIVE_ENGINE || 'https://scaile-engine.scaileflorida.workers.dev').replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9-]+\.scaileflorida\.workers\.dev$/.test(engine)) throw new Error('LIVE_ENGINE must be https://<name>.scaileflorida.workers.dev');
const key = (process.env.LIVE_CHAT_KEY ?? '').trim();
if (!/^pk_[A-Za-z0-9_]{8,80}$/.test(key)) throw new Error('LIVE_CHAT_KEY is missing or not a chat box key');
if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${key}`);
const RUNS = Number(process.env.SPEED_RUNS || 3);
const PORT = 8765; // the test box's allowed website

const page = readFileSync(new URL('../src/live-page.html', import.meta.url), 'utf8');
if (!page.includes('<!--CHAT-BOX-->')) throw new Error('the sample website has no place for the chat box');
const withBox = page.replace('<!--CHAT-BOX-->', `<script src="${engine}/widget.js" data-key="${key}" async></script>`);

const site = createServer((req, res) => {
  const body = { '/without': page, '/box': withBox }[req.url ?? ''];
  res.writeHead(body ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
});
await new Promise((ok, no) => { site.once('error', no); site.listen(PORT, '127.0.0.1', ok); });

const proxy = process.env.HTTPS_PROXY;
const flags = ['--headless=new', '--no-sandbox', ...(proxy ? [`--proxy-server=${proxy}`, '--proxy-bypass-list=127.0.0.1'] : [])];

async function measure(path, config) {
  const chrome = await launch({ chromeFlags: flags });
  try {
    const result = await lighthouse(`http://127.0.0.1:${PORT}${path}`, { port: chrome.port, onlyCategories: ['performance'], logLevel: 'error' }, config);
    const { audits, categories, runtimeError } = result.lhr;
    if (runtimeError || categories.performance.score === null) throw new Error(runtimeError?.message || 'no score');
    const ours = audits['network-requests'].details.items.filter((r) => r.url.startsWith(engine));
    const got = (test) => ours.some((r) => r.statusCode === 200 && test(new URL(r.url).pathname));
    return {
      score: categories.performance.score * 100,
      shown: audits['largest-contentful-paint'].numericValue,
      blocked: audits['total-blocking-time'].numericValue,
      jump: audits['cumulative-layout-shift'].numericValue,
      kilobytes: ours.reduce((n, r) => n + (r.transferSize || 0), 0) / 1024,
      holdsPage: ours.some((r) => r.url.includes('/widget.js') && /high/i.test(r.priority)) ? 1 : 0,
      loaded: got((p) => p === '/widget.js') && got((p) => p === `/v1/chat/${key}`) ? 1 : 0,
    };
  } finally { chrome.kill(); }
}

/** A run that broke (not a slow one) gets one more try. */
const steady = (...a) => measure(...a).catch(() => measure(...a));

const lines = ['## Chat box speed: the same page with and without it', ''];
let failed = 0;
for (const [device, config] of [['phone', undefined], ['computer', desktopConfig]]) {
  const { without, box, checks, runs } = await decide((p) => steady(`/${p}`, config), RUNS);
  if (runs > RUNS) console.log(`${device}: over a limit at first, so measured ${runs} times each; all runs decide`);
  lines.push(`### On a ${device}: ${without.score.toFixed(0)} without, ${box.score.toFixed(0)} with`, '', '| Check | Result | Detail |', '|---|---|---|');
  for (const c of checks) {
    if (!c.pass) { failed++; console.log(`::error title=Chat box speed (${device})::${c.name}: ${c.detail}`); }
    console.log(`${c.pass ? 'passed' : 'FAILED'}  ${device}: ${c.name} (${c.detail})`);
    lines.push(`| ${c.name} | ${c.pass ? 'passed' : 'FAILED'} | ${c.detail} |`);
  }
  lines.push('');
}
site.close();
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
process.exit(failed ? 1 : 0);
