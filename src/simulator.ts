// Apple's iOS Simulator on a Mac (Xcode): which iPhones to use, and one iPhone as a Phone for the real-iPhone
// stage (safari-stage.ts): start it, open a page in Safari, take a picture of its screen, switch it off.
// Used by iphone.ts (a real design job) and the engine's own self-test.
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Phone } from './safari-stage.ts';

// Smallest first, then largest; the first name this Mac has wins in each list.
const SMALL = ['iPhone 17e', 'iPhone 16e', 'iPhone SE (3rd generation)', 'iPhone 13 mini', 'iPhone 17', 'iPhone 16'];
const LARGE = ['iPhone 17 Pro Max', 'iPhone 16 Pro Max', 'iPhone Air', 'iPhone 16 Plus', 'iPhone 15 Pro Max'];
export type Sim = { name: string; udid: string };

const run = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
  } catch (e) {
    // Keep Apple's own words: they end up on the review page and in the GitHub notes.
    const err = e as { stderr?: string; message?: string };
    throw new Error(`${cmd === 'xcrun' ? `simctl ${args[1]}` : cmd}: ${(err.stderr || err.message || String(e)).trim().split('\n').slice(-3).join(' / ')}`);
  }
};
const simctl = (...args: string[]) => run('xcrun', ['simctl', ...args]);
// The same, without freezing the robot: while an iPhone starts up (minutes on GitHub's Mac), it keeps
// sending its news to the engine and its own web address keeps answering.
// It always ends. Dec 30: a check sat still for 39 minutes on "starting the simulator", though that may take 10 at most:
// a stuck command can ignore a friendly "stop". So it is killed, and if even that does nothing, the clock decides.
export const runLater = (cmd: string, args: string[], timeout = 300_000, after = 5_000) =>
  new Promise<string>((ok, no) => {
    const name = cmd === 'xcrun' ? `simctl ${args[1]}` : cmd;
    const clock = setTimeout(() => no(new Error(`${name}: no answer after ${Math.round(timeout / 1000)} seconds`)), timeout + after);
    execFile(cmd, args, { encoding: 'utf8', timeout, killSignal: 'SIGKILL' }, (err, out, errOut) => {
      clearTimeout(clock);
      if (!err) return ok(out);
      no(new Error(`${name}: ${(errOut || err.message || String(err)).trim().split('\n').slice(-3).join(' / ')}`));
    });
  });
const simctlLater = (...args: string[]) => runLater('xcrun', ['simctl', ...args]);
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export function pickIphones(): { ios: string; sims: Sim[] } {
  const devices = (JSON.parse(simctl('list', 'devices', 'available', '--json')) as { devices: Record<string, Sim[]> }).devices;
  // The newest iOS this Mac has, e.g. com.apple.CoreSimulator.SimRuntime.iOS-26-1.
  const version = (k: string) => (/iOS-(\d+)-(\d+)/.exec(k) ?? [0, 0, 0]).slice(1).map(Number) as [number, number];
  const runtime = Object.keys(devices).filter((k) => /iOS-\d/.test(k) && devices[k]!.some((d) => d.name.startsWith('iPhone')))
    .sort((a, b) => version(b)[0] - version(a)[0] || version(b)[1] - version(a)[1])[0];
  if (!runtime) throw new Error('This Mac has no iPhone simulators (is Xcode installed?).');
  const phones = devices[runtime]!.filter((d) => d.name.startsWith('iPhone'));
  const wanted = process.env.IPHONES?.split(',').map((s) => s.trim()).filter(Boolean);
  // "smallest" and "largest" also work as names: the live check gives each of them its own Mac.
  const here = (list: string[]) => list.find((n) => phones.some((p) => p.name === n));
  const names = (wanted?.length ? wanted : ['smallest', 'largest'])
    .map((n) => (n === 'smallest' ? here(SMALL) : n === 'largest' ? here(LARGE) : n)).filter((n): n is string => !!n);
  if (!names.length) throw new Error(`None of the iPhones we check is on this Mac. It has: ${phones.map((p) => p.name).join(', ')}`);
  const sims = [...new Set(names)].map((n) => {
    const sim = phones.find((p) => p.name === n);
    if (!sim) throw new Error(`No simulator called "${n}" here. This Mac has: ${phones.map((p) => p.name).join(', ')}`);
    return sim;
  });
  return { ios: version(runtime).join('.'), sims };
}

// Clean pictures for the review page, right after a first boot: a fixed status bar, Safari without its
// first-run tips (Apple's TipKit switch, as a setting and as Safari's start option), and a few seconds for
// one-off notices to pass. Only looks: if any of it fails, the checks still run.
async function tidy(udid: string) {
  const quiet = (...args: string[]) => simctlLater(...args).catch((e) => console.log(`(cosmetic step skipped: ${(e as Error).message})`));
  await quiet('status_bar', udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3',
    '--cellularMode', 'notSupported', '--batteryState', 'charged', '--batteryLevel', '100');
  await quiet('spawn', udid, 'defaults', 'write', 'com.apple.mobilesafari', 'com.apple.TipKit.HideAllTips', '-bool', 'YES');
  await quiet('launch', udid, 'com.apple.mobilesafari', '-com.apple.TipKit.HideAllTips', '1');
  await sleep(8_000);
}

export function phoneFor(sim: Sim, ios: string, dir: string): Phone {
  let booted = false;
  let n = 0;
  // Starts the iPhone and waits until it's ready (about 5 minutes on GitHub's Mac on December 4).
  const start = async () => {
    if (booted) return;
    const t0 = Date.now();
    await runLater('xcrun', ['simctl', 'bootstatus', sim.udid, '-b'], 600_000);
    booted = true;
    await tidy(sim.udid);
    console.log(`(${sim.name} started in ${Math.round((Date.now() - t0) / 1000)} s)`);
  };
  return {
    name: sim.name,
    browser: `iPhone Safari (iOS ${ios})`,
    start,
    async open(url) {
      await start();
      // Right after a first boot, Safari can refuse to open a page for a few seconds: try again.
      for (let attempt = 1; ; attempt++) {
        try { await simctlLater('openurl', sim.udid, url); return; } catch (e) {
          if (attempt >= 8) throw e;
          console.log(`(Safari not ready yet, try ${attempt}: ${(e as Error).message})`);
          await sleep(5_000);
        }
      }
    },
    async shot() {
      const file = join(dir, `${sim.udid}-${++n}.png`);
      try {
        await simctlLater('io', sim.udid, 'screenshot', file);
        // A full-size iPhone picture can be over the engine's 3 MB; 1400 pixels tall is plenty for the review page.
        await runLater('sips', ['-Z', '1400', file]).catch(() => { /* keep the full size */ });
        return new Uint8Array(readFileSync(file));
      } catch (e) {
        console.log(`(no picture: ${(e as Error).message})`);
        return null;
      }
    },
    async close() {
      if (booted) await simctlLater('shutdown', sim.udid).catch(() => { /* already off */ });
    },
  };
}
