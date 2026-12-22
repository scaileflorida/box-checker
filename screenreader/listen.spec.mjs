// A real screen reader (NVDA, the free one most blind Windows visitors use) walks our quote form, our booking form
// and the chat box, and this checks what it says out loud. Nothing is sent anywhere: every form answer and chat reply
// is played back from here, and anything else a page tries to send is stopped.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { nvdaTest as test } from '@guidepup/playwright';
import { expect } from '@playwright/test';

const SITE = process.env.FORM_SITE || 'https://scailehq.com';
const ENGINE = process.env.LIVE_ENGINE || 'https://scaile-engine.scaileflorida.workers.dev';
const KEY = process.env.LIVE_CHAT_KEY || 'pk_fe019ca47e645e8a2c06cc81';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const slots = [];
for (let d = 1; d < 5; d++) for (const h of [14, 15, 16]) { const s = Date.UTC(2027, 0, 3 + d, h); slots.push({ start: s, end: s + 18e5 }); }
// Stands in for the outside "are you human" box, whose answer only our played-back forms ever see.
const HUMAN = `window.turnstile={render(e,o){setTimeout(()=>o.callback&&o.callback('test'),50);return'1'},reset(){},remove(){},execute(){},getResponse(){return'test'}};
const f=new URL(document.currentScript.src).searchParams.get('onload');if(f&&window[f])window[f]();`;

