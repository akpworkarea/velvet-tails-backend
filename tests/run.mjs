// End-to-end test runner.  Usage:
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/velvet_tails_test npm test
//
// SAFETY: the database is DROPPED and re-seeded on every run, so the runner refuses to start unless the
// database name contains "test". It starts its own server on TEST_PORT (default 5055) and stops it afterwards.
import { spawn, execFileSync } from 'child_process';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';
import { BASE, PORT, api, ok, results } from './lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uri = process.env.TEST_MONGO_URI;
if (!uri) { console.error('Set TEST_MONGO_URI (a database whose name contains "test").'); process.exit(2); }
const dbName = new URL(uri).pathname.replace('/', '');
if (!/test/i.test(dbName)) { console.error(`Refusing to run: database "${dbName}" does not look like a test database (name must contain "test").`); process.exit(2); }

const env = {
  ...process.env, MONGO_URI: uri, NODE_ENV: 'development', PORT: String(PORT), NEWSLETTER_WORKER: 'off', NEWSLETTER_SEND_DELAY_MS: '0',
  JWT_ACCESS_SECRET: 'test-access', JWT_REFRESH_SECRET: 'test-refresh',
  PAYU_MERCHANT_KEY: 'k', PAYU_MERCHANT_SALT: 'testsalt', BACKEND_URL: BASE, FRONTEND_URL: 'http://localhost:5173',
  SHIPROCKET_MOCK_MODE: 'true'
};
Object.assign(process.env, env);

await mongoose.connect(uri);
await mongoose.connection.dropDatabase();

// ---- legacy catalogue: products as the OLD schema stored them (text category), then migrate ----
const base = (o) => ({ description: 'A nice product description here', images: [{ url: 'u', publicId: 'p' }], inventory: 20, rating: 4.5, reviewCount: 10, soldCount: 0, createdAt: new Date(), updatedAt: new Date(), ...o });
await mongoose.connection.collection('products').insertMany([
  base({ title: 'Feather & Linen Teaser Wand', category: 'Cat Toys', tags: ['cat'], price: 120000, slug: 'a1' }),
  base({ title: 'Crinkle Piggy Plush Toy', category: 'Toys', tags: ['dog'], price: 180000, originalPrice: 240000, slug: 'a2', soldCount: 50 }),
  base({ title: 'Velvet Luxe Adjustable Cat Collar', category: 'Accessories', tags: ['cat', 'collar'], price: 240000, slug: 'a3', material: 'Organic Velvet', size: 'Small', color: 'Purple', lifeStage: 'adult' }),
  base({ title: 'Leather Minimalist Collar', category: 'Collars & Leashes', tags: ['dog'], price: 420000, slug: 'a4', material: 'Tuscan Leather', size: 'Medium' }),
  base({ title: 'Wild Salmon Bites', category: 'Treats & Food', tags: ['cat'], price: 195000, slug: 'a5', inventory: 0 }),
  base({ title: 'Signature Gift Hamper', category: 'Gift Hampers', tags: [], price: 900000, slug: 'a6' }),
  base({ title: 'Cat and Dog Water Bowl', category: 'Feeding', tags: ['cat', 'dog'], price: 300000, slug: 'a7' })
]);
execFileSync('node', ['scripts/migrateCatalog.js', '--apply'], { cwd: root, env, stdio: 'pipe' });

// ---- users + tax ----
const { default: User } = await import('../models/User.js');
const { default: TaxConfig } = await import('../models/TaxConfig.js');
await TaxConfig.create({ name: 'GST', rate: 18, inclusive: false, isActive: true });
await User.create({ name: 'Admin', email: 'admin@t.com', passwordHash: 'Admin123!', role: 'admin' });
const u1 = await User.create({ name: 'User One', email: 'u1@t.com', passwordHash: 'Pass1234!' });
const u2 = await User.create({ name: 'User Two', email: 'u2@t.com', passwordHash: 'Pass1234!' });

// ---- server ----
const server = spawn('node', ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
const stop = () => { try { server.kill('SIGTERM'); } catch {} };
process.on('exit', stop);

for (let i = 0; ; i++) {
  try { if ((await fetch(BASE + '/api/catalog/menu')).status === 200) break; } catch {}
  if (i > 60) { console.error('Server did not start:\n' + serverLog.slice(-2000)); stop(); process.exit(1); }
  await new Promise((r) => setTimeout(r, 250));
}

const login = async (email, password) => (await api('POST', '/api/auth/login', { body: { email, password } })).json.accessToken;
const S = { serverLog: () => serverLog, admin: await login('admin@t.com', 'Admin123!'), t1: await login('u1@t.com', 'Pass1234!'), t2: await login('u2@t.com', 'Pass1234!'), u1, u2 };
ok('logins work', S.admin && S.t1 && S.t2);

const only = process.argv[2]; // e.g. `npm test -- phase2`
for (const suite of ['phase01', 'phase2', 'phase3', 'phase4', 'newsletter', 'campaigns']) {
  if (only && only !== suite) continue;
  await (await import(`./${suite}.mjs`)).default(S);
}

const { pass, fail } = results();
const unexpected = serverLog.split('\n').filter((l) => /unhandled|uncaught|TypeError|ReferenceError/i.test(l));
ok('no unexpected server exceptions', unexpected.length === 0, unexpected.slice(0, 3));
console.log(`\n==== ${results().pass} passed, ${results().fail} failed ====`);
stop();
await mongoose.disconnect();
process.exit(results().fail ? 1 : 0);
