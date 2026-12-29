// The reading and writing surface. It knows nothing about Obsidian: everything outside the pane goes through `host`.
import { encodeStroke, decodeStroke, lacks, merge, same } from './companion.js';

const TEMPLATE = `<canvas id="pd-base" class="lay"></canvas><canvas id="pd-live" class="lay"></canvas>
<div id="pd-top" class="bar">
 <div class="grp" style="padding:0"><button id="pd-name" aria-label="Open another PDF"><svg viewBox="0 0 24 24"><path d="M3 7V5h7l2 3h9v11H3z"/></svg><span></span></button><button id="pd-exit" hidden>Back to full PDF</button></div>
 <div class="grp tools" id="pd-tools"></div>
 <div class="grp"><button id="pd-undo" aria-label="Undo"><svg viewBox="0 0 24 24"><path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4"/></svg></button><button id="pd-redo" aria-label="Redo"><svg viewBox="0 0 24 24"><path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h4"/></svg></button><button id="pd-more" aria-label="More options" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg></button></div>
</div>
<div id="pd-bot" class="bar">
 <div class="grp"><button id="pd-tocb" aria-label="Contents" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h11"/></svg><span class="lbl">Contents</span></button><button id="pd-pagesb" aria-label="Page carousel"><svg viewBox="0 0 24 24"><path d="M3 6h5v12H3zM10 6h5v12h-5zM18 6h3v12h-3"/></svg></button><button id="pd-sheetb" aria-label="Data sheet" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3"/></svg><span class="lbl">Data sheet</span></button></div>
 <div id="pd-strip" aria-label="Pages"></div>
 <div class="grp nav"><button id="pd-prev" aria-label="Previous page"><svg viewBox="0 0 24 24"><path d="m14 6-6 6 6 6"/></svg></button><span id="pd-pg"></span><button id="pd-next" aria-label="Next page"><svg viewBox="0 0 24 24"><path d="m10 6 6 6-6 6"/></svg></button></div>
 <div class="grp" id="pd-views"><button data-v="desk">Desk</button><button data-v="spread">Spread</button><button data-v="focus">Focus</button></div>
</div>
<div id="pd-sheet" hidden><div id="pd-grab"><i></i><div id="pd-sheets"></div><button id="pd-sheetadd" aria-label="New data sheet"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button><span></span><button id="pd-sheetedit" aria-label="Rename or delete this sheet"><svg viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg></button><button id="pd-sheetx" aria-label="Close the data sheet"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></div></div>
<div id="pd-toc" class="pop" hidden></div>
<div id="pd-menu" class="pop" hidden><button id="pd-notes">Side notes</button><button id="pd-second">Put a second PDF on the desk</button><button id="pd-link">Copy link to this page</button><button id="pd-notefile">Open the notes file</button><button id="pd-dark">Dark paper</button><button id="pd-finger">Draw with a finger</button><button id="pd-clear">Clear this desk</button></div>
<div id="pd-mk" class="pop" role="dialog" aria-label="Bookmark" hidden></div>
<div id="pd-selb" class="pop" hidden><button id="pd-pin">Pin</button><button id="pd-keep">Save to data sheet</button><button id="pd-del">Delete</button></div>
<div id="pd-gbar" hidden><button id="pd-gname" aria-label="Move this book"><svg viewBox="0 0 24 24"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/></svg><span></span></button><button id="pd-gprev" aria-label="Previous page of this book"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><small id="pd-gpg"></small><button id="pd-gnext" aria-label="Next page of this book"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button><button id="pd-gx" aria-label="Take this book off the desk"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div id="pd-gsize" hidden></div>
<div id="pd-shed" class="pop" role="dialog" aria-label="Data sheet name" hidden></div>
<div id="pd-which" class="pop" hidden></div>
<div id="pd-clipb" class="pop" hidden><button id="pd-cdesk">Put on desk</button><button id="pd-csheet">Add to data sheet</button></div>
<div id="pd-toast" role="status" hidden></div>`;

/**
 * @param {HTMLElement} R the pane to fill
 * @param {{isDark():boolean, save(data):void, savePosition(spread):void, options():object, saveOptions(o):void, pick():void, copyLink(page,label):void, openNotes():void}} host
 */
export function mountDesk(R, host) {
R.classList.add('pdf-desk'); R.tabIndex = -1; R.dataset.ignoreSwipe = 'true'; R.innerHTML = TEMPLATE; // the template is a constant
const life = new AbortController(), signal = life.signal;
const $ = i => R.querySelector('#pd-' + i), base = $('base'), live = $('live');
let ox = 0, oy = 0; // where the pane sits in the window
const X_ = e => e.clientX - ox, Y_ = e => e.clientY - oy;
const place = () => { const b = R.getBoundingClientRect(); ox = b.left; oy = b.top; };
const box = e => { const b = e.getBoundingClientRect(), o = R.getBoundingClientRect(); return { top: b.top - o.top, bottom: b.bottom - o.top }; };
const B = base.getContext('2d', { alpha: false }), L = live.getContext('2d', { desynchronized: true });
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const G = 14; let NW = 190;                      // gap and notes-column width, in page points
let W = 1, H = 1, D = 1, PW = 612, PH = 792; // viewport, pixel ratio, page size
const EMPTY = { id: '', name: '', n: 1, w: 612, h: 792, render: async () => document.createElement('canvas') };
// Landscape PDFs (slides) are bound along the top instead of the side: the pair of pages is stacked and sheets turn upwards.
// "Left" then means the upper page. The second page of a pair, and the cover, sit at the same coordinates in both layouts.
let up = false; const SLIDE = 792; // slides are scaled to this width, whatever size the file uses
const PU = () => up ? PH : PW, PV = () => up ? PW : PH; // page size across the binding, and along it
const org = left => up ? [0, left ? -PH : 0] : [left ? -PW : 0, 0]; // top left corner of a page
const swap = c => { if (up) c.transform(0, 1, 1, 0, 0, 0); }; // draw with x across the binding and y along it
let doc = EMPTY, spread = 0, view = 'spread', cam = { x: 0, y: 396, z: 1 };
let tool = 'pen', col = 0, size = 1, notes = true, finger = false, stripOn = null, paper = null;
let loading = true, dirty_ = false, gone = false; // loading: the PDF is on its way, so show an empty desk
let lists = [], marks = [], book = null; // booklets, their bookmarks, and the booklet being read (null = whole PDF)
let ink = [], idx = new Map(), undo = [], redo = [], sel = null, flip = null, anim = null, cur = null;

/* ---------- colours ---------- */
const dark = () => paper ? paper == 'dark' : host.isDark();
const INK = [['#1d1d22', '#f1f1f3', 'Ink'], ['#d02f2f', '#ff7b74', 'Red'], ['#1c62c4', '#7db4ff', 'Blue'], ['#15803d', '#63d18a', 'Green'], ['#6a45d8', '#b19bff', 'Purple']];
const HI = [['#ffd400', '#ffe04a', 'Yellow'], ['#ff7ab8', '#ff8ac0', 'Pink'], ['#5fd3ff', '#5fd3ff', 'Sky'], ['#7be07b', '#7be07b', 'Lime'], ['#ffab4a', '#ffab4a', 'Orange']];
const colour = s => (s.t == 'hi' ? HI : INK)[s.c][dark() ? 1 : 0];

/* ---------- ink ---------- */
// A stroke: a = anchor ("p3" page and its notes, "d1" desk of a spread, "pin"), p = flat [x,y,radius...]
const by = a => idx.get(a) || [];
function reindex() { idx = new Map(); for (const s of [...ink.filter(s => s.src), ...ink.filter(s => !s.src)]) { // clips lie under the writing
  if (!idx.has(s.a)) idx.set(s.a, []); idx.get(s.a).push(s); } }
function shape(s) {
 const p = s.p, path = new Path2D(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
 for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i] - p[i + 2]); x1 = Math.max(x1, p[i] + p[i + 2]); y0 = Math.min(y0, p[i + 1] - p[i + 2]); y1 = Math.max(y1, p[i + 1] + p[i + 2]); }
 s.b = [x0, y0, x1, y1];
 if (s.t == 'hi') {
  path.moveTo(p[0], p[1]);
  for (let i = 3; i < p.length - 3; i += 3) path.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 3]) / 2, (p[i + 1] + p[i + 4]) / 2);
  path.lineTo(p[p.length - 3] + .01, p[p.length - 2]);
 } else {
  // Curve through midpoints, then a run of same-winding quads and discs, so overlaps never cancel.
  const q = [p[0], p[1], p[2]];
  for (let i = 3; i < p.length - 3; i += 3) {
   const ax = (p[i - 3] + p[i]) / 2, ay = (p[i - 2] + p[i + 1]) / 2, ar = (p[i - 1] + p[i + 2]) / 2, bx = (p[i] + p[i + 3]) / 2, by_ = (p[i + 1] + p[i + 4]) / 2, br = (p[i + 2] + p[i + 5]) / 2;
   for (const t of [0, .33, .67]) { const u = 1 - t; q.push(u * u * ax + 2 * u * t * p[i] + t * t * bx, u * u * ay + 2 * u * t * p[i + 1] + t * t * by_, u * u * ar + 2 * u * t * p[i + 2] + t * t * br); }
  }
  if (p.length > 3) q.push(...p.slice(-3));
  for (let i = 0; i < q.length; i += 3) {
   const x = q[i], y = q[i + 1], r = q[i + 2]; path.moveTo(x + r, y); path.arc(x, y, r, 0, 7);
   if (i) { const X = q[i - 3], Y = q[i - 2], R = q[i - 1], l = Math.hypot(x - X, y - Y); if (l < 1e-4) continue; const nx = (y - Y) / l, ny = -(x - X) / l; path.moveTo(X + nx * R, Y + ny * R); path.lineTo(x + nx * r, y + ny * r); path.lineTo(x - nx * r, y - ny * r); path.lineTo(X - nx * R, Y - ny * R); path.closePath(); }
  }
 }
 s.path = path; return s;
}
// A clip is a piece of a page: t "clip", p = its two corners, src = where the picture comes from.
// "p3 10 20 200 80" is that rectangle of PDF page 3, drawn afresh at whatever size is needed. "data:..." is a stored picture,
// used on the shared sheet, which has to work without the PDF.
const clips = new Map(); let crop = null; // crop: the box just drawn with the clip tool
const part = src => { const [n, x, y, w, h] = src.slice(1).split(' ').map(Number); return { n, x, y, w, h }; };
const picture = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const k = document.createElement('canvas'); k.width = i.naturalWidth; k.height = i.naturalHeight; k.getContext('2d').drawImage(i, 0, 0); ok(k); }; i.onerror = () => no(Error('clip')); i.src = src; });
function paintClip(c, s) {
 const [x, y, , X, Y] = s.p, m = c.getTransform(), mine = !(s.a && isG(s.a)), key = (mine ? '' : 'g:') + s.src, had = clips.get(key), data = s.src.startsWith('data:'), q = data ? null : part(s.src), need = Math.hypot(m.a, m.b) * (X - x) / (q ? q.w : 1), top = q ? Math.min(6, 2200 / Math.max(q.w, q.h)) : 1, scale = q ? Math.min(top, need > 2.2 ? top : 2) : 1;
 if (!had || !had.wait && had.s < scale) { const h = had || { s: 0 }; h.wait = true; clips.set(key, h); const base = mine ? root() : G2?.doc; if (!base) return;
  queue.push({ d: doc, k: dark(), fn: () => data ? picture(s.src) : base.render(q.n, scale, q), thumb: k => { const o = h.k; h.k = k; h.s = scale; h.wait = false; if (o) o.width = 0; draw(); } }); setTimeout(pump); }
 c.fillStyle = sheet(); c.fillRect(x, y, X - x, Y - y); if (had?.k?.width) c.drawImage(had.k, x, y, X - x, Y - y);
 c.strokeStyle = dark() ? '#55555c' : '#c3c3c0'; c.lineWidth = Math.min(1, 1 / Math.hypot(m.a, m.b) * D); c.strokeRect(x, y, X - x, Y - y);
}
const forget = () => { for (const h of clips.values()) if (h.k) h.k.width = 0; clips.clear(); unlayer(); };
function paint(c, s) {
 if (s.src) return paintClip(c, s);
 if (!s.path) shape(s);
 if (s.t == 'hi') { const a = c.globalAlpha; c.globalAlpha = a * .38; c.strokeStyle = colour(s); c.lineWidth = s.p[2] * 2; c.lineCap = c.lineJoin = 'round'; c.stroke(s.path); c.globalAlpha = a; }
 else { c.fillStyle = colour(s); c.fill(s.path); }
}
// Pages with a lot of writing are kept as pictures, so that a frame does not draw every stroke again. Only the part around a stroke
// that was added or taken away is redrawn. Clips are not included: they lie under the writing and draw themselves.
const layers = new Map(), DENSE = 120, MOST = 8e6; let tick = 0, zoomed = 0; // MOST: pixels in one picture
const moving = () => !!(anim || flip || g || roll) || performance.now() - zoomed < 140; // then a slightly soft picture will do; settle() sharpens it
function inkTo(c, key, all, hide) { // hide: strokes that are being dragged and are drawn elsewhere
 const vb = [...toW(0, 0), ...toW(W, H)], see = s => { if (!s.b) shape(s); return s.b[0] < vb[2] && s.b[2] > vb[0] && s.b[1] < vb[3] && s.b[3] > vb[1]; };
 if (all.length < DENSE) { for (const s of all) if (!hide?.has(s) && see(s)) paint(c, s); return; }
 const l = layer(key, all, hide), need = cam.z * D;
 for (const s of all) { if (!s.src) break; if (!hide?.has(s) && see(s)) paint(c, s); }
 if (l.s >= need * .87 || moving()) c.drawImage(l.k, l.x, l.y, l.w, l.h); else for (const s of l.list) if (see(s)) paint(c, s); // closer than a picture can be: few strokes are in view
}
function layer(key, all, hide) {
 let l = layers.get(key); if (l && l.from == by(key) && l.notes == notes && l.hide == hide) { l.tick = tick; return l; }
 const list = all.filter(s => !s.src && !hide?.has(s)), have = new Set(list), out = b => b[0] < l.x || b[1] < l.y || b[2] > l.x + l.w || b[3] > l.y + l.h; for (const s of list) if (!s.b) shape(s);
 const old = l && new Set(l.list), off = l ? l.list.filter(s => !have.has(s)) : [], on = l ? list.filter(s => !old.has(s)) : [];
 if (l && !on.some(s => out(s.b))) {
  if (off.length) { const b = [1e9, 1e9, -1e9, -1e9]; for (const s of [...off, ...on]) { b[0] = Math.min(b[0], s.b[0] - 2); b[1] = Math.min(b[1], s.b[1] - 2); b[2] = Math.max(b[2], s.b[2] + 2); b[3] = Math.max(b[3], s.b[3] + 2); }
   l.c.save(); l.c.beginPath(); l.c.rect(b[0], b[1], b[2] - b[0], b[3] - b[1]); l.c.clip(); l.c.clearRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); for (const s of list) if (s.b[0] < b[2] && s.b[2] > b[0] && s.b[1] < b[3] && s.b[3] > b[1]) paint(l.c, s); l.c.restore();
  } else for (const s of on) paint(l.c, s);
 } else {
  if (l) l.k.width = 0; const b = [1e9, 1e9, -1e9, -1e9]; for (const s of list) { b[0] = Math.min(b[0], s.b[0]); b[1] = Math.min(b[1], s.b[1]); b[2] = Math.max(b[2], s.b[2]); b[3] = Math.max(b[3], s.b[3]); }
  const x = b[0] - 40, y = b[1] - 40, w = Math.max(80, b[2] - b[0] + 80), h = Math.max(80, b[3] - b[1] + 80), top = Math.min(Math.sqrt(MOST / (w * h)), 4000 / Math.max(w, h)), s = Math.min(cam.z * D, top), k = document.createElement('canvas'); k.width = Math.ceil(w * s); k.height = Math.ceil(h * s);
  const c = k.getContext('2d'); c.setTransform(k.width / w, 0, 0, k.height / h, -x * k.width / w, -y * k.height / h); l = { k, c, s, top, x, y, w, h, z: cam.z }; layers.set(key, l); for (const q of list) paint(c, q);
 }
 Object.assign(l, { from: by(key), notes, hide, list, tick }); return l;
}
function freshen() { // the view is still: let go of pictures not in use, and of those drawn for a very different size
 let again = false; for (const [key, l] of layers) if (l.tick < tick || l.s < l.top * .99 && Math.abs(Math.log(l.z / (isSheet(key) && S.r ? SZ_() : isG(key) && G2 ? cam.z * G2.k : cam.z))) > .12) { again ||= l.tick == tick; l.k.width = 0; layers.delete(key); } if (again || layers.size) draw();
}
const unlayer = () => { for (const l of layers.values()) l.k.width = 0; layers.clear(); };

const shut = () => spread < 0; // spread -1 is the closed book
// PDF page 1 is the cover. It opens to "page 0", its blank inside, facing PDF page 2. A one-page PDF has no cover.
const covered = () => doc.n > 1, isLeft = n => n == 0 || n % 2 == 1;
const pagesOf = s => s < 0 ? [-1, -1] : [s || !covered() ? s * 2 + 1 : 0, s * 2 + 2], spreads = () => Math.ceil(doc.n / 2);
const num = n => book ? baseNum(book.map[n]) : covered() && !up ? n - 1 : n; // the number shown to the reader. A book's cover is not counted; a title slide is, to match printed slide numbers
const entry = (s, d) => { const [a, b] = pagesOf(s); return b > doc.n || d > 0 && a ? a : b; }; // where Focus lands on a new spread
const first_ = (x, y) => up ? y < 0 : x < 0; // is this point on the first page's side of the binding?
function anchor(x, y) {
 if (inS) return S.k;
 if (inB) { const [m, n] = facing(); return 'g:p' + (first_(x, y) && m != null || n > doc.n ? m : n); }
 if (shut()) return 'p1';
 const e = notes ? PW + G + NW : PW;
 if (up ? x >= 0 && x <= e && Math.abs(y) <= PH : y >= 0 && y <= PH && Math.abs(x) <= e) { const n = pagesOf(spread)[first_(x, y) ? 0 : 1]; if (n <= doc.n) return 'p' + n; }
 return 'd' + spread;
}
const visible = () => inS ? by(S.k) : inB ? facing().flatMap(n => by('g:p' + n)) : shut() ? by('p1').filter(onPage) : [...pagesOf(spread).flatMap(n => by('p' + n)), ...by('d' + spread), ...by('pin')].filter(shown);
// Ink that lies in a notes column is hidden with the column.
const onPage = s => Math.abs(s.p[0]) <= PW;
const shown = s => notes || s.a[0] != 'p' || Math.abs(s.p[0]) <= PW;
function apply(op, back) {
 if (op.sheet) { if (back) sheets.splice(op.at, 0, op.sheet); else sheets = sheets.filter(q => q != op.sheet); }
 const out = new Set(back ? op.add : op.del); ink = ink.filter(s => !out.has(s)).concat(back ? op.del : op.add); reindex(); badges(); save();
}
function act(op, done) { if (inB) return outG(() => act(op, done)); const all = [...op.add, ...op.del]; if (all.length && all.every(s => isG(s.a) && !isSheet(s.a))) op.gs = G2.spread; op.s = op.gs != null ? 'g' : op.sheet ? op.sheet.id : [...op.add, ...op.del].every(s => isSheet(s.a)) ? (op.add[0] || op.del[0]).a : spread; if (done) { reindex(); badges(); save(); } else apply(op); undo.push(op); redo = []; buttons(); draw(); }
function history(from, to, back) { if (flip || cur || !from.length) return; const op = from.pop(); sel = null; showSel(); if (isSheet(op.s)) S.k = op.s; else if (op.s == 'g') G2.spread = op.gs; else if (op.s != spread) jump(op.s); apply(op, back); if (isSheet(op.s)) { if (!S.on) pull(true); else { tabs_(); lay(); } } to.push(op); buttons(); draw(); }

