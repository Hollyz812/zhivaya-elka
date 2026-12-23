import { existsSync } from 'node:fs';

function int(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name}: нужно целое число от ${min} до ${max}, а задано «${raw}»`);
  }
  return n;
}

export function loadConfig(env) {
  if (!env) {
    if (existsSync('.env')) process.loadEnvFile('.env');
    env = process.env;
  }
  const adminPassword = env.ADMIN_PASSWORD ?? '';
  if (adminPassword.length < 10) {
    throw new Error('ADMIN_PASSWORD не задан или короче 10 символов. Скопируй .env.example в .env и впиши пароль.');
  }
  const publicUrl = (env.PUBLIC_URL ?? '').replace(/\/+$/, '');
  if (publicUrl && !/^https?:\/\/[^/]+$/.test(publicUrl)) {
    throw new Error('PUBLIC_URL должен выглядеть как https://tree.example.com, без пути');
  }
  return {
    adminPassword,
    publicUrl,
    secureCookies: publicUrl.startsWith('https://'),
    port: int(env, 'PORT', 3000, 0, 65535),
    host: env.HOST || '127.0.0.1',
    dbPath: env.DB_PATH || './data/elka.db',
    cooldownMs: int(env, 'COOLDOWN_SEC', 30, 0, 3600) * 1000,
    maxQueue: int(env, 'MAX_QUEUE', 500, 1, 10000),
    maxFileBytes: int(env, 'MAX_FILE_KB', 400, 10, 5000) * 1024,
    maxOnTree: int(env, 'MAX_ON_TREE', 100, 1, 100),
    rotateMs: int(env, 'ROTATE_SEC', 8, 1, 3600) * 1000,
  };
}
