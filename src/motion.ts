// Is the chat box alive? (owner, December 22: a custom design had taken the animations out, and no check saw it,
// because every other check asks for reduced motion.) Runs in a page with normal motion, chat closed: opens the chat
// and watches the opening animation and the moving Home banner.
export type Motion = { opened: boolean; opening: string | null; banner: 'moving' | 'still' | 'own' | 'none' };

/** In the page: clicks the bubble and watches for up to 4 seconds. */
export const MOTION_JS = `(async () => {
  const h = document.querySelector('[data-front-desk-chat]'), root = h && h.shadowRoot;
  const bubble = root && root.querySelector('button.bubble');
  const out = { opened: false, opening: null, banner: 'none' };
  if (!bubble) return out;
  bubble.click();
  let home = false;
  const end = performance.now() + 4000;
  while (performance.now() < end) {
    const panel = root.querySelector('#fd-panel');
    if (panel && panel.getBoundingClientRect().height > 0) {
      out.opened = true;
      for (const a of panel.getAnimations()) if (/^fd(circ|spring|fade)$/.test(a.animationName || '')) out.opening = a.animationName;
      // The chat opens on its messages: once the opening was seen (or a second passed), go to Home, where the banner is.
      if (!home && (out.opening || performance.now() > end - 3000)) { home = true; const tab = panel.querySelector('.tabs button'); if (tab) tab.click(); }
      const fx = home && panel.querySelector('.fx');
      if (fx && fx.getClientRects().length) {
        const own = fx.classList.contains('plain') || fx.classList.contains('photo');
        const moves = fx.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
        out.banner = own ? 'own' : moves ? 'moving' : 'still';
      }
    }
    if (out.opening && (out.banner === 'moving' || out.banner === 'own')) break;
    await new Promise((r) => setTimeout(r, 15));
  }
  return out;
})()`;

export const MOTION_NAMES = { opening: 'the chat opens with its animation', banner: 'the Home banner moves' } as const;

/** The checks. Nothing when it couldn't be measured (the chat never opened: other checks say so). A client's own plain or photo banner, or no Home, isn't a fail. */
export function motionChecks(m: Motion | null): { name: string; pass: boolean; detail: string }[] {
  if (!m || !m.opened) return [];
  const out: { name: string; pass: boolean; detail: string }[] = [{ name: MOTION_NAMES.opening, pass: m.opening !== null, detail: m.opening ? 'it plays' : 'the chat appears with no opening animation' }];
  if (m.banner === 'moving' || m.banner === 'still') out.push({ name: MOTION_NAMES.banner, pass: m.banner === 'moving', detail: m.banner === 'moving' ? 'it moves' : 'the moving banner stands still' });
  return out;
}
