// The backups list in a browser, on a phone (OnePlus 15 shape): the cleanup, Keep, swiping a save away and Undo, on
// the old page and the new layout. No game file is needed: the saves are made up here (empty finished saves with a
// trainer ID), and the Claude account is a stand-in kept in the page's localStorage, so what the app writes to it can
// be read back. Prints what it checked; exits 1 if anything is off.
//   node tools/saves_check.js [OUT_DIR]       (OUT_DIR: also take screenshots there)
// Options (environment): PAGE=old|next (default both), SHAPE=portrait|landscape (default both), FONTS=DIR as in
// tools/phone_check.js.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..', 'app');
const CALC = path.join(path.dirname(require.resolve('@smogon/calc/package.json')), 'dist');
const OUT = process.argv[2] || null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.json': 'application/json', '.js': 'text/javascript', '.png': 'image/png', '.wasm': 'application/wasm', '.css': 'text/css' };

/** The stand-in for claude.use('db') and claude.use('user'): documents by path in localStorage, enough of the API for
 *  the Coach and the Play screen (doc, collection, get, set, delete, onSnapshot, orderBy/limit). */
function stubAccount() {
  const KEY = 'stub-db';
  const all = () => JSON.parse(localStorage.getItem(KEY) || '{}');
  const save = m => localStorage.setItem(KEY, JSON.stringify(m));
  const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const snap = (p, v) => ({ id: p.split('/').pop(), exists: v !== undefined, data: () => clone(v), metadata: { fromCache: false, hasPendingWrites: false }, ref: ref(p) });
  function ref(p) {
    return {
      id: p.split('/').pop(), path: p,
      get: async () => snap(p, all()[p]),
      set: async v => { const m = all(); m[p] = clone(v); save(m); },
      delete: async () => { const m = all(); delete m[p]; save(m); },
      collection: n => col(p + '/' + n),
    };
  }
  function query(p) {
    const docs = () => Object.entries(all()).filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, v]) => snap(k, v));
    const qs = () => { const d = docs(); return { docs: d, size: d.length, empty: !d.length, forEach: f => d.forEach(f), docChanges: () => [], metadata: { fromCache: false } }; };
    const q = { get: async () => qs(), onSnapshot: cb => { setTimeout(() => cb(qs()), 0); return () => {}; }, orderBy: () => q, limit: () => q, where: () => q };
    return q;
  }
  function col(p) { return Object.assign(query(p), { path: p, doc: id => ref(p + '/' + id) }); }
  const db = { doc: ref, collection: col };
  const user = { id: async () => 'tester', isOwner: async () => true, can: async () => true };
  window.claude = { use: async n => (n === 'db' ? db : n === 'user' ? user : null) };
}

