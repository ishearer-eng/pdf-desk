// The notes file that sits beside a PDF: "Paper.pdf" gets "Paper.desk.md".
// It is ordinary Markdown. The plugin owns only the part between its two markers; anything you write outside them is kept.
const START = '%% pdf-desk:start (this part is rewritten by PDF Desk; write your own notes above it) %%', END = '%% pdf-desk:end %%';
const BLOCK = /%% pdf-desk:start[^\n]*%%[\s\S]*?%% pdf-desk:end %%/, DATA = /%%\s*pdf-desk-data (\d+)\s*\n([^\n]*)\n%%/;
const XY = 20, RAD = 50; // stored as whole numbers: 1/20 point for position, 1/50 for pen radius

export const companionPath = pdfPath => pdfPath.replace(/\.pdf$/i, '') + '.desk.md';

export function encodeStroke(s) { // positions as differences from the previous point, which keeps the file small
 const out = []; let x = 0, y = 0;
 for (let i = 0; i < s.p.length; i += 3) { const X = Math.round(s.p[i] * XY), Y = Math.round(s.p[i + 1] * XY); out.push(X - x, Y - y, Math.max(1, Math.round(s.p[i + 2] * RAD))); x = X; y = Y; }
 return s.src ? [s.a, s.t, s.c, out.join(' '), s.src] : [s.a, s.t, s.c, out.join(' ')];
}
export function decodeStroke([a, t, c, text, src]) {
 const n = text.split(' ').map(Number), p = []; let x = 0, y = 0;
 for (let i = 0; i + 2 < n.length; i += 3) { x += n[i]; y += n[i + 1]; p.push(x / XY, y / XY, n[i + 2] / RAD); }
 return src ? { a, t, c, p, src } : { a, t, c, p };
}

/** Returns the saved data, null if the file holds none, and throws if it holds data that cannot be read. */
export function parseCompanion(text) {
 const block = text.match(BLOCK); if (!block) { if (/pdf-desk:start|pdf-desk-data/.test(text)) throw new Error('The PDF Desk section is damaged'); return null; }
 const m = block[0].match(DATA); if (!m) throw new Error('The PDF Desk section has no data');
 if (+m[1] > 6) throw new Error('This file was saved by a newer version of PDF Desk');
 const d = JSON.parse(m[2]); if (!Array.isArray(d.ink) || !Array.isArray(d.lists) || !Array.isArray(d.marks)) throw new Error('The PDF Desk data is incomplete');
 return { ink: d.ink, lists: d.lists, marks: d.marks, ...(d.sheets?.length && { sheets: d.sheets }), ...(d.guest?.path && { guest: d.guest }), ...(+m[1] % 2 == 0 && { up: true }) };
}

const plain = s => s.replace(/[\[\]|#^\n\r]/g, ' ').replace(/%%/g, '%').replace(/\s+/g, ' ').trim() || 'Untitled';
export function renderBlock(data, pdfPath) {
 const parts = data.lists.map(l => [l, data.marks.filter(m => m.l == l.id).sort((p, q) => p.n - q.n)]).filter(([, m]) => m.length)
  .map(([l, m]) => `## ${plain(l.name)}\n\n${m.map(q => { const at = data.titles?.[q.n] ?? q.n; return `- [[${pdfPath}#page=${q.n}|${plain(q.name)}]]${at == 'Cover' ? ' (cover)' : ` (page ${at})`}`; }).join('\n')}\n`);
 // Even formats mark slides stacked one above the other; 3 and 4 hold clips; 5 and 6 hold named data sheets. Versions that do not know a format
 // refuse to open it rather than misplace or lose something.
 // "%" is escaped so nothing inside the data can close the comment early
 const json = JSON.stringify({ lists: data.lists, marks: data.marks, ...(data.sheets?.length && { sheets: data.sheets }), ...(data.guest && { guest: data.guest }), ink: data.ink }).replace(/%/g, '\\u0025');
 return `${START}\n\n${parts.join('\n')}${parts.length ? '\n' : ''}%% pdf-desk-data ${(data.up ? 2 : 1) + (data.sheets?.length ? 4 : data.ink.some(s => s[4]) ? 2 : 0)}\n${json}\n%%\n${END}`;
}
export function updateCompanion(text, data, pdfPath) {
 const block = renderBlock(data, pdfPath);
 if (text && BLOCK.test(text)) return text.replace(BLOCK, () => block);
 if (text) return text.replace(/\s*$/, '\n\n') + block + '\n';
 return `Notes for [[${pdfPath}]].\n\n${block}\n`;
}

// Add and remove single strokes, leaving everything else in the notes as it is. Used for a PDF that lies on another one's desk.
export function patchCompanion(text, { add, del, up, n }, pdfPath) {
 const data = (text && parseCompanion(text)) || { ink: [], lists: [], marks: [], up }, out = del.map(s => s.join()), ink = data.ink.filter(s => { const i = out.indexOf(s.join()); if (i < 0) return true; out.splice(i, 1); return false; });
 const no = p => n > 1 ? p == 1 ? 'Cover' : up ? p : p - 1 : p;
 return updateCompanion(text, { ...data, ink: ink.concat(add), titles: Object.fromEntries(data.marks.map(m => [m.n, String(no(m.n))])) }, pdfPath);
}

// The data sheet every PDF shares is kept in one note of its own, in the same format.
export const SHARED = 'PDF Desk data sheet.md';
export const updateShared = (text, data) => updateCompanion(text || 'The data sheets shared by every PDF in PDF Desk. Open any PDF and pull up the data sheet to see them.', { ...data, lists: [], marks: [] }, '');
