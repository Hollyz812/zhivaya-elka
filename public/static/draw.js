import { SHAPES, shapeById, drawFill, drawLines, drawEdge } from './shapes.js';

const $ = (id) => document.getElementById(id);
const COLORS = [['Слоновая кость', '#fff6e0'], ['Золото с блёстками', 'glitter'], ['Красный', '#e0263f'], ['Оранжевый', '#f58a2c'], ['Жёлтый', '#ffd84d'], ['Зелёный', '#2fa866'], ['Голубой', '#62c6ee'], ['Синий', '#2f4fc4'], ['Розовый', '#f58fb8'], ['Чёрный', '#1b1013']];
const BASES = [['Красный', '#b3202f'], ['Изумрудный', '#176048'], ['Ночной синий', '#22346f'], ['Кремовый', '#f8eed8'], ['Золотой', '#dfb04e']];
const N = 1024;
const OUT = 512;
const DRAFT = 'elka-draft-2';

const pad = $('pad');
const view = pad.getContext('2d');
const layer = Object.assign(document.createElement('canvas'), { width: N, height: N });
const ink = layer.getContext('2d');
const make = (w = N) => Object.assign(document.createElement('canvas'), { width: w, height: w });
const under = make();   // заготовка или «бумага» под свободным рисунком
const over = make();    // линии поверх рисунка
const edge = make();    // золотая кромка
const art = make();
const actx = art.getContext('2d');

let strokes = [];
let color = COLORS[0][1];
let size = 34;
let shape = SHAPES[0];
let base = shape.main;
let erasing = false;
let mirror = false;
let current = null;
let busy = false;
let readyAt = 0;
let submitId = null;

// ---------- рисование ----------
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Рисует кусок штриха от точки i-1 до i; одинаково при живом рисовании и при перерисовке.
function segment(s, i) {
  const [x1, y1] = s.pts[i];
  const [x0, y0] = s.pts[Math.max(0, i - 1)];
  const copies = s.mirror ? 6 : 1;
  const dots = [];
  if (s.color === 'glitter') {
    const n = Math.max(3, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * s.size / 45));
    for (let k = 0; k < n; k++) {
      const u = s.rng(), a = s.rng() * 6.283, r = Math.sqrt(s.rng()) * s.size / 2;
      dots.push([x0 + (x1 - x0) * u + Math.cos(a) * r, y0 + (y1 - y0) * u + Math.sin(a) * r, 2 + s.rng() * 4.5, s.rng()]);
    }
  }
  for (let c = 0; c < copies; c++) {
    ink.save();
    ink.translate(N / 2, N / 2);
    ink.rotate((c * Math.PI) / 3);
    ink.translate(-N / 2, -N / 2);
    ink.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ink.strokeStyle = s.color === 'glitter' ? '#c9973f' : s.color;
    ink.lineWidth = s.size;
    ink.lineCap = ink.lineJoin = 'round';
    ink.beginPath();
    ink.moveTo(x0, y0);
    ink.lineTo(x1, y1 + (x0 === x1 && y0 === y1 ? 0.01 : 0));
    ink.stroke();
    for (const [x, y, r, tone] of dots) {
      ink.fillStyle = tone > 0.72 ? '#fffbe2' : tone > 0.35 ? '#ffe08a' : '#94641f';
      ink.fillRect(x - r / 2, y - r / 2, r, r);
    }
    ink.restore();
  }
}

// Заготовка: рисунок ложится только внутрь контура, линии остаются видны.
function prepare() {
  for (const c of [under, over, edge]) c.getContext('2d').clearRect(0, 0, N, N);
  if (shape.id === 'free') return cutPaper();
  drawFill(under.getContext('2d'), N, shape, base);
  drawLines(over.getContext('2d'), N, shape);
  drawEdge(edge.getContext('2d'), N, shape);
}