const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(APP, p);
  if (!f.startsWith(APP) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(f);
  if (p === '/index.html') body = Buffer.from('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>' + body.toString() + '</body></html>');
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'text/html; charset=utf-8' });
  res.end(body);
}).listen(0, async () => {
  const port = srv.address().port;
  const browser = await chromium.launch();
  const UA = 'Mozilla/5.0 (Linux; Android 16; OnePlus 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
  const shapes = [['portrait', { width: 424, height: 860 }], ['landscape', { width: 900, height: 396 }]];
  let bad = 0;
  const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
  for (const pageName of ['old', 'next']) {
    if (process.env.PAGE && process.env.PAGE !== pageName) continue;
    for (const [shape, viewport] of shapes) {
      if (process.env.SHAPE && process.env.SHAPE !== shape) continue;
      const tag = `${pageName} ${shape}`;
      const errors = [];
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, reducedMotion: 'reduce' });
      await ctx.addInitScript(stubAccount);
      const page = await ctx.newPage();
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', e => errors.push(String(e)));
      await page.route('https://cdn.jsdelivr.net/npm/@smogon/calc@0.12.0/dist/**', route => route.fulfill({ status: 200, contentType: 'text/javascript',
        body: fs.readFileSync(path.join(CALC, route.request().url().split('/dist/')[1])) }));
      const FONTS = process.env.FONTS;
      await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: FONTS ? fs.readFileSync(path.join(FONTS, 'fonts.css')) : '' }));
      if (FONTS) await page.route('https://fonts.gstatic.com/**', r => r.fulfill({ status: 200, contentType: 'font/woff2',
        body: fs.readFileSync(path.join(FONTS, new URL(r.request().url()).pathname.slice(1).replace(/\//g, '_'))) }));
      const shot = async name => { if (!OUT) return; const f = path.join(OUT, `${pageName}_${shape}_${name}.png`); await page.screenshot({ path: f }); console.log('     ', name, '->', f); };
      const url = `http://localhost:${port}/${pageName === 'next' ? 'next.html' : ''}`;
      try {
        await page.goto(url, { waitUntil: 'load' });
        await page.waitForSelector('[data-p="rom"]', { timeout: 20000 });
        // Run A (trainer 0xA0A0): 24 backups an hour apart, a badge every 4 (0..5); the older 12 from before backups
        // carried their run and PC check, the oldest-but-one marked Keep. Run B: 3. In the account: the newest 5 of
        // run A, and 2 older ones of run A only there. A PC repair from before all of them (it reaches the account).
        const plan = await page.evaluate(async () => {
          const RS = window.RRSaves, H = 3600e3, now = Date.now();
          const make = (tid, counter) => {
            const b = new Uint8Array(RS.SAVE_SIZE), v = new DataView(b.buffer);
            for (let k = 0; k < 14; k++) {
              const o = 14 * 0x1000 + k * 0x1000;
              v.setUint16(o + 0xFF4, k, true); v.setUint32(o + 0xFF8, 0x08012025, true); v.setUint32(o + 0xFFC, counter, true);
            }
            v.setUint32(14 * 0x1000 + 0x0A, tid, true);
            return b;
          };
          const at = i => now - (40 - i) * H;
          const recs = [];
          for (let i = 0; i < 24; i++) {
            const r = { at: at(i), counter: i + 1, sha: 'a' + i, from: 'game', party: [], badges: Math.floor(i / 4), bytes: make(0xA0A0, i + 1).buffer };
            if (i >= 12) { r.run = 0xA0A0; r.pc = 'ok'; }
            if (i === 1) r.keep = true;
            recs.push(r);
          }
          for (let i = 0; i < 3; i++) recs.push({ at: at(30 + i) + 1000, counter: i + 1, sha: 'b' + i, from: 'game', party: [], badges: 0, run: 0xB0B0, pc: 'ok', bytes: make(0xB0B0, i + 1).buffer });
          await new Promise((res, rej) => {
            const q = indexedDB.open('rr-play', 1);
            q.onsuccess = () => {
              const t = q.result.transaction(['saves', 'kv'], 'readwrite');
              for (const r of recs) t.objectStore('saves').put(r);
              t.objectStore('kv').put({ name: 'test.gba', size: 1, sha1: 'test', known: 'Radical Red 4.1' }, 'rom');
              t.objectStore('kv').put([{ at: now - 100 * H, tid: 0xA0A0 }], 'pcRepairs');
              t.oncomplete = () => res(); t.onerror = () => rej(t.error);
            };
            q.onerror = () => rej(q.error);
          });
          const base = 'data/users/tester/play';
          const m = JSON.parse(localStorage.getItem('stub-db') || '{}');
          const index = [];
          for (const r of recs.slice(19, 24)) index.push({ id: 's' + r.at, at: r.at, counter: r.counter, sha: r.sha, party: [], badges: r.badges, pc: 'ok', run: 0xA0A0, from: 'game' });
          for (let k = 0; k < 2; k++) {
            const t = now - (50 - k) * H, packed = await RS.pack(make(0xA0A0, 100 + k));
            m[base + '/saves/s' + t] = { at: t, counter: 100 + k, sha: 'c' + k, rom: null, from: 'game', z: packed.z, data: packed.data };
            index.push({ id: 's' + t, at: t, counter: 100 + k, sha: 'c' + k, party: [], badges: 0, from: 'game' });   // no run or PC check: read from the doc
          }
          for (const r of recs.slice(19, 24)) { const p = await RS.pack(new Uint8Array(r.bytes)); m[base + '/saves/s' + r.at] = { at: r.at, counter: r.counter, sha: r.sha, rom: null, from: 'game', z: p.z, data: p.data }; }
          m[base + '/meta/index'] = { saves: index.sort((a, b) => b.at - a.at) };
          localStorage.setItem('stub-db', JSON.stringify(m));
          return { keepAt: recs[1].at, newest: recs[23].at, oldestCloud: now - 50 * H };
        });
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('[data-p="new"]', { state: 'attached', timeout: 30000 });
        if (pageName === 'next') { await page.click('[data-nx="others"]'); }
        else { await page.click('.play-old summary'); }
        // 29 backups: run A keeps its newest 10 (14..23), the newest at badge counts 2, 1, 0 (11, 7, 3) and the kept
        // one (1); run B its 3. 17 in all. Newest first, the rows are run B's 3, then run A's 23, 22, 21, …
        const count = () => page.evaluate(() => document.querySelectorAll('.play-saves li').length);
        const idb = () => page.evaluate(() => new Promise(res => { const q = indexedDB.open('rr-play', 1); q.onsuccess = () => { const t = q.result.transaction('saves'); const r = t.objectStore('saves').getAll(); r.onsuccess = () => res(r.result.map(x => ({ at: x.at, keep: !!x.keep, run: x.run }))); }; }));
        const cloud = () => page.evaluate(() => { const m = JSON.parse(localStorage.getItem('stub-db') || '{}'); const ix = m['data/users/tester/play/meta/index'] || {}; return { saves: ix.saves || [], repairs: ix.repairs || [], docs: Object.keys(m).filter(k => k.startsWith('data/users/tester/play/saves/')) }; });
        let n = 0;
        for (let k = 0; k < 40; k++) { n = await count(); if (n === 17) break; await page.waitForTimeout(250); }
        check(n === 17, `${tag}: the cleanup leaves 17 of 29 backups (got ${n})`);
        const local = await idb();
        check(local.length === 17 && local.some(r => r.at === plan.keepAt && r.keep), `${tag}: this browser keeps 17, the kept one among them (${local.length})`);
        let c = await cloud();
        check(c.saves.length === 5 && c.docs.length === 5 && !c.saves.some(e => e.at <= plan.oldestCloud + 3600e3), `${tag}: the account drops its 2 old ones, list and records (${c.saves.length} listed, ${c.docs.length} records)`);
        check(c.repairs.length === 1, `${tag}: the account learns of the PC repair (${c.repairs.length})`);
        check(await page.evaluate(() => /newest 10 saves/.test(document.querySelector('.play-saves-hint').textContent)), `${tag}: the list says how cleanup works`);
        await shot('list');

        // Keep: on run A's newest (also in the account)
        const rowAt = i => page.evaluate(i => +document.querySelectorAll('.play-saves li')[i].dataset.at, i);
        const third = await rowAt(3);
        await page.click(`.play-saves li[data-at="${third}"] .play-keep`);
        await page.waitForTimeout(300);
        const pressed = await page.getAttribute(`.play-saves li[data-at="${third}"] .play-keep`, 'aria-pressed');
        c = await cloud();
        check(pressed === 'true' && (await idb()).some(r => r.at === third && r.keep) && c.saves.some(e => e.at === third && e.keep), `${tag}: Keep marks it in this browser and the account`);

        // swipe a kept one: it springs back and says why
        const toMiddle = async at => { await page.evaluate(at => document.querySelector(`.play-saves li[data-at="${at}"]`).scrollIntoView({ block: 'center' }), at); await page.waitForTimeout(150); };
        const swipe = async (at, dx) => {
          await toMiddle(at);
          const box = await page.locator(`.play-saves li[data-at="${at}"]`).boundingBox();
          const cdp = await ctx.newCDPSession(page);
          const y = box.y + box.height / 2, x0 = box.x + box.width * 0.75;
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
          for (let s = 1; s <= 8; s++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dx * s / 8, y: y + s }] }); await page.waitForTimeout(16); }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await cdp.detach();
          await page.waitForTimeout(400);
        };
        await swipe(third, -260);
        const undoText = () => page.evaluate(() => { const u = document.querySelector('.play-undo'); return u && !u.hidden ? u.textContent : ''; });
        check((await count()) === 17 && /marked Keep/.test(await undoText()), `${tag}: a kept save can't be swiped away, and it says so`);

        // swipe run A's next one away (also in the account), then Undo
        const fourth = await rowAt(4);
        await swipe(fourth, -260);
        check((await count()) === 16 && /Deleted your save of/.test(await undoText()), `${tag}: swiping a save away hides it, with an Undo (${await count()}, "${await undoText()}")`);
        await shot('undo');
        await page.click('.play-undo [data-p="undo-del"]');
        await page.waitForTimeout(300);
        check((await count()) === 17 && !(await undoText()), `${tag}: Undo brings it back`);

        // swipe it away for good: gone from this browser and the account once the Undo runs out
        const inCloud = (await cloud()).saves.some(e => e.at === fourth);
        await swipe(fourth, 260);
        await page.waitForTimeout(7800);
        c = await cloud();
        check((await count()) === 16 && !(await idb()).some(r => r.at === fourth) && !c.saves.some(e => e.at === fourth) && !c.docs.some(d => d.endsWith('/s' + fourth)) && !(await undoText()),
          `${tag}: after the Undo runs out it is deleted here${inCloud ? ' and in the account' : ''}`);

        // the Delete key on a focused row, then Undo
        const fifth = await rowAt(5);
        await page.focus(`.play-saves li[data-at="${fifth}"]`);
        await page.keyboard.press('Delete');
        await page.waitForTimeout(300);
        check((await count()) === 15 && /Deleted/.test(await undoText()), `${tag}: Delete on a focused save does the same`);
        await page.click('.play-undo [data-p="undo-del"]');
        await page.waitForTimeout(300);
        check((await count()) === 16, `${tag}: and Undo brings it back`);

        // a scroll (up and down) is not a swipe
        const sixth = await rowAt(6);
        await toMiddle(sixth);
        const box = await page.locator(`.play-saves li[data-at="${sixth}"]`).boundingBox();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 40, y: box.y + 10 }] });
        for (let s = 1; s <= 8; s++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 40 + s * 3, y: box.y + 10 - s * 20 }] }); await page.waitForTimeout(16); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
        await page.waitForTimeout(300);
        check((await count()) === 16, `${tag}: scrolling the list deletes nothing`);

        // after a reload the kept one is still kept and the cleanup takes nothing more
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('[data-p="new"]', { state: 'attached', timeout: 30000 });
        if (pageName === 'next') await page.click('[data-nx="others"]'); else await page.click('.play-old summary');
        await page.waitForTimeout(1500);
        check((await count()) === 16 && (await page.getAttribute(`.play-saves li[data-at="${third}"] .play-keep`, 'aria-pressed')) === 'true', `${tag}: after a reload: 16 backups, the kept one still kept`);
      } catch (e) {
        check(false, `${tag}: stopped: ${e.message.split('\n')[0]}`);
        await shot('stopped');
      }
      check(!errors.length, `${tag}: console errors: ${errors.length ? errors.slice(0, 5).join(' | ') : 'none'}`);
      await ctx.close();
    }
  }
  await browser.close();
  srv.close();
  console.log(bad ? `\n${bad} failed` : '\nall passed');
  process.exit(bad ? 1 : 0);
});