/* ---------- saving ---------- */
let seen = null, seenS = null; // this PDF's notes and the shared sheets as last read or saved, so a save can tell what was changed here
let late = null, lateS = null; // changes from elsewhere that wait for the pen to lift
let beyond = []; // bookmarks past the last page, kept in case the PDF was swapped for a shorter one
let saveT = 0;
const pack = () => ({ up, lists: lists.map(l => ({ ...l })), marks: [...marks, ...beyond].map(m => ({ ...m })), ink: full().filter(s => !isShared(s.a) && !isG(s.a)).map(encodeStroke), ...(G2 && { guest: { path: G2.path, x: r2(G2.x), y: r2(G2.y), k: Math.round(G2.k * 1e4) / 1e4, s: G2.spread } }), sheets: sheets.filter(q => !isShared(q.id) && !isG(q.id)).map(q => ({ ...q })), titles: Object.fromEntries([...marks, ...beyond].map(m => [m.n, String(baseNum(m.n))])) });
function store() { clearTimeout(saveT); saveT = 0; if (loading || !dirty_) return; dirty_ = false; const p = pack(); sent(host.save(p, seen), b => { if (seen == p) seen = b; }); if (late) late = merge(seen, p, late); seen = p; storeG();
 const s = sharedNow(); if (!same(s, seenS)) { sent(host.saveShared(s, seenS), b => { if (seenS == s) seenS = b; }); if (lateS) lateS = merge(seenS, s, lateS); seenS = s; } }
// The host answers { base } when a save failed: what the file is still known to hold. Going back to that, and trying again, keeps the
// unsaved strokes from being mistaken for ones that were deleted elsewhere.
function sent(answer, back) { Promise.resolve(answer).then(x => { if (!x || gone) return; back(x.base); dirty_ = true; if (!saveT) saveT = setTimeout(store, 5000); }); }
function save() { if (loading) return; dirty_ = true; clearTimeout(saveT); saveT = setTimeout(store, 1500); }
const position = () => loading || host.savePosition(book ? book.at : spread);
document.addEventListener('visibilitychange', () => { if (document.hidden) store(); else draw(); }, { signal }); // a tablet may have emptied the canvas meanwhile
window.addEventListener('pagehide', () => store(), { signal });
base.addEventListener('contextrestored', () => { for (const h of cache.values()) h.k.width = 0; cache.clear(); clearG(); forget(); strip(); draw(); settle(); });

/* ---------- page bitmaps ---------- */
let cache = new Map(), queue = [], busy = false, thumbs = [];
function toDark(k) { // invert lightness, then put the original hue back
 const o = document.createElement('canvas'); o.width = k.width; o.height = k.height; const c = o.getContext('2d');
 c.drawImage(k, 0, 0); c.globalCompositeOperation = 'difference'; c.fillStyle = '#fff'; c.fillRect(0, 0, o.width, o.height);
 c.globalCompositeOperation = 'color'; c.drawImage(k, 0, 0); c.globalCompositeOperation = 'lighten'; c.fillStyle = '#2a2a2c'; c.fillRect(0, 0, o.width, o.height); k.width = 0; return o;
}
function want(n, s, exact) {
 if (n < 1 || n > doc.n) return Promise.resolve();
 const h = cache.get(n); if (h && (exact ? Math.abs(h.s - s) < .01 : h.s >= s * .9)) return Promise.resolve();
 return new Promise(r => { queue.push({ n, s, r, d: doc, k: dark() }); pump(); });
}
async function pump() {
 if (inB) return void setTimeout(pump);
 if (busy || cur) return; const j = queue.shift(); if (!j) return; busy = true; let slow = 0;
 try {
  if (j.d == doc && j.k == dark() && (j.thumb || Math.abs(Math.floor((j.n - 1) / 2) - spread) < 2 || j.keep)) {
   let k = await Promise.race([j.fn ? j.fn() : j.d.render(j.n, j.s), new Promise((_, no) => { slow = setTimeout(() => no(Error('This page took too long to draw')), 30000); })]); if (j.k) k = toDark(k);
   if (j.d == doc && j.k == dark()) { if (j.thumb) j.thumb(k); else { const o = cache.get(j.n); cache.set(j.n, { k, s: j.s }); if (o) o.k.width = 0; draw(); } }
  }
 } catch (e) { console.error(e); } finally { clearTimeout(slow); busy = false; j.r?.(); setTimeout(pump); }
}
let settleT = 0;
function settle() { if (loading) return; // once the view is still, sharpen what is on screen and warm the neighbours
 clearTimeout(settleT); settleT = setTimeout(() => {
  if (flip || cur || anim) return settle();
  queue = queue.filter(j => !j.g && (j.thumb || (j.r(), false)));
  for (const [n, h] of cache) if (Math.abs(Math.floor((n - 1) / 2) - spread) > 1) { h.k.width = 0; cache.delete(n); }
  const top = Math.min(4, 3000 / Math.max(PW, PH)), hot = clamp(cam.z * D, 1.2, top);
  const t = queue; queue = [];
  if (shut()) want(1, hot); else if (!spread && covered()) want(1, Math.min(1.6, top), true);
  if (!shut()) for (const n of pagesOf(spread)) want(n, hot);
  for (const n of [...pagesOf(spread + 1), ...pagesOf(spread - 1)]) want(n, Math.min(1.6, top), true);
  freshen(); wantG(); queue.push(...t); pump();
 }, 160);
}

