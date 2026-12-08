// Spuštění: node test/logic.test.js
// Vytáhne z index.html blok mezi /*==LOGIC==*/ a /*==/LOGIC==*/ a vyzkouší ho.
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.split('/*==LOGIC==*/')[1].split('/*==/LOGIC==*/')[0];
const L = new Function(code + '; return {decodeMidi,jogDelta,makeJog,eqDb,volGain,xfGains,syncPlan,phaseShift,loopRange,detectBpm,fmtTime,DECK_MAP,MAXDUR};')();
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const run = g => { let r; while (!(r = g.next()).done); return r.value; };

ok('MIDI: každá položka mapy z kapitoly 6 se přečte', () => {
  const D = L.decodeMidi;
  const btn = (num, ch = 0) => D([0x90 | ch, num, 0x7F]);
  const exp = { 0x21:['play',0], 0x51:['play',1], 0x22:['cue',0], 0x52:['cue',1], 0x23:['sync',0], 0x53:['sync',1],
                0x24:['sPlay',0], 0x54:['sPlay',1], 0x25:['sCue',0], 0x55:['sCue',1], 0x26:['sSync',0], 0x56:['sSync',1] };
  for (const k in exp) { const e = btn(+k); assert.strictEqual(e.a, exp[k][0]); assert.strictEqual(e.d, exp[k][1]); assert.strictEqual(e.down, true); }
  const pads = { cue:[0x01,0x05,0x31,0x35], fx:[0x09,0x0D,0x39,0x3D], smp:[0x11,0x15,0x41,0x45], loop:[0x19,0x1D,0x49,0x4D] };
  for (const mode in pads) for (let i = 0; i < 4; i++) {
    const [l, ls, r, rs] = pads[mode];
    for (const [num, d, shift] of [[l,0,false],[ls,0,true],[r,1,false],[rs,1,true]]) {
      const e = btn(num + i); assert.deepStrictEqual([e.a, e.mode, e.i, e.d, e.shift], ['pad', mode, i, d, shift], mode + ' ' + num + ' ' + i);
    }
  }
  assert.strictEqual(D([0x90, 0x22, 0]).down, false);
  const cc = { 0x39:['vol',0], 0x3D:['vol',1], 0x3B:['mid',0], 0x3F:['mid',1], 0x3C:['bass',0], 0x40:['bass',1], 0x30:['jog',0], 0x31:['jog',1], 0x37:['sJog',0], 0x38:['sJog',1], 0x36:['xf',undefined] };
  for (const k in cc) { const e = D([0xB0, +k, 77]); assert.strictEqual(e.a, cc[k][0]); assert.strictEqual(e.d, cc[k][1]); assert.strictEqual(e.v, 77); }
  assert.strictEqual(btn(0x2F).a, 'shift'); assert.strictEqual(btn(0x30).a, 'mode'); assert.strictEqual(btn(0x2B).a, 'rec');
  assert.strictEqual(btn(0x2C).a, 'sRec'); assert.strictEqual(btn(0x2D).a, 'scratch'); assert.strictEqual(btn(0x2E).a, 'sScratch');
});
ok('MIDI: jiný kanál, hodiny a neznámé zprávy se ignorují', () => {
  assert.strictEqual(L.decodeMidi([0x91, 0x21, 0x7F]), null);
  assert.strictEqual(L.decodeMidi([0xF8]), null);
  assert.strictEqual(L.decodeMidi([0x90, 0x7E, 0x7F]), null);
  assert.strictEqual(L.decodeMidi([0xB0, 0x7F, 0x7F]), null);
});
ok('jog: směr a prázdné hodnoty', () => {
  assert.strictEqual(L.jogDelta(1), 1); assert.strictEqual(L.jogDelta(63), 63);
  assert.strictEqual(L.jogDelta(127), -1); assert.strictEqual(L.jogDelta(126), -2); assert.strictEqual(L.jogDelta(65), -63);
  assert.strictEqual(L.jogDelta(0), 0); assert.strictEqual(L.jogDelta(64), 0);
});
ok('jog: cvrnknutí o 1–2 kroky se neprojeví, souvislé otáčení ano', () => {
  let j = L.makeJog(), out = 0;
  for (const [d, t] of [[1, 0], [2, 0.02], [1, 0.04]]) out += j.push(d, t);   // dohromady 4 kroky
  assert.strictEqual(out, 0); assert.strictEqual(j.eff(0.05), 0);
  j = L.makeJog(); assert.strictEqual(j.push(-2, 0) + j.push(-2, 0.01), 0);   // i doleva
  j = L.makeJog(); out = 0; j.push(1, 0); out = j.push(4, 0.01); assert.ok(out !== 0, 'záměrné otočení projde');
  j = L.makeJog(); out = 0; let t = 0;
  for (let i = 0; i < 30; i++) { out += j.push(2, t); t += 0.01; }
  assert.ok(out > 0 && out < 60, 'prošlo ' + out); assert.ok(j.eff(t) > 10);
  assert.strictEqual(j.eff(t + 3), 0);                                  // po pár vteřinách vyprchá
  j = L.makeJog(); out = 0; t = 0;
  for (let i = 0; i < 20; i++) { out += j.push(1, t); t += 0.05; }       // pomalé točení po jednom kroku
  assert.ok(out > 0, 'pomalé točení musí jít');
});
ok('mixer: křivky', () => {
  assert.strictEqual(L.eqDb(64), 0); assert.ok(L.eqDb(0) <= -39.9); assert.ok(L.eqDb(127) > 5 && L.eqDb(127) <= 6.01);
  assert.strictEqual(L.volGain(0), 0); assert.strictEqual(L.volGain(127), 1);
  const [a, b] = L.xfGains(64 + 0.0); assert.ok(Math.abs(a * a + b * b - 1) < 1e-9, 'stejný výkon');
  assert.ok(Math.abs(L.xfGains(0)[0] - 1) < 1e-9 && L.xfGains(0)[1] < 1e-9);
  for (let v = 0; v <= 127; v++) { const [x, y] = L.xfGains(v); assert.ok(Math.abs(x * x + y * y - 1) < 1e-9); }
});
ok('sync: tempo, poloviční a dvojnásobné BPM, limit 16 %', () => {
  let p = L.syncPlan({ bpm: 126, rate: 1 }, { bpm: 128, rate: 1 }); assert.strictEqual(p.mult, 1); assert.ok(Math.abs(p.rate - 128 / 126) < 1e-9);
  p = L.syncPlan({ bpm: 64, rate: 1 }, { bpm: 128, rate: 1 }); assert.strictEqual(p.mult, 0.5); assert.ok(Math.abs(p.rate - 1) < 1e-9);
  p = L.syncPlan({ bpm: 130, rate: 1 }, { bpm: 65, rate: 1 }); assert.strictEqual(p.mult, 2); assert.ok(Math.abs(p.rate - 1) < 1e-9);
  p = L.syncPlan({ bpm: 100, rate: 1 }, { bpm: 110, rate: 1 }); assert.ok(p.rate > 1.09 && !p.err);      // přes 8 % smí
  p = L.syncPlan({ bpm: 100, rate: 1 }, { bpm: 125, rate: 1 }); assert.ok(p.err);                         // 25 % ne
  p = L.syncPlan({ bpm: 100, rate: 1 }, { bpm: 120, rate: 1 }); assert.ok(p.err);                         // 20 % ne
  p = L.syncPlan({ bpm: 120, rate: 1 }, { bpm: 128, rate: 1.05 }); assert.ok(Math.abs(p.rate - 128 * 1.05 / 120) < 1e-9);  // bere tempo druhého decku
  assert.ok(L.syncPlan({ bpm: 0, rate: 1 }, { bpm: 120, rate: 1 }).err);
});
ok('sync: posun dob', () => {
  const me = { pos: 10.1, beat1: 0, bpm: 120 }, ot = { pos: 20.0, beat1: 0, bpm: 120 };      // doba = 0,5 s
  const s = L.phaseShift(me, ot, 1); assert.ok(Math.abs(s - (-0.1)) < 1e-9, 'posun ' + s);
  const me2 = { pos: 10.45, beat1: 0, bpm: 120 }; assert.ok(Math.abs(L.phaseShift(me2, ot, 1) - 0.05) < 1e-9);
  assert.ok(Math.abs(L.phaseShift({ pos: 5.2, beat1: 0.1, bpm: 120 }, { pos: 8.1, beat1: 0.1, bpm: 60 }, 2)) < 0.26);
});
ok('smyčka: začátek na nejbližší době, konec skladby', () => {
  let r = L.loopRange(10.2, 0.1, 120, 4, 300); assert.ok(Math.abs(r.start - 10.1) < 1e-9 && Math.abs(r.end - 12.1) < 1e-9);
  r = L.loopRange(10.4, 0.1, 120, 1, 300); assert.ok(Math.abs(r.start - 10.6) < 1e-9);
  r = L.loopRange(0.0, 0.3, 120, 2, 300); assert.ok(r.start >= 0 && Math.abs(r.start - 0.3) < 1e-9 || Math.abs(r.start - 0.3) < 0.51);
  assert.strictEqual(L.loopRange(299, 0, 120, 8, 300), null);
});
ok('čas', () => { assert.strictEqual(L.fmtTime(65.7), '1:05'); assert.strictEqual(L.fmtTime(0), '0:00'); assert.strictEqual(L.fmtTime(-3), '0:00'); });

