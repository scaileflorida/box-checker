// The iPhone check, inside the page: runs in real iPhone Safari (Apple's iOS Simulator) and reports to
// the Mac it runs on (scripts/iphone-check/run.ts). It looks for the four problems the owner found on an
// iPhone on December 3: page zoom, the message box under the keyboard, the page behind moving, the keyboard
// jumping up on open. Plain JavaScript that Safari runs as it is.
(function () {
  var errors = [];
  window.addEventListener('error', function (e) { errors.push(String(e.message || e)); });
  window.addEventListener('unhandledrejection', function (e) { errors.push('promise: ' + String(e.reason)); });
  var R = { userAgent: navigator.userAgent, screen: screen.width + 'x' + screen.height, checks: [] };
  function ok(name, pass, detail) { R.checks.push({ name: name, pass: !!pass, detail: detail === undefined ? '' : String(detail) }); }
  // Only talks to the Mac this runs on. A connection that drops there (Dec 30: one picture, before the chat was even
  // opened) says nothing about the chat box, so it is tried twice more. An answer that never comes still fails.
  async function post(path, body) {
    for (var n = 0; ; n++) {
      try { return await (await fetch(path, { method: 'POST', body: body === undefined ? '' : JSON.stringify(body) })).text(); } catch (e) { if (n === 2) throw e; await wait(1000); }
    }
  }
  function wait(ms) { return new Promise(function (done) { setTimeout(done, ms); }); }
  // A slow Mac says "wait" while it takes the picture. `lost`: it never answered, so the check stopped halfway because of the Mac.
  async function shot(name) {
    try { for (var i = 0; i < 6 && await post('/shot?name=' + name) === 'wait'; i++); } catch (e) { R.lost = true; throw e; }
  }
  function px(n) { return Math.round(n); }

  async function run() {
    var host = null, root = null, bubble = null;
    for (var i = 0; i < 150 && !bubble; i++) {
      host = document.querySelector('[data-front-desk-chat]');
      root = host && host.shadowRoot;
      bubble = root && root.querySelector('button.bubble');
      if (!bubble) await wait(100);
    }
    ok('the chat box shows on the page', bubble, bubble ? 'bubble found' : 'no bubble after 15 seconds');
    if (!bubble) return;
    var vv = window.visualViewport;
    ok('the page starts at normal size (not zoomed)', vv && Math.abs(vv.scale - 1) < 0.01, vv ? 'scale ' + vv.scale : 'no visualViewport');
    ok('Safari reports a touch screen', matchMedia('(pointer: coarse)').matches, 'pointer: coarse = ' + matchMedia('(pointer: coarse)').matches);

    document.body.style.minHeight = '3000px';
    // A slow Mac can take a while to scroll: on Dec 21 the position was read too early (0), and the two checks on the
    // page behind failed for nothing. So wait until the page is there and stays there.
    var y0 = -1;
    for (var t = 0, still = 0; t < 100 && still < 3; t++) {
      if (Math.abs(window.scrollY - 600) > 1) { still = 0; window.scrollTo(0, 600); } else still++;
      await wait(200);
    }
    if (still < 3) throw new Error('the sample page never scrolled (at ' + px(window.scrollY) + ')');
    await shot('closed');
    y0 = window.scrollY;

    bubble.click();
    await wait(1200);
    var panel = root.getElementById('fd-panel'), input = root.getElementById('fd-input');
    ok('the chat opens', panel && !panel.hidden, panel ? 'hidden = ' + panel.hidden : 'no panel');

    // Under 481 px wide the chat covers the screen. Wider (an open folding phone) it is a floating window by design
    // (the engine's own SMALL rule, widget.ts): there it must be fully on screen, and the page stays usable behind it.
    var full = matchMedia('(max-width: 480px), (max-height: 500px)').matches;

    // 1. iPhones zoom the whole page when a field's text is under 16px.
    var small = [];
    root.querySelectorAll('textarea, input[type=text], input[type=tel], input[type=email]').forEach(function (n) {
      var size = parseFloat(getComputedStyle(n).fontSize);
      if (size < 16) small.push((n.id || n.name || n.tagName.toLowerCase()) + ' ' + size + 'px');
    });
    ok('every text field is at least 16px (no iPhone zoom)', small.length === 0, small.length ? small.join(', ') : 'message box ' + getComputedStyle(input).fontSize);

    // 4. Opening moves focus to the chat itself, not the message box (no keyboard over the greeting).
    var a = root.activeElement;
    if (full) ok('opening puts focus on the chat, not the message box (no keyboard jumping up)', a === panel, a ? (a.id || a.className) : 'nothing focused');

    // 3. The page behind is held where it was.
    var lock = document.documentElement.style.overflow;
    ok(full ? 'the page behind is held in place' : 'the page behind stays usable and does not jump', lock === (full ? 'hidden' : '') && Math.abs(window.scrollY - y0) <= 1, 'overflow "' + lock + '", scrolled ' + px(window.scrollY) + ' (was ' + px(y0) + ')');
    var log = root.querySelector('.log');
    ok('swipes in the chat stop at the chat', log && getComputedStyle(log).overscrollBehaviorY === 'contain', log ? getComputedStyle(log).overscrollBehaviorY : 'no log');

    // 2. The chat fills the part of the screen Safari shows, so the keyboard can't cover the message box.
    var pr = panel.getBoundingClientRect(), ir = input.getBoundingClientRect();
    if (full) ok('the chat fills the visible screen', vv && Math.abs(pr.top - vv.offsetTop) <= 1 && Math.abs(pr.height - vv.height) <= 1,
      'chat top ' + px(pr.top) + ' height ' + px(pr.height) + '; visible top ' + px(vv.offsetTop) + ' height ' + px(vv.height));
    else ok('the floating chat is fully on screen', vv && pr.top >= vv.offsetTop && pr.left >= 0 && pr.bottom <= vv.offsetTop + vv.height && pr.height >= 300,
      'chat ' + px(pr.top) + ' to ' + px(pr.bottom) + ' of ' + px(vv.height) + ', left ' + px(pr.left));
    ok('the message box is fully on screen', ir.top >= 0 && ir.bottom <= vv.offsetTop + vv.height + 1, 'message box ' + px(ir.top) + ' to ' + px(ir.bottom) + ' of ' + px(vv.offsetTop + vv.height));
    ok('nothing sticks out sideways', document.documentElement.scrollWidth <= window.innerWidth + 1 && pr.right <= window.innerWidth + 1,
      'page ' + document.documentElement.scrollWidth + ', chat right edge ' + px(pr.right) + ', screen ' + window.innerWidth);

    // Accessibility, in Safari's own engine (axe-core, served by the Mac).
    try {
      await new Promise(function (done, fail) { var s = document.createElement('script'); s.src = '/axe.js'; s.onload = done; s.onerror = fail; document.head.appendChild(s); });
      var res = await window.axe.run({ include: [['[data-front-desk-chat]']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
      ok('accessibility (axe-core, WCAG 2.2 AA)', res.violations.length === 0, res.violations.map(function (v) { return v.id; }).join(', ') || 'no problems');
    } catch (e) {
      ok('accessibility (axe-core, WCAG 2.2 AA)', false, 'axe-core did not load: ' + e);
    }
    await shot('open');

    // The close X (class cx). Not "the first header button": with Home on, that is the back arrow (Dec 19: the
    // live check on Example Cool Air, Home on, pressed Back and the box stayed open).
    var close = root.querySelector('.panel header button.cx');
    close.click();
    await wait(800);
    ok('closing puts the page back where it was', document.documentElement.style.overflow === '' && Math.abs(window.scrollY - y0) <= 1, 'overflow "' + document.documentElement.style.overflow + '", scrolled ' + px(window.scrollY));
    ok('closing clears the chat\'s size', panel.style.top + panel.style.height === '', panel.style.top + ' ' + panel.style.height);
  }

  window.addEventListener('load', function () {
    run().catch(function (e) { ok('the check finished', false, e && e.stack ? e.stack : String(e)); }).then(function () {
      ok('no script errors on the page', errors.length === 0, errors.join(' | ') || 'none');
      return post('/result', R);
    });
  });
})();
