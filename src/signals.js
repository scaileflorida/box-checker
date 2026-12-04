// The design job, inside the client's website: reads its look (the custom design add-on, stage 3).
// runner.ts runs it once on a computer-sized screen and once on a phone-sized one, and
// sends what it saw to the engine (which turns it into chat box settings). Plain JavaScript that
// every browser runs as it is. It only reads; it changes nothing except scrolling down and back up.
// The result: { url, title, background, text, brand, brandFrom, candidates, buttonRadius, font,
// header: { background, fixedHeight, bottom }, surface, blocked: { 'bottom-right', 'bottom-left' }, bottomBar, otherChat }.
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
  // The solid colour behind an element: its own background, else its parents'. null when a picture or gradient is behind it.
  function behind(n) {
    for (; n && n.nodeType === 1; n = n.parentElement) {
      var s = getComputedStyle(n), c = rgba(s.backgroundColor);
      if (c && c[3] > 0.6) return c;
      if (s.backgroundImage && s.backgroundImage !== 'none') return null;
    }
    return [255, 255, 255, 1];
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

  // 1. The page's background: the most common solid colour behind the content, top of the page and two screens down.
  var bgCount = {}, bgRgb = {};
  var maxScroll = Math.max(0, document.documentElement.scrollHeight - H);
  var stops = [0, Math.min(H, maxScroll), Math.min(2 * H, maxScroll)].filter(function (v, i, a) { return a.indexOf(v) === i; });
  for (var si = 0; si < stops.length; si++) {
    window.scrollTo(0, stops[si]);
    await wait(150);
    if (si === 1) fixedTop = topBar(); // one screen down: what's still at the top stays on screen
    for (var gx = 1; gx <= 5; gx++) for (var gy = 1; gy <= 4; gy++) {
      var at = document.elementFromPoint(W * (0.05 + 0.9 * gx / 6), H * (0.15 + 0.8 * gy / 5));
      if (!at || ours(at)) continue;
      var bc = behind(at);
      if (!bc) continue;
      var k = hex(bc); bgCount[k] = (bgCount[k] || 0) + 1; bgRgb[k] = bc;
    }
  }
  window.scrollTo(0, 0);
  await wait(150);
  var topBottom = topBar();
  if (fixedTop === null) fixedTop = topBottom; // a page too short to scroll: what's at the top is always on screen
  var bodyBg = behind(document.body);
  var bgKey = Object.keys(bgCount).sort(function (a, b) { return bgCount[b] - bgCount[a]; })[0] || (bodyBg && hex(bodyBg));
  var bg = bgKey ? (bgRgb[bgKey] || bodyBg) : null;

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
    var s = getComputedStyle(n), label = words(n), cta = CTA.test(label);
    var own = rgba(s.backgroundColor), grad = own && own[3] > 0.6 ? null : gradientEnds(s.backgroundImage);
    var size = Math.min(r.width * r.height, 40000) * (cta ? 3 : 1);
    if (own && own[3] > 0.6 && countable(own)) {
      // A filled button. Greys and black count for less than colours.
      var w = size * (sat(own) >= 40 ? 1 : 0.4);
      add(own, w, label ? 'the “' + label + '” button' : 'the website’s buttons');
      buttons.push({ n: n, r: r, s: s, w: w, cs: [hex(own)] });
    } else if (grad && (countable(grad[0]) || countable(grad[1]))) {
      // A gradient button: both ends count, each like a button of that colour.
      var gw = 0;
      grad.forEach(function (c) {
        if (!countable(c)) return;
        var cw = size * (sat(c) >= 40 ? 1 : 0.4); gw = Math.max(gw, cw);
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

  return {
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