/* ---------- drawing ---------- */
let due = false;
const draw = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; frame(); }); } };
const world = (c, z = cam.z) => c.setTransform(D * z, 0, 0, D * z, D * (W / 2 - cam.x * z), D * (H / 2 - cam.y * z));
const toW = (x, y) => [(x - W / 2) / cam.z + cam.x, (y - H / 2) / cam.z + cam.y];
const sheet = () => dark() ? '#2a2a2c' : '#fff';
function pageTo(c, n, left) { const h = cache.get(n), [x, y] = org(left); c.fillStyle = sheet(); c.fillRect(x, y, PW, PH); if (h && h.k.width) c.drawImage(h.k, x, y, PW, PH); }
function spine(c, w) { const g = c.createLinearGradient(0, 0, w, 0), a = dark() ? .5 : .2; g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(.3, `rgba(0,0,0,${a * .3})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.save(); swap(c); c.fillRect(Math.min(0, w), 0, Math.abs(w), PV()); c.restore(); }
function slideFrame() { // Focus: the old view moves out sideways (slides: upwards) and the new page follows it in
 const f = flip, s = spread, c = cam; flip = null; spread = f.to; cam = up ? { ...f.c1, y: f.c1.y - f.dir * (1 - f.t) * H / f.c1.z } : { ...f.c1, x: f.c1.x - f.dir * (1 - f.t) * W / f.c1.z }; scene(); flip = f; spread = s; cam = c;
 B.setTransform(1, 0, 0, 1, 0, 0); const by_ = -f.dir * f.t; B.drawImage(f.old, up ? 0 : Math.round(by_ * base.width), up ? Math.round(by_ * base.height) : 0);
}
function scene() {
 if (flip?.slide) return slideFrame();
 const c = B, dk = dark(), vb = [...toW(0, 0), ...toW(W, H)];
 const put = (key, a = 1, only) => { if (a <= 0) return; c.globalAlpha = a; inkIn(c, key, only ? by(key).filter(only) : notes || key[0] != 'p' || key == 'pin' ? by(key) : by(key).filter(shown)); c.globalAlpha = 1; };
 c.imageSmoothingQuality = 'high'; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = dk ? '#1b1b1c' : '#dcdcda'; c.fillRect(0, 0, base.width, base.height); world(c);
 // dot grid: spacing doubles as you zoom out
 let g = 24; for (let i = 0; i < 12 && g * cam.z < 22; i++) g *= 2; c.fillStyle = dk ? '#3a3a3d' : '#bcbcba'; const r = 1.1 / cam.z;
 c.beginPath(); for (let x = Math.ceil(vb[0] / g) * g; x < vb[2]; x += g) for (let y = Math.ceil(vb[1] / g) * g; y < vb[3]; y += g) c.rect(x - r, y - r, 2 * r, 2 * r); c.fill();
 if (loading) return;
 // how far the book is open: notes, pinned scrap and the left half fade in with it
 const open = !flip ? (shut() ? 0 : 1) : shut() ? flip.t : flip.to < 0 ? 1 - flip.t : 1, late = clamp(open * 2 - 1, 0, 1);
 if (notes && late) for (const [x, y, second] of up ? [[PW + G, -PH], [PW + G, 0, true]] : [[-PW - G - NW, 0], [PW + G, 0, true]]) {
  c.globalAlpha = late;
  if (second && pagesOf(spread)[1] > doc.n && !flip) continue;
  c.fillStyle = dk ? '#242426' : '#f3f3f1'; c.strokeStyle = dk ? '#3d3d41' : '#c6c6c4'; c.lineWidth = 1; c.beginPath(); c.roundRect(x, y + (up ? 3 : 0), NW, PH - (up ? 6 : 0), 6); c.fill(); c.stroke();
  c.fillStyle = dk ? '#8d8d95' : '#77777d'; c.font = '13px -apple-system,Inter,sans-serif'; c.fillText('Notes', x + 12, y + 22);
 }
 c.globalAlpha = 1;
 const t = flip ? flip.t : 0, to = flip ? flip.to : spread, now = pagesOf(spread), nxt = pagesOf(to);
 // soft shadow and the block of pages on each side
 const U = PU(), V = PV(); c.save(); swap(c);
 for (const [o, a] of [[10, .05], [6, .07], [3, .09]]) { c.fillStyle = `rgba(0,0,0,${a * (dk ? 2 : 1)})`; const lone = now[1] > doc.n && !flip; if (open == 1) c.fillRect(-U - o, -o / 3, (lone ? U : 2 * U) + 2 * o, V + o * 1.6); else { c.fillRect(-o * (1 - late), -o / 3, U + o * (2 - late), V + o * 1.6); c.globalAlpha = late ** 10; c.fillRect(-U - o, -o / 3, U + o, V + o * 1.6); c.globalAlpha = 1; } }
 c.fillStyle = dk ? '#38383b' : '#efefed'; c.strokeStyle = dk ? '#1b1b1c' : '#b9b9b6'; c.lineWidth = .6;
 for (let i = 3; i; i--) { if (spread >= i) { c.fillRect(-U - i * 1.8, i, U, V); c.strokeRect(-U - i * 1.8, i, U, V); } if (spreads() - 1 - spread >= i) { c.fillRect(i * 1.8, i, U, V); c.strokeRect(i * 1.8, i, U, V); } }
 c.restore();
 if (flip) {
  for (const n of now) put('p' + n, 1 - t * 3); for (const n of nxt) put('p' + n, t * 3 - 2);
  turn(c); const gone_ = by('d' + spread), come = by('d' + to);
  if (calm.matches || gone_.length + come.length > 400) { put('d' + spread, 1 - t * 2.5); put('d' + to, t * 2.5 - 1.5); } /* too much ink to swirl smoothly */ else { swirl(c, gone_, t / .58, flip.dir); swirl(c, come, (1 - t) / .58, -flip.dir); }
 } else if (shut()) { coverTo(c, true); put('p1', 1, onPage); }
 else {
  pageTo(c, now[0], true); spine(c, -46);
  if (now[1] <= doc.n) { pageTo(c, now[1], false); spine(c, 46); }
  for (const n of now) put('p' + n); ribbons(c, now[0], true, true); if (now[1] <= doc.n) ribbons(c, now[1], false, true); put('d' + spread);
 }
 put('pin', late);
 if (G2?.doc && late > 0) { c.globalAlpha = late; inG(() => guestTo(c)); c.globalAlpha = 1; world(c); }
 if (sel && !sel.sheet && !sel.g) box_(c);
 if (crop) box_(c, crop);
}
function inkIn(c, key, all) { // everything with this anchor, and what is being dragged on top
 const hide = sel && (sel.dx || sel.dy || sel.k != 1) && all.some(s => sel.set.has(s)) ? sel.set : undefined; inkTo(c, key, all, hide);
 if (hide) { c.save(); pose(c); for (const s of all) if (hide.has(s)) paint(c, s); c.restore(); }
}
// While a selection is dragged it is only drawn elsewhere (dx, dy) or larger (k, about the corner at) and changes when let go.
function pose(c) { c.translate(sel.dx, sel.dy); if (sel.k != 1) { c.translate(...sel.at); c.scale(sel.k, sel.k); c.translate(-sel.at[0], -sel.at[1]); } }
function boxed() { const p = sel.pad, [x, y, X, Y] = sel.b, f = (v, i) => (sel.at ? sel.at[i] + (v - sel.at[i]) * sel.k : v) + (i ? sel.dy : sel.dx); return [f(x + p, 0) - p, f(y + p, 1) - p, f(X - p, 0) + p, f(Y - p, 1) + p]; } // the box as it is drawn
function grip(x, y) { // which part of the selection is here: a corner [i, j] of its box, true for the middle, or nothing
 const b = sel.b, r = 22 / cam.z, w = b[2] - b[0], h = b[3] - b[1], u = (x - b[0]) / w, v = (y - b[1]) / h; if (u > .3 && u < .7 && v > .1 && v < .9 || v > .3 && v < .7 && u > .1 && u < .9) return true;
 const i = u < .5 ? 0 : 2, j = v < .5 ? 1 : 3; return Math.hypot(x - b[i], y - b[j]) < r ? [i, j] : u > 0 && u < 1 && v > 0 && v < 1;
}
function box_(c, s = sel) {
 if (s == crop && s.g && s.src && (s.dx || s.dy)) { c.save(); c.translate(s.dx, s.dy); for (const q of pieces(s)) paint(c, q); c.restore(); }
 else if (s == crop && (s.dx || s.dy)) { // the piece being carried off the page
  const h = cache.get(s.n), [x, y, X, Y] = s.b, f = h ? h.k.width / PW : 0; c.save(); c.translate(s.dx, s.dy); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 14 * D; c.fillStyle = sheet(); c.fillRect(x, y, X - x, Y - y); c.shadowColor = 'transparent';
  if (f) c.drawImage(h.k, s.r[0] * f, s.r[1] * f, s.r[2] * f, s.r[3] * f, x, y, X - x, Y - y); for (const q of s.own) paint(c, q); c.restore();
 }
 { const b = s == sel ? boxed() : s.b.map((v, i) => v + (i % 2 ? s.dy : s.dx)), dk = dark(); c.strokeStyle = dk ? '#a48bff' : '#6a45d8'; c.lineWidth = 1.5 / cam.z; c.setLineDash([6 / cam.z, 5 / cam.z]); c.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); c.setLineDash([]);
  if (s == sel) for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) { c.beginPath(); c.arc(x, y, 6 / cam.z, 0, 7); c.fillStyle = dk ? '#2f2f33' : '#fff'; c.fill(); c.stroke(); } }
}

/* ---------- data sheets ---------- */
// A sheet of paper pulled up over the desk. Its ink has the anchor "sheet" (this PDF) or "shared" (every PDF).
// The drawing tools work on it through within(), which points the camera at the sheet for the length of one call.
const SW = 800, HEAD = 56, S = { on: false, t: 0, k: host.options().sheetTab || 'sheet', f: host.options().sheetSize || .5, x: 0, y: 0, z: 1, r: null }; // SW: width in sheet units at zoom 1; f: share of the height; x, y: its top left corner in view; z: zoom
let inS = false, home = null, roll = null; // roll: the fingers on the sheet, or the glide after them
const SZ_ = () => S.r.w / SW * S.z; // screen pixels per sheet unit
// Every PDF has the sheets "sheet" (its own) and "shared" (one for all PDFs). Further ones are "sheet:id" and "shared:id".
// sheets holds the further ones, and either of the first two if it has been renamed.
let sheets = []; const scrolls = {}, TOP = { x: 0, y: 0, z: 1 }; // where each sheet was left
// A second book on the desk brings its own, as "g:sheet" and "g:sheet:id".
const guestS = () => !!G2?.doc && !G2.locked, firstName = k => k == 'shared' ? 'All PDFs' : k == 'g:sheet' ? G2.doc.name : guestS() ? root().name : 'This PDF', isSheet = a => /^((g:)?sheet|shared)(:|$)/.test(a), isShared = a => /^shared(:|$)/.test(a);
const sheetList = () => ['sheet', ...(guestS() ? ['g:sheet'] : []), 'shared'].flatMap(k => [sheets.find(q => q.id == k) || { id: k, name: firstName(k) }, ...sheets.filter(q => q.id.startsWith(k + ':'))]), sheetName = k => sheetList().find(q => q.id == k)?.name;
const bookOf = k => isG(k) ? G2?.doc?.name : root().name, whose = k => guestS() ? `“${bookOf(k)}”` : 'this PDF'; // for telling sheets apart when two books are open
const sharedNow = () => ({ lists: [], marks: [], ink: ink.filter(s => isShared(s.a)).map(encodeStroke), sheets: sheets.filter(q => isShared(q.id)).map(q => ({ ...q })) });
const overS = (x, y) => S.on && S.r && x > S.r.x && x < S.r.x + S.r.w && y > S.r.y && y < S.r.b;
function within(f) {
 if (inS) return f(); const r = S.r, z = SZ_(); home = cam; inS = true; cam = { z, x: S.x + (W / 2 - r.x) / z, y: S.y + (H / 2 - r.y - HEAD) / z };
 try { return f(); } finally { cam = home; inS = false; }
}
function frame() { if (gone) return; if (inB) return outG(frame); tick++; const c = cam; if (inS) cam = home; scene(); cam = c; if (S.t && S.r) within(sheetTo); if (cur?.done) enter(cur.sheet ? 's' : cur.g ? 'g' : '')(() => lay_(B, cur.done)); barG(); }
function sheetTo() {
 const c = B, r = S.r, dk = dark(), z = SZ_(); c.setTransform(D, 0, 0, D, 0, 0); c.save();
 for (const [o, a] of [[14, .04], [8, .06], [3, .09]]) { c.fillStyle = `rgba(0,0,0,${a * (dk ? 2 : 1)})`; c.beginPath(); c.roundRect(r.x - o, r.y - o / 2, r.w + 2 * o, r.b - r.y + o, 16); c.fill(); }
 c.beginPath(); c.roundRect(r.x, r.y, r.w, r.b - r.y, 14); c.fillStyle = dk ? '#2f2f33' : '#fffef8'; c.fill(); c.clip();
 c.beginPath(); c.rect(r.x, r.y + HEAD, r.w, r.b - r.y - HEAD); c.clip();
 c.strokeStyle = dk ? '#424248' : '#dfe3ec'; c.lineWidth = 1; c.beginPath(); for (let y = Math.ceil((S.y + 1) / 32) * 32; r.y + HEAD + (y - S.y) * z < r.b; y += 32) { const Y = Math.round(r.y + HEAD + (y - S.y) * z) + .5; c.moveTo(r.x, Y); c.lineTo(r.x + r.w, Y); } c.stroke();
 const all = by(S.k);
 if (!all.length && cur?.k != 'ink') { c.fillStyle = dk ? '#a9a9b1' : '#5c5c63'; c.textAlign = 'center'; c.font = '15px -apple-system,Inter,sans-serif'; c.fillText(isShared(S.k) ? 'This sheet is in every PDF. Write formulas or constants here.' : `This sheet belongs to ${whose(S.k)}. Write formulas or definitions here.`, r.x + r.w / 2, r.y + HEAD + 54, r.w - 30); c.fillText('To copy writing from a page, circle it with the select tool.', r.x + r.w / 2, r.y + HEAD + 80, r.w - 30); }
 world(c); inkIn(c, S.k, all);
 if (sel?.sheet) box_(c); c.restore();
}
const low = () => { let y = 0; for (const s of by(S.k)) { if (!s.b) shape(s); y = Math.max(y, s.b[3]); } return y; }; // where the writing ends
// The sheet has no edges: whatever is put beside or above it widens how far it scrolls. With nothing there and no zoom it only scrolls up and down.
function clampS() {
 let l = 0, t = 0, R = SW, b = 0; for (const s of by(S.k)) { if (!s.b) shape(s); if (s.b[0] < 0) l = Math.min(l, s.b[0] - 20); if (s.b[1] < 0) t = Math.min(t, s.b[1] - 20); if (s.b[2] > SW) R = Math.max(R, s.b[2] + 20); b = Math.max(b, s.b[3]); }
 const see = SW / S.z, tall = (S.r?.room || 0) * SW / (S.r?.w || SW); S.x = clamp(S.x, Math.min(l, R - see), Math.max(l, R - see)); S.y = clamp(S.y, t, Math.max(t, b - 60 / S.z, tall * (1 - 1 / S.z)));
}
function lay(px) { // work out where the sheet is; px is its height while it is being dragged
 const el = $('sheet'); if (!S.t) { el.hidden = true; S.r = null; return; }
 const b = box($('bot')).top - 8, room = Math.max(160, b - box($('top')).bottom - 8), h = px ?? clamp(S.f, .25, 1) * room, w = Math.min(W - 20, 900), y = b - h + (1 - S.t) * (h + 20);
 S.r = { x: (W - w) / 2, y, w, b: b + (1 - S.t) * (h + 20), room }; clampS();
 el.hidden = false; el.style.cssText = `left:${S.r.x}px;top:${y}px;width:${w}px`;
}
const ALL = '<svg viewBox="0 0 24 24"><path d="M5 4h4v16H5zM9 4h4v16H9zM14 5l4-1 3 15-4 1z"/></svg>'; // marks a sheet that is in every PDF
const ONE = '<svg viewBox="0 0 24 24"><path d="M12 6c-2-1.500-5-2-8-2v14c3 0 6 .5 8 2 2-1.500 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14"/></svg>'; // marks one that belongs to the second book
function tabs_() {
 if (!sheetName(S.k)) { S.k = 'sheet'; Object.assign(S, scrolls.sheet || TOP); } const box = $('sheets'), had = box.scrollLeft; box.textContent = '';
 for (const q of sheetList()) { const b = el('button', { ariaPressed: String(q.id == S.k) }, el('span', {}, q.name)); b.dataset.k = q.id; if (isShared(q.id)) { b.insertAdjacentHTML('afterbegin', ALL); b.setAttribute('aria-description', 'In every PDF'); } else if (guestS()) { b.setAttribute('aria-description', 'In ' + bookOf(q.id)); if (isG(q.id)) b.insertAdjacentHTML('afterbegin', ONE); } if (/^(g:sheet|shared)$/.test(q.id) && guestS()) b.classList.add('next'); box.append(b); }
 box.scrollLeft = had; const on = box.querySelector('[aria-pressed=true]'); if (on && box.clientWidth) { if (on.offsetLeft < box.scrollLeft) box.scrollLeft = on.offsetLeft - 20; if (on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = on.offsetLeft + on.offsetWidth - box.clientWidth + 20; }
 $('sheetb').setAttribute('aria-expanded', S.on); $('sheetb').setAttribute('aria-pressed', S.on); draw();
}
function toTab(k) { if (k == S.k) return; if (sel?.sheet) { sel = null; showSel(); } roll = null; scrolls[S.k] = { x: S.x, y: S.y, z: S.z }; S.k = k; Object.assign(S, scrolls[k] || TOP); if (!isG(k)) host.saveOptions({ sheetTab: k }); tabs_(); if (S.on) lay(); }
// Naming a sheet. A name that has been typed is kept however the panel is left; only Cancel drops it.
let naming = null;
function named() { const n = naming; naming = null; if (!n || !guestS() && isG(n.kind || n.id)) return; const name = n.name.trim(); if (n.fresh) { if (!name && !n.ok) return; const q = { id: n.kind + ':' + uid(), name: name || 'Sheet ' + (sheetList().length + 1) }; sheets.push(q); toTab(q.id); } else { let q = sheets.find(q => q.id == n.id); if (!name || name == sheetName(n.id)) return; if (!q) sheets.push(q = { id: n.id }); q.name = name; tabs_(); } save(); }
function namePanel() {
 const n = naming, e = $('shed'); e.textContent = ''; const f = field({ ariaLabel: 'Sheet name', id: 'shname', value: n.name, placeholder: 'Formulas, constants…', maxLength: 40, oninput: () => { n.name = f.value; } }, () => { n.ok = true; pops(); });
 const kind = s => el('button', { ariaPressed: String(n.kind == s), onmousedown: k => { k.preventDefault(); }, onclick: () => { n.kind = s; namePanel(); $('shname').focus(); } }, el('span', {}, s == 'shared' ? 'All PDFs' : guestS() ? bookOf(s) : 'Only this PDF'));
 e.append(el('label', {}, n.fresh ? 'Name of the new sheet' : 'Sheet name'), f, n.fresh ? el('div', { className: 'chips' }, kind('sheet'), guestS() && kind('g:sheet'), kind('shared')) : el('p', {}, isShared(n.id) ? 'This sheet is in every PDF.' : `This sheet is only in ${whose(n.id)}.`),
  el('div', { className: 'rowf end' }, !n.fresh && n.id.includes(':') && el('button', { id: 'shdel', onclick: () => { if (!n.sure) { n.sure = true; return namePanel(); } naming = null; pops(); const q = sheets.find(q => q.id == n.id); act({ add: [], del: by(n.id).slice(), sheet: q, at: sheets.indexOf(q) }); tabs_(); lay(); toast('Sheet deleted. Undo brings it back.'); } }, n.sure ? isShared(n.id) ? 'Delete it from every PDF?' : 'Delete it and its notes?' : 'Delete'),
   n.fresh && el('button', { onclick: () => { naming = null; pops(); } }, 'Cancel'), el('button', { className: 'go', id: 'shok', onclick: () => { n.ok = true; pops(); } }, n.fresh ? 'Create' : 'Done')));
}
function nameSheet(n) { pops(); naming = n; namePanel(); const e = $('shed'); e.hidden = false; e.style.top = box($('top')).bottom + 8 + 'px'; e.style.left = Math.max(10, (W - e.offsetWidth) / 2) + 'px'; $('shname').focus(); }
function whichSheet(from, go_) { // ask where to copy to, once there is a real choice
 const all = sheetList(); if (all.length < 3) return go_(); const e = $('which'), left = from.style.left, top = from.style.top; e.textContent = '';
 e.append(el('p', {}, 'Copy to'), ...all.map(q => { const b = el('button', { ariaPressed: String(q.id == S.k), onclick: () => { e.hidden = true; toTab(q.id); go_(); } }, el('span', {}, q.name)); if (isShared(q.id) || isG(q.id)) b.insertAdjacentHTML('afterbegin', isG(q.id) ? ONE : ALL); return b; }));
 from.hidden = true; e.hidden = false; e.style.left = clamp(parseFloat(left), 10, Math.max(10, W - e.offsetWidth - 10)) + 'px'; e.style.top = clamp(parseFloat(top), 10, Math.max(10, H - e.offsetHeight - 10)) + 'px';
}
let slip = 0;
function pull(on, from = S.t) { // slide the sheet up or away
 if (sel?.sheet) { sel = null; showSel(); } S.on = on; roll = null; layout(); tabs_(); const me = ++slip, ms = calm.matches ? 1 : 280, t0 = performance.now(), px = S.r && !on ? S.r.b - S.r.y : undefined;
 const f = n => { if (me != slip || gone) return; const u = clamp((n - t0) / ms, 0, 1); S.t = from + ((on ? 1 : 0) - from) * (1 - (1 - u) ** 3); lay(on ? undefined : px); draw(); if (u < 1) requestAnimationFrame(f); }; requestAnimationFrame(f);
}
function scrollS(dx, dy) { S.x += dx / SZ_(); S.y += dy / SZ_(); clampS(); if (sel?.sheet && !cur) showSel(); draw(); }
function zoomS(f, x, y) { const q = S.r, z = SZ_(), a = S.x + (x - q.x) / z, b = S.y + (y - q.y - HEAD) / z; S.z = clamp(S.z * f, .3, 6); S.x = a - (x - q.x) / SZ_(); S.y = b - (y - q.y - HEAD) / SZ_(); scrollS(0, 0); }
function handle(el, tap) { // drag up to pull the sheet out or resize it, down to put it away
 let s = null;
 el.addEventListener('pointerdown', e => { if (loading || e.target.closest('#pd-grab button')) return; place(); s = { y: Y_(e), id: e.pointerId, h: S.on ? S.r.b - S.r.y : 0, on: S.on }; try { el.setPointerCapture(e.pointerId); } catch {} });
 el.addEventListener('pointermove', e => { if (s?.id != e.pointerId) return; const d = s.y - Y_(e); if (!s.go && Math.abs(d) < 8) return;
  if (!s.go) { s.go = true; pops(); slip++; if (sel?.sheet) { sel = null; showSel(); } if (!S.on) { S.on = true; layout(); tabs_(); } S.t = 1; lay(Math.max(HEAD, s.h)); }
  s.px = clamp(s.h + d, HEAD, S.r.room); lay(s.px); draw(); });
 const done = e => { if (s?.id != e.pointerId) return; const q = s; s = null; if (!q.go) return tap?.(e); el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 60); if (q.px < Math.min(130, S.r.room * .22)) return pull(false); S.f = q.px / S.r.room; host.saveOptions({ sheetSize: S.f }); lay(); draw(); };
 el.addEventListener('pointerup', done); el.addEventListener('pointercancel', done);
}

/* ---------- a second book on the desk ---------- */
// It lies on the desk like a scrap of paper that has pages: x, y is where its binding is, k its size. Its own pages, page size and
// bookmarks take the place of the main book's for the length of one call to inG(), so the drawing tools work on it unchanged.
// Its ink has anchors like "g:p3" and is saved in that PDF's own notes. Only its pages can be written on: the desk is the main book's.
let G2 = null, inB = false, mainCtx = null;
const isG = a => a[0] == 'g', r2 = v => Math.round(v * 100) / 100, UNDER = 'The second book is in the way there. Let go beside it.';
const ctx = () => ({ doc, spread, up, PW, PH, notes, cache, marks, book, cam }), use = q => { ({ doc, spread, up, PW, PH, notes, cache, marks, book, cam } = q); };
function inG(f) {
 if (inB || !G2?.doc) return f(); mainCtx = ctx(); const q = G2; use({ doc: q.doc, spread: q.spread, up: q.up, PW: q.doc.w, PH: q.doc.h, notes: false, cache: q.cache, marks: q.marks, book: null, cam: { z: cam.z * q.k, x: (cam.x - q.x) / q.k, y: (cam.y - q.y) / q.k } }); inB = true;
 try { return f(); } finally { use(mainCtx); inB = false; }
}
function outG(f) { const q = ctx(); use(mainCtx); inB = false; try { return f(); } finally { mainCtx = ctx(); use(q); inB = true; } }
const facing = () => shut() ? [null, 1] : pagesOf(spread); // its two pages; a closed book shows only its cover
const pagesBox = () => up ? [0, shut() ? 0 : -PH, PW, PH] : [shut() ? 0 : -PW, 0, PW, PH];
function rectG() { const q = G2, w = q.doc.w * q.k, h = q.doc.h * q.k, one = q.spread < 0; return q.up ? [q.x, q.y - (one ? 0 : h), q.x + w, q.y + h] : [q.x - (one ? 0 : w), q.y, q.x + w, q.y + h]; }
const covers = (x, y) => { const b = rectG(); return x > b[0] && x < b[2] && y > b[1] && y < b[3]; };
const overG = (x, y) => !!G2?.doc && !loading && !shut() && covers(...toW(x, y));
const enter = z => z == 's' ? within : z == 'g' ? inG : f => f();
function zone(x, y) { // what a touch here works on: a data sheet, the second book, or the main desk
 if (overS(x, y)) return 's'; const [u, v] = toW(x, y); if (tool == 'clip' && crop && u > crop.b[0] && u < crop.b[2] && v > crop.b[1] && v < crop.b[3]) return '';
 if (sel && tool == 'lasso' && !sel.sheet && enter(sel.g ? 'g' : '')(() => grip(...toW(x, y)))) return sel.g ? 'g' : ''; return overG(x, y) ? 'g' : '';
}
const toDesk = s => ({ ...s, key: undefined, b: null, path: null, p: s.p.map((v, i) => v * G2.k + (i % 3 == 0 ? G2.x : i % 3 == 1 ? G2.y : 0)) }), boxToDesk = b => b.map((v, i) => v * G2.k + (i % 2 ? G2.y : G2.x));
function guestTo(c) {
 const [a, b] = facing(), [x, y, X, Y] = pagesBox(), dk = dark(); world(c); const al = c.globalAlpha;
 for (const [o, q] of [[14, .05], [8, .07], [3, .1]]) { c.fillStyle = `rgba(0,0,0,${q * (dk ? 2 : 1)})`; c.fillRect(x - o, y - o / 3, X - x + 2 * o, Y - y + o * 1.6); }
 if (a != null) { pageTo(c, a, true); spine(c, -46); } if (b <= doc.n) { pageTo(c, b, false); spine(c, 46); } else { c.fillStyle = dk ? '#38383b' : '#efefed'; c.fillRect(0, 0, PW, PH); }
 for (const n of [a, b]) if (n != null) inkIn(c, 'g:p' + n, by('g:p' + n));
 if (a != null) ribbons(c, a, true, false); if (b <= doc.n) ribbons(c, b, false, false); c.globalAlpha = al; if (sel?.g) box_(c);
}
function wantG() { // sharpen its open pages, and have the next ones ready
 if (!G2?.doc || shut()) return; const q = G2, top = Math.min(4, 3000 / Math.max(q.doc.w, q.doc.h)), hot = clamp(cam.z * q.k * D, 1, top), now = inG(facing), near = inG(() => [...pagesOf(spread + 1), ...(spread > 0 ? pagesOf(spread - 1) : [1])]);
 for (const [n, h] of q.cache) if (!now.includes(n) && !near.includes(n)) { h.k.width = 0; q.cache.delete(n); }
 for (const [list, s] of [[now, hot], [near, 1]]) for (const n of list) { const h = q.cache.get(n); if (!n || n > q.doc.n || h && h.s >= s * .9) continue;
  queue.push({ g: true, d: doc, k: dark(), fn: () => q.doc.render(n, s), thumb: k => { if (G2 != q) { k.width = 0; return; } const o = q.cache.get(n); q.cache.set(n, { k, s }); if (o) o.k.width = 0; draw(); } }); }
}
function clearG() { if (!G2) return; for (const h of G2.cache.values()) h.k.width = 0; G2.cache.clear(); }
function barG() { // its controls follow it around; they are ordinary buttons over the canvas
 const e = $('gbar'), z = $('gsize'), b = G2?.doc && !shut() && !flip && !loading && rectG(), px = b && [(b[0] - cam.x) * cam.z + W / 2, (b[1] - cam.y) * cam.z + H / 2, (b[2] - cam.x) * cam.z + W / 2, (b[3] - cam.y) * cam.z + H / 2];
 const hide = !px || px[2] < 40 || px[0] > W - 40 || px[3] < 90 || px[1] > H - 40 || S.t && S.r && px[1] - 24 > S.r.y - 20; e.hidden = hide; z.hidden = hide || S.t && S.r && px[3] > S.r.y - 14 || px[3] > H - 20; if (hide) return;
 const at = inG(() => facing().filter(n => n && n <= doc.n)), no = n => G2.up || G2.doc.n < 2 ? n : n - 1, t = G2.spread < 0 ? 'Cover' : at.map(no).join('–') + ' of ' + no(G2.doc.n); if ($('gpg').textContent != t) $('gpg').textContent = t; const s = e.querySelector('span'); if (s.textContent != G2.doc.name) s.textContent = G2.doc.name;
 $('gprev').disabled = G2.spread <= (G2.doc.n > 1 ? -1 : 0); $('gnext').disabled = G2.spread >= Math.ceil(G2.doc.n / 2) - 1; const w = e.offsetWidth;
 e.style.left = clamp((px[0] + px[2]) / 2 - w / 2, 8, Math.max(8, W - w - 8)) + 'px'; e.style.top = Math.max(74, px[1] - 56) + 'px'; z.style.left = px[2] - 14 + 'px'; z.style.top = px[3] - 14 + 'px';
}
function stepG(d) { const q = G2, to = q ? q.spread + d : 0; if (!q?.doc || cur || to < (q.doc.n > 1 ? -1 : 0) || to >= Math.ceil(q.doc.n / 2)) return; if (sel?.g) { sel = null; showSel(); } q.spread = to; save(); draw(); settle(); }
function closeUp() { const b = rectG(), c = fit(b[0] - 6, b[1] - (b[3] - b[1]) * .09, b[2] + 6, b[3] + 6, 'spread'); if (Math.abs(cam.z / c.z - 1) < .1) look('desk'); else fly(c); }
async function croppedG(p) { // a piece of the second book is kept as a picture, because the main book's notes cannot point into another PDF
 const q = G2, first = facing()[0] != null && first_(p[0], p[1]), n = facing()[first ? 0 : 1], [ox_, oy_] = org(first), x0 = clamp(Math.min(p[0], p[2]) - ox_, 0, PW), x1 = clamp(Math.max(p[0], p[2]) - ox_, 0, PW), y0 = clamp(Math.min(p[1], p[3]) - oy_, 0, PH), y1 = clamp(Math.max(p[1], p[3]) - oy_, 0, PH), w = x1 - x0, h = y1 - y0;
 if (w * cam.z < 14 || h * cam.z < 14) return; if (!n || n > doc.n) return toast('There is nothing printed here to clip.');
 const b = [x0 + ox_, y0 + oy_, x1 + ox_, y1 + oy_], own = by('g:p' + n).filter(s => { if (s.src) return false; if (!s.b) shape(s); const x = (s.b[0] + s.b[2]) / 2, y = (s.b[1] + s.b[3]) / 2; return x > b[0] && x < b[2] && y > b[1] && y < b[3]; }).map(toDesk);
 const me = crop = { g: true, b: boxToDesk(b), own, src: null, dx: 0, dy: 0 }; draw();
 try { me.src = snap(await q.doc.render(n, snapAt({ w, h }), { x: x0, y: y0, w, h })); if (crop == me) { showCrop(); draw(); } }
 catch (e) { console.error(e); if (crop == me) { crop = null; draw(); toast('That piece could not be copied.'); } }
}
// Saving compares with the last time and passes on only the differences, so everything else in the other PDF's notes stays as it is there.
const nowG = () => ({ lists: [], marks: [], ink: ink.filter(s => isG(s.a)).map(s => { const q = encodeStroke(s); q[0] = q[0].slice(2); return q; }), sheets: sheets.filter(q => isG(q.id)).map(q => ({ ...q, id: q.id.slice(2) })) });
const partG = data => ({ lists: [], marks: [], ink: (data?.ink || []).filter(s => /^(p\d|sheet(:|$))/.test(s[0])), sheets: data?.sheets || [] }); // its pages and data sheets; its desks and booklets are not shown here
const order = q => JSON.stringify([...q.sheets].sort((x, y) => x.id < y.id ? -1 : 1)), alike = (p, q) => order(p) == order(q) && !lacks(p.ink, q.ink).length && !lacks(q.ink, p.ink).length;
function storeG() { if (!guestS()) return; const now = nowG(); if (alike(now, G2.saved)) return; const q = G2; sent(host.saveSecond(G2.path, { now, was: G2.saved, up: G2.up, n: G2.doc.n }), b => { if (q.saved == now) q.saved = b; }); if (G2.late) G2.late = merge(G2.saved, now, G2.late); G2.saved = now; }
function putG(d) { ink = ink.filter(s => !isG(s.a)).concat(d.ink.map(s => { const q = decodeStroke(s); q.a = 'g:' + q.a; return q; })); sheets = sheets.filter(q => !isG(q.id)).concat(d.sheets.map(q => ({ ...q, id: 'g:' + q.id }))); undo = undo.filter(o => !isG(String(o.s))); redo = redo.filter(o => !isG(String(o.s))); reindex(); buttons(); tabs_(); }
function adoptSecond(path, data) { if (gone || G2?.path != path || G2.locked) return; const wait = !!G2.late; G2.late = partG(data); G2.fresh = data?.marks || []; if (!wait) takeG(); } // its notes changed: from its own tab, another device, or this desk
function takeG(q = G2) {
 if (gone || !q || G2 != q || !q.doc || !q.late) return; if (cur || naming || sel?.g || sel?.sheet && isG(S.k)) return void setTimeout(() => takeG(q), 700);
 const got = q.late, now = nowG(), all = merge(q.saved, now, got); q.late = null; q.marks = q.fresh; q.saved = got; if (!alike(all, now)) putG(all); draw(); if (!alike(all, got)) save();
}
async function placeG(at) { // show the second book recorded in this PDF's notes, or none
 if (!at?.path) { if (G2) offG(true); return; } if (G2?.path == at.path) { if (G2.doc) { Object.assign(G2, { x: at.x, y: at.y, k: at.k, spread: clamp(at.s, G2.doc.n > 1 ? -1 : 0, Math.ceil(G2.doc.n / 2) - 1) }); draw(); settle(); } return; }
 if (G2) offG(true); const q = G2 = { path: at.path, x: at.x, y: at.y, k: at.k, spread: at.s, cache: new Map(), marks: [], saved: partG(null), late: null, doc: null }; let got = null, d = null;
 try { got = await host.loadSecond(at.path); d = await asDoc(got.pdf, got.name); } catch (e) { console.error(e); if (G2 == q && !gone) { toast('The second PDF could not be opened: ' + at.path, 6000); } return; } // the place is kept, in case the file has yet to sync
 if (G2 != q || gone) return void got.pdf.destroy(); q.pdf = got.pdf; q.path = got.path || q.path; q.up = d.w > d.h; q.marks = got.data?.marks || []; q.locked = got.locked || q.up && !!got.data?.ink.length && !got.data.up; q.saved = partG(q.locked ? null : got.data); if (q.locked) toast('The notes of the second PDF cannot be read here. Writing on it will not be saved.', 9000);
 if (at.fresh) { // beside the main book, as tall as it is, and clear of what is already on the desk
  const h = up ? 2 * PH : PH; q.k = h / (q.up ? 2 * d.h : d.h); q.spread = d.n > 1 ? 0 : 0; let l = PW + (notes ? G + NW : 0) + 70; for (const s of [...by('d' + spread), ...by('pin')]) { if (!s.b) shape(s); if (s.b[2] > l - 30 && s.b[1] < PH && s.b[3] > (up ? -PH : 0)) l = Math.max(l, s.b[2] + 40); }
  q.x = q.up ? l : l + d.w * q.k; q.y = up ? (q.up ? 0 : -PH) : q.up ? PH / 2 : 0;
 }
 q.spread = clamp(q.spread, d.n > 1 ? -1 : 0, Math.ceil(d.n / 2) - 1); q.doc = d; putG(q.saved); draw(); settle(); takeG();
 if (at.fresh) { save(); if (shut()) go(0); view = 'desk'; layout(); buttons(); if (!flip) fly(deskCam()); if (!host.options().guestTold) { host.saveOptions({ guestTold: true }); toast('Drag the bar to move the book, the corner to resize it. Swipe its pages to turn them.', 8000); } }
}
function addSecond(path) { if (G2) offG(); return placeG({ path, fresh: true, x: 0, y: 0, k: 1, s: 0 }); }
function offG(quiet_) { if (!G2) return; if (cur) end(true); if (!quiet_) { save(); store(); } if (sel?.g || sel?.sheet && isG(S.k)) { sel = null; showSel(); } if (crop?.g) { crop = null; showCrop(); } clearG(); G2.pdf?.destroy?.(); G2 = null; for (const [k, h] of clips) if (isG(k)) { if (h.k) h.k.width = 0; clips.delete(k); } putG(partG(null)); if (S.on) lay(); if (!quiet_) save(); buttons(); draw(); settle(); }

/* ---------- the page turn ---------- */
// Desk ink spirals into the binding as a page turns, and the next desk's ink spirals out. u: 0 = in place, 1 = all inside the book.
function swirl(c, list, u, way) {
 if (u >= 1 || !list.length) return; const [X, Y] = up ? [PW / 2, 0] : [0, PH / 2], far = s => Math.hypot((s.b[0] + s.b[2]) / 2 - X, (s.b[1] + s.b[3]) / 2 - Y);
 let most = 1; for (const s of list) { if (!s.b) shape(s); most = Math.max(most, far(s)); }
 for (const s of list) { // the nearest strokes go first and the rest trail after them
  const v = clamp(Math.max(0, u) * 1.6 - .6 * far(s) / most, 0, 1), e = v * v * (3 - 2 * v), k = 1 - e; if (k < .01) continue;
  c.save(); c.globalAlpha = Math.min(1, k * 5); c.translate(X, Y); c.rotate(way * e * 4.2); c.scale(k, k); c.translate(-X, -Y); paint(c, s); c.restore();
 }
}
// The sheet folds along the line halfway between its corner and where that corner has been lifted to.
function coverTo(c, live) { // page 1 on the right-hand side, with its ink and a crease along the spine
 pageTo(c, 1, false); if (!live) inkTo(c, 'p1', by('p1').filter(onPage));
 const g = up ? c.createLinearGradient(0, 0, 0, 26) : c.createLinearGradient(0, 0, 26, 0), k = dark() ? 2 : 1; [[0, .22], [.3, .06], [.42, .16], [.6, .03], [1, 0]].forEach(([p, v]) => g.addColorStop(p, `rgba(0,0,0,${v * k})`)); c.fillStyle = g; c.fillRect(0, 0, up ? PW : 26, up ? 26 : PH); ribbons(c, 1, false, live);
}
function bake(n) {
 if (n == null || n > doc.n) return null;
 const s = Math.min(cam.z * D, 2, 2000 / Math.max(PW, PH)), k = document.createElement('canvas'); k.width = Math.ceil(PW * s); k.height = Math.ceil(PH * s);
 const c = k.getContext('2d'), [x, y] = org(isLeft(n)); c.scale(k.width / PW, k.height / PH); if (n == 'cover') { coverTo(c); return k; } c.translate(-x, -y); pageTo(c, n, isLeft(n)); spine(c, isLeft(n) ? -46 : 46); inkTo(c, 'p' + n, by('p' + n).filter(shown)); ribbons(c, n, isLeft(n)); return k;
}
function begin(to, low) {
 const dir = to > spread ? 1 : -1, side2 = s => s < 0 ? [null, 'cover'] : pagesOf(s), a = side2(spread), b = side2(to), k = dir > 0 ? [a[0], a[1], b[0], b[1]] : [a[1], a[0], b[1], b[0]];
 sel = crop = null; showSel(); const slide = view == 'focus' && !shut(); let old = null;
 if (slide) { scene(); old = document.createElement('canvas'); old.width = base.width; old.height = base.height; old.getContext('2d').drawImage(base, 0, 0); }
 flip = { slide, old, to, dir, shut: shut(), low: low !== false, t: 0, tex: slide ? [] : k.map(bake), c0: { ...cam }, c1: to < 0 ? coverCam() : shut() ? (view == 'focus' ? focusCam(entry(to, 1)) : view == 'desk' ? deskCam(to) : spreadCam()) : null };
}
function cut(poly, nx, ny, d) { // keep the part where n·p <= d
 const out = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = p[0] * nx + p[1] * ny - d, b = q[0] * nx + q[1] * ny - d; if (a <= 0) out.push(p); if (a * b < 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); return out;
}
const trace = (c, p) => { c.beginPath(); p.forEach(q => c.lineTo(q[0], q[1])); c.closePath(); };
function turn(c) {
 const { t, dir, low, tex: [stay, front, back, under] } = flip, U = PU(), V = PV(), m = Math.sin(Math.PI * t), cy = low ? V : 0;
 const tx = (k, x, mirror) => { if (!k) return; c.save(); c.translate(mirror ? x + U : x, 0); if (mirror) c.scale(-1, 1); swap(c); c.drawImage(k, 0, 0, PW, PH); c.restore(); };
 c.save(); swap(c); if (dir < 0) c.scale(-1, 1); const mir = dir < 0;
 tx(stay, -U, mir);
 const px = U * Math.cos(Math.PI * t), py = cy + (low ? -1 : 1) * U * (up ? .16 : .24) * m, dx = U - px, dy = cy - py, len = Math.hypot(dx, dy);
 if (len < 1) { tx(front, 0, mir); c.restore(); return; }
 const nx = dx / len, ny = dy / len, d = nx * (U + px) / 2 + ny * (cy + py) / 2, page = [[0, 0], [U, 0], [U, V], [0, V]];
 tx(under, 0, mir);
 const lift = cut(page, -nx, -ny, -d), flat = cut(page, nx, ny, d);
 // shadow falling on the page being uncovered
 c.save(); trace(c, page); c.clip(); const sw = 30 + 110 * m; let g = c.createLinearGradient(nx * d, ny * d, nx * (d + sw), ny * (d + sw)); g.addColorStop(0, `rgba(0,0,0,${.42 * Math.min(1, m * 2)})`); g.addColorStop(.35, `rgba(0,0,0,${.14 * m})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; trace(c, lift); if (under) c.fill(); c.restore();
 if (flat.length > 2) { c.save(); trace(c, flat); c.clip(); tx(front, 0, mir); c.restore(); }
 if (lift.length > 2) {
  const flap = lift.map(([x, y]) => { const k = 2 * (x * nx + y * ny - d); return [x - k * nx, y - k * ny]; });
  c.save(); c.beginPath(); c.rect(-U - 12, -U, 2 * U + 12, V + 2 * U); c.clip(); c.lineJoin = 'round'; for (let w = 4; w < 60; w += 5) { c.strokeStyle = `rgba(0,0,0,${.018 * m * (dark() ? 1.8 : 1)})`; c.lineWidth = w; trace(c, flap); c.stroke(); } c.restore();
  c.save(); trace(c, flap); c.clip(); c.save(); c.transform(1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * d * nx, 2 * d * ny); tx(back, 0, !mir); c.restore();
  // shading that makes the lifted sheet look curved at the fold
  const fw = len / 2; g = c.createLinearGradient(nx * d, ny * d, nx * (d - fw), ny * (d - fw)); const k = m * (dark() ? 1.3 : 1);
  g.addColorStop(0, `rgba(0,0,0,${.34 * k})`); g.addColorStop(.1, `rgba(0,0,0,${.1 * k})`); g.addColorStop(.22, `rgba(255,255,255,${.3 * m * (dark() ? .3 : 1)})`); g.addColorStop(.42, `rgba(0,0,0,${.05 * k})`); g.addColorStop(1, `rgba(0,0,0,${.13 * k})`);
  c.fillStyle = g; c.fillRect(-2 * U, -V, 4 * U, 3 * V); c.restore();
 }
 c.restore();
}
function setT(t) { flip.t = t; if (flip.c1 && !flip.slide) mix(flip.c0, flip.c1, t * t * (3 - 2 * t)); draw(); }
function finish(done) { const f = flip; if (!f) return; flip = null; if (done) { spread = f.to; if (f.c1) cam = { ...f.c1 }; after(); } else { cam = { ...f.c0 }; draw(); settle(); } if (f.old) f.old.width = 0; f.tex.forEach(k => k && (k.width = 0)); if (done && f.to >= 0 && f.shut) greet(); }
function run(done) { // let go of the page: it falls one way or the other
 const f = flip, a = f.t, b = done ? 1 : 0, ms = calm.matches ? 1 : f.slide ? 120 + 220 * Math.abs(b - a) : 240 + ((f.shut || f.to < 0 ? 700 : 480) + (by('d' + spread).length || by('d' + f.to).length ? 420 : 0)) * Math.abs(b - a), // a little longer when there is ink to swirl
   t0 = performance.now();
 f.auto = done; const step = n => { if (flip != f) return; const u = clamp((n - t0) / ms, 0, 1), e = a > .02 ? 1 - (1 - u) ** 2 : u * u * (3 - 2 * u); setT(a + (b - a) * e); if (u < 1) requestAnimationFrame(step); else finish(done); }; requestAnimationFrame(step);
}
async function go(to, page) {
 if (loading) return;
 if (to < first() || to >= spreads() || flip || cur) return;
 if (to == spread) { if (view == 'focus' && page) fly(focusCam(page)); return; }
 const from = spread;
 const need = (to < 0 ? [1] : pagesOf(to)).filter(n => n > 0 && n <= doc.n && !cache.has(n));
 if (need.length) { const all = need.map(n => new Promise(r => { queue.unshift({ n, s: 1.6, r, d: doc, k: dark(), keep: true }); })); pump(); await Promise.race([Promise.all(all), new Promise(r => setTimeout(r, 900))]); if (flip || cur || spread != from) return; }
 stop(); begin(to); if (view == 'focus' && to >= 0) flip.c1 = focusCam(page || entry(to, flip.dir)); run(true);
}
function jump(s) { const was = shut(); spread = s; if (s < 0) cam = coverCam(); else if (view == 'focus') cam = focusCam(entry(s, 1)); else if (was) cam = camFor(view); after(); }
const first = () => doc.n > 1 ? -1 : 0;
const here = () => { const [a, b] = pagesOf(spread); return b > doc.n ? a : a ? (side() ? b : a) : (up ? cam.y < -PH / 4 : cam.x < -PW / 4) ? a : b; };
const side = () => (up ? cam.y : cam.x) < 1 ? 0 : 1;
function step(d) {
 if (flip || loading) return; const [a, b] = pagesOf(spread);
 if (view == 'focus' && !shut()) { const s = side(); if (d > 0 && !s && b <= doc.n) return fly(focusCam(b)); if (d < 0 && s && a) return fly(focusCam(a)); }
 go(spread + d);
}

/* ---------- camera ---------- */
const mix = (a, b, t) => { const z = Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * t), k = Math.abs(b.z - a.z) < 1e-3 ? t : (1 / a.z - 1 / z) / (1 / a.z - 1 / b.z); cam.x = a.x + (b.x - a.x) * k; cam.y = a.y + (b.y - a.y) * k; cam.z = z; };
const area = v => { const t = box($('top')).bottom + 12, b = box($('bot')); return [t, v == 'focus' ? H - 8 : b.top - 14]; };
function fit(x0, y0, x1, y1, v) { // a pane can be only a few pixels wide while it opens, so the zoom must never reach zero
 const [t, b] = area(v), z = Math.min(Math.max(40, W - 28) / (x1 - x0), Math.max(80, b - t) / (y1 - y0)); return { z, x: (x0 + x1) / 2, y: (y0 + y1) / 2 - ((t + b) / 2 - H / 2) / z }; }
