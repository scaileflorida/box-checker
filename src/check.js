// The design job's checks on one device, inside the client's website, with the new design on it (the custom
// design add-on, stage 3). runner.ts calls it twice: { phase: 'open' } checks the bubble and
// opens the chat (then the runner takes the "chat open" picture), { phase: 'close' } closes it again.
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

  if (o.phase === 'close') {
    var close = root && root.querySelector('.panel header button.ib:not([aria-controls])');
    if (close) close.click();
    await wait(700);
    var p2 = root && root.getElementById('fd-panel');
    ok('the chat closes', p2 && p2.hidden, p2 ? 'hidden = ' + p2.hidden : 'no chat');
    ok('the page scrolls again after closing', document.documentElement.style.overflow === '', 'overflow "' + document.documentElement.style.overflow + '"');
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
    if (/cookie|consent|gdpr|privacy choices|we use cookies/i.test((e.innerText || '').slice(0, 600))) continue;
    var overlapX = Math.min(r.right, br.right) - Math.max(r.left, br.left), overlapY = Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top);
    if (overlapX > 2 && overlapY > 2) hits.push((((e.innerText || e.getAttribute('aria-label') || e.tagName.toLowerCase()) + '').trim().replace(/\s+/g, ' ').slice(0, 40)) + ' at ' + box(r));
  }
  ok('the bubble is clear of the website’s own buttons and bars', hits.length === 0, hits.join('; ') || 'nothing in the way');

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
    ok('readable and usable for everyone (axe-core, WCAG 2.2 AA)', false, 'axe-core did not load on this website');
  }
  return R;
})
