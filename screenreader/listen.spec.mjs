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
  await page.route('**/*', async (r) => {
    const q = r.request(), u = q.url();
    if (/\/api\/slots/.test(u)) return r.fulfill({ json: { slots } });
    if (/\/api\/book$/.test(u)) return r.fulfill({ json: { ok: true, booking: { id: 'x', start: slots[0].start, end: slots[0].end, meet: 'https://meet.google.com/x', invite: false } } });
    if (/\/api\/quote$/.test(u)) return r.fulfill({ json: { ok: true } });
    if (/turnstile\/.*api\.js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: HUMAN });
    if (/\/v1\/chat\/[^/]+\/messages$/.test(u) && q.method() === 'POST') {
      const say = [{ type: 'conversation', conversationId: 'x', language: 'en' }, { type: 'text', text: 'We open at 8 in the morning.' }, { type: 'done' }];
      return r.fulfill({ contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: say.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
    }
    // The chat's own "are you human" step can't pass on a robot, so this copy of the settings leaves it out.
    if (q.method() === 'GET' && /\/v1\/chat\/pk_[a-z0-9]+(\?|$)/.test(u)) {
      const a = await r.fetch(), j = await a.json();
      delete j.check; if (j.box) delete j.box.check;
      return r.fulfill({ response: a, json: j });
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

/** Moves through this step with the real Tab key, the way a blind visitor does, and checks each stop is read by its
 * own name. (Focus moved by a script is never spoken into the log, so only real key presses count.) */
async function walk(page, nvda, listen, scope) {
  const stops = page.locator(`${scope} :is(input,select,textarea,button,a[href]):visible:not([tabindex="-1"]):not([disabled])`);
  await stops.first().focus();
  await nvda.press('Shift+Tab');
  const silent = [], seen = [];
  for (let i = 0; i < 24; i++) {
    const said = await listen(`Tab ${i + 1}`, () => nvda.press('Tab'), 900);
    const at = await page.evaluate((sel) => {
      let e = document.activeElement;
      while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
      if (!e || !e.closest(sel)) return null;
      window.__n ||= new Map(); if (!window.__n.has(e)) window.__n.set(e, window.__n.size);
      const all = [...e.closest(sel).querySelectorAll('input,select,textarea,button,a[href]')].filter((x) => x.checkVisibility() && x.tabIndex >= 0 && !x.disabled);
      return { id: window.__n.get(e), last: e === all.at(-1), name: (e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.innerText || '').replace(/\s+/g, ' ').trim() };
    }, scope);
    if (!at || seen.includes(at.id)) { if (seen.length) break; continue; }
    seen.push(at.id);
    const word = (at.name.match(/[A-Za-z]{3,}/) || [''])[0].toLowerCase();
    const named = (t) => t.toLowerCase().replace(/\s+/g, '').includes(word);
    // On entering a new part of the page the log keeps only the first thing said ("main landmark"), so ask NVDA to
    // read the item again, as a visitor would (Insert+Tab).
    let again = '';
    if (at.name && !named(said)) again = await listen(`Tab ${i + 1}, read again`, () => nvda.perform(nvda.keyboardCommands.reportCurrentFocus), 900);
    if (!at.name || !(named(said) || named(again))) silent.push(`${at.name.slice(0, 50) || 'no name'} (heard: ${(again || said).slice(0, 60)})`);
    if (at.last) break; // one more Tab would leave the page for the browser's own buttons, and stay there
  }
  expect.soft(seen.length, 'the Tab key reaches the fields').toBeGreaterThan(1);
  expect.soft(silent, 'read without their name').toEqual([]);
}

/** Words only: the voice skips dots and dashes. */
const plain = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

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
    await walk(page, nvda, listen, 'form');
    // The quote form needs a service first; the booking form lets a visitor skip that question.
    if (title === 'quote') expect.soft(await listen('continue with nothing chosen', next, 2000), 'an unfinished step says so').toMatch(/pick at least one/i);
    const pick = page.locator('.pick button').first();
    if (await pick.count()) { await listen('choose the first option', async () => { await pick.focus(); await nvda.press('Space'); }); }
    const two = await listen('go to step 2', next, 2000);
    let at = await step(2);
    expect.soft(plain(two), `step 2 is announced (${at.h})`).toContain(plain(at.h));
    await walk(page, nvda, listen, 'form');
    const time = page.locator('.slots button').first();
    if (await time.count()) await listen('choose a time', async () => { await time.focus(); await nvda.press('Space'); });
    const three = await listen('go to step 3', next, 2000);
    at = await step(3);
    expect.soft(plain(three), `step 3 is announced (${at.h})`).toContain(plain(at.h));
    await walk(page, nvda, listen, 'form');
    const wrong = await listen('send with empty fields', next, 2000);
    expect.soft(wrong, 'the empty field is announced as a mistake').toMatch(/invalid|required|enter|please|add|need/i);
    await page.fill('[autocomplete=name]', 'Example Person');
    await page.fill('[autocomplete=email]', 'a@example.com');
    await page.fill('[autocomplete=tel]', '3055550100');
    const done = await listen('send', async () => { await next(); await page.locator('form').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {}); }, 3000);
    at = await step('done');
    expect.soft(at.h, 'the done screen takes over').not.toBe('');
    expect.soft(plain(done), `the done screen is announced (${at.h})`).toContain(plain(at.h));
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
    await bubble.focus();
    await nvda.press('Shift+Tab');
    expect.soft(await listen('the chat button', () => nvda.press('Tab')), 'the chat button has a name').toMatch(/chat.*button/i);
    await bubble.focus();
    expect.soft(await listen('open it', () => nvda.press('Enter'), 2500), 'the open chat is announced').toMatch(/dialog/i);
    await walk(page, nvda, listen, '#fd-panel');
    const box = page.locator('#fd-panel textarea:visible');
    if (!(await box.count())) {
      const start = page.locator('#fd-panel button:visible', { hasText: /message|question|chat/i }).first();
      await listen('start a chat', async () => { await start.focus(); await nvda.press('Enter'); }, 2000);
      await walk(page, nvda, listen, '#fd-panel');
    }
    await box.first().focus();
    await page.keyboard.insertText('When do you open?');
    const reply = await listen('ask a question', () => nvda.press('Enter'), 5000);
    expect.soft(reply, 'the reply is read out by itself').toMatch(/8 in the morning/i);
    // NVDA keeps the first Escape for itself (it leaves typing mode); the second one reaches the page.
    const closed = async () => !(await page.locator('#fd-panel').isVisible());
    await listen('Escape', () => nvda.press('Escape'), 1500);
    if (!(await closed())) await listen('Escape again', () => nvda.press('Escape'), 1500);
    expect.soft(await closed(), 'Escape closes the chat').toBe(true);
    const back = await page.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot) e = e.shadowRoot.activeElement; return e?.className || ''; });
    expect.soft(back, 'closing goes back to the chat button').toContain('bubble');
  } finally { site.close(); }
});