const spreadCam = () => { const e = notes ? PW + G + NW : PW + 6; return up ? fit(-6, -PH, e, PH, 'spread') : fit(-e, 0, e, PH, 'spread'); };
const coverCam = () => fit(-10, 0, PW + 10, PH, 'spread');
function deskCam(at = spread) { let b = up ? [-PW * .9, -PH * 1.7, PW * 2.2, PH * 1.7] : [-PW * 2.3, -PH * .75, PW * 2.3, PH * 1.75]; if (G2?.doc) { const q = rectG(); b = [Math.min(b[0], q[0] - 30), Math.min(b[1], q[1] - 70), Math.max(b[2], q[2] + 30), Math.max(b[3], q[3] + 30)]; } for (const s of [...by('d' + at), ...by('pin')]) { if (!s.b) shape(s); b = [Math.min(b[0], s.b[0] - 40), Math.min(b[1], s.b[1] - 40), Math.max(b[2], s.b[2] + 40), Math.max(b[3], s.b[3] + 40)]; } return fit(...b, 'desk'); }
function focusCam(n) {
 if (up) { // the whole slide, as large as it goes. Its notes column peeks in from the right; drag sideways to reach it.
  const [t] = area('focus'), b = box($('bot')).top - 10, all = PW + (notes ? G + NW : 0), z = Math.min(Math.max(40, W - 16) / (PW + (notes ? G + 26 : 0)), Math.max(80, b - t) / PH), see = (W - 16) / z;
  return { z, x: (see < all ? see : all) / 2, y: (isLeft(n) && !(covered() && n == 1) ? -PH : PH) / 2 - ((t + b) / 2 - H / 2) / z };
 }
 const left = isLeft(n), col = notes && W > 620, trim = col ? 0 : PW * .075; // no notes column: use the page margins for bigger text
 const x0 = left ? (col ? -PW - G - NW : -PW + trim) : trim, x1 = left ? -trim : (col ? PW + G + NW : PW - trim);
 const [t, b] = area('focus'), z = Math.max(40, W - (col ? 24 : 0)) / (x1 - x0), tall = PH * z > b - t; return { z, x: (x0 + x1) / 2, y: tall ? (H / 2 - t) / z : PH / 2 - ((t + b) / 2 - H / 2) / z };
}
const camFor = v => shut() ? coverCam() : v == 'desk' ? deskCam() : v == 'spread' ? spreadCam() : focusCam(here());
const stop = () => { anim = null; };
function fly(to) { const a = { ...cam }, me = anim = {}, ms = calm.matches ? 1 : 340, t0 = performance.now(); const f = n => { if (anim != me) return; const u = clamp((n - t0) / ms, 0, 1); mix(a, to, 1 - (1 - u) ** 3); draw(); if (u < 1) requestAnimationFrame(f); else { anim = null; cam = { ...to }; buttons(); draw(); settle(); } }; requestAnimationFrame(f); }
function look(v, page) { if (flip || loading) return; const was = shut() ? 0 : here(); view = v; layout(); if (shut()) return go(0); buttons(); fly(v == 'focus' ? focusCam(page ?? was) : camFor(v)); }
function infer() { if (shut()) return; const z = spreadCam().z, v = cam.z < z * .8 ? 'desk' : cam.z > z * 1.25 && Math.abs(cam.x) < PW + G + NW ? 'focus' : 'spread'; if (v != view) { view = v; layout(); } buttons(); }
function zoom(f, x, y) { stop(); zoomed = performance.now(); const [a, b] = toW(x, y); cam.z = clamp(cam.z * f, .06, 8); cam.x = a - (x - W / 2) / cam.z; cam.y = b - (y - H / 2) / cam.z; draw(); settle(); }

