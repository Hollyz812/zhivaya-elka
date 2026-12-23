// Наполняет ЛОКАЛЬНЫЙ сервер выдуманными рисунками, чтобы посмотреть дизайн.
// node scripts/demo.js <сколько> [--accept]   (ADMIN_PASSWORD и BASE_URL из окружения)
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { SHAPES, toSvg } from '../public/static/shapes.js';
const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Только для локального сервера');
const n = Number(process.argv[2] || 12);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const R = Math.random;
const P = ['#fff6e0', '#e0263f', '#f58a2c', '#ffd84d', '#2fa866', '#62c6ee', '#f58fb8', '#d9a94e'];
const line = (d, c, w) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const art = [
  () => { const c = pick(P); return Array.from({ length: 6 }, (_, i) => `<g transform="rotate(${i * 60} 256 256)">${line('M256 256V70M256 130l-40-34M256 130l40-34M256 185l-30-26M256 185l30-26', c, 15)}</g>`).join(''); },
  () => `<circle cx="256" cy="330" r="95" fill="#fff6e0"/><circle cx="256" cy="195" r="68" fill="#fff6e0"/><circle cx="234" cy="182" r="8"/><circle cx="280" cy="182" r="8"/>${line('M256 200l42 10-42 8', '#f58a2c', 9)}${line('M196 250q60 30 122-2l14 60', '#e0263f', 20)}${line('M170 310l-70-50M342 310l70-60', '#7a4a22', 10)}`,
  () => line('M256 400C60 270 130 120 256 210C382 120 452 270 256 400z', pick(P), 26),
  () => [150, 230, 310, 390].map((y) => line(`M20 ${y}q60-60 118 0t118 0 118 0 118 0`, pick(P), 18)).join(''),
  () => `<circle cx="256" cy="256" r="150" fill="#ffd84d"/><circle cx="200" cy="220" r="16"/><circle cx="312" cy="220" r="16"/>${line('M175 290q80 90 162 0', '#1b1013', 16)}`,
  () => line('M256 90l45 105 115 10-87 76 26 112-99-60-99 60 26-112-87-76 115-10z', pick(P), 20),
  () => Array.from({ length: 26 }, () => `<circle cx="${60 + R() * 392}" cy="${60 + R() * 392}" r="${10 + R() * 24}" fill="${pick(P)}"/>`).join(''),
  () => `${line('M256 110L150 250h50L120 380h272L312 250h50z', '#2fa866', 24)}${line('M256 380v50', '#7a4a22', 26)}<circle cx="256" cy="100" r="18" fill="#ffd84d"/>`,
];
const jar = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
for (let i = 0; i < n; i++) {
  const shape = SHAPES[i % SHAPES.length];
  const face = '<g fill="#1b1013"><circle cx="228" cy="186" r="9"/><circle cx="284" cy="186" r="9"/></g><path d="M228 212q28 18 56 0" stroke="#e0263f" stroke-width="8" fill="none" stroke-linecap="round"/>';
  const extra = ['soldier', 'snowman'].includes(shape.id) ? face : shape.id === 'ginger' ? `<g transform="translate(0 -80)">${face}</g>` : art[(i * 3 + (i / 11 | 0)) % art.length]();
  const svg = toSvg(shape, R() < 0.6 ? undefined : pick(['#b3202f', '#176048', '#22346f', '#dfb04e']), extra);
  const body = await sharp(Buffer.from(svg)).png().toBuffer();
  const Cookie = jar(await fetch(`${base}/draw`));
  const r = await fetch(`${base}/api/toys`, { method: 'POST', body, headers: { Cookie, 'Content-Type': 'image/png', 'X-Submit-Id': randomUUID(), 'X-Toy-Shape': shape.id } });
  if (r.status !== 201) throw new Error(`Отправка: ${r.status}`);
}
if (process.argv.includes('--accept')) {
  const { default: WebSocket } = await import('ws');
  const login = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }) });
  const Cookie = jar(login);
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws/admin', { headers: { Cookie } });
  const { pending } = JSON.parse(await new Promise((r) => ws.once('message', r)));
  for (const { id } of pending) await fetch(`${base}/api/admin/toys/${id}/accept`, { method: 'POST', headers: { Cookie } });
  ws.close();
}
console.log('Готово:', n);
