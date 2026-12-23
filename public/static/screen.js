import { layout, slots, bulbs, paintTree, paintRoom, paintCurtain, glowSprite, softDot, bakeToy, TOY } from './tree.js';

const $ = (id) => document.getElementById(id);
const scene = $('scene');
const ctx = scene.getContext('2d', { alpha: false });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const outBack = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

const GLOW = [glowSprite('255,176,72'), glowSprite('235,52,70', '255,206,190'), glowSprite('255,226,176')];
const FLAKE = softDot('255,250,238');
const SHADOW = softDot('6,1,3');

let L, scale, room, tree, places, lamps;
let cap = 2560;            // ширина рендера; снижается, если компьютер не тянет
let toySize = 100;
const toys = new Map();    // token -> игрушка, уже висящая на ёлке
const flights = [];        // летящие сейчас
const queue = [];          // ждут вылета
const leaving = [];        // тают после замены
const sparks = [];
const waves = [];
let gone = new Set();      // сняты админом, пока ещё летели

// ---------- размеры ----------
function resize() {
  const W = innerWidth, H = innerHeight;
  scale = Math.min(devicePixelRatio || 1, cap / W);
  scene.width = Math.round(W * scale);
  scene.height = Math.round(H * scale);
  L = layout(W, H);
  tree = paintTree(L, scale);
  room = paintRoom(L, scale, tree);
  places = slots(L);
  lamps = bulbs(L);
  toySize = wantedSize();
  for (const [c, flip] of [[$('curtainL'), false], [$('curtainR'), true]]) paintCurtain(c, Math.round(W * 0.505), Math.round(H), flip);
}
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 250); });

// Чем меньше игрушек, тем они крупнее; при сотне почти касаются друг друга.
const wantedSize = () => {
  const n = Math.max(12, toys.size + flights.length);
  return Math.min(L.h * 0.135, mix(0.84, 1.02, n / 100) * Math.sqrt((L.half * L.h * 0.88) / n));
};

// ---------- игрушки ----------
function load(token, shape) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(bakeToy(img, shape));
    img.onerror = reject;
    img.src = `/toys/${token}.png`;
  });
}
const newToy = (token, slot, sprite) => ({ token, slot, sprite, born: now, kick: 0, kickAt: 0, phase: Math.random() * TAU });

function takeDown(token) {
  const t = toys.get(token);
  if (!t) return;
  toys.delete(token);
  leaving.push({ ...t, left: now });
}
function hangNow(token, slot, sprite, kick = 0) {
  for (const t of toys.values()) if (t.slot === slot && t.token !== token) takeDown(t.token);
  const t = newToy(token, slot, sprite);
  t.kick = kick;
  t.kickAt = now;
  toys.set(token, t);
  return t;
}

async function arrive({ token, shape, slot, fresh, out }) {
  gone.delete(token);
  let sprite;
  try { sprite = await load(token, shape); } catch { return; }
  if (gone.has(token)) return;
  if (out) takeDown(out);
  if (fresh && !document.hidden && queue.length < 14) queue.push({ token, slot, sprite });
  else hangNow(token, slot, sprite, 0.12);
}
function drop(token) {
  gone.add(token);
  if (gone.size > 500) gone = new Set([...gone].slice(-100));
  takeDown(token);
  for (const list of [queue, flights]) {
    const i = list.findIndex((f) => f.token === token);
    if (i >= 0) list.splice(i, 1);
  }
}

// ---------- полёт: комета из QR, показ крупным планом, спираль вокруг ёлки ----------
let nextLaunch = 0;
function launch() {
  if (!queue.length || now < nextLaunch) return;
  const f = queue.shift();
  const rush = queue.length > 2;
  f.times = rush ? [0.7, 0.8, 1.7] : [1.15, 1.9, 2.7];
  nextLaunch = now + (rush ? 0.75 : 2.6);
  const qr = document.querySelector('.qr').getBoundingClientRect();
  f.from = { x: qr.left + qr.width / 2, y: qr.top + qr.height / 2 };
  f.t0 = now;
  flights.push(f);
  $('invite').classList.remove('launch');
  void $('invite').offsetWidth;
  $('invite').classList.add('launch');
}

