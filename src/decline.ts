// After a device's normal checks: if the website shows a cookie notice, press "decline" like a visitor would and look
// for the chat box again. Some cookie tools hide every script they don't know once a visitor declines, and the
// business then loses those visitors without anyone noticing (Dec 21). No notice, or no "decline" on it: no check.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Check = { name: string; pass: boolean; detail: string };

/** `checkJs` is check.js; `boxShows` is the page code that says whether the bubble is there. */
export async function declineCheck(page: Any, checkJs: string, boxShows: string): Promise<Check[]> {
  const hit = (await page.evaluate(`(${checkJs})({ "phase": "decline" })`)
    // The press can reload the page before it answers: that counts as pressed.
    .catch((e: unknown) => (/context was destroyed|navigation/i.test(String(e)) ? { pressed: 'decline' } : null))) as { pressed: string } | null;
  if (!hit) return [];
  // Let the cookie tool finish, and let the page load again when it reloads itself.
  await page.waitForTimeout(2_500);
  await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => {});
  await page.waitForFunction(boxShows, undefined, { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(500);
  return (await page.evaluate(`(${checkJs})(${JSON.stringify({ phase: 'declined', pressed: hit.pressed })})`)) as Check[];
}
