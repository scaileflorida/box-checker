// What the chat box may cost a website, compared with the same page without it. Checked before every new version.
// Measured Dec 22: 0 points, 0 to 30 ms, no jump, 38 KB. The limits leave room for a busy GitHub computer, not for
// a slower chat box: raise one only on purpose, never to get a version through.
export const LIMITS = {
  scoreDrop: 3, // points of the 0-100 page speed score
  shownLater: 300, // ms until the main content shows
  blocked: 100, // ms the page can't answer a tap
  jump: 0.01, // how much the page moves by itself
  kilobytes: 55, // downloaded from the chat box's service (compressed)
};

/** The middle value: one slow run doesn't decide. */
export const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** One page's runs as one result. */
export const together = (runs) => Object.fromEntries(Object.keys(runs[0]).map((k) => [k, middle(runs.map((r) => r[k]))]));

/** `without` and `box`: { score, shown, blocked, jump, kilobytes, holdsPage, loaded } */
export function judge(without, box) {
  // Not a pass: a chat box that never came would look very fast.
  if (!box.loaded) return [{ name: 'the chat box loaded on the page', pass: false, detail: 'it did not load, so its speed was not measured' }];
  const one = (name, value, limit, unit, digits = 0) => ({ name, pass: value <= limit, detail: `${value.toFixed(digits)}${unit}, limit ${limit}${unit}` });
  return [
    one('the page speed score stays the same', without.score - box.score, LIMITS.scoreDrop, ' points lower'),
    one('the page shows as fast', box.shown - without.shown, LIMITS.shownLater, ' ms later'),
    one('the page answers taps as fast', box.blocked - without.blocked, LIMITS.blocked, ' ms more waiting'),
    one('nothing on the page jumps', box.jump - without.jump, LIMITS.jump, ' more movement', 3),
    one('the download stays small', box.kilobytes, LIMITS.kilobytes, ' KB'),
    { name: 'the page never waits for the chat box', pass: !box.holdsPage, detail: box.holdsPage ? 'it holds the page back' : 'it loads after the page' },
  ];
}