/* ---------- pen ---------- */
const SZ = [1.3, 2.1, 3.6];
let dirty = null, seenPen = 0, quiet = 0;
// Drop points that lie on the line between their neighbours: the pen reports far more of them than a stroke needs.
function thin(p, z) { // z: screen pixels per unit
 if (p.length < 12) return p; const off = .1 / z, far = 7 / z, keep = [0]; let a = 0;
 for (let i = 6; i < p.length; i += 3) {
  const X = p[i] - p[a], Y = p[i + 1] - p[a + 1], l = X * X + Y * Y; let ok = l < far * far;
  for (let j = a + 3; ok && j < i; j += 3) { const t = clamp(((p[j] - p[a]) * X + (p[j + 1] - p[a + 1]) * Y) / (l || 1), 0, 1); ok = Math.hypot(p[j] - p[a] - X * t, p[j + 1] - p[a + 1] - Y * t) < off && Math.abs(p[j + 2] - p[a + 2] - (p[i + 2] - p[a + 2]) * t) < off; }
  if (!ok) keep.push(a = i - 3);
 }
 keep.push(p.length - 3); const all = new Set(keep); // the curve cuts corners by how far apart its points are, so a bend keeps the points on either side of it
 for (let k = 1; k < keep.length - 1; k++) { const b = keep[k - 1], c = keep[k], d = keep[k + 1]; if (Math.hypot(p[b] + p[d] - 2 * p[c], p[b + 1] + p[d + 1] - 2 * p[c + 1], p[b + 2] + p[d + 2] - 2 * p[c + 2]) > 1.2 / z) { all.add(c - 3); all.add(c + 3); } }
 return [...all].sort((x, y) => x - y).flatMap(i => p.slice(i, i + 3));
}
function wipe() { if (dirty) { L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(...dirty); dirty = null; } }
function add(e) { // width stays constant on screen, whatever the zoom
 const [x, y] = toW(X_(e), Y_(e)), p = cur.p, z = cam.z; if (p.length && Math.hypot(x - p.at(-3), y - p.at(-2)) * z < .8) return;
 let r = SZ[size] / 2 / z; if (cur.t == 'hi') r *= 8; else if (e.pointerType == 'pen') { const w = r * (.45 + 1.1 * (e.pressure || .4)); r = p.length ? p.at(-1) * .6 + w * .4 : w; } p.push(x, y, r);
}
// A long stroke is drawn in stages: what lies well behind the pen goes onto the page at once, and only the end of it is redrawn with
// every movement. The whole stroke is drawn properly when the pen lifts.
function lay_(c, list) { c.save(); if (inS) { const q = S.r; c.setTransform(D, 0, 0, D, 0, 0); c.beginPath(); c.rect(q.x, q.y + HEAD, q.w, q.b - q.y - HEAD); c.clip(); } world(c); for (const s of list) paint(c, s); c.restore(); }
function showLive(e) {
 const from = cur.from || 0, last = cur.p.length / 3; if (cur.t == 'pen' && last - from > 90) { const part_ = { t: 'pen', c: cur.c, p: cur.p.slice(from * 3, (last - 20) * 3) }; (cur.done ||= []).push(part_); lay_(B, [part_]); cur.from = last - 24; }
 wipe(); L.save(); if (inS) { const q = S.r; L.setTransform(D, 0, 0, D, 0, 0); L.beginPath(); L.rect(q.x, q.y + HEAD, q.w, q.b - q.y - HEAD); L.clip(); } const n = cur.p.length; if (cur.t != 'hi' && e.getPredictedEvents) for (const q of e.getPredictedEvents().slice(0, 2)) { const [x, y] = toW(X_(q), Y_(q)); cur.p.push(x, y, cur.p.at(-1)); }
 const tail = shape({ t: cur.t, c: cur.c, p: cur.from ? cur.p.slice(cur.from * 3) : cur.p }); world(L); paint(L, tail); L.restore(); cur.p.length = n;
 const b = tail.b, k = 6, x = (b[0] - cam.x) * cam.z + W / 2, y = (b[1] - cam.y) * cam.z + H / 2; dirty = [(x - k) * D, (y - k) * D, ((b[2] - b[0]) * cam.z + 2 * k) * D, ((b[3] - b[1]) * cam.z + 2 * k) * D].map(Math.round);
}
const segd = (x, y, a, b, c, d) => { const u = c - a, v = d - b, t = clamp(((x - a) * u + (y - b) * v) / (u * u + v * v || 1), 0, 1); return Math.hypot(x - a - u * t, y - b - v * t); };
function rub(e) { // walk from the last position so a fast swipe cannot jump over a line
 const [x, y] = toW(X_(e), Y_(e)), [u, v] = cur.at || [x, y], n = Math.min(60, Math.ceil(Math.hypot(x - u, y - v) * cam.z / 6)) || 1; cur.at = [x, y];
 for (let i = 1; i <= n; i++) rubAt(u + (x - u) * i / n, v + (y - v) * i / n);
}
function rubAt(x, y) {
 const r = 9 / cam.z; let hit = false;
 for (const s of visible()) { if (s.src) continue; if (!s.b) shape(s); const b = s.b, p = s.p; if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue; for (let i = 0; i < p.length; i += 3) { const j = Math.max(0, i - 3); if (segd(x, y, p[j], p[j + 1], p[i], p[i + 1]) < r + p[i + 2]) { cur.del.push(s); hit = true; break; } } }
 if (hit) { const k = new Set(cur.del); ink = ink.filter(s => !k.has(s)); reindex(); draw(); }
}
function lasso() { wipe(); world(L); L.strokeStyle = dark() ? '#a48bff' : '#6a45d8'; L.lineWidth = 1.6 / cam.z; L.setLineDash([6 / cam.z, 5 / cam.z]); L.beginPath(); for (let i = 0; i < cur.p.length; i += 2) L.lineTo(cur.p[i], cur.p[i + 1]); L.stroke(); L.setLineDash([]); dirty = [0, 0, live.width, live.height]; }
const inside = (x, y, p) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y != p[j + 1] > y && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
let was = null; // the tool in use before a finger tapped a clip; it comes back when the clip is let go of
function start(e) {
 stop(); pops(); if (flip) finish(flip.auto ?? false); if (!inS && !inB && shut() && !onCover(X_(e), Y_(e))) return; hint();
 const [x, y] = toW(X_(e), Y_(e));
 if (sel && (!!sel.sheet != inS || !!sel.g != inB)) { sel = null; showSel(); draw(); }
 let back = false; if (sel) { const h = tool == 'lasso' && grip(x, y); if (h) { cur = { id: e.pointerId, k: h.length ? 'size' : 'move', x, y, cx: X_(e), cy: Y_(e), sheet: inS, g: inB };
   if (h.length) { const b = sel.b, p = sel.pad, c = i => b[i] + (i < 2 ? p : -p); sel.at = [c(2 - h[0]), c(4 - h[1])]; cur.to = [c(h[0]), c(h[1])]; } $('selb').hidden = true; return; }
  back = !!was; sel = null; showSel(); if (was) setTool(was); draw(); }
 if (tool == 'clip' && !inS) {
  if (!inB && crop?.src && x > crop.b[0] && x < crop.b[2] && y > crop.b[1] && y < crop.b[3]) { cur = { id: e.pointerId, k: 'carry', x, y }; $('clipb').hidden = true; }
  else { crop = null; showCrop(); draw(); cur = { id: e.pointerId, k: 'crop', p: [x, y, x, y] }; }
 }
 else if (tool == 'erase') { cur = { id: e.pointerId, k: 'erase', del: [] }; rub(e); }
 else if (tool == 'lasso' && clipAt(x, y).size) { pick(clipAt(x, y)); $('selb').hidden = true; cur = { id: e.pointerId, k: 'move', x, y }; }
 else if (tool == 'lasso' || tool == 'clip') cur = { id: e.pointerId, k: 'lasso', p: [x, y] };
 else { cur = { id: e.pointerId, k: 'ink', a: anchor(x, y), t: tool, c: col, p: [] }; add(e); showLive(e); }
 cur.back = back; cur.cx = X_(e); cur.cy = Y_(e); cur.sheet = inS; cur.g = inB; clearTimeout(quiet); R.classList.add('writing');
}
function move(e) {
 if (Math.hypot(X_(e) - cur.cx, Y_(e) - cur.cy) > 6) cur.far = true;
 const list = e.getCoalescedEvents?.() || [], ev = list.length ? list : [e];
 if (cur.k == 'ink') { ev.forEach(add); showLive(e); }
 else if (cur.k == 'erase') ev.forEach(rub);
 else if (cur.k == 'crop') { const [x, y] = toW(X_(e), Y_(e)); cur.p[2] = x; cur.p[3] = y; wipe(); world(L); const p = cur.p; L.fillStyle = dark() ? 'rgba(164,139,255,.2)' : 'rgba(106,69,216,.12)'; L.strokeStyle = dark() ? '#a48bff' : '#6a45d8'; L.lineWidth = 1.6 / cam.z; L.beginPath(); L.rect(p[0], p[1], p[2] - p[0], p[3] - p[1]); L.fill(); L.stroke(); dirty = [0, 0, live.width, live.height]; }
 else if (cur.k == 'carry') { const [x, y] = toW(X_(e), Y_(e)); crop.dx = x - cur.x; crop.dy = y - cur.y; cur.ex = X_(e); cur.ey = Y_(e); draw(); }
 else if (cur.k == 'move') { const [x, y] = toW(X_(e), Y_(e)); sel.dx = x - cur.x; sel.dy = y - cur.y;
  if (inS) { const q = S.r, z = cam.z, m = 30 / z, b = sel.b, R = S.x + q.w / z, l = S.y + (q.b - q.y - HEAD) / z; sel.dx = clamp(sel.dx, S.x + m - b[2], R - m - b[0]); sel.dy = clamp(sel.dy, S.y + m - b[3], l - m - b[1]); } 
  if (inB) { const b = sel.b, [l, t, R, d] = pagesBox(), u = (b[0] + b[2]) / 2, v = (b[1] + b[3]) / 2; sel.dx = clamp(sel.dx, l - u, R - u); sel.dy = clamp(sel.dy, t - v, d - v); } draw(); } // part of it stays in sight
 else if (cur.k == 'size') { const [x, y] = toW(X_(e), Y_(e)), [a, b] = sel.at, u = cur.to[0] - a, v = cur.to[1] - b, big = Math.max(Math.abs(u), Math.abs(v), .01); sel.k = clamp(1 + ((x - cur.x) * u + (y - cur.y) * v) / (u * u + v * v || 1), Math.min(1, 24 / cam.z / big), Math.max(1, 5000 / big)); draw(); }
 else { for (const q of ev) cur.p.push(...toW(X_(q), Y_(q))); lasso(); }
}
function end(cancel) {
 if (cur?.sheet && !inS) return within(() => end(cancel)); if (cur?.g && !inB) return inG(() => end(cancel)); const c = cur; cur = null; if (!c) return;
 if (!inS && !inB && !c.far && !cancel && c.k != 'move' && c.k != 'size' && !c.del?.length) { const n = corner(c.cx, c.cy); if (n) { wipe(); R.classList.remove('writing'); pump(); return mark1(n, c.cx); } }
 if (!inS && !inB && shut() && !c.far && !cancel && c.k != 'move' && c.k != 'size' && !c.del?.length) { wipe(); R.classList.remove('writing'); pump(); go(0); return; }
 if (c.k == 'ink') { if (!cancel && (c.far || !c.back)) { /* a tap that only let go of a clip leaves no dot */ const s = shape({ a: c.a, t: c.t, c: c.c, p: thin(c.p, cam.z) }); act({ add: [s], del: [] }); due = false; frame(); } wipe(); }
 if (c.k == 'erase' && c.del.length) act({ add: [], del: c.del }, true);
 if (c.k == 'crop') { wipe(); if (!cancel && c.far) (inB ? croppedG : cropped)(c.p); }
 if (c.k == 'carry') { const { dx, dy } = crop; if (cancel || !c.far) { crop.dx = crop.dy = 0; showCrop(); draw(); } else if (overS(c.ex, c.ey)) { crop.dx = crop.dy = 0; const b = crop.b, X = ((b[0] + b[2]) / 2 + dx - cam.x) * cam.z + W / 2, Y = ((b[1] + b[3]) / 2 + dy - cam.y) * cam.z + H / 2, at = within(() => toW(X, Y)); toSheet(pieces(crop), b, at); crop = null; showCrop(); draw(); } else if (overG(c.ex, c.ey)) { crop.dx = crop.dy = 0; showCrop(); draw(); toast(UNDER); } else drop_(dx, dy); }
 if (c.k == 'lasso') { wipe(); const set = new Set(visible().filter(s => { if (s.src) return inside((s.p[0] + s.p[3]) / 2, (s.p[1] + s.p[4]) / 2, c.p); let k = 0; for (let i = 0; i < s.p.length; i += 3) k += inside(s.p[i], s.p[i + 1], c.p); return k > s.p.length / 6; })); pick(!set.size && !c.far ? clipAt(...c.p) : set); }
 if (c.k == 'size') { const { k, at: [x, y] } = sel; sel.k = 1; if (cancel || Math.abs(k - 1) < .005) { showSel(); draw(); } else { const del = [...sel.set], add = del.map(s => { const p = s.p.map((v, i) => i % 3 == 0 ? x + (v - x) * k : i % 3 == 1 ? y + (v - y) * k : v * k); return shape({ a: /^p\d/.test(s.a) ? anchor(p[0], p[1]) : s.a, t: s.t, c: s.c, p, src: s.src }); }), w = was; sel = null; act({ add, del }); pick(new Set(add)); was = w; } }
 if (c.k == 'move') { const { dx, dy } = sel; const under = !inS && !inB && (dx || dy) && G2?.doc && covers((sel.b[0] + sel.b[2]) / 2 + dx, (sel.b[1] + sel.b[3]) / 2 + dy); if (under) toast(UNDER); if (cancel || under || !dx && !dy) { sel.dx = sel.dy = 0; showSel(); draw(); } else { const add = [...sel.set].map(s => { const p = s.p.map((v, i) => i % 3 == 0 ? v + dx : i % 3 == 1 ? v + dy : v); return shape({ a: s.a == 'pin' ? 'pin' : anchor(p[0], p[1]), t: s.t, c: s.c, p, src: s.src }); }), del = [...sel.set]; sel = null; act({ add, del }); pick(new Set(add)); } }
 quiet = setTimeout(() => R.classList.remove('writing'), 900); pump(); settle();
}
function clipAt(x, y) { // the clip here, with the writing on it
 const set = new Set(), hit = visible().filter(s => s.src && x > s.p[0] && x < s.p[3] && y > s.p[1] && y < s.p[4]).pop(); if (!hit) return set; if (!hit.b) shape(hit); const b = hit.b; set.add(hit);
 for (const s of visible()) { if (s.src || s.a != hit.a) continue; if (!s.b) shape(s); const u = (s.b[0] + s.b[2]) / 2, v = (s.b[1] + s.b[3]) / 2; if (u > b[0] && u < b[2] && v > b[1] && v < b[3]) set.add(s); } return set;
}
function touched(x, y) { // a finger tapped here: take hold of a clip whatever the tool, or let go of it
 return enter(zone(x, y))(() => { const at = toW(x, y); if (sel && !!sel.sheet == inS && !!sel.g == inB && grip(...at)) return true; const set = clipAt(...at), t = was || tool; if (set.size) { setTool('lasso'); if (t != 'lasso') was = t; pick(set); return true; } if (sel) { if (was) setTool(was); else { sel = null; showSel(); draw(); } return true; } return false; });
}
function lift(e, x0, y0) { // a finger drags from here: if that is a clip lying on the desk or a sheet, it moves the clip
 const sh = overS(x0, y0); return tool != 'hand' && !overG(x0, y0) && (sh ? within : f => f())(() => {
  const [x, y] = toW(x0, y0), set = clipAt(x, y), [s] = set; if (!s || /^p\d/.test(s.a) || (s.b[2] - s.b[0]) * cam.z > W * .8 || (s.b[3] - s.b[1]) * cam.z > H * .8) return false; // on a page a drag turns it, and a clip that fills the screen has to let you pan
  const t = was || tool; setTool('lasso'); if (t != 'lasso') was = t; pick(set); $('selb').hidden = true; cur = { id: e.pointerId, k: 'move', x, y, cx: x0, cy: y0, sheet: sh, touch: true, first: e }; move(e); return true; });
}
function pick(set) { if (!inS && set.size && S.r && [...set].every(s => isSheet(s.a))) return within(() => pick(set)); if (!inS && !inB && set.size && G2?.doc && [...set].every(s => isG(s.a))) return inG(() => pick(set)); sel = null; if (set.size) { let b = [1e9, 1e9, -1e9, -1e9]; for (const s of set) b = [Math.min(b[0], s.b[0]), Math.min(b[1], s.b[1]), Math.max(b[2], s.b[2]), Math.max(b[3], s.b[3])]; const k = 8 / cam.z; sel = { set, b: [b[0] - k, b[1] - k, b[2] + k, b[3] + k], dx: 0, dy: 0, k: 1, pad: k, g: inB, sheet: [...set].every(s => isSheet(s.a)) }; } showSel(); draw(); }
function cropped(p) { // turn the box that was drawn into a piece of the page it started on
 const [px, py] = [p[0], p[1]], first = !shut() && first_(px, py), n = shut() ? 1 : pagesOf(spread)[first ? 0 : 1], src = n <= doc.n && real(n), [ox_, oy_] = org(first);
 const x0 = clamp(Math.min(p[0], p[2]) - ox_, 0, PW), x1 = clamp(Math.max(p[0], p[2]) - ox_, 0, PW), y0 = clamp(Math.min(p[1], p[3]) - oy_, 0, PH), y1 = clamp(Math.max(p[1], p[3]) - oy_, 0, PH);
 if ((x1 - x0) * cam.z < 14 || (y1 - y0) * cam.z < 14) return; if (!src || src > root().n) return toast('There is nothing printed here to clip.');
 const b = [x0 + ox_, y0 + oy_, x1 + ox_, y1 + oy_], own = by('p' + n).filter(s => { if (!s.b) shape(s); const x = (s.b[0] + s.b[2]) / 2, y = (s.b[1] + s.b[3]) / 2; return shown(s) && x > b[0] && x < b[2] && y > b[1] && y < b[3]; }), f = v => Math.round(v * 10) / 10;
 crop = { n, b, r: [x0, y0, x1 - x0, y1 - y0], own, src: `p${src} ${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)}`, dx: 0, dy: 0 }; showCrop(); draw();
}
const pieces = q => [{ t: 'clip', c: 0, src: q.src, p: [q.b[0], q.b[1], 0, q.b[2], q.b[3], 0] }, ...q.own]; // the clip and the writing on it
function showCrop() { if (inB) return outG(showCrop); const e = $('clipb'); e.hidden = !crop?.src; if (!crop?.src) return; $('cdesk').hidden = shut(); const b = crop.b, w = e.offsetWidth, y = (b[1] - cam.y) * cam.z + H / 2 - 66, low_ = (b[3] - cam.y) * cam.z + H / 2 + 12; e.style.left = clamp(((b[0] + b[2]) / 2 - cam.x) * cam.z + W / 2 - w / 2, 10, Math.max(10, W - w - 10)) + 'px'; e.style.top = clamp(y < 74 ? low_ : y, 74, H - 140) + 'px'; }
function drop_(dx, dy, then) { // leave the piece where it was let go, or beside the book
 const add = pieces(crop).map(s => { const p = s.p.map((v, i) => i % 3 == 0 ? v + dx : i % 3 == 1 ? v + dy : v); return { ...s, key: undefined, b: null, path: null, p }; }), b = add[0].p, to = anchor((b[0] + b[3]) / 2, (b[1] + b[4]) / 2);
 for (const s of add) { s.a = to; shape(s); } crop = null; showCrop(); act({ add, del: [] }); setTool('lasso'); pick(new Set(add)); then?.();
}
function beside() { // the nearest free place on the desk, level with the piece
 const [x0, y0, x1, y1] = crop.b, w = x1 - x0, h = y1 - y0, e = PW + (notes ? G + NW : 0) + 36, x = !up && first_(x0, y0) ? -e - w : e; let y = y0;
 const all = [...by('d' + spread), ...by('pin')].map(s => (s.b || shape(s), s.b)).concat(G2?.doc ? [rectG()] : []); for (let i = 0; i < 60; i++) { const hit = all.filter(b => b[0] < x + w + 8 && b[2] > x - 8 && b[1] < y + h + 8 && b[3] > y - 8); if (!hit.length) break; y = Math.max(...hit.map(b => b[3])) + 16; }
 return [x - x0, y - y0];
}
// A clip that has to work without its PDF is kept as a picture. It is written into a notes file, so it is only as large as it needs to be.
const snapAt = q => Math.min(2.5, 1200 / Math.max(q.w, q.h)), snap = k => { const png = k.toDataURL('image/png'), jpg = k.toDataURL('image/jpeg', .8); k.width = 0; return png.length < jpg.length ? png : jpg; };
async function stored(s) { // a clip that no longer needs its PDF
 if (!s.src || s.src.startsWith('data:')) return s; const q = part(s.src), k = await root().render(q.n, snapAt(q), q); return { ...s, src: snap(k) };
}
async function toSheet(items, b, at) { // copy onto the open data sheet, at the size it has on screen; at: where its middle goes on the sheet, or else after the rest
 const to = S.k, end_ = low(), z = Math.min(cam.z * SW / Math.min(W - 20, 900) / (at ? S.z : 1), (SW - 80) / (b[2] - b[0]) / (at ? Math.min(1, S.z) : 1)), h = (b[3] - b[1]) * z, x = at ? at[0] - (b[2] - b[0]) * z / 2 : 40, y = at ? at[1] - h / 2 : end_ ? end_ + 24 : 24, d = doc;
 try { if (isShared(to) || isG(to)) items = await Promise.all(items.map(stored)); } catch (e) { console.error(e); return toast('That piece could not be copied to that sheet.'); } if (gone || d != doc || !sheetName(to)) return;
 const add = items.map(s => shape({ a: to, t: s.t, c: s.c, src: s.src, p: s.p.map((v, i) => i % 3 == 0 ? x + (v - b[0]) * z : i % 3 == 1 ? y + (v - b[1]) * z : v * z) }));
 act({ add, del: [] }); if (!at) { S.z = Math.min(1, S.z); S.x = 0; S.y = Math.max(0, y - 60); } if (S.on) { lay(); draw(); } else pull(true); toast('Copied to “' + sheetName(to) + '”.');
}
function showSel() { showCrop(); if (sel?.sheet && !inS && S.r) return within(showSel); if (sel?.g && !inB) return inG(showSel); const e = $('selb'); e.hidden = !sel; if (!sel) return; $('pin').hidden = shut() || sel.sheet || sel.g; $('keep').hidden = sel.sheet || sel.g && [...sel.set].some(s => s.src?.[0] == 'p'); $('pin').textContent = [...sel.set].every(s => s.a == 'pin') ? 'Unpin' : 'Pin across pages'; const w = e.offsetWidth, x = ((sel.b[0] + sel.b[2]) / 2 - cam.x) * cam.z + W / 2, y = (sel.b[1] - cam.y) * cam.z + H / 2 - 70, under = (sel.b[3] - cam.y) * cam.z + H / 2 + 18; e.style.left = clamp(x - w / 2, 10, Math.max(10, W - w - 10)) + 'px'; e.style.top = clamp(y < 74 ? under : y, 74, H - 140) + 'px'; }

