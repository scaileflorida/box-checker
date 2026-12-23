// The design job's checks on one device, inside the client's website, with the new design on it (the custom
// design add-on, stage 3). runner.ts calls it twice: { phase: 'open' } checks the bubble and
// opens the chat (then the runner takes the "chat open" picture), { phase: 'close' } closes it again. Then, on a
// website with a cookie notice, { phase: 'decline' } presses its "decline" and { phase: 'declined' } looks for the
// bubble again (decline.ts): a cookie tool must not hide the chat box (Dec 21).
// Plain JavaScript that every browser runs as it is. Each check: { name, pass, detail }.
(async function (o) {
  var R = [];
  function ok(name, pass, detail) { R.push({ name: name, pass: !!pass, detail: detail === undefined ? '' : String(detail).slice(0, 480) }); }
  function wait(ms) { return new Promise(function (done) { setTimeout(done, ms); }); }
  function px(n) { return Math.round(n); }
  function box(r) { return px(r.left) + ',' + px(r.top) + ' to ' + px(r.right) + ',' + px(r.bottom); }
  var W = document.documentElement.clientWidth || window.innerWidth, H = window.innerHeight;
  var vv = window.visualViewport, vh = vv ? vv.height : H, vt = vv ? vv.offsetTop : 0;
  var host = document.querySelector('[data-front-desk-chat]'), root = host && host.shadowRoot;
  var bubble = root && root.querySelector('button.bubble');
  function ours(n) { return !!(n && n.closest && n.closest('[data-front-desk-chat]')); }
  function what(n) { return ((n.innerText || n.getAttribute('aria-label') || n.tagName.toLowerCase()) + '').trim().replace(/\s+/g, ' ').slice(0, 40); }
  var COOKIE = /cookie|consent|gdpr|privacy choices|we use cookies/i;

  if (o.phase === 'close') {
    // The close X (class cx). Not "the first header button without aria-controls": with Home on, that is the
    // back arrow, so the chat never closed and every device failed "the chat closes" (Dec 21). Same fix as live-check.js.
    var close = root && root.querySelector('.panel header button.cx');
    if (close) close.click();
    await wait(700);
    var p2 = root && root.getElementById('fd-panel');
    ok('the chat closes', p2 && p2.hidden, p2 ? 'hidden = ' + p2.hidden : 'no chat');
    ok('the page scrolls again after closing', document.documentElement.style.overflow === '', 'overflow "' + document.documentElement.style.overflow + '"');
    return R;
  }

  if (o.phase === 'decline') {
    // Returns what it pressed ({ pressed }), or null: no notice, or no "decline" on it. Never a check by itself.
    // Whole-label words only, so "Manage" or a link to the cookie policy is never pressed. EN and ES.
    var NO = /^(no,? thanks|no,? gracias|no|(decline|reject|refuse|deny|disagree|opt out|rechazar|rechazo|denegar|declinar)( (all|todo|todas|todos|optional|non-?essential|opcionales))?( ?(cookies|las cookies))?|(i )?do not (accept|consent|agree)|(rechazar|no aceptar) .{0,20}|(use |accept |allow |usar |aceptar |permitir )?(only )?(solo |sólo )?(las )?(strictly )?(necessary|essential|required|necesarias|esenciales)( cookies)?( only)?|(solo|sólo|only) .{0,24}(necessary|essential|required|necesarias|esenciales)( cookies)?|continue without (accepting|agreeing|consent)|continuar sin aceptar)$/i;
    var buttons = [];
    var walk = function (top, inNotice) {
      var els = top.querySelectorAll('*');
      for (var a = 0; a < els.length && a < 8000; a++) {
        var el = els[a]; if (ours(el)) continue;
        // Some cookie tools draw themselves inside an open shadow root (Usercentrics).
        if (el.shadowRoot) walk(el.shadowRoot, inNotice || COOKIE.test(el.id + ' ' + el.tagName + ' ' + (el.shadowRoot.textContent || '').slice(0, 3000)));
        if (!el.matches('button, [role=button], input[type=button], input[type=submit], a')) continue;
        var href = el.tagName === 'A' ? el.getAttribute('href') : null;
        if (href && !/^(#|javascript:)/i.test(href)) continue;
        var words = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').replace(/[.!×✕]+$/, '').trim();
        if (!NO.test(words)) continue;
        var bx = el.getBoundingClientRect(), cs = getComputedStyle(el);
        if (!bx.width || !bx.height || cs.visibility === 'hidden' || bx.bottom <= 0 || bx.top >= H || bx.right <= 0 || bx.left >= W) continue;
        var found = inNotice;
        for (var up = el.parentElement; up && up !== document.body && !found; up = up.parentElement) {
          var us = getComputedStyle(up);
          if (us.position !== 'fixed' && us.position !== 'sticky' && us.position !== 'absolute' && up.getAttribute('role') !== 'dialog' && up.tagName !== 'DIALOG') continue;
          if (COOKIE.test((up.innerText || '').slice(0, 1500))) found = true;
        }
        if (found) buttons.push([el, words]);
      }
    };
    walk(document, false);
    if (!buttons.length) return null;
    buttons[0][0].click();
    return { pressed: buttons[0][1].slice(0, 40) };
  }

  if (o.phase === 'declined') {
    // The same bubble a visitor needs, after "decline": there, visible, on the screen and with nothing over it.
    var after = 'after pressing "' + o.pressed + '" on the website’s cookie notice, ', shown = false, why = 'the chat bubble is gone. The website’s cookie tool is blocking the chat box: a new design can’t fix this, the website’s cookie setting can';
    if (bubble) {
      var ar = bubble.getBoundingClientRect(), hs = getComputedStyle(host), as = getComputedStyle(bubble);
      if (!ar.width || !ar.height || hs.display === 'none' || hs.visibility === 'hidden' || as.visibility === 'hidden' || parseFloat(hs.opacity) < 0.1) why = 'the chat bubble is there but hidden';
      else if (ar.left < -1 || ar.top < -1 || ar.right > W + 1 || ar.bottom > H + 1) why = 'the bubble is off the screen, at ' + box(ar);
      else {
        var over = document.elementFromPoint((ar.left + ar.right) / 2, (ar.top + ar.bottom) / 2);
        if (over && !ours(over)) why = 'the bubble is covered by ' + what(over);
        else { shown = true; why = 'the bubble still shows'; }
      }
    }
    ok('the chat box still shows after declining cookies', shown, after + why);
    return R;
  }

  ok('the chat box shows on the page', bubble, bubble ? 'bubble found' : 'no chat bubble');
  if (!bubble) return R;
  var br = bubble.getBoundingClientRect();
  ok('the bubble is fully on the screen', br.left >= -1 && br.top >= -1 && br.right <= W + 1 && br.bottom <= H + 1, 'bubble ' + box(br) + ' on a ' + W + '×' + H + ' screen');

  // The website's own fixed things (a "Call now" bar, a "Text us" button, another chat): the bubble must not sit on them.
  var hits = [], all = document.body.getElementsByTagName('*');
  for (var i = 0; i < all.length && i < 6000; i++) {
    var e = all[i]; if (ours(e)) continue;
    var st = getComputedStyle(e);
    if (st.position !== 'fixed' && st.position !== 'sticky') continue;
    if (st.visibility === 'hidden' || st.display === 'none' || parseFloat(st.opacity) <= 0.05) continue;
    var r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.width * r.height > 0.6 * W * H) continue;
    if (COOKIE.test((e.innerText || '').slice(0, 600))) continue;
    var overlapX = Math.min(r.right, br.right) - Math.max(r.left, br.left), overlapY = Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top);
    if (overlapX > 2 && overlapY > 2) hits.push(what(e) + ' at ' + box(r));
  }
  ok('the bubble is clear of the website’s own buttons and bars', hits.length === 0, hits.join('; ') || 'nothing in the way');

  // A cookie notice is left out above (it goes away once answered), but while it shows, its buttons must be reachable.
  // Only what a visitor would see there counts: the topmost thing at the middle of the overlap, with the box left out
  // (elementsFromPoint; the box turns clicks back on for its bubble, so hiding it from clicks wouldn't work).
  var under = [], ctl = document.body.querySelectorAll('a[href], button, [role=button], input, select');
  for (var k = 0; k < ctl.length && k < 3000; k++) {
    var c = ctl[k]; if (ours(c)) continue;
    var cr = c.getBoundingClientRect(); if (!cr.width || !cr.height) continue;
    var ox = Math.min(cr.right, br.right) - Math.max(cr.left, br.left), oy = Math.min(cr.bottom, br.bottom) - Math.max(cr.top, br.top);
    if (ox <= 2 || oy <= 2) continue;
    var cx = (Math.max(cr.left, br.left) + Math.min(cr.right, br.right)) / 2, cy = (Math.max(cr.top, br.top) + Math.min(cr.bottom, br.bottom)) / 2;
    var stack = document.elementsFromPoint(cx, cy), seenTop = null;
    for (var q = 0; q < stack.length; q++) if (!ours(stack[q])) { seenTop = stack[q]; break; }
    if (!seenTop || !(seenTop === c || c.contains(seenTop)) || parseFloat(getComputedStyle(c).opacity) < 0.1) continue;
    for (var n = c; n && n !== document.body; n = n.parentElement) {
      var ns = getComputedStyle(n);
      if ((ns.position === 'fixed' || ns.position === 'sticky') && COOKIE.test((n.innerText || '').slice(0, 600))) { under.push(what(c) + ' at ' + box(cr)); break; }
    }
  }
  ok('the bubble is clear of the cookie notice’s buttons', under.length === 0, under.join('; ') || 'no cookie notice buttons under the bubble');

  host.style.display = 'none';
  var sw0 = document.documentElement.scrollWidth;
  host.style.display = '';

  bubble.click();
  await wait(1000);
  var panel = root.getElementById('fd-panel'), input = root.getElementById('fd-input');
  ok('the chat opens', panel && !panel.hidden, panel ? 'hidden = ' + panel.hidden : 'no chat');
  if (!panel || panel.hidden) return R;
  vv = window.visualViewport; vh = vv ? vv.height : H; vt = vv ? vv.offsetTop : 0;
  var pr = panel.getBoundingClientRect(), ir = input ? input.getBoundingClientRect() : null;
  ok('the open chat fits on the screen', pr.left >= -1 && pr.top >= vt - 1 && pr.right <= W + 1 && pr.bottom <= vt + vh + 1, 'chat ' + box(pr) + ' on a ' + W + '×' + px(vh) + ' screen');
  ok('the message box is on the screen', ir && ir.top >= vt - 1 && ir.bottom <= vt + vh + 1 && ir.left >= -1 && ir.right <= W + 1, ir ? 'message box ' + box(ir) : 'no message box');
  ok('nothing sticks out sideways', document.documentElement.scrollWidth <= Math.max(W, sw0) + 1, 'page ' + document.documentElement.scrollWidth + ' wide (' + sw0 + ' without the box), screen ' + W);
  // Computers and tablets (the open chat isn't the whole screen): it must not cover a top bar that stays on screen.
  if (pr.width < W - 2) {
    var tops = [], seen = [];
    for (var j = 0; j < all.length && j < 6000; j++) {
      var t = all[j]; if (ours(t)) continue;
      var ts = getComputedStyle(t);
      if (ts.position !== 'fixed' && ts.position !== 'sticky') continue;
      if (ts.visibility === 'hidden' || ts.display === 'none' || parseFloat(ts.opacity) <= 0.05) continue;
      var tr = t.getBoundingClientRect();
      if (tr.top > Math.min(200, H * 0.3) || tr.height < 24 || tr.height > H * 0.4 || tr.width < W * 0.5) continue;
      if (COOKIE.test((t.innerText || '').slice(0, 600))) continue;
      if (seen.some(function (x) { return x.contains(t); })) continue;
      seen.push(t);
      if (Math.min(tr.right, pr.right) - Math.max(tr.left, pr.left) > 2 && Math.min(tr.bottom, pr.bottom) - Math.max(tr.top, pr.top) > 2) {
        tops.push(what(t) + ' at ' + box(tr));
      }
    }
    ok('the open chat is clear of the website’s header', tops.length === 0, tops.length ? 'the open chat’s top is ' + px(pr.top) + 'px from the top of the screen; it covers ' + tops.join('; ') : 'nothing covered at the top');
  }
  if (o.touch) {
    // Phones zoom the whole page when a text field's letters are under 16px.
    var small = [];
    root.querySelectorAll('textarea, input[type=text], input[type=tel], input[type=email]').forEach(function (n) {
      var size = parseFloat(getComputedStyle(n).fontSize);
      if (size < 16) small.push((n.id || n.name || n.tagName.toLowerCase()) + ' ' + size + 'px');
    });
    ok('text fields are big enough that phones don’t zoom (16px)', small.length === 0, small.join(', ') || 'all 16px or more');
  }
  if (window.axe) {
    var res = await window.axe.run({ include: [['[data-front-desk-chat]']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    ok('readable and usable for everyone (axe-core, WCAG 2.2 AA)', res.violations.length === 0, res.violations.map(function (v) { return v.id + ' (' + v.nodes.length + ')'; }).join(', ') || 'no problems');
  } else {
    // Not measured, so not a fail (owner, December 19: no false fails): the review shows it as "couldn't check".
    R.push({ name: 'readable and usable for everyone (axe-core, WCAG 2.2 AA)', pass: true, detail: 'axe-core did not load on this website', unchecked: true });
  }
  return R;
})
