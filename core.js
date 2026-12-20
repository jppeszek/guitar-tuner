// Pure tuner logic: no DOM, no audio. Used by app.js and by test.js (Node).
(function (root) {
  const SHARP = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  const FLAT  = ['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];

  // MIDI note numbers, thickest string to 1st.
  const TUNINGS = [
    { id: 'standard', group: 'Standard', name: 'Standard', notes: [40,45,50,55,59,64] },
    { id: 'half',     group: 'Standard', name: 'Half step down', notes: [39,44,49,54,58,63], flat: true },
    { id: 'full',     group: 'Standard', name: 'Whole step down', notes: [38,43,48,53,57,62] },
    { id: 'bstd',     group: 'Standard', name: 'B standard (baritone)', notes: [35,40,45,50,54,59] },
    { id: 'dropd',    group: 'Drop', name: 'Drop D', notes: [38,45,50,55,59,64] },
    { id: 'ddropd',   group: 'Drop', name: 'Double drop D', notes: [38,45,50,55,59,62] },
    { id: 'dropcs',   group: 'Drop', name: 'Drop C♯', notes: [37,44,49,54,58,63] },
    { id: 'dropc',    group: 'Drop', name: 'Drop C', notes: [36,43,48,53,57,62] },
    { id: 'dropb',    group: 'Drop', name: 'Drop B', notes: [35,42,47,52,56,61] },
    { id: 'dadgad',   group: 'Open', name: 'DADGAD', notes: [38,45,50,55,57,62] },
    { id: 'opend',    group: 'Open', name: 'Open D', notes: [38,45,50,54,57,62] },
    { id: 'opene',    group: 'Open', name: 'Open E', notes: [40,47,52,56,59,64] },
    { id: 'openg',    group: 'Open', name: 'Open G', notes: [38,43,50,55,59,62] },
    { id: 'opena',    group: 'Open', name: 'Open A', notes: [40,45,52,57,61,64] },
    { id: 'openc',    group: 'Open', name: 'Open C', notes: [36,43,48,55,60,64] },
  ];
  const BASS_TUNINGS = [
    { id: 'standard', group: 'Standard', name: 'Standard', notes: [28,33,38,43] },
    { id: 'half',     group: 'Standard', name: 'Half step down', notes: [27,32,37,42], flat: true },
    { id: 'full',     group: 'Standard', name: 'Whole step down', notes: [26,31,36,41] },
    { id: 'dropd',    group: 'Drop', name: 'Drop D', notes: [26,33,38,43] },
  ];
  // `low` and `high` limit custom tunings.
  const TYPES = {
    guitar: { tunings: TUNINGS, low: 33, high: 69 },
    bass:   { tunings: BASS_TUNINGS, low: 26, high: 48 },
  };

  const noteName = (m, flat) => (flat ? FLAT : SHARP)[m % 12];
  const octave = m => Math.floor(m / 12) - 1;
  const midiToFreq = (m, a4 = 440) => a4 * 2 ** ((m - 69) / 12);
  const cents = (f, target) => 1200 * Math.log2(f / target);

  function level(buf) {
    let e = 0;
    for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
    return Math.sqrt(e / buf.length);
  }

  // YIN pitch detection. Returns Hz, or null when there is no clear pitch.
  function detectPitch(buf, rate, min = 50, max = 700) {
    const maxTau = Math.ceil(rate / min), minTau = Math.floor(rate / max);
    const W = buf.length - maxTau - 1;
    if (W < maxTau) return null;
    if (level(buf) < 0.0015) return null;

    const d = new Float32Array(maxTau + 2);
    d[0] = 1;
    let sum = 0;
    for (let t = 1; t <= maxTau + 1; t++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + t]; s += x * x; }
      sum += s;
      d[t] = sum ? s * t / sum : 1;
    }
    for (let t = Math.max(2, minTau); t <= maxTau; t++) {
      if (d[t] >= 0.15) continue;
      while (t < maxTau && d[t + 1] < d[t]) t++;
      const a = d[t - 1], b = d[t], c = d[t + 1], k = a - 2 * b + c;
      return rate / (t + (k ? (a - c) / (2 * k) : 0));
    }
    return null;
  }

  // Turns raw per-frame pitches into a steady one. Feed it about every 45 ms.
  // Returns Hz while the string rings clearly, otherwise null (caller keeps the last reading).
  // It skips the pluck itself, the faded tail, and lone or overtone misreadings.
  function createTracker() {
    const SETTLE_MS = 150, AGREE = 4, JUMP = 35;
    let floor = 0.001, peak = 0, levels = [], settleUntil = 0, recent = [], pending = [], fresh = true;
    const far = (a, b) => Math.abs(cents(a, b)) > JUMP;
    const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
    return function track(f, rms, now) {
      floor = Math.min(0.004, floor * 1.003, Math.max(rms, 0.0003)); // room noise
      const before = levels.length ? Math.min(...levels) : 0;
      levels.push(rms); if (levels.length > 2) levels.shift();
      const audible = Math.max(0.002, floor * 8);
      if (rms > audible && rms > before * 1.6) { // a new pluck
        settleUntil = now + SETTLE_MS; peak = rms; pending = []; fresh = true;
      }
      peak = Math.max(peak, rms);
      if (now < settleUntil || rms < Math.max(audible, peak * 0.06)) { pending = []; return null; }
      if (!f) return null;

      const m = recent.length ? median(recent) : 0;
      if (m && !far(f, m)) { pending = []; fresh = false; recent.push(f); if (recent.length > 5) recent.shift(); return median(recent); }
      // Different from before: believe it only when several frames in a row agree.
      if (m && !fresh && [2, 3, 1 / 2, 1 / 3].some(k => !far(f, m * k))) return null;
      if (pending.length && far(f, pending[pending.length - 1])) pending = [];
      pending.push(f);
      if (pending.length < AGREE) return null;
      recent = pending; pending = []; fresh = false;
      return median(recent);
    };
  }

  // Needle position, 0 to 100. Spreads out the middle and only reaches the ends at 200 cents.
  const meter = c => 50 + Math.sign(c) * 49 * Math.sqrt(Math.min(1, Math.abs(c) / 200));

  // Closest string; the current one is favoured slightly so it does not flicker.
  function nearestString(f, freqs, current = -1) {
    let best = -1, bd = Infinity;
    freqs.forEach((t, i) => {
      const d = Math.abs(cents(f, t)) - (i === current ? 40 : 0);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  // Spectrum of a whole window (power-of-two length), zero-padded twofold for finer peaks.
  function createSpectrum(n) {
    const N = n * 2, re = new Float32Array(N), im = new Float32Array(N), win = new Float32Array(n), c = new Float32Array(N / 2), s = new Float32Array(N / 2);
    for (let i = 0; i < n; i++) win[i] = (1 - Math.cos(2 * Math.PI * i / n)) / n * 2;
    for (let i = 0; i < N / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / N); s[i] = -Math.sin(2 * Math.PI * i / N); }
    const rev = new Uint32Array(N); for (let i = 1; i < N; i++) rev[i] = rev[i >> 1] >> 1 | (i & 1 ? N >> 1 : 0);
    return buf => {
      im.fill(0);
      for (let i = 0; i < N; i++) { const j = rev[i]; re[i] = j < n ? buf[j] * win[j] : 0; }
      for (let L = 2; L <= N; L *= 2) for (let i = 0, H = L / 2, st = N / L; i < N; i += L) for (let k = 0; k < H; k++) {
        const a = i + k, b = a + H, w = k * st, x = re[b] * c[w] - im[b] * s[w], y = re[b] * s[w] + im[b] * c[w];
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
      const out = new Float32Array(N / 4); // up to a quarter of the sample rate is plenty
      for (let i = 0; i < out.length; i++) out[i] = Math.hypot(re[i], im[i]);
      return out;
    };
  }

  // Decides which string was plucked and follows its pitch.
  // After each attack it looks at what was added to the sound, so strings still ringing do not confuse it,
  // and matches that against the overtones of the tuning's strings. A plain pitch tracker covers the rest.
  // step(buf, now, freqs, locked) returns { f, string } or null.
  function createListener(rate) {
    const track = createTracker();
    let spectrum, size = 0, past = [], edges = [], floor = 1e-4;
    let started = null, before = null, attackAt = -1e9, votes = [], cur = -1, f0 = 0, strength = 0, quiet = 0, odd = [], smooth = [];

    const at = (S, f) => { const x = f * size * 2 / rate, i = Math.floor(x); return i + 1 < S.length ? S[i] + (S[i + 1] - S[i]) * (x - i) : 0; };
    const WEIGHT = [1, 1, .9, .8, .7, .6, .5, .4], TOTAL = WEIGHT.reduce((a, b) => a + b);
    // Average overtone strength; the square root rewards having all overtones over having one loud one.
    const salience = (S, f) => { let s = 0; for (let h = 1; h <= 8; h++) s += WEIGHT[h - 1] * Math.sqrt(at(S, f * h)); return (s / TOTAL) ** 2; };

    function identify(S, freqs, locked) {
      const D = before ? S.map((v, i) => Math.max(0, v - before[i])) : S, range = locked >= 0 ? 700 : 250;
      let best = null;
      freqs.forEach((t, i) => {
        if (locked >= 0 && i !== locked) return;
        for (let c = -range; c <= range; c += 5) {
          const f = t * 2 ** (c / 1200), s = salience(D, f) * (1 - 0.3 * Math.abs(c) / range);
          if (!best || s > best.s) best = { s, f, string: i, edge: Math.abs(c) === range };
        }
      });
      return best;
    }
    // A string has several overtones standing clear of the noise; mains hum has one or two.
    function stringLike(S, f) {
      const hz = rate / size / 2; let clear = 0;
      for (let h = 1; h <= 8; h++) {
        const mid = Math.round(f * h / hz), w = Math.round(f * 0.45 / hz), near = Math.ceil(f * h * 0.01 / hz) + 1;
        if (mid + w >= S.length) break;
        let top = 0; for (let i = mid - near; i <= mid + near; i++) top = Math.max(top, S[i]);
        const around = S.slice(mid - w, mid + w + 1).sort();
        if (top > 6 * around[around.length >> 2] && top > 2e-5) clear++;
      }
      return clear >= 4;
    }
    // Precise pitch from the overtone peaks near f: a weighted median, so one disturbed peak does not matter.
    function refine(S, f) {
      const found = [], hz = rate / size / 2;
      for (let h = 1; h <= 6; h++) {
        const lo = Math.floor(f * h * 0.975 / hz), hi = Math.ceil(f * h * 1.025 / hz); let k = lo;
        for (let i = lo; i <= hi && i < S.length - 1; i++) if (S[i] > S[k]) k = i;
        if (k <= lo || k >= hi || k < 1) continue;
        const [a, b, c] = [S[k - 1], S[k], S[k + 1]].map(v => Math.log(v + 1e-12)), q = a - 2 * b + c;
        found.push({ f: (k + (q ? (a - c) / (2 * q) : 0)) * hz / h, w: S[k] / Math.sqrt(h) });
      }
      if (!found.length) return null;
      found.sort((a, b) => a.f - b.f);
      let half = found.reduce((s, x) => s + x.w, 0) / 2;
      for (const x of found) if ((half -= x.w) <= 0) return x.f;
    }
    const take = (string, f) => { cur = string; f0 = f; strength = 0; quiet = 0; odd = []; smooth = []; };

    return function step(buf, now, freqs, locked = -1) {
      if (buf.length !== size) { size = buf.length; spectrum = createSpectrum(size); past = []; }
      if (locked >= 0 && cur !== locked) { cur = -1; before = null; }
      const S = spectrum(buf), tail = buf.subarray(size / 2), rms = level(tail);

      // Attacks show best in the treble: ringing strings have lost theirs.
      started ??= now; // the jump when the mic switches on is not a pluck
      let e = 0; const n = size >> 2; for (let i = size - n; i < size; i++) { const d = buf[i] - buf[i - 1]; e += d * d; }
      const edge = Math.sqrt(e / n), prev = edges.length ? Math.min(...edges) : 0;
      floor = Math.min(floor * 1.003, Math.max(edge, 1e-6));
      edges.push(edge); if (edges.length > 2) edges.shift();
      if (now - started > 250 && edge > prev * 1.5 && edge > floor * 2 && rms > 0.0006) {
        if (now - attackAt > 150) { before = past[0] || null; votes = []; }
        attackAt = now;
      }
      past.push(S); if (past.length > 3) past.shift();

      const lowest = Math.min(50, Math.min(...freqs) * 0.75); // bass strings go below 50 Hz
      const pitch = track(detectPitch(tail, rate, lowest), rms, now), age = now - attackAt, whole = size / rate * 1000;
      if (age < whole) return null; // the window still holds the attack
      if (age < whole + 300 && votes !== null) {
        const b = identify(S, freqs, locked), now0 = salience(S, b.f);
        if (!b.edge && b.s > 0.2 * now0 && b.s > 1e-5 && stringLike(S, b.f)) {
          votes.push(b);
          const p = votes[votes.length - 2];
          if (p && p.string === b.string) { take(b.string, b.f); votes = null; }
        }
      }
      // No clear attack (a soft swell, or listening began mid-note): trust a steady single pitch.
      if (pitch) {
        const known = cur >= 0 && [1, 2, 3, 4, 5, 6, 1 / 2, 1 / 3, 1 / 4].some(k => Math.abs(cents(pitch, f0 * k)) < 50);
        if (known) odd = []; else odd.push(pitch);
        if (odd.length >= (cur < 0 ? 3 : 8)) {
          let f = pitch;
          if (locked >= 0) for (const k of [2, 3]) if (Math.abs(cents(f / k, freqs[locked])) < 80) f /= k;
          take(locked >= 0 ? locked : nearestString(f, freqs, cur), f);
        }
      }
      if (cur < 0) return null;

      const now1 = salience(S, f0);
      strength = Math.max(strength, now1);
      if (now1 < strength * 0.03 || now1 < 1e-5) { if (++quiet > 3) smooth = []; return null; }
      quiet = 0;
      const f = refine(S, f0);
      if (!f) return null;
      smooth.push(f); if (smooth.length > 5) smooth.shift();
      f0 = [...smooth].sort((a, b) => a - b)[smooth.length >> 1];
      return { f: f0, string: cur };
    };
  }

  // Which way to turn. `spin` is as seen looking straight at the end of the key.
  // On a normally strung guitar counterclockwise tightens, on both sides of the head.
  // `face` is where the side of the key facing the player moves in the front view.
  function turn(c, side, reversed) {
    const tighten = c < 0;
    const ccw = tighten !== !!reversed;
    return { tighten, spin: ccw ? 'ccw' : 'cw', face: ccw === (side === 'left') ? 'up' : 'down' };
  }

  const api = { TUNINGS, TYPES, noteName, octave, midiToFreq, cents, level, detectPitch, createTracker, createListener, meter, nearestString, turn };
  if (typeof module !== 'undefined') module.exports = api; else root.Tuner = api;
})(this);