/* ---------- fingers and mouse ---------- */
let tapS = null; // the last tap on the sheet, to notice a double tap
function rollOn(e) { if (!roll?.p) roll = { p: new Map(), n: 0, vx: 0, vy: 0, t0: performance.now() }; if (roll.p.size > 1) return; roll.p.set(e.pointerId, { x: X_(e), y: Y_(e) }); roll.n = Math.max(roll.n, roll.p.size); roll.t = performance.now(); }
const held = e => tool == 'lasso' && !!sel && !!sel.sheet == overS(X_(e), Y_(e)) && !roll?.p && enter(sel.sheet ? 's' : sel.g ? 'g' : '')(() => !!grip(...toW(X_(e), Y_(e)))); // is this on the selection? Then a finger moves it too
const begin_ = e => { pops(); if (flip) finish(flip.auto ?? false); enter(zone(X_(e), Y_(e)))(() => start(e)); };
const pts = new Map(); let g = null, tap = null, space = false, vel = 0;
const onBook = (x, y) => { const [a, b] = toW(x, y); return up ? a > 0 && a < PW && Math.abs(b) < PH : Math.abs(a) < PW && b > 0 && b < PH; };
const onCover = (x, y) => { const [a, b] = toW(x, y); return a > 0 && a < PW && b > 0 && b < PH; };
const onSheet = (x, y) => { const [a, b] = toW(x, y); const e = PW + (notes ? G + NW : 0); return up ? a > 0 && a < e && Math.abs(b) < PH : Math.abs(a) < e && b > 0 && b < PH; };
const along = p => up ? p.y : p.x; // where a finger is in the direction that turns pages
const snug = () => !shut() && view == 'focus' && cam.z <= focusCam(1).z * 1.12; // Focus, not zoomed in further // pages plus notes columns
function regrip() { const a = [...pts.values()]; g = a.length > 1 ? { m: 'pinch', d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 } : a.length ? { m: g ? 'pan' : null, x: a[0].x, y: a[0].y, x0: a[0].x, y0: a[0].y, t0: performance.now(), l0: along(a[0]), l: along(a[0]) } : null; }
function release(ok) { if (g?.m == 'turn' && flip) { const v = g.v * -flip.dir; run(ok && (flip.t > (flip.slide ? .2 : .4) || v > .35)); } else if (g?.m == 'slide') { const go = ok && Math.abs(g.l - g.l0) > 50 && (g.l < g.l0) == !g.s; fly(focusCam(pagesOf(spread)[go ? 1 - g.s : g.s])); } }
base.addEventListener('pointerdown', e => {
 e.preventDefault(); place(); R.focus({ preventScroll: true }); if (loading) return; try { base.setPointerCapture(e.pointerId); } catch {}
 if (e.pointerType == 'pen') { seenPen = performance.now(); if (pts.size) { release(false); pts.clear(); g = null; } roll = null; if (cur?.touch) end(true); if (tool != 'hand' || held(e)) { if (!cur) begin_(e); return; } }
 else if (e.pointerType == 'touch') {
  if (cur && !cur.touch || performance.now() - seenPen < 350) return; // palm
  if (cur) { const f = cur.first, c = cur; if (c.k == 'erase' || c.k == 'move' || c.k == 'size') return; end(true); if (c.sheet) { roll = null; rollOn(f); rollOn(e); return; } pts.set(f.pointerId, { x: X_(f), y: Y_(f) }); }
  else if ((finger && tool != 'hand' && !roll?.p || held(e)) && !pts.size) { begin_(e); if (cur) { cur.touch = true; cur.first = e; } return; }
 } else if (e.button == 0 && tool != 'hand' && !space) { if (!cur) begin_(e); return; }
 if (!pts.size && (roll?.p || overS(X_(e), Y_(e)))) { pops(); rollOn(e); return; }
 pops(); if (flip && g?.m != 'turn') return; if (g?.m == 'turn') return;
 stop(); vel = 0; pts.set(e.pointerId, { x: X_(e), y: Y_(e) }); regrip();
});
base.addEventListener('pointermove', e => {
 if (e.pointerType == 'pen') seenPen = performance.now();
 if (cur?.id == e.pointerId) { if (cur.touch) cur.first = e; return enter(cur.sheet ? 's' : cur.g ? 'g' : '')(() => move(e)); }
 const f = roll?.p?.get(e.pointerId); if (f) { const n = performance.now(), mid = () => { const [a, b] = roll.p.values(); return b ? [(a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) || 1] : [a.x, a.y, 0]; };
  if (!roll.go) { if (roll.n < 2 && Math.hypot(X_(e) - f.x, Y_(e) - f.y) < 7) return; if (roll.n < 2 && lift(e, f.x, f.y)) { roll = null; return; } roll.go = true; } const [x, y, d] = mid(); f.x = X_(e); f.y = Y_(e); const [X, Y, d2] = mid(), k = Math.max(1, n - roll.t); roll.vx = roll.vx * .5 + (x - X) / k * .5; roll.vy = roll.vy * .5 + (y - Y) / k * .5; roll.t = n; scrollS(x - X, y - Y); if (d) zoomS(d2 / d, X, Y); return; }
 const p = pts.get(e.pointerId); if (!p || !g) return; p.x = X_(e); p.y = Y_(e);
 if (g.m == 'pinch') { const a = [...pts.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), x = (a[0].x + a[1].x) / 2, y = (a[0].y + a[1].y) / 2; cam.x -= (x - g.x) / cam.z; cam.y -= (y - g.y) / cam.z; zoom(d / (g.d || 1), x, y); Object.assign(g, { d, x, y }); showSel(); return; }
 const X = p.x - g.x0, Y = p.y - g.y0, P = up ? Y : X, Q = up ? X : Y;
 if (!g.m) {
  if (Math.hypot(X, Y) < 9) return; if (lift(e, g.x0, g.y0)) { g = null; pts.clear(); tap = null; hint(); return; } g.m = 'pan'; hint();
  if (overG(g.x0, g.y0)) { const u = G2.up ? Y : X, v = G2.up ? X : Y; if (Math.abs(u) > 1.4 * Math.abs(v)) { g.m = 'leaf'; return; } }
  else if (Math.abs(P) > 1.4 * Math.abs(Q) && (shut() ? onCover : onSheet)(g.x0, g.y0) && cam.z < focusCam(1).z * 1.12) {
   const d = P < 0 ? 1 : -1, s = side(), inner = view == 'focus' && !shut() && (d > 0 ? !s && pagesOf(spread)[1] <= doc.n : s && pagesOf(spread)[0]);
   if (inner) { g.m = 'slide'; g.s = s; g.c = up ? cam.y : cam.x; }
   else if (spread + d >= first() && spread + d < spreads() && !flip) { g.m = 'turn'; begin(spread + d, up ? toW(g.x0, 0)[0] > PW * .4 : toW(0, g.y0)[1] > PH * .4); if (view == 'focus' && flip.to >= 0) flip.c1 = focusCam(entry(flip.to, d)); }
   else if (view != 'desk' && !flip) g.m = 'end'; // nothing further that way: stay put rather than drag the page off the screen
  }
  g.x = p.x; g.y = p.y; g.px = p.x; g.t = performance.now(); g.v = 0;
 }
 if (g.m == 'leaf') return;
 const now = performance.now(), dt = Math.max(1, now - g.t); g.v = g.v * .5 + (along(p) - g.l) / dt * .5; g.l = along(p);
 if (g.m == 'turn' && flip?.slide) setT(clamp(-P * flip.dir / (up ? H : W), 0, 1));
 else if (g.m == 'turn' && flip) setT(Math.acos(1 - 2 * clamp(-P * flip.dir / (1.5 * Math.min(PU() * cam.z, (up ? H : W) * .8)), 0, .985)) / Math.PI);
 else if (g.m == 'slide') { cam[up ? 'y' : 'x'] = g.c - P / cam.z; draw(); }
 else if (g.m == 'pan' && up && snug()) { cam.x -= (p.x - g.x) / cam.z; vel = 0; hold(); draw(); showSel(); }
 else if (g.m == 'pan') { const free = shut() || view != 'focus' || cam.z > focusCam(1).z * 1.12; if (free) cam.x -= (p.x - g.x) / cam.z; cam.y -= (p.y - g.y) / cam.z; vel = vel * .5 + (p.y - g.y) / dt * .5; draw(); showSel(); }
 g.x = p.x; g.y = p.y; g.t = now;
});
function lifted(e) {
 if (e.pointerType == 'pen') seenPen = performance.now();
 if (cur?.id == e.pointerId) return end(e.type == 'pointercancel');
 if (roll?.p?.delete(e.pointerId)) { // one finger scrolls and glides, two zoom, a tap picks up a clip
  const q = roll; if (q.p.size) return; roll = null; if (e.type == 'pointercancel') return; const now = performance.now();
  if (q.n > 1) { if (Math.abs(S.z - 1) < .06) zoomS(1 / S.z, S.r.x, S.r.y + HEAD); return; }
  if (!q.go) { const x = X_(e), y = Y_(e); if (now - q.t0 > 350) return; if (tapS && now - tapS.t < 330 && Math.hypot(tapS.x - x, tapS.y - y) < 30) { tapS = null; if (S.z != 1) zoomS(1 / S.z, x, y); return; } if (!touched(x, y)) tapS = { t: now, x, y }; return; }
  if (calm.matches || now - q.t > 80) return; let l = now; const me = roll = { vx: q.vx, vy: q.vy }, f = n => { if (roll != me || !S.on) return; const d = Math.min(40, n - l), k = Math.pow(.996, d); l = n; me.vx *= k; me.vy *= k; scrollS(me.vx * d, me.vy * d); if (Math.hypot(me.vx, me.vy) > .02) requestAnimationFrame(f); else roll = null; }; requestAnimationFrame(f); return; }
 if (!pts.delete(e.pointerId)) return; const m = g?.m, ok = e.type != 'pointercancel';
 if (m == 'leaf') { const d = G2?.up ? Y_(e) - g.y0 : X_(e) - g.x0; if (ok && Math.abs(d) > 40) stepG(d < 0 ? 1 : -1); g = null; pts.clear(); return; }
 if (m == 'turn' || m == 'slide') { release(ok); g = null; pts.clear(); return; }
 if (!m && ok && !overG(X_(e), Y_(e))) { const n = corner(X_(e), Y_(e)); if (n) { g = null; pts.clear(); tap = null; hint(); return mark1(n, X_(e)); } }
 if (!m && ok && shut()) { g = null; pts.clear(); if (!flip && onCover(X_(e), Y_(e))) { hint(); go(0); } return; }
 if (!m && ok && g && performance.now() - g.t0 < 350 && touched(X_(e), Y_(e))) { g = null; pts.clear(); tap = null; return; }
 if (!m && ok) { const n = performance.now(); if (tap && n - tap.t < 330 && Math.hypot(tap.x - X_(e), tap.y - Y_(e)) < 30) { tap = null; const [x, y] = toW(X_(e), Y_(e)); if (overG(X_(e), Y_(e))) closeUp(); else if (view == 'focus') look('spread'); else if (onBook(X_(e), Y_(e))) look('focus', pagesOf(spread)[first_(x, y) || pagesOf(spread)[1] > doc.n ? 0 : 1]); else look(view == 'desk' ? 'spread' : 'desk'); } else tap = { t: n, x: X_(e), y: Y_(e) }; }
 if (m == 'pinch') infer(); g = pts.size ? g : null; if (g) regrip();
 if (m == 'pan' && !pts.size) { if (Math.abs(vel) > .15 && !calm.matches) { const me = anim = {}; let l = performance.now(); const f = n => { if (anim != me) return; const d = Math.min(40, n - l); l = n; cam.y -= vel * d / cam.z; vel *= Math.pow(.996, d); hold(); draw(); showSel(); if (Math.abs(vel) > .02) requestAnimationFrame(f); else { anim = null; settle(); } }; requestAnimationFrame(f); } hold(); draw(); settle(); }
}
function hold() { if (!snug()) return; if (up) { const c = focusCam(here()); cam.x = clamp(cam.x, c.x, Math.max(c.x, PW + (notes ? G + NW : 0) - (W / 2 - 16) / cam.z)); cam.y = c.y; return; } const [t] = area('focus'), top = (H / 2 - t) / cam.z, bot = PH - (H / 2 - 80) / cam.z; if (bot > top) { const y = clamp(cam.y, top, bot); if (y != cam.y) vel = 0; cam.y = y; } }
base.addEventListener('pointerup', lifted); base.addEventListener('pointercancel', lifted);
for (const t of ['touchstart', 'touchmove']) base.addEventListener(t, e => e.preventDefault(), { passive: false });
for (const t of ['gesturestart', 'gesturechange', 'contextmenu']) R.addEventListener(t, e => e.preventDefault());
for (const t of ['touchstart', 'touchmove', 'touchend']) R.addEventListener(t, e => e.stopPropagation(), { passive: true }); // otherwise a page swipe opens Obsidian's sidebar
let wheelT = 0;
base.addEventListener('wheel', e => { e.preventDefault(); place(); if (flip || cur || loading) return; if (overS(X_(e), Y_(e))) return e.ctrlKey || e.metaKey ? zoomS(Math.exp(-e.deltaY * .01), X_(e), Y_(e)) : scrollS(e.deltaX, e.deltaY); if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * .01), X_(e), Y_(e)); else { stop(); cam.x += e.deltaX / cam.z; cam.y += e.deltaY / cam.z; draw(); settle(); } showSel(); clearTimeout(wheelT); wheelT = setTimeout(infer, 180); }, { passive: false });
R.addEventListener('keydown', e => {
 if (e.target.tagName == 'INPUT') { if (e.key == 'Escape') pops(); return; }
 const k = e.key.toLowerCase(); if ((e.ctrlKey || e.metaKey) && k == 'z') { e.preventDefault(); e.stopPropagation(); return e.shiftKey ? history(redo, undo, false) : history(undo, redo, true); }
 if (e.ctrlKey || e.metaKey || e.altKey) return; if (k == ' ' && e.target == R) { space = true; e.preventDefault(); }
 if (k == 'arrowright' || up && k == 'arrowdown') step(1); if (k == 'arrowleft' || up && k == 'arrowup') step(-1); if (k == 'escape') { pops(); sel = crop = null; showSel(); draw(); } if ((k == 'delete' || k == 'backspace') && sel) $('del').click();
 const t = { p: 'pen', h: 'hi', e: 'erase', l: 'lasso', c: 'clip', v: 'hand' }[k]; if (t) setTool(t); if (k == 'd' && !loading) pull(!S.on); const v = { 1: 'desk', 2: 'spread', 3: 'focus' }[k]; if (v) look(v);
});
R.addEventListener('keyup', e => { if (e.key == ' ') space = false; });

