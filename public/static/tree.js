// Геометрия и заранее нарисованные слои: зал, ёлка, занавес, спрайты.
export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const TAU = Math.PI * 2;
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.ceil(w), height: Math.ceil(h) });

export function layout(W, H) {
  const wide = W / H > 1.3;
  const top = H * (wide ? 0.115 : 0.2);
  const base = H * (wide ? 0.885 : 0.76);
  const h = base - top;
  const half = Math.min(h * 0.53, W * (wide ? 0.27 : 0.42));
  const radius = (t) => half * Math.pow(Math.max(0, t), 0.9) * (0.9 + 0.12 * ((t * 7) % 1));
  return { W, H, wide, cx: W / 2, top, base, h, half, radius };
}

// Места для игрушек: каждое следующее как можно дальше от занятых,
// поэтому ёлка выглядит наряженной ровно и при 5, и при 100 игрушках.
export function slots(L, count = 100) {
  const r = rng(77);
  const pool = [];
  while (pool.length < 2600) {
    const t = 0.17 + r() * 0.76;
    const x = r() * 2 - 1;
    if (r() > Math.pow(t, 0.9)) continue;
    const reach = Math.max(0, L.radius(t) * 0.93 - L.h * 0.042);
    pool.push({ x: L.cx + x * reach, y: L.top + t * L.h + (1 - x * x) * L.half * t * 0.06 - L.h * 0.02, d: Infinity });
  }
  const out = [];
  let next = pool.reduce((a, b) => (Math.hypot(b.x - L.cx, b.y - L.top - L.h * 0.55) < Math.hypot(a.x - L.cx, a.y - L.top - L.h * 0.55) ? b : a));
  while (out.length < count) {
    out.push({ x: next.x, y: next.y });
    let best = pool[0];
    for (const p of pool) {
      p.d = Math.min(p.d, Math.hypot(p.x - next.x, p.y - next.y));
      if (p.d > best.d) best = p;
    }
    next = best;
  }
  return out;
}

export function bulbs(L) {
  const r = rng(5);
  const list = [];
  const turns = 8.5;
  const gap = L.h * 0.031;
  let walked = 0;
  let prev = null;
  for (let i = 0; i <= 6000; i++) {
    const t = 0.05 + 0.93 * Math.sqrt(i / 6000);
    const a = Math.pow(t, 0.92) * turns * TAU;
    const R = L.radius(t) * 0.97;
    const p = { x: L.cx + Math.cos(a) * R, y: L.top + t * L.h + Math.sin(a) * R * 0.2, front: Math.sin(a) > -0.12, gap: true };
    if (prev) walked += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
    if (walked < gap || !p.front) continue;
    walked = 0;
    const c = r();
    list.push({ x: p.x, y: p.y + (r() - 0.5) * 5, tone: c < 0.72 ? 0 : c < 0.88 ? 1 : 2, phase: r() * TAU, speed: 0.6 + r() * 1.5, size: 0.8 + r() * 0.5, a });
  }
  return list;
}

