// Number Health on the office phone (28 Dec 2026). Used by tools/number-health-local.mjs; the Start button is on the local page.
// Start: 1. asks the CRM for yesterday's numbers  2. checks them in Truecaller  3. each result is in JainE at once.
// Looks up yesterday's numbers that have a project in the phone's own Truecaller app over USB, and saves what the app shows.
// It only ever taps the search box and "Search ... on Truecaller"; never Call, Block or Not spam. A screen it does not know is no result.
// "No Results" is Truecaller limiting searches, not an answer: 2 in a row and it rests BREAK_MIN minutes. Each number gets 2 tries, then is skipped.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';

const BREAK_MIN = 40, MAX_BREAKS = 6, TRIES = 2, PKG = 'com.truecaller';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
class Stop extends Error {}

export function findAdb() {
  try { return execFileSync('where', ['adb'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)[0].trim(); } catch { /* not on PATH */ }
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  for (const d of fs.existsSync(base) ? fs.readdirSync(base) : []) {
    const f = path.join(base, d, 'platform-tools', 'adb.exe');
    if (/^Google\.PlatformTools/.test(d) && fs.existsSync(f)) return f;
  }
  return null;
}

// What a number's page in Truecaller says. null = still loading, or another number's page.
export function readPage(nodes, number) {
  const by = (id) => nodes.find((n) => n.id === id), name = by('nameOrNumber')?.text || '';
  if (!nodes.some((n) => n.id === 'phoneNumber' && digits(n.text) === number)) return null;
  const call = by('call_button'), above = nodes.filter((n) => n.text && n.id !== 'nameOrNumber' && (!call || n.box[1] < call.box[1])).map((n) => n.text);
  const signal = above.find((t) => /spam/i.test(t));
  if (signal || by('not_spam_button')) return { result: 'spam', detail: signal ? signal.replace(/SPAM SIGNAL/i, 'Spam signal').replace(/signalS$/, 'signals') : 'Marked spam' };
  if (!by('save_button')) return null;
  if (/truecaller/i.test(by('source')?.text || '')) return { result: 'clean', detail: 'No spam label' };
  if (digits(name) === number && above.some((t) => /^search the web$/i.test(t))) return { result: 'clean', detail: 'Not known to Truecaller' };
  return null;
}

export function readScreen(xml) {
  const un = (s) => s.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return (xml.match(/<node [^>]*>/g) || []).map((n) => { const g = (k) => un((n.match(new RegExp(' ' + k + '="([^"]*)"')) || [, ''])[1]);
    return { id: g('resource-id').split('/').pop(), cls: g('class').split('.').pop(), text: g('text'), pkg: g('package'), click: g('clickable') === 'true', box: (g('bounds').match(/\d+/g) || []).map(Number) }; });
}

// phone: { sh(cmd), out(cmd) } over adb; db: { fetch(), list(), save(day, number, result, detail) }. Both are replaced in the tests.
export function createChecker({ phone, db, wait = sleep, breakMin = BREAK_MIN }) {
  const s = { running: false, phase: 'idle', message: '', total: 0, done: 0, current: null, spam: [], clean: 0, skipped: [], no_project: 0, resume_at: null, day: null, old_crm: false };
  let halt = false;
  const alive = () => { if (halt) throw new Stop(); };
  const nap = async (ms) => { for (let t = 0; t < ms; t += 1000) { alive(); await wait(Math.min(1000, ms - t)); } };
  const top = async () => { // the phone sometimes answers with nothing for a moment
    for (let i = 0; i < 4; i++) { const m = /topResumedActivity=.*?u\d+ (\S+)/.exec(await phone.sh('dumpsys activity activities | grep topResumedActivity')); if (m) return m[1]; await nap(700); }
    return ''; };
  const screen = async () => { for (let i = 0; i < 3; i++) { const n = readScreen(await phone.out('rm -f /sdcard/nh.xml; uiautomator dump /sdcard/nh.xml >/dev/null 2>&1; cat /sdcard/nh.xml; rm -f /sdcard/nh.xml')); if (n.length) return n; await nap(700); } return []; };
  const tap = (n) => phone.sh(`input tap ${(n.box[0] + n.box[2]) >> 1} ${(n.box[1] + n.box[3]) >> 1}`);
  const wake = async () => { await phone.sh('input keyevent 224; wm dismiss-keyguard'); await nap(1000);
    if (/isKeyguardShowing=true/.test(await phone.sh('dumpsys window | grep isKeyguardShowing'))) throw new Error('The phone is locked. Unlock it, then press Start again.'); };
  const openSearch = async () => {
    for (let i = 0; i < 12; i++) {
      alive(); const t = await top();
      if (!t.startsWith(PKG + '/')) { await wake(); await phone.sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await nap(2500); continue; }
      if (/GlobalSearchResult/.test(t)) { const n = await screen(); if (n.some((x) => x.id === 'search_field')) return n; }
      else if (/TruecallerInit/.test(t)) { const b = (await screen()).find((x) => x.id === 'searchBarLabel'); if (b) await tap(b); }
      else await phone.sh('input keyevent 4');
      await nap(900);
    }
    throw new Error('Could not open the search box in Truecaller. Open Truecaller on the phone, see if it is asking something, then press Start again.');
  };
  async function look(number) {
    const field = (n) => n.find((x) => x.id === 'search_field');
    const f = field(await openSearch());
    await tap(f); await nap(400);
    await phone.sh(`input keyevent 123; input keyevent ${Array(f.text.length + 2).fill(67).join(' ')}; input text ${number}`); await nap(800);
    const n = await screen(), box = field(n);
    if (box && box.text !== number) return null;
    if (box) { const go = n.find((x) => x.click && x.pkg === PKG && x.cls === 'ViewGroup' && x.id !== 'smsPermissionBannerView' && x.box[1] >= box.box[3]); if (!go) return null; await tap(go); }
    for (let i = 0; i < 10; i++) {
      await nap(1100); await phone.sh('input keyevent 224');
      const m = await screen(), got = readPage(m, number);
      if (got) return got;
      if (field(m) && m.some((x) => x.text === 'No Results')) return null;
    }
    return null;
  }
  async function saveIt(day, number, r) {
    for (let i = 0; ; i++) try { return await db.save(day, number, r.result, r.detail); } catch (e) { if (i >= 2) throw new Error('JainE did not save the result: ' + e.message); await nap(3000); }
  }
  async function run() {
    s.phase = 'fetching'; let list = await db.list(); const before = list.fetched_at; await db.fetch();
    for (let i = 0; list.fetched_at === before; i++) {
      // The CRM did not answer in 2 minutes: go on with the numbers already here, and say so. With none, stop.
      if (i >= 40) { if (!list.arrived) throw new Error("Yesterday's numbers have not arrived from the CRM. Try again in a few minutes."); s.old_crm = true; break; }
      await nap(3000); list = await db.list(); }
    Object.assign(s, { day: list.day, total: list.todo.length, no_project: list.no_project });
    if (!list.todo.length) return;
    s.phase = 'checking'; await wake();
    const tries = {}, queue = list.todo.map(digits), full = new Map(list.todo.map((x) => [digits(x), x])); let bad = 0, breaks = 0;
    while (queue.length) {
      alive(); const number = queue.shift(); s.current = full.get(number); s.message = '';
      const r = await look(number); tries[number] = (tries[number] || 0) + 1;
      if (r) { await saveIt(list.day, full.get(number), r); bad = 0; s.done++; if (r.result === 'spam') s.spam.push({ number: full.get(number), detail: r.detail }); else s.clean++; await nap(1500); continue; }
      bad++;
      if (tries[number] < TRIES) queue.push(number); else { s.skipped.push(full.get(number)); s.done++; }
      if (bad >= 2 && queue.length) {
        if (++breaks > MAX_BREAKS) throw new Error('Truecaller keeps refusing searches. Try again later; the results so far are saved.');
        s.phase = 'waiting'; s.current = null; s.resume_at = new Date(Date.now() + breakMin * 6e4).toISOString(); await phone.sh('input keyevent 3');
        await nap(breakMin * 6e4); s.resume_at = null; s.phase = 'checking'; bad = 0; await wake();
      }
    }
    await phone.sh('input keyevent 3');
  }
  return {
    state: s,
    stop: () => { if (s.running) { halt = true; s.message = 'Stopping'; } },
    start: () => { if (s.running) return null; halt = false;
      Object.assign(s, { running: true, phase: 'starting', old_crm: false, day: null, message: '', total: 0, done: 0, current: null, spam: [], clean: 0, skipped: [], resume_at: null });
      return run().then(() => { s.phase = 'done'; s.message = ''; }, (e) => { s.phase = e instanceof Stop ? 'stopped' : 'error'; s.message = e instanceof Stop ? '' : e.message; })
        .finally(() => { s.running = false; s.current = null; s.resume_at = null; }); },
  };
}

export function usbPhone() {
  let adb = null;
  const call = (args) => new Promise((ok, no) => { adb = adb || findAdb(); if (!adb) return no(new Error('The Android tool (adb) is not installed on this computer.'));
    execFile(adb, args, { timeout: 40000, encoding: 'utf8', maxBuffer: 2e7, windowsHide: true }, (e, out, err) => {
      if (e && /no devices|not found|unauthorized|offline|more than one/i.test(err || '')) return no(new Error('The phone is not connected. Check the USB cable, then press Start again.'));
      ok(String(out || '')); }); });
  return { sh: (c) => call(['shell', c]), out: (c) => call(['exec-out', c]),
    connected: async () => { try { const l = (await call(['devices'])).split(/\r?\n/).slice(1).map((x) => x.trim().split(/\s+/)).filter((x) => x[1]);
      if (!l.length) return { ok: false, why: 'Phone not connected. Connect it with the USB cable.' };
      if (l.length > 1) return { ok: false, why: 'More than one phone is connected. Leave only the Truecaller phone.' };
      if (l[0][1] !== 'device') return { ok: false, why: 'Unlock the phone and tap Allow on the USB debugging message.' };
      if (!(await call(['shell', 'pm list packages ' + PKG])).includes(PKG)) return { ok: false, why: 'Truecaller is not installed on this phone.' };
      return { ok: true }; } catch (e) { return { ok: false, why: e.message }; } } };
}

export function jainDb(root) {
  const cfg = fs.readFileSync(path.join(root, 'src/core/01-config.js'), 'utf8'), url = /SUPABASE_URL='([^']+)'/.exec(cfg)[1], key = /SUPABASE_KEY='([^']+)'/.exec(cfg)[1];
  const rpc = async (fn, body) => { let p_key; try { p_key = JSON.parse(fs.readFileSync(path.join(root, 'data/number-health/config.json'), 'utf8')).phone_key; } catch { /* told below */ }
    if (!p_key) throw new Error('This computer has no key for saving results.');
    const r = await fetch(url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_key, ...body }), signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.message || 'JainE answered with error ' + r.status); return j; };
  return { fetch: () => rpc('number_health_phone_fetch', {}), list: () => rpc('number_health_phone_list', {}), save: (p_day, p_number, p_result, p_detail) => rpc('number_health_phone_save', { p_day, p_number, p_result, p_detail }) };
}