// --- BPM na syntetické hudbě ---
function synth(bpm, offset, sec, sr = 44100, swing = false) {
  const x = new Float32Array(sec * sr), bl = 60 / bpm; let seed = 12345;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 * 2 - 1;
  for (let t = offset, k = 0; t < sec; t += bl, k++) {
    const s0 = Math.floor(t * sr);
    for (let i = 0; i < 0.12 * sr && s0 + i < x.length; i++) x[s0 + i] += 0.8 * Math.exp(-i / (0.04 * sr)) * Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-i / (0.01 * sr))) * i / sr);
    const h0 = Math.floor((t + bl / 2) * sr);                                            // hi-hat mezi dobami
    for (let i = 0; i < 0.015 * sr && h0 + i < x.length; i++) x[h0 + i] += 0.25 * rnd() * Math.exp(-i / (0.005 * sr));
    if (k % 4 === 2) { const c = Math.floor((t + 0.0) * sr); for (let i = 0; i < 0.08 * sr && c + i < x.length; i++) x[c + i] += 0.3 * rnd() * Math.exp(-i / (0.02 * sr)); } // snare
  }
  return x;
}
const phaseErr = (b1, expect, bpm) => { const bl = 60 / bpm; let d = (b1 - expect) % bl; if (d > bl / 2) d -= bl; if (d < -bl / 2) d += bl; return Math.abs(d); };
for (const [bpm, off] of [[128, 0.3], [120, 0.07], [95, 0.2], [140, 0.41]]) {
  ok('BPM ' + bpm + ' s předsazením ' + off + ' s', () => {
    const r = run(L.detectBpm([synth(bpm, off, 70)], 44100));
    assert.ok(Math.abs(r.bpm - bpm) < 0.05, 'BPM ' + r.bpm);
    assert.ok(phaseErr(r.beat1, off, bpm) < 0.015, 'fáze ' + phaseErr(r.beat1, off, bpm).toFixed(3));
  });
}
ok('BPM: stereo, 48 kHz a dlouhá skladba (jen 150 s okno)', () => {
  const m = synth(124, 0.15, 400, 48000), r = run(L.detectBpm([m, m], 48000));
  assert.ok(Math.abs(r.bpm - 124) < 0.05, 'BPM ' + r.bpm); assert.ok(phaseErr(r.beat1, 0.15, 124) < 0.015, 'fáze ' + phaseErr(r.beat1, 0.15, 124));
});
ok('BPM: příliš krátký nebo tichý zvuk nespadne', () => {
  assert.strictEqual(run(L.detectBpm([new Float32Array(44100)], 44100)), null);
  const r = run(L.detectBpm([new Float32Array(44100 * 30)], 44100)); assert.ok(r === null || typeof r.bpm === 'number');
});
console.log('\nVšech ' + n + ' kontrol prošlo.');