function flightPose(f) {
  const [a, b, c] = f.times;
  const t = now - f.t0;
  const stage = { x: L.cx, y: L.top + L.h * 0.5 };
  const big = L.h * 0.4;
  if (t < a) {
    const k = smooth(t / a);
    const bend = Math.sin(k * Math.PI) * L.H * 0.24;
    return { x: mix(f.from.x, stage.x, k), y: mix(f.from.y, stage.y, k) - bend, d: mix(L.h * 0.03, big, outBack(clamp(k * k))), rot: (1 - k) * 1.4, front: true, trail: 1, rays: 0 };
  }
  if (t < a + b) {
    const k = (t - a) / b;
    return { ...stage, y: stage.y + Math.sin(k * TAU) * 5, d: big * (1 + 0.025 * Math.sin(k * TAU)), rot: Math.sin(k * TAU * 1.5) * 0.07, front: true, trail: 0, rays: Math.sin(Math.min(1, k * 1.05) * Math.PI) };
  }
  const k = (t - a - b) / c;
  if (k >= 1) return null;
  const e = smooth(k);
  const s = places[f.slot];
  const y = mix(stage.y, s.y, smooth(k * 1.15));
  const orbit = L.radius(clamp((y - L.top) / L.h)) * 1.16 + toySize * 0.5;
  const angle = Math.PI / 2 + e * TAU * 1.25;
  const ox = L.cx + Math.cos(angle) * orbit, oy = y + Math.sin(angle) * orbit * 0.17;
  const w = smooth(k / 0.14) * (1 - smooth((k - 0.74) / 0.26));
  const x0 = k < 0.5 ? stage.x : s.x;
  const depth = Math.sin(angle);
  const small = toySize * (1 + 0.14 * depth * w);
  return { x: mix(x0, ox, w), y: mix(y, oy, w), d: mix(big, small, smooth(k / 0.26)), rot: -Math.sin(angle * 2) * 0.22 * w, front: depth > 0 || w < 0.5, trail: 1, rays: 0 };
}

function spark(x, y, power, n, spread = 1) {
  if (calm) return;
  for (let i = 0; i < n && sparks.length < 900; i++) {
    const a = Math.random() * TAU, v = Math.random() * power;
    sparks.push({ x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.2, life: 0, max: 0.5 + Math.random() * 1.1, size: 5 + Math.random() * 13 });
  }
}

// ---------- рисование ----------
function drawBall(sprite, x, y, d, rot, alpha = 1, shadow = true) {
  const k = d / TOY.d;
  ctx.globalAlpha = alpha;
  if (shadow) {
    ctx.globalAlpha = alpha * 0.5;
    ctx.drawImage(SHADOW, x - d * 0.58, y - d * 0.42, d * 1.3, d * 1.24);
    ctx.globalAlpha = alpha;
  }
  ctx.save();
  // качается вокруг петельки, а центр игрушки стоит в точке (x, y)
  ctx.translate(x + (sprite.hx - sprite.w / 2) * k, y - (sprite.cy - sprite.hy) * k);
  ctx.rotate(rot);
  ctx.drawImage(sprite.image, -sprite.hx * k, -sprite.hy * k, sprite.w * k, sprite.h * k);
  ctx.restore();
  ctx.globalAlpha = 1;
}
function glow(sprite, x, y, size, alpha) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
}

const flakes = Array.from({ length: calm ? 0 : 260 }, (_, i) => ({ x: Math.random(), y: Math.random(), z: i < 170 ? 0.25 + Math.random() * 0.4 : 0.7 + Math.random() * 0.8, p: Math.random() * TAU, back: i < 170 }));
function snow(back, dt) {
  for (const f of flakes) {
    if (f.back !== back) continue;
    f.y += dt * f.z * 0.052;
    f.x += Math.sin(now * 0.5 + f.p) * dt * 0.007 * f.z;
    if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
    const s = f.z * L.H * 0.0095;
    ctx.globalAlpha = back ? 0.4 : 0.6;
    ctx.drawImage(FLAKE, f.x * L.W, f.y * L.H, s, s);
  }
  ctx.globalAlpha = 1;
}

function star() {
  const x = L.cx, y = L.top - L.h * 0.002, R = L.h * 0.058;
  ctx.globalCompositeOperation = 'lighter';
  glow(GLOW[0], x, y, R * (9 + Math.sin(now * 1.3) * 0.7), 0.5);
  ctx.globalAlpha = 1;
  const ray = ctx.createRadialGradient(x, y, R * 0.4, x, y, R * 3.8);
  ray.addColorStop(0, 'rgba(255,217,140,.34)'); ray.addColorStop(1, 'rgba(255,190,100,0)');
  ctx.fillStyle = ray;
  for (let i = 0; i < 10; i++) {
    const a = now * 0.06 + (i * TAU) / 10, w = i % 2 ? 0.05 : 0.09;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a - w) * R * 4, y + Math.sin(a - w) * R * 4);
    ctx.lineTo(x + Math.cos(a + w) * R * 4, y + Math.sin(a + w) * R * 4); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const pt = (i) => { const a = -Math.PI / 2 + (i * Math.PI) / 8; const r = i % 2 ? R * 0.36 : i % 4 ? R * 0.62 : R * 1.12; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; };
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 ? '#c08a3a' : '#ffe9b4';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(...pt(i)); ctx.lineTo(...pt(i + 1)); ctx.closePath(); ctx.fill();
  }
}

