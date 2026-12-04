// The checking robot's logs on GitHub are public (its repository is public). A client's website and business
// name must never show in them. Two layers:
//   1. GitHub hides ("masks") every form of them in the log and in later steps, from the moment the robot
//      learns them (the "::add-mask::" lines are themselves hidden by GitHub).
//   2. The robot doesn't print them in the first place: public lines are shorter (no website, no colours or
//      fonts read from it, no problem details: those are on the private review page), and every line, error
//      and summary still goes through redact() in case something slips.
// On GitHub this is on unless DESIGN_PUBLIC_LOG=0 (the engine's own private self-test, on Example websites).
// A person running the robot by hand on their own computer sees everything.
import { appendFileSync } from 'node:fs';

export const PUBLIC_LOG = process.env.DESIGN_PUBLIC_LOG === '1' || (process.env.GITHUB_ACTIONS === 'true' && process.env.DESIGN_PUBLIC_LOG !== '0');

const hidden: { value: string; as: string }[] = [];

/** Every form of a website address worth hiding: as given, origin, host, and host without "www.". */
export function websiteForms(url: string | null | undefined): string[] {
  if (!url) return [];
  const out = [url, url.replace(/\/+$/, '')];
  try {
    const u = new URL(url);
    out.push(u.href, u.origin, u.host, u.hostname, u.hostname.replace(/^www\./i, ''), u.hostname + u.pathname.replace(/\/+$/, ''));
  } catch { /* not a full address: hide it as given */ }
  return out;
}

/** Hides these from here on: masked by GitHub (when on GitHub) and replaced in everything redact() sees. */
export function hide(what: { website?: (string | null | undefined)[]; business?: (string | null | undefined)[] }): void {
  const add = (value: string | null | undefined, as: string) => {
    const v = (value ?? '').trim();
    // Very short strings would blank out ordinary words in the log.
    if (v.length < 4 || hidden.some((h) => h.value.toLowerCase() === v.toLowerCase())) return;
    hidden.push({ value: v, as });
    hidden.sort((a, b) => b.value.length - a.value.length);
    if (process.env.GITHUB_ACTIONS === 'true') {
      // A mask is one line: a value with a line break in it would print its second half.
      for (const part of v.split(/[\r\n]+/)) if (part.trim().length >= 4) console.log(`::add-mask::${part}`);
    }
  };
  for (const w of what.website ?? []) for (const form of websiteForms(w)) add(form, '[the website]');
  for (const b of what.business ?? []) add(b, '[the business]');
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text with everything hidden so far replaced (case-blind). */
export function redact(text: string): string {
  let out = text;
  for (const h of hidden) out = out.replace(new RegExp(escapeRe(h.value), 'gi'), h.as);
  return out;
}

/** A log line: redacted when the log is public. */
export function say(line: string): void {
  console.log(PUBLIC_LOG ? redact(line) : line);
}

/** GitHub's run summary page: redacted when the log is public. */
export function summary(lines: string[]): void {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const md = lines.join('\n') + '\n';
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, PUBLIC_LOG ? redact(md) : md);
}

/** A problem as a GitHub error line (one line, redacted when public). */
export function fail(title: string, e: unknown): never {
  const msg = String((e as Error)?.message ?? e).replace(/[\r\n]+/g, ' ');
  console.log(`::error title=${title}::${PUBLIC_LOG ? redact(msg) : msg}`);
  process.exit(1);
}

/** Only for tests: forget what was hidden. */
export function forgetHidden(): void {
  hidden.length = 0;
}
