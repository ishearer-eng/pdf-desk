import test from 'node:test';
import assert from 'node:assert/strict';
import { companionPath, decodeStroke, encodeStroke, parseCompanion, isBlank, merge, patchCompanion, updateCompanion, updateShared } from '../src/companion.js';

const data = { lists: [{ id: 'a', name: 'Exam [prep] 100%% sure', c: 1 }], marks: [{ id: 'm2', n: 8, name: 'Free fall', c: 1, l: 'a' }, { id: 'm1', n: 1, name: 'Start | here', c: 2, l: 'a' }], ink: [['p2', 'pen', 0, '10 20 65 3 -4 60'], ['d0', 'hi', 1, '-5 5 700']], titles: { 8: '7', 1: 'Cover' } };
const strip = ({ titles, ...d }) => d;

test('path', () => { assert.equal(companionPath('a/B c.PDF'), 'a/B c.desk.md'); });
test('strokes survive encoding to within 1/20 of a point, and repeated saves do not drift', () => {
 const s = { a: 'p2', t: 'pen', c: 3, p: Array.from({ length: 300 }, (_, i) => i % 3 == 2 ? 1 + Math.sin(i) / 2 : Math.sin(i * 7.3) * 900) };
 const once = decodeStroke(encodeStroke(s)); once.p.forEach((v, i) => assert.ok(Math.abs(v - s.p[i]) <= .0251));
 let e = encodeStroke(once); for (let i = 0; i < 20; i++) e = encodeStroke(decodeStroke(e)); assert.deepEqual(e, encodeStroke(s));
 const w = 595.28, there = decodeStroke(e), back = { ...there, p: there.p.map((v, i) => i % 3 ? v : v + w).map((v, i) => i % 3 ? v : v - w) }; assert.deepEqual(encodeStroke(back), e);
});
test('round trip, with awkward names', () => {
 const t = updateCompanion('', data, 'x/Phys.pdf'); assert.deepEqual(parseCompanion(t), strip(data));
 assert.match(t, /- \[\[x\/Phys\.pdf#page=1\|Start here\]\] \(cover\)\n- \[\[x\/Phys\.pdf#page=8\|Free fall\]\] \(page 7\)/);
 assert.equal(updateCompanion(t, data, 'x/Phys.pdf'), t);
});
test('text outside the markers is kept', () => {
 const t = updateCompanion('---\ntags: [x]\n---\nMine $& $1\n', data, 'P.pdf'), u = updateCompanion(t + '\nAfter\n', { ...data, ink: [] }, 'P.pdf');
 assert.ok(u.startsWith('---\ntags: [x]\n---\nMine $& $1\n')); assert.ok(u.endsWith('\nAfter\n')); assert.deepEqual(parseCompanion(u).ink, []);
});
test('damaged data is refused, not treated as empty', () => {
 const t = updateCompanion('', data, 'P.pdf');
 assert.throws(() => parseCompanion(t.replace('"ink"', '"ikn"'))); assert.throws(() => parseCompanion(t.replace('%% pdf-desk:end %%', ''))); assert.throws(() => parseCompanion(t.replace('pdf-desk-data 1', 'pdf-desk-data 7')), /newer/);
 assert.throws(() => parseCompanion(t.replace(/\}\n%%/, '\n%%'))); assert.equal(parseCompanion('My own note'), null);
});
test('stacked slides are marked, so older versions leave the file alone', () => {
 const t = updateCompanion('', { ...data, up: true }, 'P.pdf'); assert.match(t, /pdf-desk-data 2/); assert.equal(parseCompanion(t).up, true); assert.equal(parseCompanion(updateCompanion('', data, 'P.pdf')).up, undefined);
});
test('the shared data sheet round trips and keeps text around it', () => {
 const ink = [['shared', 'pen', 0, '10 20 65 3 -4 60']], t = updateShared('', { ink }); assert.deepEqual(parseCompanion(t).ink, ink); assert.ok(updateShared('Mine\n' + t, { ink: [] }).startsWith('Mine\n'));
});
test('clips keep their source and raise the format', () => {
 const s = { a: 'd1', t: 'clip', c: 0, p: [10, 20, 0, 110, 60, 0], src: 'p3 1.5 2 100 40' }, e = encodeStroke(s), back = decodeStroke(e); assert.equal(back.src, s.src); assert.deepEqual(encodeStroke(back), e);
 for (const [up, v] of [[undefined, 3], [true, 4]]) { const t = updateCompanion('', { ...data, up, ink: [e] }, 'P.pdf'); assert.match(t, new RegExp('pdf-desk-data ' + v)); assert.equal(parseCompanion(t).up, up); assert.deepEqual(parseCompanion(t).ink, [e]); }
});
test('named data sheets round trip and raise the format', () => {
 const sheets = [{ id: 'shared:x', name: 'Constants %% ]]' }], t = updateShared('', { ink: [], sheets }); assert.match(t, /pdf-desk-data 5/); assert.deepEqual(parseCompanion(t).sheets, sheets);
 assert.match(updateCompanion('', { ...data, up: true, sheets }, 'P.pdf'), /pdf-desk-data 6/);
});
test('patching another PDF changes only its strokes', () => {
 const d = { ink: [['p2', 'pen', 0, '1 1 1'], ['d1', 'pen', 0, '2 2 2'], ['p2', 'pen', 0, '1 1 1']], lists: [{ id: 'a', name: 'L', c: 0 }], marks: [{ id: 'm', n: 3, name: 'N', c: 0, l: 'a' }], sheets: [{ id: 'sheet:x', name: 'S' }], guest: { path: 'X.pdf', x: 1, y: 2, k: 1, s: 0 } };
 const text = 'Mine\n\n' + updateCompanion('', d, 'P.pdf'), out = patchCompanion(text, { was: { ink: [d.ink[0], d.ink[2]], lists: [], marks: [], sheets: d.sheets }, now: { ink: [d.ink[2], ['p3', 'pen', 1, '9 9 9']], lists: [], marks: [], sheets: [{ id: 'sheet:x', name: 'T' }, { id: 'sheet:z', name: 'Z' }] }, n: 5 }, 'P.pdf'), got = parseCompanion(out);
 assert.match(out, /^Mine/); assert.match(out, /page 2\)/); assert.deepEqual(got, { ...d, sheets: [{ id: 'sheet:x', name: 'T' }, { id: 'sheet:z', name: 'Z' }], ink: [d.ink[1], d.ink[2], ['p3', 'pen', 1, '9 9 9']] });
 assert.throws(() => patchCompanion(text.replace(/pdf-desk-data \d/, 'pdf-desk-data 9'), { was: null, now: { ink: [], lists: [], marks: [], sheets: [] } }, 'P.pdf'));
});
test('a save keeps what others wrote', () => {
 const S = n => ['p1', 'pen', 0, n + ' 1 1'], L = (id, name = id) => ({ id, name }), D = (ink, lists, marks = [], sheets = []) => ({ ink, lists, marks, sheets });
 const base = D([S(1), S(2), S(2)], [L('a'), L('b')], [L('m')], [L('s')]);
 const got = merge(base, D([S(2), S(3)], [L('a', 'mine'), L('b')], [], [L('s')]), D([S(1), S(2), S(2), S(4)], [L('a'), L('b', 'theirs'), L('c')], [L('m')], [L('t'), L('s')]));
 assert.deepEqual(got, D([S(2), S(4), S(3)], [L('a', 'mine'), L('b', 'theirs'), L('c')], [], [L('t'), L('s')]));
 assert.deepEqual(merge(null, D([S(1)], [L('a')]), D([S(2)], [L('b')])), D([S(2), S(1)], [L('b'), L('a')]));
 assert.deepEqual(merge(base, base, D([S(9)], [], [], [])), D([S(9), S(1), S(2), S(2)], base.lists, base.marks, base.sheets)); // started afresh elsewhere
 assert.deepEqual(merge(D([S(1)], [], [], [L('s')]), D([S(1)], [], [], [L('s')]), D([S(9)], [])), D([S(9), S(1)], [], [], [L('s')]));
 assert.deepEqual(merge(base, base, D([S(1)], [L('a')])), D([S(1)], [L('a')])); // deleted elsewhere
});
test('only a notes file with nothing in it counts as blank', () => {
 const none = { ink: [], lists: [], marks: [] }; assert.ok(isBlank(updateCompanion('', none, 'A (1).pdf')));
 assert.ok(!isBlank('Mine\n\n' + updateCompanion('', none, 'A.pdf'))); assert.ok(!isBlank(updateCompanion('', { ...none, lists: [{ id: 'a', name: 'L' }] }, 'A.pdf'))); assert.ok(!isBlank('')); assert.ok(!isBlank('Notes for [[A.pdf]].'));
});