function garland() {
  ctx.globalCompositeOperation = 'lighter';
  const u = L.h / 860;
  for (const b of lamps) {
    let k = 0.62 + 0.38 * Math.sin(now * b.speed + b.phase);
    for (const w of waves) {
      const dist = Math.hypot(b.x - w.x, b.y - w.y) - (now - w.t0) * L.h * 0.75;
      k += 1.5 * Math.exp(-((dist / (L.h * 0.09)) ** 2)) * (1 - (now - w.t0) / 2);
    }
    glow(GLOW[b.tone], b.x, b.y, u * b.size * (40 + 17 * k), clamp(0.35 + 0.6 * k));
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawFlight(f, p) {
  if (p.rays > 0) {
    ctx.globalCompositeOperation = 'lighter';
    glow(GLOW[0], p.x, p.y, p.d * 3.2, 0.75 * p.rays);
    const beam = ctx.createRadialGradient(p.x, p.y, p.d * 0.45, p.x, p.y, p.d * 1.15);
    beam.addColorStop(0, 'rgba(255,207,125,.5)'); beam.addColorStop(1, 'rgba(255,190,100,0)');
    ctx.fillStyle = beam;
    for (let i = 0; i < 14; i++) {
      const a = now * 0.25 + (i * TAU) / 14, r = p.d * 1.2;
      ctx.globalAlpha = p.rays;
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a - 0.07) * r, p.y + Math.sin(a - 0.07) * r);
      ctx.lineTo(p.x + Math.cos(a + 0.07) * r, p.y + Math.sin(a + 0.07) * r); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.globalCompositeOperation = 'lighter';
    glow(GLOW[0], p.x, p.y, p.d * 2.7, 0.55);
    ctx.globalCompositeOperation = 'source-over';
  }
  drawBall(f.sprite, p.x, p.y, p.d, p.rot, 1, false);
}

let now = 0;
let last = 0;
let slow = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, ms / 1000 - last);
  if (dt <= 0) return;
  last = ms / 1000;
  now += dt;
  // Если кадры долго тяжёлые, один-два раза снижаем чёткость вместо рывков.
  slow = dt > 0.03 ? slow + 1 : Math.max(0, slow - 1);
  if (slow > 150 && cap > 1300 && !flights.length) { cap = Math.round(Math.min(cap, innerWidth * scale) * 0.72); slow = 0; resize(); }

  launch();
  toySize = mix(toySize, wantedSize(), 1 - Math.exp(-dt * 1.6));
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(room, 0, 0, L.W, L.H);
  ctx.globalCompositeOperation = 'lighter';
  glow(GLOW[0], L.cx, L.top + L.h * 0.62, L.h * 1.9, 0.13 + 0.02 * Math.sin(now * 1.7) + 0.012 * Math.sin(now * 5.3));
  ctx.globalCompositeOperation = 'source-over';
  snow(true, dt);

  const poses = [];
  for (let i = flights.length - 1; i >= 0; i--) {
    const f = flights[i];
    const p = flightPose(f);
    if (p) {
      poses.push([f, p]);
      if (p.trail) spark(p.x, p.y, 38, 3, p.d * 0.4);
      continue;
    }
    flights.splice(i, 1);
    hangNow(f.token, f.slot, f.sprite, 0.42).born = -9;
    const s = places[f.slot];
    waves.push({ x: s.x, y: s.y, t0: now });
    spark(s.x, s.y, 230, 46);
  }
  for (const [f, p] of poses) if (!p.front) drawFlight(f, p);
  ctx.globalAlpha = 1;
  ctx.drawImage(tree, 0, 0, L.W, L.H);
  while (waves.length && now - waves[0].t0 > 2) waves.shift();
  garland();

  const hung = [...toys.values()].sort((a, b) => places[a.slot].y - places[b.slot].y);
  for (const t of hung) {
    const s = places[t.slot];
    const age = now - t.kickAt;
    const swing = Math.sin(now * 0.9 + t.phase) * 0.028 + t.kick * Math.exp(-age * 1.15) * Math.cos(age * 5.2);
    const grow = clamp((now - t.born) / 0.7);
    drawBall(t.sprite, s.x, s.y, toySize * (grow < 1 ? Math.max(0.01, outBack(grow)) : 1), calm ? 0 : swing, clamp(grow * 2));
  }
  for (let i = leaving.length - 1; i >= 0; i--) {
    const t = leaving[i];
    const k = (now - t.left) / 0.9;
    if (k >= 1) { leaving.splice(i, 1); continue; }
    const s = places[t.slot];
    if (Math.random() < 0.6) spark(s.x, s.y, 50, 1, toySize);
    drawBall(t.sprite, s.x, s.y - k * k * toySize * 0.6, toySize * (1 - 0.35 * k), 0, 1 - k, false);
  }
  star();
  for (const [f, p] of poses) if (p.front) drawFlight(f, p);

  ctx.globalCompositeOperation = 'lighter';
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life += dt;
    if (s.life > s.max) { sparks[i] = sparks.at(-1); sparks.pop(); continue; }
    s.vy += 60 * dt;
    s.vx *= 1 - 1.4 * dt; s.vy *= 1 - 1.1 * dt;
    s.x += s.vx * dt; s.y += s.vy * dt;
    glow(GLOW[2], s.x, s.y, s.size * 1.7, (1 - s.life / s.max) * (0.6 + 0.4 * Math.sin(s.life * 30)));
  }
  ctx.globalCompositeOperation = 'source-over';
  snow(false, dt);
}