// Свободный рисунок: вырезаем под ним «бумажную» фигуру с полями и залитыми контурами,
// чтобы тонкие линии читались на ёлке издалека.
const M = 512;
const small = make(M);
const sctx = small.getContext('2d');
const cut = make(M);
const cctx = cut.getContext('2d', { willReadFrequently: true });
function cutPaper() {
  sctx.clearRect(0, 0, M, M);
  sctx.drawImage(layer, 0, 0, M, M);
  cctx.clearRect(0, 0, M, M);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    cctx.drawImage(small, Math.cos(a) * 12, Math.sin(a) * 12);
  }
  const img = cctx.getImageData(0, 0, M, M);
  const d = img.data;
  const outside = new Uint8Array(M * M);
  const stack = [];
  const visit = (x, y) => {
    const p = y * M + x;
    if (x < 0 || y < 0 || x >= M || y >= M || outside[p] || d[p * 4 + 3] > 90) return;
    outside[p] = 1;
    stack.push(p);
  };
  for (let i = 0; i < M; i++) { visit(i, 0); visit(i, M - 1); visit(0, i); visit(M - 1, i); }
  while (stack.length) {
    const p = stack.pop(), x = p % M, y = (p / M) | 0;
    visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1);
  }
  const rgb = [1, 3, 5].map((k) => parseInt(base.slice(k, k + 2), 16));
  for (let p = 0; p < M * M; p++) {
    d[p * 4] = rgb[0]; d[p * 4 + 1] = rgb[1]; d[p * 4 + 2] = rgb[2];
    // среднее по соседям 3×3 сглаживает край
    const x = p % M;
    let out = 0;
    if (x > 0 && x < M - 1 && p > M && p < M * (M - 1)) {
      for (const q of [p - M - 1, p - M, p - M + 1, p - 1, p, p + 1, p + M - 1, p + M, p + M + 1]) out += outside[q];
    } else out = outside[p] * 9;
    d[p * 4 + 3] = 255 - (out * 255) / 9;
  }
  cctx.putImageData(img, 0, 0);
  const u = under.getContext('2d');
  u.clearRect(0, 0, N, N);
  u.imageSmoothingQuality = 'high';
  u.drawImage(cut, 0, 0, N, N);
}

function compose() {
  actx.globalCompositeOperation = 'source-over';
  actx.clearRect(0, 0, N, N);
  actx.drawImage(under, 0, 0);
  if (shape.id !== 'free') actx.globalCompositeOperation = 'source-atop';
  actx.drawImage(layer, 0, 0);
  actx.globalCompositeOperation = 'source-over';
  actx.drawImage(over, 0, 0);
  actx.globalCompositeOperation = 'destination-over';
  actx.drawImage(edge, 0, 0);
}
let queued = false;
function paint() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    compose();
    view.clearRect(0, 0, N, N);
    view.drawImage(art, 0, 0);
  });
}

function replay() {
  ink.clearRect(0, 0, N, N);
  for (const s of strokes) {
    s.rng = seeded(s.seed);
    for (let i = 0; i < s.pts.length; i++) segment(s, i);
  }
  prepare();
  paint();
}

const hasDrawing = () => strokes.some((s) => !s.erase);

function changed() {
  submitId = null;
  try { localStorage.setItem(DRAFT, JSON.stringify({ shape: shape.id, base, strokes: strokes.map(({ rng, ...s }) => s) })); } catch { /* память полна: черновик не критичен */ }
  refresh();
}

function point(e) {
  const r = pad.getBoundingClientRect();
  return [Math.round(((e.clientX - r.left) / r.width) * N), Math.round(((e.clientY - r.top) / r.height) * N)];
}

pad.addEventListener('pointerdown', (e) => {
  if (current || busy || e.button > 0) return;
  e.preventDefault();
  try { pad.setPointerCapture(e.pointerId); } catch { /* палец уже отпущен */ }
  const seed = (Math.random() * 2 ** 31) | 0;
  current = { color, size, erase: erasing, mirror, seed, rng: seeded(seed), pts: [point(e)], pointer: e.pointerId };
  segment(current, 0);
  paint();
  $('toy').classList.add('used');
});
pad.addEventListener('pointermove', (e) => {
  if (!current || e.pointerId !== current.pointer) return;
  const events = e.getCoalescedEvents?.() ?? [];
  for (const ev of events.length ? events : [e]) {
    const p = point(ev);
    const last = current.pts.at(-1);
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 3) continue;
    current.pts.push(p);
    segment(current, current.pts.length - 1);
  }
  paint();
});
const lift = (e) => {
  if (!current || e.pointerId !== current.pointer) return;
  delete current.pointer;
  strokes.push(current);
  current = null;
  if (shape.id === 'free') { cutPaper(); paint(); }
  changed();
};
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);
pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