export function paintTree(L, scale) {
  const c = canvas(L.W * scale, L.H * scale);
  const g = c.getContext('2d');
  g.scale(scale, scale);
  g.lineCap = 'round';
  const r = rng(2026);
  const u = L.h / 860;

  // ствол
  const trunk = g.createLinearGradient(L.cx - 34 * u, 0, L.cx + 34 * u, 0);
  trunk.addColorStop(0, '#170b06'); trunk.addColorStop(0.45, '#4d2b17'); trunk.addColorStop(1, '#140905');
  g.fillStyle = trunk;
  g.fillRect(L.cx - 30 * u, L.base - 60 * u, 60 * u, 100 * u);

  const levels = 50;
  for (let i = 0; i < levels; i++) {
    const t = 1 - (i / (levels - 1)) * 0.975;
    const y = L.top + t * L.h;
    const R = L.radius(t);
    const n = Math.round(9 + 30 * t);
    const branches = Array.from({ length: n }, (_, k) => ((k + r() * 0.9) / n) * TAU).sort((a, b) => Math.sin(a) - Math.sin(b));
    for (const a of branches) {
      const depth = Math.sin(a);
      const reach = R * (0.86 + r() * 0.2);
      const x0 = L.cx, y0 = y - R * 0.3 - 6 * u;
      const x2 = L.cx + Math.cos(a) * reach, y2 = y + depth * R * 0.2;
      const x1 = (x0 + x2) / 2, y1 = (y0 + y2) / 2 + reach * 0.07;
      const len = Math.hypot(x2 - x0, y2 - y0);
      if (len < 3) continue;
      const lit = (depth + 1) / 2;
      const steps = Math.max(6, Math.round(len / (3.1 * u)));
      const tones = [new Path2D(), new Path2D(), new Path2D()];
      for (let s = 1; s <= steps; s++) {
        const q = s / steps;
        if (q < 0.18) continue;
        const px = (1 - q) ** 2 * x0 + 2 * (1 - q) * q * x1 + q * q * x2;
        const py = (1 - q) ** 2 * y0 + 2 * (1 - q) * q * y1 + q * q * y2;
        const dir = Math.atan2(2 * (1 - q) * (y1 - y0) + 2 * q * (y2 - y1), 2 * (1 - q) * (x1 - x0) + 2 * q * (x2 - x1));
        const nl = (17 + r() * 11) * u * (1 - 0.45 * q) * (0.55 + 0.45 * t);
        for (const side of [-1, 1]) {
          const an = dir + side * (0.45 + r() * 0.55);
          const ex = px + Math.cos(an) * nl, ey = py + Math.sin(an) * nl + 4 * u;
          const p = tones[side < 0 ? (r() < 0.55 ? 2 : 1) : (r() < 0.6 ? 0 : 1)];
          p.moveTo(px, py);
          p.quadraticCurveTo((px + ex) / 2, (py + ey) / 2 - 2 * u, ex, ey);
        }
      }
      const warm = 1 - Math.min(1, Math.abs(x2 - L.cx) / L.half);
      const light = 4 + lit * 11 + warm * 3;
      g.lineWidth = 1.5 * u;
      g.strokeStyle = `hsl(158 42% ${light * 0.55}%)`; g.stroke(tones[0]);
      g.strokeStyle = `hsl(153 38% ${light}%)`; g.stroke(tones[1]);
      g.lineWidth = 1.15 * u;
      g.strokeStyle = `hsl(${140 - warm * 18} 32% ${light * 1.65}%)`; g.stroke(tones[2]);
      // иней на кончиках
      if (depth > -0.2 && r() < 0.6) {
        g.strokeStyle = `rgba(232,236,214,${0.1 + lit * 0.2})`;
        g.lineWidth = 1.3 * u;
        g.beginPath();
        for (let k = 0; k < 9; k++) {
          const an = Math.atan2(y2 - y1, x2 - x1) + (r() - 0.5) * 2;
          const bx = x2 - (x2 - x1) * r() * 0.22, by = y2 - (y2 - y1) * r() * 0.22 - 2 * u;
          g.moveTo(bx, by); g.lineTo(bx + Math.cos(an) * 9 * u, by + Math.sin(an) * 7 * u);
        }
        g.stroke();
      }
    }
  }
  // объём: тёплый свет в середине, тени к краям и книзу
  g.globalCompositeOperation = 'source-atop';
  const side = g.createLinearGradient(L.cx - L.half, 0, L.cx + L.half, 0);
  side.addColorStop(0, 'rgba(6,2,4,.55)'); side.addColorStop(0.36, 'rgba(6,2,4,0)'); side.addColorStop(0.62, 'rgba(6,2,4,0)'); side.addColorStop(1, 'rgba(6,2,4,.62)');
  g.fillStyle = side; g.fillRect(0, 0, L.W, L.H);
  const glow = g.createRadialGradient(L.cx, L.top + L.h * 0.6, 0, L.cx, L.top + L.h * 0.6, L.h * 0.55);
  glow.addColorStop(0, 'rgba(255,176,84,.17)'); glow.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = glow; g.fillRect(0, 0, L.W, L.H);
  g.globalCompositeOperation = 'source-over';

  gifts(g, L, u);
  return c;
}