// ---------- занавес ----------
function edge(open, right) {
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const v = i / 20;
    // подхвачен шнуром на 62% высоты
    const tied = 1 - 0.56 * Math.exp(-(((v - 0.62) / 0.24) ** 2)) - 0.13 * smooth((v - 0.5) / 0.4);
    const x = (open ? tied : 1) * 100;
    pts.push(`${right ? 100 - x : x}% ${v * 100}%`);
  }
  const wall = right ? 100 : 0;
  return `polygon(${wall}% 0%, ${pts.join(', ')}, ${wall}% 100%)`;
}
function openCurtain() {
  document.body.classList.add('ready');
  for (const [id, right] of [['curtainL', false], ['curtainR', true]]) {
    $(id).animate(
      [{ transform: 'scaleX(1)', clipPath: edge(false, right) }, { transform: `scaleX(${L.wide ? 0.2 : 0.12})`, clipPath: edge(true, right) }],
      { duration: calm ? 1 : 3400, delay: calm ? 0 : 500, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'both' },
    );
  }
}

// ---------- связь ----------
const word = (n) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'игрушка от гостей' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'игрушки от гостей' : 'игрушек от гостей'; };
function total(n) {
  document.querySelector('.count').classList.toggle('none', n === 0);
  if (n === 0) $('countWord').textContent = 'Ёлка ждёт первую игрушку';
  if ($('count').textContent === String(n)) return;
  $('count').textContent = n;
  if (n) $('countWord').textContent = word(n);
  const box = document.querySelector('.count');
  box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
}
let retry = 0;
let beat;
function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/screen`);
  ws.onopen = () => { retry = 0; $('offline').hidden = true; };
  // Сообщения обрабатываем строго по порядку: загрузка картинок не должна их переставить.
  let chain = Promise.resolve();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'remove') drop(m.token); chain = chain.then(() => handle(m)).catch(console.error); };
  ws.onclose = () => {
    clearTimeout(beat);
    beat = setTimeout(() => { $('offline').hidden = false; }, 2500);
    setTimeout(connect, Math.min(6000, 400 * 2 ** retry++) + Math.random() * 300);
  };
  ws.addEventListener('open', () => clearTimeout(beat));
}
async function handle(m) {
  total(m.total);
  if (m.type === 'hang') return arrive(m);
  if (m.type !== 'snapshot') return;
  const keep = new Map(m.toys.map((t) => [t.token, t.slot]));
  for (const t of [...toys.values(), ...queue, ...flights]) if (keep.get(t.token) !== t.slot) drop(t.token);
  const known = new Set([...toys.keys(), ...queue.map((q) => q.token), ...flights.map((f) => f.token)]);
  await Promise.all(m.toys.filter((t) => !known.has(t.token)).map(async ({ token, shape, slot }) => {
    gone.delete(token);
    try { const s = await load(token, shape); if (!gone.has(token)) hangNow(token, slot, s); } catch { /* уже снята */ }
  }));
}

// ---------- старт ----------
let idle;
addEventListener('pointermove', () => { document.body.classList.add('awake'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.remove('awake'), 2500); });
addEventListener('dblclick', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()));
const stayAwake = () => navigator.wakeLock?.request('screen').catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });
stayAwake();

resize();
connect();
requestAnimationFrame((t) => { last = t / 1000; frame(t + 16); });
document.fonts.ready.then(openCurtain);
