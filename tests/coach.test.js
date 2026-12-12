// The Coach's UI is one program split into plain scripts that share one scope (app/coach/*.js, loaded in order by
// index.html, and by old.html while the old layout is kept). These checks keep it that way: every file is loaded, core.js first and runs.js (the boot) last, each
// name is declared once, and nothing a file runs while it loads needs a later file.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const APP = path.join(__dirname, '..', 'app');

test('coach: the UI scripts load in order in one shared scope, each name declared once', () => {
  const onDisk = fs.readdirSync(path.join(APP, 'coach')).filter(f => f.endsWith('.js')).map(f => 'coach/' + f);
  const coachOf = page => [...fs.readFileSync(path.join(APP, page), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  // index.html, and the old layout (old.html) while it is kept
  for (const page of ['index.html', 'old.html'].filter(p => fs.existsSync(path.join(APP, p)))) {
    const list = coachOf(page);
    assert(list.length === onDisk.length && onDisk.every(f => list.includes(f)), page + ' loads every coach file: ' + list.join(', '));
    assert(list[0] === 'coach/core.js' && list[list.length - 1] === 'coach/runs.js', page + ': core.js first, runs.js last: ' + list.join(', '));
    assert(!/<script src="app\.js">/.test(fs.readFileSync(path.join(APP, page), 'utf8')), page + ': the old single file is gone');
  }
  const files = coachOf('index.html');
  // a stand-in for the page: any property, call or assignment works
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: any, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  const declared = new Map();
  for (const f of files) {
    const src = fs.readFileSync(path.join(APP, f), 'utf8');
    for (const m of src.matchAll(/^ {2}(?:async )?(?:function\*? |const |let |var )([A-Za-z_$][\w$]*)/gm)) {
      assert(!declared.has(m[1]) || declared.get(m[1]) === f, `${m[1]} is declared in ${declared.get(m[1])} and ${f}`);
      declared.set(m[1], f);
    }
    try { vm.runInContext(src, ctx, { filename: f }); } catch (e) { throw new Error(`${f} failed while loading: ${e.message}`); }
  }
  assert(declared.size > 500, 'the names were found: ' + declared.size);
});

test('coach: leaving the page pauses "Let the Coach battle" clocks, and coming back carries on from where they were', () => {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const page = { hidden: false, on: [] };
  const document = new Proxy({}, { get: (t, k) => (k === 'hidden' ? page.hidden : k === 'addEventListener' ? (type, fn) => { if (type === 'visibilitychange') page.on.push(fn); } : any[k]) });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document, navigator: any, location: any, localStorage: any, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const fire = hidden => { page.hidden = hidden; page.on.forEach(fn => fn()); };
  const t0 = Date.now();
  const P = vm.runInContext(`GL.battle = { prompt: { at: ${t0} } }; GL.seenAt = ${t0}; GL.pilot = { B: GL.battle, busy: { id: 1, at: ${t0} }, noPick: ${t0}, tried: new Set() }; GL.pilot`, ctx);
  fire(true);
  vm.runInContext('pilotStep({})', ctx);   // hidden: it looks at nothing and gives up on nothing
  assert(vm.runInContext('GL.pilot', ctx) === P, 'still battling while the page is hidden');
  vm.runInContext(`GL.hidAt -= 60000`, ctx);   // a minute in another app
  fire(false);
  const GL = vm.runInContext('GL', ctx);
  for (const [name, at] of [['the press in flight', P.busy.at], ['the wait for a pick', P.noPick], ['the stillness before a B', GL.seenAt], ["the turn's prompt", GL.battle.prompt.at]])
    assert(at - t0 >= 60000 && at - t0 < 65000, `${name} doesn't count the minute away: ${at - t0} ms`);
  assert(!GL.hidAt, 'the clock is running again');
  fire(false);   // a second "shown" changes nothing
  assert(P.busy.at - t0 < 65000, 'no double shift');
});