// ---------- инструменты ----------
function swatches(box, list, pick) {
  for (const [name, value] of list) {
    const b = document.createElement('button');
    b.ariaLabel = name;
    b.dataset.value = value;
    b.classList.toggle('glitter', value === 'glitter');
    b.innerHTML = '<i></i>';
    b.style.setProperty('--c', value);
    b.onclick = () => { pick(value); refresh(); };
    box.append(b);
  }
}
swatches($('colors'), COLORS, (v) => { color = v; erasing = false; });
swatches($('bases'), BASES, (v) => { base = v; prepare(); paint(); changed(); });
for (const b of $('sizes').children) b.onclick = () => { size = +b.dataset.size; refresh(); };
$('eraser').onclick = () => { erasing = !erasing; refresh(); };
$('mirror').onclick = () => { mirror = !mirror; refresh(); };
$('undo').onclick = () => { if (!current) { strokes.pop(); replay(); changed(); } };

let clearArmed = 0;
$('clear').onclick = () => {
  if (current) return;
  clearTimeout(clearArmed);
  if ($('clear').textContent === 'Очистить') {
    $('clear').textContent = 'Точно?';
    clearArmed = setTimeout(() => { $('clear').textContent = 'Очистить'; }, 2500);
    return;
  }
  $('clear').textContent = 'Очистить';
  strokes = [];
  replay();
  changed();
};

function refresh() {
  const press = (el, on) => el.setAttribute('aria-pressed', on);
  for (const b of $('colors').children) press(b, !erasing && b.dataset.value === color);
  for (const b of $('bases').children) press(b, b.dataset.value === base);
  for (const b of $('sizes').children) press(b, +b.dataset.size === size);
  press($('eraser'), erasing);
  press($('mirror'), mirror);
  $('undo').disabled = $('clear').disabled = !strokes.length;
  $('toy').classList.toggle('used', !!strokes.length || !!current);
  tick();
}

// ---------- отправка ----------
const secondsLeft = () => Math.max(0, Math.ceil((readyAt - performance.now()) / 1000));
const waitFor = (ms) => { readyAt = performance.now() + ms; };

function tick() {
  const left = secondsLeft();
  $('send').disabled = busy || left > 0 || !hasDrawing();
  $('send').textContent = busy ? 'Отправляем…' : left ? `Отправить можно через ${left} с` : 'Отправить на ёлку';
  $('wait').textContent = left ? `Следующую можно отправить через ${left} с` : 'Можно отправлять следующую';
}
setInterval(tick, 500);

async function exportPng() {
  const c = Object.assign(document.createElement('canvas'), { width: OUT, height: OUT });
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  compose();
  ctx.drawImage(art, 0, 0, OUT, OUT);
  const blob = () => new Promise((r) => c.toBlob(r, 'image/png'));
  let png = await blob();
  // Очень много блёсток плохо сжимаются: слегка огрубляем оттенки, глазу не видно.
  for (let step = 16; png.size > 390 * 1024 && step <= 64; step *= 2) {
    const img = ctx.getImageData(0, 0, OUT, OUT);
    for (let i = 0; i < img.data.length; i++) if (i % 4 < 3) img.data[i] = Math.min(255, Math.round(img.data[i] / step) * step);
    ctx.putImageData(img, 0, 0);
    png = await blob();
  }
  return png;
}

const ERRORS = {
  full: 'Очень много рисунков на проверке. Попробуй через минуту, твой рисунок сохранён.',
  device: 'Обнови страницу и отправь ещё раз. Рисунок сохранится. Если не поможет, включи cookie.',
  too_big: 'Рисунок получился слишком тяжёлым. Убери часть блёсток.',
  empty: 'Рисунок пустой. Нарисуй что-нибудь и отправь ещё раз.',
  not_png: 'Не получилось прочитать рисунок. Попробуй ещё раз.',
};

