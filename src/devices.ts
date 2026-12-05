// The devices the design job checks the chat box on (the custom design add-on, stage 3). We asked
// for: iPhones from the 13 to now (17e, Air), Androids from the iPhone 15's time (Pixel 8, Galaxy S24) to
// now, folding phones and the tri-fold, tablets, and laptops.
//
// Screen sizes come from Playwright's own device list (its "descriptor": the screen size the browser shows
// pages at, the pixel density, touch, the browser's name for itself) wherever it has the device. Phones with
// the same screen size are checked once and listed together ("also"). Sizes Playwright doesn't have are
// marked `approximate`: worked out from the maker's published screen size, minus the browser's own bars.
// Real iPhone Safari (Apple's simulator) is a separate stage on a Mac (iphone.ts).
import type { DeviceGroup } from './contract.ts';

export type { DeviceGroup };
export type BrowserName = 'chromium' | 'webkit' | 'firefox';
export const BROWSER_LABEL: Record<BrowserName, string> = { chromium: 'Chromium', webkit: 'WebKit', firefox: 'Firefox' };

interface Custom { viewport: { width: number; height: number }; deviceScaleFactor: number; isMobile: boolean; hasTouch: boolean; userAgentFrom: string }
export interface Device {
  name: string;
  group: DeviceGroup;
  /** Browsers to check it in. iPhones and iPads: WebKit (Safari's engine). */
  browsers: BrowserName[];
  /** A Playwright device name, or a size worked out by hand. */
  descriptor: string | Custom;
  /** Other models with the same screen size. */
  also?: string;
  /** One device per group also gets "before" pictures and "chat open" pictures. */
  lead?: boolean;
  approximate?: string;
}

const phone = (width: number, height: number, dpr: number, userAgentFrom: string): Custom => ({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, userAgentFrom });
const laptop = (width: number, height: number, dpr = 1): Custom => ({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: false, hasTouch: false, userAgentFrom: 'Desktop Chrome' });