/* ---------- controls ---------- */
const TOOLS = [['pen', 'Pen', 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3'], ['hi', 'Highlighter', 'M9 15 6 12l8-8 6 6-8 8zM9 15l-3 3M4 21h9'], ['erase', 'Eraser', 'M8 19 3 14 13 4l7 7-8 8zM8 9l7 7M8 19h12'], ['lasso', 'Select', 'M12 4c5 0 9 2.5 9 6s-4 6-9 6-9-2.5-9-6 4-6 9-6zM7 15c-2 2 1 3 0 6'], ['clip', 'Clip part of a page', 'M7 2v15h15M2 7h15v15'], ['hand', 'Hand: drag to move or turn pages', 'M8 12V6a1.5 1.5 0 0 1 3 0v5V4.500a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 7-6 7-3 0-4-1-7-7 1-2 3-1 4 1']];
function setTool(t) { tool = t; was = null; if (crop) { crop = null; showCrop(); draw(); } if (sel) { sel = null; showSel(); draw(); } bar(); }
function bar() {
 const set = tool == 'hi' ? HI : INK, d = dark() ? 1 : 0, off = tool == 'pen' || tool == 'hi' ? '' : 'disabled';
 $('tools').innerHTML = TOOLS.map(([k, n, p]) => `<button data-t="${k}" aria-label="${n}" title="${n}" aria-pressed="${k == tool}"><svg viewBox="0 0 24 24"><path d="${p}"/></svg></button>`).join('') + '<span class="sep"></span>' + set.map((c, i) => `<button class="sw" ${off} data-c="${i}" aria-label="${c[2]}" aria-pressed="${i == col}" style="--c:${c[d]}"><i></i></button>`).join('') + '<span class="sep"></span>' + [5, 9, 14].map((s, i) => `<button class="sz" ${off} data-s="${i}" aria-label="${['Fine', 'Medium', 'Bold'][i]}" aria-pressed="${i == size}"><i style="width:${s}px;height:${s}px"></i></button>`).join('');
}
$('tools').onclick = e => { const b = e.target.closest('button'); if (!b) return; const { t, c, s } = b.dataset; if (t) return setTool(t); if (c) col = +c; if (s) size = +s; bar(); };
function pops(keep) { for (const [p, b] of [['toc', 'tocb'], ['menu', 'more'], ['mk'], ['shed'], ['which']]) if (p != keep && !$(p).hidden) { if ($(p).contains(document.activeElement)) R.focus({ preventScroll: true }); $(p).hidden = true; if (b) $(b).setAttribute('aria-expanded', false); if (p == 'mk') marked(); if (p == 'shed') named(); if (p == 'toc') commit(); } }
const tucked = () => !notes && ink.some(s => s.a[0] == 'p' && s.a != 'pin' && Math.abs(s.p[0]) > PW); // writing in columns that are switched off
function toggle(p, b) { pops(p); if (p == 'menu') $('second').textContent = G2 ? 'Take the second PDF off' : 'Put a second PDF on the desk'; if (p == 'menu') $('notes').textContent = tucked() ? 'Side notes (has writing)' : 'Side notes'; const s = $(p).hidden; $(p).hidden = !s; $(b).setAttribute('aria-expanded', s); if (p == 'toc') { $('toc').style.top = box($('top')).bottom + 8 + 'px'; $('toc').style.bottom = H - box($('bot')).top + 8 + 'px'; if (s) contents(); else commit(); } }
$('tocb').onclick = () => toggle('toc', 'tocb'); $('more').onclick = () => toggle('menu', 'more');
$('name').onclick = () => { pops(); host.pick(); };
const current = () => (shut() ? !book && 1 : real(here())) || 1;
$('link').onclick = () => { pops(); const n = baseNum(current()); host.copyLink(current(), n == 'Cover' ? 'cover' : word().toLowerCase() + n); };
$('second').onclick = () => { pops(); if (loading) return; G2 ? offG() : host.pickSecond(); };
$('notefile').onclick = () => { pops(); store(); host.openNotes(); };
$('undo').onclick = () => history(undo, redo, true); $('redo').onclick = () => history(redo, undo, false);
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('views').onclick = e => { const v = e.target.dataset.v; if (v) look(v); };
handle($('sheetb')); handle($('grab'));
$('gprev').onclick = () => stepG(-1); $('gnext').onclick = () => stepG(1); $('gx').onclick = () => { offG(); toast('Taken off the desk. What you wrote in it is saved with that PDF.'); };
for (const [id, f] of [['gname', (q, dx, dy) => { G2.x = q.x + dx; G2.y = q.y + dy; }], ['gsize', (q, dx, dy) => { // the corner opposite the handle stays where it is
 const [l, t, R, b] = q.r, w = R - l, h = b - t, s = clamp(1 + (dx * w + dy * h) / (w * w + h * h), 110 / w, 9000 / w); G2.k = q.k * s; G2.x = l + (q.x - l) * s; G2.y = t + (q.y - t) * s; }]]) {
 const e = $(id); let q = null; e.addEventListener('pointerdown', v => { if (!G2?.doc || q) return; v.preventDefault(); stop(); pops(); if (sel) { sel = null; showSel(); } crop = null; showCrop(); q = { id: v.pointerId, X: v.clientX, Y: v.clientY, x: G2.x, y: G2.y, k: G2.k, r: rectG() }; try { e.setPointerCapture(v.pointerId); } catch {} });
 e.addEventListener('pointermove', v => { if (q?.id != v.pointerId || !G2?.doc) return; f(q, (v.clientX - q.X) / cam.z, (v.clientY - q.Y) / cam.z); draw(); });
 for (const t of ['pointerup', 'pointercancel']) e.addEventListener(t, v => { if (q?.id != v.pointerId) return; q = null; save(); settle(); });
}
$('sheetb').onclick = e => { if (e.currentTarget.dataset.dragged || loading) return; pops(); pull(!S.on); }; $('sheetx').onclick = () => pull(false);
$('sheets').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) { pops(); toTab(k); } };
$('sheetadd').onclick = () => nameSheet({ fresh: true, name: '', kind: isShared(S.k) ? 'shared' : isG(S.k) ? 'g:sheet' : 'sheet' }); $('sheetedit').onclick = () => nameSheet({ id: S.k, name: sheetName(S.k) });
$('keep').onclick = () => { const q = sel; whichSheet($('selb'), () => { sel = null; showSel(); q.g ? toSheet([...q.set].map(toDesk), boxToDesk(q.b)) : toSheet([...q.set], q.b); }); };
$('csheet').onclick = () => { const q = crop; whichSheet($('clipb'), () => { crop = null; showSel(); toSheet(pieces(q), q.b); }); };
$('cdesk').onclick = () => { const [x, y] = beside(); drop_(x, y, () => { if (S.on) pull(false); view = 'desk'; layout(); buttons(); fly(deskCam()); $('selb').hidden = true; setTimeout(() => sel && showSel(), 380); }); };
$('pagesb').onclick = () => { if (S.on) pull(false); stripOn = $('strip').hidden; layout(); look(view); };
$('notes').onclick = () => { notes = !notes; $('notes').textContent = tucked() ? 'Side notes (has writing)' : 'Side notes'; sel = null; showSel(); opts(); look(view); };
$('finger').onclick = () => { finger = !finger; opts(); toast(finger ? 'One finger draws. Use two fingers to move, or the hand tool to turn pages.' : 'Fingers move and turn pages. The pen draws.'); };
$('dark').onclick = () => { const to = dark() ? 'light' : 'dark'; paper = (to == 'dark') == host.isDark() ? null : to; opts(); theme(); }; // null follows Obsidian
$('clear').onclick = () => { pops(); const del = by('d' + spread).slice(); if (del.length) { sel = null; showSel(); act({ add: [], del }); toast('Desk cleared. Undo brings it back.'); } else toast('This desk is already empty.'); };
$('del').onclick = () => { const del = [...sel.set]; sel = null; showSel(); act({ add: [], del }); };
$('pin').onclick = () => { const del = [...sel.set], un = del.every(s => s.a == 'pin'), add = del.map(s => ({ ...s, a: un ? anchor(s.p[0], s.p[1]) : 'pin', key: undefined })); act({ add, del }); pick(new Set(add)); toast(un ? 'Unpinned. It now belongs to this spread.' : 'Pinned. It stays put when you turn the page.'); };
function opts() { $('notes').setAttribute('aria-pressed', notes); $('finger').setAttribute('aria-pressed', finger); $('dark').setAttribute('aria-pressed', dark()); R.classList.toggle('is-dark', dark()); host.saveOptions({ side: notes, finger, paper }); }
let lastDark = null;
function theme() { if (dark() === lastDark) return; lastDark = dark(); R.classList.toggle('is-dark', lastDark); for (const h of cache.values()) h.k.width = 0; cache.clear(); clearG(); forget(); queue = queue.filter(j => (j.r?.(), false)); bar(); opts(); strip(); draw(); settle(); }
let toastT = 0; function toast(m, ms = 3600) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, ms); }
let hinting = false; function hint() { if (hinting) { hinting = false; $('toast').hidden = true; } }
function layout() { const s = S.on || !(stripOn ?? (view != 'focus' && H > 560)); $('strip').hidden = s; $('pagesb').setAttribute('aria-pressed', !s); if (!s) mark(); if (S.t) lay(); }
function buttons() { if (loading) return; $('exit').hidden = !book; $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; const [a, b] = pagesOf(spread), f = view == 'focus' && !shut(); base.style.cursor = shut() ? 'pointer' : ''; const at = f ? [here()] : [a, b].filter(n => n && n <= doc.n); $('pg').textContent = shut() ? 'Cover' : at[0] ? (book ? word() + at.map(num).join(' & ') : at.map(num).join('–') + ' of ' + num(doc.n)) : 'Inside cover'; for (const v of $('views').children) v.setAttribute('aria-pressed', !shut() && v.dataset.v == view); $('prev').disabled = spread == first() && !(f && side() && a); $('next').disabled = spread == spreads() - 1 && !(f && !side() && b <= doc.n); }
let seer = null;
function strip() {
 if (loading) return;
 seer?.disconnect(); const el = $('strip'); el.textContent = ''; const h = up ? 42 : 54, w = h * PW / PH;
 seer = new IntersectionObserver(es => { for (const e of es) { const ks = [...e.target.querySelectorAll('canvas')]; if (!e.isIntersecting) { if (doc.n > 60) for (const k of ks) if (k.dataset.has) { k.width = k.height = 1; delete k.dataset.has; } continue; } ks.forEach(k => +k.dataset.n && !k.dataset.has && (k.dataset.has = 1) && queue.push({ n: +k.dataset.n, s: 108 / PH, d: doc, k: dark(), thumb: q => { if (!k.dataset.has) { q.width = 0; return; } k.width = q.width; k.height = q.height; k.getContext('2d').drawImage(q, 0, 0); q.width = 0; } })); pump(); } }, { root: el, rootMargin: '400px' });
 for (let i = first(); i < spreads(); i++) { const b = document.createElement('button'), d = document.createElement('div'), n = i < 0 ? [1] : pagesOf(i).filter(n => n <= doc.n); b.dataset.i = i; const label = n.filter(Boolean).map(num); for (const q of n) { const k = document.createElement('canvas'); k.dataset.n = q; if (!q) k.style.background = sheet(); k.style.height = h + 'px'; k.width = k.height = 1; k.style.width = w + 'px'; d.append(k); } b.append(d, i < 0 ? 'Cover' : label.join(book ? ', ' : '–')); b.setAttribute('aria-label', i < 0 ? 'Close the book' : word().trim() + (label.length > 1 ? 's ' : ' ') + label.join(' and ')); b.onclick = () => go(i); el.append(b); seer.observe(b); }
 badges(); mark();
}
function badges() { for (const b of $('strip').children) { const has = !!by('d' + b.dataset.i).length; if (has == !!b.dot) continue; if (has) b.append(b.dot = Object.assign(document.createElement('b'), { title: 'Has scrap work' })); else { b.dot.remove(); b.dot = null; } } }
function mark() { const el = $('strip'); for (const b of el.children) { const on = b.dataset.i == spread; b.setAttribute('aria-pressed', on); if (on) el.scrollTo({ left: b.offsetLeft - el.offsetLeft - el.clientWidth / 2 + b.offsetWidth / 2, behavior: calm.matches ? 'auto' : 'smooth' }); } }
function after() { mark(); buttons(); position(); draw(); settle(); }