$('send').onclick = async () => {
  if (busy || current || !hasDrawing()) return;
  busy = true;
  $('msg').textContent = '';
  tick();
  try {
    // Один номер на рисунок: повтор после обрыва связи не создаст дубль.
    submitId ??= uuid();
    const body = await exportPng();
    const res = await fetch('/api/toys', { method: 'POST', body, headers: { 'Content-Type': 'image/png', 'X-Submit-Id': submitId, 'X-Toy-Shape': shape.id }, signal: timeout(25000) });
    const data = await res.json().catch(() => ({}));
    if (data.cooldownLeft) waitFor(data.cooldownLeft);
    if (res.ok) sent();
    else if (res.status === 429) $('msg').textContent = 'Чуть-чуть подожди: одна игрушка раз в 30 секунд.';
    else $('msg').textContent = ERRORS[data.error] ?? 'Сервер не ответил. Рисунок сохранён, попробуй ещё раз.';
  } catch {
    $('msg').textContent = 'Нет связи. Рисунок сохранён, попробуй ещё раз.';
  } finally {
    busy = false;
    tick();
  }
};

function timeout(ms) {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
}

function sent() {
  try { localStorage.removeItem(DRAFT); } catch { /* недоступно */ }
  document.body.classList.add('sent');
  $('tools').hidden = true;
  $('done').hidden = false;
  $('doneTitle').focus({ preventScroll: true });
  navigator.vibrate?.(30);
}
$('again').onclick = () => {
  document.body.classList.remove('sent');
  $('tools').hidden = false;
  $('done').hidden = true;
  strokes = [];
  submitId = null;
  choose();
};

// ---------- выбор игрушки ----------
function choose() {
  $('studio').hidden = true;
  $('pick').hidden = false;
  scrollTo(0, 0);
}
function openStudio(next, keepBase = false) {
  shape = next;
  if (!keepBase) base = shape.main;
  if (shape.id === 'free' && color === COLORS[0][1]) color = COLORS[2][1]; // белым по светлой бумаге не видно
  submitId = null;
  $('pick').hidden = true;
  $('studio').hidden = false;
  $('toy').className = `toy ${shape.id}`;
  $('shapeName').textContent = shape.name;
  $('tip').textContent = shape.id === 'free' ? 'Мы вырежем рисунок по контуру' : ['soldier', 'snowman', 'ginger'].includes(shape.id) ? 'Нарисуй лицо и укрась' : 'Укрась как хочешь';
  replay();
  refresh();
}
$('back').onclick = () => { if (!busy && !current) choose(); };
for (const s of SHAPES) {
  const b = document.createElement('button');
  b.className = s.id;
  const c = make(240);
  const g = c.getContext('2d');
  if (s.id === 'free') {
    c.width = 420;
    c.height = 210;
    g.setTransform(0.94, 0, 0, 0.94, 8, 6);
    g.lineCap = g.lineJoin = 'round';
    for (const [col, w, d] of [['#f8eed8', 46, 1], ['#e0263f', 13, 0], ['#2fa866', 13, 0], ['#dfa02f', 13, 0]]) {
      g.strokeStyle = col; g.lineWidth = w;
      const lines = ['M60 150C10 90 60 40 95 90C130 40 180 90 130 150L95 185Z', 'M190 170C200 60 235 60 240 130S275 190 290 70', 'M350 60V180M298 90L402 150M402 90L298 150'];
      (d ? lines : [lines[['#e0263f', '#2fa866', '#dfa02f'].indexOf(col)]]).forEach((l) => g.stroke(new Path2D(l)));
    }
  } else { g.translate(6, 6); drawEdge(g, 228, s); drawFill(g, 228, s, s.main); drawLines(g, 228, s); }
  if (s.id === 'ball') {
    const hi = g.createRadialGradient(76, 62, 0, 76, 62, 42);
    hi.addColorStop(0, 'rgba(255,255,255,.6)'); hi.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hi; g.fillRect(20, 10, 120, 110);
  }
  b.append(c, s.name);
  b.onclick = () => openStudio(s);
  $('shapes').append(b);
}

// ---------- старт ----------
document.querySelector('.snow').innerHTML = Array.from({ length: 22 }, () => {
  const r = Math.random;
  return `<i style="--x:${r() * 100}%;--z:${2 + r() * 4}px;--o:${0.15 + r() * 0.4};--t:${9 + r() * 12}s;--d:${-r() * 20}s;--w:${r() * 80 - 40}px"></i>`;
}).join('');
let draft = null;
try { draft = JSON.parse(localStorage.getItem(DRAFT)); } catch { /* черновика нет */ }
if (draft?.strokes?.length) {
  ({ base, strokes } = draft);
  openStudio(shapeById(draft.shape), true);
} else choose();
fetch('/api/me').then((r) => r.json()).then((d) => { waitFor(d.cooldownLeft); tick(); }).catch(() => {});
