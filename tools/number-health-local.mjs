// Local server for the Number Health page (24 Dec 2026):   node tools/number-health-local.mjs
// Then open http://localhost:5512/number_health.html and sign in to JainE.
// It joins nexus-core.js live from src/core, so nothing has to be built to try a change. The data is the live database.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecker, usbPhone, jainDb } from './number-health-phone.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.NH_PORT || 5512);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const core = () => { const dir = path.join(ROOT, 'src', 'core');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join(''); };
// number_health.html is made by the build; until then it is any other plain page with its own name on it
const page = () => fs.readFileSync(path.join(ROOT, 'usability.html'), 'utf8')
  .replace(/<title>.*?<\/title>/, '<title>Number Health · JAIN-E · Jain Group</title>').replace("window.PAGE='usability'", "window.PAGE='number_health'");

const phone = usbPhone();
let checker = null;
const phoneCheck = () => (checker = checker || createChecker({ phone, db: jainDb(ROOT) }));

const server = http.createServer(async (req, res) => {
  const send = (code, body, type) => { res.writeHead(code, { 'Content-Type': type || TYPES['.json'], 'Cache-Control': 'no-store' });
    res.end(type ? body : JSON.stringify(body)); };
  try {
    // this computer only: a page on another site cannot reach this through a renamed host
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(403, { error: 'localhost only' });
    const u = new URL(req.url, 'http://localhost'), p = decodeURIComponent(u.pathname);
    // Start button. The x-nh header cannot be sent here by a page on another site.
    if (p.startsWith('/phone/')) {
      if (req.headers['x-nh'] !== '1') return send(403, { error: 'not allowed' });
      const c = phoneCheck();
      if (p === '/phone/status' && req.method === 'GET') { const ok = c.state.running ? { ok: true } : await phone.connected(); return send(200, { ...c.state, phone: ok }); }
      if (p === '/phone/start' && req.method === 'POST') { let ok = await phone.connected(); if (!ok.ok) { await new Promise((r) => setTimeout(r, 1500)); ok = await phone.connected(); }
        if (ok.ok) c.start(); else if (!c.state.running) Object.assign(c.state, { phase: 'error', message: 'Did not start.' });
        return send(200, { ...c.state, phone: ok }); }
      if (p === '/phone/stop' && req.method === 'POST') { c.stop(); return send(200, { ...c.state, phone: { ok: true } }); }
      return send(404, { error: 'not found' });
    }
    if (p === '/nexus-core.js' || p === '/min/nexus-core.js') return send(200, core(), TYPES['.js']);
    if (p === '/number_health.html') return send(200, page(), TYPES['.html']);
    const f = path.resolve(ROOT, '.' + (p === '/' ? '/index.html' : p)), rel = path.relative(ROOT, f).split(path.sep);
    if (rel[0] === '..' || path.isAbsolute(rel[0]) || rel[0].toLowerCase() === 'data' || rel.some((x) => x.startsWith('.')) || !fs.existsSync(f) || !fs.statSync(f).isFile())
      return send(404, 'Not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { send(500, { error: e.message }); }
});
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  server.on('error', (e) => { console.log(e.code === 'EADDRINUSE' ? 'Number Health is already running.' : e.message); process.exit(1); })
    .listen(PORT, '127.0.0.1', () => console.log('Number Health: http://localhost:' + PORT + '/number_health.html'));
