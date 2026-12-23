import { loadConfig } from './config.js';
import { createApp } from './app.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const app = createApp(config);
app.server.listen(config.port, config.host, () => {
  const { port } = app.server.address();
  console.log(`Живая ёлка: http://${config.host}:${port}  (/draw, /screen, /admin)`);
  if (!config.publicUrl) console.log('PUBLIC_URL не задан: QR ведёт на адрес, с которого открыт /screen');
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, async () => { await app.close(); process.exit(0); });
}
