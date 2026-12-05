// What the checking robot and the engine agree on: the limits on pictures, the kinds of device, and the shape of
// what the robot sends (one device's result, and what it saw on the website). The engine keeps its own copy
// (it checks everything the robot sends); a test in the engine's repository fails if the two ever differ.

/** At most this many pictures per job, each at most this big (PNG). */
export const PICTURES_PER_JOB = 120;
export const PICTURE_MAX_BYTES = 3 * 1024 * 1024;

export const DEVICE_GROUPS = ['iPhone', 'Android', 'Foldable', 'Tablet', 'Laptop'] as const;
export type DeviceGroup = (typeof DEVICE_GROUPS)[number];

/** One device's checks, as the robot reports them. */
export interface DeviceResult {
  device: string;
  group: DeviceGroup;
  /** "Chromium", "WebKit", "Firefox", or "iPhone Safari (iOS …)". */
  browser: string;
  width: number;
  height: number;
  pass: boolean;
  checks: number;
  failed: { name: string; detail: string }[];
  /** The start of this device's picture names ("galaxy-s24-chromium"). */
  picture?: string;
}

/** What the robot is doing right now (sent every few seconds while it runs; the dashboard shows it). */
export const PROGRESS_STAGES = ['website', 'designer', 'devices', 'iphone', 'pictures'] as const;
export interface RunnerProgress {
  stage: (typeof PROGRESS_STAGES)[number];
  /** The devices being checked right now ("iPhone 15 · WebKit"), at most 8, plain text. */
  now: string[];
  done: number;
  total: number;
}

type Corners = { 'bottom-right': number; 'bottom-left': number };

/** What the robot saw on the website. A detail the site doesn't show is null (the box keeps its setting). */
export interface DesignSignals {
  url: string;
  title?: string;
  background: string | null;
  text: string | null;
  brand: string | null;
  brandFrom?: string;
  candidates: { color: string; weight: number; from: string }[];
  buttonRadius: number | null;
  font: { family: string; web: boolean } | null;
  /** The top bar; fixedHeight and bottom on computer-size screens (1200 px and wider). Tablets': `tablet.header`. */
  header: { background: string | null; fixedHeight?: number; bottom?: number } | null;
  /** The colour of the website's cards (boxes set apart from the page), or null. */
  surface?: string | null;
  /** Computer-size screens (1200 px and wider). */
  computer: { blocked: Corners; bottomBar?: boolean };
  /** Tablet-size screens (above phone mode, under 1200 px): the biggest over those read (December 5, request 13). */
  tablet?: { blocked: Corners; bottomBar: boolean; header: { fixedHeight: number; bottom: number } };
  phone: { blocked: Corners; bottomBar: boolean; otherChat: boolean };
}
