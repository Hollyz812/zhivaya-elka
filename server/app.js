import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHmac, createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { openStore } from './db.js';
import { normalizePng } from './png.js';
import { SHAPE_IDS } from '../public/static/shapes.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_FAILS = 20;

function parseCookies(header = '') {
  const out = Object.create(null);
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const digest = (s) => createHash('sha256').update(String(s)).digest();

export function createApp(config) {
  const store = openStore(config);
  const app = express();
  const server = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback'); // Caddy или cloudflared на этой же машине

  // ---------- cookie устройства ----------
  const sign = (id) => createHmac('sha256', store.secret).update(id).digest('base64url');
  const deviceFrom = (req) => {
    const [id, mac] = (parseCookies(req.headers.cookie).elka_device ?? '').split('.');
    if (!id || !mac || !UUID.test(id)) return null;
    const good = Buffer.from(sign(id));
    const got = Buffer.from(mac);
    return good.length === got.length && timingSafeEqual(good, got) ? id : null;
  };
  const cookieOpts = { httpOnly: true, secure: config.secureCookies, path: '/' };

  // ---------- проверки ----------
  const sameOrigin = (req) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  };
  const adminToken = (req) => parseCookies(req.headers.cookie).elka_admin;
  const requireAdmin = (req, res, next) =>
    store.validSession(adminToken(req)) ? next() : res.status(401).json({ error: 'auth' });

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (config.secureCookies) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return res.status(403).json({ error: 'origin' });
    next();
  });

  // ---------- страницы ----------
  const page = (name) => (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(join(PUBLIC, name));
  };
  app.get('/', (req, res) => res.redirect('/draw'));
  app.get('/draw', (req, res, next) => {
    if (!deviceFrom(req)) {
      const id = randomUUID();
      res.cookie('elka_device', `${id}.${sign(id)}`, { ...cookieOpts, sameSite: 'lax', maxAge: 30 * 864e5 });
    }
    next();
  }, page('draw.html'));
  app.get('/screen', page('screen.html'));
  app.get('/admin', page('admin.html'));
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  const guestUrl = (req) => `${config.publicUrl || `${req.protocol}://${req.headers.host}`}/draw`;
  app.get('/qr.svg', async (req, res) => {
    const svg = await QRCode.toString(guestUrl(req), {
      type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2a0a12', light: '#f7ecd2' },
    });
    res.set('Cache-Control', 'no-store').type('svg').send(svg);
  });

  // ---------- гость ----------
  app.get('/api/me', (req, res) => {
    const device = deviceFrom(req);
    res.set('Cache-Control', 'no-store').json({ cooldownLeft: device ? store.cooldownLeft(device) : 0 });
  });

  const inFlight = new Set();
  const cooldown = (res, left) => {
    res.set('Retry-After', String(Math.ceil(left / 1000)));
    return res.status(429).json({ error: 'cooldown', cooldownLeft: left });
  };

  // Всё дешёвое проверяем до чтения тела запроса.
  const gate = (req, res, next) => {
    const device = deviceFrom(req);
    if (!device) return res.status(401).json({ error: 'device' });
    const submitId = req.get('X-Submit-Id') ?? '';
    const shape = req.get('X-Toy-Shape') ?? 'free';
    if (!UUID.test(submitId) || !SHAPE_IDS.includes(shape)) return res.status(400).json({ error: 'bad_request' });
    if (req.get('Content-Type') !== 'image/png') return res.status(415).json({ error: 'not_png' });
    if (store.alreadySubmitted(device, submitId)) return res.json({ ok: true, cooldownLeft: store.cooldownLeft(device) });
    const left = store.cooldownLeft(device);
    if (left > 0) return cooldown(res, left);
    if (store.queueFull()) return res.status(503).json({ error: 'full' });
    if (inFlight.has(device)) return cooldown(res, 2000);
    inFlight.add(device);
    res.on('close', () => inFlight.delete(device));
    req.device = device;
    req.submitId = submitId;
    req.shape = shape;
    next();
  };

  app.post('/api/toys', gate, express.raw({ type: 'image/png', limit: config.maxFileBytes, inflate: false }), async (req, res) => {
    const png = await normalizePng(req.body);
    if (!png) return res.status(415).json({ error: 'not_png' });
    if (png === 'empty') return res.status(422).json({ error: 'empty' });
    const result = store.submit(req.device, req.submitId, png, req.shape);
    if (!result.ok) {
      return result.reason === 'full' ? res.status(503).json({ error: 'full' }) : cooldown(res, result.left);
    }
    if (result.toy) toAdmins({ type: 'pending', toy: result.toy });
    res.status(201).json({ ok: true, cooldownLeft: store.cooldownLeft(req.device) });
  });

  // Публичная картинка: статус проверяется при каждом запросе.
  app.get('/toys/:token.png', (req, res) => {
    const png = store.publicPng(req.params.token);
    if (!png) return res.set('Cache-Control', 'no-store').status(404).json({ error: 'not_found' });
    res.set('Cache-Control', 'private, no-cache').type('png').send(png);
  });

  // ---------- админ ----------
  const fails = new Map();
  setInterval(() => {
    for (const [ip, f] of fails) if (f.until < Date.now()) fails.delete(ip);
  }, LOGIN_WINDOW_MS).unref();

  app.post('/api/admin/login', express.json({ limit: '2kb' }), (req, res) => {
    const f = fails.get(req.ip);
    if (f && f.until > Date.now() && f.count >= LOGIN_MAX_FAILS) return res.status(429).json({ error: 'too_many' });
    if (!timingSafeEqual(digest(req.body?.password ?? ''), digest(config.adminPassword))) {
      if (f && f.until > Date.now()) f.count++;
      else fails.set(req.ip, { count: 1, until: Date.now() + LOGIN_WINDOW_MS });
      return res.status(401).json({ error: 'password' });
    }
    const { token, maxAge } = store.createSession();
    res.cookie('elka_admin', token, { ...cookieOpts, sameSite: 'strict', maxAge });
    res.json({ ok: true });
  });

  const admin = express.Router();
  admin.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, requireAdmin);
  admin.param('id', (req, res, next, id) => (/^\d{1,12}$/.test(id) ? next() : res.status(404).json({ error: 'not_found' })));

  admin.get('/session', (req, res) => res.json({ ok: true }));
  admin.post('/logout', (req, res) => {
    const token = adminToken(req);
    store.dropSession(token);
    for (const ws of adminWss.clients) if (ws.token === token) ws.close(4401);
    res.clearCookie('elka_admin', { path: '/' }).json({ ok: true });
  });
  admin.get('/toys/:id.png', (req, res) => {
    const png = store.adminPng(Number(req.params.id));
    return png ? res.type('png').send(png) : res.status(404).json({ error: 'not_found' });
  });
  admin.post('/toys/:id/accept', (req, res) => {
    const id = Number(req.params.id);
    const hung = store.accept(id);
    if (!hung) return res.status(409).json({ error: 'already_decided' });
    toAdmins({ type: 'decided', id, accepted: true });
    announce(hung, true);
    res.json({ ok: true });
  });
  admin.post('/toys/:id/reject', (req, res) => {
    const id = Number(req.params.id);
    if (!store.reject(id)) return res.status(409).json({ error: 'already_decided' });
    toAdmins({ type: 'decided', id, accepted: false });
    res.json({ ok: true });
  });
  admin.post('/toys/:id/remove', (req, res) => {
    const id = Number(req.params.id);
    const gone = store.remove(id);
    if (!gone) return res.status(409).json({ error: 'already_decided' });
    toAdmins({ type: 'removed', id });
    toScreens({ type: 'remove', token: gone.token, total: store.totalApproved() });
    if (gone.next) announce(gone.next, false);
    res.json({ ok: true });
  });
  app.use('/api/admin', admin);

  app.use('/static/fonts', express.static(join(PUBLIC, 'static/fonts'), { immutable: true, maxAge: '30d' }));
  app.use('/static', express.static(join(PUBLIC, 'static'), { cacheControl: false, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  app.use((req, res) => res.status(404).json({ error: 'not_found' }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status === 413 ? 'too_big' : status >= 500 ? 'server' : 'bad_request' });
  });

  // ---------- WebSocket ----------
  const wsOpts = { noServer: true, maxPayload: 256 };
  const screenWss = new WebSocketServer(wsOpts);
  const adminWss = new WebSocketServer(wsOpts);
  const send = (wss, msg) => {
    const text = JSON.stringify(msg);
    for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(text);
  };
  const toScreens = (msg) => send(screenWss, msg);
  const toAdmins = (msg) => send(adminWss, msg);

  function announce({ id, token, shape, slot, out }, fresh) {
    toScreens({ type: 'hang', token, shape, slot, fresh, out: out?.token ?? null, total: store.totalApproved() });
    toAdmins({ type: 'hang', id, out: out?.id ?? null });
  }
  // Номер админа: каждый начинает со своего рисунка, чтобы не решать одно и то же вдвоём.
  const seatAdmins = () => {
    const list = [...adminWss.clients].filter((w) => w.readyState === w.OPEN);
    list.forEach((ws, seat) => ws.send(JSON.stringify({ type: 'seat', seat, admins: list.length })));
  };

  server.on('upgrade', (req, socket, head) => {
    const deny = (code) => socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
    socket.on('error', () => {});
    const path = req.url.split('?')[0];
    if (!sameOrigin(req)) return deny('403 Forbidden');
    if (path === '/ws/screen') {
      if (screenWss.clients.size >= 500) return deny('503 Service Unavailable');
      return screenWss.handleUpgrade(req, socket, head, (ws) => {
        watch(ws);
        ws.send(JSON.stringify({ type: 'snapshot', toys: store.onTree(), total: store.totalApproved(), max: config.maxOnTree }));
      });
    }
    if (path === '/ws/admin') {
      const token = adminToken(req);
      if (!store.validSession(token)) return deny('401 Unauthorized');
      return adminWss.handleUpgrade(req, socket, head, (ws) => {
        ws.token = token;
        watch(ws);
        ws.send(JSON.stringify({ type: 'snapshot', pending: store.pending(), approved: store.approved() }));
        seatAdmins();
        ws.on('close', seatAdmins);
      });
    }
    deny('404 Not Found');
  });

  function watch(ws) {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
  }
  const heartbeat = setInterval(() => {
    for (const ws of [...screenWss.clients, ...adminWss.clients]) {
      if (ws.token && !store.validSession(ws.token)) { ws.close(4401); continue; }
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 20_000);
  const rotation = setInterval(() => {
    const hung = store.rotate();
    if (hung) announce(hung, false);
  }, config.rotateMs);

  return {
    server,
    store,
    async close() {
      clearInterval(heartbeat);
      clearInterval(rotation);
      for (const ws of [...screenWss.clients, ...adminWss.clients]) ws.terminate();
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      await closed;
      store.close();
    },
  };
}