/* ---------- bookmarks and booklets ---------- */
const MC = [['#e5484d', 'Red'], ['#f08c1a', 'Orange'], ['#e3b505', 'Yellow'], ['#2f9e5b', 'Green'], ['#2f7de1', 'Blue'], ['#8259e6', 'Purple'], ['#e0559c', 'Pink']];
const root = () => book ? book.base : doc, uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const baseNum = n => root().n > 1 ? (n == 1 ? 'Cover' : up ? n : n - 1) : n, word = () => up ? 'Slide ' : 'Page ';
const real = n => book ? book.map[n] : n || undefined; // page of the PDF behind a page on screen
const inList = id => marks.filter(m => m.l == id).sort((p, q) => p.n - q.n), listOf = id => lists.find(l => l.id == id);
let tab = 'orig', form = null, editing = null, lastList = null;
function el(t, o, ...kids) { const e = document.createElement(t); for (const k in o) if (k == 'id') e.id = 'pd-' + o[k]; else if (k == 'css') e.style.cssText = o[k]; else if (k in e) e[k] = o[k]; else e.setAttribute(k, o[k]); e.append(...kids.filter(k => k != null && k !== false)); return e; }
// Text field. Handlers must not return false: for a key event that would cancel the key.
const field = (o, enter) => el('input', { autocomplete: 'off', enterKeyHint: 'done', ...o, onkeydown: k => { if (k.key == 'Enter' && !k.isComposing) { k.preventDefault(); enter(); } } });
const swatches = (c, pick) => el('div', { className: 'sws', role: 'group', ariaLabel: 'Colour' }, ...MC.map(([v, n], i) => el('button', { className: 'sw', type: 'button', ariaLabel: n, ariaPressed: String(i == c), css: '--c:' + v, onmousedown: e => { e.preventDefault(); }, onclick: e => { for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', b == e.currentTarget); pick(i); } }, el('i'))));
const inset = () => !inB && !up && view == 'focus' && !shut() && !(notes && W > 620) ? PW * .075 : 0; // keep ribbons on screen when Focus trims the margins
function ribbons(c, n, left, ghost) {
 const p = real(n); if (!p || p > root().n) return; const own = marks.filter(m => m.n == p), at = k => left && !up ? -PW + 14 + inset() + k * 25 : PW - 34 - inset() - k * 25;
 const cutout = (x, h) => { c.beginPath(); c.moveTo(x, -5); c.lineTo(x + 20, -5); c.lineTo(x + 20, h); c.lineTo(x + 10, h - 9); c.lineTo(x, h); c.closePath(); };
 c.save(); c.translate(0, org(left)[1]);
 own.forEach((m, k) => { const x = at(k); c.save(); c.translate(2, 2.5); cutout(x, 58); c.fillStyle = 'rgba(0,0,0,.2)'; c.fill(); c.restore(); cutout(x, 58); c.fillStyle = MC[m.c][0]; c.fill(); c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(x + 3, -5, 2, 54); c.fillStyle = 'rgba(0,0,0,.16)'; c.fillRect(x, -5, 20, 5); });
 if (ghost && (view != 'desk' || shut()) && !own.length) { cutout(at(0), 40); c.globalAlpha = .85; c.strokeStyle = dark() ? '#9a9aa2' : '#8d8d95'; c.lineWidth = 1.3; c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]); c.globalAlpha = 1; }
 c.restore();
}
function corner(cx, cy) { // which PDF page's top outer corner was tapped, if any
 if (loading || flip || view == 'desk' && !shut()) return; const [x, wy] = toW(cx, cy), [a, b] = shut() ? [0, 1] : pagesOf(spread), one = first_(x, wy) && !(up && wy > -14 / cam.z && b <= doc.n), y = wy - (one ? org(true)[1] : 0);
 if (up && x < 0) return; const n = one ? a : b, p = n <= doc.n && real(n); if (!p) return; const k = marks.filter(m => m.n == p).length, w = inset() + Math.max(48 / cam.z, 16 + k * 25);
 return y > -14 / cam.z && y < Math.max(48 / cam.z, 58) && Math.abs(x) > PW - w && Math.abs(x) < PW + 6 / cam.z ? p : undefined;
}
function titleFor(p) { let t = null; for (const [s, n] of root().outline || []) if (n == p) { t = s.trim(); break; } return t || (baseNum(p) == 'Cover' ? 'Cover' : word() + baseNum(p)); }
function newList(name, c, auto) { const l = { id: uid(), name: name.trim() || 'Booklet ' + (lists.length + 1), c, auto }; lists.push(l); return l; }
function addMark(p, l) { const m = { id: uid(), n: p, name: titleFor(p), c: l.c, l: l.id }; marks.push(m); return m; }
function mark1(p, cx) { // a tap places the ribbon at once; the panel then edits it in place
 const own = marks.filter(m => m.n == p), k = Math.floor((PW - Math.abs(toW(cx, 0)[0]) - 12 - inset()) / 25); let m = own[clamp(k, 0, own.length - 1)], fresh = !m;
 if (!m) { const l = listOf(book?.id) || listOf(lastList) || lists[0] || newList('Bookmarks', 0, true); m = addMark(p, l); }
 pops(); editing = { m, fresh }; editor(); const e = $('mk'); e.hidden = false; e.style.top = box($('top')).bottom + 8 + 'px';
 const w = e.offsetWidth; e.style.left = clamp(cx < W / 2 ? cx + 40 : cx - 40 - w, 10, Math.max(10, W - w - 10)) + 'px'; save(); draw();
}
// One ribbon per booklet: tapping a booklet adds the page to it, or, if the page is already there, opens that ribbon.
function put(l) {
 const { m, fresh } = editing, had = marks.find(q => q.n == m.n && q.l == l.id);
 if (had) editing = { m: had };
 else if (fresh && listOf(m.l)?.auto) { m.l = l.id; m.c = l.c; editing = { m }; } // the first tap only parked it in "Bookmarks"
 else { const q = addMark(m.n, l); q.name = m.name.trim() || q.name; editing = { m: q }; }
 lastList = l.id; save(); draw();
}
const spare = () => { const used = lists.map(l => l.c), i = MC.findIndex((_, i) => !used.includes(i)); return i < 0 ? lists.length % MC.length : i; };
function settleName() { if (editing?.making && editing.text) put(newList(editing.text, editing.c)); } // keep a typed booklet name, however the panel is left
function editor() {
 const { m, making } = editing, e = $('mk'), own = marks.filter(q => q.n == m.n), flag = c => el('i', { className: 'rib', css: 'background:' + MC[c][0] }); e.textContent = '';
 e.append(el('p', {}, 'Tap every booklet this page belongs in'), el('div', { className: 'chips', id: 'mkin' }, ...lists.map(l => { const q = own.find(q => q.l == l.id); return el('button', { className: q ? 'has' : '', ariaPressed: String(q == m && !making), ariaLabel: l.name + (q ? ', bookmarked' : ', add bookmark'), onclick: () => { settleName(); put(l); editor(); } }, flag(q ? q.c : l.c), el('span', {}, l.name)); }),
  making ? null : el('button', { id: 'mknew', onclick: () => { Object.assign(editing, { making: true, c: spare(), text: '' }); editor(); $('mklist').focus(); } }, '+ New booklet')));
 if (making) {
  const f = field({ id: 'mklist', ariaLabel: 'Booklet name', value: editing.text, maxLength: 60, oninput: () => { editing.text = f.value; } }, () => { settleName(); editor(); });
  e.append(el('label', {}, 'Booklet name'), f, swatches(editing.c, i => { editing.c = i; }), el('div', { className: 'rowf end' }, el('button', { onclick: () => { editing.making = false; editing.text = ''; editor(); } }, 'Cancel'), el('button', { className: 'go', id: 'mkmake', onclick: () => { editing.text ||= ' '; settleName(); editor(); } }, 'Create'))); return;
 }
 const name = field({ id: 'mkname', ariaLabel: 'Bookmark name', value: m.name, maxLength: 80, oninput: () => { m.name = name.value; save(); }, onclick: () => { if (name.value == titleFor(m.n)) name.select(); } }, () => pops()); // a suggested name is replaced by typing
 e.append(el('label', {}, 'Bookmark name in ' + listOf(m.l).name), name, swatches(m.c, i => { m.c = i; save(); draw(); const c = e.querySelector('[aria-pressed=true] .rib'); if (c) c.style.background = MC[i][0]; }));
 e.append(el('div', { className: 'rowf end' }, el('button', { id: 'mkdel', onclick: () => { marks = marks.filter(q => q != m); save(); draw(); const next = own.find(q => q != m); if (next) { editing = { m: next }; editor(); } else pops(); } }, own.length > 1 ? 'Remove from ' + listOf(m.l).name : 'Remove'), el('button', { className: 'go', id: 'mkok', onclick: () => pops() }, 'Done')));
}
function marked() { // the bookmark panel has closed
 settleName();
 for (const m of marks) if (!m.name.trim()) m.name = titleFor(m.n);
 lists = lists.filter(l => !l.auto || l.id == book?.id || inList(l.id).length); editing = null; save(); refresh(); draw();
}
function refresh() { // keep an open booklet in step with its bookmarks
 if (!book) return; const now = inList(book.id).map(m => m.n), had = book.map.slice(2); if (now.join() == had.join()) return;
 const p = real(shut() ? 1 : here()); if (!now.length) return leave(p); const back = book.at, v = view, s = spread; read(book.id); book.at = back; const k = book.map.indexOf(p); if (s >= 0) { view = v; jump(k > 0 ? spreadOf(k) : Math.min(s, spreads() - 1)); cam = camFor(view); layout(); buttons(); }
}
const spreadOf = n => covered() && n == 1 ? -1 : Math.floor((n - 1) / 2);
function commit() { // save the open booklet form; a new booklet with no name is dropped
 const f = form, l = listOf(tab); form = null; if (!f || f.fresh && !f.name.trim() && !f.ok) return;
 if (f.fresh) tab = lastList = newList(f.name, f.c).id;
 else if (l) { if (f.name.trim()) l.name = f.name.trim(); if (l.c != f.c) { for (const m of marks) if (m.l == l.id && m.c == l.c) m.c = f.c; l.c = f.c; } l.auto = false; if (book?.id == l.id) { const at = spread, back = book.at, v = view; read(l.id); book.at = back; if (at >= 0) { view = v; jump(at); cam = camFor(view); layout(); buttons(); } } }
 save(); draw();
}
function contents() {
 const box = $('toc'); box.textContent = ''; if (tab != 'orig' && !listOf(tab)) tab = 'orig';
 const pick = t => { commit(); tab = t; contents(); }, tabs = el('div', { className: 'tabs' }, el('button', { ariaPressed: String(tab == 'orig' && !form?.fresh), onclick: () => pick('orig') }, 'Original'),
  ...lists.map(l => el('button', { ariaPressed: String(tab == l.id && !form?.fresh), css: '--c:' + MC[l.c][0], onclick: () => pick(l.id) }, el('i', { className: 'rib', css: 'background:var(--c)' }), l.name)), el('button', { id: 'addtab', ariaLabel: 'New booklet', title: 'New booklet', onclick: () => { commit(); form = { fresh: true, name: '', c: spare() }; contents(); $('lname').focus(); } }, '+'));
 const body = el('div', { className: 'body' }), l = listOf(tab); box.append(tabs, body); const on = tabs.querySelector('[aria-pressed=true]'); if (on) tabs.scrollLeft = on.offsetLeft - 60;
 const line = (t, n, c, go_) => el('button', { className: 'line', onclick: go_ }, c != null && el('i', { className: 'rib', css: 'background:' + MC[c][0] }), el('span', {}, t), el('small', {}, n));
 if (form) {
  const done = () => { form.ok = true; commit(); contents(); }, f = field({ id: 'lname', ariaLabel: 'Booklet name', value: form.name, placeholder: 'Exam prep, formulas…', maxLength: 60, oninput: () => { form.name = f.value; }, onclick: () => { if (l && !form?.fresh && f.value == l.name) f.select(); } }, done);
  body.append(el('label', {}, 'Booklet name'), f, swatches(form.c, i => { form.c = i; }), el('div', { className: 'rowf end' },
   !form.fresh && el('button', { id: 'ldel', onclick: () => { if (!form.sure) { form.sure = true; return contents(); } drop(l); } }, form.sure ? full().some(s => s.a.startsWith('b' + l.id + ':')) ? 'Delete it, its bookmarks and its desk notes?' : 'Delete it and its bookmarks?' : 'Delete'), el('button', { onclick: () => { form = null; contents(); } }, 'Cancel'), el('button', { className: 'go', id: 'lok', onclick: done }, form.fresh ? 'Create' : 'Save')));
  return;
 }
 if (tab == 'orig') { const d = root(), list = d.outline?.length ? d.outline : Array.from({ length: d.n }, (_, i) => [baseNum(i + 1) == 'Cover' ? 'Cover' : word() + baseNum(i + 1), i + 1]); 
  const under = new Map(); // each bookmark is listed below the entry its page belongs to: the last one that starts on that page or before it
  for (const m of lists.flatMap(l => inList(l.id)).sort((p, q) => p.n - q.n)) { let k = -1; list.forEach(([, n], i) => { if (n <= m.n && (k < 0 || n >= list[k][1])) k = i; }); under.set(k, [...under.get(k) || [], m]); }
  const flags = k => { for (const m of under.get(k) || []) { const b = listOf(m.l).name, own = m.name.trim() && m.name != titleFor(m.n) && m.name != list[k]?.[0], e = line(own ? m.name : b, d.outline?.length ? baseNum(m.n) : '', m.c, () => { pops(); visit(m.n); }); e.classList.add('sub'); if (own) e.querySelector('span').append(el('em', {}, b)); body.append(e); } };
  flags(-1); list.forEach(([t, n], k) => { body.append(line(t, d.outline?.length ? baseNum(n) : '', null, () => { pops(); visit(n); })); flags(k); }); return; }
 const own = inList(l.id), open = book?.id == l.id;
 body.append(el('div', { className: 'rowf' }, el('button', { className: 'go', id: 'read', disabled: !own.length, onclick: () => { pops(); open ? leave() : read(l.id); } }, open ? 'Back to full PDF' : 'Read as booklet'), el('button', { id: 'ledit', onclick: () => { form = { name: l.name, c: l.c }; contents(); } }, 'Edit')));
 if (!own.length) body.append(el('p', {}, 'No pages here yet. Tap the ribbon outline in the top corner of a page to add it.'));
 for (const m of own) body.append(line(m.name, baseNum(m.n), m.c, () => { pops(); open ? go(spreadOf(book.map.indexOf(m.n)), book.map.indexOf(m.n)) : visit(m.n); }));
}
function visit(n) { if (book) return leave(n); go(spreadOf(n), n); }
function drop(l) { if (book?.id == l.id) leave(); marks = marks.filter(m => m.l != l.id); lists = lists.filter(q => q != l); ink = ink.filter(s => !s.a.startsWith('b' + l.id + ':')); if (book) book.rest = book.rest.filter(s => !s.a.startsWith('b' + l.id + ':')); reindex(); form = null; tab = 'orig'; save(); draw(); contents(); }
// A booklet is shown as a small document of its own. Page ink is moved to whichever side the page now sits on,
// and moved back when saved, so writing on a page appears in both places. Desks belong to the booklet.
const baseLeft = n => !(root().n > 1 && n == 1) && isLeft(n);
function shift(s, a, from, to, key) { if (up) { const d = from == to ? 0 : from ? PH : -PH; return { a, t: s.t, c: s.c, src: s.src, key, p: d ? s.p.map((v, i) => i % 3 == 1 ? v + d : v) : s.p }; } const d = from == to ? 0 : (onPage(s) ? PW : 2 * PW + 2 * G + NW) * (from ? 1 : -1); return { a, t: s.t, c: s.c, src: s.src, key, p: d ? s.p.map((v, i) => i % 3 ? v : v + d) : s.p }; }
function full() {
 if (!book) return ink; const { id, map } = book, pre = 'b' + id + ':';
 return book.rest.concat(ink.map(s => { if (s.a == 'pin' || isSheet(s.a) || isG(s.a)) return s; const k = +s.a.slice(1); if (s.a[0] == 'd') return { ...s, a: s.key || pre + 'd' + (map[2 * k + 1] || map[2 * k + 2]) }; if (k < 2) return { ...s, a: pre + (k ? 'cover' : 'in') }; return shift(s, 'p' + map[k], isLeft(k), baseLeft(map[k])); }));
}
function read(id) {
 const l = listOf(id), own = inList(id), all = full(), base = root(), at = book ? book.at : spread; if (!own.length) return;
 stop(); if (flip) finish(false); const map = [undefined, undefined, ...own.map(m => m.n)], pre = 'b' + id + ':', rest = [], mine = []; book = { id, base, map, rest, at };
 for (const s of all) {
  let k; if (s.a == 'pin' || isSheet(s.a) || isG(s.a)) mine.push({ ...s }); else if (s.a[0] == 'p' && (k = map.indexOf(+s.a.slice(1))) > 0) mine.push(shift(s, 'p' + k, baseLeft(map[k]), isLeft(k)));
  else if (s.a == pre + 'cover') mine.push({ ...s, a: 'p1' }); else if (s.a == pre + 'in') mine.push({ ...s, a: 'p0' });
  else if (s.a.startsWith(pre + 'd') && (k = map.indexOf(+s.a.slice(pre.length + 1))) > 0) mine.push({ ...s, a: 'd' + Math.floor((k - 1) / 2), key: s.a }); else rest.push(s);
 }
 const d = { id: base.id, name: l.name, n: own.length + 1, w: base.w, h: base.h, render: (n, s) => n == 1 ? jacket(l, base, own.length, s) : base.render(map[n], s) };
 show(d, mine, -1); save();
}
function leave(n) { // go back to the page you were reading, unless told where to go
 if (!book) return; const b = book, p = n || (shut() ? 0 : real(here())), v = view, all = full(); book = null; doc = b.base; show(b.base, all.map(s => ({ ...s, key: undefined })), p ? spreadOf(p) : b.at, v); if (p && view == 'focus' && !shut()) { cam = focusCam(p); buttons(); draw(); } save();
}
async function jacket(l, base, n, s) {
 const k = document.createElement('canvas'); k.width = Math.round(PW * s); k.height = Math.round(PH * s); const c = k.getContext('2d'), u = (up ? PH : PW) / 612; c.scale(s, s); c.fillStyle = MC[l.c][0]; c.fillRect(0, 0, PW, PH); c.fillStyle = 'rgba(0,0,0,.14)'; c.fillRect(0, 0, up ? PW : 30 * u, up ? 30 * u : PH);
 const x = PW * .12, w = PW * .76, h = Math.min(PH * .42, 330 * u), y = PH * .16; c.fillStyle = '#fff'; c.beginPath(); c.roundRect(x, y, w, h, 8 * u); c.fill(); c.fillStyle = '#1d1d22'; c.font = `600 ${40 * u}px -apple-system,Inter,sans-serif`;
 const cut_ = (t, m) => { while (t.length > 1 && c.measureText(t).width > m) t = t.slice(0, -1); return t; }; let line = '', ty = y + 74 * u, rows = 0;
 for (const q of l.name.split(' ')) { const t = line ? line + ' ' + q : q; if (line && c.measureText(t).width > w - 60 * u) { if (rows++ < 2) { c.fillText(cut_(line, w - 60 * u), x + 30 * u, ty); ty += 48 * u; } line = q; } else line = t; } if (rows < 3) c.fillText(cut_(line, w - 60 * u), x + 30 * u, ty);
 c.fillStyle = '#5c5c63'; c.font = `${17 * u}px -apple-system,Inter,sans-serif`; c.fillText(cut_('From ' + base.name, w - 60 * u), x + 30 * u, y + h - 52 * u); c.fillText(n + (n == 1 ? ' page' : ' pages'), x + 30 * u, y + h - 26 * u); return k;
}
$('exit').onclick = () => { pops(); leave(); };

/* ---------- documents ---------- */
// data is what host.save was last given (or null); at is the spread to reopen on
function setMarks(all, n) { marks = all.filter(m => m.n <= n).map(m => ({ ...m })); beyond = all.filter(m => m.n > n); }
function load(d, data, at, shared) {
 if (flip) finish(false); stop(); loading = false; book = null; doc = d; PW = d.w; PH = d.h; up = PW > PH; NW = up ? 280 : 190; R.classList.toggle('is-up', up);
 seen = data; late = lateS = null; lists = (data?.lists || []).map(l => ({ ...l })); setMarks(data?.marks || [], d.n); tab = 'orig'; form = null; lastList = null;
 if (up) for (const m of marks) if (m.name == 'Page ' + (m.n - 1)) m.name = 'Slide ' + m.n; // names suggested before slides were numbered from the title
 sheets = [...(data?.sheets || []), ...(shared?.sheets || [])].map(q => ({ ...q })); show(d, incoming(data).concat((shared?.ink || []).map(decodeStroke)), at ?? -1); seenS = shared; tabs_(); if (shut()) { hinting = true; toast(up ? 'Tap the slide to open. Swipe up for the next ones.' : 'Tap the cover to open the book.', 9000); } else $('toast').hidden = true;
 placeG(data?.guest);
 if (tucked() && !host.options().sideTold) { host.saveOptions({ sideTold: true }); hinting = false; toast('This PDF has writing in its side notes, which are now off. Turn them on in the ⋯ menu.', 9000); }
}
// Ink as saved. Version 0.1 laid slides out side by side, so its ink on them is moved to where the slides are now.
function incoming(data) {
 const all = (data?.ink || []).map(decodeStroke); if (!up || data?.up) return all;
 const k = root().k || 1, col = 190 * k;
 return all.map(s => {
  const p = s.p.map(v => v * k), a = s.a.replace(/^b[^:]*:/, ''); let dx = 0, dy = 0, x = 0, y = 0; for (let i = 0; i < p.length; i += 3) { x += p[i] * 3 / p.length; y += p[i + 1] * 3 / p.length; }
  if (a[0] == 'p' && a != 'pin' ? baseLeft(+a.slice(1)) : a == 'in') { dx = Math.abs(p[0]) <= PW ? PW : 2 * PW + 2 * G * k + col; dy = -PH; }
  else if (a[0] == 'd' || a == 'pin') { if (y < 0) dy = -PH; if (x < 0) dx = PW; else if (x > PW) dx = NW - col; }
  return { ...s, p: p.map((v, i) => i % 3 == 0 ? v + dx : i % 3 == 1 ? v + dy : v) };
 });
}
// The notes file changed on disk, for example through sync. What changed here since the last save is kept, and so is what changed there.
function adopt(data) { if (loading || gone) return; const wait = !!late; late = data; if (!wait) takeIn(); }
function takeIn() {
 if (gone || !late) return; if (cur || flip || editing || form || naming) return void setTimeout(takeIn, 700);
 const data = late, moved = q => q && up && !q.up ? { ...q, up, ink: incoming(q).map(encodeStroke) } : q, was = { v: view, c: { ...cam }, s: book ? book.at : spread, b: book?.id, k: spread }, rest = full().filter(s => isShared(s.a) || isG(s.a)).map(s => ({ ...s, key: undefined }));
 const all = merge(moved(seen), pack(), moved(data)), mine = !same(all, data); late = null; seen = data;
 sheets = [...(all.sheets || []).map(q => ({ ...q })), ...sheets.filter(q => isShared(q.id) || isG(q.id))]; tabs_(); lists = all.lists.map(l => ({ ...l })); setMarks(all.marks, root().n);
 const d = root(); book = null; doc = d; show(d, all.ink.map(decodeStroke).concat(rest), was.s, was.v);
 if (was.b && listOf(was.b) && inList(was.b).length) { read(was.b); spread = clamp(was.k, first(), spreads() - 1); view = was.v; after(); } cam = was.c; draw(); settle(); placeG(all.guest); if (mine) save();
}
function show(d, list, at, v = 'spread') {
 doc = d; sel = crop = null; forget(); showSel(); undo = []; redo = []; for (const h of cache.values()) h.k.width = 0; cache.clear(); queue = queue.filter(j => (j.r?.(), false)); ink = list; spread = clamp(at, first(), spreads() - 1); reindex();
 $('name').querySelector('span').textContent = d.name; contents(); strip(); view = v; layout(); buttons(); cam = camFor(view); draw(); settle();
}
let greeted = false; function greet() { if (greeted || host.options().greeted) return; greeted = true; host.saveOptions({ greeted: true }); hinting = true; toast('Write with your Pencil. Swipe ' + (up ? 'up' : 'with a finger') + ' to turn the page, double-tap to focus. Tap a top corner to bookmark.', 8000); }
let pdf = null;
async function asDoc(pdf, name) {
 const raw = (await pdf.getPage(1)).getViewport({ scale: 1 }), k = raw.width > raw.height ? SLIDE / raw.width : 1, v = { width: raw.width * k, height: raw.height * k };
 return { id: name, name, n: pdf.numPages, w: v.width, h: v.height, k, async render(n, s, q = { x: 0, y: 0, w: v.width, h: v.height }) { // q: only this part of the page
  const pg = await pdf.getPage(n), a = pg.getViewport({ scale: 1 }), f = Math.min(v.width / a.width, v.height / a.height) * s, k = document.createElement('canvas'); k.width = Math.max(1, Math.round(q.w * s)); k.height = Math.max(1, Math.round(q.h * s));
  const c = k.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, k.width, k.height); await pg.render({ canvasContext: c, viewport: pg.getViewport({ scale: f, offsetX: (v.width * s - a.width * f) / 2 - q.x * s, offsetY: (v.height * s - a.height * f) / 2 - q.y * s }) }).promise; pg.cleanup(); return k; } };
}
async function open(file, name, data, at, page, shared) { // file: a PDF.js document
 pdf = file; const d = await asDoc(pdf, name); if (gone) return;
 load(d, data, page ? -1 : at, shared); if (page) show_page(page);
 setTimeout(async () => { // chapter titles arrive after the pages; until then Contents lists page numbers
  const out = [], walk = async (l, k) => { for (const o of l || []) { if (gone || out.length > 300) return; try { const t = typeof o.dest == 'string' ? await pdf.getDestination(o.dest) : o.dest; if (t) out.push([(k ? '    ' : '') + o.title, (typeof t[0] == 'number' ? t[0] : await pdf.getPageIndex(t[0])) + 1]); } catch {} if (!k) await walk(o.items, 1); } };
  try { await walk(await pdf.getOutline(), 0); } catch {} if (!gone && out.length) { d.outline = out; if (!form) contents(); }
 }, 500);
}
function adoptShared(data) { if (loading || gone) return; const wait = !!lateS; lateS = data; if (!wait) takeShared(); } // the shared sheets were changed from another PDF or device
function takeShared() {
 if (gone || !lateS) return; if (cur || flip || sel?.sheet || naming) return void setTimeout(takeShared, 700);
 const data = lateS, all = merge(seenS, sharedNow(), data), mine = !same(all, data); lateS = null; seenS = data;
 ink = ink.filter(s => !isShared(s.a)).concat(all.ink.map(decodeStroke)); sheets = sheets.filter(q => !isShared(q.id)).concat((all.sheets || []).map(q => ({ ...q })));
 undo = undo.filter(o => !isShared(String(o.s))); redo = redo.filter(o => !isShared(String(o.s))); reindex(); if (mine) save(); buttons(); tabs_();
}
function show_page(n) { // jump straight to a PDF page, for links
 if (loading) return; n = clamp(n, 1, root().n); if (book) return leave(n); if (flip) finish(false); stop(); jump(spreadOf(n)); cam = shut() ? coverCam() : view == 'focus' ? focusCam(n) : camFor(view); hint(); buttons(); draw();
}
function destroy() {
 pops(); if (cur) end(false); store(); gone = true; loading = true; life.abort(); sizeWatch.disconnect(); seer?.disconnect(); stop(); flip = null; queue = []; for (const t of [saveT, settleT, toastT, quiet, wheelT]) clearTimeout(t);
 for (const h of cache.values()) h.k.width = 0; cache.clear(); forget(); clearG(); G2?.pdf?.destroy?.(); base.width = live.width = 0; pdf?.destroy?.(); R.replaceChildren(); R.classList.remove('pdf-desk', 'is-dark', 'writing');
}

/* ---------- start ---------- */
function size_() { const w = R.clientWidth, h = R.clientHeight; place(); if (gone || !w || !h || w == W && h == H) return; W = w; H = h; D = Math.min(devicePixelRatio || 1, 2); for (const c of [base, live]) { c.width = Math.round(W * D); c.height = Math.round(H * D); } if (cur) end(false); if (flip) finish(false); stop(); layout(); cam = camFor(view); if (sel?.sheet) sel = null; lay(); showSel(); draw(); settle(); }
const saved = host.options(); notes = !!saved.side; finger = !!saved.finger; paper = saved.paper || null;
opts(); lastDark = dark(); bar(); size_(); toast('Opening…', 60000);
const sizeWatch = new ResizeObserver(size_); sizeWatch.observe(R);
function rename(name) { root().name = name; if (!book) $('name').querySelector('span').textContent = name; tabs_(); }
return { busy: () => !!(cur || flip || naming || editing || form), open, adopt, adoptShared, addSecond, adoptSecond, second: () => G2?.path, secondMoved: (from, to, name) => { if (G2?.path == from) { G2.path = to; if (G2.doc) G2.doc.name = name; tabs_(); save(); draw(); } }, rename, theme, destroy, flush: store, goto: show_page, fail: m => toast(m, 1e8) };
}
