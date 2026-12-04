// Apple's iOS Simulator on a Mac (Xcode): which iPhones to use, and one iPhone as a Phone for the real-iPhone
// stage (safari-stage.ts): start it, open a page in Safari, take a picture of its screen, switch it off.
// Used by iphone.ts (a real design job) and the engine's own self-test.
import { execFileSync } from 'node:child_process';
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
  const names = wanted?.length ? wanted : [SMALL, LARGE].map((list) => list.find((n) => phones.some((p) => p.name === n))).filter((n): n is string => !!n);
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
  const quiet = (...args: string[]) => { try { simctl(...args); } catch (e) { console.log(`(cosmetic step skipped: ${(e as Error).message})`); } };
  quiet('status_bar', udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3',
    '--cellularMode', 'notSupported', '--batteryState', 'charged', '--batteryLevel', '100');
  quiet('spawn', udid, 'defaults', 'write', 'com.apple.mobilesafari', 'com.apple.TipKit.HideAllTips', '-bool', 'YES');
  quiet('launch', udid, 'com.apple.mobilesafari', '-com.apple.TipKit.HideAllTips', '1');
  await sleep(8_000);
}

export function phoneFor(sim: Sim, ios: string, dir: string): Phone {
  let booted = false;
  let n = 0;
  return {
    name: sim.name,
    browser: `iPhone Safari (iOS ${ios})`,
    async open(url) {
      if (!booted) {
        simctl('bootstatus', sim.udid, '-b');
        booted = true;
        await tidy(sim.udid);
      }
      // Right after a first boot, Safari can refuse to open a page for a few seconds: try again.
      for (let attempt = 1; ; attempt++) {
        try { simctl('openurl', sim.udid, url); return; } catch (e) {
          if (attempt >= 8) throw e;
          console.log(`(Safari not ready yet, try ${attempt}: ${(e as Error).message})`);
          await sleep(5_000);
        }
      }
    },
    async shot() {
      const file = join(dir, `${sim.udid}-${++n}.png`);
      try {
        simctl('io', sim.udid, 'screenshot', file);
        // A full-size iPhone picture can be over the engine's 3 MB; 1400 pixels tall is plenty for the review page.
        try { run('sips', ['-Z', '1400', file]); } catch { /* keep the full size */ }
        return new Uint8Array(readFileSync(file));
      } catch (e) {
        console.log(`(no picture: ${(e as Error).message})`);
        return null;
      }
    },
    async close() {
      if (booted) try { simctl('shutdown', sim.udid); } catch { /* already off */ }
    },
  };
}
