// Phone check before every publish: the Play page on a OnePlus 15 (Android, Chrome), upright and sideways. It serves
// app/ locally, loads your ROM, then either continues a save (the 2nd argument) or starts a new game, and takes
// screenshots of each step. Console errors are printed at the end of each shape: "errors: none" is the goal.
//
// How to run (from the repo root, after `npm install`; Playwright and Chromium come with the cloud container):
//   RR_ROM=/path/to/radicalred.gba node tools/phone_check.js OUT_DIR [path/to/test.sav]
// Options (environment):
//   SHAPE=portrait|landscape   one shape only            WAIT=7000   ms to let the game run before the first shot
//   CONTINUE=1                 press B a few times and shoot the overworld (with a save)
//   TABS=1 TABSHOTS=1          (old only) click every coach tab, print its text (and shoot each)
//   SETTINGS=1                 shoot the settings panel
//   SAVES=1                    shoot the saves panel in the game (MSGOK=1: press OK on a message first)
//   PAGE=old                   the old layout (old.html, kept until 2026-12-26) instead of the Coach's layout
//                              (index.html; PAGE=next, its name while it was built, means the same as no PAGE)
//   MENU=1                     opens ☰, shoots it, opens each of its screens (over the paused game) and shoots it
//                              (on the old layout: opens its Menu and shoots it)
//   SEED=a.sav,b.sav           puts these saves in the browser's backups first (a day and two days old), e.g. a good
//                              backup for the PC repair to bring Pokémon back from
//   PLANTABS=1                 (not old) clicks each planning tab in the panel (Now, Next, Boss, Catches, Party) and
//                              shoots it; checks the game runs on and the left pad stays shown, also after a press
//   ENDRUN=1                   (not old) Run tab, New run, Yes: the run closes and the game resets to the title screen
//   TABS=1                     (not old) the look with the tabs (v143: "Back to the tabs") for all of the above; without
//                              it, PLANTABS switches to them for its part, and MENU opens Look up and each thing in it
//   STATES=1                   (not old) shoots the panel in each game state, from made-up states (tools/next_states.js)
//   GRIP=1                     (not old, upright) drags the bar over the panel up, then down, and shoots each
//   DARK=1                     the phone in dark mode
//   FONTS=DIR                  the real fonts (Pixelify Sans, Inter), saved once into DIR with tools/get_fonts.sh DIR
//   SERVED=1                   serve index.html inside the shell the artifact server puts around it (its own doctype,
//                              head and body; the base style it also added in v50 was removed from the live page)
// app/sprites/ is not in the repo: make it once with `RR_ROM=... python3 -I tools/extract_sprites.py app/sprites`,
// or the pictures show as gaps. Never commit the ROM, saves or sprites.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..', 'app');
const CALC = path.join(path.dirname(require.resolve('@smogon/calc/package.json')), 'dist');
// v54: what in the Coach's panel is cut off, can't be scrolled to, or runs outside its area ('' when everything fits)
const FIT = () => {
  const out = [], name = el => (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : el.tagName.toLowerCase()) + (el.textContent.trim() ? ` "${el.textContent.trim().slice(0, 24)}"` : '');
  const c = document.querySelector('.nx-plan:not([hidden])') || document.querySelector('.nx-box'); if (!c) return 'no panel';
  const scrolls = el => /auto|scroll/.test(getComputedStyle(el).overflowY);
  if (c.scrollHeight > c.clientHeight + 1 && !scrolls(c)) out.push('cut off at the bottom, and it does not scroll');
  const sx = el => { for (let a = el.parentElement; a && a !== c; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX)) return true; return false; };
  const cr = c.getBoundingClientRect();
  for (const el of c.querySelectorAll('*')) {
    const r = el.getBoundingClientRect(), st = getComputedStyle(el); if (!r.width || !r.height || st.visibility === 'hidden' || el.closest('.nx-vh, .vh, .sr-only')) continue;
    { let shut = false; for (let a = el; a && a !== c; a = a.parentElement) { const p = a.parentElement; if (p && p.tagName === 'DETAILS' && !p.open && a.tagName !== 'SUMMARY') shut = true; } if (shut) continue; }
    if ((r.right > cr.right + 1 || r.left < cr.left - 1) && !sx(el)) out.push('runs outside sideways: ' + name(el));
    if (st.overflowX === 'hidden' && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0 && el.textContent.trim()) out.push('text cut: ' + name(el));
  }
  // (v133) every button's words against what's behind them: 4.5 to 1 at least (switched-off ones aside)
  const rgb = c => (/[\d.]+/.test(c) ? c.match(/[\d.]+/g).map(Number) : [0, 0, 0, 0]);
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  for (const b of document.querySelectorAll('button, a.btn')) {
    const r = b.getBoundingClientRect(); if (!r.width || !b.textContent.trim() || b.disabled || getComputedStyle(b).visibility === 'hidden') continue;
    let bg = null; for (let a = b; a && !bg; a = a.parentElement) { const s = getComputedStyle(a); if (a === document.fullscreenElement && rgb(s.backgroundColor)[3] === 0) { bg = [0, 0, 0]; break; }   // full screen: black behind it
      if (s.backgroundImage !== 'none') break; const v = rgb(s.backgroundColor); if (v.length < 4 || v[3] >= .95) bg = v.slice(0, 3); }
    if (!bg) continue;
    const x = lum(rgb(getComputedStyle(b).color).slice(0, 3)), y = lum(bg), k = (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
    if (k < 4.5) out.push(`hard to read (${k.toFixed(1)} to 1): "${b.textContent.trim().slice(0, 30)}"`);
  }
  // scrolled to the end, the last thing in it is in view
  const top = c.scrollTop; c.scrollTop = c.scrollHeight;
  const inFlow = e => { for (let a = e; a && a !== c; a = a.parentElement) { const p = a.parentElement; if (p && p.tagName === 'DETAILS' && !p.open && a.tagName !== 'SUMMARY') return false; const s = getComputedStyle(a); if (/fixed|absolute/.test(s.position) || (a !== e && s.overflowY !== 'visible')) return false; } return true; };
  const kids = [...c.querySelectorAll('*')].filter(e => e.getBoundingClientRect().height && e.children.length === 0 && getComputedStyle(e).visibility !== 'hidden' && inFlow(e));
  const last = kids.length && Math.max(...kids.map(e => e.getBoundingClientRect().bottom)), cb = c.getBoundingClientRect().bottom;
  if (last > cb + 1) { const e = kids.find(k => k.getBoundingClientRect().bottom === last); out.push(`the end can't be reached (${Math.round(last - cb)} px below: ${name(e)} in ${name(e.parentElement)} in ${name(e.parentElement.parentElement)})`); }
  c.scrollTop = top;
  const tabs = [...document.querySelectorAll('.nx-tab')];
  tabs.forEach((t, i) => { if (t.scrollWidth > t.clientWidth + 1) out.push('tab label too wide: ' + t.textContent);
    const n = tabs[i + 1]; if (n && t.getBoundingClientRect().right > n.getBoundingClientRect().left + .5) out.push(`tabs overlap: ${t.textContent}/${n.textContent}`);
    const tr = t.getBoundingClientRect(), rr = t.parentElement.getBoundingClientRect(); if (tr.right > rr.right + 1) out.push('tab off the row: ' + t.textContent); });
  for (const el of document.querySelectorAll('.nx-bar *, .nx-note *')) { const st = getComputedStyle(el); if (el.closest('.nx-vh')) continue;
    if (el.children.length === 0 && el.textContent.trim() && el.scrollWidth > el.clientWidth + 1 && st.overflowX !== 'visible') out.push('bar text cut: ' + name(el)); }
  return [...new Set(out)].join('; ') + ` [box ${Math.round(c.clientHeight)} px tall, content ${c.scrollHeight}]`;
};
const OUT = process.argv[2], ROM = process.env.RR_ROM, SAV = process.argv[3] || null;
const NEXT = process.env.PAGE !== 'old';   // the Coach's layout (index.html); PAGE=old: old.html
const SHELL = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>\n';
if (!OUT || !ROM || !fs.existsSync(ROM)) {
  console.log('usage: RR_ROM=/path/to/rom node tools/phone_check.js OUT_DIR [save.sav]');
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.json': 'application/json', '.js': 'text/javascript', '.png': 'image/png', '.wasm': 'application/wasm', '.txt': 'text/plain', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(APP, p);
  if (!f.startsWith(APP) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(f);
  if (p === '/worker.js') body = Buffer.from(body.toString().replace(/https:\/\/cdn\.jsdelivr\.net/g, ''));
  if (p === '/index.html' && process.env.SERVED) body = Buffer.concat([Buffer.from(SHELL), body]);
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'text/html; charset=utf-8' });
  res.end(body);
}).listen(0, async () => {
  const port = srv.address().port;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  // OnePlus 15: 1272 x 2772 at density 3 is 424 x 924 CSS px; the browser's own bars take some of it
  const UA = 'Mozilla/5.0 (Linux; Android 16; OnePlus 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
  const shapes = [['portrait', { width: 424, height: 860 }], ['landscape', { width: 900, height: 396 }]];
  const only = process.env.SHAPE || '';
  for (const [name, viewport] of shapes) {
    if (only && only !== name) continue;
    const errors = [];
    const ctx = await browser.newContext({ viewport, screen: name === 'portrait' ? { width: 424, height: 924 } : { width: 924, height: 424 },
      deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: UA, reducedMotion: 'reduce', colorScheme: process.env.DARK ? 'dark' : 'light' });
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(String(e)));
    // the page loads @smogon/calc from a CDN; serve the installed copy instead (no network needed)
    await page.route('https://cdn.jsdelivr.net/npm/@smogon/calc@0.12.0/dist/**', route => route.fulfill({ status: 200, contentType: 'text/javascript',
      body: fs.readFileSync(path.join(CALC, route.request().url().split('/dist/')[1])) }));
    // fonts: none (the fallbacks), or the real ones from FONTS, a folder made by tools/get_fonts.sh
    const FONTS = process.env.FONTS;
    await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: FONTS ? fs.readFileSync(path.join(FONTS, 'fonts.css')) : '' }));
    if (FONTS) await page.route('https://fonts.gstatic.com/**', r => r.fulfill({ status: 200, contentType: 'font/woff2',
      body: fs.readFileSync(path.join(FONTS, new URL(r.request().url()).pathname.slice(1).replace(/\//g, '_'))) }));
    const shot = async tag => { const f = path.join(OUT, `${name}_${tag}.png`); await page.screenshot({ path: f }); console.log(name, tag, '->', f); };
    try {
      await page.goto(`http://localhost:${port}/${NEXT ? '' : 'old.html'}`, { waitUntil: 'load' });
      await page.waitForSelector('[data-p="rom"]', { timeout: 20000 });
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-p="rom"]')]);
      await fc.setFiles(ROM);
      await page.waitForSelector('[data-p="new"]', { timeout: 30000 });
      if (process.env.SEED) {
        const seeds = process.env.SEED.split(',').map((f, i) => ({ at: Date.now() - 86400000 * (i + 1), name: path.basename(f), bytes: [...fs.readFileSync(f)] }));
        await page.evaluate(seeds => new Promise((res, rej) => {
          const r = indexedDB.open('rr-play', 1);
          r.onsuccess = () => {
            const t = r.result.transaction('saves', 'readwrite');
            for (const s of seeds) t.objectStore('saves').put({ at: s.at, counter: 0, sha: 'seed-' + s.at, from: 'game', party: [], badges: 0, bytes: new Uint8Array(s.bytes).buffer });
            t.oncomplete = () => res(); t.onerror = () => rej(t.error);
          };
          r.onerror = () => rej(r.error);
        }), seeds);
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('[data-p="new"]', { state: 'attached', timeout: 30000 });   // the new layout keeps it under Other saves
        console.log(name, 'seeded backups:', seeds.map(s => s.name).join(', '));
      }
      await shot('start');
      if (!NEXT && process.env.MENU) {
        await page.click('#menu-btn');
        await page.waitForTimeout(400);
        console.log(name, 'menu version line:', await page.evaluate(() => document.getElementById('menu-ver').textContent));
        await shot('menu');
        await page.click('#menu-btn');
      }
      if (process.env.SETTINGS) {
        await page.click('.play-opts [data-p="settings"]').catch(() => {});
        await page.waitForTimeout(600);
        await shot('settings');
        await page.keyboard.press('Escape').catch(() => {});
      }
      if (SAV) {
        if (NEXT) await page.click('[data-nx="others"]');
        const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.play-opts [data-p="save"]')]);
        await fc2.setFiles(SAV);
        await page.waitForSelector('[data-p="preview-play"]', { timeout: 10000 });
        await page.click('[data-p="preview-play"]');
      } else {
        await page.click('[data-p="new"]');
      }
      const t0 = Date.now();
      await page.waitForTimeout(+(process.env.WAIT || 7000));
      const ask = await page.$(NEXT ? '.nx-acts [data-pc="ask"].primary' : '.lc-ask [data-pc="ask"].primary');
      if (ask) { await ask.click(); await page.waitForTimeout(1500); }
      await shot('game');
      const msg = await page.evaluate(() => { const m = document.querySelector('.play-msg'); return m && !m.hidden ? m.innerText.replace(/\s+/g, ' ') : ''; });
      if (msg) console.log(name, 'message:', msg);
      if (!NEXT && process.env.MENU) {
        // in a game the old page hides its header (and Menu): the version is at the end of the More tab
        await page.locator('.pc-tabs button').filter({ hasText: 'More' }).first().click();
        await page.waitForTimeout(600);
        console.log(name, 'More tab version line:', await page.evaluate(() => { const v = document.querySelector('.more-ver'); return v ? v.textContent : '(none)'; }));
        await shot('more');
        await page.locator('.pc-tabs button').filter({ hasText: 'More' }).first().click();
      }
      if (process.env.CONTINUE) {
        for (let i = 0; i < 3; i++) { await page.keyboard.down('x'); await page.waitForTimeout(120); await page.keyboard.up('x'); await page.waitForTimeout(1500); }
        await page.waitForTimeout(2500);
        await shot('overworld');
      }
      // v143: no tabs (the default) or, with TABS=1, the look with them; lookUp opens one of Look up's six, or a row of its Settings
      const noTabs = () => page.evaluate(() => typeof nxNoTabs === 'function' && nxNoTabs());
      const settle = () => page.waitForTimeout(650);   // the panel drops taps for half a second after it changed by itself
      const lookUp = async (tile, row) => {
        if (!(await page.evaluate(() => nxQ().open === 'index'))) { await settle(); await page.click('.nx-bar [data-nx="index"]'); }
        if (tile) { await page.click(`.nx-tile[data-s="${tile}"]`); await page.waitForTimeout(300); }
        if (row) { await page.click(`.nx-plan .nx-row${row}`); await page.waitForTimeout(300); }
      };
      if (NEXT && process.env.TABS) { await page.evaluate(() => nxSetTabs(true)); await settle(); }
      const NT = NEXT && await noTabs();
      if (process.env.SAVES) {
        // the saves panel over the paused game (its list: Keep, swipe to delete), then closed again
        if (process.env.MSGOK) await page.click('.play-msg [data-p="dismiss"]').catch(() => {});
        if (NT) await lookUp('set', '[data-nx="saves"]');
        else if (NEXT) { await page.click('.nx-bar [data-nx="menu"]'); await page.waitForTimeout(400); await page.click('#nx-menu [data-nx="saves"]'); }
        else await page.click('.play-bar [data-p="saves"]');
        await page.waitForTimeout(1200);
        console.log(name, 'saves panel:', await page.evaluate(() => `${document.querySelectorAll('.play-panel .play-saves li').length} backups, ${document.querySelectorAll('.play-panel .play-keep').length} Keep buttons`));
        await shot('saves');
        await page.click('.play-panel [data-p="close"]');
        await page.waitForTimeout(400);
      }
      if (NT && process.env.MENU) {
        // v143: Look up, its six, and the screens in Settings: all in the panel, the game running, with the bar on top
        const see = async k => {
          const r = await page.evaluate(() => ({ open: nxQ().open, held: document.querySelector('#play').classList.contains('paused'), page: !document.getElementById('nx-page').hidden,
            bar: document.querySelector('.nx-nb').innerText.replace(/\s+/g, ' '), txt: document.getElementById('main').innerText.replace(/\s+/g, ' ').slice(0, 110) }));
          console.log('  look up', k, r.held || r.page ? '(PAUSED OR OVER THE GAME)' : '(in the panel, game running)', `bar "${r.bar}"`, '->', r.txt);
          console.log('     fit:', await page.evaluate(FIT));
          await shot('look-' + k);
        };
        await lookUp(); await see('index');
        for (const k of await page.$$eval('.nx-tile', bs => bs.map(b => b.dataset.s))) { await lookUp(k); await page.waitForTimeout(1200); await see(k); }
        for (const k of ['side', 'check', 'runs']) { await lookUp('set', `[data-go="${k}"]`); await page.waitForTimeout(1200); await see(k); }
        // the bar goes back to the moment
        await page.click('.nx-nb-go'); await page.waitForTimeout(400);
        console.log(name, 'the bar goes back:', await page.evaluate(() => (nxQ().open || document.querySelector('.nx-box').hidden ? 'NO' : 'yes')));
      }
      if (NEXT && !NT && process.env.MENU) {
        await page.click('.nx-bar [data-nx="menu"]');
        await page.waitForTimeout(500);
        console.log(name, 'menu version line:', await page.evaluate(() => { const v = document.querySelector('#nx-menu .nx-ver'); return v ? v.textContent : '(none)'; }));
        await shot('menu');
        const items = await page.$$eval('#nx-menu .nx-menu-list [data-go]', bs => bs.map(b => b.dataset.go));
        for (const go of items) {
          if (!(await page.isVisible('#nx-menu'))) await page.click('.nx-bar [data-nx="menu"]');
          await page.click(`#nx-menu [data-go="${go}"]`);
          await page.waitForTimeout(1500);
          const txt = await page.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' ').slice(0, 120));
          const held = await page.evaluate(() => document.querySelector('#play').classList.contains('paused'));
          // the planning screens (v51) draw in the panel with the game running; the rest open over the paused game
          const inPanel = await page.evaluate(() => !!document.querySelector('.nx-plan #main'));
          console.log('  ', go, inPanel ? (held ? '(IN THE PANEL, GAME PAUSED)' : '(in the panel, game running)') : held ? '(game paused)' : '(GAME RUNNING)', '->', txt);
          await shot('page-' + go);
          await page.click(inPanel ? '.nx-tab[data-t="coach"]' : '[data-nx="back"]');
          await page.waitForTimeout(400);
        }
      }
      if (NEXT && process.env.PLANTABS) {
        // the play screen (v51): each planning tab in the panel, the game running, the left pad shown throughout
        const pad = () => page.evaluate(() => {
          const l = document.querySelector('#play .pad-half.left'); if (!l) return 'no left pad';
          const cs = getComputedStyle(l), r = l.getBoundingClientRect();
          return `left pad ${cs.opacity === '1' && cs.visibility === 'visible' && r.width > 0 ? 'shown' : 'HIDDEN'} (opacity ${cs.opacity}, ${cs.visibility}, ${Math.round(r.width)}x${Math.round(r.height)})`;
        });
        console.log(name, 'start:', await pad());
        if (NT) { await page.evaluate(() => nxSetTabs(true)); await settle(); }
        // the see-through fast-forward key cycles 1× → 2× → 3× → 1× (v54)
        { const sp = []; for (let i = 0; i < 3; i++) { await page.click('.play-screen .nx-ff'); await page.waitForTimeout(200); sp.push(await page.evaluate(() => `${PLAY.speed}× ${document.querySelector('.nx-ff').getAttribute('aria-pressed')} "${document.querySelector('.nx-ff').textContent}"`)); } console.log(name, 'fast-forward taps:', sp.join(' | ')); }
        // v54: where the keys are: fast-forward on the game's top edge, L above-left of the d-pad, Select beside Start
        console.log(name, 'keys:', await page.evaluate(() => {
          const r = q => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? b : null; }, R = b => b ? `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}` : 'none';
          const ff = r('.play-screen .nx-ff'), scr = r('.play-screen'), L = r('[data-k="L"]'), dp = r('.dpad'), sel = r('[data-k="SELECT"]'), st = r('[data-k="START"]');
          return `ff ${R(ff)} (screen ${R(scr)}; centred ${ff && scr ? Math.abs(ff.left + ff.width / 2 - scr.left - scr.width / 2) < 2 : '?'}, see-through ${getComputedStyle(document.querySelector('.nx-ff') || document.body).backgroundColor}); ` +
            `L ${R(L)} d-pad ${R(dp)} (L above it ${L && dp ? L.bottom <= dp.top + 1 && L.left <= dp.left + 8 : '?'}); Select ${R(sel)} Start ${R(st)} (side by side ${sel && st ? Math.abs(sel.top - st.top) < 3 && st.left - sel.right < 20 : '?'}); keys overlapping: ${(() => { const ks = [...document.querySelectorAll('.pad-half [data-k], .pad-half .dpad, .play-screen .nx-ff')].map(e => [e.dataset.k || e.className, e.getBoundingClientRect()]).filter(([, b]) => b.width); const o = []; ks.forEach(([a, x], i) => ks.slice(i + 1).forEach(([b, y]) => { if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) o.push(a + '/' + b); })); return o.join(', ') || 'none'; })()}; bar ${R(r('.nx-bar'))}`;
        }));
        for (const t of await page.$$eval('.nx-tab', bs => bs.map(b => b.dataset.t))) {
          await page.click(`.nx-tab[data-t="${t}"]`);
          await page.waitForTimeout(1500);
          const r = await page.evaluate(() => ({
            paused: document.querySelector('#play').classList.contains('paused'), page: !document.getElementById('nx-page').hidden,
            txt: (document.querySelector('.nx-plan:not([hidden])') || document.querySelector('.nx-box')).innerText.replace(/\s+/g, ' ').slice(0, 110) }));
          console.log('  tab', t, r.paused || r.page ? '(PAUSED OR OVER THE GAME)' : '(game running)', '->', r.txt);
          console.log('     fit:', await page.evaluate(FIT));
          await shot('tab-' + t);
        }
        await page.click('.nx-tab[data-t="coach"]');
        // a press on the d-pad, then a wait: the pad stays shown
        const d = await page.$('#play .pad-half.left .dpad');
        if (d) { const b = await d.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height * 0.2); await page.waitForTimeout(2500); }
        console.log(name, 'after a press:', await pad());
        if (NT) { await page.evaluate(() => nxSetTabs(false)); await settle(); }
      }
      if (NEXT && process.env.ENDRUN) {
        // End run / New run on the play screen (v53): asks first, closes the run, resets the game to the title screen
        const state = () => page.evaluate(() => `run #${S.run.no}, ${S.roster.length} Pokémon, ${S.run.beaten.length} beaten, ${Object.keys(S.run.enc || {}).length} areas; history ${S.history.length}; following ${GL.decided}`);
        console.log(name, 'before:', await state());
        if (NT) await lookUp('end'); else await page.click('.nx-tab[data-t="end"]'); await page.waitForTimeout(500); await shot('run-tab');
        await page.click('[data-nx="end-ask"][data-k="new"]'); await page.waitForTimeout(400); await shot('run-confirm');
        const t0 = Date.now();
        await page.click('[data-nx="end-go"]');
        await page.waitForFunction(() => PLAY && PLAY.playing && !document.querySelector('.nx-end'), null, { timeout: 30000 }).catch(() => {});
        console.log(name, `new game up in ${Date.now() - t0} ms; after:`, await state());
        const t1 = Date.now(); await page.evaluate(() => 1); console.log(name, 'page answers in', Date.now() - t1, 'ms');
        await page.waitForTimeout(6000);
        console.log(name, 'after 6 s of the new game:', await state());
        await shot('new-game');
      }
      if (NEXT && process.env.GRIP && name === 'portrait') {
        // (v112) the drag bar over the panel: up 150 px, then down 300; the game and the panel's sizes, and what's kept
        const sizes = () => page.evaluate(() => { const r = q => Math.round(document.querySelector(q).getBoundingClientRect().height), w = Math.round(document.querySelector('.play-screen').getBoundingClientRect().width);
          return `game ${w}x${r('.play-screen')}, panel ${r('.play-coach')}, kept ${localStorage.getItem('rrcoach:next-panel')}, bar says ${document.querySelector('.nx-grip').getAttribute('aria-valuenow')}%`; });
        console.log(name, 'grip start:', await sizes());
        for (const dy of [-150, 300]) {
          const b = await (await page.$('.nx-grip')).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          await page.mouse.move(x, y); await page.mouse.down();
          for (let i = 1; i <= 6; i++) await page.mouse.move(x, y + dy * i / 6);
          await page.mouse.up(); await page.waitForTimeout(400);
          console.log(name, `grip ${dy > 0 ? 'down' : 'up'} ${Math.abs(dy)}:`, await sizes());
          await shot('grip-' + (dy > 0 ? 'down' : 'up'));
        }
      }
      if (NEXT && process.env.STATES) {
        await page.addScriptTag({ path: path.join(__dirname, 'next_states.js') });
        const states = await page.evaluate(() => (window.nxCheckStates ? Object.keys(window.nxCheckStates) : []));
        if (!states.length) console.log(name, 'STATES: tools/next_states.js gave no states');
        for (const k of states) {
          const r = await page.evaluate(k => window.nxCheckStates[k](), k);
          await page.waitForTimeout(700);
          console.log('  state', k, '->', r);
          console.log('     fit:', await page.evaluate(FIT));
          await shot('state-' + k);
        }
      }
      if (process.env.TABS && !NEXT) {
        const tabs = await page.$$eval('.pc-tabs button, .pc-tabs [role="tab"]', bs => bs.map(b => b.innerText.trim()).filter(Boolean));
        console.log(name, 'tabs:', tabs.join(' | '));
        for (const t of tabs) {
          const btn = page.locator('.pc-tabs button, .pc-tabs [role="tab"]').filter({ hasText: t }).first();
          await btn.click().catch(e => console.log('  could not click', t, e.message.split('\n')[0]));
          await page.waitForTimeout(1200);
          const txt = await page.evaluate(() => (document.querySelector('.pc-body') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 140));
          console.log('  ', t, '->', txt);
          if (process.env.TABSHOTS) await shot('tab-' + t.replace(/\W+/g, ''));
        }
      }
      console.log(name, 'seconds:', ((Date.now() - t0) / 1000).toFixed(1));
    } catch (e) {
      console.log(name, 'STOPPED:', e.message);
      await shot('fail');
    }
    console.log(name, 'errors:', errors.length ? errors.slice(0, 8).join('\n') : 'none');
    await ctx.close();
  }
  await browser.close();
  srv.close();
});