function gifts(g, L, u) {
  const box = (x, y, w, h, main, dark, ribbon) => {
    x = L.cx + x * u; y = L.base + y * u; w *= u; h *= u;
    const k = w * 0.16;
    g.fillStyle = 'rgba(0,0,0,.45)';
    g.beginPath(); g.ellipse(x + w / 2, y + 2 * u, w * 0.64, 11 * u, 0, 0, TAU); g.fill();
    const f = g.createLinearGradient(x, y - h, x + w, y);
    f.addColorStop(0, main); f.addColorStop(1, dark);
    g.fillStyle = f; g.fillRect(x, y - h, w, h);
    g.fillStyle = main;
    g.beginPath(); g.moveTo(x - 3 * u, y - h); g.lineTo(x + k, y - h - k); g.lineTo(x + w - k, y - h - k); g.lineTo(x + w + 3 * u, y - h); g.fill();
    g.fillStyle = 'rgba(255,225,170,.16)'; g.fill();
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, y - h, w, 5 * u);
    g.fillStyle = ribbon;
    g.fillRect(x + w * 0.43, y - h, w * 0.14, h);
    g.beginPath(); g.moveTo(x + w * 0.43, y - h); g.lineTo(x + w * 0.46, y - h - k); g.lineTo(x + w * 0.54, y - h - k); g.lineTo(x + w * 0.57, y - h); g.fill();
    g.strokeStyle = ribbon; g.lineWidth = Math.max(3, w * 0.05);
    const by = y - h - k * 0.7;
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(x + w / 2, by);
      g.bezierCurveTo(x + w / 2 + s * w * 0.34, by - w * 0.36, x + w / 2 + s * w * 0.42, by + w * 0.03, x + w / 2, by); g.stroke();
    }
  };
  const W = ['#8d2440', '#3c0d1c'], G = ['#d9b26c', '#7d5824'], E = ['#1f5c46', '#0b2a20'], I = ['#eadcbd', '#8f7a57'];
  box(-318, 26, 104, 78, ...E, '#d9b26c');
  box(214, 28, 112, 92, ...W, '#efd498');
  box(-222, 42, 132, 98, ...W, '#efd498');
  box(98, 44, 128, 74, ...I, '#8d2440');
  box(-98, 52, 92, 62, ...G, '#6b1830');
  box(6, 58, 78, 84, ...E, '#efd498');
  box(300, 46, 72, 50, ...G, '#6b1830');
  box(-372, 46, 72, 48, ...I, '#8d2440');
}

