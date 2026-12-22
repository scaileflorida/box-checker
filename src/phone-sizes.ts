// Our own phone check, for every new version (live-iphone.ts with LIVE_PHONES=sizes): the chat box at every phone
// size we support, in Safari's engine (WebKit) for iPhones and Chrome's engine (Chromium) for Androids. Runs on
// GitHub's ordinary Linux machines, which are never short, so a check can't be left waiting for a Mac.
//
// What it can't show: the iPhone's own keyboard, its notch and home bar, and faults only Apple's own Safari has.
// The Mac part of the same check (Apple's simulator, simulator.ts) covers Safari itself.
//
// Owner's rule (Dec 13 and 14): every iPhone from the X to today, every Android phone from 2017 to today.
// `visible` is the part of the screen a page gets while the browser's bars show; `screen` is the whole screen. The
// check opens the chat with the bars showing, then hides them and shows them again, as scrolling does on a phone.
import pw from 'playwright';
import type { Browser, BrowserContext, Page } from 'playwright';
import type { Phone } from './safari-stage.ts';

type Size = { width: number; height: number };
export interface PhoneSize { name: string; engine: 'webkit' | 'chromium'; screen: Size; visible: number; dpr: number; userAgentFrom: string }

const iphone = (name: string, width: number, height: number, visible: number, dpr = 3): PhoneSize => ({ name, engine: 'webkit', screen: { width, height }, visible, dpr, userAgentFrom: 'iPhone 15' });
const android = (name: string, width: number, height: number, visible: number, dpr = 3): PhoneSize => ({ name, engine: 'chromium', screen: { width, height }, visible, dpr, userAgentFrom: 'Pixel 7' });

export const PHONE_SIZES: PhoneSize[] = [
  iphone('iPhone SE', 375, 667, 553, 2),
  iphone('iPhone X, XS, 11 Pro, 12 and 13 mini', 375, 812, 629),
  iphone('iPhone 12, 13, 14, 16e, 17e', 390, 844, 664),
  iphone('iPhone 14 Pro, 15, 16', 393, 852, 659),
  iphone('iPhone 16 Pro, 17, 17 Pro', 402, 874, 681),
  iphone('iPhone XR, 11, XS Max, 11 Pro Max', 414, 896, 715, 2),
  iphone('iPhone Air', 420, 912, 719),
  iphone('iPhone 12 and 13 Pro Max, 14 Plus', 428, 926, 746),
  iphone('iPhone 14 and 15 Pro Max, 15 and 16 Plus', 430, 932, 739),
  iphone('iPhone 16 and 17 Pro Max', 440, 956, 763),
  android('Galaxy Z Fold, folded', 344, 882, 742),
  android('Galaxy S8, Galaxy A series', 360, 740, 612),
  android('Pixel, Galaxy Ultra', 412, 915, 785, 2.625),
  android('Galaxy Z Fold, open', 673, 841, 711, 2.625),
];

export type ExtraCheck = { name: string; pass: boolean; detail: string };
export interface SizedPhone extends Phone { extra: ExtraCheck[] }

/** One browser of each engine, shared by its phones. */
export function phoneSizes(): { phones: SizedPhone[]; closeAll: () => Promise<void> } {
  const browsers = new Map<string, Promise<Browser>>();
  const browser = (engine: PhoneSize['engine']) => {
    if (!browsers.has(engine)) browsers.set(engine, pw[engine].launch());
    return browsers.get(engine)!;
  };
  return {
    phones: PHONE_SIZES.map((s) => sized(s, browser)),
    closeAll: async () => { for (const b of browsers.values()) await b.then((x) => x.close()).catch(() => { /* never started */ }); },
  };
}

