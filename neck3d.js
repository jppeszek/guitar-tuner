// 3D headstock and neck in plain WebGL. Units match the 480 x 600 2D drawing,
// with x right, y towards the tip of the headstock and z towards the player.
const Neck3D = (() => {
  const { sin, cos, tan, PI, hypot, abs, sign, min, max, exp } = Math;
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const C = { body: rgb('#17304f'), neck: rgb('#1b2740'), board: rgb('#131c2e'), steel: rgb('#8db6d2'), ice: rgb('#eef4ff'),
    key: rgb('#2b4a6e'), amber: rgb('#ffaa00'), ember: rgb('#ff6600'), done: rgb('#35d07f') };
  const KEY_Z = -32, NUT_Y = -150, END_Y = -620;

  /* ---------- matrices (column-major) ---------- */
  const mul = (a, b) => { const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o; };
  const move = (x, y, z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];
  const rotX = a => [1,0,0,0, 0,cos(a),sin(a),0, 0,-sin(a),cos(a),0, 0,0,0,1];
  const rotY = a => [cos(a),0,-sin(a),0, 0,1,0,0, sin(a),0,cos(a),0, 0,0,0,1];
  const rotZ = a => [cos(a),sin(a),0,0, -sin(a),cos(a),0,0, 0,0,1,0, 0,0,0,1];
  const flipY = [1,0,0,0, 0,-1,0,0, 0,0,1,0, 0,0,0,1];
  const ID = move(0, 0, 0);
  const lens = (fov, aspect, n, f) => { const s = 1 / tan(fov / 2); return [s / aspect,0,0,0, 0,s,0,0, 0,0,(f + n) / (n - f),-1, 0,0,2 * f * n / (n - f),0]; };

  /* ---------- shapes: flat arrays of x y z nx ny nz ---------- */
  const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l); };
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const quad = (o, p, n) => { for (const i of [0, 1, 2, 0, 2, 3]) o.push(...p[i], ...n[i]); };
  function box(x0, y0, z0, x1, y1, z1) {
    const o = [], f = (p, n) => quad(o, p, [n, n, n, n]);
    f([[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]], [0,0,1]); f([[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0]], [0,0,-1]);
    f([[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]], [0,1,0]); f([[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]], [0,-1,0]);
    f([[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1]], [1,0,0]); f([[x0,y0,z0],[x0,y1,z0],[x0,y1,z1],[x0,y0,z1]], [-1,0,0]);
    return o;
  }
  function tube(a, b, r0, r1 = r0, seg = 20) { // round bar from a to b, closed ends
    const d = unit(b.map((v, i) => v - a[i])), u = unit(cross(d, abs(d[2]) < .9 ? [0,0,1] : [0,1,0])), v = cross(d, u), o = [];
    const n = t => u.map((x, i) => x * cos(t) + v[i] * sin(t)), at = (p, m, r) => p.map((x, i) => x + m[i] * r), back = d.map(x => -x);
    for (let i = 0; i < seg; i++) {
      const n0 = n(i / seg * 2 * PI), n1 = n((i + 1) / seg * 2 * PI);
      quad(o, [at(a, n0, r0), at(a, n1, r0), at(b, n1, r1), at(b, n0, r1)], [n0, n1, n1, n0]);
      o.push(...b, ...d, ...at(b, n0, r1), ...d, ...at(b, n1, r1), ...d, ...a, ...back, ...at(a, n0, r0), ...back, ...at(a, n1, r0), ...back);
    }
    return o;
  }
  function pebble(a, b, c) { // rounded key button
    const o = [], N = 28, M = 16, e = .45, p = (x, k) => sign(x) * abs(x) ** k;
    const pt = (i, j) => { const u = i / N * 2 * PI, v = (j / M - .5) * PI;
      return [[a*p(cos(v),e)*p(cos(u),e), b*p(cos(v),e)*p(sin(u),e), c*p(sin(v),e)],
        unit([p(cos(v),2-e)*p(cos(u),2-e)/a, p(cos(v),2-e)*p(sin(u),2-e)/b, p(sin(v),2-e)/c])]; };
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const q = [pt(i,j), pt(i+1,j), pt(i+1,j+1), pt(i,j+1)]; quad(o, q.map(x => x[0]), q.map(x => x[1]));
    }
    return o;
  }
  function arrow(R) { // wide ribbon bent around the x axis: tail over the edge of the key, big head on its front
    const o = [], T = 5, deg = PI / 180, TAIL = -25, NECK = 72, TIP = 132; // 0 is the top, 90 faces the player
    const at = (x, r, t) => [x, r * cos(t * deg), r * sin(t * deg)], out = t => [0, cos(t * deg), sin(t * deg)];
    const strip = (t0, w0, t1, w1) => {
      const n0 = out(t0), n1 = out(t1), i0 = n0.map(v => -v), i1 = n1.map(v => -v), r = R + T;
      quad(o, [at(-w0, r, t0), at(w0, r, t0), at(w1, r, t1), at(-w1, r, t1)], [n0, n0, n1, n1]);
      quad(o, [at(-w0, R, t0), at(w0, R, t0), at(w1, R, t1), at(-w1, R, t1)], [i0, i0, i1, i1]);
      for (const s of [-1, 1]) quad(o, [at(s * w0, R, t0), at(s * w0, r, t0), at(s * w1, r, t1), at(s * w1, R, t1)], Array(4).fill([s, 0, 0]));
    };
    for (let i = 0; i < 40; i++) { const t = k => TAIL + (NECK - TAIL) * k / 40; strip(t(i), 7, t(i + 1), 7); }
    for (let i = 0; i < 14; i++) { const t = k => NECK + (TIP - NECK) * k / 14, w = k => 20 * (1 - k / 14); strip(t(i), w(i), t(i + 1), w(i + 1)); }
    return o;
  }
  function slab(path, z0, z1) { // extruded outline with a bevelled edge
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', path);
    const len = el.getTotalLength(), N = 150; let p = [];
    for (let i = 0; i < N; i++) { const q = el.getPointAtLength(i / N * len); p.push([q.x - 240, 300 - q.y]); }
    p = p.filter((a, i) => { const b = p[(i + 1) % p.length]; return hypot(a[0] - b[0], a[1] - b[1]) > .5; });
    if (p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) < 0) p.reverse();
    const n = p.map((_, i) => { const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length]; return unit([b[1] - a[1], a[0] - b[0]]); });
    const B = 4, inner = p.map((a, i) => [a[0] - n[i][0] * B, a[1] - n[i][1] * B]), o = [];
    const ring = (A, za, na, D, zd, nd) => p.forEach((_, i) => { const j = (i + 1) % p.length;
      const m = (k, nz) => unit([n[k][0], n[k][1], nz]);
      quad(o, [[...A[i], za], [...A[j], za], [...D[j], zd], [...D[i], zd]], [m(i, na), m(j, na), m(j, nd), m(i, nd)]); });
    ring(inner, z0, -2, p, z0 + B, 0); ring(p, z0 + B, 0, p, z1 - B, 0); ring(p, z1 - B, 0, inner, z1, 2);
    const id = inner.map((_, i) => i), area = (a, b, c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]); // ear clipping
    for (let guard = 0; id.length > 2 && guard < 9999; guard++) {
      const k = guard % id.length, t = [id[(k + id.length - 1) % id.length], id[k], id[(k + 1) % id.length]], [a, b, c] = t.map(i => inner[i]);
      if (area(a, b, c) < 0 || id.some(i => !t.includes(i) && area(a, b, inner[i]) > 0 && area(b, c, inner[i]) > 0 && area(c, a, inner[i]) > 0)) continue;
      for (const q of [a, b, c]) o.push(...q, z1, 0, 0, 1);
      for (const q of [a, b, c]) o.push(...q, z0, 0, 0, -1);
      id.splice(k, 1);
    }
    return o;
  }
  const half = y => 62 + (NUT_Y - y) * .03; // half the neck width
  function neckBack() {
    const o = [], N = 24, pt = (y, i) => { const t = PI + i / N * PI, w = half(y), d = 44;
      return [[w * cos(t), y, d * sin(t)], unit([cos(t) / w, 0, sin(t) / d])]; };
    for (let i = 0; i < N; i++) { const q = [pt(NUT_Y, i), pt(NUT_Y, i + 1), pt(END_Y, i + 1), pt(END_Y, i)]; quad(o, q.map(x => x[0]), q.map(x => x[1])); }
    return o;
  }
  function fretboard() {
    const o = [], N = 12, Z = x => 12 - 5 * x * x, pt = (y, i) => { const x = i / N * 2 - 1; return [[x * half(y), y, Z(x)], unit([x * 10 / half(y), 0, 1])]; };
    for (let i = 0; i < N; i++) { const q = [pt(NUT_Y, i), pt(NUT_Y, i + 1), pt(END_Y, i + 1), pt(END_Y, i)]; quad(o, q.map(x => x[0]), q.map(x => x[1])); }
    for (const s of [-1, 1]) quad(o, [[s*half(NUT_Y),NUT_Y,0],[s*half(END_Y),END_Y,0],[s*half(END_Y),END_Y,7],[s*half(NUT_Y),NUT_Y,7]], Array(4).fill([s,0,0]));
    return o;
  }

  const VS = `attribute vec3 p,n;uniform mat4 vp,m;varying vec3 N,P;void main(){vec4 w=m*vec4(p,1.);P=w.xyz;N=mat3(m)*n;gl_Position=vp*w;}`;
  const FS = `precision highp float;varying vec3 N,P;uniform vec3 col,eye;uniform float gloss,glow;
    void main(){vec3 n=normalize(N),v=normalize(eye-P);
      vec3 a=normalize(vec3(-.45,.6,.75)),b=normalize(vec3(.8,-.1,.35));
      float d=max(dot(n,a),0.)*.95+max(dot(n,b),0.)*.3;
      float s=pow(max(dot(n,normalize(a+v)),0.),48.)*gloss+pow(max(dot(n,normalize(b+v)),0.),24.)*gloss*.3;
      float rim=pow(1.-max(dot(n,v),0.),3.);
      vec3 c=col*mix(.38+.18*n.y+d,1.15,glow)+vec3(1.,.97,.9)*s+vec3(.42,.62,.75)*rim*.5*(1.-glow);
      float f=smoothstep(-430.,-250.,P.y); gl_FragColor=vec4(min(c,1.)*f,f);}`;

  // `place(i, s, x, y)` puts the label of key i beside the point x, y (CSS pixels), left of it if s is -1, right if 1. `lost()` is called if WebGL dies.
  function create(canvas, { place, lost }) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) return null;
    const prog = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.bindAttribLocation(prog, 0, 'p'); gl.bindAttribLocation(prog, 1, 'n'); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return null; }
    gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
    const U = {}; for (const k of ['vp', 'm', 'col', 'eye', 'gloss', 'glow']) U[k] = gl.getUniformLocation(prog, k);
    const calm = matchMedia('(prefers-reduced-motion:reduce)');

    let buffers = [], still = [], keys = [], ring, st = { active: -1, face: null, tighten: false, ringing: false, done: new Set() };
    let yaw = -.35, pitch = -.2, dragYaw = 0, dragPitch = 0, spin = 0, last = 0, frame = 0, dragging = false, dead = false;
    const mesh = a => { const b = gl.createBuffer(); buffers.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW); return { b, n: a.length / 6 }; };

    function setLayout(head, side, gauge) { // gauge: the radius of each string, thickest first
      buffers.forEach(b => gl.deleteBuffer(b)); buffers = [];
      let frets = [], dots = [], steel = [], plates = [];
      for (let y = NUT_Y - 78, gap = 74; y > END_Y; y -= gap, gap *= .944) frets = frets.concat(tube([-half(y), y, 9], [half(y), y, 9], 3.6, 3.6, 10));
      dots = tube([0, -338, 10], [0, -338, 12.6], 7);
      keys = gauge.map((r, i) => {
        const [px, py] = head.post(i), [kx, ky] = head.key(i), left = side(i) === 'left', s = left ? -1 : 1;
        const x = px - 240, y = 300 - py, k = kx - 240, nx = -50 + i * 100 / (gauge.length - 1);
        steel = steel.concat(tube([x, y, 0], [x, y, 5], 17, 15, 28), tube([x, y, 5], [x, y, 26], 8, 8, 24));
        plates = plates.concat(box(x - 17, y - 17, KEY_Z - 9, x + 17, y + 17, -23));
        return { x, y, k, s,
          shaft: mesh(tube([x, 0, 0], [k, 0, 0], 4.5)), knob: mesh(pebble(27, head.h / 2, 8)), slot: mesh(box(-8.5, -1.5, 0, 8.5, 1.5, 1)),
          wire: mesh([...tube([nx, NUT_Y, 19], [x - s * 8, y, 15], r, r, 10), ...tube([x, y, 13], [x, y, 17], 9.5, 9.5, 24)]),
          long: mesh(tube([nx, NUT_Y, 19], [nx * 1.2, END_Y, 22], r, r, 10)) };
      });
      ring = mesh(arrow(head.h / 2 + 7));
      still = [[mesh(slab(head.path, -24, 0)), C.body, .55], [mesh(neckBack()), C.neck, .35], [mesh(fretboard()), C.board, .2],
        [mesh(frets), C.steel, .8], [mesh(dots), C.ice, .2], [mesh(box(-65, NUT_Y - 6, 0, 65, NUT_Y + 7, 18)), C.ice, .3], [mesh(steel), C.steel, .9], [mesh(plates), C.steel, .7]];
      kick();
    }

    function draw(m, col, gloss, glow = 0, at = ID) {
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(U.m, false, at); gl.uniform3fv(U.col, col); gl.uniform1f(U.gloss, gloss); gl.uniform1f(U.glow, glow);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }
    function tick(now) {
      frame = 0;
      const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h || dead || !keys.length) return;
      const dt = min(.05, (now - last) / 1000 || 0), dpr = min(2, devicePixelRatio || 1); last = now;
      const W = Math.round(w * dpr), H = Math.round(h * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }

      // Swing round to the side of the key being turned, so its end can be seen.
      const a = keys[st.active], goal = (a ? a.s * .62 : -.35) + dragYaw, goalP = -.2 + dragPitch, ease = calm.matches || dragging ? 1 : 1 - exp(-dt * 5);
      yaw += (goal - yaw) * ease; pitch += (goalP - pitch) * ease;
      const turning = a && st.face, dir = st.face === 'up' ? -1 : 1; // front of the key going up is a negative turn about x
      if (turning && !calm.matches) spin += dt * 1.9;

      const fov = .5, aspect = w / h, dist = max(325 / tan(fov / 2), 262 / (tan(fov / 2) * aspect)) + 60;
      const view = mul(mul(move(0, 0, -dist), rotX(-pitch)), mul(rotY(-yaw), move(0, 15, 0)));
      const vp = mul(lens(fov, aspect, 50, 6000), view);
      const eye = [sin(yaw) * cos(pitch) * dist, sin(pitch) * dist - 15, cos(yaw) * cos(pitch) * dist];
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(U.vp, false, vp); gl.uniform3fv(U.eye, eye);
      for (const [m, c, g] of still) draw(m, c, g);

      keys.forEach((k, i) => {
        const on = i === st.active, done = st.done.has(i), col = on && turning ? C.key : on && !done ? C.amber : done ? C.done : C.key, turn = on && turning ? spin * dir : 0;
        const at = mul(move(0, k.y, KEY_Z), rotX(turn));
        draw(k.shaft, C.steel, .8, 0, at); draw(k.knob, on && !turning ? col.map(x => x * .78) : col, .4, 0, mul(move(k.k, 0, 0), at));
        const post = on && turning ? spin * .25 * (st.tighten ? 1 : -1) * -k.s : 0; // tightening pulls the string up over the post
        draw(k.slot, C.board, 0, 0, mul(move(k.x, k.y, 25.6), rotZ(post + .6)));
        const wire = on ? (done ? C.done : C.amber) : C.ice, buzz = on && st.ringing && !calm.matches ? sin(now * .09) * 1.3 : 0;
        draw(k.wire, wire, .5, on ? .7 : 0); draw(k.long, wire, .5, on ? .7 : 0, move(buzz, 0, 0));
        if (on && turning) draw(ring, C.ember, 0, .85, mul(move(k.k, k.y, KEY_Z), dir < 0 ? flipY : ID)); // stays put; only the key spins

        const p = [k.k + k.s * 35, k.y, KEY_Z, 1], q = [0, 1, 3].map(r => p.reduce((s, v, c) => s + vp[c * 4 + r] * v, 0));
        place(i, k.s, (q[0] / q[2] + 1) / 2 * w, (1 - q[1] / q[2]) / 2 * h);
      });
      if (abs(goal - yaw) + abs(goalP - pitch) > .002 || ((turning || st.ringing) && !calm.matches)) kick();
    }
    const kick = () => { if (!frame && !dead) frame = requestAnimationFrame(tick); };

    let from = null;
    canvas.onpointerdown = e => { from = [e.clientX, e.clientY, dragYaw, dragPitch]; dragging = true; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => { if (!from) return; dragYaw = from[2] - (e.clientX - from[0]) * .008;
      if (e.pointerType === 'mouse') dragPitch = max(-.8, min(1, from[3] + (e.clientY - from[1]) * .006)); kick(); };
    canvas.onpointerup = canvas.onpointercancel = () => { from = null; dragging = false; };
    canvas.ondblclick = () => { dragYaw = dragPitch = 0; kick(); };
    canvas.addEventListener('webglcontextlost', () => { dead = true; watch.disconnect(); lost(); });
    const watch = new ResizeObserver(kick); watch.observe(canvas);

    return { setLayout, update(next) { if (next.active !== st.active) dragYaw = dragPitch = 0; st = next; kick(); } };
  }
  return { create };
})();
