// Guard (Dec 21): on a website with a cookie notice, the robot declines it like a visitor and fails when the chat box
// disappears. Example pages only, in a real browser. Runs in the Test workflow.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';
import { chromium } from 'playwright';

const { declineCheck } = await tsImport('./decline.ts', import.meta.url);
const CHECK_JS = readFileSync(new URL('check.js', import.meta.url), 'utf8').replace(/^(\s*\/\/.*\n)+/, '');
const SHOWS = "!!(document.querySelector('[data-front-desk-chat]') || {}).shadowRoot";
const BOX = `<script>
  if (!localStorage.blocked) { const h = document.createElement('div'); h.setAttribute('data-front-desk-chat', '');
    h.attachShadow({ mode: 'open' }).innerHTML = '<button class="bubble" style="position:fixed;right:16px;bottom:16px;width:60px;height:60px">Chat</button>';
    document.body.appendChild(h); }
</script>`;
const notice = (buttons, style = 'position:fixed;left:0;right:0;bottom:0;padding:20px;background:#eee') =>
  `<div id="n" style="${style}"><p>We use cookies on the Example website. <a href="/policy">Decline cookies policy</a></p>${buttons}</div>`;
const HIDE = "document.querySelector('[data-front-desk-chat]').remove();n.remove()";
let browser;
before(async () => {
  const own = '/opt/pw-browsers/chromium';
  browser = await chromium.launch(existsSync(own) ? { executablePath: own } : {});
});
after(() => browser?.close());

async function run(body, size = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: size });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body><h1>Example Cool Air</h1>${body}</body></html>` }));
  await page.goto('https://example.test/');
  const checks = await declineCheck(page, CHECK_JS, SHOWS);
  const url = page.url();
  await ctx.close();
  assert.equal(url, 'https://example.test/', 'the check must not leave the page');
  return checks;
}

// Side by side: each page mostly waits for the box to settle, in its own private window, so nobody disturbs another.
describe('cookie notice', { concurrency: true }, () => {
test('declining that hides the chat box fails', async () => {
  const [c] = await run(BOX + notice(`<button>Accept all</button><button onclick="${HIDE}">Decline</button>`));
  assert.equal(c.pass, false); assert.match(c.detail, /pressing "Decline".*bubble is gone/);
});
test('declining that leaves the chat box passes', async () => {
  await Promise.all(['Reject all', 'Decline All Cookies', 'Only necessary', 'Use necessary cookies only', 'Rechazar todas', 'Solo necesarias', 'No, thanks', 'Deny', 'Reject non-essential'].map(async (words) => {
    const [c] = await run(BOX + notice(`<button>Accept</button><button onclick="n.remove()">${words}</button>`));
    assert.ok(c, words + ' was not pressed'); assert.equal(c.pass, true, c.detail);
  }));
});
test('a notice that stays over the bubble fails', async () => {
  const [c] = await run(BOX + notice('<button>Decline</button>', 'position:fixed;inset:0;z-index:9;background:#eee'));
  assert.equal(c.pass, false); assert.match(c.detail, /covered by/);
});
test('a page that loads again after declining is checked on the new page', async () => {
  const page = (code) => BOX + `<script>if (!localStorage.done) document.write(${JSON.stringify(notice(`<button onclick="${code}location.reload()">Decline</button>`))})</script>`;
  const [[gone], [kept]] = await Promise.all([run(page('localStorage.done=1;localStorage.blocked=1;')), run(page('localStorage.done=1;'))]);
  assert.equal(gone.pass, false);
  assert.equal(kept.pass, true, kept.detail);
});
test('a notice inside its own shadow root is found', async () => {
  const [c] = await run(BOX + `<div id="uc"></div><script>
    const r = uc.attachShadow({ mode: 'open' }); r.innerHTML = '<div style="position:fixed;left:0;bottom:0">We use cookies <button>Deny</button></div>';
    r.querySelector('button').onclick = () => { document.querySelector('[data-front-desk-chat]').remove(); uc.remove(); };</script>`);
  assert.equal(c.pass, false);
});
test('no notice, no decline button, or another "Decline" on the page: nothing is pressed', async () => {
  assert.deepEqual(await run(BOX), []);
  assert.deepEqual(await run(BOX + notice('<button>Accept</button><button>Manage</button>')), []);
  assert.deepEqual(await run(BOX + '<form><p>Your quote</p><button>Decline</button></form>'), []);
});
});