function sized(s: PhoneSize, browser: (engine: PhoneSize['engine']) => Promise<Browser>): SizedPhone {
  let context: BrowserContext | undefined;
  let page: Page | undefined;
  const extra: ExtraCheck[] = [];
  const bars = { width: s.screen.width, height: s.visible };
  return {
    name: s.name,
    browser: s.engine === 'webkit' ? "Safari's engine" : "Chrome's engine",
    extra,
    async open(url) {
      extra.length = 0;
      context = await (await browser(s.engine)).newContext({
        viewport: bars, screen: s.screen, deviceScaleFactor: s.dpr, isMobile: true, hasTouch: true,
        userAgent: pw.devices[s.userAgentFrom]!.userAgent,
      });
      page = await context.newPage();
      await page.goto(url, { waitUntil: 'commit', timeout: 30_000 });
    },
    async shot(name) {
      if (!page) return null;
      const png = await page.screenshot({ timeout: 20_000 }).catch(() => null);
      // The page is waiting for this picture with the chat open: the moment to hide and show the browser's bars.
      if (name === 'open') {
        await page.evaluate(listen);
        for (const [when, size] of [['hide', s.screen], ['show again', bars]] as const) {
          // Safari's engine on a server can miss a size change, or know the new size but not tell the page (its "resize"
          // event waits until the page is drawn again), which no chat box can follow. So nudge it by a pixel and draw it
          // until the page has been told. Then the chat has to fit; if the page is never told, fits() fails.
          const open = page; // for the two helpers below
          const draw = () => open.screenshot({ timeout: 20_000 }).catch(() => null);
          const knows = () => open.waitForFunction(told, size.height, { timeout: 1_500, polling: 100 }).then(() => true, () => false);
          await page.setViewportSize(size);
          for (let tries = 0; tries < 8; tries++) {
            if (await knows()) break;
            await draw();
            if (await knows()) break;
            await page.setViewportSize({ width: size.width, height: size.height - 1 });
            await draw();
            await page.setViewportSize(size);
          }
          // The page can already read its new size before Safari's engine sends it the resize event, because that waits
          // for the next drawing. Draw the page until the chat has followed. A chat that never follows still fails.
          let result = await page.evaluate(fits, size.height);
          for (let tries = 0; tries < 6 && !result.pass; tries++) {
            await page.screenshot({ timeout: 20_000 }).catch(() => null);
            await page.waitForTimeout(500);
            result = await page.evaluate(fits, size.height);
          }
          extra.push({ name: `the chat still fits when the browser's bars ${when}`, ...result });
        }
      }
      return png;
    },
    async close() {
      await context?.close().catch(() => { /* already gone */ });
      context = page = undefined;
    },
  };
}

type Told = { toldHeight?: number };
/** Runs inside the page: notes the last visible height the browser told the page about. */
function listen(): void {
  window.visualViewport?.addEventListener('resize', () => { (window as Told).toldHeight = window.visualViewport!.height; });
}
/** Runs inside the page: has the browser told the page about this height? */
function told(height: number): boolean {
  return Math.abs(((window as Told).toldHeight ?? 0) - height) < 1 && Math.abs((window.visualViewport?.height ?? 0) - height) < 1;
}

/** Runs inside the page: the open chat fills the visible screen (an open folding phone: floats fully on it), message box included. */
function fits(height: number): { pass: boolean; detail: string } {
  const root = document.querySelector('[data-front-desk-chat]')?.shadowRoot;
  const panel = root?.getElementById('fd-panel')?.getBoundingClientRect();
  const input = root?.getElementById('fd-input')?.getBoundingClientRect();
  const vv = window.visualViewport;
  if (!panel || !input || !vv) return { pass: false, detail: 'no open chat' };
  // The new size has to have arrived, or this would pass without testing anything.
  const arrived = Math.abs(vv.height - height) <= 1 && Math.abs(((window as { toldHeight?: number }).toldHeight ?? 0) - height) <= 1;
  const full = window.matchMedia('(max-width: 480px), (max-height: 500px)').matches; // the same line as live-check.js
  const placed = full
    ? Math.abs(panel.top - vv.offsetTop) <= 1 && Math.abs(panel.height - vv.height) <= 1
    : panel.top >= vv.offsetTop && panel.left >= 0 && panel.bottom <= vv.offsetTop + vv.height && panel.height >= 300;
  const pass = arrived && placed
    && input.top >= 0 && input.bottom <= vv.offsetTop + vv.height + 1 && panel.right <= window.innerWidth + 1;
  return { pass, detail: `chat ${Math.round(panel.top)} to ${Math.round(panel.bottom)}, message box to ${Math.round(input.bottom)}, visible ${Math.round(vv.height)} of ${height}${arrived ? '' : `, the new size never reached the page (window ${window.innerHeight})`}` };
}
