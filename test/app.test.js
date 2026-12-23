import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const PASSWORD = 'test-password-123';
const png = (w = 512, h = 512) => sharp({ create: { width: w, height: h, channels: 4, background: '#a02030' } }).png().toBuffer();
const good = await png();

async function boot(extra = {}) {
  const app = createApp(loadConfig({ ADMIN_PASSWORD: PASSWORD, DB_PATH: ':memory:', ROTATE_SEC: '3600', ...extra }));
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const cookie = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return {
    ...app, base,
    guest: async () => cookie(await fetch(`${base}/draw`)),
    login: async () => cookie(await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })),
    send: (device, body = good, headers = {}) => fetch(`${base}/api/toys`, { method: 'POST', body, headers: { Cookie: device, 'Content-Type': 'image/png', 'X-Submit-Id': randomUUID(), ...headers } }),
    act: (admin, id, what) => fetch(`${base}/api/admin/toys/${id}/${what}`, { method: 'POST', headers: { Cookie: admin } }),
    ws(path, headers = {}) {
      const sock = new WebSocket(base.replace('http', 'ws') + path, { headers });
      const got = [];
      const waiters = [];
      sock.on('message', (m) => { got.push(JSON.parse(m)); waiters.forEach((w) => w()); });
      sock.on('error', () => {});
      sock.until = (fn) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`не дождались, пришло: ${JSON.stringify(got)}`)), 3000);
        const check = () => { const m = got.find(fn); if (m) { clearTimeout(timer); resolve(m); } };
        waiters.push(check); check();
      });
      sock.got = got;
      return sock;
    },
  };
}

describe('правила', () => {
  let t;
  before(async () => { t = await boot(); });
  after(() => t.close());

  test('неодобренный рисунок недоступен публично, одобренный доступен, снятый снова нет', async () => {
    const screen = t.ws('/ws/screen');
    await screen.until((m) => m.type === 'snapshot');
    assert.equal((await t.send(await t.guest())).status, 201);
    const [{ id }] = t.store.pending();
    for (const url of [`/api/admin/toys/${id}.png`, `/toys/${id}.png`, '/toys/null.png', '/toys/.png']) {
      assert.ok([401, 404].includes((await fetch(t.base + url)).status), url);
    }
    assert.equal(screen.got.length, 1, 'экран ничего не узнал о рисунке до одобрения');

    const admin = await t.login();
    assert.equal((await fetch(`${t.base}/api/admin/toys/${id}.png`, { headers: { Cookie: admin } })).status, 200);
    assert.equal((await t.act(admin, id, 'accept')).status, 200);
    const { token, fresh } = await screen.until((m) => m.type === 'hang');
    assert.equal(fresh, true);
    const pub = await fetch(`${t.base}/toys/${token}.png`);
    assert.equal(pub.headers.get('content-type'), 'image/png');

    assert.equal((await t.act(admin, id, 'remove')).status, 200);
    await screen.until((m) => m.type === 'remove' && m.token === token);
    assert.equal((await fetch(`${t.base}/toys/${token}.png`)).status, 404);
    screen.close();
  });

  test('без сессии модерация и админский сокет закрыты', async () => {
    await t.send(await t.guest());
    const { id } = t.store.pending().at(-1);
    for (const what of ['accept', 'reject', 'remove']) {
      assert.equal((await t.act('', id, what)).status, 401);
      assert.equal((await t.act('elka_admin=fake', id, what)).status, 401);
    }
    const code = await new Promise((r) => t.ws('/ws/admin').on('unexpected-response', (q, res) => r(res.statusCode)));
    assert.equal(code, 401);
    assert.ok(t.store.pending().some((p) => p.id === id));
  });

  test('чужой Origin отклоняется', async () => {
    const admin = await t.login();
    const res = await fetch(`${t.base}/api/admin/toys/1/accept`, { method: 'POST', headers: { Cookie: admin, Origin: 'https://evil.example' } });
    assert.equal(res.status, 403);
    const code = await new Promise((r) => t.ws('/ws/admin', { Cookie: admin, Origin: 'https://evil.example' }).on('unexpected-response', (q, s) => r(s.statusCode)));
    assert.equal(code, 403);
  });

  test('после выхода сессия и сокет не работают', async () => {
    const admin = await t.login();
    const ws = t.ws('/ws/admin', { Cookie: admin });
    await ws.until((m) => m.type === 'snapshot');
    const closed = new Promise((r) => ws.on('close', r));
    await fetch(`${t.base}/api/admin/logout`, { method: 'POST', headers: { Cookie: admin } });
    assert.equal(await closed, 4401);
    assert.equal((await fetch(`${t.base}/api/admin/session`, { headers: { Cookie: admin } })).status, 401);
  });

  test('30 секунд на устройство, но не на IP', async () => {
    const a = await t.guest();
    assert.equal((await t.send(a)).status, 201);
    const second = await t.send(a);
    assert.equal(second.status, 429);
    assert.ok((await second.json()).cooldownLeft > 25000);
    assert.equal((await t.send(await t.guest())).status, 201, 'другой телефон с того же IP');
  });

  test('параллельные отправки с одного устройства: проходит одна', async () => {
    const a = await t.guest();
    const codes = (await Promise.all(Array.from({ length: 8 }, () => t.send(a)))).map((r) => r.status);
    assert.equal(codes.filter((c) => c === 201).length, 1);
  });

  test('повтор той же отправки после обрыва не создаёт дубль', async () => {
    const a = await t.guest();
    const h = { 'X-Submit-Id': randomUUID() };
    await t.send(a, good, h);
    const n = t.store.pending().length;
    assert.equal((await t.send(a, good, h)).status, 200);
    assert.equal(t.store.pending().length, n);
  });

  test('без cookie или с поддельной cookie отправить нельзя', async () => {
    assert.equal((await t.send('')).status, 401);
    assert.equal((await t.send(`elka_device=${randomUUID()}.abc`)).status, 401);
  });

  test('принимается только целый PNG 512×512 разумного размера', async () => {
    const a = await t.guest();
    const jpg = await sharp(good).jpeg().toBuffer();
    assert.equal((await t.send(a, jpg)).status, 415);
    assert.equal((await t.send(a, good, { 'Content-Type': 'image/svg+xml' })).status, 415);
    assert.equal((await t.send(a, await png(4000, 4000))).status, 415);
    assert.equal((await t.send(a, good.subarray(0, good.length >> 1))).status, 415);
    assert.equal((await t.send(a, Buffer.concat([good, Buffer.alloc(500 * 1024)]))).status, 413);
    assert.equal((await t.send(a)).status, 201, 'ошибки не тратят лимит');
  });

  test('форма игрушки доходит до экрана, выдуманная форма и пустой рисунок отклоняются', async () => {
    const a = await t.guest();
    assert.equal((await t.send(a, good, { 'X-Toy-Shape': '<b>' })).status, 400);
    const blank = await sharp({ create: { width: 512, height: 512, channels: 4, background: { r: 9, g: 9, b: 9, alpha: 0.03 } } }).png().toBuffer();
    assert.equal((await t.send(a, blank)).status, 422);
    assert.equal((await t.send(a, good, { 'X-Toy-Shape': 'soldier' })).status, 201);
    const screen = t.ws('/ws/screen');
    await screen.until((m) => m.type === 'snapshot');
    await t.act(await t.login(), t.store.pending().at(-1).id, 'accept');
    assert.equal((await screen.until((m) => m.type === 'hang')).shape, 'soldier');
    screen.close();
  });

  test('метаданные и хвост файла не сохраняются', async () => {
    const a = await t.guest();
    await t.send(a, Buffer.concat([good, Buffer.from('<script>SECRET</script>')]));
    assert.equal(t.store.adminPng(t.store.pending().at(-1).id).includes('SECRET'), false);
  });

  test('два админа одновременно: решение одно, очередь синхронна', async () => {
    await t.send(await t.guest());
    const { id } = t.store.pending().at(-1);
    const [a, b] = [await t.login(), await t.login()];
    const [wa, wb] = [t.ws('/ws/admin', { Cookie: a }), t.ws('/ws/admin', { Cookie: b })];
    await Promise.all([wa, wb].map((w) => w.until((m) => m.type === 'snapshot')));
    const codes = (await Promise.all([t.act(a, id, 'accept'), t.act(b, id, 'reject')])).map((r) => r.status).sort();
    assert.deepEqual(codes, [200, 409]);
    await Promise.all([wa, wb].map((w) => w.until((m) => m.type === 'decided' && m.id === id)));
    wa.close(); wb.close();
  });
});

