// Run: node --test
const test = require('node:test'), assert = require('node:assert');
const T = require('./core.js');

function pluck(f, rate, n = 4096) {
  // weak fundamental and strong overtones, like a low string on a laptop mic
  const amp = [0.3, 1, 0.7, 0.4, 0.25], b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let h = 0; h < 5; h++) b[i] += 0.1 * amp[h] * Math.sin(2 * Math.PI * f * (h + 1) * i / rate + h);
    b[i] += 0.004 * Math.sin(i * i * 12.9898); // noise-like
  }
  return b;
}
test('every note of every tuning is detected within 2 cents', () => {
  for (const rate of [44100, 48000]) for (const t of Object.values(T.TYPES).flatMap(x => x.tunings)) for (const m of t.notes) for (const off of [-30, 0, 30]) {
    const f = T.midiToFreq(m) * 2 ** (off / 1200), got = T.detectPitch(pluck(f, rate), rate, Math.min(50, f * 0.75));
    assert.ok(got && Math.abs(T.cents(got, f)) < 2, `${t.name} ${m} ${off}: wanted ${f}, got ${got}`);
  }
});
test('silence gives no pitch', () => assert.equal(T.detectPitch(new Float32Array(4096), 48000), null));
test('guitar tunings have six strings, bass tunings four', () => {
  T.TYPES.guitar.tunings.forEach(t => assert.equal(t.notes.length, 6));
  T.TYPES.bass.tunings.forEach(t => assert.equal(t.notes.length, 4));
});
test('nearest string', () => {
  const f = T.TUNINGS[0].notes.map(m => T.midiToFreq(m));
  assert.equal(T.nearestString(80, f), 0);
  assert.equal(T.nearestString(325, f), 5);
});
test('turn direction', () => {
  assert.deepEqual(T.turn(-20, 'left'), { tighten: true, spin: 'ccw', face: 'up' });
  assert.deepEqual(T.turn(-20, 'right'), { tighten: true, spin: 'ccw', face: 'down' });
  assert.deepEqual(T.turn(20, 'left'), { tighten: false, spin: 'cw', face: 'down' });
  assert.equal(T.turn(-20, 'left', true).spin, 'cw');
});

// A realistic pluck: room noise and mains hum, a noisy attack that starts sharp, then a fade into the noise.
function recording(f, rate, hum) {
  let seed = 1, ph = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
  const b = new Float32Array(rate * 7);
  for (let i = 0; i < b.length; i++) {
    const t = i / rate - 1;
    b[i] = 0.001 * rnd() + 0.0015 * Math.sin(2 * Math.PI * hum * i / rate);
    if (t < 0) continue;
    ph += 2 * Math.PI * f * 2 ** (25 * Math.exp(-t / 0.05) / 1200) / rate;
    for (let h = 1; h <= 5; h++) b[i] += 0.1 / h * Math.exp(-t * (0.7 + 0.3 * h)) * Math.sin(h * ph);
    b[i] += 0.25 * rnd() * Math.exp(-t / 0.015);
  }
  return b;
}
function listen(f, rate, hum, steady) {
  const b = recording(f, rate, hum), track = T.createTracker(), out = [];
  for (let i = 0; i + 4096 < b.length; i += Math.round(rate * 0.045)) {
    const w = b.subarray(i, i + 4096), raw = T.detectPitch(w, rate);
    const p = steady ? track(raw, T.level(w), i / rate * 1000) : raw;
    if (p) out.push(T.cents(p, f));
  }
  return out;
}
const worst = a => Math.max(...a.map(Math.abs));
test('raw pitch is wild around a pluck, tracked pitch is not', () => {
  let wild = 0;
  for (const hum of [50, 60]) for (const m of T.TUNINGS[0].notes) {
    const f = T.midiToFreq(m) * 2 ** (-20 / 1200), raw = listen(f, 48000, hum), out = listen(f, 48000, hum, true);
    const info = `hum ${hum} note ${m}: worst error raw ${worst(raw).toFixed(0)}, tracked ${worst(out).toFixed(1)} cents, ${(out.length * 0.045).toFixed(1)} s usable`;
    if (process.env.SHOW) console.log(info);
    if (worst(raw) > 100) wild++;
    assert.ok(worst(out) < 6, info);
    assert.ok(out.length * 0.045 > 1, info);
  }
  assert.ok(wild >= 6, `only ${wild} wild`);
});
test('tracker follows a string being tuned and a change of string', () => {
  const track = T.createTracker(); let now = 0, p;
  for (let i = 0; i < 60; i++) p = track(100 * 2 ** (i * 5 / 1200), 0.1, now += 45) || p;
  assert.ok(Math.abs(T.cents(p, 100) - 295) < 15);
  for (let i = 0; i < 12; i++) p = track(196, i ? 0.3 : 0.2, now += 45) || p;
  assert.equal(p, 196);
});
test('meter', () => { assert.equal(T.meter(0), 50); assert.ok(T.meter(-60) > 20); assert.equal(T.meter(999), 99); });