async function playback(page) {
  await page.route('**/*', (r) => {
    const q = r.request(), u = q.url();
    if (/\/api\/slots/.test(u)) return r.fulfill({ json: { slots } });
    if (/\/api\/book$/.test(u)) return r.fulfill({ json: { ok: true, booking: { id: 'x', start: slots[0].start, end: slots[0].end, meet: 'https://meet.google.com/x', invite: false } } });
    if (/\/api\/quote$/.test(u)) return r.fulfill({ json: { ok: true } });
    if (/turnstile\/.*api\.js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: HUMAN });
    if (/\/v1\/chat\/[^/]+\/messages$/.test(u) && q.method() === 'POST') {
      const say = [{ type: 'conversation', conversationId: 'x', language: 'en' }, { type: 'text', text: 'We open at 8 in the morning.' }, { type: 'done' }];
      return r.fulfill({ contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: say.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
    }
    if (q.method() !== 'GET' && q.method() !== 'OPTIONS') return r.abort();
    if (new URL(u).origin === new URL(SITE).origin || u.startsWith('http://127.0.0.1') || !/widget\.js/.test(u) || u.startsWith(ENGINE + '/widget.js?t')) return r.continue();
    return r.abort(); // the forms are heard without the chat box
  });
}

/** Does something, waits for the voice to settle, and returns what was said. */
const hear = (nvda, title) => async (what, act, ms = 1200) => {
  await nvda.clearSpokenPhraseLog();
  await act();
  await pause(ms);
  await nvda.lastSpokenPhrase();
  const said = (await nvda.spokenPhraseLog()).filter(Boolean).join(' | ');
  console.log(`[${title}] ${what} => ${said.slice(0, 600)}`);
  return said;
};

/** Every field and button a person can reach in this step, by its own name on the page. */
async function walk(page, listen, scope) {
  const all = page.locator(`${scope} :is(input,select,textarea,button,a[href]):visible:not([tabindex="-1"]):not([disabled])`);
  const n = Math.min(await all.count(), 14);
  const silent = [];
  for (let i = 0; i < n; i++) {
    const it = all.nth(i);
    const name = await it.evaluate((e) => (e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.innerText || '').replace(/\s+/g, ' ').trim());
    const said = await listen(`"${name.slice(0, 50)}"`, () => it.focus(), 500);
    const word = (name.match(/[A-Za-z]{3,}/) || [''])[0].toLowerCase();
    if (!said || (word && !said.toLowerCase().includes(word))) silent.push(name || `item ${i} has no name`);
  }
  expect.soft(silent, 'read without their name').toEqual([]);
}

const submit = (page, nvda) => async () => { await page.locator('form button[type=submit]').last().focus(); await nvda.press('Enter'); };

for (const [title, path] of [['quote', '/quote'], ['booking', '/book']]) {
  test(`${title} form`, async ({ page, nvda }) => {
    await playback(page);
    await page.goto(SITE + path, { waitUntil: 'load' });
    await page.locator('form button[type=submit]').last().waitFor();
    await nvda.navigateToWebContent();
    const listen = hear(nvda, title), next = submit(page, nvda);
    const step = async (name) => {
      const h = await page.evaluate(() => document.activeElement?.innerText?.trim().slice(0, 40) || '');
      return { name, h };
    };
    await walk(page, listen, 'form');
    const empty = await listen('continue with nothing chosen', next, 2000);
    expect.soft(empty.length, 'an unfinished step says something').toBeGreaterThan(0);
    const pick = page.locator('.pick button').first();
    if (await pick.count()) { await listen('choose the first option', async () => { await pick.focus(); await nvda.press('Space'); }); }
    const two = await listen('go to step 2', next, 2000);
    let at = await step(2);
    expect.soft(two.toLowerCase(), `step 2 is announced (${at.h})`).toContain(at.h.toLowerCase().slice(0, 15));
    await walk(page, listen, 'form');
    const time = page.locator('.slots button').first();
    if (await time.count()) await listen('choose a time', async () => { await time.focus(); await nvda.press('Space'); });
    const three = await listen('go to step 3', next, 2000);
    at = await step(3);
    expect.soft(three.toLowerCase(), `step 3 is announced (${at.h})`).toContain(at.h.toLowerCase().slice(0, 15));
    await walk(page, listen, 'form');
    const wrong = await listen('send with empty fields', next, 2000);
    expect.soft(wrong, 'the empty field is announced as a mistake').toMatch(/invalid|required|enter|please|add|need/i);
    await page.fill('[autocomplete=name]', 'Example Person');
    await page.fill('[autocomplete=email]', 'a@example.com');
    await page.fill('[autocomplete=tel]', '3055550100');
    const done = await listen('send', next, 3000);
    at = await step('done');
    expect.soft(at.h, 'the done screen takes over').not.toBe('');
    expect.soft(done.toLowerCase(), `the done screen is announced (${at.h})`).toContain(at.h.toLowerCase().slice(0, 12));
  });
}

test('chat box', async ({ page, nvda }) => {
  const html = readFileSync(new URL('../src/live-page.html', import.meta.url), 'utf8').replace('<!--CHAT-BOX-->', `<script src="${ENGINE}/widget.js?t" data-key="${KEY}" async></script>`);
  const site = createServer((q, r) => { r.writeHead(q.url === '/' ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(q.url === '/' ? html : ''); });
  await new Promise((ok) => site.listen(8765, '127.0.0.1', ok));
  try {
    await playback(page);
    await page.goto('http://127.0.0.1:8765/', { waitUntil: 'load' });
    const bubble = page.locator('button.bubble');
    await bubble.waitFor({ timeout: 30000 });
    await nvda.navigateToWebContent();
    const listen = hear(nvda, 'chat');
    expect.soft(await listen('the chat button', () => bubble.focus()), 'the chat button has a name').toMatch(/button/i);
    expect.soft(await listen('open it', () => nvda.press('Enter'), 2500), 'the open chat is announced').toMatch(/dialog/i);
    await walk(page, listen, '#fd-panel');
    const box = page.locator('#fd-panel textarea:visible');
    if (!(await box.count())) {
      const start = page.locator('#fd-panel button:visible', { hasText: /message|question|chat/i }).first();
      await listen('start a chat', async () => { await start.focus(); await nvda.press('Enter'); }, 2000);
      await walk(page, listen, '#fd-panel');
    }
    await box.first().focus();
    await page.keyboard.insertText('When do you open?');
    const reply = await listen('ask a question', () => nvda.press('Enter'), 5000);
    expect.soft(reply, 'the reply is read out by itself').toMatch(/8 in the morning/i);
    await listen('close it with Escape', () => nvda.press('Escape'), 1500);
    const back = await page.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot) e = e.shadowRoot.activeElement; return e?.className || ''; });
    expect.soft(back, 'closing goes back to the chat button').toContain('bubble');
  } finally { site.close(); }
});
