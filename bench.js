// How well is the plucked string recognised? Run: node bench.js [path/to/core.js]
// Simulated playing: earlier strings keep ringing, the mic loses low notes, strings are out of tune, rooms are noisy.
const T = require(require('path').resolve((require.main === module && process.argv[2]) || require('path').join(__dirname, 'core.js')));
const RATE = 48000, GAP = 1.6, HOP = Math.round(RATE * 0.045);
function rng(seed) { return () => (seed = seed * 16807 % 2147483647) / 2147483647; }

function play(sc, seed) {
  const r = rng(seed), std = sc.notes || T.TUNINGS[0].notes, b = new Float32Array(RATE * (1 + sc.order.length * GAP)), truth = [];
  sc.order.forEach((s, k) => {
    const f = T.midiToFreq(std[s]) * 2 ** ((r() * 2 - 1) * sc.detune / 1200), t0 = 1 + k * GAP, amp = sc.level * (0.5 + r());
    truth.push({ s, f, t0 });
    const end = sc.ring ? b.length : Math.min(b.length, Math.round((t0 + GAP - 0.05) * RATE));
    const pos = 0.12 + r() * 0.15, B = 0.00008;
    for (let h = 1; h <= 14; h++) {
      const fh = f * h * Math.sqrt(1 + B * h * h), mic = 1 / (1 + (sc.micCut / fh) ** 4), ph = r() * 6.28;
      const a = amp * Math.abs(Math.sin(Math.PI * h * pos)) / h * Math.sqrt(mic), d = 0.5 + 0.25 * h;
      for (let i = Math.round(t0 * RATE), j = 0; i < end; i++, j++) {
        const t = j / RATE; if (d * t > 8) break;
        b[i] += a * Math.exp(-d * t) * Math.min(1, t / 0.003) * Math.sin(6.283185307 * fh * t + ph);
      }
    }
    for (let i = Math.round(t0 * RATE), j = 0; j < RATE * 0.05 && i < b.length; i++, j++) b[i] += amp * 0.8 * (r() * 2 - 1) * Math.exp(-j / RATE / 0.008);
  });
  for (let i = 0; i < b.length; i++) b[i] += sc.noise * (r() * 2 - 1) + sc.noise * 0.7 * (Math.sin(6.283185307 * 50 * i / RATE) + 0.4 * Math.sin(6.283185307 * 100 * i / RATE) + 0.3 * Math.sin(6.283185307 * 150 * i / RATE));
  b.fill(0, 0, 9000);
  return { b, truth };
}
function score(sc) {
  let found = 0, n = 0, wrong = 0, shown = 0, ghosts = 0, delay = 0, errs = [];
  for (let seed = 1; seed <= 4; seed++) {
    const { b, truth } = play(sc, seed * 7919), freqs = (sc.notes || T.TUNINGS[0].notes).map(m => T.midiToFreq(m));
    const step = T.createListener ? T.createListener(RATE) : (() => { const track = T.createTracker(); let cur = -1;
      return (w, now) => { const x = w.subarray(w.length - 4096), f = track(T.detectPitch(x, RATE), T.level(x), now); if (!f) return null; cur = T.nearestString(f, freqs, cur); return { f, string: cur }; }; })();
    const hit = truth.map(() => null);
    for (let i = 8192; i < b.length; i += HOP) {
      const t = i / RATE, k = Math.floor((t - 1) / GAP), o = step(b.subarray(i - 8192, i), t * 1000, freqs);
      if (k < 0 && o) ghosts++; // named a string before anything was played
      if (k < 0 || k >= truth.length || t - truth[k].t0 < 0.1 || !o) continue;
      const ok = o.string === truth[k].s && Math.abs(T.cents(o.f, truth[k].f)) < 15;
      if (t - truth[k].t0 > 0.45) { shown++; if (!ok) wrong++; else errs.push(Math.abs(T.cents(o.f, truth[k].f))); }
      if (ok && hit[k] === null) hit[k] = t - truth[k].t0;
    }
    hit.forEach(h => { n++; if (h !== null) { found++; delay += h; } });
  }
  errs.sort((a, b) => a - b);
  return { found: found / n, wrong: shown ? wrong / shown : 0, ghosts, delay: found ? delay / found : 0, err95: errs[Math.floor(errs.length * .95)] || 0 };
}
const up = [0, 1, 2, 3, 4, 5], mix = [0, 4, 1, 5, 2, 0, 3, 5, 0, 4];
const base = { order: up, level: 0.1, noise: 0.0005, micCut: 60, detune: 40, ring: false };
const SCENARIOS = {
  'clean, one at a time': base,
  'quiet mic': { ...base, level: 0.012, noise: 0.0002 },
  'laptop mic, weak lows': { ...base, micCut: 180 },
  'noisy room': { ...base, noise: 0.003 },
  'strings left ringing': { ...base, ring: true },
  'ringing, mixed order': { ...base, ring: true, order: mix },
  'ringing, quiet laptop mic': { ...base, ring: true, order: mix, level: 0.015, noise: 0.0003, micCut: 180 },
  'far out of tune': { ...base, detune: 160, ring: true, order: mix },
};
if (T.TYPES) {
  const notes = T.TYPES.bass.tunings[0].notes, order = [0, 2, 1, 3, 0, 3, 2, 0, 1], bass = { ...base, notes, order: [0, 1, 2, 3] };
  Object.assign(SCENARIOS, {
    'bass, one at a time': bass,
    'bass, laptop mic': { ...bass, micCut: 180 },
    'bass, noisy room': { ...bass, noise: 0.003 },
    'bass, ringing, mixed order': { ...bass, ring: true, order },
    'bass, ringing, laptop mic': { ...bass, ring: true, order, level: 0.015, noise: 0.0003, micCut: 180 },
    'bass, far out of tune': { ...bass, detune: 160, ring: true, order },
    'bass, drop D': { ...bass, notes: T.TYPES.bass.tunings[3].notes, ring: true, order },
  });
}
if (require.main === module) for (const [k, sc] of Object.entries(SCENARIOS)) { const s = score(sc);
  console.log(k.padEnd(28), `found ${(s.found * 100).toFixed(0)}%`.padEnd(12), `wrong ${(s.wrong * 100).toFixed(0)}%`.padEnd(11), `ghosts ${s.ghosts}`.padEnd(11), `after ${(s.delay * 1000).toFixed(0)} ms`.padEnd(14), `error ${s.err95.toFixed(1)} c`); }
module.exports = { play, score, SCENARIOS };
