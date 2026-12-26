// The design job, inside the client's website: reads its look (the custom design add-on, stage 3).
// runner.ts runs it once on a computer-sized screen and once on a phone-sized one, and
// sends what it saw to the engine (which turns it into chat box settings). Plain JavaScript that
// every browser runs as it is. It only reads; it changes nothing except scrolling down and back up.
// The result: { url, title, background, text, brand, brandFrom, candidates, buttonRadius, font,
// header: { background, fixedHeight, bottom, scrollsAway?: { bottom, button } }, surface, blocked: { 'bottom-right', 'bottom-left' }, bottomBar, otherChat, said }.
(async function () {
  var W = window.innerWidth, H = window.innerHeight;
  var canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  var cx = canvas.getContext('2d', { willReadFrequently: true });
  function wait(ms) { return new Promise(function (done) { setTimeout(done, ms); }); }

  // Any CSS colour as [red, green, blue, opacity]; the browser's canvas converts the newer colour spaces.
  function rgba(c) {
    if (!c || c === 'transparent') return null;
    var m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c);
    if (m) {
      var a = m[4] === undefined ? 1 : m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return [+m[1], +m[2], +m[3], a];
    }
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    var d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }
  function hex(c) { return '#' + c.slice(0, 3).map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }
  /** How colourful: 0 for greys, black and white. */
  function sat(c) { return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]); }
  function dist(a, b) { return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])); }
  function ours(n) { return !!(n && n.closest && n.closest('[data-front-desk-chat]')); }
  function shown(n, r) {
    if (!r.width || !r.height || r.bottom < 0 || r.right < 0 || r.left > W) return false;
    var s = getComputedStyle(n);
    return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > 0.05;
  }
  function words(n) { return ((n.innerText || n.value || n.getAttribute('aria-label') || n.getAttribute('title') || '') + '').trim().replace(/\s+/g, ' ').slice(0, 40); }
  /** A CSS list split at its top-level commas: "a(1, 2), b" gives ["a(1, 2)", "b"]. */
  function splitTop(str) {
    var out = [], depth = 0, from = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === '(') depth++; else if (ch === ')') depth--; else if (ch === ',' && depth === 0) { out.push(str.slice(from, i).trim()); from = i + 1; }
    }
    out.push(str.slice(from).trim());
    return out;
  }
  /** A plain linear-gradient background as { angle (degrees, or null for a corner), stops: [{ c, at (0–1 or null) }] }.
   * null for pictures, stripes, other gradient shapes, several layers, or see-through colours. */
  function linearOf(img, el) {
    if (!img || !/^linear-gradient\(/.test(img) || img.indexOf('url(') >= 0) return null;
    var inner = img.slice(16), depth = 1, end = -1;
    for (var i = 0; i < inner.length; i++) { if (inner[i] === '(') depth++; else if (inner[i] === ')' && !--depth) { end = i; break; } }
    if (end < 0 || inner.slice(end + 1).trim()) return null; // another layer after the first
    var parts = splitTop(inner.slice(0, end)), angle = 180, first = parts[0];
    if (/^-?[\d.]+(deg|turn|rad|grad)$/.test(first)) {
      var v = parseFloat(first), u = first.replace(/^-?[\d.]+/, '');
      angle = u === 'turn' ? v * 360 : u === 'rad' ? (v * 180) / Math.PI : u === 'grad' ? v * 0.9 : v;
      parts.shift();
    } else if (/^to /.test(first)) {
      angle = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270 }[first];
      if (angle === undefined) angle = null; // a corner: the average colour is close enough
      parts.shift();
    }
    var r = el.getBoundingClientRect(), stops = [];
    var len = angle === null ? 0 : Math.abs(r.width * Math.sin((angle * Math.PI) / 180)) + Math.abs(r.height * Math.cos((angle * Math.PI) / 180));
    for (var pi = 0; pi < parts.length; pi++) {
      var m = /^(.*?\))\s*(-?[\d.]+(?:%|px))?(?:\s+(-?[\d.]+(?:%|px)))?$/.exec(parts[pi]) || /^(#[0-9a-f]{3,8}|[a-z]+)\s*(-?[\d.]+(?:%|px))?(?:\s+(-?[\d.]+(?:%|px)))?$/i.exec(parts[pi]);
      if (!m) return null;
      var c = rgba(m[1]);
      if (!c || c[3] <= 0.6) return null; // see-through: whatever is behind shows too
      [m[2], m[3]].forEach(function (pos, k) {
        if (k === 1 && pos === undefined) return;
        var at = pos === undefined ? null : pos.slice(-1) === '%' ? parseFloat(pos) / 100 : len ? parseFloat(pos) / len : null;
        stops.push({ c: c, at: at });
      });
    }
    if (stops.length < 2) return null;
    // Stops without a place: the first at 0, the last at 1, the rest spread evenly between their neighbours (as CSS does).
    if (stops[0].at === null) stops[0].at = 0;
    if (stops[stops.length - 1].at === null) stops[stops.length - 1].at = 1;
    for (var si2 = 1; si2 < stops.length; si2++) {
      if (stops[si2].at !== null) { stops[si2].at = Math.max(stops[si2].at, stops[si2 - 1].at); continue; }
      var j = si2; while (stops[j].at === null) j++;
      for (var k2 = si2; k2 < j; k2++) stops[k2].at = stops[si2 - 1].at + ((stops[j].at - stops[si2 - 1].at) * (k2 - si2 + 1)) / (j - si2 + 1);
    }
    return { angle: angle, stops: stops, r: r };
  }
  /** The colour of a linear gradient at a point on screen (x, y); without a point, or for a corner, its average colour. */
  function gradientAt(g, x, y, fixedToScreen) {
    var stops = g.stops;
    if (g.angle === null || x === undefined) {
      var sum = [0, 0, 0];
      stops.forEach(function (st) { for (var q = 0; q < 3; q++) sum[q] += st.c[q] / stops.length; });
      return [sum[0], sum[1], sum[2], 1];
    }
    var r = fixedToScreen ? { left: 0, top: 0, width: W, height: H } : g.r, a = (g.angle * Math.PI) / 180;
    var len = Math.abs(r.width * Math.sin(a)) + Math.abs(r.height * Math.cos(a)) || 1;
    var t = ((x - r.left - r.width / 2) * Math.sin(a) - (y - r.top - r.height / 2) * Math.cos(a)) / len + 0.5;
    if (t <= stops[0].at) return stops[0].c;
    for (var i = 1; i < stops.length; i++) {
      if (t > stops[i].at) continue;
      var f = (t - stops[i - 1].at) / (stops[i].at - stops[i - 1].at || 1), p = stops[i - 1].c, q2 = stops[i].c;
      return [p[0] + (q2[0] - p[0]) * f, p[1] + (q2[1] - p[1]) * f, p[2] + (q2[2] - p[2]) * f, 1];
    }
    return stops[stops.length - 1].c;
  }
  function textClip(s) { return s.backgroundClip === 'text' || s.webkitBackgroundClip === 'text'; }
  // The solid colour behind an element: its own background, else its parents'. A plain gradient across most of the
  // screen's width (a page or a band painted in a gradient) counts with its colour at the point (x, y), or its average
  // without one. null when a picture or a smaller gradient is behind it. Gradient text (clipped to the letters) isn't a background.
  function behind(n, x, y) {
    for (; n && n.nodeType === 1; n = n.parentElement) {
      var s = getComputedStyle(n), c = rgba(s.backgroundColor);
      if (textClip(s)) continue;
      if (c && c[3] > 0.6) return c;
      if (s.backgroundImage && s.backgroundImage !== 'none') {
        var g = linearOf(s.backgroundImage, n);
        if (!g || g.r.width < 0.6 * W) return null;
        return gradientAt(g, x, y, s.backgroundAttachment === 'fixed');
      }
    }
    return [255, 255, 255, 1];
  }
  // Tabs, toggles and menus that open: they show which one is picked, not the website's action colour (request 11).
  function toggle(n) {
    return n.hasAttribute('aria-pressed') || n.hasAttribute('aria-selected') || n.hasAttribute('aria-expanded') ||
      /^(tab|switch|option|menuitemradio|menuitemcheckbox)$/.test(n.getAttribute('role') || '') || !!n.closest('[role=tablist]');
  }

  // Things on the page that aren't the website's own look: another chat, a cookie notice, an accessibility button,
  // a "back to top" button. Their colours and corners never count for the brand (request 10, from the skill's trials).
  var COOKIE = /cookie|consent|gdpr|privacy choices|we use cookies/i;
  var A11Y = /accessib|accesib|a11y|userway|equalweb|audioeye/i;
  var TOTOP = /\b(back|scroll|go)[-_ ]?to[-_ ]?top\b|\bto[-_]?top\b|totop|scroll[-_]?top|volver arriba|ir arriba/i;
  var CHATWORD = /chat|text us|message us|escr[ií]benos|messenger|whatsapp/i;
  var CHATS = '#intercom-container, .intercom-lightweight-app, #hubspot-messages-iframe-container, #tidio-chat, iframe[src*="tawk.to"], #crisp-chatbox, .crisp-client, #drift-widget, #fc_frame, #chat-widget-container, #podium-website-widget, iframe[src*="podium"], .zEWidget-launcher, iframe#launcher, [id^="birdeye"]';
  /** An element's names: id, class, label, title. */
  function tags(n) { return [n.id, n.getAttribute('class'), n.getAttribute('aria-label'), n.getAttribute('title'), n.tagName === 'IFRAME' ? n.title : ''].join(' '); }
  /** Something small floating on the page that calls itself a chat (by its words, label, names or an iframe's title inside). */
  function chatty(n, r) {
    if (r.width * r.height > 0.25 * W * H) return false;
    var inner = n.querySelector ? n.querySelector('iframe') : null;
    return CHATWORD.test(words(n) + ' ' + tags(n) + ' ' + (inner ? inner.title : ''));
  }
  /** What `n` belongs to when it isn't the website's own: 'chat', 'cookie notice', 'accessibility' or 'back to top'; else ''. */
  function widget(n) {
    var chain = [], f = null;
    for (var e = n, d = 0; e && e.nodeType === 1 && e !== document.body && d < 15; e = e.parentElement, d++) {
      try { if (e.matches(CHATS)) return 'chat'; } catch (x) { /* an old browser */ }
      chain.push(e);
      var p = getComputedStyle(e).position;
      if (p === 'fixed' || p === 'sticky' || e.getAttribute('role') === 'dialog' || e.getAttribute('role') === 'alertdialog' || e.getAttribute('aria-modal') === 'true') { f = e; break; }
    }
    if (!f) return '';
    var names = chain.map(tags).join(' ');
    if (COOKIE.test((f.innerText || '').slice(0, 600)) || COOKIE.test(names)) return 'cookie notice';
    if (getComputedStyle(f).position !== 'fixed') return '';
    if (A11Y.test(names)) return 'accessibility';
    if (TOTOP.test(names) || /^[↑⬆▲^⌃]$/.test(words(n))) return 'back to top';
    if (chatty(f, f.getBoundingClientRect())) return 'chat';
    return '';
  }

  /** How far down a top bar that stays on screen reaches right now, in px (0 = none). Cookie notices go away, so they don't count. */
  function topBar() {
    var b = 0, every = document.body ? document.body.getElementsByTagName('*') : [];
    for (var ti = 0; ti < every.length && ti < 6000; ti++) {
      var t = every[ti]; if (ours(t)) continue;
      var tp = getComputedStyle(t).position;
      if (tp !== 'fixed' && tp !== 'sticky') continue;
      var tr = t.getBoundingClientRect(); if (!shown(t, tr)) continue;
      if (tr.top > Math.min(200, H * 0.3) || tr.height < 24 || tr.height > H * 0.4 || tr.width < W * 0.5) continue;
      if (/cookie|consent|gdpr|privacy choices|we use cookies/i.test((t.innerText || '').slice(0, 600))) continue;
      b = Math.max(b, tr.bottom);
    }
    return Math.min(2000, Math.round(b));
  }
  var fixedTop = null;

  // 1. The page's background: the most common colour behind the content, top of the page and two screens down.
  // Close shades count together (a page painted in a gradient gives many), and give their average.
  var bgSeen = [];
  var maxScroll = Math.max(0, document.documentElement.scrollHeight - H);
  var stops = [0, Math.min(H, maxScroll), Math.min(2 * H, maxScroll)].filter(function (v, i, a) { return a.indexOf(v) === i; });
  for (var si = 0; si < stops.length; si++) {
    window.scrollTo(0, stops[si]);
    await wait(150);
    if (si === 1) fixedTop = topBar(); // one screen down: what's still at the top stays on screen
    for (var gx = 1; gx <= 5; gx++) for (var gy = 1; gy <= 4; gy++) {
      var px0 = W * (0.05 + 0.9 * gx / 6), py0 = H * (0.15 + 0.8 * gy / 5), at = document.elementFromPoint(px0, py0);
      if (!at || ours(at)) continue;
      var bc = behind(at, px0, py0);
      if (bc) bgSeen.push(bc);
    }
  }
  window.scrollTo(0, 0);
  await wait(150);
  var topBottom = topBar();
  if (fixedTop === null) fixedTop = topBottom; // a page too short to scroll: what's at the top is always on screen
  var bodyBg = behind(document.body);
  var groups = [];
  bgSeen.forEach(function (c) {
    var grp = groups.filter(function (gr) { return dist(gr.seed, c) < 24; })[0];
    if (!grp) groups.push(grp = { seed: c, all: [] });
    grp.all.push(c);
  });
  var bgTop = groups.sort(function (a, b) { return b.all.length - a.all.length; })[0], bg = bodyBg;
  if (bgTop) {
    // One exact colour for most of the group (a plain page): that colour. Many shades (a gradient): their average.
    var exact = {};
    bgTop.all.forEach(function (c) { var k = hex(c); exact[k] = (exact[k] || { n: 0, c: c }); exact[k].n++; });
    var most = Object.keys(exact).map(function (k) { return exact[k]; }).sort(function (a, b) { return b.n - a.n; })[0];
    bg = most.n * 2 >= bgTop.all.length ? most.c : [0, 1, 2].map(function (q) { return bgTop.all.reduce(function (t, c) { return t + c[q]; }, 0) / bgTop.all.length; }).concat(1);
  }

  // 2. The main text colour: what the paragraphs use, by how much text there is.
  var textW = {}, textRgb = {};
  var paras = document.querySelectorAll('p, li, main, article');
  for (var pi = 0; pi < paras.length && pi < 200; pi++) {
    var pn = paras[pi]; if (ours(pn)) continue;
    var pc = rgba(getComputedStyle(pn).color), len = Math.min((pn.innerText || '').length, 400);
    if (!pc || !len) continue;
    var pk = hex(pc); textW[pk] = (textW[pk] || 0) + len; textRgb[pk] = pc;
  }
  var textKey = Object.keys(textW).sort(function (a, b) { return textW[b] - textW[a]; })[0];
  var text = textKey ? textRgb[textKey] : rgba(getComputedStyle(document.body).color);

  // 3. The brand colour: the main buttons first (bigger and "Book now"-type buttons count more), then coloured links.
  var CTA = /book|schedule|call|quote|estimate|contact|get started|start|appointment|reserve|order|buy|shop|sign up|request|free|hire|reserv|llam|cita|cotiz|agend|contact/i;
  var cands = {}, buttons = [];
  function add(c, weight, from) {
    if (bg && dist(c, bg) < 24) return; // the same as the background: not a brand colour
    var key = hex(c), o = cands[key] || (cands[key] = { color: key, weight: 0, from: from, best: 0 });
    o.weight += weight;
    if (weight > o.best) { o.best = weight; o.from = from; }
  }
  /** The colours at both ends of a gradient background ("linear-gradient(90deg, rgb(…), rgb(…))"), or null. */
  function gradientEnds(img) {
    if (!img || img.indexOf('gradient(') < 0) return null;
    var found = img.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi);
    if (!found || found.length < 2) return null;
    var ends = [rgba(found[0]), rgba(found[found.length - 1])];
    return ends[0] && ends[1] && ends[0][3] > 0.6 && ends[1][3] > 0.6 ? ends : null;
  }
  var countable = function (c) { return sat(c) >= 40 || (bg && dist(c, bg) > 100); };
  var clickables = document.querySelectorAll('a, button, [role=button], input[type=submit], input[type=button]');
  for (var ci = 0; ci < clickables.length && ci < 600; ci++) {
    var n = clickables[ci]; if (ours(n)) continue;
    var r = n.getBoundingClientRect(); if (!shown(n, r)) continue;
    if (widget(n)) continue; // another chat, a cookie notice, an accessibility or "back to top" button
    if (toggle(n)) continue; // a tab, a toggle or a menu that opens
    var s = getComputedStyle(n), label = words(n), cta = CTA.test(label);
    var own = rgba(s.backgroundColor), grad = own && own[3] > 0.6 || textClip(s) ? null : gradientEnds(s.backgroundImage);
    // Long words (a title and a sentence) or a tall box make a card, not a button: it counts for little, and never as
    // a "Book now". Greys, white and black that aren't actions (lists of places, labels) count for less than colours.
    var card = ((n.innerText || n.value || '') + '').trim().replace(/\s+/g, ' ').length > 40 || r.height > 110;
    var size = Math.min(r.width * r.height, 40000) * (card ? 0.15 : cta ? 3 : 1), grey = cta && !card ? 0.4 : 0.2;
    if (own && own[3] > 0.6 && countable(own)) {
      // A filled button.
      var w = size * (sat(own) >= 40 ? 1 : grey);
      add(own, w, label ? 'the “' + label + '” button' : 'the website’s buttons');
      buttons.push({ n: n, r: r, s: s, w: w, cs: [hex(own)] });
    } else if (grad && (countable(grad[0]) || countable(grad[1]))) {
      // A gradient button: both ends count, each like a button of that colour.
      var gw = 0;
      grad.forEach(function (c) {
        if (!countable(c)) return;
        var cw = size * (sat(c) >= 40 ? 1 : grey); gw = Math.max(gw, cw);
        add(c, cw, (label ? 'the “' + label + '” button' : 'the website’s buttons') + ' (gradient)');
      });
      buttons.push({ n: n, r: r, s: s, w: gw, cs: grad.map(hex) });
    } else if (n.tagName === 'A') {
      var fg = rgba(s.color);
      if (fg && sat(fg) >= 60) add(fg, Math.max(4, Math.min(label.length, 40)) * 30, 'the website’s links');
    }
  }
  var ranked = Object.keys(cands).map(function (key) { return cands[key]; }).sort(function (a, b) { return b.weight - a.weight; });
  var brand = ranked[0] || null;

  // 4. Corners: the main button's corner radius (999 = pill-shaped).
  var radius = null;
  var main = buttons.filter(function (b) { return brand && b.cs.indexOf(brand.color) >= 0; }).sort(function (a, b) { return b.w - a.w; })[0] || buttons.sort(function (a, b) { return b.w - a.w; })[0];
  if (main) {
    var raw = main.s.borderTopLeftRadius || '0';
    var px = raw.indexOf('%') > 0 ? (parseFloat(raw) / 100) * main.r.width : parseFloat(raw) || 0;
    radius = px >= main.r.height / 2 - 1 ? 999 : Math.round(px);
  }

  // 5. The font: the body text's first choice, and whether the website brings its own (a web font).
  var family = (getComputedStyle(document.body).fontFamily || '').split(',')[0].trim().replace(/^["']|["']$/g, '');
  var SYSTEM = /^(system-ui|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica neue|helvetica|arial|sans-serif|serif|monospace|ui-sans-serif|ui-serif|georgia|times new roman|times|verdana|tahoma|trebuchet ms|inherit|initial)$/i;
  var web = false;
  try { document.fonts.forEach(function (f) { if (f.family.replace(/["']/g, '').trim().toLowerCase() === family.toLowerCase() && f.status !== 'error') web = true; }); } catch (e) { /* no font list */ }
  if (!web && family && !SYSTEM.test(family)) web = true;

  // 6. The top bar: the header's own colour (null when a picture is behind it), how far down it reaches when it
  // stays on screen while scrolling (0 = it scrolls away), and where it ends at the very top of the page.
  var head = document.querySelector('header, [role=banner]');
  var header = head && !ours(head) ? { background: (function (c) { return c ? hex(c) : null; })(behind(head)) } : null;
  if (header || fixedTop) header = { background: header ? header.background : null, fixedHeight: fixedTop, bottom: fixedTop ? topBottom : 0 };
  // A header that scrolls away: where it ends at the very top of the page, and its filled button ("Order now"), if
  // it has one. The open chat covers that button while visitors chat at the top (the bench, December 19), so the
  // designer can keep room above the chat for it. Left out when the header stays (then fixedHeight says it) or is
  // not a bar at the top.
  if (header && !fixedTop) {
    var hr = head.getBoundingClientRect();
    if (shown(head, hr) && hr.top <= Math.min(200, H * 0.3) && hr.height >= 24 && hr.bottom <= H * 0.4 && hr.width >= W * 0.5) {
      var cta = buttons.filter(function (b) { return head.contains(b.n); }).sort(function (a, b) { return b.w - a.w; })[0];
      header.scrollsAway = { bottom: Math.round(hr.bottom), button: cta ? words(cta.n) || null : null };
    }
  }

  // 6b. The cards' colour ("surface"): boxes on the page with their own solid colour, set apart from the page by
  // rounded corners, a shadow or a border (white cards on a cream page, say), by how much of the first screens they cover.
  var surfW = {}, boxes = document.body ? document.body.querySelectorAll('div, section, article, aside, li, form, a') : [];
  for (var bi = 0; bi < boxes.length && bi < 4000; bi++) {
    var bx = boxes[bi]; if (ours(bx)) continue;
    var br = bx.getBoundingClientRect();
    if (br.width < 120 || br.height < 80 || br.top > 3 * H || br.width * br.height > 0.5 * W * H || !shown(bx, br)) continue;
    var bs = getComputedStyle(bx), own2 = rgba(bs.backgroundColor);
    if (!own2 || own2[3] < 0.9 || (bg && dist(own2, bg) < 6) || sat(own2) >= 60) continue;
    if (bs.position === 'fixed' || bs.position === 'sticky') continue;
    var apart = parseFloat(bs.borderTopLeftRadius) > 0 || (bs.boxShadow && bs.boxShadow !== 'none') || parseFloat(bs.borderTopWidth) > 0;
    if (!apart) continue;
    var sk = hex(own2); surfW[sk] = (surfW[sk] || 0) + br.width * br.height;
  }
  var surface = Object.keys(surfW).sort(function (a, b) { return surfW[b] - surfW[a]; })[0] || null;

  // 7. The website's own fixed things: a "Call now" bar, a "Text us" button, another chat. Cookie notices go away, so they don't count.
  var fixed = [], all = document.body ? document.body.getElementsByTagName('*') : [];
  for (var fi = 0; fi < all.length && fi < 6000; fi++) {
    var e = all[fi]; if (ours(e)) continue;
    var pos = getComputedStyle(e).position;
    if (pos !== 'fixed' && pos !== 'sticky') continue;
    var er = e.getBoundingClientRect(); if (!shown(e, er)) continue;
    if (pos === 'sticky' && er.bottom < H - 2) continue; // a sticky header, not something at the bottom
    if (er.width * er.height > 0.6 * W * H) continue; // a full-screen layer (an open menu or a pop-up), not a bar
    if (/cookie|consent|gdpr|privacy choices|we use cookies/i.test((e.innerText || '').slice(0, 600))) continue;
    if (fixed.some(function (f) { return f.e.contains(e); })) continue; // inside something already counted
    fixed.push({ e: e, r: er });
  }
  var ZONE_W = 140, ZONE_H = 220;
  function blocked(side) {
    var h = 0;
    fixed.forEach(function (f) {
      var fr = f.r;
      var inX = side === 'right' ? fr.right > W - ZONE_W && fr.left < W : fr.left < ZONE_W && fr.right > 0;
      if (inX && fr.bottom > H - ZONE_H && fr.top < H) h = Math.max(h, H - fr.top);
    });
    return Math.min(2000, Math.round(h));
  }
  var bottomBar = fixed.some(function (f) { return f.r.width >= 0.6 * W && f.r.bottom >= H - 4 && f.r.height <= 200; });
  var otherChat = false;
  try { document.querySelectorAll(CHATS).forEach(function (c) { if (!ours(c) && shown(c, c.getBoundingClientRect())) otherChat = true; }); } catch (e) { /* an old browser without the "i" flag */ }
  // Something floating in a bottom corner that calls itself a chat ("Chat", "Text us", a chat label or name): a chat
  // we don't know by name. A round button alone isn't one (accessibility and "back to top" buttons are round too);
  // the box keeps clear of those anyway (blocked).
  fixed.forEach(function (f) {
    var fr = f.r;
    if (fr.bottom > H - ZONE_H && (fr.right > W - ZONE_W || fr.left < ZONE_W) && chatty(f.e, fr) && !/accessibility|back to top/.test(widget(f.e))) otherChat = true;
  });

  // 8. What the website promises customers around its hours ("After-hours emergencies: call us"), in its own words, so
  // the design can point out what the chat box leaves out (owner, Dec 25). Read from the page's text, footer included.
  var said = [], PROMISE = /after[- ]?hours|24\s*\/\s*7|24[- ]hours?|emergenc|same[- ]day|weekends? by appointment|walk[- ]?ins? welcome|by appointment only|fuera de horario|24 horas|mismo d[ií]a|solo con cita|sin cita/i;
  // Links and buttons are often menus ("Emergency plumbing"), so only plain text counts.
  var tw = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  for (var tn = tw.nextNode(), ti = 0; tn && ti < 8000 && said.length < 5; tn = tw.nextNode(), ti++) {
    var line = (tn.nodeValue || '').trim().replace(/\s+/g, ' '), par = tn.parentElement;
    if (line.length < 8 || line.length > 120 || !PROMISE.test(line) || !par || ours(par)) continue;
    if (par.closest('script,style,noscript,template,nav,a,button,select,option')) continue;
    if (!par.getClientRects().length || getComputedStyle(par).visibility === 'hidden') continue;
    if (said.indexOf(line) < 0) said.push(line);
  }

  return {
    said: said,
    url: location.href.slice(0, 500),
    title: (document.title || '').slice(0, 200),
    background: bg ? hex(bg) : null,
    text: text ? hex(text) : null,
    brand: brand ? brand.color : null,
    brandFrom: brand ? brand.from.slice(0, 120) : undefined,
    candidates: ranked.slice(0, 6).map(function (c) { return { color: c.color, weight: Math.round(c.weight), from: c.from.slice(0, 120) }; }),
    buttonRadius: radius,
    font: family ? { family: family.slice(0, 200), web: web } : null,
    header: header,
    surface: surface,
    blocked: { 'bottom-right': blocked('right'), 'bottom-left': blocked('left') },
    bottomBar: bottomBar,
    otherChat: otherChat,
  };
})()
