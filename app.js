{
const T = Tuner, $ = id => document.getElementById(id);
const IN_TUNE = 5, HOLD_MS = 500, FORGET_MS = 8000, EVERY_MS = 45;
const ORD = ['6th','5th','4th','3rd','2nd','1st'];

const saved = (() => { try { return JSON.parse(localStorage.tuner) || {}; } catch { return {}; } })();
const st = { type: 'guitar', tuning: 'standard', custom: [...T.TUNINGS[0].notes], layout: '3+3', a4: 440, rev: false, ...saved };
st.bass = { tuning: 'standard', custom: [...T.TYPES.bass.tunings[0].notes], layout: '4', ...saved.bass };
if (!T.TYPES[st.type]) st.type = 'guitar';
const save = () => { try { localStorage.tuner = JSON.stringify(st); } catch {} };

let locked = -1, cur = -1, done = new Set(), reading = null, goodSince = 0, best = null, wrongWay = false;
let ctx, stream, analyser, buf, last = 0, listener = null, muteUntil = 0, message = '';

const own = () => st.type === 'bass' ? st.bass : st; // each type keeps its own tuning, custom tuning and headstock
const type = () => T.TYPES[st.type];
const tuning = () => type().tunings.find(t => t.id === own().tuning) || { id: 'custom', name: 'Custom', notes: own().custom };
const count = () => tuning().notes.length;
const ord = i => ORD[ORD.length - count() + i];
const freqs = () => tuning().notes.map(m => T.midiToFreq(m, st.a4));
const name = i => T.noteName(tuning().notes[i], tuning().flat);
const side = i => !own().layout.includes('+') || i < count() / 2 ? 'left' : 'right';

/* ---------- guitar drawing ---------- */
const HEAD = {
  '3+3': {
    path: 'M178 450 C176 415 138 410 132 372 L122 118 C120 84 150 92 172 70 C196 48 216 72 240 54 C264 72 284 48 308 70 C330 92 360 84 358 118 L348 372 C342 410 304 415 302 450 Z',
    post: i => i < 3 ? [162, 360 - i * 100] : [318, 160 + (i - 3) * 100],
    key: i => [i < 3 ? 72 : 408, HEAD['3+3'].post(i)[1]], h: 62,
  },
  '6': {
    path: 'M178 450 C178 424 146 424 144 396 L186 62 C192 24 250 -2 298 22 C340 44 336 92 306 104 C276 118 292 170 300 230 L302 450 Z',
    post: i => [182 + i * 10, 378 - i * 61],
    key: i => [88 + i * 7.6, 378 - i * 61], h: 48,
  },
  '2+2': {
    path: 'M178 450 C176 415 138 410 132 372 L122 150 C120 112 150 112 172 92 C196 70 216 92 240 76 C264 92 284 70 308 92 C330 112 360 112 358 150 L348 372 C342 410 304 415 302 450 Z',
    post: i => i < 2 ? [162, 345 - i * 145] : [318, 200 + (i - 2) * 145],
    key: i => [i < 2 ? 72 : 408, HEAD['2+2'].post(i)[1]], h: 66,
  },
  '4': {
    path: 'M178 450 C178 424 146 424 144 396 L186 62 C192 24 250 -2 298 22 C340 44 336 92 306 104 C276 118 292 170 300 230 L302 450 Z',
    post: i => [184 + i * 16, 370 - i * 92],
    key: i => [90 + i * 11.5, 370 - i * 92], h: 62,
  },
};
const GAUGE = { guitar: [2.6, 2.2, 1.8, 1.4, 1.1, .9], bass: [4.2, 3.5, 2.8, 2.2] }; // string radius in the 3D drawing
const neck = Neck3D.create($('neck'), {
  place: (i, s, x, y) => { const b = $('head').children[i]; if (b) b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(${s < 0 ? 'calc(-100% - 5px)' : '5px'},-50%)`; },
  lost: () => { flat = true; drawHead(); render(); },
});
let flat = !neck;
function drawHead() {
  $('neck').hidden = flat; $('head').className = flat ? '' : 'labels';
  if (!flat) {
    $('head').innerHTML = tuning().notes.map((_, i) => `<button class="s" data-i="${i}">${name(i)}</button>`).join('');
    return neck.setLayout(HEAD[own().layout], side, GAUGE[st.type]);
  }
  const H = HEAD[own().layout], W = GAUGE[st.type].map(r => r * 1.9);
  let frets = '';
  for (const y of [520, 585]) frets += `<path d="M177 ${y}H303" stroke="#2a5a8a" stroke-width="5"/>`;
  const keys = tuning().notes.map((_, i) => {
    const [px, py] = H.post(i), [kx, ky] = H.key(i), left = side(i) === 'left', nx = 190 + i * 100 / (count() - 1);
    const ex = px + (left ? 9 : -9), ax = kx + (left ? -50 : 50), h = H.h;
    return { hw: `<path d="M${px} ${py}H${kx}" stroke="#2a5a8a" stroke-width="10"/>
        <circle cx="${px}" cy="${py}" r="17" fill="#6a9ec0" stroke="#2a5a8a" stroke-width="2"/>`,
      s: `<g class="s" data-i="${i}" role="button" tabindex="0">
        <rect x="${Math.min(ax, kx) - 25}" y="${ky - h / 2}" width="100" height="${h}" fill="transparent"/>
        <path class="wire" d="M${nx} 620V450L${ex} ${py}" fill="none" stroke-width="${W[i]}"/>
        <circle cx="${px}" cy="${py}" r="9" fill="#eef4ff" stroke="#2a5a8a" stroke-width="2"/>
        <rect class="btn" x="${kx - 27}" y="${ky - h / 2}" width="54" height="${h}" rx="18"/>
        <text x="${kx}" y="${ky + 8}">${name(i)}</text>
        <path class="arrow u" d="M${ax} ${ky + 24}V${ky - 24}M${ax - 13} ${ky - 10}L${ax} ${ky - 25}L${ax + 13} ${ky - 10}"/>
        <path class="arrow d" d="M${ax} ${ky - 24}V${ky + 24}M${ax - 13} ${ky + 10}L${ax} ${ky + 25}L${ax + 13} ${ky + 10}"/></g>` };
  });
  $('head').innerHTML = `<svg viewBox="0 0 480 600"><path d="M178 450H302L306 620H174Z" fill="#111827"/>${frets}
    <path d="${H.path}" fill="#0f1e30" stroke="#2a5a8a" stroke-width="3"/>
    ${keys.map(k => k.hw).join('')}
    <rect x="175" y="443" width="130" height="13" rx="3" fill="#eef4ff"/>
    ${keys.map(k => k.s).join('')}</svg>`;
}

/* ---------- screen ---------- */
const put = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
function render() {
  const i = locked >= 0 ? locked : cur, r = reading, on = !!stream;
  const good = r && Math.abs(r.cents) <= IN_TUNE, t = r && !good && T.turn(r.cents, side(i), st.rev);

  document.querySelectorAll('.s').forEach((g, k) => {
    const is = k === i, c = g.classList;
    c.toggle('on', is); c.toggle('done', done.has(k)); c.toggle('ring', is && !!r && r.live);
    c.toggle('up', is && !!t && t.face === 'up'); c.toggle('down', is && !!t && t.face === 'down');
    const label = `${ord(k)} string, ${name(k)}${done.has(k) ? ', in tune' : ''}`;
    if (g.getAttribute('aria-label') !== label) g.setAttribute('aria-label', label);
    g.setAttribute('aria-pressed', locked === k);
  });

  if (!flat) neck.update({ active: i, face: t ? t.face : null, tighten: !!t && t.tighten, ringing: !!r && r.live, done: new Set(done) });

  put('note', i >= 0 ? name(i) : '–');
  put('string', i >= 0 ? `${ord(i)} string` : '');
  put('cents', r ? `${Math.round(r.cents) > 0 ? '+' : Math.round(r.cents) < 0 ? '−' : ''}${Math.abs(Math.round(r.cents))} cents` : '');
  put('hz', i >= 0 ? `${r ? r.f.toFixed(1) + ' of ' : ''}${freqs()[i].toFixed(1)} Hz` : '');
  $('needle').style.opacity = r ? 1 : 0;
  if (r) $('needle').style.left = T.meter(r.cents) + '%';
  $('needle').classList.toggle('held', !!r && !r.live);

  $('guide').className = 'guide' + (good ? ' good' : t ? ' turn ' + t.spin : '');
  let say, more = '';
  if (message) say = message;
  else if (good) { say = 'In tune'; more = done.size === count() ? `All ${count() === 4 ? 'four' : 'six'} strings are done.` : 'Go on to the next string.'; }
  else if (t) {
    const a = Math.abs(r.cents);
    say = `Turn ${t.spin === 'cw' ? 'clockwise' : 'counterclockwise'} to ${t.tighten ? 'tighten' : 'loosen'}`;
    more = wrongWay ? 'The pitch is moving away from the note. Check you have the right key. If you do, turn it the other way and tick “My keys turn the opposite way” below.'
      : t.tighten && a > 300 ? 'This string is far too low. Check it is the right one before tightening, or it may snap.'
      : a > 60 ? 'Keep turning slowly, looking at the end of the key.'
      : a > 15 ? 'A small turn, looking at the end of the key.' : 'Just a touch, looking at the end of the key.';
  }
  else if (!on) { say = 'Press Start and pluck a string'; more = 'Your browser will ask to use the microphone. Sound is not recorded or sent anywhere.'; }
  else if (i >= 0) say = `Pluck the ${ord(i)} string`;
  else { say = 'Pluck any string'; more = 'If a string is very slack, tap its key on the guitar first.'; }
  put('say', say); put('more', more);

  put('mic', on ? 'Stop' : 'Start tuning');
  $('auto').setAttribute('aria-pressed', locked < 0);
  $('play').disabled = false;
}
function resetReading() { reading = null; goodSince = 0; best = null; wrongWay = false; }
function select(i) { locked = i; if (i >= 0) cur = i; resetReading(); render(); }

/* ---------- listening ---------- */
function hear({ f, string: i }, now) {
  const all = freqs();
  if (i !== cur) { cur = i; resetReading(); }
  let c = T.cents(f, all[i]);
  if (reading && Math.abs(c - reading.cents) < 35) c = reading.cents + 0.4 * (c - reading.cents); // glide
  const a = Math.abs(c);
  reading = { f: T.midiToFreq(tuning().notes[i], st.a4) * 2 ** (c / 1200), cents: c, at: now, live: true };

  if (a <= IN_TUNE) {
    goodSince ||= now; best = null; wrongWay = false;
    if (now - goodSince > HOLD_MS) done.add(i);
  } else {
    goodSince = 0;
    if (a > 12) done.delete(i);
    const sign = Math.sign(c);
    if (!best || best.sign !== sign || a < best.a) { best = { sign, a }; wrongWay = false; }
    else if (a > best.a + 25) wrongWay = true;
  }
}
function loop(now) {
  if (!stream) return;
  requestAnimationFrame(loop);
  if (now - last < EVERY_MS) return;
  last = now;
  let heard = null;
  if (now > muteUntil) { analyser.getFloatTimeDomainData(buf); heard = listener(buf, now, freqs(), locked); }
  if (heard) hear(heard, now);
  else {
    if (reading) reading.live = false;
    if (reading && now - reading.at > 250) goodSince = 0;
    if (reading && now - reading.at > FORGET_MS) reading = null;
  }
  render();
}
function audio() { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); return ctx; }
async function start() {
  message = '';
  if (!navigator.mediaDevices?.getUserMedia) {
    message = 'The microphone only works on https or localhost. Open this page from one of those.';
    return render();
  }
  try {
    audio();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    message = e.name === 'NotFoundError' ? 'No microphone found. Connect one and press Start.'
      : e.name === 'NotAllowedError' ? 'Microphone blocked. Allow it in your browser’s site settings, then press Start.'
      : 'The microphone could not be opened. Close other apps using it, then press Start.';
    return render();
  }
  analyser = ctx.createAnalyser();
  analyser.fftSize = ctx.sampleRate > 50000 ? 16384 : 8192;
  buf = new Float32Array(analyser.fftSize);
  ctx.createMediaStreamSource(stream).connect(analyser);
  stream.getTracks()[0].onended = () => { stop(); message = 'The microphone was disconnected.'; render(); };
  listener = T.createListener(ctx.sampleRate);
  resetReading(); render(); requestAnimationFrame(loop);
}
function stop() { stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; resetReading(); render(); }

function playNote() {
  if (cur < 0) cur = 0;
  const c = audio(), t = c.currentTime + 0.02, f = freqs()[cur], g = c.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
  g.connect(c.destination);
  // Small speakers cannot play a bass fundamental, so its overtones carry the note.
  (st.type === 'bass' ? [0.4, 0.6, 0.5, 0.35, 0.25, 0.15] : [1, 0.6, 0.35, 0.2, 0.1]).forEach((v, k) => {
    const o = c.createOscillator(), og = c.createGain();
    o.frequency.value = f * (k + 1); og.gain.value = v; o.connect(og).connect(g); o.start(t); o.stop(t + 2.3);
  });
  muteUntil = performance.now() + 2500; // do not tune to our own speaker
  resetReading(); render();
}

/* ---------- controls ---------- */
function fillTunings() {
  const group = g => `<optgroup label="${g}">${type().tunings.filter(t => t.group === g).map(t =>
    `<option value="${t.id}">${t.name === 'DADGAD' ? t.name : `${t.name}: ${t.notes.map(n => T.noteName(n, t.flat)).join(' ')}`}</option>`).join('')}</optgroup>`;
  $('tuning').innerHTML = [...new Set(type().tunings.map(t => t.group))].map(group).join('') +
    `<option value="custom">Custom: ${own().custom.map(n => T.noteName(n)).join(' ')}</option>`;
  $('tuning').value = tuning().id;
}
function fillLayouts() {
  $('layout').innerHTML = (st.type === 'bass' ? ['4', '2+2'] : ['3+3', '6']).map(v =>
    `<option value="${v}">${v.includes('+') ? v.replace('+', ' + ') + ' keys' : v + ' in line'}</option>`).join('');
  $('layout').value = own().layout;
}
function drawCustom() {
  $('custom').innerHTML = tuning().notes.map((m, i) => `<div>
    <button data-i="${i}" data-d="1" aria-label="Raise ${ord(i)} string">+</button>
    <b>${name(i)}${T.octave(m)}</b>
    <button data-i="${i}" data-d="-1" aria-label="Lower ${ord(i)} string">−</button></div>`).join('');
}
function changed() { save(); if (ctx) listener = T.createListener(ctx.sampleRate); done.clear(); resetReading(); fillTunings(); fillLayouts(); drawHead(); drawCustom(); render(); }

$('type').onchange = e => { st.type = e.target.value; locked = cur = -1; changed(); };
$('tuning').onchange = e => { own().tuning = e.target.value; changed(); };
$('layout').onchange = e => { own().layout = e.target.value; changed(); };
$('rev').onchange = e => { st.rev = e.target.checked; wrongWay = false; best = null; save(); render(); };
$('a4').onchange = e => { st.a4 = Math.min(466, Math.max(415, +e.target.value || 440)); e.target.value = st.a4; changed(); };
$('custom').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +b.dataset.i, d = +b.dataset.d, notes = [...tuning().notes];
  notes[i] = Math.min(type().high, Math.max(type().low, notes[i] + d));
  own().custom = notes; own().tuning = 'custom'; changed();
  $('custom').querySelector(`[data-i="${i}"][data-d="${d}"]`).focus();
};
const pick = e => { const g = e.target.closest('.s'); if (g) select(locked === +g.dataset.i ? -1 : +g.dataset.i); return g; };
$('head').onclick = pick;
$('head').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && pick(e)) e.preventDefault(); };
$('mic').onclick = () => stream ? stop() : start();
$('play').onclick = playNote;
$('auto').onclick = () => select(locked >= 0 ? -1 : Math.max(0, cur));

$('type').value = st.type; $('a4').value = st.a4; $('rev').checked = st.rev;
changed();
}