export const DEVICES: Device[] = [
  // iPhones: every screen size from the iPhone 13 mini to the iPhone 17 Pro Max.
  { name: 'iPhone 13 mini', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 13 Mini' },
  { name: 'iPhone 13', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 13', also: 'also 13 Pro, 14, 16e, 17e' },
  { name: 'iPhone 15', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 15', also: 'also 14 Pro, 15 Pro, 16' },
  { name: 'iPhone 17', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 17', also: 'also 16 Pro, 17 Pro', lead: true },
  { name: 'iPhone Air', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone Air' },
  { name: 'iPhone 14 Plus', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 14 Plus', also: 'also 13 Pro Max' },
  { name: 'iPhone 15 Pro Max', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 15 Pro Max', also: 'also 14 Pro Max, 15 Plus, 16 Plus' },
  { name: 'iPhone 17 Pro Max', group: 'iPhone', browsers: ['webkit'], descriptor: 'iPhone 17 Pro Max', also: 'also 16 Pro Max' },

  // Androids from 2023 on.
  { name: 'Galaxy S24', group: 'Android', browsers: ['chromium'], descriptor: 'Galaxy S24', lead: true },
  { name: 'Pixel 9', group: 'Android', browsers: ['chromium'], descriptor: 'Pixel 9', also: 'also Pixel 10' },
  { name: 'Pixel 8', group: 'Android', browsers: ['chromium'], descriptor: 'Pixel 8', also: 'also Pixel 7, 8a' },
  { name: 'Pixel 9 Pro', group: 'Android', browsers: ['chromium'], descriptor: 'Pixel 9 Pro', also: 'also Pixel 10 Pro' },
  { name: 'Pixel 9 Pro XL', group: 'Android', browsers: ['chromium'], descriptor: 'Pixel 9 Pro XL', also: 'also Pixel 8 Pro, 10 Pro XL' },
  { name: 'Galaxy A55', group: 'Android', browsers: ['chromium'], descriptor: 'Galaxy A55' },

  // Folding phones, closed and open, and the tri-fold.
  { name: 'Galaxy Z Fold 7 closed', group: 'Foldable', browsers: ['chromium'], descriptor: 'Galaxy Z Fold 7 Cover', also: 'also Z Flip 7 open' },
  { name: 'Galaxy Z Fold 7 open', group: 'Foldable', browsers: ['chromium'], descriptor: 'Galaxy Z Fold 7', lead: true },
  { name: 'Galaxy Z Fold 6 closed', group: 'Foldable', browsers: ['chromium'], descriptor: 'Galaxy Z Fold 6 Cover' },
  { name: 'Galaxy Z Fold 6 open', group: 'Foldable', browsers: ['chromium'], descriptor: 'Galaxy Z Fold 6' },
  { name: 'Galaxy Z Flip 7 outer screen', group: 'Foldable', browsers: ['chromium'], descriptor: 'Galaxy Z Flip 7 Cover' },
  {
    name: 'Galaxy Z TriFold open', group: 'Foldable', browsers: ['chromium'], descriptor: phone(1080, 712, 2, 'Galaxy Z Fold 7'),
    approximate: 'Samsung lists the open screen as 10 inches, 2160 × 1584 pixels; shown at the Fold 7’s scale, minus the browser’s bars.',
  },
  {
    name: 'Galaxy Z TriFold closed', group: 'Foldable', browsers: ['chromium'], descriptor: phone(360, 764, 3, 'Galaxy Z Fold 7'),
    approximate: 'Samsung lists the outer screen as 6.5 inches, 2520 × 1080 pixels, the same as the Fold 7’s outer screen.',
  },

  // Tablets.
  { name: 'iPad mini', group: 'Tablet', browsers: ['webkit'], descriptor: 'iPad Mini' },
  { name: 'iPad Pro 11', group: 'Tablet', browsers: ['webkit'], descriptor: 'iPad Pro 11', also: 'also iPad Air 11', lead: true },
  { name: 'iPad Pro 11 sideways', group: 'Tablet', browsers: ['webkit'], descriptor: 'iPad Pro 11 landscape' },
  {
    name: 'iPad Pro 13', group: 'Tablet', browsers: ['webkit'], descriptor: phone(1032, 1300, 2, 'iPad Pro 11'), also: 'also iPad Air 13',
    approximate: 'Apple lists 2064 × 2752 pixels at twice the density (1032 × 1376), minus Safari’s bars.',
  },
  { name: 'Galaxy Tab S9', group: 'Tablet', browsers: ['chromium'], descriptor: 'Galaxy Tab S9' },

  // Laptops and computer screens: the window's inside, after the browser's own bars and the taskbar or menu bar.
  { name: 'Small laptop', group: 'Laptop', browsers: ['chromium', 'firefox', 'webkit'], descriptor: 'Desktop Chrome', lead: true },
  { name: 'Windows laptop', group: 'Laptop', browsers: ['chromium'], descriptor: laptop(1366, 657), approximate: 'A 1366 × 768 screen, the most common cheap laptop.' },
  { name: 'MacBook Air 13', group: 'Laptop', browsers: ['webkit', 'chromium'], descriptor: laptop(1440, 789, 2), approximate: 'The 13-inch MacBook Air’s standard 1440 × 900 view.' },
  { name: 'MacBook Pro 14', group: 'Laptop', browsers: ['chromium'], descriptor: laptop(1512, 862, 2), approximate: 'The 14-inch MacBook Pro’s standard 1512 × 982 view.' },
  { name: 'Windows laptop, 125% text', group: 'Laptop', browsers: ['chromium'], descriptor: laptop(1536, 730, 1.25), approximate: 'A 1920 × 1080 laptop at Windows’ usual 125% size.' },
  { name: 'Full HD screen', group: 'Laptop', browsers: ['chromium', 'firefox'], descriptor: laptop(1920, 969), approximate: 'A 1920 × 1080 monitor.' },
];

/**
 * Where the matcher reads the website. Colours, corners and font: on the laptop (the first of `computer`). The
 * website's own bars and buttons are read per group of the box's places (request 13, December 5): `computer`
 * for screens 1200 px and wider (a laptop), `tablet` for screens above phone mode and under 1200 px (an iPad
 * mini and a folding phone's 484-px outer screen: many websites show a "Call now" bar up to 768 px), `phone`
 * on a phone. A design without a tablet place uses the computer place on tablets, so it keeps clear of both.
 */
export const READ_ON: { computer: (Custom | string)[]; tablet: (Custom | string)[]; phone: Custom | string } = { computer: [laptop(1366, 657)], tablet: ['iPad Mini', 'Galaxy Z Fold 6 Cover'], phone: 'Pixel 8' };

/** Playwright's options for opening a page as this device in this browser. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function contextOptions(pw: any, d: Device | Custom | string, browser: BrowserName): Record<string, unknown> {
  const desc = typeof d === 'object' && 'descriptor' in d ? d.descriptor : d;
  let opts: Record<string, unknown>;
  if (typeof desc === 'string') {
    const known = pw.devices[desc];
    if (!known) throw new Error(`Playwright has no device called "${desc}" (update the list in devices.ts).`);
    const { defaultBrowserType: _b, ...rest } = known;
    opts = { ...rest };
  } else {
    const ua = browser === 'webkit' && !desc.isMobile ? pw.devices['Desktop Safari'].userAgent : browser === 'firefox' ? pw.devices['Desktop Firefox'].userAgent : pw.devices[desc.userAgentFrom].userAgent;
    opts = { viewport: desc.viewport, screen: desc.viewport, deviceScaleFactor: desc.deviceScaleFactor, isMobile: desc.isMobile, hasTouch: desc.hasTouch, userAgent: ua };
  }
  // Firefox has no phone mode; it only checks computer screens here.
  if (browser === 'firefox') delete opts.isMobile;
  return opts;
}

/** "iPhone 13 (also 13 Pro, 14, 16e, 17e)". */
export const deviceLabel = (d: Device) => (d.also ? `${d.name} (${d.also})` : d.name).slice(0, 80);
/** For picture names: "iphone-13-mini". */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