test('перебор пароля блокируется', async () => {
  const t = await boot();
  const tryIt = (password) => fetch(`${t.base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  for (let i = 0; i < 20; i++) assert.equal((await tryIt('nope')).status, 401);
  assert.equal((await tryIt('nope')).status, 429);
  await t.close();
});

test('лимит очереди держится и при одновременных отправках', async () => {
  const t = await boot({ MAX_QUEUE: '5' });
  const guests = await Promise.all(Array.from({ length: 12 }, t.guest));
  const codes = (await Promise.all(guests.map((g) => t.send(g)))).map((r) => r.status);
  assert.equal(codes.filter((c) => c === 201).length, 5);
  assert.equal(codes.filter((c) => c === 503).length, 7);
  assert.equal(t.store.pending().length, 5);
  await t.close();
});

test('на ёлке не больше максимума, остальные идут по кругу', async () => {
  const t = await boot({ MAX_ON_TREE: '3', COOLDOWN_SEC: '0' });
  const { store } = t;
  for (let i = 0; i < 5; i++) { store.submit('d', String(i), good); store.accept(store.pending()[0].id); }
  assert.equal(store.onTree().length, 3);
  const seen = new Set(store.onTree().map((x) => x.token));
  for (let i = 0; i < 5; i++) { store.rotate(); assert.equal(store.onTree().length, 3); store.onTree().forEach((x) => seen.add(x.token)); }
  assert.equal(seen.size, 5, 'каждая побывала на ёлке');
  const shown = store.approved().find((x) => x.onTree);
  assert.ok(store.remove(shown.id).next, 'на место снятой сразу встаёт следующая');
  assert.equal(store.onTree().length, 3);
  await t.close();
});

test('без пароля сервер не запускается', () => {
  assert.throws(() => loadConfig({}), /ADMIN_PASSWORD/);
  assert.throws(() => loadConfig({ ADMIN_PASSWORD: 'short' }), /ADMIN_PASSWORD/);
});
