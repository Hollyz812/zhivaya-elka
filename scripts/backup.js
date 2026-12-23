// Копия базы без остановки сервера: npm run backup
import Database from 'better-sqlite3';
import { existsSync, mkdirSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const src = process.env.DB_PATH || './data/elka.db';
mkdirSync('./data/backup', { recursive: true });
const dst = `./data/backup/elka-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
const db = new Database(src, { readonly: true });
await db.backup(dst);
console.log('Готово:', dst);