export function paintRoom(L, scale, treeLayer) {
  const { W, H, cx, base } = L;
  const c = canvas(W * scale, H * scale);
  const g = c.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = '#0d0605'; g.fillRect(0, 0, W, H);
  const warm = g.createRadialGradient(cx, H * 0.56, 0, cx, H * 0.56, Math.max(W * 0.55, H * 0.7));
  warm.addColorStop(0, '#70301c'); warm.addColorStop(0.32, '#431812'); warm.addColorStop(0.68, '#1d0a0b'); warm.addColorStop(1, 'rgba(10,4,4,0)');
  g.fillStyle = warm; g.fillRect(0, 0, W, H);

  // высокие окна бального зала, за ними зимняя ночь
  const r = rng(9);
  for (const px of L.wide ? [0.155, 0.335, 0.665, 0.845] : [0.18, 0.82]) {
    const w = H * 0.235, x = W * px - w / 2, y = H * 0.1, b = H * 0.75;
    const arch = new Path2D();
    arch.moveTo(x, b); arch.lineTo(x, y + w / 2); arch.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); arch.lineTo(x + w, b); arch.closePath();
    g.save(); g.clip(arch);
    const sky = g.createLinearGradient(0, y, 0, b);
    sky.addColorStop(0, '#0d1420'); sky.addColorStop(0.7, '#25222e'); sky.addColorStop(1, '#4a2b2a');
    g.fillStyle = sky; g.fillRect(x, y, w, b - y);
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(255,240,214,${0.08 + r() * 0.35})`; g.beginPath(); g.arc(x + r() * w, y + r() * (b - y), 0.5 + r() * 1.7, 0, TAU); g.fill(); }
    g.fillStyle = 'rgba(226,214,206,.24)'; g.beginPath(); g.ellipse(x + w / 2, b + 6, w * 0.62, H * 0.035, 0, 0, TAU); g.fill();
    g.restore();
    g.strokeStyle = 'rgba(196,144,78,.42)'; g.lineWidth = H * 0.0052; g.stroke(arch);
    g.lineWidth = H * 0.0022; g.beginPath();
    g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, b);
    for (const f of [0.28, 0.52, 0.76]) { g.moveTo(x, y + (b - y) * f); g.lineTo(x + w, y + (b - y) * f); }
    g.stroke();
  }
  const veil = g.createRadialGradient(cx, H * 0.5, H * 0.15, cx, H * 0.5, W * 0.6);
  veil.addColorStop(0, 'rgba(70,24,16,.72)'); veil.addColorStop(0.5, 'rgba(22,8,8,.6)'); veil.addColorStop(1, 'rgba(8,3,3,.72)');
  g.fillStyle = veil; g.fillRect(0, 0, W, H);

  // мягкие огни в глубине
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 54; i++) {
    const x = r() * W, y = H * (0.08 + r() * 0.68), s = H * (0.008 + r() * 0.026), a = 0.03 + r() * 0.075;
    const col = r() < 0.75 ? '255,186,96' : '206,62,82';
    const b = g.createRadialGradient(x, y, 0, x, y, s);
    b.addColorStop(0, `rgba(${col},${a})`); b.addColorStop(0.82, `rgba(${col},${a * 1.3})`); b.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = b; g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  g.globalCompositeOperation = 'source-over';

  // паркет
  const fy = H * (L.wide ? 0.83 : 0.72);
  const floor = g.createLinearGradient(0, fy, 0, H);
  floor.addColorStop(0, '#210d0a'); floor.addColorStop(1, '#0a0403');
  g.fillStyle = floor; g.fillRect(0, fy, W, H - fy);
  g.save(); g.beginPath(); g.rect(0, fy, W, H - fy); g.clip();
  g.strokeStyle = 'rgba(214,150,84,.075)'; g.lineWidth = 1.4;
  for (let i = -26; i <= 26; i++) { g.beginPath(); g.moveTo(cx + i * W * 0.032, fy); g.lineTo(cx + i * W * 0.1, H); g.stroke(); }
  for (let k = 1; k < 7; k++) { const y = fy + (H - fy) * (k / 7) ** 1.7; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.save(); g.translate(0, base * 2 + 30); g.scale(1, -1); g.globalAlpha = 0.22; g.filter = 'blur(5px)'; g.drawImage(treeLayer, 0, 0, W, H); g.restore();
  g.translate(cx, H * 0.93); g.scale(1, 0.2);
  const pool = g.createRadialGradient(0, 0, 0, 0, 0, W * 0.4);
  pool.addColorStop(0, 'rgba(255,170,84,.42)'); pool.addColorStop(0.5, 'rgba(190,80,40,.15)'); pool.addColorStop(1, 'rgba(120,40,20,0)');
  g.fillStyle = pool; g.fillRect(-W, -W, W * 2, W * 2);
  g.restore();
  return c;
}

export function paintCurtain(c, w, h, flip) {
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const r = rng(flip ? 31 : 12);
  let x = 0;
  while (x < w) {
    const f = w * (0.075 + r() * 0.05);
    const k = 0.75 + r() * 0.4;
    const s = g.createLinearGradient(x, 0, x + f, 0);
    const tone = (a) => `rgb(${[112, 22, 44].map((v) => Math.round(v * a * k)).join()})`;
    s.addColorStop(0, tone(0.13)); s.addColorStop(0.3, tone(0.62)); s.addColorStop(0.48, tone(1.18)); s.addColorStop(0.62, tone(0.72)); s.addColorStop(1, tone(0.11));
    g.fillStyle = s; g.fillRect(x, 0, f + 1, h);
    x += f;
  }
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(8,2,3,.72)'); v.addColorStop(0.28, 'rgba(8,2,3,.12)'); v.addColorStop(0.75, 'rgba(8,2,3,.1)'); v.addColorStop(1, 'rgba(8,2,3,.75)');
  g.fillStyle = v; g.fillRect(0, 0, w, h);
}

export function glowSprite(rgb, core = '255,250,232') {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const s = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  s.addColorStop(0, `rgba(${core},1)`); s.addColorStop(0.09, `rgba(${core},.95)`); s.addColorStop(0.17, `rgba(${rgb},.6)`); s.addColorStop(0.42, `rgba(${rgb},.16)`); s.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = s; g.fillRect(0, 0, 128, 128);
  return c;
}

export function softDot(rgb) {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const s = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  s.addColorStop(0, `rgba(${rgb},1)`); s.addColorStop(0.4, `rgba(${rgb},.7)`); s.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = s; g.fillRect(0, 0, 64, 64);
  return c;
}

/**
 * Плоский рисунок гостя -> игрушка с петелькой и светотенью.
 * hx, hy - точка подвеса, cy - центр по высоте; TOY.d - условный размер, от которого считается масштаб.
 */
export const TOY = { w: 360, h: 410, d: 320, ballY: 226 };
export const bakeToy = (img, shape) => (shape === 'ball' ? bakeBall(img) : bakeFigure(img));

function bakeFigure(img) {
  // границы видимой части и место, за которое вешать
  const n = 128;
  const probe = canvas(n, n);
  const pg = probe.getContext('2d', { willReadFrequently: true });
  pg.drawImage(img, 0, 0, n, n);
  const px = pg.getImageData(0, 0, n, n).data;
  let l = n, r = 0, t = n, b = 0, top = 0, tops = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (px[(y * n + x) * 4 + 3] < 60) continue;
    if (y < t) t = y;
    if (y <= t + 1) { top += x + 0.5; tops++; }
    l = Math.min(l, x); r = Math.max(r, x + 1); b = Math.max(b, y + 1);
  }
  if (r <= l) { l = t = 0; r = b = n; top = n / 2; tops = 1; }
  const f = img.width / n;
  const bw = (r - l) * f, bh = (b - t) * f;
  const k = Math.min(345 / bw, 375 / bh, 2.6);
  const pad = 14, ring = 46;
  const w = bw * k + pad * 2, h = bh * k + ring + pad;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, l * f, t * f, bw, bh, pad, ring, bw * k, bh * k);
  g.globalCompositeOperation = 'source-atop';
  const s = g.createLinearGradient(0, ring, w * 0.55, h);
  s.addColorStop(0, 'rgba(255,240,205,.2)'); s.addColorStop(0.4, 'rgba(255,220,160,0)'); s.addColorStop(1, 'rgba(24,4,10,.34)');
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-over';
  const hx = pad + (top / tops - l) * f * k;
  const gold = g.createLinearGradient(hx - 16, 0, hx + 16, 0);
  gold.addColorStop(0, '#94692a'); gold.addColorStop(0.4, '#fff0c0'); gold.addColorStop(1, '#94692a');
  g.strokeStyle = gold; g.lineWidth = 7;
  g.beginPath(); g.arc(hx, 20, 14, 0, TAU); g.moveTo(hx, 34); g.lineTo(hx, ring + 12); g.stroke();
  return { image: c, w, h, hx, hy: 6, cy: ring + (bh * k) / 2 };
}

function bakeBall(img) {
  const c = canvas(TOY.w, TOY.h);
  const g = c.getContext('2d');
  const x = TOY.w / 2, y = TOY.ballY, R = TOY.d / 2;
  const gold = g.createLinearGradient(x - 34, 0, x + 34, 0);
  gold.addColorStop(0, '#80581f'); gold.addColorStop(0.35, '#fff0c0'); gold.addColorStop(0.62, '#cf9f50'); gold.addColorStop(1, '#6d4a1b');
  g.strokeStyle = gold; g.lineWidth = 7;
  g.beginPath(); g.arc(x, 26, 16, 0, TAU); g.stroke();
  g.save();
  g.beginPath(); g.arc(x, y, R, 0, TAU); g.clip();
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, x - R, y - R, TOY.d, TOY.d);
  const shade = g.createRadialGradient(x - R * 0.3, y - R * 0.36, R * 0.45, x, y, R);
  shade.addColorStop(0, 'rgba(20,2,8,0)'); shade.addColorStop(0.72, 'rgba(20,2,8,.14)'); shade.addColorStop(1, 'rgba(16,2,6,.68)');
  g.fillStyle = shade; g.fillRect(0, 0, TOY.w, TOY.h);
  const rim = g.createRadialGradient(x - R * 0.12, y - R * 0.3, R * 0.92, x - R * 0.12, y - R * 0.3, R * 1.32);
  rim.addColorStop(0, 'rgba(255,190,104,0)'); rim.addColorStop(1, 'rgba(255,196,116,.55)');
  g.fillStyle = rim; g.fillRect(x - R, y - R, TOY.d, TOY.d);
  g.translate(x - R * 0.42, y - R * 0.55); g.rotate(-0.6); g.scale(1, 0.55);
  const hi = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.36);
  hi.addColorStop(0, 'rgba(255,255,255,.85)'); hi.addColorStop(0.45, 'rgba(255,255,255,.3)'); hi.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hi; g.fillRect(-R, -R, TOY.d, TOY.d);
  g.restore();
  g.fillStyle = gold;
  g.beginPath(); g.moveTo(x - 32, 46); g.quadraticCurveTo(x, 34, x + 32, 46); g.lineTo(x + 38, 80); g.quadraticCurveTo(x, 66, x - 38, 80); g.fill();
  g.strokeStyle = 'rgba(90,58,20,.55)'; g.lineWidth = 3; g.beginPath();
  for (const k of [-20, -7, 7, 20]) { g.moveTo(x + k, 44); g.lineTo(x + k * 1.15, 71); }
  g.stroke();
  return { image: c, w: TOY.w, h: TOY.h, hx: x, hy: 6, cy: y };
}
