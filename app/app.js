/* Nuzlocke Coach UI. Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
(function () {
  'use strict';
  const TYPE_COLORS = { Normal: '#a8a77a', Fire: '#ee8130', Water: '#6390f0', Electric: '#f7d02c', Grass: '#7ac74c', Ice: '#96d9d6',
    Fighting: '#c22e28', Poison: '#a33ea1', Ground: '#e2bf65', Flying: '#a98ff3', Psychic: '#f95587', Bug: '#a6b91a', Rock: '#b6a136',
    Ghost: '#735797', Dragon: '#6f35fc', Dark: '#705746', Steel: '#b7b7ce', Fairy: '#d685ad', '???': '#68a090' };
  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const STAT_LABEL = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
  const $ = (sel, root) => (root || document).querySelector(sel);
  const main = $('#main');
  const sheet = $('#sheet');

  let D = null, E = null, SIM = null, ADV = null, SR = null, FLOW = null, STR = null, RP = null;
  /** A fresh run's state: beaten bosses, skipped fights, areas moved past, the team picked in fights with versions. */
  function newRun(no, keep) {
    keep = keep || {};
    return { beaten: [], tms: [], enc: {}, dupes: keep.dupes !== false, checks: [], tutors: !!keep.tutors, no, started: null, starter: null,
      aiChecks: keep.aiChecks || null, bag: [], skipped: [], passed: [], variants: {}, postgame: false, care: !!keep.care, tr: {}, at: null,
      mode: keep.mode === 'normal' ? 'normal' : 'hardcore', prep: keep.prep != null ? keep.prep : null, route: [], sugOff: null, tmNo: [] };
  }
  let SPR = null;   // sprite index (sprites/index.json); without it the page simply shows no sprites
  const S = {
    roster: [], run: newRun(1), history: [], screen: 'coach', routeFilter: 'todo', openArea: null, encTime: null, planBoss: null, example: false, plans: {}, planning: null,
    battle: { boss: null, them: 0, me: null, themHp: 100, meHp: 100, themBoost: {}, meBoost: {}, weather: 'auto', themStatus: '', meStatus: '' },
  };

  // ---------------- small helpers ----------------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function textOn(hex) { const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1b1b1b' : '#ffffff'; }
  function typeChip(t) { const c = TYPE_COLORS[t] || '#888888'; return `<span class="type" style="background:${c};color:${textOn(c)}">${esc(t)}</span>`; }
  function typesHTML(ts) { return `<span class="types">${ts.map(typeChip).join('')}</span>`; }
  function sprEntry(sid) {
    if (!SPR) return null;
    let e = SPR.species[sid];
    if (!e) { const sp = E.sp(sid); const base = sp && D.species.find(x => x.g === sp.g && SPR.species[x.i]); e = base ? SPR.species[base.i] : null; }
    return e;
  }
  function icon(sid, cls) {
    const e = sprEntry(sid); if (!e || e.i == null) return '';
    const c = SPR.iconCols;
    return `<span class="ico ${cls || ''}" style="--x:${e.i % c};--y:${Math.floor(e.i / c)};--icols:${c}" aria-hidden="true"></span>`;
  }
  function front(sid, cls) {
    const e = sprEntry(sid); if (!e || e.f == null) return '';
    const c = SPR.frontCols;
    return `<span class="spr ${cls || ''}" style="--x:${e.f % c};--y:${Math.floor(e.f / c)};--fcols:${c}" aria-hidden="true"></span>`;
  }
  const tmName = t => (t < 120 ? `TM${String(t + 1).padStart(2, '0')}` : `HM${String(t - 119).padStart(2, '0')}`);
  const tmOfItem = id => { const m = /^(TM|HM)(\d+)$/.exec(E.itemName(id) || ''); return m ? (m[1] === 'TM' ? +m[2] - 1 : 119 + +m[2]) : null; };
  const HOW_LABEL = { found: 'found', hidden: 'hidden', gift: 'given', shop: 'sold' };
  function tmWhere(t, max) {
    const list = (D.tmWhere || {})[t] || [];
    if (!list.length) return '';
    const shown = list.slice(0, max || 3).map(([a, how]) => `${a}${how && how !== 'found' ? ' (' + (HOW_LABEL[how] || how) + ')' : ''}`);
    return shown.join(', ') + (list.length > shown.length ? ` +${list.length - shown.length}` : '');
  }
  const NOTABLE_ITEM = /ite$|ite [XY]$| Z$|Stone$|^(Leftovers|Life Orb|Choice |Focus Sash|Eviolite|Assault Vest|Rocky Helmet|Expert Belt|Muscle Band|Wise Glasses|Light Clay|Heavy-Duty Boots|Black Sludge|Air Balloon|Weakness Policy|Sitrus Berry|Lum Berry|Scope Lens|Razor Claw|King's Rock|Quick Claw|Shell Bell|Mystic Water|Charcoal|Miracle Seed|Magnet|Never-Melt Ice|Black Belt|Poison Barb|Soft Sand|Sharp Beak|Twisted Spoon|SilverPowder|Hard Stone|Spell Tag|Dragon Fang|BlackGlasses|Metal Coat|Silk Scarf|Pixie Plate|Loaded Dice|Punch Glove|Mega Ring|Ability|Exp\. Share|Covert Cloak|Clear Amulet)/;
  function hpBar(p) { p = Math.max(0, Math.min(100, p)); return `<div class="hp"><span>HP</span><div class="track"><i class="${p <= 20 ? 'lo' : p <= 50 ? 'mid' : ''}" style="width:${p}%"></i></div></div>`; }
  function pct(x) { return x >= 99.95 ? '100' : x.toFixed(x < 10 ? 1 : 0); }
  function fmtRisk(r) { if (r <= 0) return '0%'; if (r < 0.001) return '<0.1%'; return (100 * r).toFixed(r < 0.1 ? 1 : 0) + '%'; }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function natureText(i) { const n = D.natures[i]; if (!n) return ''; return n.u ? `${n.n} (+${STAT_LABEL[n.u]} −${STAT_LABEL[n.d]})` : `${n.n} (neutral)`; }
  function monName(m) { const s = E.sp(m.s); return m.nick ? `${m.nick} (${s.n})` : s.n; }
  function verdictBadge(m) {
    if (m.verdict === 'safe') return '<span class="verdict v-safe">Safe</span>';
    if (m.verdict === 'ok') return `<span class="verdict v-ok">${fmtRisk(m.risk)} risk</span>`;
    if (m.verdict === 'risky') return `<span class="verdict v-risky">${fmtRisk(m.risk)} risk</span>`;
    return '<span class="verdict v-lose">Loses</span>';
  }
  function moveChip(id, extra) {
    const m = E.mv(id); if (!m) return '';
    const c = TYPE_COLORS[m.t] || '#888888';
    const cat = { P: 'Phys', S: 'Spec', X: 'Status' }[m.k];
    return `<div class="mv"><span class="bar" style="background:${c}"></span><span class="txt"><span class="nm">${esc(m.f)}</span><span class="meta">${esc(m.t)} · ${cat}${m.p ? ' · ' + (m.p === 1 ? 'var' : m.p) : ''}${extra ? ' · ' + extra : ''}</span></span></div>`;
  }
  // your Pokemon battle with Hardcore's ability changes applied
  function specOf(m, extra) {
    const o = { key: m.key, s: m.s, lv: m.lv, nat: m.nat, ab: E.canonAbility(E.hardcoreAbility(m.ab, m.s)), it: m.it || null, mv: (m.mv || []).filter(Boolean) };
    if (Array.isArray(m.iv) && m.iv.length === 6) o.iv = m.iv.slice();
    if (Array.isArray(m.ev) && m.ev.length === 6 && m.ev.some(Boolean)) o.ev = m.ev.slice();
    if (m.statsAt) o.exact = true;
    if (m.noEvo) o.noEvo = true;
    return Object.assign(o, extra || {});
  }
  function alive() { return S.roster.filter(m => m.box !== 'dead'); }
  function party() { return S.roster.filter(m => m.box === 'party'); }
  function milestonesDone() { return D.bosses.filter(b => b.ms && S.run.beaten.includes(b.i)).length; }
  function capNow() { return D.caps[modeNow()][Math.min(milestonesDone(), 17)]; }
  // ---------------- difficulty: Hardcore Mode, or Normal Mode with Minimal Grinding (nuzlocke rules either way) ----------------
  const modeNow = () => (S.run && S.run.mode === 'normal' ? 'normal' : 'hardcore');
  const MODE_NAME = { hardcore: 'Hardcore', normal: 'Normal · Minimal Grinding' };
  let appliedMode = null, appliedRoute = null;
  /** Put the difficulty's boss teams, level caps and rules in place: Normal Mode builds its bosses from the regular
   *  trainer table (b.np), Hardcore from its own table (b.party as loaded); caps by milestone (b.mi). */
  function syncMode() {
    const mode = modeNow(), key = mode + (S.run && S.run.postgame ? '+' : '');
    const rkey = JSON.stringify((S.run && S.run.route) || []);
    if (!D || (appliedMode === key && appliedRoute === rkey)) return;
    if (appliedMode !== key) syncDifficulty(mode, key);
    // the run's own order (run.route): a fight it moves is fought at the cap of the chapter it moves to
    appliedRoute = rkey;
    FLOW = window.createFlow(D, mode, (S.run && S.run.route) || []);
    const caps = D.caps[mode];
    for (const b of D.bosses) if (!b.route) b.cap = caps[b.mi];
    for (const st of FLOW.steps) if (st.kind === 'fight' && !st.g.ms && !st.post) { const c = FLOW.chapters[st.ch]; if (c) for (const i of st.g.members) D.bosses[i].cap = c.cap; }
    ADV.setOrder(FLOW.steps.filter(st => st.kind === 'fight').map(st => ({ m: st.g.members, post: !!st.post, g: st.g })), e => fightOf(e.g));
    // matchups and catch advice worked out for fights at other caps or in another order
    ANSWERS.clear(); CANDS.clear(); CATCH.clear(); PREPV.clear(); planCache = { key: '', plan: null };
  }
  function syncDifficulty(mode, key) {
    if (appliedMode && appliedMode.replace('+', '') !== mode && S.live) dropLive('ended');   // a battle set up for the other difficulty
    appliedMode = key;
    E.setMode(mode, !!(S.run && S.run.postgame));
    const caps = D.caps[mode];
    for (const b of D.bosses) {
      if (b.route) continue;
      if (!b.hp) {
        b.hp = b.party; b.hdbl = b.dbl; b.hv = b.v;
        // the regular trainer table leaves some natures and abilities to the game (a fixed personality value, a random
        // slot): neutral nature and the first ability, as for route trainers
        if (b.np) b.np = b.np.filter(m => E.sp(m.s)).map(m => Object.assign({}, m, { nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0],
          iv: m.iv || [31, 31, 31, 31, 31, 31], mv: (m.mv || []).filter(id => E.mv(id)) }));
      }
      b.party = mode === 'normal' && b.np && b.np.length ? b.np : b.hp;
      b.dbl = mode === 'normal' && b.np && b.np.length ? b.ndbl : b.hdbl;
      if (b.cat === 'rival') b.v = mode === 'normal' ? (b.nv || b.hv) : b.hv;
      b.cap = caps[b.mi];
      if (b.ms) b.capAfter = caps[b.mi + 1];
    }
    // everything worked out for the other difficulty
    CATCH.clear(); CANDS.clear(); CARE = null; planCache = { key: '', plan: null }; S.plans = {};
    TIERS = null; tiersLoading = null;
  }
  /** The next fight on the path (in the run's order): the first you haven't beaten or skipped. */
  function nextBoss() {
    const skipped = new Set(S.run.skipped || []), beaten = new Set(S.run.beaten);
    if (FLOW) {
      const st = FLOW.steps.find(s => s.kind === 'fight' && !s.g.members.some(i => beaten.has(i)) && !skipped.has(s.g.first));
      if (st) return st.g.members.find(i => !beaten.has(i));
    }
    const b = D.bosses.find(b => !b.route && !beaten.has(b.i) && !(FLOW && skipped.has((FLOW.groupOf(b.i) || {}).first)));
    return b ? b.i : D.routeStart - 1;
  }
  /** The Move Relearner in your party menu (won for good in the Cerulean trial): true once the run has passed the trainer
   *  that opens the trial's house, false before, null when the world data can't tell. */
  function hasRelearner() {
    if (!FLOW || !FLOW.sideList) return null;
    const t = (FLOW.sideList().trials || []).find(x => x.tr === 6);
    if (!t || !t.open) return null;
    if (t.open.after === 'start') return true;
    return S.run.beaten.some(i => D.bosses[i].id === t.open.after);
  }
  /** Versions of one fight (the rival's three teams, a leader's alternates); separate Grunts stay separate (flow.js). */
  function variantsOf(i) { return FLOW ? FLOW.variantsOf(i) : [i]; }
  function bossLabel(b) { return `${b.n} (${b.cls})${b.v ? ' · has ' + b.v : ''}${b.dbl ? ' · double' : ''}`; }

  // ---------------- storage: your account (db), or this device ----------------
  const LS_KEY = 'rrcoach:v1';
  /** A stable string for a document body (key order doesn't matter), to recognize the echo of this page's own write. */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(x => canon(x === undefined ? null : x)).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  /** Database snapshots are frozen: the app only ever keeps its own plain copies. */
  const plain = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
  function runFromDoc(run, histLen) {
    return { beaten: Array.isArray(run.beaten) ? run.beaten.slice() : [], tms: Array.isArray(run.tms) ? run.tms.slice() : [], tmNo: Array.isArray(run.tmNo) ? run.tmNo.slice() : [],
      enc: run.enc && typeof run.enc === 'object' ? Object.assign({}, run.enc) : {}, dupes: run.dupes !== false, checks: Array.isArray(run.checks) ? run.checks.slice(-50) : [], tutors: !!run.tutors,
      no: run.no || (histLen + 1), started: run.started || null, starter: run.starter || null, aiChecks: run.aiChecks || null, bag: Array.isArray(run.bag) ? run.bag.slice() : [],
      skipped: Array.isArray(run.skipped) ? run.skipped.slice() : [], passed: Array.isArray(run.passed) ? run.passed.slice() : [],
      variants: run.variants && typeof run.variants === 'object' ? Object.assign({}, run.variants) : {}, postgame: !!run.postgame, care: run.care != null ? !!run.care : run.anyItems !== false,
      tr: run.tr && typeof run.tr === 'object' ? Object.assign({}, run.tr) : {}, at: run.at || null, mode: run.mode === 'normal' ? 'normal' : 'hardcore',
      prep: Number.isInteger(run.prep) ? run.prep : null,
      route: Array.isArray(run.route) ? run.route.filter(m => m && typeof m === 'object' && m.at != null).map(m => Object.assign({}, m)) : [],
      sugOff: typeof run.sugOff === 'string' ? run.sugOff : null,
      encKeep: Array.isArray(run.encKeep) ? run.encKeep.slice() : [], loanKeep: Array.isArray(run.loanKeep) ? run.loanKeep.slice() : [],
      goneKeep: Array.isArray(run.goneKeep) ? run.goneKeep.slice() : [], apart: Array.isArray(run.apart) ? run.apart.slice() : [],
      balls: run.balls || null };
  }
  // ---------------- whether the Coach can save to this person's Claude account ----------------
  /** The owner always can, and so can people it's shared with as Editors. Someone it's shared with by link, or as a
   *  Viewer, can use it but not save to their account (a write there is refused), so the Coach keeps their runs and
   *  game saves in their browser instead. The platform says which where it can; where it says nothing (people from
   *  outside the owner's account), one small write to their own private space tells. */
  let accountP = null;
  const REFUSED = ['invalid_argument', 'not_granted', 'permission_denied', 'unauthenticated', 'not_writer'];
  function account() {
    if (!accountP) accountP = (async () => {
      let db = null, user = null;
      try { if (window.claude && claude.use) { [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); } } catch (e) { db = null; }
      const id = user ? await user.id().catch(() => null) : null;
      if (!db || !id) return { db: null, id: null, writable: false, why: db || user ? 'none' : null };
      try {
        if (typeof user.isOwner === 'function' && await user.isOwner()) return { db, id, writable: true };
        if (typeof user.can === 'function' && (await user.can('data.write')) === true) return { db, id, writable: true };
      } catch (e) { /* no answer: the write below decides */ }
      const writable = await canWriteOwn(db, id);
      return { db, id, writable, why: writable ? null : 'view' };
    })();
    return accountP;
  }
  async function canWriteOwn(db, id) {
    const ref = db.doc('data/users/' + id + '/probe');
    try { await Promise.race([ref.set({ at: Date.now() }), new Promise((res, rej) => setTimeout(() => rej({ code: 'timeout' }), 8000))]); }
    catch (e) { return !(e && REFUSED.includes(e.code)); }   // anything else (offline, busy) isn't a no: try as before
    await ref.delete().catch(() => {});
    return true;
  }
  const store = {
    mode: 'loading', ready: false, col: null, unsub: null, timer: null, note: '', why: null,
    loaded: false,
    mine: new Map(),   // document id -> canon() of this page's last write to it (null: deleted)
    async init() {
      const a = await account();
      if (a.writable) {
        this.mode = 'db';
        this.col = a.db.collection('data/users/' + a.id);
        this.timer = setTimeout(() => { this.note = 'Your saved team hasn’t loaded yet. Check your connection.'; renderStatus(); }, 10000);
        this.unsub = this.col.onSnapshot(snap => {
          clearTimeout(this.timer); this.note = '';
          if (!this.loaded) {
            // the first load (and a copy cached from an earlier visit before it): take everything, unless the page
            // has already saved something since
            if (!this.mine.size) this.applyAll(snap);
            if (!snap.metadata || !snap.metadata.fromCache) this.loaded = true;
            this.ready = true;
            render();
            dropLoaners();
            return;
          }
          // after that, what's on the page is the truth: the echoes of its own saves are ignored (replacing the run
          // mid-way through starting a new one, or a battle turn, broke both), and only changes made elsewhere,
          // such as on another device, are applied, one document at a time
          let changed = false;
          for (const ch of snap.docChanges()) {
            const d = ch.doc;
            if (d.metadata && d.metadata.hasPendingWrites) continue;
            const body = ch.type === 'removed' ? null : d.data();
            if (this.mine.has(d.id) && this.mine.get(d.id).includes(body == null ? null : canon(body))) continue;   // one of its own recent saves, even an older one arriving late
            if (this.applyDoc(d.id, body)) changed = true;
          }
          if (changed) render();
        }, err => { clearTimeout(this.timer); this.ready = true; this.note = 'Saving to your account stopped working (' + err.code + '). Reload to try again.'; render(); });
      } else {
        this.mode = 'local'; this.why = a.why;
        this.ready = true;
        try { const v = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (v) { S.roster = v.roster || []; S.history = v.history || []; S.run = Object.assign(newRun(S.history.length + 1), v.run || {}); ADV.setOptions({ tutors: S.run.tutors }); } } catch (e) { /* storage blocked */ }
        render();
        dropLoaners();
      }
    },
    applyAll(snap) {
      const roster = [], history = [];
      let run = { beaten: [] };
      snap.docs.forEach(d => {
        const v = plain(d.data()); if (!v) return;
        if (d.id === 'run') run = Object.assign(run, v);
        else if (d.id.startsWith('mon-')) roster.push(Object.assign(v, { key: d.id }));
        else if (d.id.startsWith('hist-')) history.push(Object.assign(v, { id: d.id.slice(5) }));
      });
      S.history = history.sort((a, b) => (b.ended || 0) - (a.ended || 0));
      roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      if (!S.example || roster.length) { S.roster = roster; S.example = false; }
      S.run = runFromDoc(run, history.length);
      ADV.setOptions({ tutors: S.run.tutors });
    },
    /** A change made elsewhere to one document: the run, one Pokemon or one past run. Returns whether anything changed. */
    applyDoc(id, body) {
      if (id === 'run') { if (!body) return false; S.run = runFromDoc(plain(body), S.history.length); ADV.setOptions({ tutors: S.run.tutors }); return true; }
      if (id.startsWith('mon-')) {
        const i = S.roster.findIndex(m => m.key === id);
        if (!body) { if (i < 0) return false; S.roster.splice(i, 1); return true; }
        const m = Object.assign(plain(body), { key: id });
        if (i >= 0) S.roster[i] = m; else { S.roster.push(m); S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0)); }
        return true;
      }
      if (id.startsWith('hist-')) {
        const hid = id.slice(5), i = S.history.findIndex(h => h.id === hid);
        if (!body) { if (i < 0) return false; S.history.splice(i, 1); return true; }
        const h = Object.assign(plain(body), { id: hid });
        if (i >= 0) S.history[i] = h; else S.history.push(h);
        S.history.sort((a, b) => (b.ended || 0) - (a.ended || 0));
        return true;
      }
      return false;
    },
    /** Write one document, remembering what was written so its echo isn't mistaken for a change from elsewhere. */
    remember(id, v) { const a = (this.mine.get(id) || []).concat([v]).slice(-12); this.mine.set(id, a); },
    async put(id, body) { this.remember(id, canon(body)); await this.col.doc(id).set(body); },
    async drop(id) { this.remember(id, null); await this.col.doc(id).delete(); },
    saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify({ roster: S.roster, run: S.run, history: S.history })); } catch (e) { this.note = 'This browser blocked saving.'; } },
    async saveHist(h) {
      if (this.mode === 'db') { try { const body = plain(Object.assign({}, h, { id: undefined })); await this.put('hist-' + h.id, body); } catch (e) { flash('Couldn’t save the run to your history (' + e.code + ').'); } }
      else this.saveLocal();
    },
    async deleteHist(id) {
      if (this.mode === 'db') { try { await this.drop('hist-' + id); } catch (e) { flash('Couldn’t delete (' + e.code + ').'); } }
      else this.saveLocal();
    },
    async saveMon(m) {
      if (S.example) return;
      const body = { s: m.s, nick: m.nick || '', lv: m.lv, nat: m.nat, ab: m.ab, it: m.it || null, mv: m.mv, box: m.box, met: m.met || '', ord: m.ord || Date.now(), pid: m.pid || null, died: m.died || null, noEvo: !!m.noEvo,
        iv: m.iv || null, ev: m.ev || null, ivGuess: !!m.ivGuess, statsAt: m.statsAt || null, born: m.born || null };
      if (this.mode === 'db') { try { await this.put(m.key, plain(body)); } catch (e) { flash('Couldn’t save to your account (' + e.code + ').'); } }
      else this.saveLocal();
    },
    async deleteMon(key) {
      if (S.example) return;
      if (this.mode === 'db') { try { await this.drop(key); } catch (e) { flash('Couldn’t delete (' + e.code + ').'); } }
      else this.saveLocal();
    },
    /** The battle logs: a folder of their own under your account (logs/fights), so the page doesn't load them on every
     *  visit. One document per live battle, rewritten after each turn you report; one write at a time. */
    fq: Promise.resolve(), fightNote: false,
    fightsCol() { return this.col.doc('logs').collection('fights'); },
    saveFight(doc) {
      if (S.example) return this.fq;
      if (this.mode !== 'db') {
        try { const k = LS_KEY + ':fights', all = JSON.parse(localStorage.getItem(k) || '[]').filter(d => d.key !== doc.key); all.push(doc); localStorage.setItem(k, JSON.stringify(all.slice(-25))); } catch (e) { /* storage blocked */ }
        return this.fq;
      }
      const body = plain(doc);
      this.fq = this.fq.then(() => this.fightsCol().doc(doc.key).set(body)).catch(e => {
        if (!this.fightNote) { this.fightNote = true; flash('Couldn’t save this battle’s log (' + ((e && e.code) || 'error') + ').'); }
      });
      return this.fq;
    },
    /** Your saved battle logs, newest first. */
    async loadFights() {
      if (this.mode !== 'db') { try { return JSON.parse(localStorage.getItem(LS_KEY + ':fights') || '[]').reverse(); } catch (e) { return []; } }
      const snap = await this.fightsCol().orderBy('started', 'desc').limit(100).get();
      return snap.docs.map(d => Object.assign(plain(d.data()), { key: d.id }));
    },
    async saveRun() {
      if (S.example) return;
      if (!S.run.started && S.roster.length) S.run.started = Math.min(...S.roster.map(m => m.ord || Date.now()));
      if (this.mode === 'db') { try { await this.put('run', plain({ beaten: S.run.beaten, tms: S.run.tms || [], enc: S.run.enc || {}, dupes: S.run.dupes !== false, checks: (S.run.checks || []).slice(-50), tutors: !!S.run.tutors, aiChecks: S.run.aiChecks || null, bag: S.run.bag || [],
        no: S.run.no || 1, started: S.run.started || null, starter: S.run.starter || null,
        skipped: S.run.skipped || [], passed: S.run.passed || [], variants: S.run.variants || {}, postgame: !!S.run.postgame, care: !!S.run.care, tr: S.run.tr || {}, at: S.run.at || null, mode: modeNow(),
        prep: S.run.prep != null ? S.run.prep : null, route: S.run.route || [], sugOff: S.run.sugOff || null, tmNo: S.run.tmNo || [],
        encKeep: S.run.encKeep || [], loanKeep: S.run.loanKeep || [], goneKeep: S.run.goneKeep || [], apart: S.run.apart || [], balls: S.run.balls || null })); } catch (e) { flash('Couldn’t save progress (' + e.code + ').'); } }
      else this.saveLocal();
    },
  };
  // ---------------- messages and celebrations ----------------
  const REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let toastTimer = null;
  /** Overlays (the Pokémon sheet, messages, celebrations, questions) go where they can be seen: inside whatever is full
   *  screen (the Play page, which holds every screen), else the page. */
  const overlayRoot = () => document.fullscreenElement || document.body;
  function homeOverlays() { const root = overlayRoot(); for (const id of ['sheet', 'toast', 'cele', 'ask']) { const el = document.getElementById(id); if (el && el.parentNode !== root) root.appendChild(el); } }
  document.addEventListener('fullscreenchange', homeOverlays);
  /** A message in a game-style text box that slides up from the bottom, then goes away. */
  function flash(msg) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status');
      el.onclick = () => el.classList.remove('on');
      overlayRoot().appendChild(el);
    }
    el.textContent = msg;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 4500);
  }
  let celeTimer = null;
  /** A moment worth marking (a catch, a win, the Hall of Fame), over the page; tap or wait to go on. */
  function celebrate(html, ms, cls) {
    let el = $('#cele');
    if (!el) {
      el = document.createElement('div'); el.id = 'cele'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite');
      el.onclick = () => closeCele();
      overlayRoot().appendChild(el);
    }
    el.className = 'cele ' + (cls || '');
    el.innerHTML = `<div class="cele-card">${html}<span class="cele-tap">Tap to continue</span></div>`;
    el.hidden = false; void el.offsetWidth; el.classList.add('on');
    clearTimeout(celeTimer); celeTimer = setTimeout(closeCele, REDUCE ? Math.min(ms, 2600) : ms);
  }
  let celeWaiters = [];
  function closeCele() {
    const el = $('#cele'); if (!el) return;
    el.classList.remove('on'); clearTimeout(celeTimer);
    setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; el.innerHTML = ''; } }, 260);
    const w = celeWaiters; celeWaiters = []; setTimeout(() => w.forEach(f => f()), 280);
  }
  /** Resolves once no celebration is on screen. */
  function afterCele() { const el = $('#cele'); return el && el.classList.contains('on') ? new Promise(r => celeWaiters.push(r)) : Promise.resolve(); }
  function celebrateCatch(sid, how) {
    const sp = E.sp(sid); if (!sp) return;
    const line = how === 'starter' ? `You chose ${sp.n}!` : how === 'gift' ? `You received ${sp.n}!` : `Gotcha! ${sp.n} was caught!`;
    const sub = how === 'starter' ? 'Your partner for this run.' : how === 'box' ? 'Sent to your box.' : 'Added to your party.';
    celebrate(`<div class="catch-scene"><div class="catch-mon">${front(sid, 'x2')}</div><div class="pball" aria-hidden="true"><i></i></div>
        <div class="stars" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map(k => `<i style="--k:${k}"></i>`).join('')}</div></div>
      <div class="cele-text">${esc(line)}</div><div class="cele-sub">${esc(sub)}</div>`, 3600, 'is-catch');
  }
  function celebrateWin(b, capBefore, capAfter, dead) {
    const badge = b.ms && /Badge/.test(b.ms) ? b.ms : null;
    celebrate(`<div class="cele-kicker">${esc(b.cls)} ${esc(b.n)} was defeated!</div>
      ${badge ? `<div class="badge-big">${badgeSVG(badge)}</div><div class="cele-text">You earned the ${esc(badge)}!</div>` : `<div class="cele-text">${b.ms ? 'Milestone cleared!' : 'Victory!'}</div>`}
      ${capAfter !== capBefore ? `<div class="capchg">Level cap <b class="from">${capBefore}</b> → <b class="to">${capAfter}</b></div>` : ''}
      ${dead.length ? `<div class="lost">${dead.map(m => `<span class="t">${icon(m.s)}<span>${esc(monShort(m))}</span></span>`).join('')}<span class="small muted">fainted</span></div>` : '<div class="cele-sub">No losses.</div>'}`,
    badge || capAfter !== capBefore ? 4400 : 2600, 'is-win');
  }
  function celebrateHoF() {
    const team = party().length ? party() : alive().slice(0, 6);
    celebrate(`<div class="cele-kicker">Welcome to the Hall of Fame!</div>
      <div class="hof">${team.map((m, k) => `<span class="hof-mon" style="--k:${k}">${front(m.s)}<span>${esc(monShort(m))}<small>Lv ${m.lv}</small></span></span>`).join('')}</div>
      <div class="cele-text">Run #${S.run.no || S.history.length + 1} beat the Champion.</div>`, 7000, 'is-hof');
  }
  /** The eight gym badges as small shapes in their colors (off: an outline). */
  function badgeSVG(name, off) {
    const k = BADGES.indexOf(name);
    const star = (n, r1, r2) => Array.from({ length: n * 2 }, (_, i) => { const a = Math.PI * i / n - Math.PI / 2, r = i % 2 ? r2 : r1; return `${(12 + r * Math.cos(a)).toFixed(1)},${(12 + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
    const shapes = [
      '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/>',
      '<path d="M12 2c4 6 7 9.5 7 13a7 7 0 0 1-14 0c0-3.5 3-7 7-13z"/>',
      `<polygon points="${star(8, 11, 5)}"/>`,
      '<circle class="p1" cx="12" cy="6.5" r="5"/><circle class="p2" cx="17.5" cy="12" r="5"/><circle class="p3" cx="12" cy="17.5" r="5"/><circle class="p4" cx="6.5" cy="12" r="5"/><circle class="c" cx="12" cy="12" r="3"/>',
      '<path d="M12 21C5 15 2 11.5 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 3.5-3 7-10 13z"/>',
      '<circle cx="12" cy="12" r="10"/><circle class="c" cx="12" cy="12" r="4.5"/>',
      '<path d="M12 1c2.5 4.5 7 7.5 7 13a7 7 0 0 1-14 0c0-3 1.4-5.2 3-6.8.3 2 1.3 3.2 2.4 3.6C9.6 7.6 10.5 4 12 1z"/>',
      '<path d="M12 1l9 11-9 11-9-11z"/>',
    ];
    return `<svg viewBox="0 0 24 24" class="badge b${k}${off ? ' off' : ''}" role="img" aria-label="${esc(name)}${off ? ' (not yet)' : ''}">${shapes[k] || '<circle cx="12" cy="12" r="10"/>'}</svg>`;
  }
  function badgesHTML() {
    const got = new Set(D.bosses.filter(b => b.ms && /Badge/.test(b.ms) && S.run.beaten.includes(b.i)).map(b => b.ms));
    return `<div class="badges" aria-label="Badges: ${got.size} of 8">${BADGES.map(n => badgeSVG(n, !got.has(n))).join('')}</div>`;
  }

  function renderStatus() {
    const el = $('#status'); if (!el || !D) return;
    const nb = D.bosses[nextBoss()];
    const where = S.example ? '<span class="pill warn">Example team, not saved</span>'
      : store.mode === 'db' ? '<span class="pill">Saved to your account</span>'
      : store.mode === 'local' ? `<span class="pill warn">${store.why === 'view' ? 'Saved in this browser only (view access)' : 'Saved on this device only'}</span>` : '<span class="pill">Loading…</span>';
    const ml = $('#mode-line'); if (ml) ml.textContent = `Radical Red 4.1 · ${MODE_NAME[modeNow()]}`;
    el.innerHTML = `<span class="pill cap">Cap ${capNow()}</span><span class="pill">${modeNow() === 'normal' ? 'Normal' : 'Hardcore'}</span><span class="pill">Next: ${esc(nb.n)}</span>${where}` +
      (store.note ? `<span class="pill warn">${esc(store.note)}</span>` : '');
  }

  // ---------------- screens: your run, and the tools in the menu ----------------
  let PLAY = null;
  function ensurePlay() {
    if (!PLAY && window.createPlay) { try { PLAY = window.createPlay({ D, SR, onLive, onView, account, onPilot, onKeys }); } catch (e) { PLAY = null; } }
    return PLAY;
  }
  // ---------------- the Play page's panel: the live strip, the tabs, and the screen open in them ----------------
  // The Play page is the Coach's only page: the game (or how to start it) and this panel, under the game in portrait,
  // beside it in landscape. The strip on top follows the game; the tabs open every screen of the Coach in the panel, so
  // the game stays where it is. In portrait on a phone a screen takes the touch pad's place while it's open; 🎮, or
  // tapping the open tab again, brings the pad back.
  const TABS = [['pad', '🎮'], ['coach', 'Coach'], ['run', 'Run'], ['team', 'Team'], ['areas', 'Areas'], ['fight', 'Fights'], ['more', 'More']];
  const MORE_SCREENS = ['side', 'check', 'runs'];
  let DOCK = null;
  /** The panel, made once: the strip, the tabs, and the body holding the Coach's sheet and the screens (#main). */
  function dock() {
    if (DOCK) return DOCK;
    if (!ensurePlay()) return null;
    const el = PLAY.coachEl; if (!el) return null;
    el.innerHTML = '<div class="pc-live"></div><nav class="pc-tabs" aria-label="The Coach"></nav><div class="pc-next" hidden></div><div class="pc-body"><div class="pc-sheet" hidden></div></div>';
    const body = el.querySelector('.pc-body');
    body.appendChild(main);
    DOCK = { el, live: el.querySelector('.pc-live'), tabs: el.querySelector('.pc-tabs'), next: el.querySelector('.pc-next'), body, sheet: el.querySelector('.pc-sheet') };
    el.dataset.wired = '1';
    el.addEventListener('click', onCoachClick);
    el.addEventListener('change', onCoachChange);
    const mq = window.matchMedia ? matchMedia('(orientation: portrait)') : null;
    // turning the phone upright brings the pad back (in landscape it's always there)
    if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (mq.matches) GL.dock = false; paintTabs(); paintSoon(true); });
    return DOCK;
  }
  /** Portrait on a phone with a game up: the panel's screens and the touch pad take turns. */
  function padMode() { return !!(PLAY && PLAY.inGame && PLAY.padOn && window.matchMedia && matchMedia('(orientation: portrait) and (pointer: coarse)').matches); }
  const tabOf = scr => (MORE_SCREENS.includes(scr) ? 'more' : scr);
  /** Whether the Coach's sheet is on screen (its tab is open, and in portrait the pad isn't up instead). */
  const sheetShown = () => S.screen === 'coach' && (!padMode() || GL.dock);
  function paintTabs() {
    const d = DOCK; if (!d) return;
    const pm = padMode(), cur = pm && !GL.dock ? 'pad' : tabOf(S.screen);
    const html = TABS.filter(([k]) => k !== 'pad' || pm).map(([k, label]) => `<button class="pc-tab${k === 'pad' ? ' pad' : ''}" data-pc="tab" data-tab="${k}" aria-pressed="${k === cur}"${k === 'pad' ? ' aria-label="Touch pad" title="Back to the touch pad"' : ''}>${label}</button>`).join('');
    if (d.tabs.innerHTML !== html) d.tabs.innerHTML = html;
    PLAY.dockOpen(!!GL.dock);
  }
  /** The game screen came up or went away: the pad comes up with the game, and the panel says what fits now. */
  function onView(game) {
    GL.dock = false;
    if (!DOCK) return;
    paintTabs();
    paintSoon(true);
    if (!game && S.screen === 'coach') { main.hidden = true; DOCK.sheet.hidden = false; }
  }
  /** The More tab: the Coach's other screens. */
  function renderMore() {
    main.innerHTML = `<section class="card more-list">
      <h2 style="margin:0">More</h2>
      <button class="btn big" data-go="side">Side quests &amp; services<small>trials, gifts, tutors and services, and where they are</small></button>
      <button class="btn big" data-go="check">Quick check<small>any matchup: damage both ways and who moves first</small></button>
      <button class="btn big" data-go="runs">Past runs &amp; starters<small>your runs so far and how each starter does</small></button>
      <button class="btn big" data-go="newrun">Start a new run<small>end this run and start over</small></button>
      ${PLAY && PLAY.inGame ? '<button class="btn big" data-p="saves">Saves &amp; settings<small>your backups, a save for My Boy, sound and the touch pad</small></button>' : ''}
    </section>`;
  }
  // ---------------- PLAY ALONG: the Coach follows the game on the Play screen ----------------
  // The Play screen's game thread reads the game's memory and sends what changed (app/live.js decodes it). Under the game
  // screen the Coach says what matters right now: where you are and whether your encounter there is still open, the fight
  // ahead and your team; for a wild Pokémon, whether it's your encounter (catch it, a dupe, not your first) and which
  // moves can't knock it out; in a trainer battle, the move to make each turn and what their AI will most likely do. Tap
  // it for the details. It keeps your run up to date as you play (team, encounters, faints, wins, badges), each change
  // with an Undo, and asks first when the game's team isn't the run in your Coach.
  let LIVE = null;   // the decoder (live.js), made at boot
  const GL = {
    st: null, party: [], enemy: [], mons: [], box: null, fresh: true,
    area: null, inArea: false,     // the Coach area you're in (inside a house or a gym: the last one you were in)
    battle: null, last: null,      // the battle going on; how the last one ended (shown for a moment)
    lastWild: null, pendingCatch: null, planPick: null,
    notes: [], ask: null,          // what the Coach logged for you (newest first); a question for you
    decided: null,                 // this game: 'follow' (log it into your run), 'no', 'asking', or not yet known
    noFollow: new Set(),           // pids of games you said not to log (this visit)
    ignore: { pid: new Set(), dead: new Set() },   // what you undid, so it isn't logged again this visit
    loanPids: new Set(), loanNoted: false,         // Pokémon a trial lent you (seen this visit); whether the strip said so
    goneAsked: new Set(),                          // run Pokémon missing from the game that the Coach asked about (this visit)
    dock: false, html: '', sheetHtml: '', timer: 0, lastPaint: 0, noteTimer: 0, planTick: 0,   // dock: in portrait, a screen is open in the pad's place
    learn: null,                   // a move the game is offering right now, and the Coach's word on it
    offered: new Map(), grew: new Map(), levels: new Map(),   // per Pokémon: moves the game offered; levels it announced; level and form last seen
    natureTalk: null,              // the Nature Change talking ({ kind: 'offer' | 'pick' | 'done', at })
    textNow: '', ftextNow: '',     // the game's message right now: the battle's, and the overworld's and party menu's
    planWait: { key: '', at: 0, ran: 0 }, tick: 0,           // the next fight's plan, made once your team settles (a 1 s clock)
  };
  const FOLLOW_KEY = 'rrcoach:follow';
  function followPref() { try { return localStorage.getItem(FOLLOW_KEY) !== 'off'; } catch (e) { return true; } }
  function setFollowPref(on) { try { localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off'); } catch (e) { /* this device only */ } }
  /** Whether the Coach writes what happens in the game into your run right now. */
  function following() { return followPref() && GL.decided === 'follow' && store.ready; }
  const spName = s => (E.sp(s) || {}).n || '?';
  const gameName = g => g.nick || spName(g.s);
  const mapKey = st => (st ? st.g + '.' + st.n : '');
  const hpPctOf = (hp, max) => (max ? Math.round(100 * hp / max) : 0);
  const mvName = id => (E.mv(id) || {}).f || '?';

  /** Everything from the game thread comes in here: the status, your party and boxes, the battle and its text. */
  function onLive(m) {
    if (!LIVE || !m || !D) return;
    if (m.type === 'live-reset' || m.type === 'live-stop') { resetLive(m.type === 'live-stop'); return; }
    const prev = GL.st;
    if (m.st) GL.st = LIVE.decodeStatus(m.st);
    const st = GL.st;
    if (m.party) { GL.partyBefore = GL.partyRaw || null; GL.partyRaw = LIVE.party(new Uint8Array(m.party), st ? st.partyN : 6); GL.party = fieldOrder(GL.partyRaw); }
    if (m.enemy) GL.enemy = LIVE.enemyParty(new Uint8Array(m.enemy));
    if (m.mons) { const b = new Uint8Array(m.mons); GL.mons = [0, 1, 2, 3].map(k => LIVE.battler(b, k)); }
    if (m.bx) GL.bx = LIVE.battleExtras(new Uint8Array(m.bx));
    if (m.box) GL.box = LIVE.boxes(new Uint8Array(m.box));
    if (!st) return;
    let now = false;
    if (st.phase === 'overworld') {
      if (st.area) { if (st.area !== GL.area) { GL.area = st.area; now = true; } GL.inArea = true; } else GL.inArea = false;
    }
    if (m.st && st.balls > 0 && !S.run.balls) noteBalls();
    if (st.phase === 'battle' && !GL.battle) { startBattle(); now = true; }
    if (m.text) {
      const s = GL.textNow = LIVE.text(new Uint8Array(m.text));
      // a new move: the battle's level-ups and the evolution scene write here
      const lk = LIVE.learnLine(s);
      if (lk && onLearnText(lk, 'battle', GL.fresh)) now = true;
      if (GL.battle && st.phase === 'battle') {
        // the first look at a game can hold the last battle's final line; only a turn's prompt is sure to be this battle's
        const k = LIVE.battleLine(s);
        if (k && (!GL.fresh || k.kind === 'prompt') && onBattleText(k)) now = true;
      }
    }
    if (st.phase === 'battle') {   // how long the battle has shown the same thing (the Coach's autopilot waits on it)
      const seen = `${st.ctl}|${st.cb2}|${GL.textNow}`;
      if (seen !== GL.seenKey) { GL.seenKey = seen; GL.seenAt = Date.now(); }
    }
    if (m.ftext) {
      // the overworld's and party menu's message: Rare Candy and TM moves, the Move Relearner, the Nature Change
      const s = GL.ftextNow = LIVE.text(new Uint8Array(m.ftext));
      const lk = LIVE.learnLine(s);
      if (lk && onLearnText(lk, 'menu', GL.fresh)) now = true;
      const nk = GL.fresh ? null : LIVE.natureLine(s), was = GL.natureTalk ? GL.natureTalk.kind : null;
      // "Sure thing!" and "One second…" come between picking a nature and the change: the same talk
      const between = !nk && was === 'pick' && /^(Sure thing!|One second)/.test(s);
      if (!between) { GL.natureTalk = nk ? { kind: nk, at: Date.now(), map: mapKey(st) } : null; if (nk !== was) now = true; }
    }
    // the talk's last line stays in the buffer after it ends: leaving the place (the Pokémon Center) ends it too
    if (GL.natureTalk && st.phase === 'overworld' && mapKey(st) !== GL.natureTalk.map) { GL.natureTalk = null; now = true; }
    // YES to "Delete a move…?" opens the summary screen to pick the move to forget: no new line, but the game's screen changes
    const LN = GL.learn;
    if (LN && !LN.done && LN.stage === 'ask' && LN.cb2 != null && st.cb2 !== LN.cb2 && st.phase !== 'title') { LN.stage = 'forget'; now = true; }
    if (GL.battle && st.phase !== 'battle') { endBattle(); now = true; }
    GL.fresh = false;
    if (m.party || m.box || (m.st && !prev)) syncTeam(!!m.box);
    if (m.party) watchLevels();
    if (!GL.tick) GL.tick = setInterval(liveTick, 1000);   // the game sends nothing while you stand still: the waits run on a clock
    if (m.st && prev && st.badges !== prev.badges) syncBadges();
    if (GL.battle) noteFaints(GL.battle);
    // the advice for a turn stays as it was when the turn's prompt came up: the check compares it with what they did
    if (GL.battle && GL.battle.prompt && !GL.battle.turnLines.length && (m.mons || m.bx || m.enemy || m.party || m.st)) refreshAdvice(false);
    paintSoon(now);
  }
  /** Your party in the order the battle counts it (LIVE.battleOrder): while the battle's party menu is open the game
   *  keeps the party in the menu's order, and the battle's indexes (who is out) don't follow it. */
  function fieldOrder(p) {
    const B = GL.battle, st = GL.st;
    if (!B || !st || st.phase !== 'battle') return p;
    const r = LIVE.battleOrder(p, B.fieldKeys, st.cb2 === LIVE.CB2.PARTY);
    B.fieldKeys = r.keys;
    return r.party;
  }
  function resetLive(stopped) {
    if (GL.battle && GL.battle.check && GL.battle.check.ctl && GL.battle.check.ctl.cancel) GL.battle.check.ctl.cancel();
    Object.assign(GL, { st: null, party: [], partyRaw: null, bx: null, enemy: [], mons: [], box: null, fresh: true, battle: null, last: null, ask: null, decided: null, inArea: false, lastWild: null, pendingCatch: null, pilot: null, seenKey: '', seenAt: 0,
      learn: null, offered: new Map(), grew: new Map(), levels: new Map(), natureTalk: null, textNow: '', ftextNow: '', planPick: null });
    GL.ignore = { pid: new Set(), dead: new Set() };
    GL.loanPids = new Set(); GL.loanNoted = false; GL.goneAsked = new Set();
    if (stopped && GL.tick) { clearInterval(GL.tick); GL.tick = 0; }
    if (!stopped) paintSoon(true);
  }

  // ---------------- battles: who, the verdict, each turn ----------------
  function startBattle() {
    const st = GL.st, foe = GL.enemy[0] || null;
    const t = st.trainer ? LIVE.trainerFor(st.opp, GL.enemy) : null;
    GL.last = null;
    if (GL.learn && GL.learn.done) GL.learn = null;
    GL.natureTalk = null;
    GL.battle = {
      kind: st.trainer ? 'trainer' : 'wild', area: st.area || GL.area, t, double: !!st.double,
      started: Date.now(), turn: 0, prompt: null, lines: [], turnLines: [], lastMsg: null, turns: [], checks: [], adv: null, check: null, fainted: new Set(),
      foeS: foe ? foe.s : null, foePid: foe ? foe.pid : null, shiny: foe ? isShiny(foe) : false, encOn: st.trainer ? null : encountersOn(),
      mode: t ? modeOfParty(t.b, GL.enemy) : null, trial: trialBattle(st),
      fieldKeys: GL.party.length ? LIVE.battleOrder(GL.party, null, st.cb2 === LIVE.CB2.PARTY).keys : null,
    };
    if (!st.trainer && foe) GL.lastWild = { pid: foe.pid, s: foe.s, area: GL.battle.area, at: Date.now() };
    const mode = GL.battle.mode;
    if (mode && mode !== modeNow() && !GL.modeAsked && !GL.ask) {
      GL.modeAsked = true;
      const name = x => (x === 'normal' ? 'Normal' : 'Hardcore');
      GL.ask = { kind: 'mode', to: mode, html: `${esc(t.b.n)} has the ${name(mode)} team, so this game is on ${name(mode)}. Your Coach is set to ${name(modeNow())}, which sets boss teams and level caps.`,
        buttons: [['mode', `Switch the Coach to ${name(mode)}`, true], ['dismiss', 'Not now']] };
    }
  }
  /** Your Pokémon that hit 0 HP during the battle (the game can put HP back after a loss, so this is kept as it happens). */
  function noteFaints(B) {
    const st = GL.st; if (!st || st.phase !== 'battle') return;
    for (let k = 0; k < Math.min(st.nb || 2, 4); k += 2) { const bm = GL.mons[k]; if (bm && bm.s && bm.maxHp > 0 && bm.hp === 0 && bm.pid) B.fainted.add(bm.pid); }
    for (const g of GL.party) if (g && g.maxHp > 0 && g.hp === 0 && g.pid) B.fainted.add(g.pid);
  }
  /** Shiny: the game's own test on the personality value and the trainer ID. */
  function isShiny(m) { const p = m.pid >>> 0, o = (m.otid || 0) >>> 0; return (((o >>> 16) ^ (o & 0xFFFF) ^ (p >>> 16) ^ (p & 0xFFFF)) >>> 0) < 8; }
  /** Which difficulty the game's trainer team matches: 'hardcore', 'normal' or null (can't tell). */
  function modeOfParty(b, enemy) {
    const sp = l => (l || []).map(m => m.s).join(','), have = enemy.map(m => m.s).join(',');
    const hc = !!b.party && sp(b.party) === have, nm = !!b.np && sp(b.np) === have;
    return hc && !nm ? 'hardcore' : nm && !hc ? 'normal' : null;
  }
  /** A line of battle text (from live.js battleLine): a new turn's prompt, or a message for the log. True: redraw now. */
  function onBattleText(k) {
    const B = GL.battle;
    if (k.kind === 'prompt') {
      // the same prompt again (back out of the fight menu, or your second Pokémon in a double battle): the same turn
      if (B.prompt && !B.turnLines.length) { B.prompt.who = k.who; return false; }
      closeTurn(B);
      if (GL.learn && GL.learn.done) GL.learn = null;   // the next turn's advice comes first now
      B.turn++;
      B.prompt = { who: k.who, turn: B.turn, at: Date.now() };
      B.adv = null; B.lastMsg = null;
      refreshAdvice(true);
      return true;
    }
    if (B.lastMsg === k.text) return false;   // the same message, redrawn
    B.lastMsg = k.text;
    B.lines.push(k.text); if (B.lines.length > 400) B.lines.shift();
    B.turnLines.push(k.text);
    return false;
  }
  /** HP of everyone (% of max) and who is out, as the saved fight logs keep them. */
  function hpNow() {
    const st = GL.st || {}, idx = st.idx || [];
    const pct = g => (g && g.maxHp > 0 ? Math.round(100 * g.hp / g.maxHp) : 0);
    const slots = GL.party.map((g, i) => (g ? i : -1)).filter(i => i >= 0);
    const hp = { p: slots.map(i => pct(GL.party[i])), a: GL.enemy.map(pct) }, out = { p: [], a: [] };
    for (let k = 0; k < Math.min(st.nb || 2, 4); k++) {
      const bm = GL.mons[k]; if (!bm || !bm.s) continue;
      const side = k % 2 ? 'a' : 'p', ti = side === 'p' ? slots.indexOf(idx[k]) : idx[k];
      if (ti == null || ti < 0 || ti >= hp[side].length) continue;
      out[side].push(ti); hp[side][ti] = pct(bm);
    }
    return { hp, out };
  }
  /** The turn just played: what each side did (from the battle text), against what the Coach expected their AI to do. */
  function closeTurn(B) {
    if (!B.prompt) { B.turnLines = []; return; }
    const lines = B.turnLines.slice(0, 60), adv = B.adv;
    const theirs = lines.map(l => /^The (?:opposing|wild) (.+?) used (.+?)!$/.exec(l)).filter(Boolean).map(x => ({ mon: x[1], move: x[2] }));
    const mine = lines.map(l => /^(?!The (?:opposing|wild) )(.+?) used (.+?)!$/.exec(l)).filter(Boolean).map(x => ({ mon: x[1], move: x[2] }));
    const rec = Object.assign({ t: B.prompt.turn, lines, you: mine.map(x => `${x.mon}: ${x.move}`), foe: theirs.map(x => `${x.mon}: ${x.move}`) }, hpNow());
    if (adv && adv.rec) rec.coach = adv.rec;
    if (adv && adv.predName) {
      rec.pred = [`${adv.predMon}: ${adv.predName}`];
      // the check counts turns where it used a move (a switch shows in the text differently)
      const did = theirs.find(x => x.mon === adv.predMon) || (B.double ? null : theirs[0]);
      if (did && B.kind === 'trainer') {
        const ok = did.move === adv.predName;
        B.checks.push({ turn: B.prompt.turn, mon: did.mon, predicted: adv.predName, actual: did.move, ok, flagged: !ok && ((adv.predAlts || []).some(x => x.name === did.move) || adv.predMaybe === did.move) });
      }
    }
    B.turns.push(rec);
    B.turnLines = [];
  }
  function endBattle() {
    const B = GL.battle, st = GL.st;
    GL.battle = null;
    if (GL.partyRaw) GL.party = GL.partyRaw;   // the party as the game keeps it now (the battle's order no longer counts)
    if (B.check && B.check.ctl && B.check.ctl.cancel) B.check.ctl.cancel();
    if (B.prompt) closeTurn(B);
    const result = st.phase === 'title' ? null : st.result;   // a reset ends a battle with no result
    GL.last = { kind: B.kind, result, t: B.t, foeS: B.foeS, at: Date.now(), checks: B.checks };
    if (!result || !following()) return;
    if (B.kind === 'trainer' && B.t) saveGameFight(B, result);
    const area = B.area, foe = B.foeS;
    // the wild Pokémon: your first encounter in this area, unless the dupes clause lets you skip it
    if (B.kind === 'wild' && area && foe != null) {
      const call = encounterCall(area, foe, B.shiny, B.encOn);
      if (call.kind === 'noballs') addNote(`Wild ${esc(spName(foe))} on ${esc(area)}: no Poké Balls yet, so it didn’t count.`, null);
      // a shiny is a free catch (the shiny clause): caught or not, the area's encounter stays as it was
      if (call.kind === 'shiny') {
        if (result === 'caught') addNote(`Caught a shiny ${esc(spName(foe))}: the shiny clause keeps your encounter on ${esc(area)} ${call.e ? 'as it was' : 'open'}.`, null);
      } else if (call.kind === 'first') {
        if (result === 'caught') {
          const r = S.roster.find(x => x.pid === B.foePid);
          if (r) logCatch(area, r);
          else GL.pendingCatch = { area, pid: B.foePid, s: foe, at: Date.now() };
        } else if (result !== 'drew') {
          const prev = (S.run.enc || {})[area];
          setEnc(area, { s: foe, r: 'failed' });
          const how = { won: 'it fainted', ran: 'you ran', fled: 'it fled', lost: 'you lost', teleported: 'you teleported away', 'mon-teleported': 'it teleported away' }[result] || 'it got away';
          addNote(`Missed ${esc(spName(foe))} on ${esc(area)} (${how}): that was your encounter there.`, () => setEnc(area, prev || null));
        }
      }
    }
    // a trainer you beat: a boss and its milestone (a badge, the level cap), or a trainer along the way
    if (B.kind === 'trainer' && B.t && result === 'won') {
      const b = B.t.b;
      if (b.route) {
        if (!(S.run.tr || {})[b.id]) { setTrainer(b.id, 'won'); store.saveRun(); addNote(`Beat ${esc(b.cls)} ${esc(b.n)}.`, () => setTrainer(b.id, null)); }
      } else if (!S.run.beaten.includes(b.i)) {
        const g = FLOW && FLOW.groupOf ? FLOW.groupOf(b.i) : null, members = g ? g.members : [b.i];
        const before = S.run.beaten.slice(), route = S.run.route, at = S.run.at, capBefore = capNow();
        if (g) routeWon(g);
        S.run.beaten = [...new Set(S.run.beaten.concat(members))];
        S.run.at = null;
        store.saveRun();
        const capAfter = capNow();
        addNote(`Beat ${esc(b.cls)} ${esc(b.n)}${capAfter !== capBefore ? `: level cap ${capBefore} → <b>${capAfter}</b>` : ''}.`, () => { S.run.beaten = before; S.run.route = route; S.run.at = at; });
      }
    }
    // a trial's battle is fought with what it lent you: losing it costs your run nothing, and nothing of yours fainted
    if (B.trial) { if (result === 'lost') addNote('Trial lost: it was fought with lent Pokémon, so your run goes on. Try it again any time.', null); return; }
    if (result === 'lost') GL.ask = { kind: 'lost', html: `You lost${B.t ? ` to ${esc(B.t.b.n)}` : ''}. In a nuzlocke that ends the run.`, buttons: [['endrun', 'Record the end of this run', true], ['dismiss', 'Not now']] };
    markFainted(B);
  }
  /** Your Pokémon at 0 HP: fainted is gone in a nuzlocke. */
  function markFainted(B) {
    if (!following()) return;
    for (const g of GL.party) {
      if (!g || g.maxHp <= 0 || !(g.hp === 0 || (B && B.fainted && B.fainted.has(g.pid))) || GL.ignore.dead.has(g.pid) || isLoaner(g)) continue;
      const r = S.roster.find(x => x.pid === g.pid);
      if (!r || r.box === 'dead') continue;
      const was = r.box;
      r.box = 'dead';
      r.died = { at: Date.now(), before: B && B.t ? `${B.t.b.cls} ${B.t.b.n}` : (B && B.area) || GL.area || '' };
      if (B && B.kind === 'wild' && B.foeS != null) r.died.cause = `a wild ${spName(B.foeS)}`;
      store.saveMon(r);
      addNote(`${esc(monShort(r))} fainted: marked as dead.`, () => { r.box = was; delete r.died; GL.ignore.dead.add(g.pid); store.saveMon(r); });
    }
  }
  /** What a wild Pokémon means for your run here: 'first' (your encounter: catch it), 'dupe' (the dupes clause lets you
   *  skip it), 'done' (you had your encounter here), 'shiny' (the shiny clause: catch it anyway), 'noballs' (no Poké
   *  Balls yet, so it doesn't count), or 'none' (no area). on: whether encounters counted when the battle began. */
  function encounterCall(area, sid, shiny, on) {
    if (!area) return { kind: 'none' };
    if (!(on != null ? on : encountersOn())) return { kind: 'noballs' };
    const e = (S.run.enc || {})[area];
    if (shiny) return { kind: 'shiny', e };
    if (e) return { kind: 'done', e };
    if (S.run.dupes !== false && ownedFamilies().has(familyOf(sid))) return { kind: 'dupe' };
    return { kind: 'first' };
  }
  /** Encounters count once you have Poké Balls (Oak's, after the parcel): before that nothing can be caught. Once seen
   *  they count for the rest of the run (running out of balls later doesn't stop them). A run from before the bag was
   *  read counts as started once it has a catch or a badge. When the bag can't be read: they count, as before. */
  function encountersOn() {
    if (S.run.balls) return true;
    const n = GL.st ? GL.st.balls : null;
    return n > 0 || hadBalls() || n == null;
  }
  function hadBalls() {
    if (Object.values(S.run.enc || {}).some(e => e && e.r === 'caught')) return true;
    if (S.roster.some(r => r.met && r.met !== 'Starter' && D.areas.some(a => a.n === r.met))) return true;   // a wild catch (gifts say "(gift)")
    return !!(GL.st && (GL.st.badgeList || []).length);
  }
  /** Poké Balls in your bag for the first time this run: encounters count from here on. */
  function noteBalls() {
    if (S.run.balls || !GL.st || !(GL.st.balls > 0) || !following()) return;
    const quiet = hadBalls();
    S.run.balls = Date.now();
    store.saveRun();
    if (!quiet) addNote('You have Poké Balls: your encounters count from here on.', null);
  }
  /** A Pokémon you caught in an area is your encounter there, whatever was logged before it (one met before you had Poké
   *  Balls, say). Undo puts the old entry back and leaves it. */
  function reconcileEnc() {
    for (const [area, e] of Object.entries(S.run.enc || {})) {
      if (!e || e.r !== 'failed' || (S.run.encKeep || []).includes(area)) continue;
      const r = S.roster.find(x => x.met === area && x.pid);
      if (!r) continue;
      setEnc(area, { s: r.s, r: 'caught', key: r.key });
      addNote(`${esc(area)}: your encounter is ${esc(monShort(r))}, which you caught there (the ${esc(e.s != null ? spName(e.s) : 'one')} before it didn’t count).`,
        () => { setEnc(area, e); S.run.encKeep = (S.run.encKeep || []).concat(area); store.saveRun(); });
    }
  }
  function logCatch(area, r) {
    GL.pendingCatch = null;
    const prev = (S.run.enc || {})[area];
    if (prev && prev.r === 'caught') return;
    setEnc(area, { s: r.s, r: 'caught', key: r.key });
    addNote(`Caught ${esc(monShort(r))} on ${esc(area)}: logged as your encounter there.`, () => setEnc(area, prev || null));
  }

  // ---------------- your team, kept up to date from the game ----------------
  /** The trials (Viridian, Cerulean, Celadon, Route 5) lend you their Pokémon for one battle: the game puts them in
   *  your party, keeps yours aside and gives them back after. Each lent Pokémon is known by its set (species, level and
   *  moves, as the trial hands it out); the trial's battle by its trainer. */
  const noLoans = { keys: new Set(), byMap: new Map(), trs: new Set() };
  const loanInfo = () => (LIVE ? LIVE.loans() : noLoans), lentSet = m => !!LIVE && LIVE.lentSet(m);
  /** A Pokémon in the game a trial lent you: its set is one a trial lends, or, while the game's trial flags are up on
   *  the trial's map, it is one of that trial's species (a level gained in its battle doesn't hide it). Once seen it
   *  stays known for this visit. */
  function isLoaner(g) {
    if (!g || !g.pid) return false;
    if (GL.loanPids.has(g.pid)) return true;
    const L = loanInfo(), st = GL.st, f = st && st.trial;
    let hit = lentSet(g);
    if (!hit && f && (f.pick || f.view || f.rent)) {
      const t = L.byMap.get(mapKey(st));
      hit = !!t && (t.kind === 'rental' ? f.rent : f.pick || f.view) && t.rentals.some(x => x.s === g.s);
    }
    if (hit) GL.loanPids.add(g.pid);
    return hit;
  }
  /** A trial's battle: its trainer (only trials use them), or you battle with Pokémon a trial lent you. */
  const trialBattle = st => !!(st && st.trainer && loanInfo().trs.has(st.opp)) || GL.party.some(isLoaner);
  /** Trial Pokémon logged into your run as gifts before the Coach knew they were only lent (they joined while they
   *  were in your party): off the team, in one note with an Undo (Undo keeps them for good). */
  function dropLoaners() {
    if (!store.ready || (store.mode === 'db' && !store.loaded) || S.example || !D) return;
    const keep = new Set(S.run.loanKeep || []);
    const lent = S.roster.filter(r => r.pid && !keep.has(r.pid) && (/ \(gift\)$/.test(r.met || '') || r.met === 'From your game') && lentSet(r));
    if (!lent.length) return;
    S.roster = S.roster.filter(r => !lent.includes(r));   // first: saved on this device, the whole team is written
    for (const r of lent) { GL.loanPids.add(r.pid); store.deleteMon(r.key); }
    addNote(`Took ${listAnd(lent.map(r => esc(monShort(r))))} off your team: a trial only lent ${lent.length > 1 ? 'them' : 'it'}.`, () => {
      for (const r of lent) { GL.loanPids.delete(r.pid); if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.loanKeep = [...new Set((S.run.loanKeep || []).concat(lent.map(r => r.pid)))];
    });
    if (S.screen === 'coach') renderStatus(); else render();
  }
  /** Pokémon in your run that your game has in neither its party nor its PC (logged from another save, or a game started
   *  over): asked once, right after a fresh read of the PC, out in the overworld, never while a trial holds your team
   *  aside. Keep is remembered (one at the Day Care, or traded away, is still yours to keep). */
  function askGone(partyPids, boxPids) {
    const st = GL.st, f = (st && st.trial) || {};
    if (GL.ask || !GL.box || GL.battle || !following() || !st || st.phase !== 'overworld' || f.pick || f.view || f.rent) return;
    if (GL.party.some(g => g && isLoaner(g))) return;
    const have = new Set([...partyPids, ...boxPids]);
    if (!S.roster.some(r => r.pid && have.has(r.pid))) return;   // not your run's game
    const keep = new Set([...(S.run.goneKeep || []), ...(S.run.loanKeep || [])]);
    const gone = S.roster.filter(r => r.pid && r.box !== 'dead' && !have.has(r.pid) && !keep.has(r.pid) && !GL.goneAsked.has(r.pid));
    if (!gone.length) return;
    gone.forEach(r => GL.goneAsked.add(r.pid));
    const many = gone.length > 1, names = listAnd(gone.map(r => `${esc(monShort(r))} (Lv ${r.lv || '?'}${r.met ? ', ' + esc(r.met) : ''})`));
    GL.ask = { kind: 'gone', keys: gone.map(r => r.key),
      html: `${names} ${many ? 'are' : 'is'} in your run but not in your game’s party or PC: from another save, or a game started over? Take ${many ? 'them' : 'it'} off your team?`,
      buttons: [['remove', `Take ${many ? 'them' : 'it'} off`, true], ['keep', 'Keep (Day Care, traded…)']] };
    paintSoon(true);
  }
  /** Off your team, with an Undo. A starter from another save hands "Starter" to your game's own (logged as a gift). */
  function dropGone(rs) {
    if (!rs.length) return;
    S.roster = S.roster.filter(r => !rs.includes(r));
    for (const r of rs) { GL.ignore.pid.add(r.pid); store.deleteMon(r.key); }
    let moved = null;
    const fam = new Set(rs.filter(r => r.met === 'Starter').map(r => familyOf(r.s)));
    if (fam.size && !S.roster.some(r => r.met === 'Starter')) {
      const like = S.roster.filter(r => r.box !== 'dead' && / \(gift\)$/.test(r.met || '') && fam.has(familyOf(r.s)));
      if (like.length === 1) { moved = { r: like[0], met: like[0].met }; like[0].met = 'Starter'; store.saveMon(like[0]); }
    }
    addNote(`Took ${listAnd(rs.map(r => esc(monShort(r))))} off your team${moved ? `; your ${esc(monShort(moved.r))} is your starter` : ''}.`, () => {
      for (const r of rs) { GL.ignore.pid.delete(r.pid); if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      if (moved) { moved.r.met = moved.met; store.saveMon(moved.r); }
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.goneKeep = [...new Set((S.run.goneKeep || []).concat(rs.map(r => r.pid)))];
    });
    render();
  }
  /** Should the Coach log this game into your run? Yes when its team is your run's (or your run has no team yet);
   *  when it isn't, it asks first. Waits for your saved run to load. */
  function decideFollow() {
    if (GL.decided || !store.ready) return;
    const mons = GL.party.filter(Boolean).concat(GL.box || []).filter(g => !isLoaner(g));   // what a trial lent says nothing about whose game it is
    if (!mons.length) return;
    if (mons.some(g => GL.noFollow.has(g.pid))) { GL.decided = 'no'; return; }
    if (S.example || !S.roster.length) { GL.decided = 'follow'; return; }
    const pids = new Set(S.roster.map(m => m.pid).filter(Boolean));
    // or one of your run's under a new personality (a Nature Change), by where it was met
    if (mons.some(m => pids.has(m.pid) || S.roster.some(r => r.born && r.box !== 'dead' && LIVE.sameMon(r, m)))) { GL.decided = 'follow'; return; }
    GL.decided = 'asking';
    const like = GL.party.filter(Boolean).filter(g => !isLoaner(g) && claimFor(g)).length;
    const names = alive().slice(0, 4).map(m => esc(monShort(m))).join(', ');
    GL.ask = { kind: 'match', html: `This game isn’t linked to your Coach’s run #${S.run.no || 1}${names ? ` (${names})` : ''}.${like ? ` ${like} of its Pokémon look like yours: logging links them.` : ''} Log this game?`,
      buttons: [['follow', 'Log it in this run', true], ['newrun', 'New run for it'], ['nofollow', 'Just advise']] };
  }
  /** A Pokémon in your run you entered by hand (no link to a game yet) that this one from the game is: same species or
   *  family, the same nickname when both have one. */
  function claimFor(g) {
    const free = S.roster.filter(x => !x.pid && x.box !== 'dead');
    const nick = x => (x.nick || '').toLowerCase(), gn = (g.nick || '').toLowerCase();
    const fits = x => !nick(x) || nick(x) === gn;
    return free.find(x => x.s === g.s && fits(x)) || free.find(x => familyOf(x.s) === familyOf(g.s) && fits(x)) || null;
  }
  /** The stats the game shows (HP, Attack, Defense, Sp. Atk, Sp. Def, Speed), for a Pokémon in your party. */
  const shownStats = g => (g.stats ? [g.maxHp, g.stats.atk, g.stats.def, g.stats.spa, g.stats.spd, g.stats.spe] : null);
  function syncTeam(boxFresh) {
    const st = GL.st;
    if (!st || st.phase === 'title' || st.phase === 'other') return;
    decideFollow();
    if (!following()) return;
    if (S.example) { S.example = false; S.roster = []; }
    dropLoaners();
    // a trial's Pokémon are only lent (the game keeps your team aside meanwhile): they never join your run
    const lent = GL.party.filter(g => g && isLoaner(g));
    if (lent.length && !GL.loanNoted) { GL.loanNoted = true; addNote('Trial Pokémon are only lent, so the Coach leaves them out of your run.', null); }
    const party = GL.party.filter(g => g && !isLoaner(g)), box = (GL.box || []).filter(g => !isLoaner(g));
    if (!party.length && !box.length) return;
    const changed = new Set(), firstEver = !S.roster.length;
    const take = party.map(g => ({ g, where: 'party' })).concat(box.map(g => ({ g, where: 'box' })));
    // a game you played before the Coach followed it: everything comes in at once
    const importing = firstEver && (take.length > 1 || (st.badgeList || []).length > 0);
    const partyPids = new Set(party.map(g => g.pid)), boxPids = new Set(box.map(g => g.pid));
    let added = 0;
    for (const { g, where } of take) {
      if (!g.pid || GL.ignore.pid.has(g.pid)) continue;
      const fields = { s: g.s, lv: g.lv, nat: g.nat, ab: g.ab, it: g.it || null, mv: g.mv.slice(0, 4), nick: g.nick || '', iv: g.iv.slice(), ev: g.ev.slice(), ivGuess: false, born: LIVE.bornOf(g) };
      const stats = shownStats(g);
      let r = S.roster.find(x => x.pid === g.pid);
      if (!r && (r = claimFor(g))) { r.pid = g.pid; changed.add(r); }
      // a Nature Change gives it a new personality: it's still the one you had
      if (!r && !importing && !caughtNow(g) && (r = relinkRerolled(g, partyPids, boxPids))) changed.add(r);
      if (!r) {
        const met = importing ? 'From your game' : metFor(g, firstEver && !added);
        r = Object.assign({ key: 'mon-' + uid(), pid: g.pid, met, ord: Date.now() + added, box: where }, fields);
        if (stats) r.statsAt = { lv: g.lv, s: g.s, st: stats, ivr: g.iv.map(v => [v, v]) };
        S.roster.push(r); changed.add(r); added++;
        if (importing) continue;
        if (met === 'Starter') {
          if (!S.run.starter) S.run.starter = g.s;
          if (!S.run.started) S.run.started = Date.now();
          store.saveRun();
          addNote(`Your starter: ${esc(monShort(r))}. The Coach follows your run from here.`, () => removeMon(r));
        } else if (!(GL.pendingCatch && GL.pendingCatch.pid === g.pid) && !(GL.battle && GL.battle.foePid === g.pid)) {
          addNote(`${esc(monShort(r))} joined your team (${esc(met)}).`, () => removeMon(r));
        }
        if (GL.pendingCatch && GL.pendingCatch.pid === g.pid) logCatch(GL.pendingCatch.area, r);
        if (where === 'party') natureNoteLater(g);
        continue;
      }
      const sig = x => JSON.stringify([x.s, x.lv, x.nat, x.ab, x.it || null, x.mv, x.nick || '', x.box, x.iv || null, x.ev || null, x.born || null]);
      const before = sig(r), evolvedFrom = r.s !== g.s && r.box !== 'dead' ? r.s : null;
      if (r.nat != null && g.nat !== r.nat && r.box !== 'dead' && D.natures[g.nat]) addNote(`${esc(monShort(r))} is ${esc(D.natures[g.nat].n)} now.`, null);
      Object.assign(r, fields);
      if (stats) r.statsAt = { lv: g.lv, s: g.s, st: stats, ivr: g.iv.map(v => [v, v]) };
      if (r.box !== 'dead') r.box = where;
      if (sig(r) !== before) changed.add(r);
      if (evolvedFrom != null) addNote(`${esc(spName(evolvedFrom))} evolved into ${esc(spName(r.s))}!`, null);
    }
    if (importing && added) addNote(`Added your ${added} Pokémon from the game to your run.`, null);
    // copies logged before the Coach knew a Nature Change keeps the Pokémon (once the PC was read: none is still there)
    if (GL.box && !lent.length && !importing) for (const r of mergeRerolled(partyPids, boxPids)) changed.add(r);
    noteBalls();
    reconcileEnc();
    // in the Coach's party but not in the game's: it's in the box now (not while a trial holds your team aside)
    if (!lent.length) for (const r of S.roster) if (r.box === 'party' && !(r.pid && partyPids.has(r.pid))) { r.box = 'box'; changed.add(r); }
    // out of battle, a Pokémon at 0 HP fainted too (poison on the way)
    if (!GL.battle && !lent.length && party.some(g => g.maxHp > 0 && g.hp === 0)) markFainted(null);
    for (const r of changed) if (S.roster.includes(r)) store.saveMon(r);   // not a copy merged away just now
    if (changed.size) { if (S.screen === 'coach') renderStatus(); else render(); }
    if (boxFresh && !lent.length) askGone(partyPids, boxPids);
  }
  /** One the game has just now from a battle: caught, not one of yours with a new personality. */
  const caughtNow = g => !!((GL.battle && GL.battle.foePid === g.pid) || (GL.pendingCatch && GL.pendingCatch.pid === g.pid) || (GL.lastWild && GL.lastWild.pid === g.pid));
  /** Your run's Pokémon the game no longer has: in neither its party nor its PC (before the PC is read: last seen in your
   *  party, which is where the Nature Change takes them from). Not fainted ones, nor ones you said are different. */
  function goneFromGame(partyPids, boxPids) {
    return LIVE.goneFrom(S.roster.filter(x => !GL.ignore.pid.has(x.pid)), partyPids, boxPids, !!GL.box, new Set(S.run.apart || []));
  }
  /** Moves the game's fields of `from` (a Pokémon in the game) onto `keep` (the record you've had longest), and takes the
   *  other copies off your run: their encounters point at `keep`. Returns how to put it all back. */
  function mergeCopies(keep, from, drop) {
    const before = plain(keep), encBefore = Object.assign({}, S.run.enc || {}), gone = drop.slice();
    // the personalities the game no longer has (not the one `from` has now, when it's another record)
    const keys = new Set(gone.map(x => x.key)), oldPids = new Set([keep.pid].concat(gone.map(x => x.pid)).filter(p => p && !(from !== keep && p === from.pid)));
    if (from !== keep) {
      for (const k of ['pid', 's', 'lv', 'nat', 'ab', 'it', 'mv', 'nick', 'iv', 'ev', 'ivGuess', 'statsAt', 'born', 'box', 'died']) if (from[k] !== undefined) keep[k] = plain(from[k]);
      keep.noEvo = !!(keep.noEvo || from.noEvo);
    }
    S.roster = S.roster.filter(x => !keys.has(x.key));
    for (const x of gone) store.deleteMon(x.key);
    let encMoved = false;
    for (const [area, e] of Object.entries(S.run.enc || {})) if (e && keys.has(e.key)) { S.run.enc = Object.assign({}, S.run.enc, { [area]: Object.assign({}, e, { key: keep.key }) }); encMoved = true; }
    const keptBefore = (S.run.goneKeep || []).slice();
    S.run.goneKeep = (S.run.goneKeep || []).filter(p => !oldPids.has(p));
    if (encMoved || S.run.goneKeep.length !== keptBefore.length) store.saveRun();
    return () => {
      for (const k of Object.keys(keep)) if (k !== 'key') delete keep[k];
      Object.assign(keep, before);
      for (const x of gone) if (!S.roster.includes(x)) S.roster.push(x);
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.enc = encBefore; S.run.goneKeep = keptBefore;
      // you said they're different Pokémon: never merged again
      S.run.apart = [...new Set((S.run.apart || []).concat(keep.key, gone.map(x => x.key)))];
      store.saveMon(keep); for (const x of gone) store.saveMon(x);
      render();
    };
  }
  /** A Pokémon in the game with a personality your run doesn't know, that is one of yours the game no longer has (a
   *  Nature Change rolled it a new one): that record, now following the new personality. Copies of it from before (each
   *  change logged it again) go. Null when it isn't one of yours. */
  function relinkRerolled(g, partyPids, boxPids) {
    const gone = goneFromGame(partyPids, boxPids);
    let was = LIVE.rerolledFrom(g, gone);
    if (!was.length) {
      // its party slot a moment ago: the same Pokémon by all a Nature Change leaves alone, under the personality it had
      const raw = GL.partyRaw || [], i = raw.findIndex(x => x && x.pid === g.pid), prev = i >= 0 && GL.partyBefore ? GL.partyBefore[i] : null;
      const r = prev && LIVE.sameAsBefore(prev, g) ? gone.find(x => x.pid === prev.pid) : null;
      if (r) was = [r];
    }
    if (!was.length) return null;
    const keep = was[0], drop = was.slice(1), oldPid = keep.pid;
    const undo = mergeCopies(keep, keep, drop);
    keep.pid = g.pid;
    if (drop.length) addNote(`${esc(monShort(keep))}: ${drop.length + 1} copies in your run were the same Pokémon (each Nature Change gave it a new ID in the game). Merged into one.`, () => { undo(); keep.pid = oldPid; });
    return keep;
  }
  /** Copies already in your run from before the Coach knew a Nature Change keeps the Pokémon: one the game has, logged
   *  as new when its personality changed (a gift where you were, or "From your game"), and the records of it from
   *  before, which the game no longer has. Each is merged into the one you've had longest, with an Undo. */
  function mergeRerolled(partyPids, boxPids) {
    const gone = goneFromGame(partyPids, boxPids), out = new Set(), merged = [], undos = [];
    if (!gone.length) return out;
    const groups = LIVE.copiesToMerge(S.roster, p => partyPids.has(p) || boxPids.has(p), gone, new Set(S.run.apart || []));
    for (const { keep, from, drop } of groups) { undos.push(mergeCopies(keep, from, drop)); out.add(keep); merged.push(keep); }
    if (merged.length) addNote(`Merged the copies of ${listAnd(merged.map(r => `<b>${esc(monShort(r))}</b>`))} into ${merged.length > 1 ? 'one each' : 'one'}: a Nature Change gives a Pokémon a new ID in the game, so the Coach had logged ${merged.length > 1 ? 'them' : 'it'} again as new.`,
      () => undos.reverse().forEach(f => f()));
    return out;
  }
  /** Where a new Pokémon came from: the wild battle it was caught in, your starter, or a gift where you are. */
  function metFor(g, first) {
    if (first) return 'Starter';
    const w = (GL.battle && GL.battle.foePid === g.pid && GL.battle.area) || (GL.pendingCatch && GL.pendingCatch.pid === g.pid && GL.pendingCatch.area) || (GL.lastWild && GL.lastWild.pid === g.pid && GL.lastWild.area);
    return w || `${GL.area || 'Unknown'} (gift)`;
  }
  function removeMon(r) {
    S.roster = S.roster.filter(x => x !== r);
    GL.ignore.pid.add(r.pid);
    store.deleteMon(r.key);
  }
  /** Badges in the game that the run doesn't have yet: those gym leaders are beaten. */
  function syncBadges() {
    if (!following() || !GL.st) return;
    for (const k of GL.st.badgeList) {
      const b = D.bosses.find(x => x.ms === BADGES[k]);
      if (!b || S.run.beaten.includes(b.i)) continue;
      const g = FLOW && FLOW.groupOf ? FLOW.groupOf(b.i) : null, members = g ? g.members : [b.i], before = S.run.beaten.slice();
      S.run.beaten = [...new Set(S.run.beaten.concat(members))];
      store.saveRun();
      addNote(`${esc(BADGES[k])}: ${esc(b.n)} marked as beaten.`, () => { S.run.beaten = before; });
    }
  }
  /** A change the Coach made for you, with an Undo (undo: what reverts it, or null for news). */
  function addNote(html, undo) {
    GL.notes.unshift({ id: uid(), html, undo, at: Date.now() });
    GL.notes = GL.notes.slice(0, 12);
    clearTimeout(GL.noteTimer); GL.noteTimer = setTimeout(() => paintSoon(true), 12500);
    paintSoon(true);
  }
  async function undoNote(id) {
    const n = GL.notes.find(x => x.id === id); if (!n || !n.undo) return;
    n.undo(); n.undo = null; n.html = '<s>' + n.html + '</s> Undone.'; n.at = Date.now();
    await store.saveRun();
    paintSoon(true);
  }
  /** The battle's log, saved like the Coach's own live battles (Past runs lists them): both teams as the game has them,
   *  and each turn's text, HP afterwards, the Coach's pick and what it expected their AI to do. */
  function saveGameFight(B, result) {
    if (S.example || !B.turns.length) return;
    const b = B.t.b, now = Date.now();
    const team = list => list.map(g => ({ name: gameName(g), sp: spName(g.s), lv: g.lv, nat: (D.natures[g.nat] || {}).n || null, ab: g.ab || null,
      it: g.it ? E.itemName(g.it) || null : null, mv: g.mv.map(mvName), hp: g.maxHp, iv: g.iv.slice(), ev: g.ev.slice(), exact: true }));
    const doc = { key: B.started + '-g' + (S.run.no || 0), v: 1, run: S.run.no || null, mode: B.mode || modeNow(), fight: b.n, cls: b.cls || null, bi: b.i, tid: b.id,
      route: !!b.route, cap: capNow(), doubles: !!B.double, wx: (GL.st && GL.st.wx) || null, ai: 7, started: B.started, from: 'game',
      you: team(GL.party.filter(Boolean)), foe: team(GL.enemy), turns: B.turns,
      result: result === 'won' ? 'won' : result === 'lost' ? 'lost' : 'ended', updated: now, ended: now,
      faints: GL.party.filter(g => g && g.maxHp > 0 && g.hp === 0).map(g => ({ name: gameName(g), turn: null, cause: '' })),
      checks: B.checks.map(c => ({ t: c.turn, mon: c.mon, predicted: c.predicted, actual: c.actual, ok: !!c.ok, flagged: !!c.flagged })) };
    S.fightLogs = null;
    store.saveFight(doc);
  }

  // ---------------- between battles: new moves, natures and the next fight's plan ----------------
  // When the game offers a move (a level-up in battle or the evolution scene, a Rare Candy or a TM in the party menu,
  // the Move Relearner), the strip says whether to learn it and what to forget, and which answer that is in the game's
  // own questions. Natures: the one each Pokémon battles with comes from its stats (app/live.js); the team section says
  // which would do better, and while you talk to the Nature Change the strip says which to pick for whom. The next
  // fight's plan makes itself once your team settles; the sheet lists what to set up for it and ticks each thing off as
  // the game shows it done.
  let MOVE_BY_NAME = null;
  /** A move by the name the game writes ("ThunderShock": 12 letters at most) or its full name. */
  function moveByName(n) {
    if (!MOVE_BY_NAME) {
      MOVE_BY_NAME = new Map();
      for (const m of D.moves) if (m && E.mv(m.i)) for (const k of [m.n, m.f]) if (k && !MOVE_BY_NAME.has(k.toLowerCase())) MOVE_BY_NAME.set(k.toLowerCase(), m.i);
    }
    return n ? MOVE_BY_NAME.get(String(n).toLowerCase()) : undefined;
  }
  const namesOf = g => { const sp = E.sp(g.s) || {}; return [g.nick, sp.g, sp.n].filter(Boolean).map(x => x.toLowerCase()); };
  const partyNamed = who => (who ? GL.party.filter(g => g && namesOf(g).includes(who.toLowerCase())) : []);
  /** The party Pokémon a line about a new move means: the one with that name; without a name (or with several of it),
   *  the one with four moves that doesn't know the move, the one that learns it at its level first. */
  function learnerFor(who, id) {
    const named = partyNamed(who);
    if (named.length === 1) return named[0];
    const can = (named.length ? named : GL.party.filter(Boolean)).filter(g => g.mv.length >= 4 && !g.mv.includes(id));
    const atLevel = can.filter(g => movesAt(g.s, g.lv).includes(id) || movesAt(g.s, 0).includes(id));
    return atLevel.length === 1 ? atLevel[0] : can.length === 1 ? can[0] : null;
  }
  function seenOffer(pid, id) { let s = GL.offered.get(pid); if (!s) GL.offered.set(pid, s = new Set()); s.add(id); }
  const firstSentence = s => { s = String(s || ''); const k = s.indexOf('. '); return k > 0 ? s.slice(0, k + 1) : s; };
  /** A Pokémon from the game the way the Coach's advice takes it: your run's entry for it (its key, whether you keep it
   *  from evolving) with the game's own numbers. atCap: as it will be at the level cap, evolved by level on the way (how
   *  the Pokémon screen weighs natures). */
  function liveSpec(g, atCap) {
    const r = S.roster.find(x => x.pid === g.pid);
    const m = Object.assign({}, r || {}, { key: r ? r.key : 'g' + g.pid, s: g.s, lv: g.lv, nat: g.nat, ab: g.ab, it: g.it || null,
      mv: g.mv.slice(), iv: g.iv.slice(), ev: g.ev.slice(), statsAt: (r && r.statsAt) || true });
    return specOf(atCap ? fightForm(m, capNow()) : m);
  }
  /** Move or nature advice in the background worker (the page works it out when workers can't). The run's next big
   *  fights go with it as the page has them: their order, caps and teams (the difficulty and the run's own order). */
  function adviceJob(fn, args) {
    const list = ADV.upcomingMajor(args.from, 999);
    const order = list[0] === args.from ? list : [args.from].concat(list), bosses = {};
    for (const bi of order) { const b = D.bosses[bi]; if (b) bosses[bi] = { cap: b.cap, party: b.party, dbl: !!b.dbl }; }
    const onPage = () => (fn === 'learn' ? ADV.learnAdvice(args.spec, args.id, args.from, args.opts) : ADV.natureAdvice(args.spec, args.from, args.tms || [], args.count || 3));
    return inWorker({ kind: 'advice', input: Object.assign({ fn, order, bosses, tutors: !!S.run.tutors }, args), opts: { mode: modeNow(), cleared: !!S.run.postgame } }, null, onPage);
  }

  /** A line of the game's text about a new move (LIVE.learnLine). fresh: the first look at this game, when an old line
   *  can still be in the buffer: then only the game's questions count, and only when your party agrees. */
  function onLearnText(k, src, fresh) {
    const L = GL.learn;
    if (k.kind === 'grew') { if (!fresh) for (const g of partyNamed(k.who)) GL.grew.set(g.pid, k.lv); return false; }
    if (k.kind === 'ask' || k.kind === 'delete?') {
      const id = moveByName(k.move); if (id == null) return false;
      if (L && L.id === id && !L.done) { if (GL.st) L.cb2 = GL.st.cb2; if (L.stage === 'ask') return false; L.stage = 'ask'; return true; }   // asked again (the battle asks in three lines; "no" goes back)
      const g = learnerFor(k.who, id);
      if (!g || g.mv.includes(id) || g.mv.length < 4) return false;
      seenOffer(g.pid, id);
      GL.learn = { pid: g.pid, who: gameName(g), s: g.s, id, mvBefore: g.mv.slice(), stage: 'ask', adv: null, src, at: Date.now(), forgot: null, done: null, doneAt: 0, cb2: GL.st ? GL.st.cb2 : null };
      adviseLearn(GL.learn, g);
      return true;
    }
    if (fresh) return false;
    if (k.kind === 'learned' || k.kind === 'skipped') {
      const id = moveByName(k.move); if (id == null) return false;
      for (const g of partyNamed(k.who)) seenOffer(g.pid, id);
      if (!L || L.done || L.id !== id) return false;
      if (k.forgot) L.forgot = moveByName(k.forgot);
      endLearn(L, k.kind);
      return true;
    }
    if (!L || L.done) return false;
    if (k.kind === 'which') { L.stage = 'forget'; return true; }
    if (k.kind === 'stop?') { if (k.move && moveByName(k.move) !== L.id) return false; L.stage = 'stop'; return true; }
    if (k.kind === 'forgot') { const f = moveByName(k.move); if (f == null || !L.mvBefore.includes(f)) return false; L.forgot = f; L.stage = 'forget'; return true; }
    return false;
  }
  async function adviseLearn(L, g) {
    try { L.adv = await adviceJob('learn', { spec: liveSpec(g), id: L.id, from: nextBoss(), opts: { relearner: hasRelearner() } }); }
    catch (e) { L.adv = { err: String((e && e.message) || e) }; }
    if (GL.learn === L) paintSoon(true);
  }
  function endLearn(L, how) {
    L.done = how; L.doneAt = Date.now();
    const a = L.adv && !L.adv.err ? L.adv : null, nm = esc(L.who), mn = esc(mvName(L.id));
    let txt;
    if (how === 'learned') {
      txt = `${nm} learned ${mn}${L.forgot != null ? ` and forgot ${esc(mvName(L.forgot))}` : ''}.`;
      if (a && !a.learn) txt += ' The Coach would have kept its moves (the Move Relearner can bring them back).';
      else if (a && a.forget != null && L.forgot != null && a.forget !== L.forgot) txt += ` The Coach’s pick to forget was ${esc(mvName(a.forget))}.`;
    } else {
      txt = `${nm} didn’t learn ${mn}.`;
      if (a && a.learn) txt += hasRelearner() === false ? ' The Move Relearner (the trial in Cerulean) can teach it later.' : ' The Move Relearner can still teach it.';
    }
    addNote(txt, null);
  }
  /** A new move learned or given up without the line that says so (a party look comes first, or the line went by). */
  function checkLearnDone() {
    const L = GL.learn; if (!L || L.done) return;
    const g = GL.party.find(x => x && x.pid === L.pid);
    if (g && g.mv.includes(L.id)) { if (L.forgot == null) L.forgot = L.mvBefore.find(id => !g.mv.includes(id)); if (L.forgot === undefined) L.forgot = null; endLearn(L, 'learned'); paintSoon(true); }
    else if (!g || (Date.now() - L.at > 180000 && !stillAsking(L))) { GL.learn = null; paintSoon(true); }
  }
  /** The game's message is still its question about this move (you can leave it waiting as long as you like). */
  function stillAsking(L) {
    return [GL.textNow, GL.ftextNow].some(s => { const k = s ? LIVE.learnLine(s) : null; return !!k && ['ask', 'delete?', 'stop?', 'which'].includes(k.kind) && (!k.move || moveByName(k.move) === L.id); });
  }
  /** Each party Pokémon's level and form, to notice a level-up the game didn't announce (a level set by a script). */
  function watchLevels() {
    for (const g of GL.party) {
      if (!g || isLoaner(g)) continue;
      const prev = GL.levels.get(g.pid);
      GL.levels.set(g.pid, { s: g.s, lv: g.lv });
      if (prev && g.lv > prev.lv && g.s === prev.s) { const pid = g.pid, from = prev.lv; setTimeout(() => missedMoves(pid, from), 2500); }
    }
    checkLearnDone();
  }
  /** Levels gained without the game announcing them (and so without offering their moves): the level-up moves it went
   *  past, with the Coach's word on the best one (the Move Relearner teaches them). */
  async function missedMoves(pid, fromLv) {
    const g = GL.party.find(x => x && x.pid === pid);
    if (!g || GL.battle || (GL.grew.get(pid) || 0) >= g.lv || (GL.learn && !GL.learn.done)) return;
    const seen = GL.offered.get(pid) || new Set(), missed = [];
    for (let lv = fromLv + 1; lv <= g.lv; lv++) for (const id of movesAt(g.s, lv)) if (!g.mv.includes(id) && !seen.has(id) && !missed.includes(id)) missed.push(id);
    if (!missed.length) return;
    for (const id of missed) seenOffer(pid, id);
    const spec = liveSpec(g), from = nextBoss();
    let best = null;
    for (const id of missed.slice(0, 6)) {
      let a = null;
      try { a = await adviceJob('learn', { spec, id, from, opts: { relearner: hasRelearner() } }); } catch (e) { a = null; }
      if (a && a.learn && (!best || (a.gain || 0) > (best.a.gain || 0))) best = { id, a };
    }
    const names = listAnd(missed.map(id => esc(mvName(id)))), nm = esc(gameName(g));
    const where = hasRelearner() === false ? 'once you win the Move Relearner (Cerulean)' : 'with the Move Relearner (party menu)';
    addNote(best ? `${nm} reached Lv ${g.lv} without being offered ${names}. Worth it: ${esc(mvName(best.id))}${best.a.forget != null ? ` for ${esc(mvName(best.a.forget))}` : ''}, ${where}.`
      : `${nm} reached Lv ${g.lv} without being offered ${names}. The Coach would keep its moves anyway.`, null);
  }
  function learnContext(L) {
    const g = GL.party.find(x => x && x.pid === L.pid), a = L.adv;
    const nm = esc(L.who), mn = esc(mvName(L.id)), ic = icon(g ? g.s : L.s);
    const fg = a && !a.err && a.forget != null ? esc(mvName(a.forget)) : '';
    const sheet = () => learnSheet(L) + (GL.battle ? battleSheet(GL.battle) : overworldSheet(GL.area ? D.areas.find(x => x.n === GL.area) : null));
    if (L.done) return { l1: L.done === 'learned' ? `📘 ${nm} learned <b>${mn}</b>${L.forgot != null ? ` · forgot ${esc(mvName(L.forgot))}` : ''}` : `📘 ${nm} didn’t learn ${mn}`, l2: '', icon: ic, sheet };
    if (!a) return { l1: `📘 ${nm} wants to learn <b>${mn}</b>`, l2: 'Weighing it against your next big fights…', icon: ic, tone: 'go', sheet };
    if (a.err) return { l1: `📘 ${nm} wants to learn <b>${mn}</b>`, l2: 'The Coach couldn’t weigh this move.', icon: ic, sheet };
    const l1 = a.learn ? `📘 Learn <b>${mn}</b>${fg ? `, forget <b>${fg}</b>` : ''}` : `📘 Skip <b>${mn}</b>: keep ${nm}’s moves`;
    const say = L.stage === 'forget' ? (a.learn ? (fg ? `Pick ${fg} to forget.` : '') : 'Press B to keep its moves.')
      : L.stage === 'stop' ? (a.learn ? `Say NO, then YES${fg ? ` and pick ${fg}` : ''}.` : 'Say YES.')
      : (a.learn ? `Say YES${fg ? `, then pick ${fg}` : ''}.` : 'Say NO, then YES.');
    const next = { kicker: `${nm}’s new move`, big: say || (a.learn ? `Learn ${mn}` : `Skip ${mn}`), small: `${a.learn ? `Learn <b>${mn}</b>${fg ? `, forget <b>${fg}</b>` : ''}` : `Keep its moves`}: ${esc(firstSentence(a.reason))}`, icon: ic, tone: 'go' };
    return { l1, l2: `${say} ${esc(firstSentence(a.reason))}`.trim(), icon: ic, tone: 'go', sheet, next };
  }
  function learnSheet(L) {
    const a = L.adv;
    let h = `<section class="lc-sec"><h4>📘 ${esc(L.who)} ${L.done ? (L.done === 'learned' ? 'learned' : 'didn’t learn') : 'wants to learn'} ${esc(mvName(L.id))}</h4><div class="moves">${moveChip(L.id, 'new move')}</div>`;
    if (!a) h += '<p class="small muted">Weighing it against your next big fights…</p>';
    else if (a.err) h += '<p class="small">The Coach couldn’t weigh this move.</p>';
    else {
      h += `<p class="small"><b>${a.learn ? (a.forget != null ? `Learn it, forget ${esc(mvName(a.forget))}.` : 'Learn it.') : 'Skip it: keep the moves it has.'}</b> ${esc(a.reason || '')}</p>`;
      if (L.mvBefore.length) h += `<div class="lbl">Its moves now</div><div class="moves">${L.mvBefore.map(id => moveChip(id, a.learn && a.forget === id ? 'forget this' : 'keep')).join('')}</div>`;
    }
    return h + '</section>';
  }

  // ---- natures ----
  const NATURE = new Map();   // natureAdvice per Pokémon and fight: key -> { res (null while it's worked out), p }
  let natureQueue = Promise.resolve();
  const natureKey = (g, from) => JSON.stringify([modeNow(), from, capNow(), g.s, g.lv, g.ab, g.nat, g.mv, g.it || null, !!(S.roster.find(x => x.pid === g.pid) || {}).noEvo]);
  /** The Coach's nature advice for a party Pokémon: { res } (res null while the worker has it; one at a time). */
  function natureEntry(g) {
    const from = nextBoss(), key = natureKey(g, from);
    let e = NATURE.get(key);
    if (!e) {
      e = { res: null };
      NATURE.set(key, e);
      if (NATURE.size > 80) NATURE.delete(NATURE.keys().next().value);
      const spec = liveSpec(g, true), tms = tmsHave();
      e.p = natureQueue = natureQueue.then(() => adviceJob('nature', { spec, from, tms, count: 3 }))
        .then(res => { e.res = res; paintSoon(false); }, () => { e.res = { err: true }; });
    }
    return e;
  }
  /** A better nature for a party Pokémon over the next big fights: { nat, why, bosses } or null (keep it); undefined
   *  while the Coach works it out. */
  function natureTip(g) {
    const a = natureEntry(g).res;
    if (!a) return undefined;
    if (a.err || !a.best || a.best.nat === g.nat || !D.natures[a.best.nat]) return null;
    return { nat: a.best.nat, why: a.changes && a.changes.length ? a.changes.slice(0, 2).join('; ') : a.reason, changes: a.changes || [], bosses: a.bosses || [] };
  }
  /** The nature to pick at the Nature Change: the plan's for the next fight when it changes one, else the best for the
   *  next big fights. null: keep it; undefined: still working it out. */
  function natureForChange(g) {
    const r = S.roster.find(x => x.pid === g.pid), res = nextPlan();
    const x = res && r && (res.setupBy || {})[r.key];
    if (x && x.nat !== x.natFrom) return x.nat === g.nat ? null : { nat: x.nat, why: `the plan for ${res.boss}` };
    const t = natureTip(g);
    return t && { nat: t.nat, why: t.why };
  }
  const bossNames = list => listAnd([...new Set(list.map(bi => (D.bosses[bi] || {}).n).filter(Boolean))]);
  /** When a Pokémon joins: a word on its nature once the Coach has worked it out (only when another one does better). */
  function natureNoteLater(g) {
    const e = natureEntry(g);
    Promise.resolve(e.p).then(() => {
      const t = natureTip(g);
      if (t) addNote(`${esc(gameName(g))} is ${esc(D.natures[g.nat].n)}: ${esc(D.natures[t.nat].n)} would do better against ${esc(bossNames(t.bosses))}${t.changes.length ? ` (${esc(t.changes.slice(0, 2).join('; '))})` : ''}. The Nature Change in Pokémon Centers is free.`, null);
    });
  }
  function natureTalkContext() {
    const party = GL.party.filter(Boolean), T = GL.natureTalk;
    if (T.kind === 'done') return { l1: '🔁 Nature changed', l2: 'The Coach reads the new one from your Pokémon’s stats.', icon: party[0] ? icon(party[0].s) : '', sheet: () => natureSheet() + overworldSheet(GL.area ? D.areas.find(x => x.n === GL.area) : null) };
    const tips = party.map(g => ({ g, t: natureForChange(g) }));
    const want = tips.filter(x => x.t), busy = tips.some(x => x.t === undefined);
    const l1 = want.length ? `🔁 Nature Change: ${want.slice(0, 3).map(x => `${esc(gameName(x.g))} → <b>${esc(D.natures[x.t.nat].n)}</b>`).join(' · ')}`
      : busy ? '🔁 Nature Change: the Coach is weighing your team’s natures…' : '🔁 Nature Change: keep your natures, they’re already the best ones';
    const l2 = want.length ? `${want.slice(0, 2).map(x => `${esc(D.natures[x.t.nat].n)}: ${esc(natureText(x.t.nat).replace(/^\S+ \((.*)\)$/, '$1'))}`).join(' · ')}${want.length < party.length ? ' · keep the rest' : ''}` : '';
    const next = want.length ? { kicker: 'Nature Change', big: `${esc(gameName(want[0].g))}: pick <b>${esc(D.natures[want[0].t.nat].n)}</b>`, small: `${esc(natureText(want[0].t.nat))}${want.length > 1 ? ` · then ${want.slice(1, 3).map(x => `${esc(gameName(x.g))} → ${esc(D.natures[x.t.nat].n)}`).join(', ')}` : ''}`, icon: icon(want[0].g.s), tone: 'go' }
      : { kicker: 'Nature Change', big: busy ? 'Weighing your team’s natures…' : 'Keep your natures', small: busy ? '' : 'They’re already the best ones for your next fights: say no.' };
    return { l1, l2, icon: want[0] ? icon(want[0].g.s) : party[0] ? icon(party[0].s) : '', tone: want.length ? 'go' : '', sheet: () => natureSheet() + overworldSheet(GL.area ? D.areas.find(x => x.n === GL.area) : null), next };
  }
  function natureSheet() {
    const party = GL.party.filter(Boolean); if (!party.length) return '';
    return `<section class="lc-sec"><h4>🔁 Natures</h4>${party.map(g => {
      const t = natureForChange(g);
      const now = `${esc(gameName(g))}: ${esc(natureText(g.nat))}`;
      return `<div class="lc-opt${t ? ' best' : ''}">${now}<br><small>${t === undefined ? 'Working it out…' : t ? `Change to <b>${esc(natureText(t.nat))}</b> for ${esc(t.why)}` : 'Keep it: no other nature does better in the next big fights.'}</small></div>`;
    }).join('')}<p class="small muted">The nature a Pokémon battles with is read from the stats your game shows.</p></section>`;
  }

  // ---- the next fight: a plan that makes itself, and what to set up for it ----
  /** The boss the strip and the plan are about: one in this area you haven't beaten, else the next on your path. */
  function planBoss() { return planTargets()[0] || null; }
  /** The fights to get ready for, nearest first: a trainer here you can't walk past, the boss here, trainers you can't
   *  walk past on the way to your next boss, then that boss. */
  function planTargets() {
    const a = GL.area ? D.areas.find(x => x.n === GL.area) : null;
    const out = [];
    const add = b => { if (b && !out.includes(b)) out.push(b); };
    if (a) wayIn(a.n).forEach(add);
    if (a) bossesHere(a.n).forEach(add);
    areasToNext().forEach(n => wayIn(n).forEach(add));
    const nb = D.bosses[nextBoss()];
    if (nb && !nb.route) add(nb);
    return out;
  }
  /** Trainers in an area you can't walk past (their line of sight covers every way through; tools/route_trainers.py)
   *  that you haven't beaten, at this point of the game. */
  function wayIn(area) {
    const a = D.areas.find(x => x.n === area), tr = S.run.tr || {};
    const cap = capNow();
    // a route trainer is fought at your level cap now (as the run page's trainer fights do)
    return a ? trainersNow(a, cap).filter(b => b.way && !tr[b.id]).map(b => { b.cap = cap; return b; }) : [];
  }
  /** The areas on the run's path before the next boss (from the last fight before it). */
  function areasToNext() {
    if (!FLOW) return [];
    const g = FLOW.groupOf(nextBoss()), k = g ? FLOW.steps.findIndex(st => st.kind === 'fight' && st.g === g) : -1, out = [];
    for (let j = k - 1; j >= 0 && FLOW.steps[j].kind === 'areas'; j--) out.unshift(...FLOW.steps[j].areas);
    return out;
  }
  /** The plan for that boss, if it fits your team as it is now (with the boss's name, for words). */
  function nextPlan() {
    const b = planBoss(); if (!b) return null;
    const key = planKeyFor(b.i), res = key ? planNowFor(key) : null;
    return res ? Object.assign(res, { boss: b.n }) : null;
  }
  /** Plan the next fight in the background once your team has settled: on the Play screen, following your game, out of
   *  battle, about eight seconds after the last change to your team, and not more than once every 30 seconds. */
  function autoPlan() {
    if (!(PLAY && PLAY.inGame) || !following() || S.planning || GL.battle || (GL.learn && !GL.learn.done) || !GL.st || GL.st.phase !== 'overworld' || !alive().length) return;
    // the nearest fight without a plan for your team as it is (the first two: a trainer in the way, then the boss)
    const b = planTargets().slice(0, 2).find(x => { const k = planKeyFor(x.i); return k && !planNowFor(k); }); if (!b) return;
    const key = planKeyFor(b.i);
    const now = Date.now();
    if (GL.planWait.key !== key) { GL.planWait = { key, at: now, ran: GL.planWait.ran || 0 }; return; }
    if (now - GL.planWait.at < 8000 || now - GL.planWait.ran < 30000) return;
    GL.planWait.ran = now;
    const keep = S.planBoss;
    S.planBoss = b.i;
    runPlan(key, true).then(() => paintSoon(true));
    S.planBoss = keep;   // runPlan read it before its first wait
    paintSoon(true);
  }
  /** Once a second while the game runs (it sends nothing while you stand still): the plan that waits for your team to
   *  settle, a finished move prompt and the Nature Change talk going away, a move prompt that never finished. */
  function liveTick() {
    if (!GL.st || document.hidden) return;
    let now = false;
    autoPlan();
    const L = GL.learn;
    if (L && L.done && Date.now() - L.doneAt > 8000) { GL.learn = null; now = true; }
    else if (L && !L.done) checkLearnDone();
    const T = GL.natureTalk;
    if (T && Date.now() - T.at >= (T.kind === 'done' ? 10000 : 180000)) { GL.natureTalk = null; now = true; }
    if (now) paintSoon(true);
  }
  /** What to set up for a plan, each ticked off when the game shows it done: the plan's Pokémon in your party, its lead
   *  first, each one's held item, nature and moves as the plan gives them; and who's under the level cap. */
  function prepItems(res) {
    const order = planOrder(res), set = res.setupBy || {}, src = res.sources || {};
    const byKey = new Map(S.roster.map(m => [m.key, m]));
    const six = order.map(k => byKey.get(k)).filter(Boolean);
    const inGame = m => (m && m.pid ? GL.party.find(g => g && g.pid === m.pid) || null : null);
    const items = [], nm = m => esc(monShort(m));
    const out = six.filter(m => !inGame(m));
    items.push({ ok: !out.length, txt: out.length ? `Take ${listAnd(out.map(nm))} out of your PC` : `Bring ${listAnd(six.map(nm))}` });
    const leads = [].concat(res.lead).map(i => res.roster[i] && byKey.get(res.roster[i].key)).filter(Boolean);
    if (!leads.length && six[0]) leads.push(six[0]);
    const front = GL.party.filter(Boolean).slice(0, leads.length).map(g => g.pid);
    if (leads.length) items.push({ ok: leads.every(m => m.pid && front.includes(m.pid)), txt: `Lead with ${listAnd(leads.map(m => `<b>${nm(m)}</b>`))} (${leads.length > 1 ? `the first ${leads.length}` : 'first'} in your party)` });
    const mvKey = l => (l || []).slice().sort((p, q) => p - q).join('.');
    for (const m of six) {
      const x = set[m.key], g = inGame(m); if (!x) continue;
      if ((x.it || null) !== (x.itFrom || null)) items.push({ ok: !!g && (g.it || null) === (x.it || null), txt: x.it ? `${nm(m)} holds <b>${esc(E.itemName(x.it) || '?')}</b>${src[m.key] ? ` <small>(${esc(src[m.key])})</small>` : ''}` : `${nm(m)} holds nothing <small>(its item goes to another)</small>` });
      if (x.nat != null && x.nat !== x.natFrom) items.push({ ok: !!g && g.nat === x.nat, txt: `${nm(m)}: <b>${esc(D.natures[x.nat].n)}</b> nature <small>(${esc(natureText(x.nat).replace(/^\S+ \((.*)\)$/, '$1'))}; free at the Nature Change)</small>` });
      if (x.mv && x.mvFrom && mvKey(x.mv) !== mvKey(x.mvFrom)) {
        const tch = (x.teach || []).map(t => `<b>${esc(mvName(t.id))}</b> <small>(${esc(teachHow(t))})</small>${t.forget != null ? ` for ${esc(mvName(t.forget))}` : ''}`);
        items.push({ ok: !!g && mvKey(g.mv) === mvKey(x.mv), txt: `${nm(m)} learns ${tch.length ? tch.join(', ') : esc(x.mv.map(mvName).join(', '))}` });
      }
    }
    const cap = capNow(), under = six.filter(m => (inGame(m) || m).lv < cap);
    if (under.length) items.push({ info: true, txt: `Under the level cap (${cap}): ${under.map(m => `${nm(m)} Lv ${(inGame(m) || m).lv}`).join(', ')}` });
    return items;
  }

  // ---------------- each turn: the simulator's battle, built from the game ----------------
  /** The battle as the game has it right now, in the simulator: both teams (exact stats from the game's own values),
   *  who is out, HP, status, stat stages, held items, moves, weather, terrain and screens. null when it can't be built. */
  function gameBattle() {
    const st = GL.st, B = GL.battle;
    if (!st || !B) return null;
    const slotTo = [], pSpecs = [], aSpecs = [], party = [];
    GL.party.forEach((g, i) => { if (!g) return; slotTo[i] = pSpecs.length; pSpecs.push(gameSpec(g, 'p', pSpecs.length)); party.push(g); });
    GL.enemy.forEach((g, i) => aSpecs.push(gameSpec(g, 'a', i)));
    if (!pSpecs.length || !aSpecs.length) return null;
    const idx = st.idx || [0, 0, 1, 1];
    const dbl = !!st.double && (st.nb || 2) >= 4;
    const pSlots = (dbl ? [idx[0], idx[2]] : [idx[0]]).map(i => slotTo[i]).filter(i => i != null);
    const aSlots = (dbl ? [idx[1], idx[3]] : [idx[1]]).filter(i => i != null && i < aSpecs.length);
    if (!pSlots.length || !aSlots.length) return null;
    const w = st.wx || null, forGood = !!(w && (st.wxRaw & 0x154));   // rain, sand, sun or hail set for good (a map or an ability)
    const sim = SIM.newBattle(pSpecs, aSpecs, { doubles: dbl, lead: pSlots[0], weather: forGood ? w : null });
    for (const [side, slots] of [['p', pSlots], ['a', aSlots]]) {
      sim[side].team.forEach(m => { delete m.slot; });
      sim[side].slots = slots.slice();
      slots.forEach((i, k) => { sim[side].team[i].slot = k; });
    }
    // everyone: HP and status from the party
    sim.p.team.forEach((m, i) => applyMon(m, party[i]));
    sim.a.team.forEach((m, i) => applyMon(m, GL.enemy[i]));
    // who is out: what the battle holds (stat stages, items used up, confusion)
    for (let k = 0; k < Math.min(st.nb || 2, 4); k++) {
      const bm = GL.mons[k]; if (!bm || !bm.s) continue;
      const side = k % 2 ? 'a' : 'p', i = sim[side].slots[k >> 1];
      const m = i != null ? sim[side].team[i] : null;
      if (!m) continue;
      if (bm.maxHp > 0) { m.maxHp = bm.maxHp; m.hp = Math.min(bm.hp, bm.maxHp); m.fainted = bm.hp <= 0; }
      m.status = bm.status || ''; m.sleep = sleepTurns(bm); m.toxic = bm.toxic || 0;
      m.yawn = (st.yawn || [])[k] || 0;   // drowsy from Yawn: 1 = it falls asleep at the end of this turn
      for (const s of ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva']) m.boosts[s] = bm.boosts[s] || 0;
      m.item = bm.item || null;
      m.confused = bm.status2 & 0x7;
      const mv = bm.mv.filter(id => E.mv(id)); if (mv.length) m.moves = mv;
      m.firstTurn = B.turn <= 1 && !B.turns.length;
      // what the battle holds it to or changed on it: its last move, Encore, Taunt, Disable, Torment, a Choice lock, a
      // Substitute, a rampage, a two-turn move, a recharge, its types
      SIM.fromGame(m, LIVE.volatileOf(bm, (GL.bx || [])[k], (st.st3 || [])[k]));
      // the boss's spot that chose to pivot instead of switching (it won't switch by choice for the rest of the battle),
      // and the Pokemon it means to bring in with its next pivot
      const x = (GL.bx || [])[k];
      if (side === 'a' && x && x.goodToPivot && !dbl) {
        sim.a.goodToPivot = true;
        const foe = SIM.act(sim, 'p');
        if (x.pivotTo != null && sim.a.team[x.pivotTo] && foe) sim.a.pivotTo = { to: x.pivotTo, turn: sim.turn, foe: foe.key };
      }
    }
    sim.weather = w; sim.weatherTurns = w ? (forGood ? 999 : 5) : 0;
    sim.terrain = st.terrainName || null; sim.terrainTurns = sim.terrain ? 5 : 0;
    ['p', 'a'].forEach((side, k) => { const sc = (st.screens || [])[k] || {}; sim[side].screens.reflect = sc.reflect ? 5 : 0; sim[side].screens.light = sc.light ? 5 : 0; });
    sim.turn = Math.max(0, (B.turn || 1) - 1);
    sim.policies = { p: dbl ? SIM.doublesPlanner() : SIM.plannerPolicy(), a: SIM.bossPolicy() };
    return sim;
  }
  function gameSpec(g, side, i) {
    const o = { key: side + i, s: g.s, lv: g.lv, nat: g.nat, ab: side === 'p' ? E.canonAbility(E.hardcoreAbility(g.ab, g.s)) : E.canonAbility(g.ab), it: g.it || null,
      mv: g.mv.filter(id => E.mv(id)), iv: g.iv.slice(), ev: g.ev.slice(), label: gameName(g), exact: true };
    if (side === 'a') {
      const t = GL.battle && GL.battle.t;
      o.ai = 7; o.fieldWx = t ? t.b.wx || null : null;
      // Return and Frustration: trainers' Pokémon have the friendship their move wants
      o.fr = o.mv.some(id => mvName(id) === 'Frustration') ? 0 : 255;
    }
    return o;
  }
  function applyMon(m, g) {
    if (!m || !g) return;
    if (g.maxHp > 0) { m.maxHp = g.maxHp; m.hp = Math.min(g.hp, g.maxHp); m.fainted = g.hp <= 0; }
    m.status = g.status || ''; m.sleep = sleepTurns(g); m.toxic = g.toxic || 0;
  }
  /** The turns a sleeping Pokémon still sleeps through: the game takes one off its counter each time it tries to move
   *  and wakes it (and lets it move) when that reaches 0, so a counter of 3 is two turns asleep. */
  const sleepTurns = g => (g && g.status === 'slp' ? Math.max(0, (g.sleep || 0) - 1) : 0);
  const volSig = m => [m.lastMove, m.encore, m.encoreMove, m.taunt, m.disabled, m.disableTurns, m.torment, m.choiceMove, m.sub, m.rampage, m.charging, m.recharge, m.types.join('')].map(x => x || '').join('.');
  const battleSig = sim => [sim.turn, ...['p', 'a'].map(sd => sim[sd].slots.join('.') + ':' + sim[sd].team.map(m => (m.fainted ? 'x' : m.hp + (m.status || '') + (m.status === 'slp' ? m.sleep : '') + (m.yawn ? 'y' + m.yawn : '') + Object.values(m.boosts).join('') + (m.item || '') + (m.slot != null ? '~' + volSig(m) : ''))).join(','))].join('|');
  /** This turn's advice from the game's battle: your best options (with what each move does), what their AI will most
   *  likely do, and for a wild Pokémon you want, the moves that won't knock it out. */
  function refreshAdvice(force) {
    const B = GL.battle; if (!B || !B.prompt) return;
    let sim = null;
    try { sim = gameBattle(); } catch (e) { sim = null; }
    if (!sim) { if (force) B.adv = null; return; }
    const sig = battleSig(sim);
    if (!force && B.adv && B.adv.sig === sig) return;
    try { B.adv = adviseFrom(sim, B); } catch (e) { B.adv = { err: String(e && e.message || e) }; }
    B.adv.sig = sig;
    if (B.kind === 'trainer' && sim.size === 1 && B.adv.opts && B.adv.opts.length > 1) startCheck(B, sim);
  }
  /** How often their AI picks each action right now, from 24 tries with the game's coin flips (action key -> share). */
  function gameOdds(sim) {
    const tally = {}, n = 24;
    for (let i = 0; i < n; i++) {
      const a = sim.policies.a.choose(sim, 'a', SIM.mulberry32(7919 * (sim.turn + 1) + i), true, true);
      if (!a) continue;
      const k = actKey(a);
      const sc = a.type === 'move' && a.scores ? Object.values(a.scores).filter(x => x && x.id) : [];
      const top = sc.length ? Math.max(...sc.map(x => x.score)) : null, tied = sc.filter(x => x.score === top);
      if (tied.length > 1 && tied.some(x => x.id === a.id)) for (const x of tied) { const kk = x.id === a.id ? k : actKey({ type: 'move', id: x.id }); tally[kk] = (tally[kk] || 0) + 1 / n / tied.length; }
      else tally[k] = (tally[k] || 0) + 1 / n;
    }
    return tally;
  }
  function adviseFrom(sim, B) {
    const out = { turn: B.turn };
    const me = SIM.actives(sim, 'p'), them = SIM.actives(sim, 'a');
    if (!me.length || !them.length) return out;
    if (sim.size > 1) {
      const d = sim.policies.p.decide(sim, 'p');
      out.recs = me.map((m, k) => ({ who: m.name, label: actionLabel(sim, 'p', d.acts[k]) }));
      out.rec = out.recs.map(x => `${x.who}: ${x.label}`).join('; ');
      return out;
    }
    const m = me[0], foe = them[0];
    const opts = sim.policies.p.evaluate(sim, 'p');
    // the top five, and always the best attack and the best switch (the played-out check may pick either)
    const shown = opts.slice(0, 5);
    for (const o of [opts.find(x => x.type === 'move'), opts.find(x => x.type === 'switch')]) if (o && !shown.includes(o)) shown.push(o);
    out.opts = shown.map(o => ({ type: o.type, id: o.id, z: !!o.z, to: o.to, label: o.label, risk: o.risk, key: actKey(o), entryPct: o.entryPct,
      dmg: o.type === 'move' ? moveLine(sim, m, foe, o.id) : null }));
    out.rec = opts[0] ? opts[0].label : '';
    // why a switch: what staying in costs (its best attack's risk), sleep and Yawn
    const stay = opts.find(x => x.type === 'move');
    out.stay = stay ? { label: stay.label, risk: stay.risk } : null;
    out.me = { name: shortName(m.name), asleep: m.status === 'slp' ? m.sleep || 0 : null, drowsy: m.yawn === 1 && !m.status };
    if (B.kind === 'trainer') {
      const a = sim.policies.a.choose(sim, 'a', SIM.expectedDice(), true, true);
      const odds = gameOdds(sim), key = actKey(a);
      out.predAlts = Object.entries(odds).filter(([k, p]) => k !== key && p >= 0.15).sort((x, y) => y[1] - x[1]).slice(0, 2)
        .map(([k, p]) => ({ name: keyLabel(sim, k), p }));
      if (a && a.type === 'move') {
        out.predName = mvName(a.id); out.predMon = foe.name;
        out.threat = threatText(sim, foe, a);
        const sc = a.scores ? Object.values(a.scores).filter(x => x && x.id).sort((x, y) => y.score - x.score) : [];
        const next = sc.find(x => x.id !== a.id);
        if (!out.predAlts.length && next && sc[0] && sc[0].score - next.score <= 3) out.predMaybe = mvName(next.id);
      } else if (a && a.type === 'switch') out.predSwitch = (sim.a.team[a.to] || {}).name || '?';
    } else {
      // a wild Pokémon: what each of your moves does to it from the HP it has now
      out.catchMoves = SIM.usable(m, sim).map(id => moveLine(sim, m, foe, id)).filter(Boolean);
    }
    return out;
  }
  /** One of your moves against them from the HP they have now: the damage (% of its max HP, as the game's HP bar shows
   *  it) and the chance it knocks them out, every roll, critical hits and accuracy counted. */
  function moveLine(sim, m, foe, id) {
    const mv = E.mv(id); if (!mv) return null;
    if (mv.k === 'X') return { id, name: mv.f, status: true };
    const att = SIM.specNow(m), def = SIM.specNow(foe);
    const d = E.damage(att, def, id, { weather: sim.weather });
    if (!d) return { id, name: mv.f, status: true };
    if (d.max <= 0) return { id, name: mv.f, none: true, lo: 0, hi: 0, pKO: 0, safe: true };
    const hp = Math.max(1, foe.hp), pKO = E.damageDist(att, def, id, sim.weather, hp)[hp] || 0;
    return { id, name: mv.f, lo: Math.round(d.minPct), hi: Math.round(d.maxPct), pKO, safe: pKO <= 0.0005, hits: Math.ceil(hp / Math.max(1, d.min)) };
  }
  /** Plays the rest of the battle out from here for the top few options (in the background worker), like the Coach's own
   *  live battles: the pick changes only when another clearly wins more. */
  function startCheck(B, sim) {
    const sig = B.adv.sig;
    if (B.check && B.check.sig === sig) return;
    if (B.check && B.check.ctl && B.check.ctl.cancel) B.check.ctl.cancel();
    let opts;
    try { opts = sim.policies.p.evaluate(sim, 'p'); } catch (e) { B.check = null; return; }
    const cands = SIM.candidateActions(sim, 'p', { options: opts });
    if (cands.length < 2) { B.check = null; return; }
    const job = B.check = { sig, state: 'running', frac: 0, res: null, ctl: {} };
    const plain = SIM.cloneState(sim); plain.policies = null; plain.log = []; plain.events = [];
    const input = { st: plain, cands: cands.map(c => ({ type: c.type, id: c.id, z: !!c.z, to: c.to, key: c.key, label: c.label })) };
    const o = { rounds: [16, 16, 32], seed: 101 + sim.turn };
    const live = () => GL.battle === B && B.check === job;
    const onProgress = frac => { if (!live()) return; job.frac = frac || 0; paintSoon(false); };
    inWorker({ kind: 'live', input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, o) }, onProgress,
      () => SIM.checkActions(input.st, input.cands, Object.assign({}, o, { onProgress, stop: () => !live() })), job.ctl)
      .then(res => { if (!live()) return; job.res = res; job.state = 'done'; paintSoon(true); })
      .catch(() => { if (live()) { job.state = 'failed'; paintSoon(false); } });
  }
  // ---------------- the Coach battles for you ----------------
  /** "Let the Coach battle": each time this battle waits on you, the Coach takes its own advice and presses the game's
   *  buttons for it (the game thread presses: play-worker.js pilotKeys; LIVE.pilotRule says when and what): the turn's
   *  pick once the played-out check is done (8 seconds at most), who to send in after a faint (the planner's pick), Run
   *  from a wild Pokémon that doesn't count, and a B for messages that wait for a button. It pauses on a question that's
   *  yours (a new move, a nickname) and carries on once you've answered; it stops when the battle ends, when you press a
   *  button or Stop, and when the step is yours to take (a double battle, a Z-Move, throwing a ball), saying why. */
  function pilotStart() {
    const B = GL.battle; if (!B || !PLAY || !PLAY.inGame || B.double) return;
    GL.pilot = { B, busy: null, tried: new Set(), paused: null, at: Date.now() };
    GL.seenAt = Date.now();
    if (!GL.pilotTimer) GL.pilotTimer = setInterval(() => { if (GL.pilot) paintSoon(false); else { clearInterval(GL.pilotTimer); GL.pilotTimer = 0; } }, 300);
    paintSoon(true);
  }
  function pilotStop(why) {
    const P = GL.pilot; if (!P) return;
    GL.pilot = null;
    if (P.busy && PLAY) PLAY.pilot(null);
    if (why) addNote(why, null); else paintSoon(true);
  }
  const PILOT_WHY = { refused: 'the game didn’t take that choice', nomove: 'that move isn’t on your Pokémon', nomon: 'that Pokémon isn’t in your party',
    stuck: 'a menu’s cursor didn’t move', slow: 'the game took too long', menu: 'a menu it didn’t expect came up', party: 'the party menu came up when it didn’t expect it' };
  /** The game thread's answer to a goal. */
  function onPilot(m) {
    const P = GL.pilot; if (!P || !P.busy || P.busy.id !== m.id) return;
    const g = P.busy.goal; P.busy = null;
    if (g.kind === 'press') GL.seenAt = Date.now();   // the next press waits for the game to stay put again
    if (m.ok) { paintSoon(true); return; }
    if (m.why === 'replaced') return;
    if (m.why === 'you') { pilotStop('You pressed a button, so the Coach stopped battling for you.'); return; }
    pilotStop(`The Coach stopped battling for you: ${PILOT_WHY[m.why] || 'the game went a way it didn’t expect'}. Over to you.`);
  }
  /** You pressed a button on the pad or the keyboard: the controls are yours again (not while it waits on a question of yours). */
  function onKeys() {
    const P = GL.pilot; if (!P || P.paused) return;
    pilotStop('You pressed a button, so the Coach stopped battling for you.');
  }
  /** One look at the battle: what to press now, if anything (after each repaint, and every 300 ms while it's on). */
  function pilotStep(ctx) {
    const P = GL.pilot; if (!P) return;
    const B = GL.battle, st = GL.st;
    if (!PLAY || !PLAY.inGame) { pilotStop(null); return; }
    if (B !== P.B) { pilotStop(B ? null : 'The battle’s over, so the Coach handed the controls back.'); return; }
    if (P.busy) { if (Date.now() - P.busy.at > 40000) pilotStop('The game didn’t answer, so the Coach stopped battling for you.'); return; }
    if (!st || st.phase !== 'battle') return;
    // the battle's own step (the strip can be showing a new move's advice for a few seconds after it's learned)
    const bc = ctx.next && (ctx.next.act || ctx.next.sendIn) ? ctx : B.kind === 'wild' ? wildContext(B) : trainerContext(B);
    const next = bc.next || {};
    const wait = B.kind === 'trainer' && !!B.check && B.check.state === 'running' && !!B.prompt && Date.now() - B.prompt.at < 8000;
    const r = LIVE.pilotRule({ ctl: st.ctl, cb2: st.cb2, text: GL.textNow, still: Date.now() - GL.seenAt, act: next.act || null, wait, sendIn: next.sendIn || null });
    // the menu is up and no pick comes (the Coach couldn't read the turn): give it 10 seconds, then hand over
    const atMenu = st.cb2 === LIVE.CB2.BATTLE && (st.ctl === LIVE.CTL.ACTION || st.ctl === LIVE.CTL.MOVE);
    if (atMenu && !next.act) { if (!P.noPick) P.noPick = Date.now(); else if (Date.now() - P.noPick > 10000) { pilotStop('The Coach has no pick for this turn, so the controls are yours.'); return; } }
    else P.noPick = 0;
    if (!r) return;
    if (r.pause) { if (P.paused !== r.pause) { P.paused = r.pause; paintSoon(true); } return; }
    if (r.stop) { pilotStop(esc(r.stop)); return; }
    const g = r.goal;
    if (P.paused) { P.paused = null; paintSoon(true); }
    if (g.kind !== 'press') {
      // the same choice twice at the same menu in one turn: the game didn't take it the first time
      const key = `${B.turn}:${st.cb2}:${g.kind}:${g.id || g.pid || ''}`;
      if (P.tried.has(key)) { pilotStop(`The game didn’t take ${esc(g.label || 'the Coach’s pick')}, so the Coach stopped battling for you.`); return; }
      P.tried.add(key);
    }
    const id = PLAY.pilot(g);
    if (!id) { pilotStop(null); return; }
    P.busy = { id, goal: g, at: Date.now() };
  }
  /** Who to send in when yours is down and the party menu asks: the planner's pick against the foe that's out. */
  function sendInPick(B) {
    const st = GL.st, me = GL.mons[0];
    if (!st || st.cb2 !== LIVE.CB2.PARTY || st.ctl !== LIVE.CTL.PARTY || !me || !me.s || me.hp > 0 || B.double) return null;
    const key = `${B.turn}|${GL.party.map(g => (g ? `${g.pid}:${g.hp}` : '-')).join(',')}|${GL.enemy.map(g => g.hp).join(',')}`;
    if (B.sendIn && B.sendIn.key === key) return B.sendIn.pick;
    let pick = null;
    try {
      const sim = gameBattle(), to = sim ? sim.policies.p.replace(sim, 'p', SIM.mulberry32(1), 'faint', 0) : null;
      const g = to != null ? GL.party.filter(Boolean)[to] : null;
      if (g && g.hp > 0) pick = { pid: g.pid, s: g.s, name: gameName(g) };
    } catch (e) { pick = null; }
    B.sendIn = { key, pick };
    return pick;
  }
  /** The autopilot's bar: the button that starts it, or what it's doing and Stop. */
  function pilotHTML(cls) {
    const B = GL.battle, P = GL.pilot;
    if (!B || !PLAY || !PLAY.inGame || B.double) return '';
    const wrap = h => (cls ? `<section class="${cls}">${h}</section>` : h);
    if (!P) return wrap(`<div class="nx-acts"><button class="btn primary nx-auto" data-pc="pilot">▶ Let the Coach battle</button></div>`);
    return wrap(`<div class="nx-acts nx-auto-on" role="status"><span class="nx-auto-what">${P.paused ? `⏸ Your call: ${esc(P.paused)} The Coach carries on after.` : '🤖 The Coach is battling for you. Any button takes over.'}</span><button class="btn small" data-pc="pilot-stop">Stop</button></div>`);
  }
  /** The played-out check's pick when it overrules the planner's (null otherwise). */
  function checkedPick(B) {
    const j = B.check, adv = B.adv;
    if (!j || j.state !== 'done' || !j.res || !j.res.pick || !adv || !adv.opts || j.sig !== adv.sig) return null;
    const p = j.res.pick, top = adv.opts[0];
    if (!top || p.key === top.key) return null;
    return adv.opts.find(o => o.key === p.key) || { type: p.type, id: p.id, to: p.to, label: p.label, key: p.key, dmg: null };
  }

  // ---------------- drawing ----------------
  function paintSoon(now) {
    if (!PLAY) return;
    if (now) { clearTimeout(GL.timer); GL.timer = 0; paintCoach(); return; }
    if (GL.timer) return;
    GL.timer = setTimeout(() => { GL.timer = 0; paintCoach(); }, Math.max(0, 300 - (Date.now() - GL.lastPaint)));
  }
  function paintCoach() {
    const d = DOCK; if (!d || !D) return;
    GL.lastPaint = Date.now();
    const showSheet = sheetShown();
    let live, sheet = null, next = null, ctx = null;
    try {
      ctx = coachContext();
      live = liveHTML(ctx);
      next = ctx.next || null;
      // in a battle the hand-over button sits right under the card's top line, so it shows without scrolling
      if (next && GL.battle) next = Object.assign({}, next, { lead: pilotHTML() });
      if (showSheet) sheet = `${ctx.sheet ? ctx.sheet() : ''}${followHTML()}`;
    } catch (e) {
      live = `<div class="lc"><div class="lc-strip"><span class="lc-text"><span class="lc-l1">The Coach hit a snag: ${esc(e && e.message || e)}</span></span></div></div>`;
      if (showSheet) sheet = followHTML();
    }
    if (S.planning && !GL.planTick) GL.planTick = setTimeout(() => { GL.planTick = 0; paintSoon(true); }, 700);
    if (live !== GL.html) { d.live.innerHTML = live; GL.html = live; }
    // the next step: a card in the panel's free space while the pad is up in portrait, and over the game when that's on
    const card = next && padMode() && !GL.dock ? nextHTML(next) : '';
    if (card !== GL.nextHtml) {
      d.next.innerHTML = card; d.next.hidden = !card; GL.nextHtml = card;
      // a new step starts at its top line, even if the last one was scrolled
      const big = next ? next.big : '';
      if (big !== GL.nextBig) { d.next.scrollTop = 0; GL.nextBig = big; }
    }
    PLAY.overlay(next && PLAY.inGame ? overHTML(next) : '');
    if (sheet != null && sheet !== GL.sheetHtml) { d.sheet.innerHTML = sheet; GL.sheetHtml = sheet; }
    if (GL.pilot && ctx) { try { pilotStep(ctx); } catch (e) { pilotStop(`The Coach stopped battling for you (${esc(e && e.message || e)}).`); } }
  }
  /** The next step as a card: what to do in big letters, why under it. */
  function nextHTML(n) {
    return `<div class="nx${n.tone ? ' ' + n.tone : ''}">
      <div class="nx-top"><span class="nx-kick">${n.kicker || 'Next step'}</span><button class="nx-over" data-pc="over" aria-pressed="${!!PLAY.overOn}" title="Show the next step on the game screen too">On the game</button></div>
      ${n.lead || ''}
      <button class="nx-main" data-pc="sheet">${n.icon ? `<span class="nx-ico" aria-hidden="true">${n.icon}</span>` : ''}<span class="nx-text"><span class="nx-big">${n.big}</span>${n.small ? `<span class="nx-small">${n.small}</span>` : ''}</span></button>
      ${n.extra || ''}
    </div>`;
  }
  /** The next step over the game screen: one short line. */
  function overHTML(n) { return `<span class="po-kick">${n.kicker || 'Next'}</span> <span class="po-big">${n.big}</span>`; }
  function liveHTML(ctx) {
    const note = !GL.ask && GL.notes[0] && Date.now() - GL.notes[0].at < 12000 ? GL.notes[0] : null;
    const open = sheetShown(), chev = padMode() ? (open ? '▴' : '▾') : open ? '' : '›';
    return `<div class="lc">
      <button class="lc-strip${ctx.tone ? ' ' + ctx.tone : ''}" data-pc="sheet" aria-expanded="${open}">
        <span class="lc-ico" aria-hidden="true">${ctx.icon || ''}</span>
        <span class="lc-text"><span class="lc-l1">${ctx.l1}</span>${ctx.l2 ? `<span class="lc-l2">${ctx.l2}</span>` : ''}</span>
        <span class="lc-chev" aria-hidden="true">${chev}</span>
      </button>
      ${GL.ask ? `<div class="lc-ask"><span>${GL.ask.html}</span><span class="lc-btns">${GL.ask.buttons.map(([v, l, p]) => `<button class="btn small${p ? ' primary' : ''}" data-pc="ask" data-v="${v}">${esc(l)}</button>`).join('')}</span></div>` : ''}
      ${note ? `<div class="lc-note"><span>${note.html}</span>${note.undo ? `<button class="btn small ghost" data-pc="undo" data-id="${note.id}">Undo</button>` : ''}</div>` : ''}
    </div>`;
  }
  /** What the strip says now, and what the sheet shows. */
  function coachContext() {
    const st = GL.st;
    if (!st) return { l1: PLAY && PLAY.inGame ? 'Your Coach follows along once the game is going.' : '🎮 Start your game: the Coach follows along.', l2: 'Where you are and your encounter there, the fight ahead and its plan, the best move in every battle.', sheet: () => overworldSheet(null) };
    if (st.phase === 'title') return { l1: 'Your Coach is ready.', l2: 'Load your game: it follows where you go, who you meet and every battle.' };
    // a move on offer comes first (in a battle it comes once their Pokémon has fainted: nothing else to decide then)
    if (GL.learn && (!GL.learn.done || Date.now() - GL.learn.doneAt < 8000)) return learnContext(GL.learn);
    if (GL.battle) return GL.battle.kind === 'wild' ? wildContext(GL.battle) : trainerContext(GL.battle);
    if (GL.natureTalk && Date.now() - GL.natureTalk.at < (GL.natureTalk.kind === 'done' ? 10000 : 180000)) return natureTalkContext();
    return overworldContext();
  }
  function overworldContext() {
    const a = GL.area ? D.areas.find(x => x.n === GL.area) : null;
    const cap = capNow(), party = GL.party.filter(Boolean), top = Math.max(0, ...party.map(g => g.lv));
    const here = a ? bossesHere(a.n) : [];
    let l1 = a ? `${GL.inArea ? '' : 'Near '}<b>${esc(a.n)}</b>` : '<b>Exploring</b>';
    const enc = a ? encStatus(a) : '';
    if (enc) l1 += ` · ${enc}`;
    const bits = [];
    const pb = planBoss(), pkey = pb ? planKeyFor(pb.i) : '', pres = pkey ? planNowFor(pkey) : null;
    if (pb && pb.route) bits.push(a && wayIn(a.n).includes(pb) ? `⚔️ <b>${esc(pb.cls)} ${esc(pb.n)}</b> is in your way here` : `Next: <b>${esc(pb.cls)} ${esc(pb.n)}</b> (${esc((pb.areas || [])[0] || '')}, can’t be avoided)`);
    else if (here.length) bits.push(`⚔️ <b>${esc(here[0].n)}</b> is here`);
    else { const nb = D.bosses[nextBoss()]; if (nb) bits.push(`Next: <b>${esc(nb.n)}</b>`); }
    if (S.planning && S.planning.key === pkey) bits.push(`planning ${Math.round(100 * (S.planning.frac || 0))}%`);
    else if (pres && pres.odds) {
      const lead = S.roster.find(r => r.key === planOrder(pres)[0]);
      const todo = prepItems(pres).filter(x => !x.ok && !x.info).length;
      bits.push(`win ${Math.round(100 * pres.odds.pWin)}%${lead ? ` · lead ${esc(monShort(lead))}` : ''}${todo ? ` · ${todo} thing${todo === 1 ? '' : 's'} to set up` : ' · nothing to set up'}`);
    }
    bits.push(top > cap ? `<b class="lc-warn">over the level cap (${cap})</b>` : `cap ${cap}`);
    const hurt = party.filter(g => g.maxHp > 0 && g.hp > 0 && g.hp / g.maxHp < 0.5);
    if (hurt.length) bits.push(`heal ${esc(gameName(hurt[0]))} (${hurt[0].hp}/${hurt[0].maxHp} HP)`);
    const last = GL.last && Date.now() - GL.last.at < 9000 ? lastLine(GL.last) : '';
    return { l1: last || l1, l2: bits.join(' · '), icon: party[0] ? icon(party[0].s) : '', sheet: () => overworldSheet(a), next: overworldNext(a, party, pb || here[0] || D.bosses[nextBoss()], pkey, pres) };
  }
  /** The one thing to do next out in the world: heal, your encounter here, then the next fight: each thing its plan
   *  needs set up, one at a time as the plan lists them (each ticks itself off when the game shows it done), then go. */
  function overworldNext(a, party, fight, pkey, pres) {
    const fname = fight ? `${fight.route ? esc(fight.cls) + ' ' : ''}${esc(fight.n)}` : '';
    const at = fight ? ((fight.route ? fight.areas : fight.loc) || [])[0] : null;
    const hurt = party.filter(g => g.maxHp > 0 && g.hp > 0 && (g.hp / g.maxHp < 0.5 || g.status));
    if (hurt.length) return { kicker: 'Next step', big: 'Heal your team', small: `${hurt.slice(0, 3).map(g => `${esc(gameName(g))} ${g.status ? esc(g.status.toUpperCase()) : `${g.hp}/${g.maxHp} HP`}`).join(' · ')} · Pokémon Centers heal for free`, icon: icon(hurt[0].s) };
    if (a && GL.inArea && !a.fo && areaSpecies(a).length && !(S.run.enc || {})[a.n] && encountersOn())
      return { kicker: `${esc(a.n)} · your encounter`, big: 'Find your encounter here', small: 'The first wild Pokémon you meet here is the one that counts: the Coach says whether to catch it.', tone: 'go' };
    if (!fight) return null;
    if (S.planning && S.planning.key === pkey) return { kicker: `Next: ${fname}`, big: `Planning the fight… ${Math.round(100 * (S.planning.frac || 0))}%`, small: 'Your team as it is now, at the level cap.' };
    if (pres && pres.odds) {
      const items = prepItems(pres).filter(x => !x.info), todo = items.filter(x => !x.ok), p = pres.odds.pWin, win = `you win ${Math.round(100 * p)}%`;
      if (todo.length) return { kicker: `Get ready for ${fname} · ${items.length - todo.length + 1} of ${items.length}`, big: todo[0].txt, small: `Set up as the plan says, ${win}.${p < 0.6 ? ' Even then it’s risky: open the plan.' : ''} Each step ticks itself off when your game shows it.` };
      if (p < 0.6) {
        const top = topLoss(pres);
        return { kicker: `${fname}: you win only ${Math.round(100 * p)}%`, big: 'Get stronger before this fight', tone: 'warn',
          small: `${top ? `Most losses come from ${esc(top[0])}. ` : ''}Catch help or train up to the level cap (${capNow()}), then plan again.` };
      }
      const lead = S.roster.find(r => r.key === planOrder(pres)[0]);
      return { kicker: `Ready for ${fname}`, big: `Go fight ${fname}${at ? ` <small>(${esc(at)})</small>` : ''}`, small: `${win}${lead ? ` · lead with ${esc(monShort(lead))}` : ''}`, tone: 'go' };
    }
    return { kicker: 'Next fight', big: `${fname}${at ? ` <small>(${esc(at)})</small>` : ''}`, small: following() ? 'Its plan comes a few seconds after your team stops changing.' : 'Open Fights to plan it.' };
  }
  function lastLine(L) {
    const t = L.t ? L.t.b : null;
    const ok = (L.checks || []).filter(c => c.ok).length, n = (L.checks || []).length;
    const ai = n ? ` · their AI did what the Coach expected ${ok} of ${n} turns` : '';
    if (L.kind === 'trainer' && t) return L.result === 'won' ? `🏆 Beat <b>${esc(t.n)}</b>${ai}` : L.result === 'lost' ? `Lost to <b>${esc(t.n)}</b>` : '';
    if (L.kind === 'wild' && L.foeS != null) return L.result === 'caught' ? `🎉 Caught <b>${esc(spName(L.foeS))}</b>` : L.result === 'won' ? `${esc(spName(L.foeS))} fainted` : L.result === 'ran' ? 'Got away safely' : '';
    return '';
  }
  function encStatus(a) {
    if (a.fo || !areaSpecies(a).length) return '';
    const e = (S.run.enc || {})[a.n];
    if (!e && !encountersOn()) return 'encounters start once you have Poké Balls';
    if (!e) return '<span class="lc-good">your encounter here is open</span>';
    if (e.r === 'caught') return `caught ${esc(e.s != null ? spName(e.s) : 'one')} here`;
    if (e.r === 'failed') return `missed${e.s != null ? ' ' + esc(spName(e.s)) : ''} here`;
    return 'skipped here';
  }
  /** Bosses you haven't beaten whose fight is in this area (not the trainers along the way). */
  function bossesHere(area) { return D.bosses.filter(b => !b.route && (b.loc || []).includes(area) && !S.run.beaten.includes(b.i) && !(S.run.skipped || []).includes(b.i)); }
  function overworldSheet(a) {
    let h = '';
    if (a && areaSpecies(a).length && !a.fo) {
      const e = (S.run.enc || {})[a.n];
      h += `<section class="lc-sec"><h4>${esc(a.n)}: your encounter</h4>`;
      const fix = (v, label) => `<button class="btn small ghost" data-pc="enc" data-v="${v}" data-area="${esc(a.n)}">${label}</button>`;
      if (e) h += `<p class="small">${e.r === 'caught' ? `You caught ${esc(e.s != null ? spName(e.s) : 'one')} here.` : e.r === 'failed' ? `You missed ${e.s != null ? esc(spName(e.s)) : 'it'} here.` : 'You skipped this area.'}</p><div class="lc-btns">${fix('undo', 'Undo this encounter')}</div>`;
      else {
        if (!encountersOn()) h += '<p class="small">Your encounters start once Oak gives you Poké Balls: wild Pokémon before that don’t count.</p>';
        let C = null; try { C = catchFor(a); } catch (err) { C = null; }
        if (C) {
          h += `<p class="small">${catchLine(C)}</p>`;
          const o = C.wait || C.pick;
          if (o && o.ranked) h += `<div class="lc-list">${o.ranked.slice(0, 8).map(r => `<span class="lc-mon${r.dupe ? ' dupe' : ''}">${icon(r.sid)}<span>${esc(spName(r.sid))} <small>${Math.round(r.pct)}%${r.dupe ? ' · dupe' : ''}</small></span></span>`).join('')}</div>`;
        }
        h += `<div class="lc-btns">${fix('miss', 'I missed it here')}${fix('skip', 'No encounter here')}</div>`;
      }
      h += '</section>';
    }
    const here = a ? bossesHere(a.n) : [], way = a ? wayIn(a.n) : [];
    const nb = D.bosses[nextBoss()];
    // the fights to get ready for: one you picked from the trainers here, a trainer in your way, the boss
    const fights = [], add = b => { if (b && !fights.includes(b)) fights.push(b); };
    const picked = GL.planPick != null ? D.bosses[GL.planPick] : null;
    if (picked && !(picked.route ? (S.run.tr || {})[picked.id] : S.run.beaten.includes(picked.i))) add(picked);
    planTargets().slice(0, 2).forEach(add);
    here.forEach(add);
    if (!fights.length && nb) add(nb);
    for (const b of fights.slice(0, 3)) h += bossBlock(b, here.includes(b) || way.includes(b));
    const lvTop = gameTop();
    const rt = a ? trainersNow(a, capNow()).filter(b => !(S.run.tr || {})[b.id]) : [];
    if (rt.length) h += `<section class="lc-sec"><h4>Trainers here</h4>${rt.slice(0, 12).map(b => `<div class="lc-row"><b>${esc(b.cls)} ${esc(b.n)}${b.way ? ' <small class="lc-warn">can’t be avoided</small>' : ''}</b><span class="lc-team">${E.bossTeam(b.i, lvTop).map(t => `${icon(t.s)}<small>${t.lv}</small>`).join('')}</span><button class="btn small ghost" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan</button></div>`).join('')}</section>`;
    h += teamHTML();
    return h;
  }
  /** A boss: their team at your level, and the plan's odds once you've made it (it runs here, in the background). */
  function bossBlock(b, here) {
    const team = E.bossTeam(b.i, gameTop());
    const key = planKeyFor(b.i), res = key ? planNowFor(key) : null;
    let plan;
    if (S.planning && S.planning.key === key) plan = `<p class="small">Planning for your team as it is now… ${Math.round(100 * (S.planning.frac || 0))}%</p>`;
    else if (res && res.odds) {
      const order = planOrder(res).map(k => S.roster.find(r => r.key === k)).filter(Boolean);
      const items = prepItems(res), todo = items.filter(x => !x.ok && !x.info).length;
      plan = `<p class="small"><b>The plan:</b> you win ${Math.round(100 * res.odds.pWin)}% (${Math.round(100 * res.odds.pNoLoss)}% with nobody fainting). Lead with <b>${esc(order[0] ? monShort(order[0]) : '?')}</b>${order.length > 1 ? `, then ${esc(order.slice(1).map(monShort).join(', '))}` : ''}.</p>
${lowOdds(res)}
        <div class="lbl">${todo ? 'Get ready (each one ticks itself off when your game shows it done)' : 'You’re set up for this plan'}</div>
        <ul class="lc-prep">${items.map(x => `<li class="${x.info ? 'info' : x.ok ? 'ok' : ''}"><span aria-hidden="true">${x.info ? 'ℹ️' : x.ok ? '✅' : '⬜'}</span><span>${x.txt}</span></li>`).join('')}</ul>
        <div class="lc-btns"><button class="btn small" data-pc="replan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan again</button><button class="btn small ghost" data-pc="fullplan" data-bi="${b.i}">The whole plan</button></div>`;
    } else if (!alive().length) plan = '';
    else if (following()) plan = `<p class="small muted">The plan for your team comes a few seconds after your team stops changing.</p><button class="btn small" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan now</button>`;
    else plan = `<p class="small">No plan yet for your team as it is now.</p><button class="btn small" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Make the plan</button>`;
    const why = b.route ? `<p class="small muted">${b.way ? 'Their line of sight covers every way through, so you’ll have to fight them.' : 'A trainer here.'}${b.ai & 4 ? ' They battle with the smart AI.' : ''}</p>` : '';
    return `<section class="lc-sec"><h4>${here ? '⚔️ ' : 'Next: '}${esc(b.cls)} ${esc(b.n)}${b.dbl ? ' (double battle)' : ''}${b.route && !here ? ` <small>${esc((b.areas || [])[0] || '')}</small>` : ''}</h4>
      <div class="lc-team">${team.map(t => `<span>${icon(t.s)}<small>${esc(spName(t.s))} ${t.lv}</small></span>`).join('')}</div>${why}${plan}</section>`;
  }
  /** When the plan loses more often than not: what beats you most, and what to do before walking in. */
  /** What knocks your team out most often in the plan's played-out battles ("Rollout", say), or null. */
  function topLoss(res) {
    const by = new Map();
    for (const [k, n] of Object.entries((res.odds && res.odds.causes) || {})) { const c = k.replace(/^[^:]*: /, '').replace(/ \(critical hit\)$/, ''); by.set(c, (by.get(c) || 0) + n); }
    const top = [...by].sort((a, b) => b[1] - a[1])[0];
    return top || null;
  }
  function lowOdds(res) {
    if (!res.odds || res.odds.pWin >= 0.6) return '';
    const top = topLoss(res);
    return `<p class="small lc-warn">⚠️ ${res.odds.pWin < 0.3 ? 'You’d likely lose this' : 'This is close'}${top ? `: most losses come from ${esc(top[0])}` : ''}. Catch help or train up (cap ${capNow()}) before you walk in, then plan again.</p>`;
  }
  /** Your highest level in the game's party: trainers' levels follow it (planTop when the game hasn't said yet; the level
   *  cap with no team at all). */
  function gameTop() { const l = GL.party.filter(Boolean).map(g => g.lv); return l.length ? Math.max(...l) : alive().length ? planTop() : capNow(); }
  function planKeyFor(bi) { const keep = S.planBoss; S.planBoss = bi; try { return planKey(); } finally { S.planBoss = keep; } }
  function planNowFor(key) { try { return planNow(key); } catch (e) { return null; } }
  function teamHTML() {
    const party = GL.party.filter(Boolean);
    if (!party.length) return '';
    const cap = capNow();
    return `<section class="lc-sec"><h4>Your team</h4>${party.map(g => {
      const t = natureTip(g), nat = D.natures[g.nat] ? D.natures[g.nat].n : '?';
      const nl = t === undefined ? `${esc(nat)}` : t ? `${esc(nat)} · <b>${esc(D.natures[t.nat].n)}</b> would do better against ${esc(bossNames(t.bosses))}` : `${esc(nat)}: the best nature for its next fights`;
      return `<div class="lc-row">${icon(g.s)}<span class="lc-nm">${esc(gameName(g))} <small>Lv ${g.lv}${g.lv > cap ? ' · over the cap' : ''}${g.status ? ' · ' + esc(g.status.toUpperCase()) : ''}</small><small class="lc-mv">${nl}</small></span>${hpBar(hpPctOf(g.hp, g.maxHp))}<small class="lc-hp">${g.hp}/${g.maxHp}</small></div>`;
    }).join('')}<p class="small muted">Natures come from the stats your game shows; changing one is free at the Nature Change in Pokémon Centers.</p></section>`;
  }
  function followHTML() {
    const on = followPref();
    const now = !on ? 'off' : GL.decided === 'follow' ? (store.ready ? 'logging this game into your run' : 'waiting for your saved run to load') : GL.decided === 'no' ? 'only advising (not logging this game)' : GL.decided === 'asking' ? 'waiting for your answer above' : 'waiting for your team to show up';
    const list = GL.notes.slice(0, 6).map(n => `<li><span>${n.html}</span>${n.undo ? `<button class="btn small ghost" data-pc="undo" data-id="${n.id}">Undo</button>` : ''}</li>`).join('');
    return `<section class="lc-sec"><h4>Following your game</h4>
      <label class="lc-check small"><input type="checkbox" data-pc="follow"${on ? ' checked' : ''}> Log what happens into your run: team, encounters, faints, wins and badges</label>
      <p class="small muted">Now: ${now}.</p>${list ? `<ul class="lc-log">${list}</ul>` : ''}</section>`;
  }
  function wildContext(B) {
    const foe = GL.enemy[0];
    if (!foe) return { l1: 'A wild Pokémon…', l2: '' };
    const call = encounterCall(B.area, foe.s, B.shiny, B.encOn);
    const name = `Wild <b>${esc(spName(foe.s))}</b> Lv ${foe.lv}`;
    // knocked out: the battle still runs on (experience, level-ups, new moves) but there's nothing to catch
    if (foe.maxHp > 0 && foe.hp === 0) return { l1: `${name} · fainted`, l2: call.kind === 'first' || call.kind === 'shiny' ? 'That was your encounter here.' : '', icon: icon(foe.s), sheet: () => battleSheet(B),
      next: { kicker: `Wild ${esc(spName(foe.s))}`, big: 'It fainted', small: call.kind === 'first' || call.kind === 'shiny' ? 'That was your encounter here.' : 'Not your encounter here: nothing lost.', icon: icon(foe.s) } };
    const verdict = call.kind === 'first' ? '<span class="lc-good">your encounter here: catch it!</span>'
      : call.kind === 'shiny' ? '<span class="lc-good">shiny! Catch it (shiny clause)</span>'
      : call.kind === 'dupe' ? 'a dupe: you can skip it'
      : call.kind === 'noballs' ? 'no Poké Balls yet: it doesn’t count'
      : call.kind === 'done' ? `not your encounter (${call.e.r === 'caught' ? 'you caught ' + esc(call.e.s != null ? spName(call.e.s) : 'one') : call.e.r === 'failed' ? 'you missed it' : 'you skipped'} here)` : '';
    const adv = B.adv;
    let l2 = '';
    if ((call.kind === 'first' || call.kind === 'shiny') && adv && adv.catchMoves) {
      const hit = adv.catchMoves.filter(x => !x.status && !x.none), safe = hit.filter(x => x.safe), risky = hit.filter(x => !x.safe);
      l2 = safe.length ? [`safe: ${safe.map(x => `${esc(x.name)} ${x.lo}–${x.hi}%`).join(', ')}`, risky.length ? `careful: ${risky.slice(0, 2).map(x => `${esc(x.name)} KOs ${fmtPct(x.pKO)}`).join(', ')}` : ''].filter(Boolean).join(' · ')
        : hit.length ? `no safe attack left (${risky.slice(0, 2).map(x => `${esc(x.name)} KOs ${fmtPct(x.pKO)}`).join(', ')}): throw a ball` : '';
    } else if (call.kind === 'noballs') l2 = 'Your encounters start once Oak gives you Poké Balls. Run, or knock it out for experience.';
    else if (call.kind === 'dupe' || call.kind === 'done') l2 = 'Run, or knock it out for experience.';
    const down = sendInPick(B);
    const next = down ? { kicker: `Wild ${esc(spName(foe.s))} Lv ${foe.lv}`, big: `Send in <b>${esc(down.name)}</b>`, small: 'The Coach’s pick against it.', icon: icon(down.s), sendIn: down } : wildNext(B, call, foe);
    return { l1: `${name} · ${verdict}`, l2, icon: icon(foe.s), tone: call.kind === 'first' || call.kind === 'shiny' ? 'go' : '', sheet: () => battleSheet(B), next };
  }
  /** A wild Pokémon's next step: catch it (weaken it first with a move that can't knock it out), or run. */
  function wildNext(B, call, foe) {
    const k = `Wild ${esc(spName(foe.s))} Lv ${foe.lv}`, ic = icon(foe.s);
    if (call.kind === 'first' || call.kind === 'shiny') {
      const adv = B.adv, hit = adv && adv.catchMoves ? adv.catchMoves.filter(x => !x.status && !x.none) : [];
      const pct = foe.maxHp > 0 ? Math.round(100 * foe.hp / foe.maxHp) : 100, safe = hit.filter(x => x.safe).sort((x, y) => y.hi - x.hi);
      const weaken = pct > 50 && safe.length ? safe[0] : null;
      return { kicker: `${k} · ${call.kind === 'shiny' ? 'shiny!' : 'your encounter'}`, big: weaken ? `Weaken it: <b>${esc(weaken.name)}</b>` : 'Throw a Poké Ball', tone: 'go', icon: ic,
        small: weaken ? `${weaken.lo}–${weaken.hi}% a hit, never a knockout · then throw a ball` : `It has ${pct}% HP${hit.length && !safe.length ? ' and every attack could knock it out' : ''}: catch it now`,
        act: weaken ? { kind: 'move', id: weaken.id, label: `Use ${weaken.name}` } : { kind: 'you', why: 'Time to throw a Poké Ball: that one’s yours (the Coach doesn’t open the bag yet).' } };
    }
    const run = { kind: 'run', label: 'Run' };
    if (call.kind === 'noballs') return { kicker: k, big: 'Run', small: 'It doesn’t count: your encounters start once you have Poké Balls.', icon: ic, act: run };
    if (call.kind === 'dupe') return { kicker: k, big: 'Run', small: 'A dupe: it doesn’t count, so you can skip it (or knock it out for experience).', icon: ic, act: run };
    if (call.kind === 'done') return { kicker: k, big: 'Run', small: 'Not your encounter here: you’ve had yours (or knock it out for experience).', icon: ic, act: run };
    return { kicker: k, big: 'Run, or knock it out for experience', small: '', icon: ic, act: run };
  }
  function trainerContext(B) {
    const t = B.t ? B.t.b : null;
    const who = t ? `<b>${esc(t.n)}</b>` : 'a trainer';
    const adv = B.adv;
    const vs = `vs ${who}${B.turn ? ` · turn ${B.turn}` : ''}`;
    let l1 = vs, l2 = '';
    if (adv && adv.err) l2 = 'The Coach couldn’t read this turn.';
    else if (adv && adv.recs) l1 = `→ ${adv.recs.map(x => `${esc(x.who)}: <b>${esc(x.label)}</b>`).join(' · ')} · ${vs}`;
    else if (adv && adv.opts && adv.opts[0]) {
      const pick = checkedPick(B) || adv.opts[0];
      l1 = `→ <b>${esc(pick.label.replace(/^Use /, ''))}</b> · ${vs}`;
      if (pick.type === 'switch') l2 = switchWhy(adv, pick);
      const pred = adv.predName ? `They’ll likely use <b>${esc(adv.predName)}</b>${adv.predAlts.length ? ` (or ${adv.predAlts.map(x => `${esc(x.name)} ${Math.round(100 * x.p)}%`).join(', ')})` : adv.predMaybe ? ` (maybe ${esc(adv.predMaybe)})` : ''}`
        : adv.predSwitch ? `They’ll likely switch to <b>${esc(adv.predSwitch)}</b>` : '';
      if (pred) l2 += `${l2 ? ' · ' : ''}${pred}`;
      const d = pick.dmg;
      if (d && !d.status) l2 += `${l2 ? ' · ' : ''}${d.none ? `${esc(d.name)} has no effect` : `${esc(d.name)} does ${d.lo}–${d.hi}%${d.pKO >= 0.995 ? ', a KO' : d.pKO > 0.005 ? `, KO ${fmtPct(d.pKO)}` : ''}`}`;
    } else if (!B.prompt) l2 = B.mode && B.mode !== modeNow() ? `This team is the ${B.mode === 'normal' ? 'Normal' : 'Hardcore'} mode one; your Coach is set to ${modeNow() === 'normal' ? 'Normal' : 'Hardcore'}.` : 'Advice comes when you pick your move.';
    const fi = ((GL.st && GL.st.idx) || [])[1] || 0, foe = GL.enemy[fi] || GL.enemy[0];
    let next;
    const kick = `vs ${who}${B.turn ? ` · turn ${B.turn}` : ''}`, down = sendInPick(B);
    if (down) next = { kicker: kick, big: `Send in <b>${esc(down.name)}</b>`, small: foe ? `The Coach’s pick against ${esc(spName(foe.s))}.` : '', tone: 'fight', icon: icon(down.s), sendIn: down };
    else if (adv && adv.recs) next = { kicker: kick, big: adv.recs.map(x => `${esc(x.who)}: <b>${esc(x.label)}</b>`).join('<br>'), small: 'In double battles the Coach looks one turn ahead.', tone: 'fight',
      act: { kind: 'you', why: 'Double battles are yours to play for now: the Coach shows its picks for both of yours.' } };
    else if (adv && adv.opts && adv.opts[0]) {
      const pick = checkedPick(B) || adv.opts[0], sw = pick.type === 'switch' && pick.to != null ? GL.party.filter(Boolean)[pick.to] : null;
      next = { kicker: kick, big: esc(pick.label), small: l2, tone: 'fight', icon: sw ? icon(sw.s) : foe ? icon(foe.s) : '',
        act: pick.type === 'switch' ? (sw ? { kind: 'switch', pid: sw.pid, label: pick.label } : null)
          : pick.z ? { kind: 'you', why: 'The Coach’s pick here is a Z-Move: use it yourself (the Coach doesn’t press for Z-Moves yet).' }
          : { kind: 'move', id: pick.id, label: pick.label } };
    }
    else next = { kicker: kick, big: adv && adv.err ? 'The Coach couldn’t read this turn' : 'Your move comes when you pick it', small: l2, tone: 'fight', icon: foe ? icon(foe.s) : '' };
    return { l1, l2, icon: foe ? icon(foe.s) : '', tone: 'fight', sheet: () => battleSheet(B), next };
  }
  /** Why the Coach says switch: the one you have out is asleep or about to be, or staying in could cost it. */
  function switchWhy(adv, pick) {
    const me = adv.me || {}, nm = esc(me.name || 'yours');
    const bits = [];
    if (me.asleep > 0) bits.push(`${nm} is asleep (${me.asleep} more turn${me.asleep === 1 ? '' : 's'})`);
    else if (me.drowsy) bits.push(`${nm} falls asleep at the end of this turn (Yawn): switching out stops it`);
    if (adv.stay && adv.stay.risk >= 0.02) bits.push(`staying in, ${nm} could faint (${fmtPct(adv.stay.risk)})`);
    if (pick.entryPct >= 1) bits.push(`${esc(pick.label.replace(/^Switch to /, ''))} takes about ${Math.round(pick.entryPct)}% coming in`);
    return bits.join(' · ');
  }
  function battleSheet(B) {
    const adv = B.adv;
    let h = pilotHTML('lc-sec');
    if (adv && adv.opts) {
      const pick = checkedPick(B);
      h += `<section class="lc-sec"><h4>Turn ${B.turn}: your options</h4>${adv.opts.map((o, k) => {
        const d = o.dmg, best = pick ? o.key === pick.key : k === 0;
        return `<div class="lc-opt${best ? ' best' : ''}"><b>${esc(o.label)}</b> ${riskBadge(o.risk)}${d && !d.status ? `<small> ${d.none ? 'no effect' : `${d.lo}–${d.hi}% of its HP${d.pKO > 0.005 ? ` · KO ${fmtPct(d.pKO)}` : d.hits ? ` · about ${d.hits} hits` : ''}`}</small>` : d && d.status ? '<small> no damage</small>' : ''}</div>`;
      }).join('')}`;
      const j = B.check;
      if (j && j.sig === adv.sig) {
        if (j.state === 'running') h += `<p class="small muted">🎲 Playing the battle out from here… ${Math.round(100 * j.frac)}%</p>`;
        else if (j.state === 'done' && j.res && j.res.list && j.res.list.length) h += `<p class="small">🎲 Played out ${j.res.list[0].n} times from here: ${j.res.list.slice(0, 3).map(x => `${esc(x.label.replace(/^Use /, ''))} wins ${fmtPct(x.pWin)}`).join(' · ')}.${pick ? ' The pick changed to the one that wins more.' : ''}</p>`;
      }
      if (adv.threat) h += `<p class="small">Their likely move: ${adv.threat}</p>`;
      h += '</section>';
    } else if (adv && adv.recs) h += `<section class="lc-sec"><h4>Turn ${B.turn}</h4>${adv.recs.map(x => `<div class="lc-opt best"><b>${esc(x.who)}: ${esc(x.label)}</b></div>`).join('')}<p class="small muted">In double battles the Coach looks one turn ahead.</p></section>`;
    if (B.kind === 'wild' && adv && adv.catchMoves) h += `<section class="lc-sec"><h4>Your moves against it</h4>${adv.catchMoves.map(x => x.status ? `<div class="lc-opt"><b>${esc(x.name)}</b> <small>no damage</small></div>` : x.none ? `<div class="lc-opt"><b>${esc(x.name)}</b> <small>no effect</small></div>` : `<div class="lc-opt"><b>${esc(x.name)}</b> <small>${x.lo}–${x.hi}% of its HP · ${x.safe ? 'can’t knock it out' : `knocks it out ${fmtPct(x.pKO)}`}</small></div>`).join('')}</section>`;
    if (GL.enemy.length) h += `<section class="lc-sec"><h4>${B.kind === 'wild' ? 'The wild Pokémon' : 'Their team'}</h4>${GL.enemy.map(g => `<div class="lc-row">${icon(g.s)}<span class="lc-nm">${esc(spName(g.s))} <small>Lv ${g.lv}${g.it ? ' · ' + esc(E.itemName(g.it) || '') : ''}${g.ab ? ' · ' + esc(g.ab) : ''}</small><small class="lc-mv">${g.mv.map(id => esc(mvName(id))).join(' · ')}</small></span>${hpBar(hpPctOf(g.hp, g.maxHp))}</div>`).join('')}</section>`;
    if (B.lines.length) h += `<section class="lc-sec"><h4>Battle log</h4><ol class="lc-lines">${B.lines.slice(-12).map(l => `<li>${esc(l)}</li>`).join('')}</ol></section>`;
    if (B.checks.length) { const ok = B.checks.filter(c => c.ok).length; h += `<p class="small muted">Their AI did what the Coach expected ${ok} of ${B.checks.length} time${B.checks.length === 1 ? '' : 's'}.</p>`; }
    return h;
  }
  async function onCoachClick(e) {
    const b = e.target.closest('[data-pc]'); if (!b || b.tagName === 'INPUT') return;
    const what = b.dataset.pc;
    if (what === 'over') { PLAY.setOver(!PLAY.overOn); GL.nextHtml = null; paintSoon(true); return; }
    if (what === 'pilot') { pilotStart(); return; }
    if (what === 'pilot-stop') { pilotStop('Stopped: the controls are yours.'); return; }
    if (what === 'sheet') {   // the strip: the Coach's tab (in portrait, again: back to the pad)
      if (padMode() && GL.dock && S.screen === 'coach') { GL.dock = false; paintTabs(); paintSoon(true); }
      else go('coach');
      return;
    }
    if (what === 'tab') {
      const k = b.dataset.tab;
      if (k === 'pad' || (padMode() && GL.dock && tabOf(S.screen) === k && S.screen === k)) { GL.dock = false; paintTabs(); paintSoon(true); return; }
      go(k);
      return;
    }
    if (what === 'undo') { await undoNote(b.dataset.id); renderStatus(); return; }
    if (what === 'plan' || what === 'replan') {
      if (S.planning) return;
      const keep = S.planBoss, tb = D.bosses[+b.dataset.bi];
      if (tb && tb.route) tb.cap = capNow();
      GL.planPick = +b.dataset.bi;
      S.planBoss = +b.dataset.bi;
      const key = planKey();
      if (what === 'replan') delete S.plans[key];
      runPlan(key, true).then(() => paintSoon(true));
      S.planBoss = keep;   // runPlan read it before its first wait
      paintSoon(true);
      return;
    }
    if (what === 'fullplan') { S.planBoss = +b.dataset.bi; go('fight'); return; }
    if (what === 'enc') {   // set an area's encounter by hand when the Coach got it wrong
      const area = b.dataset.area, prev = (S.run.enc || {})[area] || null, v = b.dataset.v;
      setEnc(area, v === 'undo' ? null : v === 'skip' ? { r: 'skipped' } : { r: 'failed' });
      if (v === 'undo') S.run.encKeep = (S.run.encKeep || []).filter(x => x !== area);
      addNote(v === 'undo' ? `Your encounter on ${esc(area)} is open again.` : v === 'skip' ? `No encounter on ${esc(area)}.` : `Missed your encounter on ${esc(area)}.`, () => setEnc(area, prev));
      paintSoon(true);
      return;
    }
    if (what === 'ask') {
      const v = b.dataset.v, ask = GL.ask; GL.ask = null;
      if (ask && ask.kind === 'match') {
        if (v === 'follow') { GL.decided = 'follow'; syncTeam(); syncBadges(); }
        else if (v === 'newrun') { GL.decided = null; startNewRun(); }
        else { GL.decided = 'no'; for (const g of GL.party) if (g) GL.noFollow.add(g.pid); }
      } else if (ask && ask.kind === 'lost' && v === 'endrun') startNewRun();
      else if (ask && ask.kind === 'gone') {
        const rs = S.roster.filter(r => ask.keys.includes(r.key));
        if (v === 'remove') dropGone(rs);
        else { S.run.goneKeep = [...new Set((S.run.goneKeep || []).concat(rs.map(r => r.pid)))]; store.saveRun(); }
      }
      else if (ask && ask.kind === 'mode' && v === 'mode') { S.run.mode = ask.to; store.saveRun(); render(); addNote(`The Coach is on ${ask.to === 'normal' ? 'Normal + Minimal Grinding' : 'Hardcore'} now, like your game.`, null); }
      paintSoon(true);
    }
  }
  function onCoachChange(e) {
    const t = e.target.closest('[data-pc="follow"]'); if (!t) return;
    setFollowPref(t.checked);
    if (t.checked) { if (GL.decided === 'no') { GL.decided = null; GL.noFollow.clear(); } syncTeam(); syncBadges(); }
    paintSoon(true);
  }
  const SCREENS = { coach: 'The Coach', run: 'Your run', team: 'Pokémon', areas: 'All areas', fight: 'Plan any fight', more: 'More', side: 'Side quests & services', check: 'Quick check', runs: 'Past runs & starters' };
  function go(screen) {
    if (screen === 'newrun') { toggleMenu(false); startNewRun(); return; }
    if (screen === 'play') screen = 'coach';
    S.screen = SCREENS[screen] ? screen : 'coach';
    GL.dock = true;   // in portrait the screen takes the pad's place (🎮 brings it back)
    toggleMenu(false);
    render();
    main.classList.remove('screen-in'); void main.offsetWidth; main.classList.add('screen-in');
    toScreenTop();
  }
  /** The top of the screen just opened: the panel's own scroll with a game up, else the page's (the tabs in sight). */
  function toScreenTop() {
    if (!DOCK) { window.scrollTo(0, 0); return; }
    if (PLAY && PLAY.inGame) { DOCK.body.scrollTop = 0; window.scrollTo(0, 0); return; }
    const r = DOCK.tabs.getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight - 80) window.scrollBy(0, r.top - 90);
  }
  function toggleMenu(open) {
    const menu = $('#menu'), btn = $('#menu-btn'); if (!menu || !btn) return;
    const on = open == null ? menu.hidden : open;
    menu.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false');
  }
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); go(g.dataset.go); return; }
    if (e.target.closest('#menu-btn')) { toggleMenu(); return; }
    if (!e.target.closest('#menu')) toggleMenu(false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleMenu(false); });

  function render() {
    if (!D) return;
    syncMode();
    stopStages();
    renderStatus();
    if (!SCREENS[S.screen]) S.screen = 'coach';
    // the Play page holds every screen: the panel beside or under the game (or, if it didn't load, the page as before)
    const d = dock();
    if (d) { PLAY.show(); paintTabs(); }
    const scr = d || S.screen !== 'coach' ? S.screen : 'run';
    document.querySelectorAll('#menu [data-go]').forEach(b => b.setAttribute('aria-current', b.dataset.go === scr ? 'page' : 'false'));
    if (d && scr === 'coach') { main.hidden = true; d.sheet.hidden = false; GL.sheetHtml = ''; paintSoon(true); return; }
    if (d) { d.sheet.hidden = true; paintSoon(false); }
    main.hidden = false;
    if (scr === 'run') renderRun();
    else if (scr === 'team') renderTeam();
    else if (scr === 'areas') renderRoutes();
    else if (scr === 'fight') renderPlan();
    else if (scr === 'runs') renderRuns();
    else if (scr === 'side') renderSide();
    else if (scr === 'more') renderMore();
    else renderWhatIf('');
  }

  // ---------------- TEAM ----------------
  // ---------------- stats as the game shows them: base, level, IVs, EVs, nature ----------------
  const STATS6 = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const STAT_FULL = { hp: 'HP', atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
  function statOf(k, base, lv, iv, ev, nat) {
    const core = Math.floor((2 * base + iv + Math.floor(ev / 4)) * lv / 100);
    if (k === 'hp') return base === 1 ? 1 : core + lv + 10;
    const n = D.natures[nat] || {};
    return Math.floor((core + 5) * (n.u === k ? 110 : n.d === k ? 90 : 100) / 100);
  }
  const ivOf = m => (Array.isArray(m.iv) && m.iv.length === 6 ? m.iv : [31, 31, 31, 31, 31, 31]);
  const evOf = m => (Array.isArray(m.ev) && m.ev.length === 6 ? m.ev : [0, 0, 0, 0, 0, 0]);
  function monStats(m, lv) {
    const b = E.sp(m.s).s, iv = ivOf(m), ev = evOf(m);
    return Object.fromEntries(STATS6.map((k, i) => [k, statOf(k, b[i], lv || m.lv, iv[i], ev[i], m.nat)]));
  }
  /** The IVs (a range at low levels) and EVs that give the stats your game shows; null for a stat nothing explains. */
  function readStats(m, shown) {
    const b = E.sp(m.s).s;
    return STATS6.map((k, i) => {
      const v = shown[i];
      if (!(v > 0)) return null;
      const ok = [];
      for (let iv = 0; iv <= 31; iv++) if (statOf(k, b[i], m.lv, iv, 0, m.nat) === v) ok.push(iv);
      if (ok.length) return { lo: ok[0], hi: ok[ok.length - 1], ev: 0 };
      for (let ev = 4; ev <= 252; ev += 4) if (statOf(k, b[i], m.lv, 31, ev, m.nat) === v) return { lo: 31, hi: 31, ev };   // EVs from battles
      return null;
    });
  }
  /** Keep what the stats say: IVs in the middle of what fits (narrowed by earlier entries), EVs, and the numbers themselves. */
  function setStats(m, shown) {
    const fit = readStats(m, shown);
    if (fit.some(x => !x)) return fit;
    const prev = m.statsAt && m.statsAt.ivr;
    const ivr = fit.map((x, i) => {
      if (prev && prev[i] && !x.ev) { const lo = Math.max(x.lo, prev[i][0]), hi = Math.min(x.hi, prev[i][1]); if (lo <= hi) return [lo, hi]; }
      return [x.lo, x.hi];
    });
    m.iv = ivr.map(([lo, hi]) => Math.round((lo + hi) / 2));
    m.ev = fit.map(x => x.ev);
    m.statsAt = { lv: m.lv, s: m.s, st: shown.slice(), ivr };
    m.ivGuess = false;
    return fit;
  }
  /** Where its IVs come from, in words. */
  function ivSource(m) {
    if (m.statsAt) return `From your game's numbers at Lv ${m.statsAt.lv}.`;
    // Minimal Grinding (on in Hardcore too: its script sets both flags) gives every Pokemon you get perfect IVs and no EVs
    // (the game's code: 0x090786C0 and 0x090945F6)
    if (m.ivGuess) return 'Perfect IVs and no EVs (Minimal Grinding), except Speed: estimated from who moved first in a battle.';
    return 'Perfect IVs (31) and no EVs: Minimal Grinding, which Hardcore turns on too, gives every Pokémon you get these, so these numbers match your game.';
  }

  function monCard(m) {
    const s = E.sp(m.s); const ab = E.abilityInfo(m.ab);
    const moves = (m.mv || []).map(id => moveChip(id, E.isBanned(id, s.g) ? 'banned in Hardcore' : '')).join('');
    const over = m.lv > capNow() ? `<span class="tag ban">above cap ${capNow()}</span>` : '';
    const moveTo = m.box === 'party' ? 'box' : 'party';
    const evo = evoSummary(m.s);
    return `<div class="card" data-key="${esc(m.key)}">
      <div class="slot">${icon(m.s, 'x2')}<div class="who"><b>${esc(monName(m))}</b><div class="row" style="gap:6px">${typesHTML(s.t)}<span class="lv">Lv ${m.lv}</span>${over}${m.box === 'dead' ? '<span class="tag ban">fainted</span>' : ''}</div></div></div>
      <dl class="kv"><dt>Ability</dt><dd>${esc(m.ab || '—')}${ab.x ? ' <span class="tag">Radical Red ability</span>' : ''}${m.ab && E.hardcoreAbility(m.ab, m.s) !== m.ab ? ` <span class="tag ban">Hardcore: ${esc(E.hardcoreAbility(m.ab, m.s))}</span>` : ''}</dd>
        <dt>Item</dt><dd>${esc(E.itemName(m.it) || '—')}</dd><dt>Nature</dt><dd>${esc(natureText(m.nat))}</dd>${m.met ? `<dt>Caught</dt><dd>${esc(m.met)}</dd>` : ''}
        ${evo.length ? `<dt>Evolves</dt><dd>${evo.map(esc).join('<br>')}</dd>` : ''}</dl>
      <div class="moves">${moves || '<span class="muted small">No moves entered</span>'}</div>
      ${m.box === 'dead' ? '' : `<div class="row">
        <button class="btn small primary" data-act="mon">Level &amp; advice</button>
        <button class="btn small" data-act="edit">Edit</button>
        <button class="btn small" data-act="advice">Move plan</button>
        <button class="btn small" data-act="move" ${m.box !== 'party' && party().length >= 6 ? 'disabled title="Your party is full"' : ''}>To ${moveTo}</button>
        <button class="btn small ghost" data-act="faint">Fainted…</button>
      </div>`}
      ${m.box === 'dead' ? `<div class="row"><button class="btn small" data-act="edit">Edit</button><button class="btn small ghost" data-act="delete">Delete…</button></div>` : ''}
    </div>`;
  }
  function renderTeam() {
    const p = party(), box = S.roster.filter(m => m.box === 'box'), dead = S.roster.filter(m => m.box === 'dead');
    let html = '';
    if (S.example) html += `<div class="banner">This is an example team so you can see how the Coach works. Nothing here is saved. Add your first Pokémon to start your own.</div>`;
    if (!S.roster.length) {
      html += `<div class="empty"><h2>Add the Pokémon you have</h2>
        <p class="small" style="max-width:46ch;margin:0">Enter each Pokémon as you catch it: species, level, nature, ability, item and moves. The Coach then plans every Hardcore boss fight with them: lineup, lead and every turn.</p>
        <div class="row" style="justify-content:center"><button class="btn primary" data-act="add">Add a Pokémon</button><button class="btn" data-act="import">Import save file</button><button class="btn" data-act="example">Try an example team</button></div></div>`;
      main.innerHTML = html; wireTeam(); return;
    }
    if (!S.example && S.roster.length && !alive().length) html += `<div class="banner" style="display:grid;gap:8px"><b>Every Pokémon you had has fainted: that's a wipe.</b><span>Save this run to your history and start fresh in one step.</span><div><button class="btn primary" data-act="endrun">End this run…</button></div></div>`;
    // the party menu, as the game lays it out: the lead on the left, the other five on the right
    html += `<section class="section"><div class="pm" role="group" aria-label="Your party">
        <div class="pm-grid">${partySlotHTML(p[0], 0)}<div class="pm-rest">${[1, 2, 3, 4, 5].map(k => partySlotHTML(p[k], k)).join('')}</div></div>
        <div class="pm-msg"><span class="pm-say">${p.length ? 'Choose a Pokémon.' : 'No Pokémon in your party. Move some from your box.'}</span>
          <span class="pm-btns"><button class="pm-btn" data-act="add">Add</button><button class="pm-btn" data-act="import">Import save</button></span></div>
      </div></section>`;
    if (box.length) html += `<section class="section"><div class="head"><h2>PC box</h2><span class="note">${box.length} Pokémon · tap one to see it</span></div>
      <div class="pc">${box.map(m => `<button class="pc-mon" data-mon="${esc(m.key)}" aria-label="${esc(monName(m))}, level ${m.lv}">${icon(m.s)}<span>Lv${m.lv}</span>${m.it ? '<i class="pm-held"></i>' : ''}</button>`).join('')}</div></section>`;
    if (dead.length) html += `<section class="section"><div class="head"><h2>Graveyard</h2></div><div class="graveyard">${dead.map(m => `<div class="grave-slot">${graveHTML(m)}<span class="small muted">${esc(deathLine(m))}</span></div>`).join('')}</div>
      <details class="more"><summary>Edit the fallen (${dead.length})</summary><div class="section" style="margin-top:8px">${dead.map(monCard).join('')}</div></details></section>`;
    html += tmCaseHTML();
    html += bagHTML();
    main.innerHTML = html;
    wireTeam();
    wireTMCase();
    wireBag();
    main.querySelectorAll('[data-mon]').forEach(b => b.onclick = () => { const m = S.roster.find(x => x.key === b.dataset.mon); if (m) openMon(m); });
  }
  /** One slot of the party menu: icon (with a held-item mark), name, level, HP bar and HP. */
  function partySlotHTML(m, k) {
    if (!m) return `<div class="pm-slot pm-empty" aria-hidden="true"></div>`;
    const sp = E.sp(m.s), hp = monStats(m).hp;
    return `<button class="pm-slot${k === 0 ? ' pm-lead' : ''}" data-mon="${esc(m.key)}" aria-label="${esc(monName(m))}, level ${m.lv}${m.it ? ', holds ' + esc(E.itemName(m.it)) : ''}">
      <span class="pm-ico">${icon(m.s)}${m.it ? '<i class="pm-held"></i>' : ''}</span>
      <span class="pm-name">${esc(m.nick || sp.n)}</span>
      <span class="pm-lv">Lv${m.lv}${m.lv > capNow() ? ' <span class="pm-over">over cap</span>' : ''}</span>
      <span class="pm-hp"><b>HP</b><span class="pm-bar"><i></i></span></span>
      <span class="pm-hpn">${hp}/${hp}</span>
    </button>`;
  }
  // ---------------- TMs: the ones in your case, and the ones you pick up on the way ----------------
  // Radical Red's TMs are reusable (Brock: "A TM is good for multiple uses"): once you have one, every Pokemon that can
  // learn it can. Where and when each can first be had comes from the game's scripts and the world walk (flow.tmsBefore).
  let TMMEMO = { key: '', at: new Map() };
  function tmSources(stepK) {
    const key = JSON.stringify([modeNow(), S.run.beaten, S.run.route || [], S.run.skipped || []]);
    if (TMMEMO.key !== key) TMMEMO = { key, at: new Map() };
    if (!TMMEMO.at.has(stepK)) TMMEMO.at.set(stepK, FLOW && FLOW.tmsBefore ? FLOW.tmsBefore(stepK, S.run) : new Map());
    return TMMEMO.at.get(stepK);
  }
  /** TMs picked up or handed over at places you've been (shops aren't: you buy those), less any you unticked. */
  let HAVEMEMO = { key: '', have: null, auto: null, by: new Map() };
  function tmMemo() {
    const key = JSON.stringify([modeNow(), S.run.beaten, S.run.passed || [], S.run.skipped || [], S.run.route || [], S.run.at || null, S.run.tms || [], S.run.tmNo || [], Object.keys(S.run.enc || {}).length]);
    if (HAVEMEMO.key !== key) HAVEMEMO = { key, have: null, auto: null, by: new Map() };
    return HAVEMEMO;
  }
  function tmsAuto() {
    const M = tmMemo();
    if (M.auto) return new Set(M.auto);
    const no = new Set(S.run.tmNo || []), out = new Set();
    if (FLOW) for (const [t, x] of tmSources(runProgress().current)) if (x.via == null && x.how !== 'shop' && !no.has(t)) out.add(t);
    M.auto = out;
    return new Set(out);
  }
  /** The TMs you have now: the ones you ticked or a save gave, and the ones picked up on the way. */
  function tmsHave() {
    const M = tmMemo();
    if (!M.have) { const out = tmsAuto(); for (const t of S.run.tms || []) out.add(t); M.have = [...out].sort((a, b) => a - b); }
    return M.have.slice();
  }
  /** The TMs you can have by a fight (boss index): yours, and every one on your way there, shops included. */
  function tmsByFight(bi) {
    const M = tmMemo();
    if (!M.by.has(bi)) {
      const out = new Set(tmsHave());
      const g = FLOW && FLOW.groupOf(bi), st = g && FLOW.steps.find(s => s.kind === 'fight' && s.g === g);
      if (st) for (const [t, x] of tmSources(st.k)) if (x.via == null) out.add(t);
      M.by.set(bi, [...out].sort((a, b) => a - b));
    }
    return M.by.get(bi).slice();
  }
  /** Where a TM you don't have yet is on your way: "on Route 9", "a gift in Pewter City", "sold in Celadon City". */
  function tmOnWay(t, bi) {
    const g = FLOW && FLOW.groupOf(bi), st = g && FLOW.steps.find(s => s.kind === 'fight' && s.g === g);
    const x = st ? tmSources(st.k).get(t) : null;
    if (!x) return '';
    const area = x.area || '';
    return x.how === 'shop' ? `buy it${area ? ' in ' + area : ''}` : x.how === 'gift' ? `a gift${area ? ' in ' + area : ''}` : `pick it up${area ? ' in ' + area : ''}`;
  }
  /** Tick or untick a TM: an automatic one you untick is remembered as missed. */
  function setTM(t, on) {
    const set = new Set(S.run.tms || []), no = new Set(S.run.tmNo || []);
    if (on) { set.add(t); no.delete(t); } else { set.delete(t); if (tmsAuto().has(t) || tmSources(runProgress().current).has(t)) no.add(t); }
    S.run.tms = [...set].sort((a, b) => a - b); S.run.tmNo = [...no].sort((a, b) => a - b);
  }
  // ---------------- TM case: which TMs you own (move advice only uses these) ----------------
  function tmCaseHTML() {
    const auto = tmsAuto();
    const owned = new Set(tmsHave());
    return `<details class="more" id="tmcase" ${S.tmOpen ? 'open' : ''}><summary>TMs you have (${owned.size})</summary>
      <p class="note">TMs lying around or handed over where you've been are ticked for you (from the game's own scripts); untick any you missed, tick the ones you buy. Radical Red's TMs are reusable: one TM teaches every Pokémon that can learn it.</p>
      <label class="row small" style="flex-wrap:nowrap;gap:6px"><input type="checkbox" id="tutors" ${S.run.tutors ? 'checked' : ''}> <span>Also suggest move tutor moves (${'126'} tutors, read from the ROM; you still have to reach the tutor)</span></label>
      <input class="search" id="tm-filter" placeholder="Filter by move or number" style="margin:6px 0;width:100%">
      <div class="tmgrid">${D.tms.map((id, i) => {
        const m = E.mv(id); if (!m) return '';
        const label = i < 120 ? `TM${String(i + 1).padStart(2, '0')}` : `HM${String(i - 119).padStart(2, '0')}`;
        return `<label class="tm" data-q="${esc((label + ' ' + m.f).toLowerCase())}"><input type="checkbox" data-tm="${i}" ${owned.has(i) ? 'checked' : ''}><span class="num">${label}</span> <span>${esc(m.f)}${tmWhere(i) ? `<span class="note" style="display:block">${esc(tmWhere(i))}${auto.has(i) && !(S.run.tms || []).includes(i) ? ' · picked up on your way' : ''}</span>` : ''}</span>${E.isBanned(id, '') ? ' <span class="tag ban">banned</span>' : ''}</label>`;
      }).join('')}</div></details>`;
  }
  function wireTMCase() {
    const box = $('#tmcase'); if (!box) return;
    box.addEventListener('toggle', () => { S.tmOpen = box.open; });
    const tu = $('#tutors'); if (tu) tu.onchange = () => { S.run.tutors = tu.checked; ADV.setOptions({ tutors: tu.checked }); store.saveRun(); };
    const f = $('#tm-filter');
    f.addEventListener('input', () => { const q = f.value.trim().toLowerCase(); box.querySelectorAll('.tm').forEach(el => { el.hidden = q && !el.dataset.q.includes(q); }); });
    let t = null;
    box.querySelectorAll('[data-tm]').forEach(cb => cb.addEventListener('change', () => {
      setTM(+cb.dataset.tm, cb.checked);
      box.querySelector('summary').textContent = `TMs you have (${tmsHave().length})`;
      clearTimeout(t); t = setTimeout(() => store.saveRun(), 600);
    }));
  }
  // ---------------- held items you have (item advice only gives these) ----------------
  let HELD = null;
  function heldItems() {
    if (!HELD) HELD = Object.entries(D.items).filter(([id, x]) => x.c && tmOfItem(+id) == null && !/Ball$|Potion$|Revive|Heal$|Ether$|Elixir|Repel|Mail$|Fossil|Shard$|Nugget|Pearl$|Stardust|Mushroom|Wing$|Candy|Escape Rope|Flute$|Honey|Fresh Water|Soda Pop|Lemonade|Moomoo/.test(x.n))
      .map(([id, x]) => ({ id: +id, n: x.n })).sort((a, b) => a.n.localeCompare(b.n));
    return HELD;
  }
  function bagHTML() {
    const have = new Set(S.run.bag || []);
    const where = id => ((D.itemWhere || {})[id] || []).slice(0, 2).map(([a, how]) => `${a}${how !== 'found' ? ' (' + (HOW_LABEL[how] || how) + ')' : ''}`).join(', ');
    return `<label class="switch"><input type="checkbox" id="care-on" ${S.run.care ? 'checked' : ''}><span><b>I entered the care package code (SO2Toxic)</b><span class="note" style="display:block">Radical Red then hands you items at ${(D.care || []).length} checkpoints. The Coach suggests only what it has given you so far. (Woyaopp is the Rare Candy code: the youngster in Viridian City.)</span></span></label>
      ${S.run.care ? carePackagesHTML() : ''}
      <details class="more" id="bag" ${S.bagOpen ? 'open' : ''}><summary>Held items you have (${have.size})</summary>
      <p class="note">Tick the held items you own. Each fight then suggests which Pokémon should hold what.</p>
      <input class="search" id="bag-filter" placeholder="Filter items" style="margin:6px 0;width:100%">
      <div class="tmgrid">${heldItems().map(x => `<label class="tm" data-q="${esc(x.n.toLowerCase())}"><input type="checkbox" data-bag="${x.id}" ${have.has(x.id) ? 'checked' : ''}><span>${esc(x.n)}${where(x.id) ? `<span class="note" style="display:block">${esc(where(x.id))}</span>` : ''}</span></label>`).join('')}</div></details>`;
  }
  function wireBag() {
    const ai = $('#care-on'); if (ai) ai.onchange = async () => { S.run.care = ai.checked; CARE = null; flash(ai.checked ? 'Held-item tips now include the care package items you’ve got so far.' : 'Held-item tips now use only the items you’ve ticked.'); render(); await store.saveRun(); };
    const box = $('#bag'); if (!box) return;
    box.addEventListener('toggle', () => { S.bagOpen = box.open; });
    const f = $('#bag-filter');
    f.addEventListener('input', () => { const q = f.value.trim().toLowerCase(); box.querySelectorAll('.tm').forEach(el => { el.hidden = q && !el.dataset.q.includes(q); }); });
    let t = null;
    box.querySelectorAll('[data-bag]').forEach(cb => cb.addEventListener('change', () => {
      const id = +cb.dataset.bag; const set = new Set(S.run.bag || []);
      if (cb.checked) set.add(id); else set.delete(id);
      S.run.bag = [...set];
      box.querySelector('summary').textContent = `Held items you have (${S.run.bag.length})`;
      clearTimeout(t); t = setTimeout(() => store.saveRun(), 600);
    }));
  }
  /** Which of your Pokemon should hold which of your items for this fight: each item is tried on each Pokemon against the boss
   *  team (one-on-one matchups; Mega Stones as the Mega form), the best gains are assigned greedily, then the whole fight is
   *  simulated before and after. */
  // ---------------- per-Pokemon advice: nature and when to learn what ----------------
  function openAdvice(m) {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    sheet.innerHTML = `<div class="inner"><div class="row"><h2 class="grow">${esc(monName(m))}: nature &amp; moves</h2><button class="btn ghost" id="adv-close">Close</button></div><div class="empty">Testing natures and movesets against your next big fights…</div></div>`;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    $('#adv-close').onclick = close;
    setTimeout(() => {
      const spec = specOf(m);
      const from = nextBoss();
      const tms = tmsHave();
      const na = ADV.natureAdvice(spec, from, tms, 3);
      const mp = ADV.movePlan(spec, from, bi => tmsByFight(bi), 3);
      const best = na.best, cur = na.current;
      const nat = i => natureText(i);
      const bossList = na.bosses.map(i => `${D.bosses[i].n} (cap ${D.bosses[i].cap})`).join(', ');
      const s = E.sp(m.s);
      let html = `<div class="inner"><div class="row"><h2 class="grow">${esc(monName(m))}: nature &amp; moves</h2><button class="btn ghost" id="adv-close">Close</button></div>
        <div class="card rec"><div class="lbl">Set its nature to</div><h3>${esc(nat(best.nat))}${best.nat === m.nat ? ' <span class="verdict v-safe">already set</span>' : ''}</h3>
          <p class="small" style="margin:0">${esc(na.reason)}${best.nat !== m.nat && cur ? ` Compared with ${esc(D.natures[m.nat].n)}: ${na.changes.length ? esc(na.changes.slice(0, 4).join('; ')) : 'fewer close calls, no matchup flips'}.` : ''}</p>
          <p class="note" style="margin:0">Tested against ${esc(bossList)}, at each fight's level cap with its best moves. Radical Red has a free Nature Change service, in the same menu as “Set Mon To Lvl Cap”.</p>
          <div class="chips">${na.ranked.map(r => `<span class="tag">${esc(D.natures[r.nat].n)} ${r.total.toFixed(1)}</span>`).join('')}</div></div>`;
      const evo = evoSummary(m.s);
      if (evo.length) {
        const lvEvo = (D.evo[m.s] || []).filter(([, method, param]) => [4, 8, 9, 10, 20, 21, 22, 23, 31, 32].includes(method) && param > m.lv);
        const when = lvEvo.map(([to, , param]) => {
          const by = na.bosses.find(i => D.bosses[i].cap >= param);
          return `${E.sp(to).n} at Lv ${param}${by != null ? ` (in time for ${D.bosses[by].n}, cap ${D.bosses[by].cap})` : ' (after the next big fights)'}`;
        });
        html += `<div class="card"><div class="lbl">Evolution</div><div class="small">${evo.map(esc).join('<br>')}</div>${when.length ? `<p class="note" style="margin:0">Next: ${esc(when.join('; '))}. Evolving changes its stats and moves, so check this page again afterwards.</p>` : ''}</div>`;
      }
      const rl = hasRelearner();
      const howTxt = (x, bi) => {
        if (x.tm != null) { const w = tms.includes(x.tm) ? '' : tmOnWay(x.tm, bi); return `with ${esc(x.how)}${tms.includes(x.tm) ? '' : w ? ` (${esc(w)})` : ' (not in your TM case yet)'}`; }
        if (x.lv != null && x.lv <= m.lv) return `(from the Move Relearner${rl ? ', in your party menu' : ', once you win his trial in Cerulean'}: ${x.lv ? `a Lv ${x.lv} move` : 'an evolution move'})`;
        if (x.lv != null) return `when it reaches Lv ${x.lv}`;
        if (x.tutor) return 'from a move tutor';
        return '(it knows it)';
      };
      html += `<section class="section"><h2>When to learn what</h2>${mp.steps.map(st => {
        const b = D.bosses[st.boss];
        const evolved = st.as !== m.s ? ` <span class="small muted">as ${esc(E.sp(st.as).n)}</span>` : '';
        return `<div class="card"><div class="mon-head"><span class="mon-name">Before ${esc(b.n)}${evolved}</span><span class="pill cap">cap ${st.cap}</span></div>
          <div class="moves">${st.set.map(x => moveChip(x.id, esc(x.how))).join('') || '<span class="muted small">No damaging moves available.</span>'}</div>
          ${st.add.length ? `<div class="small">${st.add.map(x => `Learn <b>${esc(E.mv(x.id).f)}</b> ${howTxt(x, st.boss)}`).join('<br>')}</div>` : '<div class="small muted">No change needed.</div>'}
          ${st.drop.length ? `<div class="small muted">Replace: ${st.drop.map(id => esc(E.mv(id).f) + (st.dead.includes(id) ? ' (does nothing in battle)' : '')).join(', ')}</div>` : ''}</div>`;
      }).join('')}
        <p class="note" style="margin:0">The best four for each fight from what it knows, every level-up move it has by then (${rl ? 'the Move Relearner is free and teaches any of them again' : 'the Move Relearner, won in the Cerulean trial, teaches old ones again for free'}) and your TMs, which you keep after teaching (Radical Red's TMs can be used again and again). A move that does nothing, like Splash, always goes.</p></section>`;
      const RM = ADV.runMoves(spec, from, () => tms, 3);
      if (RM.snaps.length) {
        html += `<section class="section"><h2>For the whole run</h2><div class="card">${RM.snaps.map(sn => `<div class="lbl">${esc(D.bosses[sn.boss].n)} (cap ${sn.cap})${sn.as !== m.s ? ` as ${esc(E.sp(sn.as).n)}` : ''}</div><div class="moves">${sn.set.map(x => moveChip(x.id, esc(x.how))).join('')}</div>`).join('')}
          ${RM.core.length ? `<p class="small" style="margin:0">Moves that keep coming back: <b>${RM.core.map(id => esc(E.mv(id).f)).join(', ')}</b>. They carry ${esc(s.n)} through the run, so keep them when you can.</p>` : ''}
          <p class="note" style="margin:0">Its best four at later big fights, from the moves it learns by then and your TMs.</p></div></section>`;
      }
      html += `<section class="section"><h2>Level-up moves still to come</h2><div class="card"><div class="moves">${mp.upcoming.length ? mp.upcoming.map(u => moveChip(u.id, `Lv ${u.lv}${u.banned ? ' · banned in Hardcore' : ''}`)).join('') : '<span class="muted small">None left.</span>'}</div>
        <p class="note" style="margin:0">When a level-up move is offered, the Coach says whether to take it. ${rl ? 'Skipping one costs nothing: the Move Relearner teaches it later.' : 'Skipping one isn\'t for good: the Move Relearner (the trial in Cerulean) teaches it later.'} If ${esc(s.n)} evolves, its move list changes, so check again after evolving.</p></div></section>`;
      const allTM = ADV.movePlan(spec, from, D.tms.map((_, i) => i), 3);
      const allRun = ADV.runMoves(spec, from, () => D.tms.map((_, i) => i), 3);
      const wanted = new Map();
      for (const stp of allTM.steps.concat(allRun.snaps)) for (const x of stp.set) if (x.tm != null && !tms.includes(x.tm) && !wanted.has(x.tm)) wanted.set(x.tm, { id: x.id, boss: D.bosses[stp.boss].n });
      if (wanted.size) html += `<section class="section"><h2>TMs worth getting</h2><div class="card">${[...wanted.entries()].map(([t, x]) => `<div class="small"><b>${tmName(t)} ${esc(E.mv(x.id).f)}</b> would make its best set for ${esc(x.boss)}${tmWhere(t) ? ` · <span class="muted">${esc(tmWhere(t))}</span>` : ' · <span class="muted">location not found in the map scripts</span>'}</div>`).join('')}
        <p class="note" style="margin:0">Where each TM is, read from the maps' scripts: items on the ground, hidden items, gifts and shops.</p></div></section>`;
      html += `<p class="note">Move advice uses ${tms.length} TM${tms.length === 1 ? '' : 's'} from your TM case. Tick TMs under Pokémon as you get them.</p></div>`;
      sheet.innerHTML = html;
      $('#adv-close').onclick = close;
    }, 30);
  }
  function wireTeam() {
    main.querySelectorAll('[data-act]').forEach(btn => btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      const card = btn.closest('[data-key]'); const m = card ? S.roster.find(x => x.key === card.dataset.key) : null;
      if (act === 'add') openEditor(null);
      else if (act === 'import') openImport();
      else if (act === 'endrun') openEndRun('wipe');
      else if (act === 'example') loadExample();
      else if (act === 'edit') openEditor(m);
      else if (act === 'mon') openMon(m);
      else if (act === 'advice') openAdvice(m);
      else if (act === 'move') { m.box = m.box === 'party' ? 'box' : 'party'; render(); await store.saveMon(m); }
      else if (act === 'faint') {
        btn.textContent = 'Confirm: mark as fainted'; btn.dataset.act = 'faint2'; btn.classList.add('primary');
        btn.addEventListener('click', async () => { m.box = 'dead'; m.died = { at: Date.now(), before: D.bosses[nextBoss()].n }; render(); funeral([m]); await store.saveMon(m); }, { once: true });
      } else if (act === 'delete') {
        btn.textContent = 'Confirm delete'; btn.dataset.act = 'delete2'; btn.classList.add('primary');
        btn.addEventListener('click', async () => { S.roster = S.roster.filter(x => x !== m); render(); await store.deleteMon(m.key); }, { once: true });
      }
    }));
  }
  function loadExample() {
    const find = n => D.species.find(s => s.n === n).i;
    const mvs = names => names.map(n => D.moves.find(m => m.f === n || m.n === n).i);
    const nat = n => D.natures.findIndex(x => x.n === n);
    S.example = true;
    S.roster = [
      { key: 'ex1', s: find('Squirtle'), lv: 16, nat: nat('Modest'), ab: 'Torrent', it: null, mv: mvs(['Water Gun', 'Bite', 'Rapid Spin', 'Water Pulse']), box: 'party' },
      { key: 'ex2', s: find('Pidgey'), lv: 15, nat: nat('Jolly'), ab: 'Keen Eye', it: null, mv: mvs(['Gust', 'Quick Attack', 'Tackle']), box: 'party' },
      { key: 'ex3', s: find('Mankey'), lv: 16, nat: nat('Adamant'), ab: 'Vital Spirit', it: null, mv: mvs(['Karate Chop', 'Low Kick', 'Fury Swipes']), box: 'party' },
      { key: 'ex4', s: find('Pikachu'), lv: 15, nat: nat('Timid'), ab: 'Static', it: null, mv: mvs(['ThunderShock', 'Quick Attack', 'Electro Ball']), box: 'party' },
    ];
    render();
  }

  // ---------------- keeping your team up to date: levels, new moves, evolutions, natures, held items ----------------
  const LEVEL_EVO = new Set([4, 8, 9, 10, 11, 12, 13, 20, 21, 22, 23, 31, 32]);
  /** Level-up moves a species learns at exactly this level (0: on evolving). */
  function movesAt(sid, lv) { const L = D.learn[sid]; return L ? [...new Set(L.l.filter(([l, id]) => l === lv && E.mv(id)).map(([, id]) => id))] : []; }
  /** What it can evolve into by leveling up to `lv` ([] if nothing). Some branch: day or night, male or female, Attack vs Defense. */
  function levelEvolutions(sid, lv) { return (D.evo[sid] || []).filter(([to, method, param]) => LEVEL_EVO.has(method) && param <= lv && E.sp(to)).map(([to, , , how]) => ({ to, how })); }
  function levelEvolution(sid, lv) { const l = levelEvolutions(sid, lv); return l.length ? l[0].to : null; }
  /** Which form it's evolving into: the only one, or the one the player saw (null: it didn't evolve). */
  async function whichEvolution(m, lv) {
    const opts = levelEvolutions(m.s, lv);
    if (opts.length < 2) return opts.length ? opts[0].to : null;
    const nm = m.nick || E.sp(m.s).n;
    const a = await ask(`<div class="cele-kicker">What? ${esc(nm)} is evolving!</div>
      <p class="small" style="margin:0">It can become ${opts.length === 2 ? 'either of these' : 'one of these'}. Which one is it turning into in your game?</p>
      <div class="evo-pick">${opts.map(o => `<button class="btn" data-answer="${o.to}">${icon(o.to, 'x2')}<span><b>${esc(E.sp(o.to).n)}</b><small>${esc(o.how)}</small></span></button>`).join('')}</div>
      <button class="btn ghost" data-answer="none">I stopped it</button>`);
    return a === 'none' ? null : +a;
  }
  // ---------------- the care package cheat (code SO2Toxic): items at checkpoints, read from the ROM ----------------
  let HELD_SET = null;
  function heldSet() { if (!HELD_SET) HELD_SET = new Set(heldItems().map(x => x.id)); return HELD_SET; }
  /** Where a package is on the run path (for ordering): its area's step, or the fight that wins its badge. */
  /** The run step of the fight a package comes after (pk.tr, a trainer id read from the game's scripts and maps:
   *  the Rocket at the end of Nugget Bridge, Archer before Mt. Moon's exit...), or -1. */
  const careFightStep = (pk, P) => pk.tr == null ? -1
    : P.steps.findIndex(st => st.step.kind === 'fight' && st.step.g.members.some(i => D.bosses[i].id === pk.tr));
  function careOrder(pk, P) {
    const f = pk.after ? -1 : careFightStep(pk, P);
    const k = f >= 0 ? f + 0.5 : P.steps.findIndex(st => pk.after === 'Champion' ? st.step.kind === 'champion'
      : pk.after ? st.step.kind === 'fight' && st.step.g.members.some(i => D.bosses[i].ms === pk.after)
      : st.step.kind === 'areas' && st.step.areas.includes(pk.area));
    return k < 0 ? 1e9 : k;
  }
  /** Has the run reached this package? Its badge (or the Champion) is won; the fight it comes after is won, skipped
   *  or behind you; or else its area is behind you or has an encounter logged. */
  function carePassed(pk, P) {
    if (pk.after === 'Champion') return !!S.run.postgame || !!(FLOW.champ && FLOW.champ.members.some(i => S.run.beaten.includes(i)));
    if (pk.after) return D.bosses.some((b, i) => b.ms === pk.after && S.run.beaten.includes(i));
    const f = careFightStep(pk, P);
    if (f >= 0) return !!(P.steps[f].done || P.steps[f].passed || f < P.current);
    if ((S.run.enc || {})[pk.area]) return true;
    return P.steps.some((st, k) => k < P.current && st.step.kind === 'areas' && st.step.areas.includes(pk.area));
  }
  function careWhere(pk) {
    if (pk.after) return pk.after === 'Champion' ? 'from Mom after you become Champion' : `after the ${pk.after}`;
    const b = pk.tr != null && D.bosses.find(x => x.id === pk.tr);
    return b ? `in ${pk.area}, after ${b.cls ? b.cls + ' ' : ''}${b.n}` : `in ${pk.area}`;
  }
  let CARE = null;
  /** The care package so far: packages in run order (got or not), items handed over (id -> where) and items still to come. */
  function careState() {
    const key = JSON.stringify([modeNow(), !!S.run.care, S.run.beaten, Object.keys(S.run.enc || {}), S.run.passed, S.run.skipped, !!S.run.postgame, !!S.run.started]);
    if (CARE && CARE.key === key) return CARE;
    const P = runProgress();
    const list = (D.care || []).map(pk => ({ pk, got: carePassed(pk, P), at: careOrder(pk, P) })).sort((a, b) => a.at - b.at);
    const now = new Map(), later = new Map();
    if (S.run.care) for (const x of list) for (const [id] of (modeNow() === 'normal' && x.pk.n ? x.pk.n : x.pk.items)) {
      if (x.got) { if (!now.has(id)) now.set(id, careWhere(x.pk)); }
      else if (!later.has(id)) later.set(id, careWhere(x.pk));
    }
    for (const id of now.keys()) later.delete(id);
    CARE = { key, list, now, later };
    return CARE;
  }
  function carePackagesHTML() {
    const C = careState();
    const next = C.list.find(x => !x.got);
    const names = pk => pk.items.map(([id, q]) => E.itemName(id) + (q !== 10 ? ` ×${q}` : '')).join(', ');
    return `<details class="more"><summary>Care package: ${C.list.filter(x => x.got).length} of ${C.list.length} so far${next ? ` · next ${esc(careWhere(next.pk))}` : ''}</summary>
      <div class="care-list">${C.list.map(x => `<div class="care-row${x.got ? ' got' : ''}"><span class="care-mark" aria-hidden="true">${x.got ? '✓' : '○'}</span><div><b>${esc(careWhere(x.pk).replace(/^in /, ''))}</b><span class="small muted"> ${esc(names(x.pk))}</span></div></div>`).join('')}</div>
      <p class="note" style="margin:0">${modeNow() === 'normal' ? 'Normal Mode with Minimal Grinding adds weather rocks, terrain seeds, Weakness Policy, Throat Spray, Air Balloon and Terrain Extender to Hardcore’s lists (no EV items: Minimal Grinding).' : 'Hardcore Mode leaves some items out (weather rocks, terrain seeds, Weakness Policy, Throat Spray, Air Balloon, Terrain Extender, EV items).'} Each checkpoint is a spot you walk over in that area. Some sit past a fight or a gym there (they count once that fight is behind you), and Mom's comes after the Champion.</p></details>`;
  }
  /** Items the advice may hand out: the care package so far, what you've ticked, and what your team holds. */
  function itemPool() {
    const pool = new Map(), held = heldSet();
    for (const id of careState().now.keys()) if (held.has(id)) pool.set(id, 10);
    for (const id of S.run.bag || []) pool.set(id, (pool.get(id) || 0) + 1);
    for (const m of S.roster) if (m.it && m.box !== 'dead') pool.set(m.it, (pool.get(m.it) || 0) + 1);
    return pool;
  }
  /** Care package items that haven't come yet, for "better later" tips (id -> where it comes). */
  function laterPool() { const held = heldSet(), out = new Map(); for (const [id, w] of careState().later) if (held.has(id)) out.set(id, w); return out; }
  function itemFrom(id) { const w = careState().now.get(id); return w ? `care package, ${w}` : (S.run.bag || []).includes(id) ? 'in your bag' : 'one of your Pokémon holds it'; }
  /** The Pokemon as it will fight: at the level cap (or above) and evolved by then, unless you stopped its evolution. */
  function fightForm(m, cap) {
    const lv = Math.max(m.lv, cap);
    if (lv === m.lv) return m;
    const out = Object.assign({}, m, { lv });
    const to = m.noEvo ? m.s : evolvedBy(m.s, lv);
    if (to !== m.s && E.sp(to)) { const slot = E.sp(m.s).a.indexOf(m.ab); out.s = to; out.ab = E.sp(to).a[slot >= 0 ? slot : 0] || E.sp(to).a[0]; }
    return out;
  }
  function formNote(m, f) { return f === m ? '' : `at Lv ${f.lv}${f.s !== m.s ? ' as ' + E.sp(f.s).n : ''}`; }
  /** How one Pokemon holding one item does against a boss team (safe 3 ... lose 0, minus the chance of fainting). */
  function itemScore(m, it, team) {
    const VS = { safe: 3, ok: 2, risky: 1, lose: 0 };
    let spec = specOf(m, { it });
    const mega = it && SIM.heldForm({ spec, item: it });
    if (mega) spec = Object.assign({}, spec, { s: mega, ab: (E.sp(mega).a || [])[0] || spec.ab });
    return team.reduce((sum, t) => { const mu = E.matchup(Object.assign({}, spec, { entry: true }), Object.assign({}, t, { entry: true })); return sum + VS[mu.verdict] - mu.risk; }, 0);
  }

  /** A question over the page that waits for an answer: resolves with the data-answer of the button tapped. */
  function ask(html, cls) {
    return new Promise(resolve => {
      let el = $('#ask');
      if (!el) { el = document.createElement('div'); el.id = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); overlayRoot().appendChild(el); }
      el.className = 'cele ask ' + (cls || '');
      el.innerHTML = `<div class="cele-card ask-card">${html}</div>`;
      el.hidden = false; void el.offsetWidth; el.classList.add('on');
      el.querySelectorAll('[data-answer]').forEach(b => b.onclick = ev => {
        ev.stopPropagation();
        el.classList.remove('on');
        setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; el.innerHTML = ''; } }, 220);
        resolve(b.dataset.answer);
      });
      const first = el.querySelector('[data-answer].primary, [data-answer]'); if (first) first.focus({ preventScroll: true });
    });
  }
  /** "Totodile wants to learn Bite": learn it (and what to forget) or skip, with the Coach's advice. */
  async function offerMove(m, id, when) {
    const mv = E.mv(id), sp = E.sp(m.s);
    if (!mv || (m.mv || []).includes(id)) return;
    if (E.isBanned(id, sp.g)) return;   // Hardcore won't let your Pokemon learn it
    const nm = m.nick || sp.n;
    if ((m.mv || []).length < 4) { m.mv = (m.mv || []).concat(id); flash(`${nm} learned ${mv.f}!`); return; }
    const adv = ADV.learnAdvice(specOf(m), id, nextBoss(), { relearner: hasRelearner() });
    const answer = await ask(`<div class="cele-kicker">${esc(nm)} wants to learn ${esc(mv.f)}</div>
      <div class="moves" style="width:100%">${moveChip(id, when)}</div>
      <p class="small" style="margin:0;text-align:left"><b>${adv.learn ? `Coach: learn it and forget ${esc(E.mv(adv.forget).f)}.` : 'Coach: skip it.'}</b> ${esc(adv.reason)}</p>
      <div class="lbl" style="justify-self:start">Forget which move?</div>
      <div class="cmd-moves" style="width:100%">${m.mv.map(x => { const k = E.mv(x); if (!k) return ''; const pick = adv.learn && adv.forget === x;
        return `<button class="mvbtn${pick ? ' pick' : ''}" data-answer="${x}" style="--t:${TYPE_COLORS[k.t] || '#888888'}"><span class="mvn">${esc(k.f)}</span><span class="mvm">${esc(k.t)} · ${k.k === 'X' ? 'status' : (k.p > 1 ? k.p : '—')}</span>${pick ? '<span class="cp">Coach pick</span>' : ''}</button>`; }).join('')}</div>
      <button class="btn${adv.learn ? '' : ' primary'}" data-answer="skip">Don't learn ${esc(mv.f)}</button>`);
    if (answer === 'skip') { flash(`${nm} did not learn ${mv.f}.`); return; }
    const forget = +answer;
    m.mv = m.mv.map(x => (x === forget ? id : x));
    flash(`${nm} forgot ${E.mv(forget).f} and learned ${mv.f}!`);
  }
  /** The game's evolution scene: the sprite flashes between the two forms, faster and faster. Resolves false if stopped. */
  function evolveScene(m, to) {
    const from = E.sp(m.s), into = E.sp(to), nm = m.nick || from.n;
    return new Promise(resolve => {
      let el = $('#ask');
      if (!el) { el = document.createElement('div'); el.id = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); overlayRoot().appendChild(el); }
      el.className = 'cele ask evo';
      el.innerHTML = `<div class="cele-card evo-card"><div class="evo-stage"><span class="evo-a">${front(m.s, 'x2')}</span><span class="evo-b">${front(to, 'x2')}</span></div>
        <div class="cele-text evo-text" aria-live="polite">What? ${esc(nm)} is evolving!</div>
        <div class="row" style="justify-content:center"><button class="btn small ghost" id="evo-stop">Stop it, keep ${esc(from.n)}</button></div></div>`;
      el.hidden = false; void el.offsetWidth; el.classList.add('on');
      const card = el.querySelector('.evo-card'), text = el.querySelector('.evo-text');
      let settled = false;
      const close = ok => { el.classList.remove('on'); setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; el.innerHTML = ''; } }, 220); resolve(ok); };
      const timer = setTimeout(() => {
        if (settled) return; settled = true;
        card.classList.add('done');
        text.textContent = `Congratulations! Your ${nm} evolved into ${into.n}!`;
        const row = card.querySelector('.row'); row.innerHTML = '<button class="btn primary" id="evo-ok">Continue</button>';
        $('#evo-ok').onclick = () => close(true);
        $('#evo-ok').focus({ preventScroll: true });
      }, REDUCE ? 700 : 3700);
      $('#evo-stop').onclick = ev => {
        ev.stopPropagation();
        if (settled) return; settled = true; clearTimeout(timer);
        card.classList.add('stopped');
        text.textContent = `Huh? ${nm} stopped evolving!`;
        setTimeout(() => close(false), 1300);
      };
    });
  }
  /** Level up to `target` the way the game does: each level's new moves (with the Coach's advice), then any evolution. */
  async function levelUp(m, target, onLevel) {
    target = Math.max(1, Math.min(100, Math.round(target)));
    if (target <= m.lv) { m.lv = target; render(); await store.saveMon(m); return; }
    for (let L = m.lv + 1; L <= target; L++) {
      m.lv = L;
      if (onLevel) { onLevel(m); if (!REDUCE) await new Promise(r => setTimeout(r, 150)); }
      for (const id of movesAt(m.s, L)) await offerMove(m, id, `Lv ${L}`);
      if (!m.noEvo && levelEvolution(m.s, L)) {
        const to = await whichEvolution(m, L);
        if (to && await evolveScene(m, to)) {
          evolveMon(m, to);
          if (onLevel) onLevel(m);
          for (const id of movesAt(m.s, 0).concat(movesAt(m.s, L))) await offerMove(m, id, 'on evolving');
        } else m.noEvo = true;
      }
    }
    render();
    await store.saveMon(m);
  }
  async function levelPartyTo(cap) {
    const shown = new Map(party().map(m => [m.key, m.s]));
    const tick = m => {
      const evolved = shown.get(m.key) !== m.s; shown.set(m.key, m.s);
      main.querySelectorAll(`[data-edit="${CSS.escape(m.key)}"]`).forEach(b => {
        const lv = b.querySelector('.lv'); if (lv) { lv.textContent = 'Lv ' + m.lv; lv.classList.remove('tick'); void lv.offsetWidth; lv.classList.add('tick'); }
        if (!evolved) return;
        const nm = b.querySelector('.nm'); if (nm) nm.textContent = monShort(m);
        const ic = b.querySelector('.ico'); if (ic && icon(m.s, 'hop')) ic.outerHTML = icon(m.s, 'hop');
      });
    };
    for (const m of party().filter(x => x.lv < cap)) await levelUp(m, cap, tick);
  }

  /** One Pokemon at a glance: level ticker, moves, evolution, and the Coach's nature and held item for the next fight. */
  /** The summary, as the game's: Info (ability, nature, held item), Stats (yours, or your game's numbers), Moves; levels at the top. */
  function openMon(m) {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    const owner = {}; sheet._owner = owner;   // late work for this sheet stops once another one opens
    const mine = () => sheet._owner === owner && !sheet.hidden;
    const close = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; render(); };
    const nb = D.bosses[nextBoss()];
    let natureHTML = null, itemHTML = null, evoHTML = null, busy = false, editing = false, itemsOpen = false, statNote = '', typed = null;
    let page = S.sumPage || 'info';
    function infoPage(sp) {
      const ab = E.abilityInfo(m.ab), hcAb = m.ab && E.hardcoreAbility(m.ab, m.s) !== m.ab ? ` <span class="tag ban">Hardcore: ${esc(E.hardcoreAbility(m.ab, m.s))}</span>` : '';
      const evo = evoSummary(m.s);
      const pool = [...itemPool().keys()].filter(id => E.itemName(id)).sort((a, b) => E.itemName(a).localeCompare(E.itemName(b)));
      const holder = id => S.roster.find(x => x !== m && x.it === id && x.box !== 'dead');
      return `<dl class="sum-kv">
          <dt>Ability</dt><dd>${esc(m.ab || '—')}${ab.x ? ' <span class="tag">Radical Red</span>' : ''}${hcAb}</dd>
          <dt>Nature</dt><dd>${esc(natureText(m.nat))}</dd>
          <dt>Item</dt><dd><span class="grow">${m.it ? `<b>${esc(E.itemName(m.it))}</b>` : 'None'}</span><button class="btn small${itemsOpen ? ' primary' : ''}" id="mo-items" aria-expanded="${itemsOpen}">${m.it ? 'Change' : 'Give an item'}</button></dd>
          ${m.met ? `<dt>Caught</dt><dd>${esc(m.met)}</dd>` : ''}
          ${evo.length ? `<dt>Evolves</dt><dd>${evo.map(esc).join('<br>')}${m.noEvo ? '<br><span class="muted">stopped: it won’t evolve</span>' : ''}</dd>` : ''}
        </dl>
        ${E.evoWays(m.s).length && m.box !== 'dead' ? `<div class="card" id="mo-evo"><div class="lbl">Evolve</div>${evoHTML || '<span class="note">Comparing what it can become for your team…</span>'}</div>` : ''}
        ${itemsOpen ? `<div class="card sum-items"><div class="lbl">Held item for ${esc(nb.cls)} ${esc(nb.n)}</div>
          <div id="mo-item">${itemHTML || '<span class="note">Trying held items against their team…</span>'}</div>
          <div class="lbl">Everything you can give it (${pool.length})</div>
          <div class="chips">${m.it ? `<button class="chipbtn" data-giveit="0">Take it off</button>` : ''}${pool.map(id => `<button class="chipbtn" data-giveit="${id}" aria-pressed="${m.it === id}">${esc(E.itemName(id))}${holder(id) ? ` <span class="small muted">(${esc(holder(id).nick || E.sp(holder(id).s).n)} has it)</span>` : ''}</button>`).join('') || '<span class="note">No items yet: the care package, your bag and what your team holds show up here.</span>'}</div></div>` : ''}
        <div class="card"><div class="lbl">Nature</div><div id="mo-nature">${natureHTML || '<span class="note">Working out the best nature for the next big fights…</span>'}</div></div>`;
    }
    function statsPage(sp) {
      const st = monStats(m), nat = D.natures[m.nat] || {}, iv = ivOf(m), ev = evOf(m), base = sp.s;
      const mark = k => (nat.u === k ? ' up' : nat.d === k ? ' down' : '');
      const arrow = k => (nat.u === k ? '<span class="sr up" aria-label="raised by its nature">▲</span>' : nat.d === k ? '<span class="sr down" aria-label="lowered by its nature">▼</span>' : '');
      const ivr = m.statsAt && m.statsAt.ivr;
      const ivText = i => (ivr ? (ivr[i][0] === ivr[i][1] ? String(ivr[i][0]) : `${ivr[i][0]}–${ivr[i][1]}`) : m.ivGuess && i === 5 ? `~${iv[i]}` : String(iv[i]));
      if (editing) {
        return `<p class="small" style="margin:0">Type the stats your game's summary shows for <b>${esc(m.nick || sp.n)}</b> at <b>Lv ${m.lv}</b> (${esc(D.natures[m.nat].n)}). The Coach works out its IVs from them.</p>
          <div class="sum-edit">${STATS6.map((k, i) => `<label class="${mark(k).trim()}"><span>${STAT_FULL[k]} ${arrow(k)}</span><input type="number" inputmode="numeric" min="1" max="999" data-st="${i}" value="${typed && typed[i] != null ? typed[i] : m.statsAt && m.statsAt.st && m.statsAt.lv === m.lv && m.statsAt.s === m.s ? m.statsAt.st[i] : st[k]}"></label>`).join('')}</div>
          ${statNote ? `<p class="note bad" style="margin:0">${statNote}</p>` : ''}
          <div class="row"><button class="btn primary" id="mo-stsave">Save</button><button class="btn ghost" id="mo-stcancel">Cancel</button></div>`;
      }
      const maxB = Math.max(...base);
      return `<table class="sum-stats"><thead><tr><th></th><th>Stat</th><th>Base</th><th>IV</th>${ev.some(Boolean) ? '<th>EV</th>' : ''}</tr></thead><tbody>
          ${STATS6.map((k, i) => `<tr class="${mark(k).trim()}"><th>${STAT_FULL[k]} ${arrow(k)}</th><td class="v">${st[k]}</td>
            <td><span class="bstat"><i style="width:${Math.round(100 * base[i] / Math.max(150, maxB))}%"></i></span><span class="small muted">${base[i]}</span></td>
            <td class="small">${ivText(i)}</td>${ev.some(Boolean) ? `<td class="small">${ev[i]}</td>` : ''}</tr>`).join('')}
        </tbody></table>
        <p class="note" style="margin:0">${esc(ivSource(m))}</p>
        <div class="row"><button class="btn${m.statsAt ? '' : ' primary'}" id="mo-stedit">${m.statsAt ? 'Update from my game' : 'Match my game’s numbers'}</button>${m.statsAt || m.ivGuess ? '<button class="btn ghost small" id="mo-streset">Back to perfect IVs</button>' : ''}</div>`;
    }
    function movesPage(sp) {
      const next = E.upcoming(m.s, m.lv).filter(u => !E.isBanned(u.id, sp.g)).slice(0, 4);
      const row = id => {
        const mv = E.mv(id); if (!mv) return '';
        const ban = E.isBanned(id, sp.g);
        return `<div class="sm-row" style="--t:${TYPE_COLORS[mv.t] || '#888888'}"><span class="sm-type">${esc(mv.t)}</span><b class="sm-n">${esc(mv.f)}</b>
          <span class="sm-meta">${mv.k === 'X' ? 'Status' : mv.k === 'P' ? 'Physical' : 'Special'} · ${mv.p > 1 ? 'Power ' + mv.p : '—'} · ${mv.a ? 'Acc ' + mv.a : 'never misses'}${ban ? ' · <span class="tag ban">banned in Hardcore</span>' : ''}</span></div>`;
      };
      return `<div class="sum-moves">${(m.mv || []).map(row).join('') || '<span class="muted small">No moves entered</span>'}</div>
        ${next.length ? `<p class="small" style="margin:0">Learns next: ${next.map(u => `<b>${esc(E.mv(u.id).f)}</b> at Lv ${u.lv}`).join(', ')}</p>` : ''}
        <div class="row"><button class="btn primary" id="mo-plan">Move plan: what to learn and teach</button><button class="btn" id="mo-editmv">Change moves</button></div>`;
    }
    function draw(tick) {
      if (sheet._owner !== owner) return;
      const sp = E.sp(m.s), cap = capNow();
      const tabs = [['info', 'Info'], ['stats', 'Stats'], ['moves', 'Moves']];
      const body = page === 'stats' ? statsPage(sp) : page === 'moves' ? movesPage(sp) : infoPage(sp);
      sheet.innerHTML = `<div class="inner sum">
        <div class="sum-band"><div class="sum-tabs" role="tablist" aria-label="Summary pages">${tabs.map(([k, l]) => `<button role="tab" data-page="${k}" aria-selected="${page === k}">${l}</button>`).join('')}</div>
          <button class="sum-x" id="mo-close" aria-label="Close the summary">✕</button></div>
        <div class="sum-hero">
          <div class="sum-pic">${front(m.s, 'x2')}</div>
          <div class="sum-id"><div class="sum-name">${esc(m.nick || sp.n)}</div>${m.nick ? `<div class="small muted">${esc(sp.n)}</div>` : ''}
            ${typesHTML(sp.t)}
            <div class="small">${m.it ? `Holds <b>${esc(E.itemName(m.it))}</b>` : 'No held item'} · ${m.box === 'party' ? 'in your party' : m.box === 'box' ? 'in your PC box' : 'fainted'}</div></div>
          <div class="ticker sum-lv" role="group" aria-label="Level">
            <button class="btn" id="mo-down" aria-label="One level down" ${busy ? 'disabled' : ''}>−</button><span class="lvbig">Lv ${m.lv}</span><button class="btn" id="mo-up" aria-label="One level up" ${busy ? 'disabled' : ''}>+</button>
            <button class="btn small" id="mo-cap" ${m.lv >= cap || busy ? 'disabled' : ''}>Level up to the cap (${cap})</button>
            ${m.noEvo && levelEvolution(m.s, m.lv) ? `<button class="btn small" id="mo-evolve">Evolve it now</button>` : ''}</div>
        </div>
        <div class="sum-page" role="tabpanel">${body}</div>
        <div class="row sum-acts"><button class="btn" id="mo-edit">Edit everything</button>
          <button class="btn" id="mo-box">${m.box === 'party' ? 'Move to box' : 'Move to party'}</button>
          ${m.box === 'party' && party()[0] !== m ? '<button class="btn" id="mo-lead">Make it the lead</button>' : ''}</div>
      </div>`;
      wire();
      if (tick) { const el = sheet.querySelector('.lvbig'); if (el) el.classList.add('tick'); }
    }
    function wire() {
      $('#mo-close').onclick = close;
      sheet.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { page = S.sumPage = b.dataset.page; editing = false; statNote = ''; draw(); });
      const goTo = async target => { busy = true; natureHTML = itemHTML = null; draw(); await levelUp(m, target, () => draw(true)); busy = false; draw(); compute(); };
      $('#mo-up').onclick = () => goTo(m.lv + 1);
      $('#mo-down').onclick = () => goTo(m.lv - 1);
      $('#mo-cap').onclick = () => goTo(capNow());
      sheet.querySelectorAll('[data-evoway]').forEach(b => b.onclick = async () => {
        const [to, item] = b.dataset.evoway.split(':').map(Number);
        if (await evolveWith(m, to, item || null)) { evoHTML = natureHTML = itemHTML = null; compute(); }
        draw();
      });
      const ev = $('#mo-evolve'); if (ev) ev.onclick = async () => { const to = await whichEvolution(m, m.lv); if (to && await evolveScene(m, to)) { m.noEvo = false; evolveMon(m, to); for (const id of movesAt(m.s, 0)) await offerMove(m, id, 'on evolving'); await store.saveMon(m); } draw(); };
      $('#mo-edit').onclick = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; openEditor(m); };
      $('#mo-box').onclick = async () => { if (m.box !== 'party' && party().length >= 6) { flash('Your party is full.'); return; } m.box = m.box === 'party' ? 'box' : 'party'; draw(); await store.saveMon(m); };
      const lead = $('#mo-lead'); if (lead) lead.onclick = async () => { m.ord = Math.min(...S.roster.map(x => x.ord || 0)) - 1; S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0)); draw(); flash(`${m.nick || E.sp(m.s).n} leads your party.`); await store.saveMon(m); };
      const items = $('#mo-items'); if (items) items.onclick = () => { itemsOpen = !itemsOpen; draw(); };
      sheet.querySelectorAll('[data-setnat]').forEach(b => b.onclick = async () => { m.nat = +b.dataset.setnat; natureHTML = null; if (m.statsAt) m.statsAt = Object.assign({}, m.statsAt, { st: null }); draw(); compute(); await store.saveMon(m); flash(`Nature set to ${D.natures[m.nat].n}.`); });   // IVs stay: a nature only changes the multiplier
      sheet.querySelectorAll('[data-giveit]').forEach(b => b.onclick = async () => { m.it = +b.dataset.giveit || null; itemHTML = null; itemsOpen = false; draw(); compute(); await store.saveMon(m); flash(`${m.nick || E.sp(m.s).n} now holds ${E.itemName(m.it) || 'nothing'}.`); });
      // stats: match the game's numbers
      const se = $('#mo-stedit'); if (se) se.onclick = () => { editing = true; statNote = ''; typed = null; draw(); const f = sheet.querySelector('[data-st="0"]'); if (f) f.focus(); };
      const sc = $('#mo-stcancel'); if (sc) sc.onclick = () => { editing = false; statNote = ''; typed = null; draw(); };
      sheet.querySelectorAll('[data-st]').forEach(inp => inp.addEventListener('input', () => { (typed = typed || [])[+inp.dataset.st] = inp.value; }));
      const sr = $('#mo-streset'); if (sr) sr.onclick = async () => { m.statsAt = null; m.iv = null; m.ev = null; m.ivGuess = false; draw(); await store.saveMon(m); };
      const ss = $('#mo-stsave'); if (ss) ss.onclick = async () => {
        const shown = STATS6.map((k, i) => Math.round(+((sheet.querySelector(`[data-st="${i}"]`) || {}).value || 0)));
        const fit = setStats(m, shown);
        const bad = STATS6.filter((k, i) => !fit[i]);
        if (bad.length) { statNote = `${bad.map(k => STAT_FULL[k]).join(', ')} ${bad.length === 1 ? 'doesn’t' : 'don’t'} fit a Lv ${m.lv} ${esc(E.sp(m.s).n)} with a ${esc(D.natures[m.nat].n)} nature. Check its level and nature (Info), then try again.`; draw(); return; }
        editing = false; statNote = ''; typed = null; natureHTML = itemHTML = null; draw(); compute();
        await store.saveMon(m);
        flash('Stats saved: every plan now uses its real IVs.');
      };
      const plan = $('#mo-plan'); if (plan) plan.onclick = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; openAdvice(m); };
      const emv = $('#mo-editmv'); if (emv) emv.onclick = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; openEditor(m); };
    }
    function compute() {
      setTimeout(() => {
        if (!mine()) return;
        const f = fightForm(m, capNow()), fn = formNote(m, f);
        const na = ADV.natureAdvice(specOf(f), nextBoss(), tmsHave(), 3);
        const best = na.best;
        natureHTML = best.nat === m.nat
          ? `<p class="small" style="margin:0"><b>${esc(D.natures[m.nat].n)} is already the best</b> for ${esc(na.bosses.map(i => D.bosses[i].n).join(', '))}.</p>`
          : `<p class="small" style="margin:0"><b>Coach: ${esc(natureText(best.nat))}.</b> ${esc(na.reason)}${na.changes.length ? ' ' + esc(na.changes.slice(0, 3).join('; ')) + '.' : ''}</p>
             <div class="row"><button class="btn small primary" data-setnat="${best.nat}">I changed it to ${esc(D.natures[best.nat].n)}</button><span class="note">Radical Red's Nature Changer does it in-game.</span></div>`;
        const team = E.bossTeam(nextBoss(), Math.max(f.lv, topLevel()));
        const base = itemScore(f, m.it || null, team);
        const tried = [...itemPool().keys()].filter(id => id !== m.it).map(id => ({ id, g: itemScore(f, id, team) - base })).filter(x => x.g > 0.15).sort((a, b) => b.g - a.g).slice(0, 3);
        const top = tried.length ? tried[0].g : 0;
        const later = [...laterPool()].map(([id, w]) => ({ id, w, g: itemScore(f, id, team) - base })).filter(x => x.g > top + 0.5).sort((a, b) => b.g - a.g)[0];
        itemHTML = tried.length
          ? `<div class="answers">${tried.map((x, k) => `<div class="answer"><div class="top"><b>${esc(E.itemName(x.id))}</b>${k === 0 ? '<span class="tag">Coach pick</span>' : ''}<span class="grow"></span><button class="btn small${k === 0 ? ' primary' : ''}" data-giveit="${x.id}">Give it</button></div>
              <span class="small muted">+${x.g.toFixed(1)} matchup points against their ${team.length}${m.it ? ` (instead of ${esc(E.itemName(m.it))})` : ''} · ${esc(itemFrom(x.id))}</span></div>`).join('')}</div>`
          : `<p class="small" style="margin:0">${m.it ? `${esc(E.itemName(m.it))} is as good as anything you have.` : 'None of your items changes these matchups.'}</p>`;
        itemHTML += `${later ? `<p class="small" style="margin:0">Later: <b>${esc(E.itemName(later.id))}</b> (+${later.g.toFixed(1)}) comes ${esc(later.w)}.</p>` : ''}
          <p class="note" style="margin:0">${fn ? 'Judged ' + esc(fn) + ', the way it will fight. ' : ''}From what you have: ${S.run.care ? 'the care package so far, ' : ''}items you've ticked under Pokémon and what your team holds.</p>`;
        draw();
        // then what it can become (a stone, another item, friendship...), best for your team first
        if (E.evoWays(m.s).length && m.box !== 'dead') setTimeout(() => {
          if (!mine()) return;
          let ch = null;
          try { ch = evoChoices(m); } catch (e) { ch = null; }
          evoHTML = ch ? evoChoicesHTML(m, ch) : '<span class="note">No big fight left to judge it against.</span>';
          draw();
        }, 30);
      }, 40);
    }
    draw();
    compute();
  }

  // ---------------- a funeral for each Pokemon that falls (Nuzlocke rules: gone for good) ----------------
  const EPITAPHS = ['It gave everything.', 'Gone, but not forgotten.', 'Fainted in the line of duty.', 'The Nuzlocke claims another.',
    'Its legend lives on.', 'Rest easy in Lavender Town.', 'A true partner to the end.', 'It took the hit so others could win.'];
  function epitaph(m) { let h = 0; for (const c of (m.nick || '') + m.key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return EPITAPHS[h % EPITAPHS.length]; }
  /** What took it: the live battle's record of the faint if there is one ("Squirtle's Aqua Jet, turn 5"). */
  function liveCause(key) {
    const L = S.live; if (!L) return null;
    const ev = (L.faints || []).concat(L.st && L.st.events ? L.st.events : []);
    const e = ev.find(x => x.type === 'faint' && x.side === 'p' && x.key === key);
    return e ? { cause: e.cause || '', turn: e.turn } : null;
  }
  function deathLine(m) {
    const d = m.died || {};
    const by = d.cause ? `fell to ${d.cause}${d.turn ? ` on turn ${d.turn}` : ''}` : d.before ? `fell fighting ${d.before}` : 'fell in battle';
    return `Lv ${m.lv} · ${by}`;
  }
  function graveHTML(m, big) {
    return `<div class="grave${big ? ' big' : ''}"><div class="stone"><b>RIP</b><span class="gn">${esc(monShort(m))}</span><span class="gl">Lv ${m.lv}</span></div></div>`;
  }
  let funeralBusy = Promise.resolve();
  /** Mark them fainted (with what took them) and hold a funeral, one at a time, after any celebration on screen. */
  function funeral(mons) {
    mons = mons.filter(Boolean);
    if (!mons.length) return funeralBusy;
    funeralBusy = funeralBusy.then(async () => {
      await afterCele();
      for (let k = 0; k < mons.length; k++) {
        const m = mons[k];
        const more = k < mons.length - 1;
        const done = ask(`<div class="rip-scene" aria-hidden="true">
            <div class="rip-sky">${[0, 1, 2, 3, 4].map(i => `<i style="--i:${i}"></i>`).join('')}</div>
            <div class="rip-ghost">${front(m.s, 'x2')}</div>
            ${graveHTML(m, true)}
            <div class="rip-ground"></div>
            <div class="rip-flowers">${[0, 1, 2, 3].map(i => `<i style="--i:${i}"></i>`).join('')}</div>
            <div class="rip-candle"><i></i></div>
            <div class="rip-fs"></div></div>
          <div class="cele-text rip-title">Rest in peace, ${esc(monShort(m))}.</div>
          <div class="cele-sub">${esc(deathLine(m))}${S.run.no ? ` · Run #${S.run.no}` : ''}</div>
          <div class="rip-epitaph">“${esc(epitaph(m))}”</div>
          <div class="row" style="justify-content:center"><button class="btn" id="rip-f">Pay respects</button><button class="btn primary" data-answer="ok">${more ? `Next (${k + 2} of ${mons.length})` : 'Continue'}</button></div>`, 'is-rip');
        const f = $('#rip-f'), fs = $('#ask .rip-fs');
        if (f) f.onclick = ev => {
          ev.stopPropagation();
          if (!fs) return;
          const el = document.createElement('span'); el.className = 'rip-pop'; el.textContent = fs.childElementCount % 2 ? '♥' : 'F';
          el.style.left = (30 + Math.random() * 40) + '%';
          fs.appendChild(el); setTimeout(() => el.remove(), 1600);
        };
        await done;
      }
    });
    return funeralBusy;
  }
  // ---------------- autocomplete ----------------
  function attachSearch(input, list, source, onPick) {
    let items = [];
    const show = () => {
      items = source(input.value.trim().toLowerCase());
      if (!items.length) { list.hidden = true; list.innerHTML = ''; return; }
      list.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}"><span>${it.label}</span><span class="sub">${it.sub || ''}</span></button>`).join('');
      list.hidden = false;
      list.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
      list.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const it = items[+b.dataset.i]; list.hidden = true; onPick(it); }));
    };
    input.addEventListener('input', show);
    input.addEventListener('focus', show);
    input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 120));
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && items[0]) { e.preventDefault(); list.hidden = true; onPick(items[0]); } });
  }
  function speciesSource(q) {
    if (!q) return [];
    const res = [];
    for (const s of D.species) {
      if (s.bo) continue;
      const n = s.n.toLowerCase(), g = s.g.toLowerCase();
      const rank = n.startsWith(q) || g.startsWith(q) ? 0 : (n.includes(q) || g.includes(q)) ? 1 : -1;
      if (rank >= 0) res.push({ rank, s });
    }
    res.sort((a, b) => a.rank - b.rank || a.s.n.length - b.s.n.length);
    return res.slice(0, 10).map(({ s }) => ({ id: s.i, label: esc(s.n), sub: esc(s.t.join('/')) }));
  }
  function itemSource(q) {
    if (!q) return [];
    const out = [];
    for (const [id, it] of Object.entries(D.items)) {
      const n = it.n.toLowerCase();
      if (n.startsWith(q) || (q.length > 2 && n.includes(q))) out.push({ id: +id, label: esc(it.n), sub: it.c && it.c !== it.n ? esc(it.c) : '' , r: n.startsWith(q) ? 0 : 1 });
    }
    return out.sort((a, b) => a.r - b.r).slice(0, 10);
  }
  function moveSource(speciesId, level) {
    return q => {
      const learn = speciesId ? E.learnable(speciesId, level) : [];
      const s = speciesId ? E.sp(speciesId) : null;
      const match = m => !q || m.f.toLowerCase().includes(q) || m.n.toLowerCase().includes(q);
      const known = learn.filter(x => match(E.mv(x.id))).sort((a, b) => (a.how.startsWith('Lv') ? 0 : 1) - (b.how.startsWith('Lv') ? 0 : 1));
      const res = known.slice(0, 12).map(x => ({ id: x.id, label: esc(E.mv(x.id).f), sub: esc(x.how) + (x.banned ? ' · banned' : '') }));
      if (q && res.length < 6) {
        for (const m of D.moves) {
          if (res.length >= 10) break;
          if (match(m) && !known.some(k => k.id === m.i)) res.push({ id: m.i, label: esc(m.f), sub: 'egg or event move?' + (s && E.isBanned(m.i, s.g) ? ' · banned' : '') });
        }
      }
      return res;
    };
  }

  // ---------------- editor sheet ----------------
  /** The moves a Pokemon starts with at a level, the way the game gives them (wild ones and trainers' without set moves):
   *  every learnset move up to its level in order, a move it already knows moving to the end, the last four kept. */
  function wildMoves(sid, lv) {
    const L = D.learn[sid]; if (!L) return [];
    const k = [];
    for (const [l, id] of L.l) if (l <= lv && E.mv(id)) { const at = k.indexOf(id); if (at >= 0) k.splice(at, 1); k.push(id); if (k.length > 4) k.shift(); }
    return k;
  }
  function openEditor(existing, prefill) {
    const m = existing ? JSON.parse(JSON.stringify(existing)) : { key: 'mon-' + uid(), s: null, lv: Math.max(5, capNow() - 3), nat: 0, ab: null, it: null, mv: [], box: party().length < 6 ? 'party' : 'box', nick: '', met: '' };
    if (!existing && prefill) {
      Object.assign(m, { s: prefill.s, lv: prefill.lv, met: prefill.met || '' });
      const sp = E.sp(prefill.s); m.ab = sp ? sp.a[0] : null; m.mv = wildMoves(prefill.s, prefill.lv);
    }
    const isNew = !existing;
    function draw() {
      const s = m.s ? E.sp(m.s) : null;
      const abil = s ? s.a.map((a, i) => a ? `<option value="${esc(a)}" ${m.ab === a ? 'selected' : ''}>${esc(a)}${i === 2 ? ' (hidden)' : ''}${E.hardcoreAbility(a, m.s) !== a ? ' → ' + esc(E.hardcoreAbility(a, m.s)) + ' in Hardcore' : ''}</option>` : '').join('') : '';
      const abInfo = m.ab ? E.abilityInfo(m.ab) : null;
      sheet.innerHTML = `<div class="inner">
        <div class="row"><h2 class="grow">${isNew ? 'Add a Pokémon' : 'Edit ' + esc(monName(existing))}</h2><button class="btn ghost" id="ed-cancel">Cancel</button></div>
        <div class="fields">
          <div class="field wide ac"><label for="ed-species">Species</label>
            <input id="ed-species" autocomplete="off" placeholder="Type a name, e.g. Charmander" value="${s ? esc(s.n) : ''}">
            <div class="ac-list" id="ed-species-list" hidden></div>
            ${s ? `<div class="row small">${typesHTML(s.t)}<span class="muted">Base ${s.s.join(' / ')}</span></div>` : ''}</div>
          <div class="field"><label for="ed-level">Level</label><input id="ed-level" type="number" min="1" max="100" inputmode="numeric" value="${m.lv}"></div>
          <div class="field"><label for="ed-nature">Nature</label><select id="ed-nature">${D.natures.map((n, i) => `<option value="${i}" ${m.nat === i ? 'selected' : ''}>${esc(natureText(i))}</option>`).join('')}</select></div>
          <div class="field"><label for="ed-ability">Ability</label><select id="ed-ability" ${s ? '' : 'disabled'}>${abil}</select></div>
          <div class="field ac"><label for="ed-item">Held item</label><input id="ed-item" autocomplete="off" placeholder="None" value="${esc(E.itemName(m.it) || '')}"><div class="ac-list" id="ed-item-list" hidden></div></div>
          ${abInfo && abInfo.d ? `<p class="note wide" style="margin:0">${esc(m.ab)}: ${esc(abInfo.d)}${abInfo.x ? ' (Radical Red ability)' : ''}</p>` : ''}
          ${[0, 1, 2, 3].map(i => `<div class="field ac"><label for="ed-mv${i}">Move ${i + 1}</label><input id="ed-mv${i}" autocomplete="off" placeholder="${s ? 'Search its moves' : 'Pick a species first'}" value="${m.mv[i] ? esc(E.mv(m.mv[i]).f) : ''}" ${s ? '' : 'disabled'}><div class="ac-list" id="ed-mv${i}-list" hidden></div>${m.mv[i] && s && E.isBanned(m.mv[i], s.g) ? '<span class="tag ban">Hardcore bans this move</span>' : ''}</div>`).join('')}
          <div class="field wide row" style="gap:6px">${s ? '<button class="btn small" id="ed-default">Fill its level-up moves</button>' : ''}<span class="note">Wild Pokémon know the last four moves they learned by level.</span></div>
          <div class="field"><label for="ed-nick">Nickname (optional)</label><input id="ed-nick" value="${esc(m.nick || '')}" maxlength="20"></div>
          <div class="field"><label for="ed-met">Caught at (optional)</label><input id="ed-met" value="${esc(m.met || '')}" maxlength="40" placeholder="Route 3"></div>
          <div class="field"><label for="ed-box">Where</label><select id="ed-box"><option value="party" ${m.box === 'party' ? 'selected' : ''}>Party</option><option value="box" ${m.box === 'box' ? 'selected' : ''}>Box</option><option value="dead" ${m.box === 'dead' ? 'selected' : ''}>Fainted</option></select></div>
        </div>
        ${s ? upcomingHTML(m) : ''}
        <div class="row"><button class="btn primary" id="ed-save" ${s ? '' : 'disabled'}>${isNew ? 'Add to team' : 'Save changes'}</button>${!isNew ? '<button class="btn ghost" id="ed-delete">Delete…</button>' : ''}<span class="note" id="ed-msg"></span></div>
      </div>`;
      wire();
    }
    function upcomingHTML(mm) {
      const up = E.upcoming(mm.s, mm.lv);
      if (!up.length) return '';
      const s = E.sp(mm.s);
      return `<div class="card"><h3>Learns next</h3><div class="moves">${up.map(u => moveChip(u.id, 'Lv ' + u.lv + (E.isBanned(u.id, s.g) ? ' · banned' : ''))).join('')}</div></div>`;
    }
    function readBasics() {
      const lv = parseInt($('#ed-level').value, 10); if (lv >= 1 && lv <= 100) m.lv = lv;
      m.nat = parseInt($('#ed-nature').value, 10) || 0;
      const ab = $('#ed-ability'); if (ab && !ab.disabled) m.ab = ab.value;
      m.nick = $('#ed-nick').value.trim(); m.met = $('#ed-met').value.trim(); m.box = $('#ed-box').value;
      if (!$('#ed-item').value.trim()) m.it = null;
    }
    function defaultMoves() { return wildMoves(m.s, m.lv); }
    function wire() {
      $('#ed-cancel').onclick = close;
      attachSearch($('#ed-species'), $('#ed-species-list'), speciesSource, it => {
        readBasics();
        const changed = m.s !== it.id; m.s = it.id;
        const s = E.sp(m.s);
        if (changed) { m.ab = s.a[0]; m.mv = defaultMoves(); }
        draw(); $('#ed-level').focus();
      });
      attachSearch($('#ed-item'), $('#ed-item-list'), itemSource, it => { readBasics(); m.it = it.id; draw(); });
      [0, 1, 2, 3].forEach(i => {
        const inp = $('#ed-mv' + i); if (!inp || inp.disabled) return;
        attachSearch(inp, $('#ed-mv' + i + '-list'), moveSource(m.s, m.lv), it => { readBasics(); m.mv[i] = it.id; m.mv = m.mv.filter(Boolean); draw(); });
        inp.addEventListener('change', () => { if (!inp.value.trim()) { readBasics(); m.mv.splice(i, 1); draw(); } });
      });
      $('#ed-level').addEventListener('change', () => { readBasics(); draw(); });
      $('#ed-ability') && $('#ed-ability').addEventListener('change', () => { readBasics(); draw(); });
      const df = $('#ed-default'); if (df) df.onclick = () => { readBasics(); m.mv = defaultMoves(); draw(); };
      const del = $('#ed-delete');
      if (del) del.onclick = () => {
        del.textContent = 'Confirm delete'; del.classList.add('primary');
        del.onclick = async () => { S.roster = S.roster.filter(x => x.key !== m.key); close(); render(); await store.deleteMon(m.key); };
      };
      const save = $('#ed-save');
      if (save) save.onclick = async () => {
        readBasics();
        if (!m.s) { $('#ed-msg').textContent = 'Pick a species first.'; return; }
        if (m.box === 'party' && (!existing || existing.box !== 'party') && party().length >= 6) m.box = 'box';
        if (S.example) { S.example = false; S.roster = []; }
        const idx = S.roster.findIndex(x => x.key === m.key);
        // stats typed for another species or nature no longer say anything about its IVs
        if (existing && existing.s !== m.s && (m.statsAt || m.ivGuess) && familyOf(existing.s) !== familyOf(m.s)) { m.statsAt = null; m.iv = null; m.ev = null; m.ivGuess = false; }
        const fell = m.box === 'dead' && (!existing || existing.box !== 'dead');
        if (fell && !m.died) m.died = { at: Date.now(), before: D.bosses[nextBoss()].n };
        if (idx >= 0) S.roster[idx] = m; else { m.ord = Date.now(); S.roster.push(m); }
        close();
        if (prefill && prefill.onSave) prefill.onSave(m);
        render();
        if (fell) funeral([m]);
        await store.saveMon(m);
      };
    }
    function close() { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; }
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    draw();
    if (isNew) setTimeout(() => $('#ed-species') && $('#ed-species').focus(), 50);
  }

  // ---------------- PLAN ----------------
  function bossOptions(sel) {
    const cur = D.bosses[sel];
    const extra = cur && cur.route ? `<option value="${cur.i}" selected>${esc(cur.n)} (${esc(cur.cls)}) · ${esc((cur.areas || []).join(', '))}</option>` : '';
    return extra + D.bosses.filter(b => !b.route).map(b => `<option value="${b.i}" ${b.i === sel ? 'selected' : ''}>${S.run.beaten.includes(b.i) ? '✓ ' : ''}#${b.i + 1} ${esc(bossLabel(b))} · cap ${b.cap}</option>`).join('');
  }
  function theirSetHTML(t) {
    const s = E.sp(t.s);
    const mega = SIM.heldForm({ spec: t, item: t.it });
    return `<div class="slot">${icon(t.s, 'x2')}<div class="who"><b>${esc(s.n)}</b><div class="row" style="gap:6px">${typesHTML(s.t)}<span class="lv">Lv ${t.lv}</span>${t.rel != null ? `<span class="tag">your top ${t.rel ? (t.rel > 0 ? '+' : '−') + Math.abs(t.rel) : ''}</span>` : ''}${mega ? `<span class="tag ban">${/Mega/.test(E.sp(mega).n) ? 'Mega Evolves' : 'Changes form in battle'}: ${esc(E.sp(mega).n)}</span>` : ''}${/ Z$/.test(E.itemName(t.it) || '') ? '<span class="tag ban">Z-Move</span>' : ''}</div></div></div>
      <div class="small muted">${t.abr ? `${esc(t.abr.join(' or '))} (the game rolls it each battle)` : esc(t.ab)} · ${esc(E.itemName(t.it) || 'no item')} · ${esc(D.natures[t.nat].n)}${t.st ? ' · starts ' + esc({ 8: 'poisoned', 16: 'burned', 64: 'paralyzed', 128: 'badly poisoned' }[t.st] || 'statused') : ''}</div>
      <div class="moves">${t.mv.map(id => moveChip(id)).join('')}</div>`;
  }
  function answerHTML(a) {
    const m = a.m;
    const who = esc(monName(a.r));
    if (!m.best) return `<div class="answer"><div class="top"><b>${who}</b>${verdictBadge(m)}</div><span class="small muted">No damaging moves entered.</span></div>`;
    const hits = m.toKOthem === 1 ? 'one hit' : isFinite(m.toKOthem) ? `${m.toKOthem} hits` : 'can’t KO';
    const threat = m.threat ? `takes ${esc(m.threat.moveName)} up to ${pct(m.threat.maxPct)}% (crit ${pct(m.threat.critMaxPct)}%)` : 'they have no damaging move';
    return `<div class="answer"><div class="top"><b>${who}</b>${verdictBadge(m)}<span class="muted small">${m.meFirst ? 'moves first' : 'moves second'} · Spe ${m.mySpeed} vs ${m.theirSpeed}</span></div>
      <div class="small"><span class="num">${esc(m.best.moveName)} ${pct(m.best.minPct)}–${pct(m.best.maxPct)}%</span> (${hits})${m.accRisk ? ` · ${m.accRisk}% accurate` : ''}; ${threat}${m.weather ? ` · ${esc(m.weather)}` : ''}</div>
      ${m.best.notes.length ? `<div class="notes">${m.best.notes.map(esc).join('<br>')}</div>` : ''}</div>`;
  }
  let planCache = { key: '', plan: null };
  /** What a plan depends on: the fight, their team's levels and every Pokemon you could bring, but not natures and held
   *  items or who's in your party: the plan sets those for its six (planFits checks the six still match). */
  function planKey() {
    if (S.planBoss == null) return '';
    const mons = alive().slice().sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return JSON.stringify([modeNow(), S.planBoss, E.bossTeam(S.planBoss, planTop()).map(t => t.lv), mons.map(r => [r.key, r.s, r.lv, r.ab, r.iv, r.ev])]);
  }
  /** Your team exactly as it is, natures, items and who's in the party included: the one-on-one numbers and watched battles. */
  function teamKey() { return JSON.stringify([modeNow(), S.planBoss, alive().map(r => [r.key, r.s, r.lv, r.nat, r.ab, r.it, r.mv, r.box, r.iv, r.ev])]); }
  /** One-on-one numbers for the fight you're planning (cached until your team changes). */
  function matchups() {
    const key = teamKey();
    if (planCache.key !== key) planCache = { key, plan: E.planBoss(S.planBoss, alive().map(r => specOf(r)), party().map(r => r.key)) };
    return planCache.plan;
  }
  /** Everything after the battle plan: their team with your answers, the grid, movesets, Claude.
   *  compact: inside a run step, so the answers fold away too. */
  function planExtrasHTML(P, compact) {
    const roster = alive();
    const answers = P.team.map((t, j) => {
        const top = P.answers[j].slice(0, 3);
        const none = top.every(a => a.m.verdict === 'lose');
        return `<div class="card">${theirSetHTML(t)}<div class="answers">${top.map(answerHTML).join('')}</div>${none ? '<div class="banner">Nothing in your team beats this one safely. Look for a Pokémon that resists its moves or outspeeds and hits it super-effectively.</div>' : ''}</div>`;
      }).join('');
    let out = compact
      ? `<details class="more"><summary>Their team, one on one: your best answers</summary><div class="section" style="margin-top:8px">${answers}</div></details>`
      : `<section class="section"><h2>Their team and your answers</h2><p class="note" style="margin:0">One-on-one numbers for each of their Pokémon, with your best three answers.</p>${answers}</section>`;
    out += `<details class="more"><summary>Full matchup grid</summary><div class="tablewrap" style="margin-top:8px"><table class="grid"><thead><tr><th></th>${P.team.map(t => `<th>${esc(E.sp(t.s).n)}</th>`).join('')}</tr></thead><tbody>${
        roster.map((r, i) => `<tr><th>${esc(monName(r))}</th>${P.grid[i].map(m => {
          const cls = { safe: 'v-safe', ok: 'v-ok', risky: 'v-risky', lose: 'v-lose' }[m.verdict];
          const label = m.verdict === 'safe' ? 'safe' : m.verdict === 'lose' ? 'loses' : fmtRisk(m.risk);
          return `<td class="${cls}">${label}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    out += movesetSection(P);
    out += claudeSection();
    return out;
  }
  function renderPlan() {
    if (S.planBoss == null) S.planBoss = nextBoss();
    const bi = S.planBoss;
    const b = D.bosses[bi];
    if (b.route) b.cap = capNow();
    const roster = alive();
    let html = `<section class="section">
      <div class="field"><label for="plan-boss">Fight</label><select id="plan-boss" class="inline">${bossOptions(bi)}</select></div>
      <div class="row small"><span class="pill cap">Cap ${b.cap}</span>${b.ms ? `<span class="pill">Win: cap rises to ${b.capAfter}</span>` : ''}${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}${b.wx ? `<span class="pill warn">${esc(WX_PILL[b.wx] || b.wx)} all battle</span>` : ''}
        <span class="grow"></span><button class="btn small" id="plan-beaten" ${S.example ? 'disabled' : ''}>${S.run.beaten.includes(b.i) ? 'Mark as not beaten' : 'Mark as beaten'}</button></div>
      ${weatherHTML(bi)}
      <p class="note" style="margin:0">Plan ahead for any fight here. For the next fight on your run, the run page has all of this in one place.</p>
    </section>`;
    if (!roster.length) {
      html += `<div class="empty">Add your Pokémon (Menu → Pokémon) and the Coach will plan this fight.<button class="btn" id="plan-ex">Try an example team</button></div>`;
      html += `<section class="section"><h2>Their team</h2>${D.bosses[bi].party.map((_, j) => `<div class="card">${theirSetHTML(E.bossTeam(bi, b.cap)[j])}</div>`).join('')}</section>`;
      html += howTheyFightHTML(bi, true) + prepHTML(bi, true);
      S.prepOpen = null;
      main.innerHTML = html; wirePlan(); wirePrep(); return;
    }
    main.innerHTML = html + '<div class="empty">Working out every matchup…</div>';
    wirePlan();
    setTimeout(() => {
      if (S.screen !== 'fight' || S.planBoss !== bi) return;   // you moved on meanwhile
      const P = matchups();
      main.innerHTML = html + howTheyFightHTML(bi) + prepHTML(bi, S.prepOpen === bi) + battlePlanHTML(planKey()) + theaterHTML() + planExtrasHTML(P, false)
        + `<section class="section" id="live"><div class="head"><h2>Play it live</h2></div>${liveBlockHTML(bi)}</section>`;
      wirePlan(P);
      wirePrep();
      if (S.prepOpen === bi) { S.prepOpen = null; keepInView($('#prep-card')); }
      wireTheater();
      wireLiveBlock(bi);
    }, 30);
  }
  // ---------------- the simulated battle plan ----------------
  /** Most boss levels follow your highest-level party Pokemon. The plan picks your party, so it plans for the
   *  highest level you have (it stays put when you set your party up the plan's way). */
  function planTop() { return Math.max(1, ...alive().map(m => m.lv)); }
  /** A boss's own rule about your party (Hardcore Clair: no Fairy types anywhere in it, nor Altaria, Absol or Audino with
   *  the Mega Stone that makes them Fairy; she won't battle otherwise). null when there's none. */
  function bossRule(bi) {
    const b = D.bosses[bi];
    const r = b && (D.rules || {})[b.id];
    return r && (!r.mode || r.mode === modeNow()) ? r : null;
  }
  function breaksRule(r, m) {
    if (!r) return false;
    const sp = E.sp(m.s);
    if (sp && (r.noTypes || []).some(t => sp.t.includes(t))) return true;
    return (r.noMegaStones || []).some(([s, it]) => sp && sp.g === s && m.it && E.itemName(m.it) === it);
  }
  function planInputs() {
    const rule = bossRule(S.planBoss);
    const roster = alive().filter(m => !breaksRule(rule, m));
    const top = planTop();
    const team = E.bossTeam(S.planBoss, top).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    return { roster, specs: roster.map(r => specOf(r, { label: monName(r), keepItem: keepsItem(r) || undefined })), team, top };
  }
  /** The moves each Pokemon can have for the fight you're planning: what it knows, the level-up moves it has passed
   *  (from the Move Relearner, once you've won it in Cerulean), the TMs you'll have by then (in your case or on your
   *  way) and move tutors if you asked for them. { key: [{ id, how, lv, tm, tutor, have, where }] } */
  function movePools(roster) {
    const tms = tmsByFight(S.planBoss), have = new Set(tmsHave()), rl = hasRelearner() !== false, out = {};
    for (const m of roster) {
      const known = new Set(m.mv || []);
      out[m.key] = ADV.available(specOf(m), m.lv, tms).filter(x => known.has(x.id) || x.tm != null || x.tutor || (x.lv != null && rl))
        .map(x => (x.tm != null ? Object.assign({}, x, { have: have.has(x.tm), where: have.has(x.tm) ? '' : tmOnWay(x.tm, S.planBoss) }) : Object.assign({}, x)));
    }
    return out;
  }
  /** Where a move the plan teaches comes from, in words. */
  function teachHow(x) {
    if (x.tm != null) return `${tmName(x.tm)}${x.have ? ', in your case' : x.where ? ', ' + x.where : ''}`;
    if (x.lv != null) return hasRelearner() === false ? 'the Move Relearner, once you win his trial in Cerulean' : 'Move Relearner, in your party menu';
    if (x.tutor) return 'a move tutor';
    return '';
  }
  /** Held items the plan must leave alone: an Everstone on a Pokemon you've stopped evolving. */
  function keepsItem(m) { return !!(m.noEvo && m.it && /^Everstone$/.test(E.itemName(m.it) || '')); }
  /** The held items the plan may hand out, as [id, count]: the care package so far, your bag, what your Pokemon hold. */
  function setupPool() { const held = heldSet(); return [...itemPool()].filter(([id]) => held.has(id) && (D.items[id] || {}).c); }
  /** Does a plan still fit your team? Its six must have the natures and items they had or the plan gave them
   *  (or nothing, while an item is on its way to another of the six). Everyone else may hold anything. */
  function planFits(res) {
    if (!res || !res.before) return false;
    const live = new Map(alive().map(m => [m.key, m]));
    return res.lineup.every(i => {
      const k = res.roster[i].key, m = live.get(k);
      if (!m) return false;
      const was = res.before[k] || {}, set = (res.setupBy || {})[k] || was, it = m.it || null;
      const mvKey = l => (l || []).slice().sort((a, b) => a - b).join('.');
      const mvOK = !was.mv || mvKey(m.mv) === mvKey(was.mv) || (set.mv && mvKey(m.mv) === mvKey(set.mv));
      return mvOK && (m.nat === was.nat || m.nat === set.nat) && (it === (was.it || null) || it === (set.it || null) || it === null);
    });
  }
  /** The plan for the fight you're on, if it still fits your team. */
  function planNow(key) { const res = S.plans[key || planKey()]; return planFits(res) ? res : null; }
  /** The plan's six in the order you send them in: the lead first, then as they come in in the most likely battle,
   *  then the ones it keeps in reserve (best against their team first). Keys. */
  function planOrder(res) {
    const keys = res.lineup.map(i => res.roster[i].key), out = [];
    for (const k of [].concat(res.lead).map(i => res.roster[i].key).concat((res.script && res.script.order) || [])) if (keys.includes(k) && !out.includes(k)) out.push(k);
    const pts = k => (res.grid[res.roster.findIndex(r => r.key === k)] || []).reduce((s, m) => s + ({ safe: 3, ok: 2, risky: 1, lose: 0 }[m.verdict] || 0) - (m.risk || 0), 0);
    return out.concat(keys.filter(k => !out.includes(k)).sort((a, b) => pts(b) - pts(a)));
  }
  /** Where each item the plan hands out comes from (the care package, your bag, or another Pokemon that gives it up),
   *  and who gives theirs to whom. */
  function setupSources(res) {
    const set = res.setupBy || {}, sixKeys = new Set(res.lineup.map(i => res.roster[i].key));
    const free = new Map(), held = heldSet(), care = careState().now;
    for (const [id, w] of care) if (held.has(id)) free.set(id, { n: 99, where: `care package, ${w}` });
    for (const id of S.run.bag || []) if (!free.has(id)) free.set(id, { n: 1, where: 'in your bag' });
    // Pokemon that give up an item: ones you don't bring first, then any of the six the plan gives something else
    const giving = res.roster.filter(m => { const was = (res.before[m.key] || {}).it; return was && (!sixKeys.has(m.key) || (set[m.key] || {}).it !== was); })
      .sort((a, b) => (sixKeys.has(a.key) ? 1 : 0) - (sixKeys.has(b.key) ? 1 : 0));
    const sources = {}, gives = {};
    for (const i of res.lineup) {
      const k = res.roster[i].key, x = set[k];
      if (!x || !x.it || x.it === x.itFrom) continue;
      const f = free.get(x.it);
      if (f && f.n > 0) { f.n--; sources[k] = f.where; continue; }
      const g = giving.findIndex(m => (res.before[m.key] || {}).it === x.it);
      if (g >= 0) { const m = giving[g]; sources[k] = `take it from ${monShort(m)}${sixKeys.has(m.key) ? '' : m.box === 'party' ? ' (you don’t bring it)' : ' (in your box)'}`; gives[m.key] = k; giving.splice(g, 1); }
      else sources[k] = 'one of your Pokémon holds it';
    }
    return { sources, gives };
  }
  /** Is your party this plan's six, in its order, with its items and natures? */
  function partyMatches(res) {
    const order = planOrder(res), p = party(), set = res.setupBy || {};
    if (p.length !== order.length || p.some((m, j) => m.key !== order[j])) return false;
    const mvKey = l => (l || []).slice().sort((a, b) => a - b).join('.');
    return p.every(m => { const x = set[m.key]; return !x || (m.nat === x.nat && (m.it || null) === (x.it || null) && (!x.mv || mvKey(m.mv) === mvKey(x.mv))); });
  }
  function riskBadge(r) { return verdictBadge({ verdict: r <= 1e-9 ? 'safe' : r <= 0.05 ? 'ok' : r <= 0.35 ? 'risky' : 'lose', risk: r }); }
  const listAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  /** Who to bring, in order, each with the held item and nature the plan gives it and a button to say you've done it. */
  function lineupHTML(res) {
    const order = planOrder(res), set = res.setupBy || {}, faces = (res.script && res.script.faces) || {};
    const leads = [].concat(res.lead).map(i => res.roster[i].key);
    const live = new Map(S.roster.map(m => [m.key, m]));
    const cap = capNow(), src = res.sources || {}, gives = res.gives || {};
    const rows = order.map((k, j) => {
      const m = live.get(k); if (!m) return '';
      const x = set[k] || { nat: m.nat, natFrom: m.nat, it: m.it || null, itFrom: m.it || null };
      const isLead = leads.includes(k), f = faces[k] || [];
      const job = f.length ? `Takes on ${esc(listAnd(f))}` : 'In reserve: doesn’t come in, in the most likely battle. It’s there for when things go wrong.';
      const now = m.it || null;
      let item;
      if ((x.it || null) === (x.itFrom || null)) item = x.it ? `<span>Hold: keep <b>${esc(E.itemName(x.it))}</b></span>` : '<span>Hold: <span class="muted">nothing you have helps here</span></span>';
      else if (now === (x.it || null)) item = `<span>Hold: ${x.it ? `<b>${esc(E.itemName(x.it))}</b>` : 'nothing'} <span class="done">✓</span></span>`;
      else if (x.it) item = `<span>Hold: <b>${esc(E.itemName(x.it))}</b> <span class="muted">(${esc(src[k] || 'from your bag')}${now ? `; instead of ${esc(E.itemName(now))}` : ''})</span></span><button class="btn small" data-bpgive="${esc(k)}" data-v="${x.it}">Give it</button>`;
      else item = `<span>Hold: nothing <span class="muted">(its ${esc(E.itemName(now))} ${gives[k] && live.get(gives[k]) ? 'goes to ' + esc(monShort(live.get(gives[k]))) : 'comes off'})</span></span><button class="btn small" data-bpgive="${esc(k)}" data-v="0">Took it</button>`;
      let nat;
      if (x.nat === x.natFrom) nat = `<span>Nature: keep <b>${esc(D.natures[m.nat].n)}</b></span>`;
      else if (m.nat === x.nat) nat = `<span>Nature: <b>${esc(D.natures[x.nat].n)}</b> <span class="done">✓</span></span>`;
      else nat = `<span>Nature: <b>${esc(D.natures[x.nat].n)}</b> <span class="muted">(${esc(natureText(x.nat).replace(/^\S+ \((.*)\)$/, '$1'))}; now ${esc(D.natures[m.nat].n)})</span></span><button class="btn small" data-bpnat="${esc(k)}" data-v="${x.nat}">Changed it</button>`;
      let moves = '';
      const tch = (x.teach || []).filter(t => !(m.mv || []).includes(t.id) || (t.forget != null && (m.mv || []).includes(t.forget)));
      if (x.mv && x.mvFrom && x.mv.join('.') !== x.mvFrom.join('.')) {
        const done2 = (m.mv || []).slice().sort((a, b) => a - b).join('.') === x.mv.slice().sort((a, b) => a - b).join('.');
        moves = done2 ? `<span>Moves: ${x.mv.map(id => esc((E.mv(id) || {}).f || '?')).join(', ')} <span class="done">✓</span></span>`
          : `<span>${tch.map(t => `Teach <b>${esc(E.mv(t.id).f)}</b> <span class="muted">(${esc(teachHow(t))})</span>${t.forget != null ? ` replacing <b>${esc((E.mv(t.forget) || {}).f || '?')}</b>${ADV.deadMove(t.forget) ? ' <span class="muted">(does nothing)</span>' : ''}` : ''}`).join('<br>')}</span><button class="btn small" data-bpmv="${esc(k)}">Taught it</button>`;
      }
      const tags = (isLead ? `<span class="tag lead">${res.doubles ? 'Leads' : 'Lead'}</span>` : f.length ? '' : '<span class="tag">Reserve</span>')
        + (m.box === 'party' ? '' : '<span class="tag">in your box</span>') + (m.lv < cap ? `<span class="tag warn">under the cap (${cap})</span>` : '');
      return `<li class="lu-row${isLead ? ' lead' : ''}" data-lu="${esc(k)}"><span class="lu-n" aria-hidden="true">${j + 1}</span>${icon(m.s)}<div class="lu-body">
        <div class="lu-top"><b>${esc(monName(m))}</b><span class="small muted">Lv ${m.lv}</span>${tags}</div>
        <div class="small">${job}</div>${moves ? `<div class="lu-line small">${moves}</div>` : ''}<div class="lu-line small">${item}</div><div class="lu-line small">${nat}</div></div></li>`;
    }).join('');
    const done = partyMatches(res);
    return `<div class="card lineup-card"><div class="lbl">Bring ${order.length === 6 ? 'these six' : 'these'}, in this order</div><ol class="lu">${rows}</ol>
      ${done ? '<p class="small" style="margin:0"><span class="done">✓</span> Your party is set up like this.</p>' : '<div class="row"><button class="btn primary" id="bp-setup">Set up my party like this</button></div>'}
      <p class="note" style="margin:0">${res.doubles ? 'Your first two lead.' : 'The lead goes first in your party.'} After a faint you pick who comes in: this is the order of the most likely battle, and the Battle step re-plans every turn if it goes another way.${done ? '' : ' The button sets this up here in the Coach (the rest go to your box); do the same in the game.'}</p>
      <p class="note" style="margin:0">Moves change only where it helps this fight, and a move that does nothing (Splash) always goes: old moves come back free from the Move Relearner, and TMs are reusable. Natures change only where it matters (Radical Red's Nature Change service is free). Items come from what you have${S.run.care ? ', care package so far included' : ''}: tick yours under Menu → Pokémon → Bag.</p></div>`;
  }
  /** The plan against the alternatives on the same battles: your Pokemon as they are, changes it tried and dropped,
   *  and the options too close to call. */
  function planCompareHTML(res) {
    const o = res.odds, b0 = res.baseOdds, pc = v => Math.round(100 * v) + '%';
    const odds = x => `${pc(x.pNoLoss)} win with no losses, ${pc(x.pWin)} win`;
    const keyOf = i => (res.roster && res.roster[i] ? res.roster[i].key : null);
    const nameOf = i => { const m = S.roster.find(r => r.key === keyOf(i)); return m ? monShort(m) : '?'; };
    const names = l => listAnd([].concat(l).map(nameOf));
    const sameL = (a, b) => [].concat(a).join(',') === [].concat(b).join(',');
    const swapTxt = l => { const inn = l.filter(i => !res.lineup.includes(i)), out = res.lineup.filter(i => !l.includes(i)); return inn.length ? `bringing ${names(inn)} instead of ${names(out)}` : ''; };
    const out = [];
    if (b0) {
      const g = res.gain, sure = g && g.mean > 2 * g.se;
      const how = [res.baseLineup && swapTxt(res.baseLineup), res.baseLead != null && !sameL(res.baseLead, res.lead) ? `leading with ${names(res.baseLead)}` : ''].filter(Boolean).join(', ');
      out.push(`That's with the moves, held items and natures below. As they are now${how ? ` (${how})` : ''}: ${odds(b0)}, on the same ${b0.runs} battles.${sure ? '' : ' A close call: the changes may not matter much here.'}`);
    } else if (res.tried && res.tried.info) {
      const t = res.tried, what = changeSummary(t.info);
      const worse = t.d && t.d.mean < -2 * t.d.se;
      if (what) out.push(`Also tried: ${esc(what)}. On the same ${t.odds.runs} battles that ${worse ? 'did worse' : 'did no better'} (${odds(t.odds)}, against ${odds(t.vs)} as they are), so your Pokémon stay as they are.`);
    }
    // toss-ups, where they mean something (not in a fight every option wins, or none does)
    const close = (res.close || []).filter(c => !(c.kind === 'setup' && c.use === 'none' && b0)).slice(0, 3);
    if (close.length && o.pWin > 0.01 && o.pNoLoss < 0.99) {
      const line = c => {
        const what = c.kind === 'lead' ? `Leading with ${names(c.lead)}` : c.kind === 'six' ? swapTxt(c.lineup).replace(/^b/, 'B') || 'Another six'
          : c.use === 'none' ? 'Your Pokémon as they are' : c.use === 'moves' ? 'Only the new moves' : c.use === 'gear' ? 'Only the held items and natures' : 'All the changes';
        return `<div>${esc(what)}: ${odds(c.odds)} <span class="muted">(this plan: ${odds(c.vs)}; ${c.n} battles each)</span></div>`;
      };
      out.push(`<b>Toss-ups:</b> these did about as well on the same battles, within the luck of the dice.${close.map(line).join('')}`);
    }
    return out.map(t => `<p class="small" style="margin:0">${t}</p>`).join('');
  }
  /** "Gyarados: Aqua Fang for Splash; Oddish: Modest nature" */
  function changeSummary(info) {
    const out = [];
    for (const x of info || []) {
      const m = S.roster.find(r => r.key === x.key); if (!m) continue;
      const bits = [], from = x.mvFrom || [], to = x.mv || [];
      const added = to.filter(id => !from.includes(id)), gone = from.filter(id => !to.includes(id));
      added.forEach((id, j) => bits.push(`${(E.mv(id) || {}).f || '?'}${gone[j] != null ? ' for ' + ((E.mv(gone[j]) || {}).f || '?') : ''}`));
      if ((x.it || null) !== (x.itFrom || null)) bits.push(x.it ? E.itemName(x.it) : 'no held item');
      if (x.nat !== x.natFrom && D.natures[x.nat]) bits.push(D.natures[x.nat].n + ' nature');
      if (bits.length) out.push(`${monShort(m)}: ${bits.join(', ')}`);
    }
    return out.join('; ');
  }
  function battlePlanHTML(key, bare) {
    const stored = S.plans[key];
    const res = planFits(stored) ? stored : null;
    const running = S.planning && S.planning.key === key;
    let h = `<section class="section" id="bp">${bare ? '' : '<div class="head"><h2>Battle plan</h2><span class="muted small">Simulated with your Pokémon</span></div>'}`;
    if (!res) {
      h += `<div class="card">${stored ? '<p class="small" style="margin:0"><b>A move, nature or held item changed since this plan.</b> Plan again to check the fight with them.</p>' : ''}
        <p class="small" style="margin:0">The Coach picks your six from your party and box and the order to send them in, then the moves, held item and nature for each from what you have (old moves from the Move Relearner, your TMs and the ones on your way). It plays the fight hundreds of times against the boss's exact team and AI, every option on the same dice so luck can't pick the winner: close calls get more battles, and a change is kept only if it beats your Pokémon as they are. Then it writes the turn-by-turn plan: what to click, when to switch, and any sacrifice the plan needs. Takes about 10–40 seconds on a phone.</p>
        ${running ? `<div class="progress"><span style="width:${Math.round(100 * S.planning.frac)}%"></span></div><div class="note" id="bp-status">${esc(S.planning.text || 'Starting…')}</div>` : '<div class="row"><button class="btn primary" id="bp-go">Plan this fight</button></div>'}</div></section>`;
      return h;
    }
    const o = res.odds, b0 = res.baseOdds;
    const verdict = o.pNoLoss >= 0.9 ? 'Solid plan: you win without losing anyone in almost every simulated battle.'
      : o.pNoLoss >= 0.6 ? 'Workable, but things go wrong often enough to matter. Look at the dangers below.'
      : o.pWin >= 0.5 ? 'You usually win, but you usually lose a Pokémon doing it.'
      : 'Your team isn’t ready for this fight yet. Train, catch an answer to the dangers below, or rework movesets.';
    h += `<div class="card rec"><div class="odds">
        <div><span class="big">${Math.round(100 * o.pNoLoss)}%</span><span class="lbl">win, no losses</span></div>
        <div><span class="big">${Math.round(100 * o.pWin)}%</span><span class="lbl">win</span></div>
        <div><span class="big">${o.expLosses.toFixed(1)}</span><span class="lbl">Pokémon lost on average</span></div></div>
      <p class="small" style="margin:0">${esc(verdict)}</p>
      ${planCompareHTML(res)}
      <p class="note" style="margin:0">From ${o.runs} simulated battles against the boss AI ported from Radical Red's engine: the same move scores, fighting styles, targeting and switching rules.${res.battles ? ` ${res.battles.toLocaleString()} battles in all went into choosing, every option on the same dice, so the differences come from the options and not luck.` : ''}</p>
      <div class="row"><button class="btn small" id="bp-redo">Plan again</button></div></div>`;
    h += lineupHTML(res);
    const causes = Object.entries(o.causes).sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (causes.length) h += `<div class="card"><h3>What can go wrong</h3>${causes.map(([k, n]) => `<div class="small">${esc(k)} <span class="muted">· ${Math.round(100 * n / o.runs)}% of battles</span></div>`).join('')}</div>`;
    const sc = res.script;
    h += `<details class="more" open><summary>Turn by turn: the most likely way it goes</summary><ol class="script">${sc.turns.map(t => {
      const d = t.decision;
      const lines = t.lines.filter(l => !/^(Your|Boss) .* uses /.test(l.text) || true).map(l => `<div class="${l.kind === 'faint' ? 'ev faint' : l.kind === 'crit' ? 'ev crit' : 'ev'}">${esc(l.text)}</div>`).join('');
      if (!d) return `<li class="turn start"><div class="t-head"><b>Start</b></div>${lines}</li>`;
      return `<li class="turn ${t.sacrifice ? 'sac' : ''}"><div class="t-head"><b>Turn ${t.turn}</b> · your ${esc(d.you)} (${Math.round(100 * d.youHp)}%) vs their ${esc(d.foe)} (${Math.round(100 * d.foeHp)}%)</div>
        ${d.lines ? `<div class="t-do" style="display:grid;gap:2px">${d.lines.map(l => `<span>${esc(l)}</span>`).join('')}</div>` : `<div class="t-do">${esc(d.action)} ${riskBadge(d.risk || 0)}</div>`}
        ${t.sacrifice ? `<div class="banner">Planned sacrifice: ${esc(t.sacrifice)} is expected to faint here. Every other option was riskier for the rest of your team; its fall gives your next Pokémon a free switch-in.</div>` : ''}
        <div class="t-lines">${lines}</div></li>`;
    }).join('')}</ol>
    <p class="note">${sc.winner === 'p' ? `Ends in a win on turn ${sc.totalTurns}.` : sc.winner === 'a' ? 'In this line the boss wins.' : 'This line stalls out.'} Risk on each turn is the chance that the Pokémon you have in faints before it wins its fight. When something unexpected happens (a crit, a miss, a different move), play it live below: it re-plans from wherever you are.</p></details></section>`;
    return h;
  }
  // ---------------- planning in a background worker (falls back to the page if workers are blocked) ----------------
  let planWorker = null, workerBroken = false, workerSeq = 0;
  const workerJobs = new Map();   // job id -> { onMessage(m), onFail() }
  /** The background worker, started on first use (null when workers are blocked or it broke). One worker runs every
   *  job (fight plans, route odds); messages go to the job by id. */
  function theWorker() {
    if (workerBroken || typeof Worker === 'undefined') return null;
    if (!planWorker) {
      try { planWorker = new Worker('worker.js'); } catch (e) { workerBroken = true; return null; }
      planWorker.onmessage = ev => { const m = ev.data, j = m && workerJobs.get(m.id); if (j) j.onMessage(m); };
      planWorker.onerror = () => workerFailed();
    }
    return planWorker;
  }
  /** The worker crashed or never answered: every job still out runs on the page instead. */
  function workerFailed() {
    workerBroken = true;
    try { if (planWorker) planWorker.terminate(); } catch (e) { /* already gone */ }
    planWorker = null;
    const list = [...workerJobs.values()]; workerJobs.clear();
    for (const j of list) j.onFail();
  }
  /** One job in the background worker (msg: what to do), with progress; onPage(): the same work on the page, used when
   *  the worker can't. ctl.cancel(), when given, gives up on it (the promise rejects with 'stopped'). */
  function inWorker(msg, onProgress, onPage, ctl) {
    const w = theWorker();
    if (!w) return Promise.resolve().then(onPage);
    return new Promise((resolve, reject) => {
      const id = ++workerSeq;
      let started = false;
      const timer = setTimeout(() => { if (!started) workerFailed(); }, 25000);
      const end = () => { clearTimeout(timer); workerJobs.delete(id); };
      const onPageNow = () => Promise.resolve().then(onPage).then(resolve, reject);
      workerJobs.set(id, {
        onMessage(m) {
          started = true;
          if (m.result) { end(); resolve(m.result); }
          else if (m.error) { end(); if (m.error === 'stopped') reject(new Error('stopped')); else onPageNow(); }
          else if (onProgress) onProgress(m.progress, m.text);
        },
        onFail() { end(); onPageNow(); },
      });
      if (ctl) ctl.cancel = () => { if (!workerJobs.has(id)) return; end(); try { w.postMessage({ cancel: id }); } catch (e) { /* gone */ } reject(new Error('stopped')); };
      w.postMessage(Object.assign({ id }, msg));
    });
  }
  function planInBackground(specs, team, opts) {
    const { onProgress, ...rest } = opts || {};
    const onPage = () => SIM.planFight(specs, team, Object.assign({}, opts, { setup: opts && (opts.pool || opts.moves) ? six => ADV.planSetup(six, team, opts.pool || [], { moves: opts.moves || null, doubles: !!opts.doubles }) : null }));
    return inWorker({ specs, team, opts: Object.assign({}, rest, { mode: modeNow(), cleared: !!S.run.postgame }) }, onProgress, onPage);
  }
  function wireBattlePlan() {
    const key = planKey();
    const go = $('#bp-go'); if (go) go.onclick = () => runPlan(key);
    const redo = $('#bp-redo'); if (redo) redo.onclick = () => { delete S.plans[key]; runPlan(key); };
    const res = planNow(key); if (!res) return;
    main.querySelectorAll('[data-bpgive]').forEach(b => b.onclick = () => giveFromPlan(res, b.dataset.bpgive, +b.dataset.v || null));
    main.querySelectorAll('[data-bpnat]').forEach(b => b.onclick = async () => {
      const m = S.roster.find(x => x.key === b.dataset.bpnat); if (!m) return;
      m.nat = +b.dataset.v; flash(`${monShort(m)} is now ${D.natures[m.nat].n}.`); render(); await store.saveMon(m);
    });
    main.querySelectorAll('[data-bpmv]').forEach(b => b.onclick = async () => {
      const m = S.roster.find(x => x.key === b.dataset.bpmv), x = (res.setupBy || {})[b.dataset.bpmv]; if (!m || !x || !x.mv) return;
      m.mv = x.mv.slice(); flash(`${monShort(m)} now knows ${m.mv.map(id => E.mv(id).f).join(', ')}.`); render(); await store.saveMon(m);
    });
    const su = $('#bp-setup'); if (su) su.onclick = () => applyPlanSetup(res);
  }
  /** One of the plan's six gets its item (or takes its item off); whoever the item came from gives it up. */
  async function giveFromPlan(res, key, id) {
    const m = S.roster.find(x => x.key === key); if (!m) return;
    const touched = [m];
    if (id) for (const [giver, taker] of Object.entries(res.gives || {})) {
      const g = taker === key && S.roster.find(x => x.key === giver);
      if (g && g.it === id) { g.it = null; touched.push(g); }
    }
    m.it = id || null;
    flash(id ? `${monShort(m)} now holds ${E.itemName(id)}.` : `${monShort(m)} holds nothing now.`);
    render();
    for (const x of touched) await store.saveMon(x);
  }
  /** Everything at once: these six in your party in the plan's order (the rest to your box), with its items and natures. */
  async function applyPlanSetup(res) {
    const order = planOrder(res), set = res.setupBy || {}, touched = new Set();
    const find = k => S.roster.find(x => x.key === k);
    for (const giver of Object.keys(res.gives || {})) { const g = find(giver); if (g && g.it === (res.before[giver] || {}).it) { g.it = null; touched.add(g); } }
    const first = Math.min(0, ...S.roster.map(x => x.ord || 0)) - order.length - 1;
    order.forEach((k, j) => {
      const m = find(k); if (!m) return;
      const x = set[k]; if (x) { m.nat = x.nat; m.it = x.it || null; if (x.mv && x.mv.length) m.mv = x.mv.slice(); }
      m.box = 'party'; m.ord = first + j; touched.add(m);
    });
    for (const m of alive()) if (m.box === 'party' && !order.includes(m.key)) { m.box = 'box'; touched.add(m); }
    S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
    S.liveLead = null;
    flash('Party set up for this fight. Do the same in the game: lead first.');
    render();
    for (const m of touched) await store.saveMon(m);
  }
  // ---------------- watching fights play out: the most likely battle, a new one with real luck, one that goes wrong ----------------
  const theater = {};   // per fight and team: how the battles you watched went
  /** Who fights: the plan's six and lead when there is a plan, else your party as it is, your first Pokémon leading. */
  function theaterInputs() {
    const key = planKey();
    const res = planNow(key);
    const { specs, team } = planInputs();
    const doubles = !!D.bosses[S.planBoss].dbl;
    if (res && res.lineup) {
      const set = res.setupBy || {};
      const six = res.lineup.map(i => { const k = res.roster[i].key, sp = specs.find(x => x.key === k), x = set[k]; return sp && x ? Object.assign({}, sp, { nat: x.nat, it: x.it || null }, x.mv && x.mv.length ? { mv: x.mv.slice() } : {}) : sp; });
      return { key: 'plan:' + key, res, team, doubles, planned: true, specs: six.filter(Boolean),
        lead: doubles ? [].concat(res.lead).map(l => res.lineup.indexOf(l)) : res.lineup.indexOf(res.lead) };
    }
    const p = party().length ? party() : alive().slice(0, 6);
    return { key: teamKey(), res: null, team, doubles, planned: false, specs: p.map(m => specOf(m, { label: monName(m) })), lead: doubles ? [0, 1] : 0 };
  }
  function tallyText(x) { return `${x.n} simulated battle${x.n === 1 ? '' : 's'} watched for this fight: ${x.won} won, ${x.clean} without a loss.`; }
  function theaterHTML() {
    if (!alive().length) return '';
    const T = theaterInputs();
    if (!T.specs.length) return '';
    const o = T.res && T.res.odds;
    const tl = theater[T.key];
    return `<div class="card theater"><div class="lbl">Watch it play out</div>
      <div class="row">${T.res ? '<button class="btn primary" data-watch="likely">▶ Most likely battle</button>' : ''}
        <button class="btn${T.res ? ' small' : ' primary'}" data-watch="random">▶ ${T.res ? 'A new battle' : 'Simulate the battle'}</button>
        ${!o || o.pNoLoss < 0.999 ? '<button class="btn small" data-watch="bad">▶ One that goes wrong</button>' : ''}</div>
      <p class="note" style="margin:0">${T.planned ? 'The plan’s six and lead, with its items and natures' : 'Your party as it is now, your first Pokémon leading (plan the fight for the Coach’s six and lead)'}, with your moves, against their exact team. Every new battle has its own luck: damage rolls, critical hits, misses and the boss AI’s choices.</p>
      <div class="stage-host" id="th-stage" hidden></div>
      <div class="row small" id="th-ctl" hidden><button class="btn small" id="th-pause">Pause</button><button class="btn small" id="th-next">Next turn</button><button class="btn small" id="th-speed">Speed ${S.thSpeed || 1}×</button><button class="btn small ghost" id="th-close">Close</button></div>
      <div class="th-out" id="th-out" aria-live="polite">${tl ? `<div class="note">${tallyText(tl)}</div>` : ''}</div></div>`;
  }
  function wireTheater() {
    main.querySelectorAll('[data-watch]').forEach(b => b.onclick = () => watchBattle(b.dataset.watch));
    if (S.autoWatch && S.autoWatch === planKey() && $('[data-watch="likely"]')) { S.autoWatch = null; watchBattle('likely'); }
  }
  /** A battle with real luck, run on the page in small batches so it stays responsive; 'bad' looks for one you lose a Pokémon in. */
  async function sampleOnPage(T, mode, onProgress) {
    const tick = () => new Promise(r => setTimeout(r, 0));
    const base = { lead: T.lead, doubles: T.doubles, seed: (Math.floor(Math.random() * 4294967295) >>> 0) || 1 };
    await tick();
    if (mode !== 'bad') return SIM.sampleBattle(T.specs, T.team, base);
    let seed = base.seed, tried = 0;
    while (tried < 150) {
      const r = SIM.sampleBattle(T.specs, T.team, Object.assign({}, base, { seed, mode: 'bad', tries: 6 }));
      tried += r.script ? r.tries : 6;
      if (r.script) return Object.assign(r, { tries: tried });
      seed = r.seed; onProgress(tried); await tick();
    }
    return { script: null, tries: tried };
  }
  const usedMove = text => { const z = /Z-Move \(Z-(.+?)\)/.exec(text); return z ? z[1] : ((/ uses (.+)$/.exec(text) || [])[1] || ''); };
  function battleSummary(sc) {
    const lost = sc.faints || [];
    const head = sc.winner === 'p' ? `You won in ${sc.totalTurns} turns${lost.length ? '' : ' without losing anyone'}.` : sc.winner === 'a' ? `You lost on turn ${sc.totalTurns}.` : `Nobody won in ${sc.totalTurns} turns.`;
    return `<div class="th-sum"><b>${esc(head)}</b>${lost.length ? ` Fainted: ${lost.map(f => `${esc(f.name)} (turn ${f.turn}${f.cause ? ', ' + esc(f.cause) : ''})`).join(', ')}.` : ''}</div>`;
  }
  let theaterRun = 0;
  /** Play a battle on the battle screen as if someone were playing it: the move menu each turn, then the turn. */
  async function watchBattle(mode) {
    const T = theaterInputs();
    const host = $('#th-stage'), ctl = $('#th-ctl'), out = $('#th-out');
    if (!host || !T.specs.length || !window.createStage) return;
    const run = ++theaterRun;
    if (planStage) { planStage.destroy(); planStage = null; }
    let script = null, title = '';
    if (mode === 'likely') { script = T.res && T.res.script; title = 'The most likely battle: average damage rolls, no critical hits or misses.'; }
    else {
      out.innerHTML = `<div class="note">${mode === 'bad' ? 'Looking for a battle where something goes wrong…' : 'Simulating a battle…'}</div>`;
      const r = await sampleOnPage(T, mode, n => { if (run === theaterRun) out.innerHTML = `<div class="note">Looking for a battle where something goes wrong… ${n} tried</div>`; });
      if (run !== theaterRun || !$('#th-stage')) return;   // another battle started, or the page moved on
      if (!r.script) { out.innerHTML = `<div class="note">In ${r.tries} simulated battles you never lost a Pokémon.</div>`; return; }
      script = r.script;
      title = mode === 'bad' ? `A battle where something goes wrong (found ${r.tries === 1 ? 'on the first try' : `in ${r.tries} tries`}).` : 'A new simulated battle with its own luck.';
    }
    if (!script) return;
    const b = D.bosses[S.planBoss];
    host.hidden = false; ctl.hidden = false;
    const stage = planStage = window.createStage(host, stageOpts(b, T.doubles));
    stage.setSpeed(S.thSpeed || 1);
    let paused = false;
    const pauseBtn = $('#th-pause');
    pauseBtn.onclick = () => { paused = !paused; if (paused) stage.pause(); else stage.resume(); pauseBtn.textContent = paused ? 'Resume' : 'Pause'; };
    $('#th-next').onclick = () => { if (paused) { paused = false; stage.resume(); pauseBtn.textContent = 'Pause'; } stage.skip(); };
    $('#th-speed').onclick = () => { S.thSpeed = (S.thSpeed || 1) >= 3 ? 1 : (S.thSpeed || 1) + 1; stage.setSpeed(S.thSpeed); $('#th-speed').textContent = `Speed ${S.thSpeed}×`; };
    $('#th-close').onclick = () => { theaterRun++; stage.destroy(); if (planStage === stage) planStage = null; host.hidden = true; ctl.hidden = true; };
    out.innerHTML = `<div class="note">${esc(title)}</div>`;
    host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const turns = script.turns || [];
    const first = turns.length && turns[0].lines.length ? turns[0].lines[0].snap : null;
    stage.show({ p: [], a: [], pl: first ? first.pl : [], al: first ? first.al : [] });
    await stage.intro();
    let last = null;
    for (const t of turns) {
      if (!stage.alive) return;
      const d = t.decision;
      stage.caption(d ? `Turn ${t.turn}: ${d.lines ? d.lines.join(' · ') : d.action}` : '');
      // singles: the move menu first, the cursor walking onto the move the Coach picked
      const firstMine = t.lines.find(l => l.who && l.who.side === 'p' && (l.kind === 'move' || l.kind === 'switch'));
      if (!T.doubles && d && last && firstMine && firstMine.kind === 'move') {
        const me = (last.p || []).find(e => e.i === firstMine.who.i);
        const moves = me && me.mv ? me.mv.map(id => E.mv(id)).filter(Boolean) : [];
        const name = usedMove(firstMine.text);
        const pick = moves.findIndex(m => m.f === name || m.n === name);
        if (pick >= 0) { stage.text(`What will ${me.n.replace(/ \(.*\)$/, '')} do?`); await stage.wait(380); await stage.menu(moves.map(m => ({ n: m.f, c: TYPE_COLORS[m.t] || '#888888' })), pick); }
      }
      await stage.play(t.lines);
      if (t.lines.length) last = t.lines[t.lines.length - 1].snap;
      await stage.wait(420);
    }
    if (!stage.alive || run !== theaterRun) return;
    stage.caption(script.winner === 'p' ? `You win in ${script.totalTurns} turns` : script.winner === 'a' ? 'The boss wins this one' : 'Nobody wins this one');
    await stage.say(script.winner === 'p' ? `${b.cls} ${b.n} was defeated!` : script.winner === 'a' ? 'You have no Pokémon left to fight…' : 'The battle stalls out.');
    if (mode !== 'likely') {
      const x = theater[T.key] || (theater[T.key] = { n: 0, won: 0, clean: 0 });
      x.n++; if (script.winner === 'p') { x.won++; if (!(script.faints || []).length) x.clean++; }
    }
    if ($('#th-out') === out) out.innerHTML = battleSummary(script) + (theater[T.key] ? `<div class="note">${tallyText(theater[T.key])}</div>` : '');
  }
  /** quiet: planned from the Play screen (nothing else on the page changes, no replay waits on the Fight screen). */
  async function runPlan(key, quiet) {
    if (S.planning) return;
    const { roster, specs, team } = planInputs();
    S.planning = { key, frac: 0, text: 'Starting…' };
    if (!quiet) render();
    try {
      const res = await planInBackground(specs, team, { doubles: !!D.bosses[S.planBoss].dbl, pool: setupPool(), moves: movePools(roster), onProgress: (frac, text) => {
        S.planning.frac = frac; S.planning.text = text;
        const bar = document.querySelector('#bp .progress span'); if (bar) bar.style.width = Math.round(100 * frac) + '%';
        const st = $('#bp-status'); if (st) st.textContent = text;
      } });
      const before = {}, setupBy = {};
      for (const r of roster) before[r.key] = { nat: r.nat, it: r.it || null, mv: (r.mv || []).slice() };
      for (const x of res.setup || []) setupBy[x.key] = x;
      Object.assign(res, { roster, before, setupBy });
      Object.assign(res, setupSources(res));
      S.plans[key] = res;
      if (!quiet) S.autoWatch = key;
    } catch (e) {
      if (!quiet) flash('Planning failed: ' + (e && e.message ? e.message : e));
      else if (typeof console !== 'undefined') console.warn('planning failed', e);
    } finally {
      S.planning = null;
      if (S.screen === 'run' || S.screen === 'fight') render();
    }
  }
  function movesetSection(P) {
    const p = party(); if (!p.length) return '';
    const pools = movePools(p), dbl = !!D.bosses[S.planBoss].dbl;
    const label = x => (x.tm != null ? teachHow(x) : x.lv != null ? `${x.how}, Move Relearner` : x.tutor ? 'Move Tutor' : x.how);
    return `<details class="more"><summary>Best moves for this fight</summary><div class="section" style="margin-top:8px">${p.map(m => {
      const known = (m.mv || []).filter(id => E.mv(id));
      const set = ADV.fourFor(specOf(m), P.team, pools[m.key] || [], known, dbl);
      const add = set.filter(x => !known.includes(x.id)), drop = known.filter(id => !set.some(x => x.id === id));
      return `<div class="card"><div class="mon-head"><span class="mon-name">${esc(monName(m))}</span><span class="lv">Lv ${m.lv}</span></div>
        <div class="moves">${set.length ? set.map(x => moveChip(x.id, known.includes(x.id) ? 'knows it' : label(x))).join('') : '<span class="muted small">No damaging moves found.</span>'}</div>
        ${add.length ? `<div class="small">${add.map((x, j) => `Teach <b>${esc(E.mv(x.id).f)}</b> <span class="muted">(${esc(label(x))})</span>${drop[j] != null ? ` replacing <b>${esc(E.mv(drop[j]).f)}</b>${ADV.deadMove(drop[j], dbl) ? ' <span class="muted">(does nothing)</span>' : ''}` : ''}`).join('<br>')}</div>` : '<div class="small muted">Its moves are already the best four for this fight.</div>'}</div>`;
    }).join('')}<p class="note">Its best four against this team from what it knows, its old level-up moves (Move Relearner), the TMs you'll have by this fight (yours are reusable) ${S.run.tutors ? 'and move tutors' : ''}: coverage first, then status and stat moves where they turn a matchup.${modeNow() === 'hardcore' ? ' Hardcore-banned moves are left out.' : ''} The battle plan above makes the same kind of choice for the six it brings, checked in simulated battles.</p></div></details>`;
  }
  function claudeSection() {
    return `<section class="section" id="claude-sec" hidden><div class="head"><h2>Game plan from Claude</h2></div>
      <div class="card"><p class="note" style="margin:0">Claude turns the calculations above into a written plan. It only sees these numbers, so check anything surprising with Quick check.</p>
      <div class="row"><button class="btn primary" id="claude-go">Write a game plan</button><button class="btn" id="claude-stop" hidden>Stop</button></div>
      <div class="claude-out" id="claude-out" hidden></div></div></section>`;
  }
  async function wirePlan(P) {
    const sel = $('#plan-boss'); if (sel) sel.onchange = () => { S.planBoss = +sel.value; S.battle.boss = S.planBoss; render(); };
    const ex = $('#plan-ex'); if (ex) ex.onclick = () => { loadExample(); };
    const bt = $('#plan-beaten');
    if (bt) bt.onclick = async () => {
      const i = S.planBoss;
      const group = variantsOf(i);
      S.run.beaten = S.run.beaten.includes(i) ? S.run.beaten.filter(x => !group.includes(x)) : Array.from(new Set(S.run.beaten.concat(group)));
      if (S.run.beaten.includes(i)) S.planBoss = nextBoss();
      render(); await store.saveRun();
    };
    if (!P) return;
    wireBattlePlan();
    const sample = await claudeSample();
    const sec = $('#claude-sec'); if (!sec) return;
    if (!sample) return;
    sec.hidden = false;
    let ctl = null;
    $('#claude-go').onclick = async () => {
      const out = $('#claude-out'); out.hidden = false; out.textContent = 'Thinking…';
      ctl = new AbortController();
      $('#claude-stop').hidden = false; $('#claude-go').disabled = true;
      try {
        await sample(planPrompt(P), { signal: ctl.signal, onText: ({ text }) => { out.textContent = text; } });
      } catch (e) {
        if (e.code === 'not_granted' || e.code === 'sampling_disabled') { sec.hidden = true; }
        else if (e.code !== 'cancelled') out.textContent = (e.text ? e.text + '\n\n' : '') + (e.code === 'rate_limited' ? 'Claude is busy or your usage limit is reached. Try again later.' : 'The plan was interrupted. Try again.');
      } finally { $('#claude-stop').hidden = true; $('#claude-go').disabled = false; }
    };
    $('#claude-stop').onclick = () => ctl && ctl.abort();
  }
  let samplePromise = null;
  function claudeSample() {
    if (!samplePromise) samplePromise = (window.claude && claude.use) ? claude.use('sample').catch(() => null) : Promise.resolve(null);
    return samplePromise;
  }
  function setLine(t) {
    const s = E.sp(t.s);
    return `${s.n} Lv ${t.lv}, ${t.ab}, ${E.itemName(t.it) || 'no item'}, ${D.natures[t.nat].n}; moves: ${(t.mv || []).map(id => E.mv(id).f).join(', ')}`;
  }
  function planPrompt(P) {
    const b = D.bosses[S.planBoss];
    const roster = alive();
    const lines = [];
    lines.push(`You are coaching a hardcore nuzlocke of Pokémon Radical Red 4.1 in ${modeNow() === 'normal' ? 'Normal Mode with Minimal Grinding' : 'Hardcore Mode'}. Rules: a fainted Pokémon is gone for good; no items in battle; set mode (no free switch after a KO); level caps. The boss AI leads with its first Pokémon and, after each KO, sends whichever of its Pokémon it judges best.`);
    lines.push(`\nBoss: ${b.n} (${b.cls})${b.dbl ? ', double battle (the numbers below treat it as singles)' : ''}. Level cap ${b.cap}.`);
    lines.push('Their team in order:');
    P.team.forEach((t, j) => lines.push(`${j + 1}. ${setLine(t)}`));
    lines.push('\nThe player\'s available Pokémon:');
    roster.forEach(r => lines.push(`- ${monName(r)}: ${setLine(r)}${r.box === 'party' ? ' (in party)' : ' (in box)'}`));
    lines.push('\nCalculated 1-on-1 matchups (Smogon damage calculator fed with the ROM\'s real stats; "risk" = chance the player\'s Pokémon faints before winning, assuming the boss uses its strongest move every turn and counting every roll, crit, multi-hit count and miss):');
    P.team.forEach((t, j) => {
      lines.push(`vs ${E.sp(t.s).n}:`);
      P.answers[j].slice(0, 4).forEach(a => {
        const m = a.m;
        if (!m.best) return;
        lines.push(`  ${monName(a.r)}: ${m.verdict === 'safe' ? 'safe (0% risk)' : m.verdict === 'lose' ? 'loses' : fmtRisk(m.risk) + ' risk'}; ${m.best.moveName} ${pct(m.best.minPct)}-${pct(m.best.maxPct)}% per hit, KO in ${isFinite(m.toKOthem) ? m.toKOthem : 'never'}; takes ${m.threat ? m.threat.moveName + ' up to ' + pct(m.threat.maxPct) + '% (crit ' + pct(m.threat.critMaxPct) + '%)' : 'nothing'}; ${m.meFirst ? 'moves first' : 'moves second'}${m.weather ? '; weather ' + m.weather : ''}`);
      });
    });
    lines.push(`\nCalculator's suggested six: ${P.chosen.map(i => monName(roster[i])).join(', ')}; lead ${monName(roster[P.lead])}.`);
    const sim = planNow();
    if (sim) {
      const o = sim.odds;
      lines.push(`\nSimulated plan (${o.runs} battles against the boss AI ported from the game's engine${sim.doubles ? ', double battle' : ''}): win with no losses ${Math.round(100 * o.pNoLoss)}%, win ${Math.round(100 * o.pWin)}%, average losses ${o.expLosses.toFixed(1)}. Bring, in this order: ${planOrder(sim).map(k => { const r = sim.roster.find(x => x.key === k), x = (sim.setupBy || {})[k]; return `${monName(r)} (${x && x.it ? 'holding ' + E.itemName(x.it) : r.it ? 'holding ' + E.itemName(r.it) : 'no item'}, ${D.natures[x ? x.nat : r.nat].n})`; }).join(', ')}; lead ${[].concat(sim.lead).map(i => monName(sim.roster[i])).join(' and ')}.`);
      lines.push('Most likely line, turn by turn:');
      for (const t of sim.script.turns) if (t.decision) lines.push(`  Turn ${t.turn}: ${t.decision.you} vs ${t.decision.foe}: ${t.decision.action} (risk ${fmtRisk(t.decision.risk || 0)})${t.sacrifice ? ' [planned sacrifice]' : ''}`);
      lines.push('Most common ways it goes wrong: ' + Object.entries(o.causes).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} (${Math.round(100 * n / o.runs)}%)`).join('; '));
    }
    lines.push('\nWrite a concise game plan in plain text (no markdown tables, under 250 words): which six to bring and why, the lead, how to handle each of their Pokémon, and the two biggest dangers. Use only the numbers above and never invent damage numbers. If nothing beats one of their Pokémon safely, say so plainly and suggest what kind of Pokémon or move would fix it.');
    return lines.join('\n');
  }

  // ---------------- PLAY IT LIVE: turn by turn, with the AI check ----------------
  const pctOf = m => Math.round(100 * m.hp / m.maxHp);
  const pctExact = m => 100 * m.hp / m.maxHp;   // the report keeps your HP exact (you see the numbers in the game)
  function liveStart(bi, lead) {
    const b = D.bosses[bi];
    const doubles = !!b.dbl;
    const mine = party().length ? party() : alive();
    const specs = mine.map(m => specOf(m, { label: monName(m) }));
    const top = Math.max(...mine.map(m => m.lv));
    const bossSpecs = E.bossTeam(bi, top).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    const st = SIM.newBattle(specs, bossSpecs, { doubles, lead, record: true });
    st.policies = { p: doubles ? SIM.doublesPlanner() : SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    // the opening plays on the battle screen: an empty field, then both sides send out their leads
    const intro = { p: [], a: [], pl: st.p.team.map(() => 1), al: st.a.team.map(() => 1) };
    if (S.live) dropLive('ended');   // starting a battle ends the one before (its log is kept)
    S.live = { bi, doubles, st, step: 'choose', turns: [], checks: [], next: null, pred: null, anim: { from: intro, lines: st.log.slice(), intro: true } };
    S.live.head = fightHead(S.live);
  }
  // ---------------- the battle log: every live battle, turn by turn, saved to your account ----------------
  /** The log's header, taken when the battle starts: the run, the fight, its weather and AI, and both teams as the
   *  Coach has them (species, level, nature, ability, item, moves, and the stats you entered). */
  function fightHead(L) {
    const b = D.bosses[L.bi], st = L.st, now = Date.now();
    const team = sd => st[sd].team.map(m => {
      const s = m.spec || {};
      const o = { name: m.name, sp: (E.sp(s.s) || {}).n || '?', lv: s.lv, nat: (D.natures[s.nat] || {}).n || null, ab: m.ability || null,
        it: s.it ? E.itemName(s.it) || null : null, mv: (s.mv || []).map(id => (E.mv(id) || {}).f || '?'), hp: m.maxHp };
      if (s.iv) o.iv = s.iv.slice();
      if (s.ev) o.ev = s.ev.slice();
      if (s.exact) o.exact = true;
      return o;
    });
    const ai = (st.a.team[0] && st.a.team[0].spec || {}).ai;
    return { key: now + '-r' + (S.run.no || 0), v: 1, run: S.run.no || null, mode: modeNow(), fight: b.n, cls: b.cls || null, bi: L.bi, tid: b.id != null ? b.id : null,
      route: !!b.route, cap: capNow(), doubles: !!L.doubles, wx: st.fieldWx || null, ai: ai != null ? ai : null, started: now, you: team('p'), foe: team('a') };
  }
  /** One reported turn: what each side did and what the Coach expected the boss to do, who moved first (if you said),
   *  the Coach's play-by-play of it, HP afterwards (the Coach's average-roll guess and what you reported), who is out,
   *  status and stat changes, and anything you typed. */
  function turnRecord(L, st, nx, simHp) {
    const hpOf = sd => sd.team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp)));
    const who = (side, k) => { const m = SIM.actives(st, side)[k]; return m ? shortName(m.name) : '?'; };
    const acts = (side, list) => (list || []).map((a, k) => who(side, k) + ': ' + actionLabel(st, side, a));
    const t = { t: st.turn + 1, you: acts('p', L.acts.p), foe: acts('a', L.acts.a), pred: acts('a', L.pred), sim: simHp, hp: { p: hpOf(nx.p), a: hpOf(nx.a) },
      out: { p: nx.p.slots.slice(), a: nx.a.slots.slice() }, lines: (L.prev.lines || []).map(l => l.text).filter(Boolean).slice(0, 40) };
    const pa = L.acts.p[0], aa = L.acts.a[0];
    if (pa && pa.first) t.first = 'p'; else if (aa && aa.first) t.first = 'a';
    if (nx.weather) t.wx = nx.weather;
    const status = sd => nx[sd].team.map(m => (m.fainted ? '' : m.status || ''));
    if ([...status('p'), ...status('a')].some(Boolean)) t.status = { p: status('p'), a: status('a') };
    const boosts = sd => SIM.actives(nx, sd).map(m => Object.entries(m.boosts || {}).filter(([, v]) => v).map(([k, v]) => k + (v > 0 ? '+' : '') + v).join(' '));
    const bo = { p: boosts('p'), a: boosts('a') };
    if ([...bo.p, ...bo.a].some(Boolean)) t.boosts = bo;
    if (L.words) t.words = String(L.words).slice(0, 400);
    return t;
  }
  /** Save the live battle's log: rewritten after every turn you report, and once more when the battle is left (won,
   *  lost, or ended before the finish). */
  function saveFightLog(L, why) {
    if (!L || !L.head || S.example || !(L.turns || []).length) return;
    S.fightLogs = null;   // the list on Past runs reloads next time
    store.saveFight(fightDoc(L, why));
  }
  function fightDoc(L, why) {
    const st = L.st;
    const result = st.over ? (st.draw ? 'draw' : st.winner === 'p' ? 'won' : 'lost') : (why || 'open');
    if (result !== 'open' && !L.endedAt) L.endedAt = Date.now();
    const doc = Object.assign({}, L.head, { turns: L.turns, result, updated: Date.now(), ended: L.endedAt || null,
      faints: (L.faints || []).map(f => ({ name: f.name || '', turn: f.turn || null, cause: f.cause || '' })),
      checks: (L.checks || []).map(c => ({ t: c.turn, mon: c.mon, predicted: c.predicted, actual: c.actual, ok: !!c.ok, flagged: !!c.flagged })) });
    return doc;
  }
  /** Leave the live battle, saving its log first. why: how it ended when the battle itself didn't say (won, ended). */
  function dropLive(why) {
    const L = S.live; S.live = null;
    if (L && L.playout && L.playout.ctl && L.playout.ctl.cancel) L.playout.ctl.cancel();
    saveFightLog(L, why);
  }
  /** A saved battle as plain text, turn by turn. */
  function fightText(d) {
    const mon = m => `${m.name} Lv${m.lv}${m.nat ? ' ' + m.nat : ''}${m.it ? ' @' + m.it : ''}${m.ab ? ' (' + m.ab + ')' : ''}${m.hp ? ' ' + m.hp + ' HP' : ''}: ${(m.mv || []).join(', ')}`;
    const out = [`${d.fight}${d.cls ? ' (' + d.cls + ')' : ''} · run #${d.run || '?'} · ${d.mode === 'normal' ? 'Normal' : 'Hardcore'} · cap ${d.cap}${d.wx ? ' · ' + d.wx + ' all battle' : ''} · ${fmtDate(d.started)}`];
    out.push('You:', ...(d.you || []).map(m => '  ' + mon(m)), 'Them:', ...(d.foe || []).map(m => '  ' + mon(m)));
    // who is out and their HP, plus anyone who fainted this turn
    const hpLine = (t, prev, sd, team) => {
      const out = t.out[sd] || [], bits = out.map(i => `${(team[i] || {}).name || '?'} ${t.hp[sd][i]}%`);
      team.forEach((m, i) => { if (t.hp[sd][i] === 0 && !out.includes(i) && (!prev || prev[sd][i] !== 0)) bits.push(m.name + ' fainted'); });
      return bits.join(', ');
    };
    let prev = null;
    for (const t of d.turns || []) {
      const exp = (t.pred || []).join(' / '), did = (t.foe || []).join(' / ');
      out.push(`Turn ${t.t}${t.first ? (t.first === 'p' ? ' (you moved first)' : ' (they moved first)') : ''}: ${(t.you || []).join(' / ')}  |  ${did}${exp && exp !== did ? `  (Coach expected ${exp})` : ''}`);
      out.push(`  after: you ${hpLine(t, prev, 'p', d.you || [])}; them ${hpLine(t, prev, 'a', d.foe || [])}${t.wx ? ' · ' + t.wx : ''}`);
      if (t.words) out.push(`  you said: ${t.words}`);
      prev = t.hp;
    }
    out.push(`Result: ${d.result}${(d.faints || []).length ? ' · fainted: ' + d.faints.map(f => f.name + (f.cause ? ' (' + f.cause + ')' : '')).join(', ') : ''}`);
    return out.join('\n');
  }
  function actionLabel(st, side, a) {
    if (!a) return '—';
    if (a.type === 'switch') return `switch to ${st[side].team[a.to].name}`;
    const m = E.mv(a.id);
    const t = a.target && st.size > 1 && (m || {}).tg === 0 ? (SIM.actives(st, a.target.side).find(x => x.slot === a.target.slot) || {}).name : null;
    return `${a.z ? 'Z-' : ''}${m ? m.f : '?'}${t ? ' on ' + t : ''}`;
  }
  /** Options for one battler: its usable moves (and Z-Move), switches, and targets in doubles. */
  function actionSelect(st, side, slot, chosen, idp) {
    const m = SIM.actives(st, side).find(x => x.slot === slot);
    const opts = [];
    const moves = side === 'p' || SIM.lockInfo(m) ? SIM.usable(m, st) : m.moves;
    for (const id of moves) {
      const mv = E.mv(id); if (!mv) continue;
      opts.push([`m:${id}`, mv.f]);
      if (side === 'p' && SIM.zKind(st, m, id) === 'type') opts.push([`z:${id}`, `Z-${mv.f} (Z-Move)`]);
    }
    if (SIM.canSwitch(st, m)) st[side].team.forEach((x, i) => { if (!x.fainted && !st[side].slots.includes(i)) opts.push([`s:${i}`, `Switch to ${x.name}`]); });
    const cur = chosen ? (chosen.type === 'switch' ? `s:${chosen.to}` : `${chosen.z ? 'z' : 'm'}:${chosen.id}`) : '';
    const foes = SIM.actives(st, side === 'p' ? 'a' : 'p');
    const tSel = st.size > 1 && foes.length > 1 ? `<select class="inline" id="${idp}-t" style="width:auto">${foes.map(f => `<option value="${f.slot}" ${chosen && chosen.target && chosen.target.slot === f.slot ? 'selected' : ''}>on ${esc(f.name)}</option>`).join('')}</select>` : '';
    return `<div class="row" style="gap:6px">${icon(m.spec.s)}<b class="small" style="min-width:5.5em">${esc(m.name)}</b><select class="inline" id="${idp}" style="width:auto;max-width:100%" data-hastarget="${tSel ? 1 : 0}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${tSel}</div>`;
  }
  function readAction(st, side, slot, idp) {
    const v = ($('#' + idp) || {}).value || '';
    const [k, x] = v.split(':');
    if (k === 's') return { type: 'switch', to: +x, why: 'switch' };
    const foeSide = side === 'p' ? 'a' : 'p';
    const tEl = $('#' + idp + '-t');
    const foes = SIM.actives(st, foeSide);
    const tslot = tEl ? +tEl.value : (foes[0] ? foes[0].slot : 0);
    return { type: 'move', id: +x, z: k === 'z', target: { side: foeSide, slot: tslot } };
  }
  /** The live battle for one fight: pick your lead, then turn by turn (recommendation, what happened, check). */
  function liveBlockHTML(bi) { return `<div id="lv-body">${liveBodyHTML(bi)}</div>`; }
  /** Redraw the whole live block in place (starting or ending a battle, picking leads): the page stays where it is. */
  function redrawLive(bi) {
    const body = $('#lv-body');
    if (!body) { render(); return; }
    if (liveStage) { liveStage.destroy(); liveStage = null; }
    body.outerHTML = liveBlockHTML(bi);
    wireLiveBlock(bi);
  }
  function liveBodyHTML(bi) {
    const pp = party().length ? party() : alive();
    if (!pp.length) return '<div class="empty">Add your Pokémon first (Menu → Pokémon).</div>';
    if (!S.live || S.live.bi !== bi) {
      const b = D.bosses[bi];
      const n = b.dbl ? 2 : 1;
      const other = S.live ? D.bosses[S.live.bi] : null;
      const lead = S.liveLead || defaultLead(pp, n);
      return `<div class="card">
        <div class="lbl">${b.dbl ? 'Your two leads (double battle)' : 'Your lead'}</div>
        <div class="chips">${pp.map((m, i) => `<button class="chipbtn" data-lead="${i}" aria-pressed="${lead.includes(i)}">${icon(m.s)}${esc(monName(m))}</button>`).join('')}</div>
        <p class="small" style="margin:0">Each turn the Coach recommends your move${n > 1 ? 's' : ''} and shows what the boss AI will most likely do. Then tell it what actually happened: it fills in its prediction, so usually you only nudge the HP bars. It re-plans from there, and it keeps score of how often the boss AI did what it predicted.</p>
        ${other ? `<p class="note" style="margin:0">Starting ends your live battle against ${esc(other.n)}.</p>` : ''}
        <div class="row"><button class="btn primary" id="lv-start">Start the battle</button></div></div>`;
    }
    return `<div id="lv-head">${liveHeadHTML()}</div><div class="stage-host" id="lv-stage"></div><div id="lv-below">${liveBelowHTML()}</div>`;
  }
  function liveHeadHTML() {
    const L = S.live, b = D.bosses[L.bi];
    return `<div class="row"><h3 class="grow" style="font-family:var(--font-display);font-size:18px">vs ${esc(b.n)} · turn ${L.st.turn + 1}</h3><button class="btn small ghost" id="lv-end">End battle</button></div>`;
  }
  /** Under the battle screen: the turn report, the turn playing, or how the battle ended. */
  /** What's on the field that the report doesn't ask about: weather, terrain, hazards, screens, and effects still to come
   *  (a Wish, Future Sight or Doom Desire, perish counts, a Healing Wish waiting). */
  function fieldLineHTML(st) {
    const bits = [], turns = n => `${n} turn${n === 1 ? '' : 's'}`;
    const W = { Sun: 'Harsh sun', Rain: 'Rain', Sand: 'Sandstorm', Snow: 'Snow' };
    if (st.weather) bits.push(`${W[st.weather] || st.weather} (${turns(st.weatherTurns)} left)`);
    if (st.terrain) bits.push(`${st.terrain} Terrain (${turns(st.terrainTurns)} left)`);
    if (st.trickRoom) bits.push(`Trick Room (${turns(st.trickRoom)} left)`);
    const when = n => (n <= 1 ? 'at the end of this turn' : n === 2 ? 'at the end of next turn' : `in ${n} turns`);
    for (const side of ['a', 'p']) {
      const sd = st[side], whose = side === 'a' ? 'their' : 'your';
      const hz = sd.hazards || {}, laid = [];
      if (hz.sr) laid.push('Stealth Rock');
      if (hz.spikes) laid.push(`Spikes ×${hz.spikes}`);
      if (hz.tspikes) laid.push(`Toxic Spikes ×${hz.tspikes}`);
      if (hz.web) laid.push('Sticky Web');
      if (laid.length) bits.push(`${laid.join(', ')} on ${whose} side`);
      const sc = sd.screens || {};
      for (const [k, n] of [['reflect', 'Reflect'], ['light', 'Light Screen'], ['veil', 'Aurora Veil']]) if (sc[k]) bits.push(`${n} on ${whose} side (${turns(sc[k])})`);
      if (sd.tailwind) bits.push(`Tailwind on ${whose} side (${turns(sd.tailwind)})`);
      for (const [slot, w] of Object.entries(sd.wish || {})) { const t = SIM.actives(st, side).find(x => x.slot === +slot); bits.push(`${shortName(w.name)}'s Wish heals ${t ? shortName(t.name) + ' (or whoever is in)' : 'whoever comes in'} ${when(w.left)}`); }
      for (const [slot, f] of Object.entries(sd.future || {})) { const t = SIM.actives(st, side).find(x => x.slot === +slot); bits.push(`${shortName(f.name)}'s ${(E.mv(f.move) || {}).f || 'Future Sight'} hits ${whose} ${t ? shortName(t.name) + ' (or whoever is in)' : 'side'} ${when(f.left)}`); }
      for (const [, hwName] of Object.entries(sd.healWish || {})) bits.push(`${hwName} will fully heal ${whose} next Pokémon that comes in hurt`);
      for (const m of SIM.actives(st, side)) if (m.perish != null) bits.push(`${shortName(m.name)} faints ${m.perish <= 0 ? 'at the end of this turn' : `in ${turns(m.perish + 1)}`} (Perish Song)`);
    }
    return bits.length ? `<p class="small lv-field" style="margin:0 0 6px">🌐 ${bits.map(esc).join(' · ')}</p>` : '';
  }
  function liveBelowHTML() {
    const L = S.live, st = L.st, b = D.bosses[L.bi];
    let html = (L.lesson ? `<p class="note lv-lesson">${esc(L.lesson)}</p>` : '') + (st.over ? '' : fieldLineHTML(st));
    if (st.over) {
      const won = st.winner === 'p';
      const fallen = st.p.team.filter(m => m.fainted);
      const n = L.checks.length, ok = L.checks.filter(c => c.ok).length;
      html += `<div class="card rec"><h3>${won ? 'You won!' : 'The battle is over.'}</h3>
        <p class="small" style="margin:0">The boss AI did what the Coach predicted ${ok} of ${n} time${n === 1 ? '' : 's'}.</p>
        ${fallen.length ? `<p class="small" style="margin:0">Fainted: ${fallen.map(m => esc(m.name)).join(', ')}.</p>` : ''}
        ${L.head && (L.turns || []).length && !S.example ? `<details class="small"><summary>Turn-by-turn log (saved ${store.mode === 'db' ? 'to your account' : 'in this browser'}; Past runs lists them all)</summary><pre class="fightlog">${esc(fightText(fightDoc(L)))}</pre></details>` : ''}
        <div class="row">${S.screen === 'run' ? `<button class="btn primary" id="lv-log">${won ? `Log the win${fallen.length ? ` and ${fallen.length} fainted` : ''}` : 'Log the loss'}</button>` : `${won && !S.run.beaten.includes(L.bi) && !b.route ? `<button class="btn primary" id="lv-beaten">Mark ${esc(b.n)} as beaten</button>` : ''}
          ${fallen.length && !S.example ? `<button class="btn" id="lv-dead">Mark ${fallen.length} fainted Pokémon as dead</button>` : ''}`}
          <button class="btn ghost" id="lv-close">Close</button></div></div>`;
    } else if (L.step === 'choose') {
      // recommendation and the AI's likely move
      let recs, pred, alts = '', opts = null;
      if (L.doubles) {
        const d = st.policies.p.decide(st, 'p');
        recs = d.acts; pred = d.ai;
        alts = d.alts.slice(1).map(x => `<div class="small muted">or: ${x.combo.map(a => esc(actionLabel(st, 'p', a))).join(' + ')}</div>`).join('');
      } else {
        opts = st.policies.p.evaluate(st, 'p');
        recs = opts[0] ? [opts[0].type === 'switch' ? { type: 'switch', to: opts[0].to } : { type: 'move', id: opts[0].id, z: !!opts[0].z }] : [];
        // the check below may have changed the pick after playing the battle out
        const ck = liveCheck(L, opts);
        if (ck && ck.state === 'done' && ck.pick) recs = [ck.pick];
        pred = [st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true)];
        L.predOdds = sampleBoss(st);
        alts = opts.slice(1, 3).map(x => `<div class="small muted">or: ${esc(x.label)} ${riskBadge(x.risk)}</div>`).join('');
      }
      L.pred = pred; L.recs = recs;
      const mine = SIM.actives(st, 'p'), theirs = SIM.actives(st, 'a');
      L.opts = opts;
      if (L.doubles) html += `<div class="card rec"><div class="lbl">Do this</div>
        ${mine.map((m, k) => `<h3>${esc(m.name)}: ${esc(actionLabel(st, 'p', recs[k]))}</h3>`).join('')}${alts}
        <p class="small" style="margin:0">The boss AI will most likely use: ${theirs.map((m, k) => predictionHTML(st, m, pred[k])).join('; ')}.</p></div>`;
      html += `<div class="card report${L.doubles ? '' : ' wiz'}" id="lv-report"></div>`;
    } else if (L.step === 'anim') {
      html += `<div class="card"><div class="row"><span class="grow small muted">Playing the turn the Coach expects. Tap the screen to skip.</span><button class="btn small" id="lv-skip">Skip</button></div></div>`;
    }
    const n = L.checks.length, ok = L.checks.filter(c => c.ok).length, fl = L.checks.filter(c => c.flagged).length;
    if (n) html += `<p class="note">AI check this fight: ${ok} of ${n} boss moves predicted${fl ? `, and ${fl} more were a coin flip the Coach flagged` : ''}.${L.checks.filter(c => !c.ok && !c.flagged).slice(-2).map(c => ` Turn ${c.turn}: ${esc(c.mon)} used ${esc(c.actual)}, not ${esc(c.predicted)}.`).join('')}</p>`;
    return html;
  }
  // ---------------- the Coach's pick, checked by playing the battle out from here ----------------
  /** The planner picks by looking at each one-on-one; the check plays each of its best few actions out to the end of
   *  the battle, many times on the same dice (the boss AI with its real coin flips, the planner after that), and keeps
   *  the planner's pick unless another one clearly wins more. In the worker when there is one. */
  const liveSig = st => [st.turn, ...['p', 'a'].map(sd => st[sd].slots.join('.') + ':' + st[sd].team.map(m => (m.fainted ? 'x' : m.hp + (m.status || ''))).join(','))].join('|');
  function liveCheck(L, opts) {
    const st = L.st;
    if (L.doubles || st.over || !opts || opts.length < 2) return null;
    const sig = liveSig(st);
    if (L.playout && L.playout.sig === sig) return L.playout;
    if (L.playout && L.playout.ctl && L.playout.ctl.cancel) L.playout.ctl.cancel();
    const cands = SIM.candidateActions(st, 'p', { options: opts });
    if (cands.length < 2) { L.playout = null; return null; }
    const job = L.playout = { sig, turn: st.turn, state: 'running', frac: 0, res: null, pick: null, ctl: {}, cands };
    const plain = SIM.cloneState(st); plain.policies = null; plain.log = []; plain.events = [];
    const input = { st: plain, cands: cands.map(c => ({ type: c.type, id: c.id, z: !!c.z, to: c.to, key: c.key, label: c.label })) };
    const o = { rounds: [16, 16, 32], seed: 101 + st.turn };
    const onProgress = frac => { if (L.playout !== job) return; job.frac = frac || 0; paintCheck(false); };
    setTimeout(() => {
      if (L.playout !== job || S.live !== L) return;
      inWorker({ kind: 'live', input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, o) }, onProgress,
        () => SIM.checkActions(input.st, input.cands, Object.assign({}, o, { onProgress, stop: () => L.playout !== job || S.live !== L })), job.ctl)
        .then(res => {
          if (L.playout !== job || S.live !== L) return;
          job.res = res; job.state = 'done';
          const rec = (L.recs || [])[0], p = res.pick;
          if (p && rec && actKey(rec) !== p.key) {
            const a = p.type === 'switch' ? { type: 'switch', to: p.to } : { type: 'move', id: p.id, z: !!p.z };
            job.pick = a; job.from = rec;
            // you haven't picked anything else yet: the new pick becomes the answer to step 1
            if (L.acts && L.actsTurn === st.turn && actKey(L.acts.p[0]) === actKey(rec)) { L.acts.p[0] = a; L.prev = null; }
            L.recs = [a];
          }
          paintCheck(true);
        })
        .catch(e => { if (L.playout !== job) return; job.state = /stopped/.test(String(e && e.message)) ? 'stopped' : 'failed'; paintCheck(false); });
    }, 30);
    return job;
  }
  function paintCheck(done) {
    const L = S.live; if (!L) return;
    if (done && L.step === 'choose' && (L.wiz || 'you') === 'you') { renderReport(); return; }
    const el = document.getElementById('lv-check'); if (el) el.innerHTML = checkHTML(L);
  }
  /** What the check found, in a line: the pick's odds from here, and the others it tried. */
  function checkHTML(L) {
    const j = L.playout;
    if (!j || j.sig !== liveSig(L.st)) return '';
    if (j.state === 'running') return `<span class="muted">🎲 Playing the battle out from here to check this… ${Math.round(100 * j.frac)}%</span>`;
    if (j.state !== 'done' || !j.res || !j.res.list.length) return '';
    const res = j.res, pc = p => (p >= 0.995 ? '100%' : p > 0 && p < 0.01 ? '<1%' : Math.round(100 * p) + '%');
    const row = k => res.list.find(x => x.key === k);
    const top = row(res.pick.key) || res.list[0];
    const more = x => (x.expLosses < 0.05 ? 'no more losses' : `${x.expLosses.toFixed(1)} more fainted on average`);
    const was = j.from ? row(actKey(j.from)) : null;
    const s = was ? `Changed after playing the rest of the battle out ${top.n} times: with ${esc(top.label.replace(/^Use /, ''))} you win ${pc(top.pWin)} (${more(top)}); with ${esc(was.label.replace(/^Use /, ''))} only ${pc(was.pWin)}.`
      : `The rest of the battle, played out ${top.n} times from here: you win ${pc(top.pWin)} (${more(top)}).`;
    const others = res.list.filter(x => x !== top && (!j.from || x.key !== actKey(j.from))).slice(0, 3).map(x => `${esc(x.label.replace(/^Use /, ''))} ${pc(x.pWin)}`).join(' · ');
    return `🎲 ${s}${others ? ` <span class="muted">Others: ${others}.</span>` : ''}`;
  }
  // ---------------- the turn report: what happened, in taps or in words; the Coach re-plans from it ----------------
  const STATUS_OPTS = [['', 'OK'], ['par', 'PAR'], ['brn', 'BRN'], ['psn', 'PSN'], ['tox', 'TOX'], ['slp', 'SLP'], ['frz', 'FRB']];   // FRB: frostbite, Radical Red's freeze
  const shortName = n => String(n || '').replace(/ \(.*\)$/, '');
  /** The boss's likely move, why the AI likes it, and how close the next choice is (a tie is a coin flip in the engine). */
  /** What their move does to your Pokemon from the HP it has now: every damage roll, critical hits and their accuracy.
   *  "73–95% of Grookey's HP; a critical hit knocks it out (4%)". */
  function threatText(st, foe, a) {
    if (!a || a.type !== 'move' || st.size > 1) return '';
    const mv = E.mv(a.id), me = SIM.actives(st, 'p')[0];
    if (!mv || (mv.k === 'X' && !E.isMetronome(a.id)) || !me || me.fainted) return '';
    const att = SIM.specNow(foe), def = SIM.specNow(me);
    const d = E.damage(att, def, a.id, { weather: st.weather });
    if (!d || d.max <= 0) return '';
    const hp = me.hp, dist = E.damageDist(att, def, a.id, st.weather, Math.max(1, hp));
    const pKO = dist[Math.max(1, hp)];
    if (d.metronome) return `Metronome calls a random move: about ${Math.round(d.meanPct)}% of ${esc(shortName(me.name))}'s HP on average, up to ${Math.round(d.maxPct)}% or more (1 in 10)${pKO > 0.0005 ? `; it knocks it out ${fmtPct(pKO)} of the time` : ''}.`;
    const rng = `${Math.round(d.minPct)}–${Math.round(d.maxPct)}% of ${esc(shortName(me.name))}'s HP${me.hp < me.maxHp ? ` (it has ${Math.round(100 * hp / me.maxHp)}%)` : ''}`;
    let ko;
    if (pKO <= 0.0005) ko = 'it can’t knock it out';
    else if (d.max < hp) ko = `only a critical hit knocks it out (${fmtPct(pKO)})`;
    else if (d.min >= hp) ko = `knocks it out unless it misses (${fmtPct(pKO)})`;
    else ko = `knocks it out ${fmtPct(pKO)} of the time (high rolls and critical hits)`;
    return `${esc(mv.f)}: ${rng}; ${ko}.`;
  }
  const fmtPct = p => (p >= 0.995 ? '100%' : p < 0.01 ? (p < 0.001 ? '<0.1%' : (100 * p).toFixed(1) + '%') : Math.round(100 * p) + '%');
  /** How often the boss AI picks each action right now, from 24 tries with real dice (action key -> share). The engine
   *  flips coins: a sweeper it can save for later leaves half the time (by U-turn when it has one), a sleeping Pokemon
   *  switches half the time, equal scores are a coin flip. */
  function sampleBoss(st) {
    const tally = {}, n = 24, pivots = {};
    for (let i = 0; i < n; i++) {
      const a = st.policies.a.choose(st, 'a', SIM.mulberry32(7919 * (st.turn + 1) + i), true, true);
      const k = actKey(a);
      // moves tied for its top score share the try: the engine picks one of them at random
      const sc = a.type === 'move' && Array.isArray(a.scores) ? a.scores.filter(x => x && x.id) : [];
      const top = sc.length ? Math.max(...sc.map(x => x.score)) : null, tied = sc.filter(x => x.score === top);
      if (tied.length > 1 && tied.some(x => x.id === a.id)) for (const x of tied) { const kk = x.id === a.id ? k : actKey({ type: 'move', id: x.id }); tally[kk] = (tally[kk] || 0) + 1 / n / tied.length; }
      else tally[k] = (tally[k] || 0) + 1 / n;
      if (a.pivotTo != null) pivots[k] = a.pivotTo;   // who it U-turns (Volt Switches...) to when it picks that
    }
    S.live.predPivot = pivots;
    return tally;
  }
  function keyLabel(st, k) {
    const [kind, x] = k.split(':');
    if (kind === 's') return 'switch to ' + shortName((st.a.team[+x] || {}).name || '?');
    return (kind === 'z' ? 'Z-' : '') + ((E.mv(+x) || {}).f || '?');
  }
  /** Other picks the sampled odds give at least 15% (their key and share), most likely first. */
  function otherPicks(a) {
    const odds = S.live && !S.live.doubles ? S.live.predOdds : null;
    return odds ? Object.entries(odds).filter(([k, p]) => k !== actKey(a) && p >= 0.15).sort((x, y) => y[1] - x[1]) : [];
  }
  function predictionHTML(st, m, a) {
    const main = `<b>${esc(m.name)}: ${esc(actionLabel(st, 'a', a))}</b>`;
    const odds = otherPicks(a).slice(0, 2).map(([k, p]) => `, or <b>${esc(keyLabel(st, k))}</b> about ${Math.round(100 * p)}% of the time`).join('');
    const sc = a && a.scores ? Object.values(a.scores).filter(x => x && x.id).sort((x, y) => y.score - x.score) : [];
    if (!a || a.type !== 'move' || sc.length < 2) return main + odds;
    if (odds) {
      const top = sc.find(x => x.id === a.id) || sc[0];
      const why = (top.why || []).map(w => w.replace(/^[+-]\d+\s*/, '')).filter(Boolean).join(', ');
      return main + (why ? ` <span class="muted">(${esc(why)})</span>` : '') + odds + ' <span class="muted">(the engine flips a coin here)</span>';
    }
    const top = sc.find(x => x.id === a.id) || sc[0], next = sc.find(x => x.id !== top.id);
    const why = (top.why || []).map(w => w.replace(/^[+-]\d+\s*/, '')).filter(Boolean).join(', ');
    let s = main + (why ? ` <span class="muted">(${esc(why)})</span>` : '');
    if (next && next.score === top.score) s += `, or <b>${esc(E.mv(next.id).f)}</b>: a coin flip`;
    else if (next && top.score - next.score <= 3) s += `, maybe <b>${esc(E.mv(next.id).f)}</b>`;
    return s;
  }
  function lvActsInit(L) {
    if (L.acts && L.actsTurn === L.st.turn) return;
    L.acts = { p: (L.recs || []).slice(), a: (L.pred || []).map(a => (a ? { type: a.type, id: a.id, to: a.to, z: !!a.z, target: a.target, pivotTo: a.pivotTo } : null)) };
    L.actsTurn = L.st.turn; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {}; L.prev = null; L.wiz = 'you';
  }
  /** The turn as entered, played out with average rolls: the report starts from this (HP, status, who is out). */
  function lvPreview() {
    const L = S.live, st = L.st;
    const nx = SIM.cloneState(st);
    nx.opts.record = true;
    // who came in after a U-turn, Volt Switch, Baton Pass, Teleport (or a Roar or Dragon Tail): what you said, else the
    // AI's own pick for the boss and the Coach's for you
    const pin = L.pivotIn || {};
    const said = (s2, side, slot) => { const k = side + ':' + (slot || 0); return k in pin && !s2[side].team[pin[k]].fainted && !s2[side].slots.includes(pin[k]) ? pin[k] : null; };
    const fixed = (acts, base) => ({ chooseAll: () => acts, choose: (s2, side, rng, e, pk, slot) => acts[SIM.actives(s2, side).findIndex(x => x.slot === slot)] || acts[0],
      replace: (s2, side, rng, why, slot) => {
        if (why === 'pivot') {
          const k = said(s2, side, slot);
          if (k != null) return k;
          const a = acts[0];
          const to = a && (a.pivotTo != null ? a.pivotTo : (L.predPivot || {})[actKey(a)]);
          if (side === 'a' && to != null && !s2.a.team[to].fainted && !s2.a.slots.includes(to)) return to;
        }
        return base.replace(s2, side, rng, why, slot);
      },
      forced: (s2, side, slot) => said(s2, side, slot) });
    nx.policies = { p: fixed(L.acts.p, st.policies.p), a: fixed(L.acts.a, st.policies.a) };
    const before = nx.log.length;
    SIM.playTurn(nx, SIM.expectedDice());
    L.prev = { nx, lines: nx.log.slice(before) };
  }
  /** Who the boss AI would send in for a fallen Pokémon (several when it's a coin flip), and who the Coach would send for you. */
  function aiChoicesAfter(nx, orig, k) { const probe = SIM.cloneState(nx); probe.a.slots[k] = orig; return SIM.AI.switchChoices(probe, 'a'); }
  function coachReplace(nx, orig, k) { const probe = SIM.cloneState(nx); probe.p.slots[k] = orig; return S.live.st.policies.p.replace(probe, 'p', SIM.expectedDice(), 'faint', k); }
  /** This turn's pivots in the preview (U-turn, Volt Switch, Flip Turn, Parting Shot, Baton Pass, Teleport, Shed Tail,
   *  Chilly Reception, and Roar or Dragon Tail dragging one in): side, slot, who came in and why. */
  function turnPivots(nx) {
    return nx.events.filter(e => e.turn === nx.turn && e.type === 'switch' && (e.why === 'pivot' || e.why === 'forced out'))
      .map(e => ({ side: e.side, slot: e.slot || 0, to: nx[e.side].team.findIndex(m => m.key === e.to), why: e.why })).filter(p => p.to >= 0);
  }
  /** Who is in each slot once the turn is over: the last one a pivot brought in, else the one that took the turn's hits. */
  function finalAt(side, nx) {
    const f = fieldedAt(side);
    for (const p of turnPivots(nx)) if (p.side === side) f[p.slot] = p.to;
    return f;
  }
  /** Which Pokemon took this turn's hits in each slot: the one that switched in, else the one that started. */
  function fieldedAt(side) {
    const L = S.live, st = L.st;
    return st[side].slots.map((orig, k) => { const a = (L.acts[side] || [])[k]; return a && a.type === 'switch' && st[side].team[a.to] ? a.to : orig; });
  }
  /** Marks for their choices: the AI's pick, and moves within 3 points of it ("maybe"), or tied with it ("coin flip"). */
  function predMarks(k) {
    const a = (S.live.pred || [])[k], marks = {};
    if (!a) return marks;
    if (a.type === 'switch') { marks['s:' + a.to] = 'likely'; for (const [key, p] of otherPicks(a)) marks[key] = `${Math.round(100 * p)}%`; return marks; }
    const sc = a.scores ? Object.values(a.scores).filter(x => x && x.id).sort((x, y) => y.score - x.score) : [];
    const top = sc.find(x => x.id === a.id) || sc[0];
    const tied = top ? sc.filter(x => x.id !== a.id && x.score === top.score) : [];
    marks['m:' + a.id] = tied.length ? 'coin flip' : 'likely';
    for (const x of sc) if (x.id !== a.id && top && top.score - x.score <= 3) marks['m:' + x.id] = x.score === top.score ? 'coin flip' : 'maybe';
    for (const [key, p] of otherPicks(a)) marks[key] = `${Math.round(100 * p)}%`;
    return marks;
  }
  function actKey(a) { return !a ? '' : a.type === 'switch' ? 's:' + a.to : (a.z ? 'z:' : 'm:') + a.id; }
  /** What a Pokemon did this turn, as buttons: its moves, then a switch to one of its team. */
  function actButtonsHTML(st, side, m, k, chosen, marks, extra) {
    const cur = actKey(chosen);
    extra = extra || {};
    const moves = side === 'p' || SIM.lockInfo(m) ? SIM.usable(m, st) : m.moves;
    const mvBtn = (v, mv, label) => `<button class="mvbtn${extra.pick === v ? ' pick' : ''}" data-act="${side}:${k}:${v}" aria-pressed="${cur === v}" style="--t:${TYPE_COLORS[mv.t] || '#888888'}"><span class="mvn">${esc(label)}</span><span class="mvm">${esc(mv.t)} · ${mv.k === 'X' ? 'status' : (mv.p > 1 ? mv.p : '—')}${extra.meta && extra.meta(v) ? ' · ' + esc(extra.meta(v)) : ''}</span>${marks[v] ? `<span class="cp">${esc(marks[v])}</span>` : ''}</button>`;
    let h = `<div class="cmd-moves">${moves.map(id => { const mv = E.mv(id); return mv ? mvBtn('m:' + id, mv, mv.f) : ''; }).join('')}`;
    if (side === 'p') h += moves.filter(id => SIM.zKind(st, m, id) === 'type').map(id => mvBtn('z:' + id, E.mv(id), 'Z-' + E.mv(id).f)).join('');
    h += '</div>';
    const bench = SIM.canSwitch(st, m) ? st[side].team.map((x, i) => i).filter(i => !st[side].team[i].fainted && !st[side].slots.includes(i)) : [];
    const held = lockNote(st, m);
    if (held) h += `<p class="small lock-note" style="margin:0">🔒 ${held}</p>`;
    if (bench.length) h += `<div class="rp-swrow"><span class="small muted">${side === 'a' ? 'Or they switched to' : 'Or you switched to'}</span><div class="chips">${bench.map(i => {
      const v = 's:' + i, x = st[side].team[i];
      return `<button class="chipbtn" data-act="${side}:${k}:${v}" aria-pressed="${cur === v}">${icon(x.spec.s)}${esc(shortName(x.name))}${marks[v] ? ` <span class="tag">${esc(marks[v])}</span>` : extra.meta && extra.meta(v) ? ` <span class="small muted">${esc(extra.meta(v))}</span>` : ''}</button>`;
    }).join('')}</div></div>`;
    return h;
  }
  const riskText = r => (r == null ? '' : r <= 1e-9 ? 'safe' : r >= 0.995 ? 'loses' : fmtRisk(r) + ' risk');
  const turnsWord = n => `${n} more turn${n === 1 ? '' : 's'}`;
  /** Why a Pokemon can't choose freely this turn (locked into a move, charging, bound or trapped), or ''. */
  function lockNote(st, m) {
    if (!m || m.fainted) return '';
    const L = SIM.lockInfo(m), name = esc(shortName(m.name)), mv = L && L.move ? esc((E.mv(L.move) || {}).f || '') : '';
    if (L) {
      if (L.kind === 'rollout') return `${name} is locked into ${mv}: this is hit ${L.hit + 1} of 5, twice as strong as the last. It can't switch or use another move until it misses or lands the fifth hit.`;
      if (L.kind === 'rampage') return `${name} is locked into ${mv} (${turnsWord(L.left)}); then it becomes confused. No switching meanwhile.`;
      if (L.kind === 'uproar') return `${name} is locked into Uproar (${turnsWord(L.left)}). Nobody can fall asleep meanwhile.`;
      if (L.kind === 'bide') return `${name} is storing energy with Bide; it hits back with twice the damage it takes.`;
      if (L.kind === 'charging') return `${name} is charging ${mv}: it lets it loose this turn and can't switch.`;
      if (L.kind === 'recharge') return `${name} must recharge this turn.`;
    }
    if (SIM.canSwitch(st, m)) return '';
    if (m.bound) return `${name} is caught in ${esc(m.bound.name)} (${turnsWord(m.bound.left)}): it can't switch out and loses 1/${m.bound.frac} of its HP each turn.`;
    if (m.trappedBy) return `${name} is trapped and can't switch out while the one that trapped it stays in.`;
    const t = SIM.actives(st, m.side === 'p' ? 'a' : 'p').find(f => ['Shadow Tag', 'Arena Trap', 'Magnet Pull'].includes(f.ability));
    return t ? `${esc(shortName(t.name))}'s ${esc(t.ability)} keeps ${name} from switching out.` : `${name} can't switch out.`;
  }
  /** A warning for a move that would lock this Pokemon in (Rollout, Outrage, Uproar, Bide), or ''. */
  function lockWarn(m, id) {
    const mv = E.mv(id), name = esc(shortName(m.name));
    if (!mv) return '';
    if (mv.e === 117) return `${esc(mv.f)} locks ${name} in: up to five hits, each twice as strong as the one before. No switching and no other move until it misses or the fifth hit lands.`;
    if (mv.e === 27) return `${esc(mv.f)} locks ${name} in for 2–3 turns, then it becomes confused. No switching meanwhile.`;
    if (mv.e === 159) return `Uproar locks ${name} in for 2–5 turns.`;
    if (mv.e === 26) return `Bide locks ${name} in for three turns.`;
    return '';
  }
  /** Singles: one question at a time. 1. what you did (the Coach's pick first), 2. what they did, 3. HP after the turn. */
  function renderReport() {
    const L = S.live, box = $('#lv-report');
    if (!L || !box || !L.acts) return;
    if (L.doubles) return renderReportAll();
    const st = L.st;
    if (!L.prev) lvPreview();
    const nx = L.prev.nx;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    if (!me || !foe) return renderReportAll();
    const step = L.wiz || 'you';
    const STEPS = [['you', 'Your move'], ['them', 'Their move'], ['hp', 'What happened']];
    const bar = `<div class="wiz-steps" role="tablist">${STEPS.map(([k, l], i) => `<button class="wiz-step${k === step ? ' on' : ''}" role="tab" aria-selected="${k === step}" data-wiz="${k}"><span class="n">${i + 1}</span>${l}</button>`).join('')}</div>`;
    let body = '';
    if (step === 'you') {
      const opts = L.opts || [], rec = (L.recs || [])[0];
      const riskOf = v => { const [kind, x] = v.split(':'); const o = opts.find(q => (kind === 's' ? q.type === 'switch' && q.to === +x : q.type !== 'switch' && q.id === +x && !!q.z === (kind === 'z'))); return o ? riskText(o.risk) : ''; };
      const recKey = actKey(rec);
      const recOpt = opts.find(q => actKey(q.type === 'switch' ? { type: 'switch', to: q.to } : { type: 'move', id: q.id, z: !!q.z }) === recKey) || opts[0];
      body = `<div class="wiz-q">What did you do with <b>${esc(shortName(me.name))}</b>?</div>
        ${rec ? `<p class="small wiz-tip">Coach: <b>${esc(actionLabel(st, 'p', rec))}</b>${recOpt ? ' ' + riskBadge(recOpt.risk) : ''}</p>` : ''}
        ${L.playout && L.playout.sig === liveSig(st) ? `<p class="small" id="lv-check" style="margin:0">${checkHTML(L)}</p>` : ''}
        ${rec && rec.type === 'move' && !SIM.lockInfo(me) && lockWarn(me, rec.id) ? `<p class="small lock-note" style="margin:0">⚠ ${lockWarn(me, rec.id)}</p>` : ''}
        ${actButtonsHTML(st, 'p', me, 0, L.acts.p[0], recKey ? { [recKey]: 'Coach pick' } : {}, { pick: recKey, meta: riskOf })}
        <p class="small muted" style="margin:0">${esc(shortName(foe.name))} will most likely use ${predictionHTML(st, foe, (L.pred || [])[0]).replace(/^<b>[^:]*: /, '<b>')}.</p>
        ${threatText(st, foe, (L.pred || [])[0]) ? `<p class="small" style="margin:0">💥 ${threatText(st, foe, (L.pred || [])[0])}</p>` : ''}
        ${lockNote(st, foe) ? `<p class="small lock-note" style="margin:0">🔒 ${lockNote(st, foe)}</p>` : ''}
        ${orderHint(st, me, foe, L.acts.p[0], L.acts.a[0])}`;
    } else if (step === 'them') {
      body = `<div class="wiz-q">What did <b>${esc(shortName(foe.name))}</b> do?</div>
        ${actButtonsHTML(st, 'a', foe, 0, L.acts.a[0], predMarks(0))}
        <details class="rp-words" ${L.wordsOpen ? 'open' : ''} hidden><summary>Or tell the Coach in your own words</summary>
          <textarea id="lv-words" rows="2" placeholder="e.g. Water Gun, Snubbull switched to Squirtle, it's at about half, I'm at 70%">${esc(L.words || '')}</textarea>
          <div class="row"><button class="btn small" id="lv-parse">Fill it in</button><span class="note" id="lv-parse-out" aria-live="polite">${esc(L.wordsNote || '')}</span></div></details>`;
    } else {
      body = `<div class="wiz-q">What happened?</div>
        ${timelineHTML(st, nx)}
        <div class="lbl" style="margin-top:6px">HP after the turn</div>
        <p class="small muted" style="margin:0">The bars show what the Coach worked out from the above. Move one only if your game shows something else.</p>
        ${reportRows(nx)}
        <button class="btn primary wiz-go" id="lv-next">Next turn</button>`;
    }
    box.innerHTML = bar + body;
    wireReport();
  }
  // ---------------- what happened, in the game's order: who moved first, and how each move went ----------------
  const OUTCOME_LABEL = { hit: 'Hit', crit: 'Critical hit', miss: 'Missed', par: 'Fully paralyzed', slp: 'Fast asleep', frz: 'Frozen solid',
    conf: 'Hurt itself in confusion', flinch: 'Flinched', recharge: 'Had to recharge' };
  const CANT = ['par', 'slp', 'conf', 'flinch', 'recharge'];   // (frostbite, Radical Red's freeze, doesn't stop a Pokemon moving)
  /** The turn as the simulator played it: who acted in which order, and how each one's move went. */
  function turnOutcomes(nx) {
    const order = [], o = {};
    const rank = x => (x === 'hit' ? 0 : x === 'crit' ? 1 : x === 'miss' ? 2 : 3);   // can't-move beats a miss beats a crit
    for (const e of nx.events) {
      if (e.type !== 'outcome' || e.turn !== nx.turn) continue;
      if (!order.includes(e.side)) order.push(e.side);
      if (!o[e.side] || rank(e.o) > rank(o[e.side])) o[e.side] = e.o;
    }
    return { order, o };
  }
  /** Who should move first with these two moves, and why (priority, or Speed). */
  function firstMover(st, me, foe, pa, aa) {
    if (!pa || !aa || pa.type !== 'move' || aa.type !== 'move') return null;
    const pp = SIM.priorityOf(st, me, pa.id), pf = SIM.priorityOf(st, foe, aa.id);
    const sp = SIM.speed(st, me), sf = SIM.speed(st, foe);
    if (pp !== pf) return { side: pp > pf ? 'p' : 'a', why: 'priority', sp, sf };
    if (sp === sf) return { side: null, why: 'tie', sp, sf };
    return { side: (st.trickRoom ? sp < sf : sp > sf) ? 'p' : 'a', why: st.trickRoom ? 'trick room' : 'speed', sp, sf };
  }
  function speedLine(F, me, foe) {
    if (F.why === 'priority') return `${esc(shortName((F.side === 'p' ? me : foe).name))}’s move has priority.`;
    const tail = me.spec.exact ? '' : me.speRaw ? ', from who moved first earlier' : me.spec.iv ? ', estimated from an earlier battle'
      : ' (Minimal Grinding: perfect IVs, so this is exact)';
    return `Speed: their ${esc(shortName(foe.name))} ${F.sf}, yours ${F.sp}${tail}${F.why === 'trick room' ? '. Trick Room: the slower one moves first' : ''}.`;
  }
  /** Step 1: who moves first if you attack (switches always go first). */
  function orderHint(st, me, foe, pa, aa) {
    const myMove = pa && pa.type === 'move' ? pa : { type: 'move', id: (SIM.usable(me, st) || [])[0] };
    if (!myMove.id || !aa || aa.type !== 'move') return '';
    const F = firstMover(st, me, foe, myMove, aa);
    if (!F) return '';
    const you = pa && pa.type === 'move' ? 'You' : 'If you attack, you';
    const head = F.side === null ? 'Speed tie: either of you can move first.' : F.side === 'p' ? `${you} should move first.` : `${esc(shortName(foe.name))} should move first.`;
    return `<p class="small muted" style="margin:0">⚡ ${head} ${F.side === null ? '' : speedLine(F, me, foe)}</p>`;
  }
  /** What could have happened to this move: it moved (hit, crit, missed), or it couldn't (status, confusion, flinch). */
  function outcomeChoices(st, sd, m, a, foe, foeAct, foeFirst) {
    if (m.recharge) return ['recharge'];
    const mv = E.mv(a.id) || {};
    const atFoe = mv.k !== 'X' || [0, 8, 32].includes(mv.tg || 0);
    const out = ['hit'];
    if (mv.k !== 'X') out.push('crit');
    if (atFoe && mv.a > 0 && m.ability !== 'No Guard' && (!foe || foe.ability !== 'No Guard')) out.push('miss');
    const can = new Set();
    if (m.status === 'slp') can.add('slp');
    if (m.status === 'par') can.add('par');
    if (m.confused) can.add('conf');
    if (foeFirst && foeAct && foeAct.type === 'move' && foe) {
      for (const k of SIM.mayCause(foe, foeAct.id)) if (['par', 'slp', 'conf', 'flinch'].includes(k)) can.add(k);
      if (m.ability === 'Inner Focus') can.delete('flinch');
    }
    return out.concat(['slp', 'par', 'conf', 'flinch'].filter(k => can.has(k)));
  }
  function timelineHTML(st, nx) {
    const L = S.live;
    const acts = { p: L.acts.p[0], a: L.acts.a[0] };
    const who = { p: SIM.actives(st, 'p')[0], a: SIM.actives(st, 'a')[0] };
    const T = turnOutcomes(nx);
    const movers = ['p', 'a'].filter(sd => acts[sd] && acts[sd].type === 'move' && who[sd]);
    const order = T.order.filter(sd => movers.includes(sd)).concat(movers.filter(sd => !T.order.includes(sd)));
    let h = '';
    for (const sd of ['p', 'a']) if (acts[sd] && acts[sd].type === 'switch' && who[sd]) {
      const to = st[sd].team[acts[sd].to];
      h += `<div class="tl-row"><span class="tl-n">⇄</span>${icon(to.spec.s)}<span>${sd === 'p' ? 'You' : 'They'} switched to <b>${esc(shortName(to.name))}</b> (switches go first)</span></div>`;
    }
    if (movers.length === 2) {
      const F = firstMover(st, who.p, who.a, acts.p, acts.a);
      h += `<div class="tl-q"><span class="small">Who moved first?</span><div class="chips">${['a', 'p'].map(sd => `<button class="chipbtn" data-first="${sd}" aria-pressed="${order[0] === sd}">${icon(who[sd].spec.s)}${esc(shortName(who[sd].name))} <span class="small muted">${sd === 'a' ? 'theirs' : 'yours'}</span></button>`).join('')}</div>
        ${F ? `<span class="note">${F.side === null ? 'A speed tie: either can go first.' : speedLine(F, who.p, who.a)}</span>` : ''}</div>`;
    }
    order.forEach((sd, n) => {
      const m = who[sd], a = acts[sd], mv = E.mv(a.id) || { f: '?' };
      const o = T.o[sd];
      const fsd = sd === 'p' ? 'a' : 'p';
      const foeFirst = order.indexOf(fsd) >= 0 && order.indexOf(fsd) < n;
      const choices = outcomeChoices(st, sd, m, a, who[fsd], acts[fsd], foeFirst);
      const label = k => (k === 'hit' && mv.k === 'X' ? 'It worked' : OUTCOME_LABEL[k]);
      const sleepy = m.status === 'slp' ? 'Hit, Missed or Critical hit means it woke up.' : '';
      h += `<div class="tl-row"><span class="tl-n">${n + 1}</span>${icon(m.spec.s)}<span>${sd === 'a' ? 'Their' : 'Your'} <b>${esc(shortName(m.name))}</b> used <b>${esc(mv.f)}</b></span></div>`;
      h += o
        ? `<div class="chips tl-out">${choices.map(k => `<button class="chipbtn${CANT.includes(k) ? ' cant' : ''}" data-out="${sd}:${k}" aria-pressed="${k === o}">${esc(label(k))}</button>`).join('')}</div>${sleepy ? `<p class="note" style="margin:0 0 0 30px">${sleepy}</p>` : ''}`
        : `<div class="tl-out small muted">Fainted before it could move. <button class="btn small ghost" data-moved="${sd}">No, it moved</button></div>`;
    });
    return h ? `<div class="tl">${h}</div>` : '';
  }
  /** HP and status rows for whoever is on the field after the turn, and who came in for a fallen one. */
  function reportRows(nx) {
    const L = S.live, st = L.st;
    const pctNow = (side, i) => { const k = side + ':' + i; return k in L.hpEdits ? L.hpEdits[k] : pctExact(nx[side].team[i]); };
    const stNow = (side, i) => { const k = side + ':' + i; return k in L.statEdits ? L.statEdits[k] : (nx[side].team[i].status || ''); };
    const cnfNow = (side, i) => { const k = side + ':' + i; return k in (L.cnfEdits || {}) ? L.cnfEdits[k] : !!nx[side].team[i].confused; };
    // could it have been confused this turn? (their move can confuse)
    const confusable = side => { const os = side === 'p' ? 'a' : 'p', o = (L.acts[os] || [])[0], u = SIM.actives(st, os)[0]; return !!(o && o.type === 'move' && u && SIM.mayCause(u, o.id).has('conf')); };
    const hpRow = (side, i) => {
      const m = nx[side].team[i], nm = esc(shortName(m.name)), pct = pctNow(side, i);
      const val = side === 'p' ? Math.round(m.maxHp * pct / 100) : Math.round(pct);
      const max = side === 'p' ? m.maxHp : 100;
      const out = side === 'p' ? (val ? `${val}/${m.maxHp}` : 'fainted') : (val ? val + '%' : 'fainted');
      const cnf = cnfNow(side, i) || confusable(side);
      return `<div class="rp-mon">${icon(m.spec.s)}<div class="rp-name"><b>${nm}</b> <span class="muted small">${side === 'a' ? 'theirs' : 'yours'}</span></div>
        <div class="rp-st">${cnf ? `<button class="rp-cnf" data-cnf="${side}:${i}" aria-pressed="${cnfNow(side, i)}" aria-label="${nm}: confused">Confused</button>` : ''}<select class="inline" data-stat="${side}:${i}" aria-label="${nm}: status">${STATUS_OPTS.map(([k, l]) => `<option value="${k}" ${stNow(side, i) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="rp-hp"><button class="rp-nudge" data-nudge="${side}:${i}:-1" aria-label="${nm}: less HP">−</button><input type="range" min="0" max="${max}" step="1" value="${val}" data-hp="${side}:${i}" data-max="${max}" aria-label="${nm}: HP left${side === 'a' ? ', percent' : ''}"><button class="rp-nudge" data-nudge="${side}:${i}:1" aria-label="${nm}: more HP">+</button><output data-hpo="${side}:${i}">${out}</output></div></div>`;
    };
    const pivotRows = () => turnPivots(nx).map(p => {
      const key = p.side + ':' + p.slot, from = fieldedAt(p.side)[p.slot], fm = st[p.side].team[from];
      const cands = st[p.side].team.map((m, i) => i).filter(i => i !== from && !st[p.side].slots.includes(i) && !st[p.side].team[i].fainted);
      if (!fm || !cands.length) return '';
      if (!(key in (L.pivotDefault || {}))) (L.pivotDefault = L.pivotDefault || {})[key] = p.to;   // what the AI (or the Coach) would bring in
      const dflt = L.pivotDefault[key];
      const a = (L.acts[p.side] || [])[0];
      const how = p.why === 'forced out' ? 'was forced out' : `used ${esc(a && E.mv(a.id) ? E.mv(a.id).f : 'its move')} and went back`;
      const tagFor = i => (i === dflt ? (p.side === 'a' ? (p.why === 'forced out' ? 'random' : 'AI pick') : 'Coach pick') : '');
      return `<div class="rp-out"><div class="lbl">${p.side === 'a' ? 'Their' : 'Your'} ${esc(shortName(fm.name))} ${how}. Who came in?</div>
        <div class="chips">${cands.map(i => { const m = st[p.side].team[i]; return `<button class="chipbtn" data-pivotin="${key}:${i}" aria-pressed="${i === p.to}">${icon(m.spec.s)}${esc(shortName(m.name))}${tagFor(i) ? ` <span class="tag">${tagFor(i)}</span>` : ''}</button>`; }).join('')}</div></div>`;
    }).join('');
    const sendRows = side => finalAt(side, nx).map((cur, k) => {
      if (cur == null || !st[side].team[cur] || pctNow(side, cur) > 0) return '';
      const taken = new Set(fieldedAt(side).concat(finalAt(side, nx)));
      const cands = nx[side].team.map((m, i) => i).filter(i => !taken.has(i) && !st[side].slots.includes(i) && !nx[side].team[i].fainted && pctNow(side, i) > 0);
      if (!cands.length) return '';
      const key = side + ':' + k;
      const picks = side === 'a' ? aiChoicesAfter(nx, cur, k) : [coachReplace(nx, cur, k)];
      const chosen = key in L.sendout ? L.sendout[key] : (nx[side].slots[k] !== cur && cands.includes(nx[side].slots[k]) ? nx[side].slots[k] : picks[0]);
      return `<div class="rp-out"><div class="lbl">${esc(shortName(st[side].team[cur].name))} fainted. Who did ${side === 'a' ? 'they' : 'you'} send out?</div>
        <div class="chips">${cands.map(i => {
          const m = nx[side].team[i];
          const tag = side === 'a' ? (picks.length > 1 && picks.includes(i) ? 'coin flip' : picks[0] === i ? 'AI pick' : '') : (picks[0] === i ? 'Coach pick' : '');
          return `<button class="chipbtn" data-sendout="${key}:${i}" aria-pressed="${i === chosen}">${icon(m.spec.s)}${esc(shortName(m.name))}${tag ? ` <span class="tag">${tag}</span>` : ''}</button>`;
        }).join('')}</div>${side === 'a' && picks.length > 1 ? '<p class="note" style="margin:0">The engine flips a coin between equally good switch-ins, so either can come.</p>' : ''}</div>`;
    }).join('');
    const rows = side => [...new Set(fieldedAt(side).concat(finalAt(side, nx)))].filter(i => i != null && st[side].team[i]).map(i => hpRow(side, i)).join('');
    return pivotRows() + rows('a') + rows('p') + sendRows('a') + sendRows('p');
  }
  /** Doubles (and anything unusual): every question on one card. */
  function renderReportAll() {
    const L = S.live, box = $('#lv-report');
    if (!L || !box || !L.acts) return;
    const st = L.st;
    if (!L.prev) lvPreview();
    const nx = L.prev.nx;
    const singles = !L.doubles;
    const mine = SIM.actives(st, 'p'), theirs = SIM.actives(st, 'a');
    const they = singles
      ? theirs.map((m, k) => `<div class="rp-side"><div class="rp-q">${icon(m.spec.s)}<span>What did <b>${esc(shortName(m.name))}</b> do?</span></div>${actButtonsHTML(st, 'a', m, k, L.acts.a[k], predMarks(k))}</div>`).join('')
      : `<div class="rp-acts"><div><div class="small muted">You used</div>${mine.map((m, k) => actionSelect(st, 'p', m.slot, L.acts.p[k], 'lvp' + m.slot)).join('')}</div>
          <div><div class="small muted">They used</div>${theirs.map((m, k) => actionSelect(st, 'a', m.slot, L.acts.a[k], 'lva' + m.slot)).join('')}</div></div>`;
    const youDid = singles && L.acts.p[0] ? `<p class="small" style="margin:0">You: <b>${esc(actionLabel(st, 'p', L.acts.p[0]))}</b> <span class="muted">(tap a move or a switch above to change it)</span></p>` : '';
    box.innerHTML = `<div class="lbl">What happened this turn?</div>${they}${youDid}
      <div class="lbl">After the turn: set the HP to match your game</div>
      ${reportRows(nx)}
      ${singles ? `<details class="rp-words" ${L.wordsOpen ? 'open' : ''} hidden><summary>Or tell the Coach in your own words</summary>
        <textarea id="lv-words" rows="2" placeholder="e.g. Water Gun, Snubbull switched to Squirtle, it's at about half, I'm at 70%">${esc(L.words || '')}</textarea>
        <div class="row"><button class="btn small" id="lv-parse">Fill it in</button><span class="note" id="lv-parse-out" aria-live="polite">${esc(L.wordsNote || '')}</span></div></details>` : ''}
      <div class="row"><button class="btn primary" id="lv-next">Next turn</button><span class="note">The Coach plays it out, matches your numbers and gives you the next move.</span></div>`;
    wireReport();
    const mk = actKey(L.acts.p[0]);
    main.querySelectorAll('[data-mvpick]').forEach(o => o.setAttribute('aria-pressed', o.dataset.mvpick === mk ? 'true' : 'false'));
  }
  function wireReport() {
    const L = S.live, box = $('#lv-report'); if (!L || !box) return;
    const st = L.st;
    const reset = () => { L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {}; renderReport(); };
    // singles: tap what each side did
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      const [side, k, kind, x] = b.dataset.act.split(':');
      const foe = side === 'p' ? 'a' : 'p';
      L.acts[side][+k] = kind === 's' ? { type: 'switch', to: +x, why: 'switch' } : { type: 'move', id: +x, z: kind === 'z', target: { side: foe, slot: (SIM.actives(st, foe)[0] || { slot: 0 }).slot } };
      if (!L.doubles) L.wiz = side === 'p' ? 'them' : 'hp';   // on to the next question
      reset();
    });
    box.querySelectorAll('[data-wiz]').forEach(b => b.onclick = () => { L.wiz = b.dataset.wiz; renderReport(); });
    // what happened: who moved first, and how each move went; the turn is played again that way
    box.querySelectorAll('[data-first]').forEach(b => b.onclick = () => {
      const sd = b.dataset.first, a = L.acts[sd][0], o = L.acts[sd === 'p' ? 'a' : 'p'][0];
      if (!a || b.getAttribute('aria-pressed') === 'true') return;
      a.first = true; if (o) o.first = false;
      reset();
    });
    box.querySelectorAll('[data-out]').forEach(b => b.onclick = () => {
      const [sd, k] = b.dataset.out.split(':'), a = L.acts[sd][0];
      if (!a || b.getAttribute('aria-pressed') === 'true') return;
      a.outcome = k;
      reset();
    });
    box.querySelectorAll('[data-moved]').forEach(b => b.onclick = () => {
      // it didn't faint before its move: the hit before it left it standing
      const sd = b.dataset.moved, o = L.acts[sd === 'p' ? 'a' : 'p'][0];
      if (o && o.type === 'move') { o.noKO = true; o.ko = false; }
      reset();
    });
    // doubles: the selects
    const readActs = () => {
      L.acts.p = SIM.actives(st, 'p').map(m => readAction(st, 'p', m.slot, 'lvp' + m.slot));
      L.acts.a = SIM.actives(st, 'a').map(m => readAction(st, 'a', m.slot, 'lva' + m.slot));
    };
    box.querySelectorAll('select[id^="lvp"], select[id^="lva"]').forEach(sel => sel.addEventListener('change', () => { readActs(); reset(); }));
    box.querySelectorAll('select[data-hastarget="1"]').forEach(sel => {
      const tg = $('#' + sel.id + '-t');
      const sync = () => { if (tg) tg.hidden = sel.value.startsWith('s:'); };
      sel.addEventListener('change', sync); sync();
    });
    const setHp = (inp, v) => {
      const key = inp.dataset.hp, max = +inp.dataset.max, side = key[0];
      v = Math.max(0, Math.min(max, Math.round(v)));
      inp.value = v;
      const out = box.querySelector(`[data-hpo="${key}"]`);
      const m = L.prev.nx[side].team[+key.split(':')[1]];
      if (out) out.textContent = v ? (side === 'p' ? `${v}/${m.maxHp}` : v + '%') : 'fainted';
      const before = key in L.hpEdits ? L.hpEdits[key] : pctExact(m);
      L.hpEdits[key] = side === 'p' ? 100 * v / m.maxHp : v;
      if ((L.hpEdits[key] === 0) !== (before === 0)) {
        // fainting (or not) changes who comes in, and who got to move: play the turn again with the knock-out as it was
        const o = !L.doubles && L.acts[side === 'p' ? 'a' : 'p'][0];
        if (o && o.type === 'move' && E.mv(o.id) && E.mv(o.id).k !== 'X' && +key.split(':')[1] === fieldedAt(side)[0]) {
          o.ko = L.hpEdits[key] === 0; o.noKO = !o.ko; L.prev = null;
        }
        renderReport();
      }
    };
    box.querySelectorAll('input[type=range][data-hp]').forEach(inp => {
      inp.addEventListener('input', () => { const out = box.querySelector(`[data-hpo="${inp.dataset.hp}"]`); const side = inp.dataset.hp[0]; if (out) out.textContent = +inp.value ? (side === 'p' ? `${inp.value}/${inp.dataset.max}` : inp.value + '%') : 'fainted'; });
      inp.addEventListener('change', () => setHp(inp, +inp.value));
    });
    box.querySelectorAll('[data-nudge]').forEach(b => b.onclick = () => {
      const [side, i, d] = b.dataset.nudge.split(':');
      const inp = box.querySelector(`input[data-hp="${side}:${i}"]`); if (inp) setHp(inp, +inp.value + +d);
    });
    box.querySelectorAll('[data-stat]').forEach(sel => sel.onchange = () => { L.statEdits[sel.dataset.stat] = sel.value; });
    box.querySelectorAll('[data-cnf]').forEach(b => b.onclick = () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      (L.cnfEdits = L.cnfEdits || {})[b.dataset.cnf] = on; b.setAttribute('aria-pressed', String(on));
    });
    box.querySelectorAll('[data-sendout]').forEach(b => b.onclick = () => { const [side, k, i] = b.dataset.sendout.split(':'); L.sendout[side + ':' + k] = +i; renderReport(); });
    box.querySelectorAll('[data-pivotin]').forEach(b => b.onclick = () => {
      const [side, k, i] = b.dataset.pivotin.split(':');
      (L.pivotIn = L.pivotIn || {})[side + ':' + k] = +i;
      L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {};   // play the turn again with that one coming in
      renderReport();
    });
    const words = box.querySelector('.rp-words');
    if (words) {
      words.addEventListener('toggle', () => { L.wordsOpen = words.open; });
      claudeSample().then(s => { if (s && words.isConnected) words.hidden = false; });   // only where this page can ask Claude
    }
    const ta = $('#lv-words'); if (ta) ta.addEventListener('input', () => { L.words = ta.value; });
    const parse = $('#lv-parse'); if (parse) parse.onclick = () => parseTurnWords(($('#lv-words') || {}).value || '');
    const nb = $('#lv-next'); if (nb) nb.onclick = applyReport;
  }
  function applyReport() {
    const L = S.live; if (!L || !L.prev) return;
    const st = L.st, nx = L.prev.nx;
    // HP as the Coach played the turn (average rolls), before your corrections: the log keeps both
    const simHp = { p: nx.p.team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp))), a: nx.a.team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp))) };
    // the AI check: did the boss do what the ported AI predicted?
    SIM.actives(st, 'a').forEach((m, k) => {
      const p = (L.pred || [])[k], a = L.acts.a[k];
      if (!p || !a) return;
      const same = p.type === a.type && (a.type === 'switch' ? p.to === a.to : p.id === a.id);
      const flagged = !same && !L.doubles && otherPicks(p).some(([key]) => key === actKey(a));
      const c = { turn: st.turn + 1, boss: D.bosses[L.bi].n, mon: m.name, predicted: actionLabel(st, 'a', p), actual: actionLabel(st, 'a', a), ok: same, at: Date.now() };
      if (flagged) c.flagged = true;
      L.checks.push(c);
      const AC = S.run.aiChecks || (S.run.aiChecks = { n: 0, ok: 0, misses: [] });
      AC.n++; if (same) AC.ok++; else AC.misses = AC.misses.concat([c]).slice(-60);
    });
    if (!S.example) store.saveRun();
    for (const [key, pct] of Object.entries(L.hpEdits)) {
      const [side, i] = key.split(':'); const m = nx[side].team[+i]; if (!m) continue;
      m.hp = Math.round(m.maxHp * pct / 100); if (pct > 0 && m.hp === 0) m.hp = 1;
      m.fainted = m.hp <= 0; if (m.fainted) m.status = '';
    }
    for (const [key, s] of Object.entries(L.statEdits)) {
      const [side, i] = key.split(':'); const m = nx[side].team[+i]; if (!m || m.fainted) continue;
      if (s === 'slp' && m.status !== 'slp') m.sleep = 2;   // put to sleep: a couple of turns, as the Coach counts it
      if (s !== 'slp') m.sleep = 0;
      if (s === 'tox' && m.status !== 'tox') m.toxic = 0;
      m.status = s;
    }
    for (const [key, on] of Object.entries(L.cnfEdits || {})) { const [side, i] = key.split(':'); const m = nx[side].team[+i]; if (m && !m.fainted) m.confused = on ? Math.max(m.confused || 0, 3) : 0; }
    // who is out now: whoever took the turn's hits in each slot (the starter, or the one that switched in) stays in if it
    // is still standing; if it fell, the one you said came out replaces it (else the AI's pick, or the Coach's for you)
    for (const side of ['p', 'a']) finalAt(side, nx).forEach((cur, k) => {
      const o = nx[side].team[cur]; if (!o) return;
      if (!o.fainted) {
        if (nx[side].slots[k] !== cur) { const was = nx[side].slots[k]; if (nx[side].team[was]) nx[side].team[was].slot = null; nx[side].slots[k] = cur; o.slot = k; }
        return;
      }
      const key = side + ':' + k;
      let to = key in L.sendout ? L.sendout[key] : (nx[side].slots[k] !== cur ? nx[side].slots[k] : null);
      if (to == null) to = side === 'a' ? aiChoicesAfter(nx, cur, k)[0] : coachReplace(nx, cur, k);
      const t2 = to != null ? nx[side].team[to] : null;
      if (t2 && !t2.fainted && (nx[side].slots[k] === to || !nx[side].slots.includes(to))) { nx[side].slots[k] = to; t2.slot = k; t2.firstTurn = true; }
    });
    // remember each of your faints and what took it (for the funeral): the simulator's record, or, for one you set by
    // hand, the move their Pokemon used this turn
    const recorded = nx.events.filter(e => e.type === 'faint' && e.side === 'p');
    const foeAct = L.acts.a[0], foeMon = SIM.actives(st, 'a')[0];
    const handCause = foeAct && foeAct.type === 'move' && foeMon ? `${shortName(foeMon.name)}'s ${E.mv(foeAct.id) ? E.mv(foeAct.id).f : 'attack'}` : '';
    const newly = nx.p.team.filter((m, i) => m.fainted && !(st.p.team[i] || {}).fainted)
      .map(m => recorded.find(e => e.key === m.key) || { type: 'faint', side: 'p', key: m.key, name: m.name, turn: st.turn + 1, cause: handCause });
    L.faints = (L.faints || []).concat(newly);
    speedLesson(st, nx);
    nx.policies = st.policies;
    // both sides out at once is a draw, and the game counts a draw as your loss (sim.js battleOver)
    if (!nx.p.team.some(m => !m.fainted)) { nx.over = true; nx.winner = 'a'; nx.draw = !nx.a.team.some(m => !m.fainted); }
    else if (!SIM.actives(nx, 'a').length && !nx.a.team.some(m => !m.fainted)) { nx.over = true; nx.winner = 'p'; }
    else { nx.over = false; nx.winner = null; }
    // the battle log: this turn, saved right away (a closed tab or a crash keeps everything up to here)
    if (!L.turns) L.turns = [];
    L.turns.push(turnRecord(L, st, nx, simHp));
    L.st = nx;
    saveFightLog(L);
    L.step = 'anim';
    L.anim = { from: SIM.snapshot(st), lines: L.prev.lines };
    L.prev = null; L.acts = null; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {}; L.words = ''; L.wordsNote = '';
    refreshLive();
    if (liveStage && liveStage.alive && $('#lv-stage') && $('#lv-stage').firstElementChild) playLive(); else mountLiveStage();
  }
  /** Who moved first says something about your Pokémon's Speed (its IVs and EVs aren't known until you enter its real
   *  stats): when the order you saw contradicts the Speed the Coach assumed, it takes the closest Speed that explains it,
   *  for the rest of this battle and (as a Speed IV estimate) for later fights. */
  function speedLesson(st, nx) {
    const L = S.live; L.lesson = '';
    if (L.doubles) return;
    const pa = L.acts.p[0], aa = L.acts.a[0];
    if (!pa || !aa || pa.type !== 'move' || aa.type !== 'move' || !(pa.first || aa.first)) return;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    if (!me || !foe || st.trickRoom || SIM.priorityOf(st, me, pa.id) !== SIM.priorityOf(st, foe, aa.id)) return;
    const it = x => (x.item ? E.itemName(x.item) || '' : '');
    if (/Quick Claw|Custap|Lagging Tail|Full Incense/.test(it(me) + ' ' + it(foe)) || [me.ability, foe.ability].some(a => a === 'Quick Draw' || a === 'Stall')) return;
    const meFirst = !!pa.first;
    const sp = SIM.speed(st, me), sf = SIM.speed(st, foe);
    if (meFirst ? sp > sf : sp < sf) return;   // what the Coach expected
    if (sp === sf) { if (meFirst) L.lesson = `A speed tie with ${shortName(foe.name)}: either of you can move first.`; return; }
    const ivs = (me.spec.iv || [31, 31, 31, 31, 31, 31]).slice(), evs = (me.spec.ev || [0, 0, 0, 0, 0, 0]).slice();
    const rawWith = (iv, ev) => E.rawStats(Object.assign({}, me.spec, { iv: ivs.slice(0, 5).concat([iv]), ev: evs.slice(0, 5).concat([ev]) })).spe;
    const lo = rawWith(0, 0), hi = rawWith(31, 252), base = me.speRaw || E.rawStats(me.spec).spe;
    const eff = r => SIM.speed(st, Object.assign({}, me, { speRaw: r }));
    let r = null;
    if (meFirst) { for (let x = base + 1; x <= hi; x++) if (eff(x) >= sf) { r = x; break; } }   // a tie it won counts
    else { for (let x = base - 1; x >= lo; x--) if (eff(x) < sf) { r = x; break; } }
    const nm = shortName(me.name);
    if (r == null) { L.lesson = `${meFirst ? nm : shortName(foe.name)} moved first, which Speed can’t explain (a Quick Claw, or a speed tie?). The Coach keeps its numbers.`; return; }
    const m2 = nx.p.team[me.idx]; if (m2) m2.speRaw = r;
    L.lesson = meFirst ? `You moved first, so ${nm} is faster than the Coach assumed: it now counts its Speed as ${r}.`
      : `${shortName(foe.name)} moved first, so ${nm}’s Speed can’t be ${base}: the Coach now counts it as ${r} or less. Enter its real stats under Pokémon for exact numbers.`;
    // keep it for later fights, as a Speed IV (or EV) estimate, unless you entered its real stats
    const mon = S.roster.find(x => x.key === me.key);
    if (mon && !mon.statsAt && !S.example) {
      let iv = 31, ev = 0;
      if (meFirst) { ev = 0; while (ev < 252 && rawWith(31, ev) < r) ev += 4; }
      else { iv = 0; while (iv < 31 && rawWith(iv + 1, 0) <= r) iv++; }
      mon.iv = (mon.iv || [31, 31, 31, 31, 31, 31]).slice(); mon.iv[5] = iv;
      mon.ev = (mon.ev || [0, 0, 0, 0, 0, 0]).slice(); mon.ev[5] = ev;
      mon.ivGuess = true;
      store.saveMon(mon);
    }
  }
  /** "Water Gun, Snubbull at about half, it used Power-Up Punch": Claude turns the player's words into the report (singles). */
  async function parseTurnWords(text) {
    const L = S.live, out = $('#lv-parse-out');
    if (!L || !out) return;
    if (!text.trim()) { out.textContent = 'Write what happened first.'; return; }
    const sample = await claudeSample();
    if (!sample) { out.textContent = 'Typing it out needs Claude, which isn’t available on this page. Use the choices above.'; return; }
    const st = L.st;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    if (!me || !foe) return;
    const ctx = {
      your_pokemon_out: shortName(me.name), your_moves: SIM.usable(me, st).map(id => E.mv(id).f), your_hp_before: pctOf(me),
      your_other_pokemon: st.p.team.filter(m => !m.fainted && m.idx !== me.idx).map(m => shortName(m.name)),
      their_pokemon_out: shortName(foe.name), their_moves: foe.moves.map(id => E.mv(id).f), their_hp_before: pctOf(foe),
      their_other_pokemon: st.a.team.filter(m => !m.fainted && m.idx !== foe.idx).map(m => shortName(m.name)),
    };
    const prompt = 'A player is reporting one turn of a Pokémon battle to a battle tracker. Turn their words into data.\n\n'
      + 'The battle before this turn:\n' + JSON.stringify(ctx, null, 1) + '\n\n'
      + 'What the player wrote:\n<report>\n' + text.slice(0, 600) + '\n</report>\n\n'
      + 'Reply with only one JSON object with these keys, using null for anything the player didn\'t say:\n'
      + '{"you_used": a name from your_moves, or "switch:" followed by a name from your_other_pokemon,\n'
      + ' "they_used": a name from their_moves, or "switch:" followed by a name from their_other_pokemon,\n'
      + ' "your_hp": percent of HP your Pokémon on the field has left after the turn (the one you switched to, if you switched; 0 if it fainted),\n'
      + ' "their_hp": percent of HP their Pokémon on the field has left after the turn (the one they switched to, if they switched; 0 if it fainted),\n'
      + ' "your_status": one of "par", "brn", "psn", "tox", "slp", "frz", "none",\n'
      + ' "their_status": one of the same,\n'
      + ' "you_sent_out": a name from your_other_pokemon, if yours fainted and you sent one out,\n'
      + ' "they_sent_out": a name from their_other_pokemon, if theirs fainted and they sent one out}\n'
      + '"Half" means about 50, "a sliver" about 5, "full" 100. Example:\n'
      + '{"you_used":"Water Gun","they_used":"Power-Up Punch","your_hp":70,"their_hp":40,"your_status":null,"their_status":null,"you_sent_out":null,"they_sent_out":null}';
    out.textContent = 'Reading it…';
    const btn = $('#lv-parse'); if (btn) btn.disabled = true;
    try {
      const r = await sample.json(prompt, { modelTier: 'quick' });
      if (S.live !== L || L.st !== st) return;
      applyWords(r && typeof r === 'object' ? r : {});
    } catch (e) {
      const code = e && e.code;
      const msg = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code) ? 'Claude isn’t available for this page, so use the choices above.'
        : code === 'rate_limited' ? 'Claude is busy or you’ve reached your usage limit. Use the choices above.'
        : code === 'cancelled' ? '' : 'I couldn’t read that. Try other words, or use the choices above.';
      L.wordsNote = msg; const o = $('#lv-parse-out'); if (o) o.textContent = msg;
    } finally { const b = $('#lv-parse'); if (b) b.disabled = false; }
  }
  function applyWords(r) {
    const L = S.live, st = L.st;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const act = (side, m, v) => {
      if (!v) return null;
      const s = String(v);
      if (/^switch:/i.test(s)) {
        const want = norm(s.slice(7));
        const idx = st[side].team.findIndex(x => !x.fainted && x.idx !== m.idx && norm(shortName(x.name)) === want);
        return idx >= 0 ? { type: 'switch', to: idx } : null;
      }
      const ids = side === 'p' ? SIM.usable(m, st) : m.moves;
      const id = ids.find(x => E.mv(x) && (norm(E.mv(x).f) === norm(s) || norm(E.mv(x).n) === norm(s)));
      return id ? { type: 'move', id, z: false, target: { side: side === 'p' ? 'a' : 'p', slot: 0 } } : null;
    };
    const got = [];
    const a1 = act('p', me, r.you_used), a2 = act('a', foe, r.they_used);
    if (a1) { L.acts.p[0] = a1; got.push(`you used ${actionLabel(st, 'p', a1)}`); }
    if (a2) { L.acts.a[0] = a2; got.push(`${shortName(foe.name)} used ${actionLabel(st, 'a', a2)}`); }
    L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {};
    lvPreview();
    const pct = v => (v == null || v === '' || isNaN(+v) ? null : Math.max(0, Math.min(100, Math.round(+v))));
    const yh = pct(r.your_hp), th = pct(r.their_hp);
    const mi = fieldedAt('p')[0], fi = fieldedAt('a')[0];          // after a switch, the one that came in
    const myOut = st.p.team[mi] || me, theirOut = st.a.team[fi] || foe;
    if (yh != null) { L.hpEdits['p:' + mi] = yh; got.push(`${shortName(myOut.name)} ${yh ? yh + '%' : 'fainted'}`); }
    if (th != null) { L.hpEdits['a:' + fi] = th; got.push(`${shortName(theirOut.name)} ${th ? th + '%' : 'fainted'}`); }
    const stt = v => ({ par: 'par', brn: 'brn', psn: 'psn', tox: 'tox', slp: 'slp', frz: 'frz', none: '' })[String(v || '').toLowerCase()];
    if (stt(r.your_status) !== undefined) L.statEdits['p:' + mi] = stt(r.your_status);
    if (stt(r.their_status) !== undefined) L.statEdits['a:' + fi] = stt(r.their_status);
    const sent = (side, v) => {
      if (!v) return;
      const idx = st[side].team.findIndex(x => !x.fainted && norm(shortName(x.name)) === norm(v));
      if (idx >= 0) { L.sendout[side + ':0'] = idx; got.push(`${side === 'a' ? 'they' : 'you'} sent out ${shortName(st[side].team[idx].name)}`); }
    };
    sent('a', r.they_sent_out); sent('p', r.you_sent_out);
    L.wordsNote = got.length ? `Got it: ${got.join(', ')}. Check it below, then tap Next turn.` : 'I couldn’t match that to this battle. Use the choices above.';
    renderReport();
  }
  /** The lead the plan picked, when it's in your party; else your first Pokemon (two in a double battle). */
  function defaultLead(pp, n) {
    const res = S.planBoss != null ? planNow() : null;
    if (res) {
      const idx = [].concat(res.lead).map(i => pp.findIndex(m => m.key === res.roster[i].key)).filter(i => i >= 0);
      if (idx.length === n) return idx;
    }
    return [0, 1].slice(0, n);
  }
  function wireLiveBlock(bi) {
    const b = D.bosses[bi], n = b.dbl ? 2 : 1;
    const pp = party().length ? party() : alive();
    main.querySelectorAll('[data-lead]').forEach(btn => btn.onclick = () => {
      const i = +btn.dataset.lead; let cur = (S.liveLead || defaultLead(pp, n)).slice();
      cur = cur.includes(i) ? cur.filter(x => x !== i) : cur.concat(i).slice(-n);
      S.liveLead = cur.length ? cur : [i]; redrawLive(bi);
    });
    const start = $('#lv-start');
    if (start) start.onclick = () => { const lead = (S.liveLead || defaultLead(pp, n)).slice(0, n); liveStart(bi, n > 1 ? lead : lead[0]); redrawLive(bi); };
    wireLive();
    mountLiveStage();
  }
  // ---------------- the battle screen (stage.js) for live battles and plan replays ----------------
  let liveStage = null, planStage = null;
  /** Where a fight happens decides the backdrop: caves, the sea, gyms and buildings, or grass. */
  function terrainOf(b) {
    const loc = (b && b.loc && b.loc[0]) || '';
    if (/Mt\. Moon|Tunnel|Cave|Victory Road|Seafoam|Mt\. Ember|Icefall|Diglett|Chamber|Lost Cave|Altering/.test(loc)) return 'cave';
    if (/Route (19|20|21)$|Beach|Sea/.test(loc)) return 'water';
    if (/Silph|Hideout|Tower|League|S\.S\. Anne|Mansion|Power Plant|Warehouse|Game Corner|Dept|Plateau/.test(loc)) return 'indoor';
    if (b && /Leader|Elite Four|Champion/.test(b.cls) && !/^Route/.test(loc)) return 'indoor';
    return 'grass';
  }
  function stageOpts(b, doubles) {
    const fc = (SPR && SPR.frontCols) || 32;
    return { sprite: sid => { const e = sprEntry(sid); return e ? { f: e.f, b: e.b } : null; },
      sheets: { fc, fr: (SPR && SPR.frontRows) || 43, bc: fc, br: (SPR && SPR.backRows) || 43 },
      foe: b ? `${b.cls} ${b.n}` : 'The trainer', terrain: terrainOf(b), doubles: !!doubles };
  }
  function stopStages() {
    if (liveStage) { liveStage.destroy(); liveStage = null; }
    if (planStage) { planStage.destroy(); planStage = null; }
  }
  /** The live battle's screen: plays the opening or the turn just entered, else shows where things stand. */
  function mountLiveStage() {
    const host = $('#lv-stage'), L = S.live;
    if (!host || !L || !window.createStage) return;
    liveStage = window.createStage(host, stageOpts(D.bosses[L.bi], L.doubles));
    playLive();
  }
  function livePrompt() {
    const L = S.live, stage = liveStage; if (!L || !stage) return;
    const st = L.st;
    if (st.over) stage.text(st.winner === 'p' ? `${D.bosses[L.bi].n} was defeated!` : 'You have no Pokémon left to fight…');
    else { const me = SIM.actives(st, 'p'); stage.text(me.length === 1 ? `What will ${me[0].name.replace(/ \(.*\)$/, '')} do?` : 'What will your Pokémon do?'); }
  }
  /** Play what is queued on the battle screen (the opening, or the turn just entered), then ask for the next turn.
   *  Only the parts around the screen are redrawn, in place: the page doesn't jump. */
  function playLive() {
    const L = S.live, stage = liveStage;
    if (!stage || !L) return;
    if (!L.anim) { stage.show(SIM.snapshot(L.st)); livePrompt(); return; }
    const a = L.anim;
    stage.show(a.from);
    keepInView($('#lv-stage'));
    (async () => {
      if (a.intro) await stage.intro();
      await stage.play(a.lines);
      if (liveStage !== stage || !stage.alive || S.live !== L) return;   // the page moved on meanwhile
      L.anim = null;
      stage.show(SIM.snapshot(L.st), true);   // the HP you set, where it differs from the Coach's numbers
      if (L.step === 'anim') { L.step = 'choose'; refreshLive(); }
      livePrompt();
    })();
  }
  /** Redraw the live battle around the battle screen (its title and what's under it) without rebuilding the page. */
  function refreshLive() {
    const L = S.live, head = $('#lv-head'), below = $('#lv-below');
    if (!L || !head || !below) { render(); return; }
    head.innerHTML = liveHeadHTML();
    below.innerHTML = liveBelowHTML();
    wireLive();
  }
  /** Scroll only as far as needed to show the element (nothing when it's already on screen). */
  function keepInView(el) {
    if (!el) return;
    const r = el.getBoundingClientRect(), h = window.innerHeight || document.documentElement.clientHeight;
    if (r.top >= 0 && r.bottom <= h) return;
    el.scrollIntoView({ block: r.height > h ? 'start' : 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function scrollToLive() { keepInView($('#lv-stage') || $('#live')); }
  function wireLive() {
    const L = S.live; if (!L) return;
    const st = L.st;
    const end = $('#lv-end'); if (end) end.onclick = () => { if (end.dataset.armed) { const bi = L.bi; dropLive('ended'); redrawLive(bi); } else { end.dataset.armed = '1'; end.textContent = 'Confirm: end it'; end.classList.add('primary'); } };
    const close = $('#lv-close'); if (close) close.onclick = () => { const bi = L.bi; dropLive('ended'); redrawLive(bi); };
    const beaten = $('#lv-beaten'); if (beaten) beaten.onclick = async () => { S.run.beaten.push(L.bi); await store.saveRun(); beaten.remove(); flash('Marked as beaten.'); };
    const dead = $('#lv-dead'); if (dead) dead.onclick = async () => {
      const b = D.bosses[L.bi];
      const fallen = [];
      for (const x of st.p.team.filter(m => m.fainted)) { const m = S.roster.find(r => r.key === x.key); if (m && m.box !== 'dead') { m.box = 'dead'; m.died = Object.assign({ at: Date.now(), before: b.n }, liveCause(m.key) || {}); fallen.push(m); await store.saveMon(m); } }
      dead.remove(); funeral(fallen);
    };
    main.querySelectorAll('select[data-hastarget="1"]').forEach(sel => {
      const t = $('#' + sel.id + '-t');
      const sync = () => { if (t) t.hidden = sel.value.startsWith('s:'); };
      sel.addEventListener('change', sync); sync();
    });
    const skipBtn = $('#lv-skip'); if (skipBtn) skipBtn.onclick = () => { if (liveStage) liveStage.skip(); };
    // the command box (singles): tapping a move is "I used this"
    main.querySelectorAll('[data-mvpick]').forEach(btn => btn.onclick = () => {
      if (!L.acts) return;
      const [kind, x] = btn.dataset.mvpick.split(':');
      L.acts.p[0] = kind === 's' ? { type: 'switch', to: +x, why: 'switch' } : { type: 'move', id: +x, z: false, target: { side: 'a', slot: 0 } };
      L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {};
      renderReport();
    });
    if (L.step === 'choose' && !st.over) { lvActsInit(L); renderReport(); }
    const logb = $('#lv-log');
    if (logb) logb.onclick = () => {
      const b = D.bosses[L.bi], g = FLOW.groupOf(L.bi);
      const key = b.route ? 'tr:' + b.id : g ? g.first : L.bi;
      if (st.winner === 'p') { S.resultForm = { g: key, fainted: st.p.team.filter(m => m.fainted).map(m => m.key) }; setFightTab(key, 'result'); render(); keepInView($('#result')); }
      else openEndRun('wipe', b);
    };
  }
  function stepper(side, stat, val) {
    return `<div class="b"><span>${STAT_LABEL[stat]}</span><span class="stepper"><button type="button" data-boost="${side}:${stat}:-1" aria-label="Lower ${STAT_LABEL[stat]}">−</button><span>${val > 0 ? '+' + val : val}</span><button type="button" data-boost="${side}:${stat}:1" aria-label="Raise ${STAT_LABEL[stat]}">+</button></span></div>`;
  }
  function renderWhatIf(head) {
    const B = S.battle;
    if (B.boss == null) B.boss = S.planBoss != null ? S.planBoss : nextBoss();
    const p = party().length ? party() : alive();
    if (!p.length) {
      main.innerHTML = head + `<div class="empty">Add your Pokémon first (Menu → Pokémon).<button class="btn" id="bt-ex">Try an example team</button></div>`;
      $('#bt-ex').onclick = loadExample; return;
    }
    if (!B.me || !p.some(m => m.key === B.me)) B.me = p[0].key;
    const top = Math.max(...p.map(m => m.lv));
    const team = E.bossTeam(B.boss, top);
    if (B.them >= team.length) B.them = 0;
    const meM = p.find(m => m.key === B.me);
    const meSpec = specOf(meM, { hpPct: B.meHp, boosts: B.meBoost, status: B.meStatus, entry: false });
    const themSpec = Object.assign({}, team[B.them], { hpPct: B.themHp, boosts: B.themBoost, status: B.themStatus || (team[B.them].st ? E.STATUS_CODE[team[B.them].st] : ''), entry: false });
    let weather = B.weather === 'auto' ? (E.WEATHER_SETTERS[themSpec.ab] || E.WEATHER_SETTERS[meSpec.ab] || E.teamWeather(team) || null) : (B.weather === 'none' ? null : B.weather);
    const statusSel = (id, v) => `<select id="${id}" class="inline">${[['', 'Healthy'], ['par', 'Paralyzed'], ['brn', 'Burned'], ['psn', 'Poisoned'], ['tox', 'Badly poisoned'], ['slp', 'Asleep'], ['frz', 'Frostbite']].map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const arena = `<div class="arena"><div class="side">${front(meM.s, 'x2 flip')}<div class="plate"><b>${esc(monName(meM))}</b><span class="small">Lv ${meM.lv}</span>${hpBar(B.meHp)}</div></div>
      <div class="side">${front(team[B.them].s, 'x2')}<div class="plate"><b>${esc(E.sp(team[B.them].s).n)}</b><span class="small">Lv ${team[B.them].lv}</span>${hpBar(B.themHp)}</div></div></div>`;
    const quick = `<section class="section">
      <div class="field"><label for="bt-boss">Boss</label><select id="bt-boss" class="inline">${bossOptions(B.boss)}</select></div>
      ${arena}
      <div class="two">
      <div class="card"><div class="lbl">Their Pokémon</div><div class="chips">${team.map((t, j) => `<button class="chipbtn" data-them="${j}" aria-pressed="${j === B.them}">${icon(t.s)}${esc(E.sp(t.s).n)}</button>`).join('')}</div>
        <div class="field"><label for="bt-themhp">Their HP: ${B.themHp}%</label><input type="range" id="bt-themhp" min="1" max="100" value="${B.themHp}"></div></div>
      <div class="card"><div class="lbl">Your Pokémon</div><div class="chips">${p.map(m => `<button class="chipbtn" data-me="${esc(m.key)}" aria-pressed="${m.key === B.me}">${icon(m.s)}${esc(monName(m))}</button>`).join('')}</div>
        <div class="field"><label for="bt-mehp">Your HP: ${B.meHp}%</label><input type="range" id="bt-mehp" min="1" max="100" value="${B.meHp}"></div></div>
      </div></section>`;
    const changed = B.themStatus || B.meStatus || B.weather !== 'auto' || Object.values(B.themBoost).some(Boolean) || Object.values(B.meBoost).some(Boolean);
    const adjust = `<details class="more" id="bt-adjust" ${S.adjustOpen || changed ? 'open' : ''}><summary>Status, stat changes and weather${weather ? ' · ' + esc(weather) : ''}</summary>
      <div class="two" style="margin-top:8px">
      <div class="card"><div class="lbl">${esc(E.sp(themSpec.s).n)}</div><div class="row"><span class="lbl">Status</span>${statusSel('bt-themst', themSpec.status)}</div>
        <div class="boosts">${['atk', 'def', 'spa', 'spd', 'spe'].map(k => stepper('them', k, B.themBoost[k] || 0)).join('')}</div></div>
      <div class="card"><div class="lbl">${esc(monName(meM))}</div><div class="row"><span class="lbl">Status</span>${statusSel('bt-mest', B.meStatus)}</div>
        <div class="boosts">${['atk', 'def', 'spa', 'spd', 'spe'].map(k => stepper('me', k, B.meBoost[k] || 0)).join('')}</div></div>
      </div>
      <div class="row" style="margin-top:8px"><label class="lbl" for="bt-weather">Weather</label><select id="bt-weather" class="inline" style="width:auto">${[['auto', 'Auto (from abilities)'], ['none', 'None'], ['Sun', 'Sun'], ['Rain', 'Rain'], ['Sand', 'Sand'], ['Snow', 'Snow']].map(([k, l]) => `<option value="${k}" ${B.weather === k ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="btn small ghost" id="bt-reset">Reset HP and changes</button></div>
    </details>`;
    let html = quick;
    // numbers
    const mySpe = E.speedOf(meSpec, weather), theirSpe = E.speedOf(themSpec, weather);
    const myRows = meSpec.mv.map(id => ({ id, d: E.damage(meSpec, themSpec, id, { weather }) }));
    const myHP = Math.max(1, Math.round(E.maxHP(meSpec) * B.meHp / 100));
    const theirRows = (themSpec.mv || []).map(id => {
      const d = E.damage(themSpec, meSpec, id, { weather, worst: true });
      const p1 = d ? E.faintChance(E.damageDist(themSpec, meSpec, id, weather, myHP), myHP, 1) : 0;
      return { id, d, p1 };
    });
    // options from the same planner the Plan tab simulates with: every attack, status or healing move, and every switch
    const mySpecs = p.map(m => specOf(m, { label: monName(m) }));
    const bossSpecs = team.map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    const live = SIM.newBattle(mySpecs, bossSpecs, {});
    live.p.active = p.findIndex(m => m.key === B.me); live.a.active = B.them;
    const lm = live.p.team[live.p.active], lf = live.a.team[live.a.active];
    lm.hp = Math.max(1, Math.round(lm.maxHp * B.meHp / 100)); lf.hp = Math.max(1, Math.round(lf.maxHp * B.themHp / 100));
    Object.assign(lm.boosts, B.meBoost); Object.assign(lf.boosts, B.themBoost);
    lm.status = B.meStatus; lf.status = themSpec.status; lm.firstTurn = false; lf.firstTurn = false;
    if (weather) { live.weather = weather; live.weatherTurns = 5; }
    live.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    live.turn = 3; lf.enteredTurn = 0; lm.enteredTurn = 0;
    const options = live.policies.p.evaluate(live, 'p');
    const theirPick = live.policies.a.choose(live, 'a', SIM.expectedDice(), true, true);
    const theirText = theirPick.type === 'switch' ? `switch to ${esc(E.sp(team[theirPick.to].s).n)} (${esc(theirPick.why || '')})`
      : `${theirPick.z ? 'Z-' : ''}${esc(E.mv(theirPick.id) ? E.mv(theirPick.id).f : '—')}`;
    const why = theirPick.scores ? `<details class="more"><summary>Why the boss picks this</summary><div class="small" style="display:grid;gap:2px;margin-top:4px">${theirPick.scores.slice().sort((a, b) => b.score - a.score).map(x =>
      `<div><span class="num">${x.score}</span> ${esc(E.mv(x.id).f)}${x.why && x.why.length ? ' <span class="muted">(' + esc(x.why.join('; ')) + ')</span>' : ''}</div>`).join('')}
      <div class="note">Every move starts at 100; the highest score is used, ties at random. Fighting style: ${esc(SIM.AI.STYLE_NAMES[theirPick.style] || theirPick.style || '—')}.</div></div></details>` : '';
    const rec = options[0];
    html += `<section class="section"><div class="card rec"><div class="lbl">Do this</div><h3>${rec ? esc(rec.label) : 'No options'}${rec ? ' ' + riskBadge(rec.risk) : ''}</h3>
      <p class="small" style="margin:0">${mySpe > theirSpe ? 'You move first' : mySpe === theirSpe ? 'Speed tie: either can move first' : 'They move first'} (Spe ${mySpe} vs ${theirSpe}; priority moves go first). The boss AI's pick: <b>${theirText}</b>.${rec && rec.type === 'switch' ? ` Coming in costs about ${Math.round(rec.entryPct || 0)}% HP.` : ''}</p>${why}
      <div class="answers">${options.slice(0, 4).map(o => `<div class="answer"><div class="top"><b>${esc(o.label)}</b>${riskBadge(o.risk)}</div>${o.mu && o.mu.best ? `<span class="small num">${esc(o.mu.best.moveName)} ${pct(o.mu.best.minPct)}–${pct(o.mu.best.maxPct)}%, KO in ${isFinite(o.mu.toKOthem) ? o.mu.toKOthem : '∞'}</span>` : ''}</div>`).join('')}</div>
      <p class="note" style="margin:0">Risk = chance the Pokémon you'd have in faints before it wins this matchup, counting every roll, crit, multi-hit count and miss. Options are ranked by expected losses for your whole team, so sometimes the pick is a sacrifice that sets up a free switch.</p></div></section>`;
    html += adjust;
    html += `<section class="section"><h2>Your moves</h2><div class="card"><table class="moves-out"><thead><tr><th>Move</th><th>Damage</th><th>Result</th></tr></thead><tbody>${myRows.map(r => {
      const m = E.mv(r.id);
      if (!r.d) return `<tr><td>${esc(m.f)}</td><td class="n">status</td><td class="muted">—</td></tr>`;
      return `<tr><td>${esc(m.f)}<div class="note">${esc(r.d.type)} · ${m.a ? m.a + '% acc' : 'never misses'}</div></td><td class="n">${pct(r.d.minPct)}–${pct(r.d.maxPct)}%</td><td>${esc(r.d.ko.text || '')}${r.d.sashed ? '<div class="notes">Focus Sash / Sturdy: survives at 1 HP</div>' : ''}${r.d.notes.length ? `<div class="notes">${r.d.notes.map(esc).join('<br>')}</div>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div></section>`;
    html += `<section class="section"><h2>Their moves on you</h2><div class="card"><table class="moves-out"><thead><tr><th>Move</th><th>Damage</th><th>KO you this turn</th></tr></thead><tbody>${theirRows.map(r => {
      const m = E.mv(r.id);
      if (!r.d) return `<tr><td>${esc(m.f)}</td><td class="n">status</td><td class="muted">—</td></tr>`;
      return `<tr><td>${esc(m.f)}<div class="note">${esc(r.d.type)} · ${m.a ? m.a + '% acc' : 'never misses'}${r.d.hits > 1 ? ' · up to ' + r.d.hits + ' hits' : ''}</div></td><td class="n">≤${pct(r.d.maxPct)}%<div class="note">crit ≤${pct(r.d.critMaxPct)}%</div></td><td class="n">${fmtRisk(r.p1)}</td></tr>`;
    }).join('')}</tbody></table>
    <p class="note" style="margin:0">Damage shown is the most a move can do (top roll, most hits). The KO column counts every roll, hit count, crit and miss.</p></div></section>`;
    html += realityHTML(meSpec, themSpec, weather, meM);
    main.innerHTML = head + html;
    wireBattle();
    wireReality(meSpec, themSpec, weather, meM);
  }
  // ---------------- reality check: does an observed hit match the numbers? ----------------
  function realityHTML(meSpec, themSpec, weather, meM) {
    const checks = S.run.checks || [];
    const bad = checks.filter(c => !c.ok);
    const opts = [...meSpec.mv.map(id => ['me:' + id, `Your ${monName(meM)}: ${E.mv(id).f}`]), ...(themSpec.mv || []).map(id => ['them:' + id, `Their ${E.sp(themSpec.s).n}: ${E.mv(id).f}`])]
      .filter(([k]) => E.mv(+k.split(':')[1]).k !== 'X');
    return `<section class="section"><details class="more" id="rc" ${S.rcOpen ? 'open' : ''}><summary>Reality check: did a hit match the numbers?</summary><div class="card check" style="margin-top:8px">
      <p class="small" style="margin:0">After a hit, enter how much HP it took (the bar's drop, in %). The Coach compares it with every possible roll for the current HP, boosts and weather above. A miss on the range points at something it doesn't know: an ability, item or effect.</p>
      <div class="fields"><div class="field wide"><label for="rc-move">Hit</label><select id="rc-move" class="inline">${opts.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
        <div class="field"><label for="rc-pct">HP lost (%)</label><input id="rc-pct" type="number" min="0" max="100" inputmode="decimal"></div>
        <div class="field"><span class="lbl">Critical hit?</span><label class="row small" style="flex-wrap:nowrap;gap:6px;padding:8px 0"><input type="checkbox" id="rc-crit"> Yes, it was a crit</label></div></div>
      <div class="row"><button class="btn" id="rc-go">Check</button><span id="rc-out" class="small"></span></div>
      ${checks.length ? `<div class="note">${checks.length} checked so far, ${bad.length} outside the predicted range.${bad.slice(-3).map(c => ` ${esc(c.t)}`).join(';')}</div>` : ''}
    </div></details></section>`;
  }
  function wireReality(meSpec, themSpec, weather) {
    const rc = $('#rc'); if (!rc) return;
    rc.addEventListener('toggle', () => { S.rcOpen = rc.open; });
    const go = $('#rc-go'); if (!go) return;
    go.onclick = () => {
      const v = $('#rc-move').value; if (!v) return;
      const [side, id] = v.split(':');
      const obs = parseFloat($('#rc-pct').value); if (!isFinite(obs)) { $('#rc-out').textContent = 'Enter the HP it lost.'; return; }
      const crit = $('#rc-crit').checked;
      const att = side === 'me' ? meSpec : themSpec, def = side === 'me' ? themSpec : meSpec;
      const d = E.damage(att, def, +id, { weather });
      if (!d) return;
      const lo = crit ? d.critMinPct : d.minPct, hi = crit ? d.critMaxPct : d.maxPct;
      const ok = obs >= Math.floor(lo) - 1 && obs <= Math.ceil(hi) + 1;
      $('#rc-out').innerHTML = ok ? `<span class="verdict v-safe">matches</span> predicted ${pct(lo)}–${pct(hi)}%` : `<span class="verdict v-lose">outside</span> predicted ${pct(lo)}–${pct(hi)}%. Check the HP, boosts, weather and item above; if they're right, something isn't modeled.`;
      const t = `${E.sp(att.s).n} ${E.mv(+id).f} → ${E.sp(def.s).n}: saw ${obs}%, expected ${pct(lo)}–${pct(hi)}%${crit ? ' (crit)' : ''}`;
      S.run.checks = (S.run.checks || []).concat([{ t, ok, at: Date.now() }]).slice(-50);
      if (!S.example) store.saveRun();
    };
  }
  function wireBattle() {
    const B = S.battle;
    $('#bt-boss').onchange = e => { B.boss = +e.target.value; B.them = 0; B.themHp = 100; B.themBoost = {}; B.themStatus = ''; render(); };
    main.querySelectorAll('[data-them]').forEach(b => b.onclick = () => { B.them = +b.dataset.them; B.themHp = 100; B.themBoost = {}; B.themStatus = ''; render(); });
    main.querySelectorAll('[data-me]').forEach(b => b.onclick = () => { B.me = b.dataset.me; B.meHp = 100; B.meBoost = {}; B.meStatus = ''; render(); });
    main.querySelectorAll('[data-boost]').forEach(b => b.onclick = () => {
      const [side, stat, d] = b.dataset.boost.split(':'); const obj = side === 'me' ? B.meBoost : B.themBoost;
      obj[stat] = Math.max(-6, Math.min(6, (obj[stat] || 0) + +d)); render();
    });
    let t = null;
    const slider = (id, key) => { const el = $(id); el.oninput = () => { el.previousElementSibling.textContent = (key === 'meHp' ? 'Your' : 'Their') + ' HP: ' + el.value + '%'; clearTimeout(t); t = setTimeout(() => { B[key] = +el.value; render(); }, 150); }; };
    slider('#bt-themhp', 'themHp'); slider('#bt-mehp', 'meHp');
    $('#bt-themst').onchange = e => { B.themStatus = e.target.value; render(); };
    $('#bt-mest').onchange = e => { B.meStatus = e.target.value; render(); };
    $('#bt-weather').onchange = e => { B.weather = e.target.value; render(); };
    const adj = $('#bt-adjust'); if (adj) adj.addEventListener('toggle', () => { S.adjustOpen = adj.open; });
    $('#bt-reset').onclick = () => { Object.assign(B, { themHp: 100, meHp: 100, themBoost: {}, meBoost: {}, themStatus: '', meStatus: '' }); render(); };
  }

  // ---------------- evolutions ----------------
  /** "Lv 36 → Venusaur", "Use a Fire Stone → Flareon": every way this species evolves, from the ROM (E.evoWays: no
   *  trade rows where Radical Red gives the evolution an item). */
  function evoSummary(sid) {
    return E.evoWays(sid).map(w => `${w.how.replace(/^Level (\d+)$/, 'Lv $1')} → ${E.sp(w.to).n}`);
  }
  let FAMILY = null;   // species id -> id of the first stage of its evolution family
  function familyOf(sid) {
    if (!FAMILY) {
      FAMILY = new Map();
      const parent = new Map();
      for (const [from, list] of Object.entries(D.evo)) for (const [to] of list) if (!parent.has(to)) parent.set(to, +from);
      for (const [from, list] of Object.entries(D.mega || {})) for (const [, to] of list) parent.set(to, +from);
      for (const sp of D.species) { let r = sp.i, guard = 0; while (parent.has(r) && guard++ < 6) r = parent.get(r); FAMILY.set(sp.i, r); }
    }
    return FAMILY.get(sid) || sid;
  }
  /** Evolution families you already have (for the dupes clause): every Pokemon caught, including fainted ones. */
  function ownedFamilies() {
    const set = new Set(S.roster.map(m => familyOf(m.s)));
    for (const e of Object.values(S.run.enc || {})) if (e && e.r === 'caught' && e.s) set.add(familyOf(e.s));
    return set;
  }
  /** What this species is by a given level through level-up evolutions. */
  function evolvedBy(sid, lv) {
    let s = sid, guard = 0;
    while (guard++ < 4) {
      const next = (D.evo[s] || []).find(([, method, param]) => [4, 8, 9, 10, 11, 12, 13, 20, 21, 22, 23, 31, 32].includes(method) && param <= lv);
      if (!next) break;
      s = next[0];
    }
    return s;
  }

  // ---------------- evolving it yourself: a stone or another item, friendship, a move it knows... ----------------
  /** Where to get an item (the first places the ROM puts it) and whether your run has been there yet. */
  function itemSources(id, P) {
    const list = ((D.itemWhere || {})[id] || []).slice();
    if (!list.length) for (const [area, f] of Object.entries(D.finds || {})) {
      if ((f.sh || []).some(sh => sh.includes(id))) list.push([area, 'shop']);
      else { const it = (f.i || []).find(x => x[0] === id); if (it) list.push([area, { h: 'hidden', g: 'gift' }[it[2]] || 'found']); }
      if (list.length >= 4) break;
    }
    P = P || runProgress();
    return list.map(([area, how]) => {
      const k = P.steps.findIndex(st => st.step.kind === 'areas' && st.step.areas.includes(area));
      return { area, how, now: (k >= 0 && k <= P.current) || !!(S.run.enc || {})[area] };
    });
  }
  const haveItem = id => (S.run.bag || []).includes(id) || careState().now.has(id);
  /** Each species it can become, judged as a catch is (candidateValue): against the next two big fights, at the level
   *  cap, with its own nature, moves and your TMs, what it would win or save that the rest of your team doesn't (the
   *  gain), and its plain total for ties. Staying as it is, and evolving by level on its own, is one of the options.
   *  An evolution that needs a level it won't have by the first of those fights waits (`later`). */
  function evoChoices(m) {
    const ways = E.evoWays(m.s);
    if (!ways.length) return null;
    const majors = nextMajors(2);
    if (!majors.length) return null;
    const lvFirst = Math.max(m.lv, D.bosses[majors[0]].cap);
    const opts = [{ to: m.s, ways: [], stay: true }], later = [];
    for (const w of ways) {
      if (w.lv && w.lv > lvFirst) { if (!later.some(x => x.to === w.to)) later.push(w); continue; }
      const o = opts.find(x => x.to === w.to && !x.stay) || (opts.push({ to: w.to, ways: [] }), opts[opts.length - 1]);
      o.ways.push(w);
    }
    const slot = E.sp(m.s).a.indexOf(m.ab);
    for (const o of opts) {
      o.gain = 0; o.total = 0; o.fills = []; o.as = [];
      for (const bi of majors) {
        const b = D.bosses[bi], lv = Math.max(m.lv, b.cap);
        const as = o.stay && m.noEvo ? m.s : evolvedBy(o.to, lv), spA = E.sp(as);
        const f = ADV.fightScore(specOf(Object.assign({}, m, { s: as, lv, ab: spA.a[slot >= 0 ? slot : 0] || spA.a[0] })), bi, tmsByFight(bi));
        const base = teamAnswers(bi, m.key);
        f.per.forEach((x, k) => {
          const v = VSV[x.verdict] - x.risk, have = base[k] ? base[k].best : 0;
          if (v > have + 0.05) { o.gain += v - have; if (have < VSV.ok - 0.05 && v >= VSV.ok - 0.05) o.fills.push(x.foe); }
        });
        o.total += f.score; o.as.push(as);
      }
    }
    // a level-up evolution it reaches by these fights on its own is what staying gives
    const stay = opts[0];
    const rest = opts.filter(o => !o.stay && !(o.ways.every(w => w.auto) && o.as.join() === stay.as.join()));
    const ranked = [stay].concat(rest).sort((x, y) => (y.gain - x.gain) || (y.total - x.total));
    return { opts: ranked, majors, later };
  }
  /** The Evolve card on a Pokemon's summary: the options best first, how to make each happen, where its item is. */
  function evoChoicesHTML(m, ch) {
    const P = runProgress(), sp = E.sp(m.s);
    // what you can do now: stay, a way with no item (friendship, a move...), or an item you have or can get where you've been
    for (const o of ch.opts) o.ready = o.stay || o.ways.some(w => !w.auto && (!w.item || haveItem(w.item) || itemSources(w.item, P).some(x => x.now)));
    const now = ch.opts.filter(o => o.ready);
    const top = now[0], second = now[1];
    const clear = !!second && (top.gain - second.gain > 0.15 || (top.gain - second.gain > -0.01 && top.total - second.total > 0.5));
    const better = ch.opts.find(o => !o.ready && o.gain > top.gain + 0.15);
    const fights = ch.majors.map(i => D.bosses[i].n).join(' and ');
    const uniq = a => [...new Set(a)];
    const stayName = o => { const last = o.as[o.as.length - 1]; return last !== m.s && E.sp(last) ? `Let it level up: ${E.sp(last).n} on its own` : `Keep it a ${sp.n}`; };
    const a = n => (/^[AEIOU]/.test(n) ? 'an ' : 'a ') + n;
    const itemLine = w => {
      if (!w.item) return '';
      if (haveItem(w.item)) return `<span class="small">You have ${esc(a(E.itemName(w.item)))}.</span>`;
      const src = itemSources(w.item, P);
      if (!src.length) return `<span class="small muted">${esc(E.itemName(w.item))}: not found in the game's maps.</span>`;
      const now = src.filter(x => x.now), soon = src.filter(x => !x.now);
      return `<span class="small ${now.length ? '' : 'muted'}">${esc(E.itemName(w.item))}: ${now.length ? `get one at ${esc(now.map(x => `${x.area} (${HOW_LABEL[x.how] || x.how})`).join(', '))}` : `later, at ${esc(soon.slice(0, 2).map(x => `${x.area} (${HOW_LABEL[x.how] || x.how})`).join(', '))}`}</span>`;
    };
    const row = (o, k) => {
      const name = o.stay ? stayName(o) : E.sp(o.to).n;
      const fills = uniq(o.fills);
      const why = o.gain > 0.05 ? `+${o.gain.toFixed(1)} against ${esc(fights)}${fills.length ? ` · answers ${esc(fills.slice(0, 3).join(', '))}${fills.length > 3 ? ` and ${fills.length - 3} more` : ''}, which the rest of your team doesn't` : ''}` : `adds nothing your team lacks against ${esc(fights)}`;
      const acts = o.stay ? '' : o.ways.filter(w => !w.auto).map(w => `<button class="btn small${o === top && clear ? ' primary' : ''}" data-evoway="${o.to}:${w.item || 0}">${w.item ? `I used ${esc(a(E.itemName(w.item)))}` : 'It evolved'}</button>`).join('');
      return `<div class="answer"><div class="top">${icon(o.stay ? o.as[o.as.length - 1] : o.to)}<b>${esc(name)}</b>${o === top && clear ? '<span class="tag">Best for your team</span>' : o.ready ? '' : '<span class="tag">Later</span>'}<span class="grow"></span>${acts}</div>
        ${o.stay ? '' : `<span class="small">${esc(o.ways.map(w => w.how).join(', or '))}</span>`}
        <span class="small muted">${why}</span>${o.stay ? '' : o.ways.map(itemLine).filter(Boolean).join('')}</div>`;
    };
    const wayOf = o => o.ways.find(w => !w.auto) || o.ways[0];
    const head = (!second ? (top.stay ? `<p class="small" style="margin:0"><b>${esc(stayName(top))} for now</b>: nothing you can do yet evolves it.</p>` : '')
      : clear ? `<p class="small" style="margin:0"><b>${top.stay ? esc(stayName(top)) + ' for now' : `Best for your team: ${esc(E.sp(top.to).n)}`}</b>${top.stay ? `: no evolution you can make now does more against ${esc(fights)}.` : ` (${esc(wayOf(top).how.replace(/^Use /, 'with ').replace(/^Level/, 'level'))}).`}</p>`
        : `<p class="small" style="margin:0">Against ${esc(fights)} these come out about even: pick the one you like.</p>`)
      + (better ? (() => {
        const w = wayOf(better), src = w.item ? itemSources(w.item, P) : [];
        return `<p class="small" style="margin:0">${second ? 'Even better later' : 'Later'}: <b>${esc(E.sp(better.to).n)}</b> ${esc(w.how.replace(/^Use /, 'with ').replace(/^Level/, 'by leveling'))}${src.length ? ` (${esc(src[0].area)})` : ''}, +${better.gain.toFixed(1)} against ${esc(fights)}.</p>`;
      })() : '');
    return `${head}<div class="answers">${ch.opts.map(row).join('')}</div>
      ${ch.later.length ? `<p class="small muted" style="margin:0">Later: ${esc(uniq(ch.later.map(w => `${E.sp(w.to).n} (${w.how})`)).join('; '))}.</p>` : ''}
      <p class="note" style="margin:0">Judged like a catch: each form against ${esc(fights)}'s exact teams at the level cap, with ${esc(m.nick || sp.n)}'s nature, its moves, what it learns by then and your TMs, counting what it wins or saves that the rest of your team doesn't. Evolving keeps its moves; what it learns by level from then on is the new form's.</p>`;
  }
  /** The next big fights (badges, milestones, the Elite Four), one per fight: the version your run meets. */
  function nextMajors(n) {
    const out = [], seen = new Set();
    for (const i of ADV.upcomingMajor(nextBoss(), n * 4)) {
      const g = FLOW.groupOf(i), k = g ? g.first : i;
      if (seen.has(k)) continue;
      seen.add(k); out.push(g ? fightOf(g) : i);
      if (out.length >= n) break;
    }
    return out;
  }
  /** Use an item on it (or say it evolved another way): the game's scene, then its new moves. */
  async function evolveWith(m, to, item) {
    if (!(await evolveScene(m, to))) return false;
    m.noEvo = false; evolveMon(m, to);
    if (item && (S.run.bag || []).includes(item)) { S.run.bag = S.run.bag.filter(x => x !== item); await store.saveRun(); }
    for (const id of movesAt(m.s, 0)) await offerMove(m, id, 'on evolving');
    await store.saveMon(m);
    return true;
  }

  // ---------------- ROUTES: first encounter per area ----------------
  const METHOD_LABEL = { land: 'Grass / cave', water: 'Surfing', rock: 'Rock Smash', fish: 'Fishing' };
  function gameTimeNow() { const h = new Date().getHours(); return h >= 4 && h < 17 ? 'day' : 'night'; }
  function areaSpecies(a) {
    const out = new Set();
    for (const part of a.parts) for (const t of Object.values(part.k)) for (const rows of Object.values(t)) for (const r of rows) out.add(r[0]);
    return [...out];
  }
  function areaHasTime(a) { return a.parts.some(p => Object.values(p.k).some(t => t.day || t.night)); }
  function routeTrainers(a) { return D.bosses.filter(b => b.route && (b.areas || []).includes(a.n)); }
  /** The highest fixed level in a trainer's team (null when every level follows yours). */
  function trainerTopLv(b) { const lv = b.party.filter(m => m.lv != null).map(m => m.lv); return lv.length ? Math.max(...lv) : null; }
  /** Trainers here you'd fight at this level cap: the rest (a gym you come back to, the sea routes) wait for later. */
  function trainersNow(a, cap) { return routeTrainers(a).filter(b => { const t = trainerTopLv(b); return t == null || t <= cap + 4; }); }
  function areaCard(a, need, pin) {
    const e = (S.run.enc || {})[a.n];
    const owned = ownedFamilies();
    let status = a.fo || !areaSpecies(a).length ? '' : '<span class="tag">not yet</span>';
    if (e && e.r === 'caught') status = `${icon(e.s)}<span class="verdict v-safe">${esc(E.sp(e.s) ? E.sp(e.s).n : 'caught')}</span>`;
    else if (e && e.r === 'failed') status = `${e.s ? icon(e.s) : ''}<span class="verdict v-lose">missed${e.s && E.sp(e.s) ? ': ' + esc(E.sp(e.s).n) : ''}</span>`;
    else if (e && e.r === 'skipped') status = '<span class="verdict v-ok">skipped</span>';
    const open = !!pin || S.openArea === a.n;
    let body = '';
    if (open) {
      a.parts.forEach((part, k) => {
        const label = a.parts.length > 1 ? `<div class="lbl">Part ${k + 1} of ${a.parts.length}</div>` : '';
        let inner = '';
        for (const [kind, t] of Object.entries(part.k)) {
          const rows = mergedRows(t);
          if (!rows.length) continue;
          inner += `<div class="lbl">${METHOD_LABEL[kind] || kind}</div><div class="enc">${encRowsMerged(rows, owned, a.n)}</div>`;
        }
        if (inner) body += label + inner;
      });
      const tr = routeTrainers(a);
      if (tr.length) body += `<div class="lbl">Trainers here (${tr.length})</div><div class="enc">${tr.map(b => `<div class="enc-row" style="grid-template-columns:1fr auto">
          <div><div class="nm">${esc(b.cls)} ${esc(b.n)}${b.dbl ? ' <span class="tag">double</span>' : ''}</div>
          <div class="team-icons">${b.party.map(m => `<span class="t">${icon(m.s) || esc(E.sp(m.s).n)}<span>${m.lv != null ? 'Lv ' + m.lv : 'top' + (m.rel ? (m.rel > 0 ? '+' : '−') + Math.abs(m.rel) : '')}</span></span>`).join('')}</div></div>
          <button class="btn small" data-plan="${b.i}">Plan</button></div>`).join('')}</div>`;
      const fd = (D.finds || {})[a.n];
      if (fd) {
        const seen = new Set();
        const gifts = fd.g.filter(([k, sid, lv]) => { const key = k + (E.sp(sid) || {}).n + lv; if (seen.has(key) || !E.sp(sid)) return false; seen.add(key); return true; });
        const KIND = { g: 'gift', s: 'one-time encounter', e: 'egg' };
        if (gifts.length) body += `<div class="lbl">Gifts and one-time encounters</div><div class="enc">${gifts.slice(0, 20).map(([k, sid, lv]) => `<div class="enc-row">${icon(sid)}<div><div class="nm">${esc(E.sp(sid).n)} ${typesHTML(E.sp(sid).t)}</div><div class="meta">${KIND[k] || k}${lv ? ' · Lv ' + lv : ''}</div></div>
            <button class="btn small" data-gift="${sid}" data-lv="${lv || 5}" data-area="${esc(a.n)}">Add</button></div>`).join('')}</div>`;
        const owned = new Set(tmsHave());
        const tmsHere = [...new Set(fd.i.map(([id]) => tmOfItem(id)).concat((fd.sh || []).flat().map(id => tmOfItem(id))).filter(t => t != null))];
        const notable = [...new Set(fd.i.filter(([id]) => tmOfItem(id) == null && NOTABLE_ITEM.test(E.itemName(id) || '')).map(([id]) => E.itemName(id)))];
        const rest = fd.i.filter(([id]) => tmOfItem(id) == null && !NOTABLE_ITEM.test(E.itemName(id) || ''));
        if (tmsHere.length || notable.length || rest.length) body += `<div class="lbl">Items here</div><div class="chips">${tmsHere.map(t => `<button class="chipbtn" data-tmown="${t}" aria-pressed="${owned.has(t)}" title="Tap when you have it">${tmName(t)} ${esc(E.mv(D.tms[t]) ? E.mv(D.tms[t]).f : '')}</button>`).join('')}${notable.map(n => `<span class="tag">${esc(n)}</span>`).join(' ')}</div>
          ${tmsHere.length && party().length ? `<div class="small tm-wants" data-tmwants="${esc(tmsHere.join(','))}">${tmWantsLine(tmsHere)}</div>` : ''}
          ${rest.length ? `<details><summary class="small muted">${rest.length} other item${rest.length > 1 ? 's' : ''}</summary><div class="small muted">${[...new Set(rest.map(([id]) => E.itemName(id)))].map(esc).join(', ')}</div></details>` : ''}
          ${tmsHere.length ? '<div class="note">Tap a TM once you have it: it goes into your TM case and move advice starts using it.</div>' : ''}`;
        const shopTMs = [...new Set(fd.sh.flat().map(id => tmOfItem(id)).filter(t => t != null))];
        const shopNotable = [...new Set(fd.sh.flat().filter(id => tmOfItem(id) == null && NOTABLE_ITEM.test(E.itemName(id) || '')).map(id => E.itemName(id)))];
        if (fd.sh.length) body += `<div class="lbl">Shops and exchanges (${fd.sh.length})</div><div class="small">${shopTMs.length ? `TMs: ${shopTMs.map(t => `${tmName(t)} ${esc(E.mv(D.tms[t]) ? E.mv(D.tms[t]).f : '')}`).join(', ')}. ` : ''}${shopNotable.length ? `Held items and stones: ${shopNotable.slice(0, 18).map(esc).join(', ')}${shopNotable.length > 18 ? '…' : ''}.` : ''}${!shopTMs.length && !shopNotable.length ? 'Basic supplies.' : ''}</div>`;
      }
      const pks = S.run.care ? (D.care || []).filter(pk => pk.area === a.n && !pk.after) : [];
      if (pks.length) body += `<div class="lbl">Care package here (SO2Toxic)</div><div class="small">${pks.map(pk => pk.items.map(([id, q]) => esc(E.itemName(id)) + (q !== 10 ? ' ×' + q : '')).join(', ')).join('; ')}</div>`;
      body += `<div class="row"><button class="btn small" data-best="${esc(a.n)}">Why? Compare the species</button>${e ? `<button class="btn small ghost" data-undo="${esc(a.n)}">Undo this encounter</button>` : `<button class="btn small ghost" data-skip="${esc(a.n)}">No encounter here</button>`}</div>
        <div id="best-${encodeURIComponent(a.n)}"></div>`;
    }
    const advise = !e && !a.fo && areaSpecies(a).length && (S.screen === 'run' || open);
    return `<details class="card area ${e ? 'done' : ''}" data-area="${esc(a.n)}" ${pin ? 'data-pin="1"' : ''} ${open ? 'open' : ''}><summary><span class="nm">${esc(a.n)}</span><span class="st">${status}</span>
      <span class="note">${a.fo || !areaSpecies(a).length ? 'no wild Pokémon · gifts and items' : `${areaSpecies(a).length} species`}${routeTrainers(a).length ? ' · ' + routeTrainers(a).length + (routeTrainers(a).length === 1 ? ' trainer' : ' trainers') : ''}${need ? ' · ' + esc(need) : ''}</span>
      ${advise ? catchLineHTML(a) : ''}</summary><div class="body">${body}</div></details>`;
  }
  function renderRoutes() {
    const enc = S.run.enc || {};
    const order = FLOW ? FLOW.steps.filter(s => s.kind === 'areas').flatMap(s => s.areas) : D.areas.map(a => a.n);
    const areas = order.map(n => D.areas.find(a => a.n === n)).filter(Boolean);
    const wild = areas.filter(a => !a.fo && areaSpecies(a).length);
    const doneN = wild.filter(a => enc[a.n]).length, caught = Object.values(enc).filter(e => e && e.r === 'caught').length;
    const list = S.routeFilter === 'todo' ? areas.filter(a => (!enc[a.n] && !a.fo && areaSpecies(a).length) || a.n === S.openArea) : areas;
    main.innerHTML = `<section class="section">
      <div class="card"><div class="row"><h2 class="grow">All areas</h2><span class="pill">${doneN}/${wild.length} done · ${caught} caught</span></div>
        <p class="small" style="margin:0">Nuzlocke rule: only the first Pokémon you meet in each area counts. Open an area, then tap <b>Caught</b> on what you got (it goes into your party with its level and the moves a wild one knows) or <b>✕</b> if it fainted or fled. Encounter tables, levels and odds are read from the ROM, including the separate day and night tables.</p>
        <div class="row small"><span class="seg" role="group" aria-label="Show"><button data-filter="todo" aria-pressed="${S.routeFilter === 'todo'}">Still to do</button><button data-filter="all" aria-pressed="${S.routeFilter !== 'todo'}">All areas, items and gifts</button></span>
          <label class="row" style="gap:6px;flex-wrap:nowrap"><input type="checkbox" id="dupes" ${S.run.dupes !== false ? 'checked' : ''}> <span>Dupes clause: mark species you already have</span></label></div></div>
      ${list.map(a => areaCard(a, FLOW ? FLOW.needOf(a.n) : '')).join('') || '<div class="empty">Every area is done. Switch to “All areas” to review them.</div>'}
    </section>`;
    wireRoutes();
  }
  function setEnc(area, val) {
    if (S.example) { S.example = false; S.roster = []; }
    S.run.enc = Object.assign({}, S.run.enc || {});
    if (val) S.run.enc[area] = val; else delete S.run.enc[area];
    store.saveRun();
  }
  function wireRoutes() {
    fillCatch();
    main.querySelectorAll('details.area').forEach(d => d.addEventListener('toggle', () => {
      if (d.dataset.pin) return;   // an area's own page keeps it open
      if (d.open && S.openArea !== d.dataset.area) { S.openArea = d.dataset.area; render(); const el = main.querySelector(`details.area[data-area="${CSS.escape(S.openArea)}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }
      else if (!d.open && S.openArea === d.dataset.area) S.openArea = null;
    }));
    main.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { S.routeFilter = b.dataset.filter; render(); });

    const du = $('#dupes'); if (du) du.onchange = () => { S.run.dupes = du.checked; store.saveRun(); render(); };
    main.querySelectorAll('[data-got]').forEach(b => b.onclick = () => {
      const sid = +b.dataset.got, area = b.dataset.area;
      openEditor(null, { s: sid, lv: +b.dataset.lv, met: area, onSave: m => { setEnc(area, { s: sid, r: 'caught', key: m.key }); celebrateCatch(m.s, m.box); } });
    });
    main.querySelectorAll('[data-fail]').forEach(b => b.onclick = () => { setEnc(b.dataset.area, { s: +b.dataset.fail, r: 'failed' }); render(); });
    main.querySelectorAll('[data-skip]').forEach(b => b.onclick = () => { setEnc(b.dataset.skip, { r: 'skipped' }); render(); });
    main.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { setEnc(b.dataset.undo, null); render(); });
    main.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => { S.planBoss = +b.dataset.plan; go('fight'); });
    main.querySelectorAll('[data-best]').forEach(b => b.onclick = () => bestCatch(D.areas.find(a => a.n === b.dataset.best)));
    main.querySelectorAll('[data-gift]').forEach(b => b.onclick = () => openEditor(null, { s: +b.dataset.gift, lv: +b.dataset.lv, met: `${b.dataset.area} (gift)`, onSave: m => celebrateCatch(m.s, 'gift') }));
    main.querySelectorAll('[data-tmown]').forEach(b => b.onclick = () => {
      const t = +b.dataset.tmown, on = !tmsHave().includes(t);
      setTM(t, on); b.setAttribute('aria-pressed', on);
      store.saveRun();
    });
  }
  /** Encounter planner: which species here would help most in the next two big fights, as what it evolves into by then. */
  // ---------------- what to catch: team-aware, by encounter method, and whether to wait for a rod or Surf ----------------
  const VSV = { safe: 3, ok: 2, risky: 1, lose: 0 };
  /** How well your living Pokemon answer each Pokemon in a boss fight (the best of your party and box, at the fight's cap). */
  const ANSWERS = new Map();
  function teamAnswers(bi, skip) {
    const b = D.bosses[bi];
    const key = JSON.stringify([bi, skip || '', alive().map(m => [m.key, m.s, m.lv, m.nat, m.ab, m.it || 0, m.mv])]);
    if (ANSWERS.has(key)) return ANSWERS.get(key);
    const team = E.bossTeam(bi, b.cap);
    const mine = alive().filter(m => m.key !== skip).map(m => ({ m, spec: specOf(fightForm(m, b.cap)) }));
    const out = team.map(foe => {
      let best = 0, who = null;
      for (const x of mine) { const mu = E.matchup(Object.assign({}, x.spec, { entry: true }), Object.assign({}, foe, { entry: true })); const v = VSV[mu.verdict] - mu.risk; if (v > best) { best = v; who = x.m; } }
      return { foe, best, who };
    });
    if (ANSWERS.size > 60) ANSWERS.clear();
    ANSWERS.set(key, out);
    return out;
  }
  /** Your team against the next big fights: the Pokemon you have no safe answer to, and attack types most of your party is weak to. */
  function teamGaps(majors) {
    const gaps = [];
    for (const bi of majors) for (const a of teamAnswers(bi)) if (a.best < VSV.ok - 0.05) gaps.push({ bi, s: a.foe.s });
    const p = (party().length ? party() : alive()).map(m => E.sp(fightForm(m, D.bosses[majors[0]].cap).s)).filter(Boolean);
    const types = new Map();
    for (const bi of majors) for (const foe of E.bossTeam(bi, D.bosses[bi].cap)) for (const id of foe.mv) { const mv = E.mv(id); if (mv && mv.k !== 'X' && mv.p > 1) types.set(mv.t, true); }
    const weak = [...types.keys()].map(t => ({ t, n: p.filter(sp => E.typeEff(t, sp.t) >= 2).length })).filter(x => p.length && x.n >= Math.max(2, Math.ceil(p.length / 2))).sort((x, y) => y.n - x.n).slice(0, 3);
    return { gaps, weak, size: p.length };
  }
  /** How a species would add to your team in a boss fight, at its cap and evolved by then: the matchups it would win or save
   *  that your team doesn't already cover (and its plain total, for ties). */
  const CANDS = new Map();
  function candidateValue(sid, bi) {
    const b = D.bosses[bi];
    const key = sid + '|' + bi + '|' + tmsByFight(bi).join(',');
    let f = CANDS.get(key);
    if (!f) {
      const as = evolvedBy(sid, b.cap), sp = E.sp(as);
      const spec = { key: 'cand', s: as, lv: b.cap, nat: 0, ab: E.hardcoreAbility(sp.a[0], as), it: null, mv: [] };
      f = Object.assign({ as }, ADV.fightScore(spec, bi, tmsByFight(bi)));
      if (CANDS.size > 600) CANDS.clear();
      CANDS.set(key, f);
    }
    const ans = teamAnswers(bi);
    let gain = 0; const fills = [];
    f.per.forEach((x, k) => { const v = VSV[x.verdict] - x.risk, have = ans[k] ? ans[k].best : 0; if (v > have + 0.05) { gain += v - have; if (have < VSV.ok - 0.05 && v >= VSV.ok - 0.05) fills.push(x.foe); } });
    return { as: f.as, gain, total: f.score, fills };
  }
  /** When each way of meeting Pokemon opens: grass now; a rod once you've reached where it's handed out; Surf after the Soul Badge. */
  function methodOpen(kind, rod, P) {
    if (kind === 'land') return { now: true, label: 'Grass / cave', at: P.current };
    if (kind === 'rock') return { now: true, label: 'Rock Smash', at: P.current };
    if (kind === 'fish') {
      const where = ((D.rods || {})[rod] || [])[0];
      const k = where ? P.steps.findIndex(st => st.step.kind === 'areas' && st.step.areas.includes(where)) : -1;
      const now = k < 0 || k <= P.current || !!(S.run.enc || {})[where];
      return { now, label: rod, where, at: k < 0 ? P.current : k, why: where ? `the ${rod} (${where})` : `the ${rod}`, when: where ? `from ${where}` : '' };
    }
    // water: Surf, usable outside battle after the Soul Badge
    const soul = D.bosses.findIndex(b => b.ms === 'Soul Badge');
    const k = P.steps.findIndex(st => st.step.kind === 'fight' && st.step.g.members.includes(soul));
    return { now: S.run.beaten.some(i => D.bosses[i].ms === 'Soul Badge'), label: 'Surfing', at: k < 0 ? P.current : k + 1, why: 'Surf (after the Soul Badge)', when: 'after the Soul Badge' };
  }
  /** The two big fights after a point on the run path. */
  function majorsFrom(stepIndex) {
    const beaten = new Set(S.run.beaten), skipped = new Set(S.run.skipped || []);
    const st = FLOW.steps.slice(Math.max(stepIndex, runProgress().current)).find(s => s.kind === 'fight' && !s.g.members.some(i => beaten.has(i)) && !skipped.has(s.g.first));
    return ADV.upcomingMajor(st ? st.g.first : nextBoss(), 2);
  }
  /** Both time tables of a method merged: one row per species, with its chance by day and by night. */
  function mergedRows(t) {
    if (t.any) return t.any.map(([sid, lo, hi, pct, rod]) => ({ sid, lo, hi, rod, day: pct, night: pct, any: true }));
    const out = new Map();
    for (const time of ['day', 'night']) for (const [sid, lo, hi, pct, rod] of (t[time] || [])) {
      const k = sid + '|' + (rod || '');
      const r = out.get(k) || { sid, lo, hi, rod, day: 0, night: 0 };
      r.lo = Math.min(r.lo, lo); r.hi = Math.max(r.hi, hi); r[time] += pct;
      out.set(k, r);
    }
    return [...out.values()].sort((x, y) => (y.day + y.night) - (x.day + x.night));
  }
  function encRowsMerged(rows, owned, area) {
    return rows.map(r => {
      const sp = E.sp(r.sid); if (!sp) return '';
      const dupe = S.run.dupes !== false && owned.has(familyOf(r.sid));
      const when = r.any || r.day === r.night ? `${r.day}%` : !r.night ? `${r.day}% by day only` : !r.day ? `${r.night}% at night only` : `${r.day}% day · ${r.night}% night`;
      return `<div class="enc-row ${dupe ? 'dupe' : ''}">${icon(r.sid)}<div><div class="nm">${esc(sp.n)} ${typesHTML(sp.t)}${dupe ? '<span class="tag">dupe</span>' : ''}</div>
        <div class="meta">Lv ${r.lo === r.hi ? r.lo : r.lo + '–' + r.hi} · ${when}${r.rod ? ' · ' + esc(r.rod) : ''}${dupe ? '' : prepTagHTML(r.sid)}</div></div>
        <div class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn small" data-got="${r.sid}" data-lv="${r.hi}" data-area="${esc(area)}">Caught</button><button class="btn small ghost" data-fail="${r.sid}" data-area="${esc(area)}" aria-label="Didn't catch ${esc(sp.n)}">✕</button></div></div>`;
    }).join('');
  }
  /** What to do on a route: the best time of day, catch now or come back with a rod or Surf, and who to hope for. Every
   *  way of meeting Pokemon here is judged by what its species would add to your team in the next two big fights
   *  (for one you'll only have later, the two big fights after that). */
  function catchAdvice(a) {
    const P = runProgress(), owned = ownedFamilies();
    const times = areaHasTime(a) ? ['day', 'night'] : ['any'];
    const opts = [];
    for (const time of times) {
      const groups = new Map();
      for (const part of a.parts) for (const [kind, t] of Object.entries(part.k)) {
        const rows = t.any || (time === 'any' ? null : t[time]) || t.day || t.night || [];
        for (const r of rows) {
          const open = methodOpen(kind, kind === 'fish' ? r[4] : null, P);
          const g = groups.get(open.label) || { open, rows: new Map() };
          g.rows.set(r[0], (g.rows.get(r[0]) || 0) + r[3]);
          groups.set(open.label, g);
        }
      }
      for (const [label, g] of groups) {
        const majors = majorsFrom(g.open.now ? P.current : g.open.at);
        const total = [...g.rows.values()].reduce((x, y) => x + y, 0) || 1;
        const ranked = [...g.rows.entries()].map(([sid, pct]) => {
          let gain = 0, sum = 0, as = sid; const fills = [];
          for (const bi of majors) { const v = candidateValue(sid, bi); gain += v.gain; sum += v.total; as = v.as; fills.push(...v.fills.map(n => `${n} (${D.bosses[bi].n})`)); }
          const dupe = S.run.dupes !== false && owned.has(familyOf(sid));
          return { sid, as, pct: pct / total * 100, gain: dupe ? 0 : gain, sum, fills, dupe };
        }).sort((x, y) => (x.dupe - y.dupe) || (y.gain - x.gain) || (y.sum - x.sum));
        opts.push({ time, label, open: g.open, majors, ranked, expect: ranked.reduce((s, r) => s + r.pct / 100 * r.gain, 0) });
      }
    }
    const byExpect = (x, y) => y.expect - x.expect;
    const now = opts.filter(o => o.open.now).sort(byExpect), later = opts.filter(o => !o.open.now).sort(byExpect);
    const bestNow = now[0] || null, bestLater = later[0] || null;
    let time = 'any';
    if (times.length > 1 && bestNow) {
      const at = t => Math.max(0, ...now.filter(o => o.time === t).map(o => o.expect));
      const d = at('day'), n = at('night');
      if (Math.abs(d - n) > Math.max(0.3, 0.1 * Math.max(d, n))) time = d > n ? 'day' : 'night';
    }
    const pick = bestNow ? (time === 'any' ? bestNow : now.find(o => o.time === time) || bestNow) : null;
    // Waiting means fighting the next bosses without this Pokémon. With a small team a body now is worth a lot, and the
    // further away the rod or Surf is, the better the later catch has to be. Only a much better one, with a team of 4+.
    const n = alive().length;
    const body = n <= 2 ? 3 : n <= 3 ? 2 : n <= 5 ? 1 : 0.4;
    const chOf = k => ((FLOW.steps[Math.min(k, FLOW.steps.length - 1)] || {}).ch || 0);
    const far = bestLater ? Math.max(0, chOf(bestLater.open.at) - chOf(P.current)) : 0;
    const wait = bestLater && (!pick || (n >= 4 && bestLater.expect > (pick.expect + body) * 1.5 + 0.5 * far)) ? bestLater : null;
    return { opts, pick, wait, time, timed: times.length > 1, body, far };
  }
  const TIME_TEXT = { day: 'Go by day (4 AM–5 PM on your phone’s clock)', night: 'Go at night (5 PM–4 AM on your phone’s clock)', any: 'Any time of day' };
  /** The verdict for a route, in one or two sentences. */
  function catchLine(C) {
    const hope = o => o.ranked.filter(r => r.gain > 0.05).slice(0, 2).map(r => `${E.sp(r.sid).n} (${Math.round(r.pct)}%)`);
    if (C.wait) {
      const h = hope(C.wait);
      return `<b>Skip for now:</b> come back ${C.wait.label === 'Surfing' ? 'with Surf, after the Soul Badge' : `with the ${esc(C.wait.label)}${C.wait.open.where ? ` (from ${esc(C.wait.open.where)})` : ''}`}${h.length ? `, hoping for ${esc(h.join(' or '))}` : ''}.`;
    }
    if (!C.pick) return 'Nothing to meet here yet.';
    const h = hope(C.pick);
    const better = C.opts.filter(o => !o.open.now).sort((x, y) => y.expect - x.expect)[0];
    const small = better && better.expect > C.pick.expect * 1.3 + 0.4 && alive().length < 4 ? ` Better ones come ${better.label === 'Surfing' ? 'with Surf' : `with the ${esc(better.label)}`}, but your team is small: take one now.` : '';
    const how = C.pick.label === 'Grass / cave' ? '' : C.pick.label === 'Surfing' ? ' by surfing' : ` with the ${esc(C.pick.label)}`;
    if (!h.length) return `<b>${TIME_TEXT[C.time]}: catch now${how}.</b> Nothing here covers a gap in your team, but a backup is better than nothing.${small}`;
    return `<b>${TIME_TEXT[C.time]}: catch now${how}.</b> Hoping for ${esc(h.join(' or '))}.${small}`;
  }
  const CATCH = new Map();
  function catchKey(a) { return a.n + '|' + JSON.stringify([modeNow(), alive().map(m => [m.s, m.lv, m.mv]), S.run.beaten, Object.keys(S.run.enc || {}), tmsHave().length, S.run.dupes !== false]); }
  function catchFor(a) { const k = catchKey(a); if (!CATCH.has(k)) { if (CATCH.size > 200) CATCH.clear(); CATCH.set(k, catchAdvice(a)); } return CATCH.get(k); }
  /** Fill in the verdicts on the page, one route at a time, so it stays responsive. */
  // ---------------- TMs worth picking up: the ones your party's best moves use ----------------
  let WANTS = { key: '', map: null, busy: false };
  const wantsKey = () => JSON.stringify([modeNow(), nextBoss(), party().map(m => [m.s, m.lv, m.mv, m.nat, m.ab, !!m.noEvo]), S.run.tutors]);
  /** For each of your party: the TMs in its best four for the next big fights and later in the run (any TM, had or not).
   *  Map(TM index -> [{ key, name, boss }]). */
  function tmWants() {
    const key = wantsKey();
    if (WANTS.key === key && WANTS.map) return WANTS.map;
    const all = D.tms.map((_, i) => i), from = nextBoss(), out = new Map();
    for (const m of party()) {
      const spec = specOf(m);
      const mp = ADV.movePlan(spec, from, all, 2), rm = ADV.runMoves(spec, from, () => all, 2);
      for (const st of mp.steps.concat(rm.snaps)) for (const x of st.set) if (x.tm != null) {
        const l = out.get(x.tm) || [];
        if (!l.some(y => y.key === m.key)) l.push({ key: m.key, name: monShort(m), boss: D.bosses[st.boss].n });
        out.set(x.tm, l);
      }
    }
    WANTS = { key, map: out, busy: false };
    return out;
  }
  /** "Worth picking up: TM77 Thunder Punch (Gyarados for Misty)", or a placeholder filled in after the page shows. */
  function tmWantsLine(list) {
    if (WANTS.key !== wantsKey() || !WANTS.map) { setTimeout(fillWants, 30); return '<span class="muted">Checking which of these TMs your team would use…</span>'; }
    const have = new Set(tmsHave());
    const rows = list.filter(t => WANTS.map.has(t)).map(t => `<b>${tmName(t)} ${esc((E.mv(D.tms[t]) || {}).f || '')}</b>${have.has(t) ? ' (you have it)' : ''}: ${WANTS.map.get(t).slice(0, 3).map(w => `${esc(w.name)} for ${esc(w.boss)}`).join(', ')}`);
    return rows.length ? `Worth picking up: ${rows.join('; ')}.` : '<span class="muted">None of these TMs would make your party\'s best moves for the fights ahead.</span>';
  }
  function fillWants() {
    if (WANTS.busy || !main.querySelector('[data-tmwants]')) return;
    WANTS.busy = true;
    setTimeout(() => {
      try { tmWants(); } catch (e) { WANTS = { key: wantsKey(), map: new Map(), busy: false }; }
      main.querySelectorAll('[data-tmwants]').forEach(el => { el.innerHTML = tmWantsLine(el.dataset.tmwants.split(',').map(Number)); });
    }, 20);
  }
  function fillCatch() {
    const el = main.querySelector('[data-adv][data-pending="1"]');
    if (!el) return;
    setTimeout(() => {
      if (!el.isConnected) { fillCatch(); return; }
      const a = D.areas.find(x => x.n === el.dataset.adv);
      const html = a ? catchLine(catchFor(a)) + prepLine(a) : '';
      main.querySelectorAll(`[data-adv="${CSS.escape(el.dataset.adv)}"]`).forEach(x => { x.innerHTML = html; x.dataset.pending = '0'; });
      fillCatch();
    }, 20);
  }
  function catchLineHTML(a) {
    const k = catchKey(a);
    return CATCH.has(k) ? `<span class="adv" data-adv="${esc(a.n)}" data-pending="0">${catchLine(CATCH.get(k))}${prepLine(a)}</span>` : `<span class="adv" data-adv="${esc(a.n)}" data-pending="1"><span class="muted">Working out what to hope for here…</span></span>`;
  }
  /** The details behind a verdict: each way of meeting Pokemon here, by time of day, best species first. */
  function bestCatch(a) {
    const box = document.getElementById('best-' + encodeURIComponent(a.n)); if (!box) return;
    box.innerHTML = '<div class="note">Comparing every species here…</div>';
    setTimeout(() => {
      if (!box.isConnected) return;
      const C = catchFor(a);
      if (!C.opts.length) { box.innerHTML = '<p class="small" style="margin:0">No wild Pokémon here.</p>'; return; }
      const covers = r => { const u = [...new Set(r.fills.map(x => x.replace(/ \(.*\)$/, '')))]; return u.length > 2 ? `${u.slice(0, 2).join(', ')} and ${u.length - 2} more` : u.join(' and '); };
      const fmt = r => `<div class="slot catch-row">${icon(r.sid)}<div class="who"><span class="cr-n"><b>${esc(E.sp(r.sid).n)}</b>${r.as !== r.sid ? `<span class="small muted"> → ${esc(E.sp(r.as).n)}</span>` : ''}${r.dupe ? ' <span class="tag">dupe</span>' : ''}</span>
        <span class="small muted">${Math.round(r.pct)}% · ${r.fills.length ? 'answers ' + esc(covers(r)) : r.gain > 0.05 ? 'adds to what you have' : 'nothing your team lacks'}</span></div><span class="num">${r.gain > 0.05 ? '+' + r.gain.toFixed(1) : '—'}</span></div>`;
      const when = o => (o.time === 'any' ? '' : o.time === 'day' ? ' · day' : ' · night');
      box.innerHTML = `<div class="card catch-card" style="box-shadow:none;border-width:2px">
        ${C.opts.slice().sort((x, y) => (y.open.now - x.open.now) || (y.expect - x.expect)).map(o => `<details class="more" ${o === C.pick || o === C.wait ? 'open' : ''}><summary>${esc(o.label)}${when(o)}${o.open.now ? '' : ` · later${o.open.when ? ', ' + esc(o.open.when) : ''}`} · expected +${o.expect.toFixed(1)}</summary>
          <div class="section" style="margin-top:6px">${o.ranked.slice(0, 4).map(fmt).join('')}<div class="small muted">Judged for ${o.majors.map(i => esc(D.bosses[i].n)).join(' and ')}.</div></div></details>`).join('')}
        <p class="note" style="margin:0">The number is what a species adds to your team: matchups against those bosses' exact teams that it wins or saves and your Pokémon don't, at the level cap, evolved by level-up where it would be by then. “Expected” weighs each species by how often it appears.</p></div>`;
    }, 30);
  }
  /** Your team's gaps for the catch step: what the next big fights have that you can't answer yet. */
  function gapsHTML() {
    if (!alive().length) return '';
    const majors = ADV.upcomingMajor(nextBoss(), 2);
    if (!majors.length) return '';
    const G = teamGaps(majors);
    const byBoss = majors.map(bi => ({ bi, list: G.gaps.filter(g => g.bi === bi) })).filter(x => x.list.length);
    return `<div class="gaps"><div class="lbl">Your team vs ${majors.map(i => esc(D.bosses[i].n)).join(' and ')}: no safe answer yet to</div>
      ${byBoss.length ? byBoss.map(x => { const n = E.bossTeam(x.bi, D.bosses[x.bi].cap).length; return `<div class="gap-row"><b class="small">${esc(D.bosses[x.bi].n)}</b><span class="gap-icons">${x.list.map(g => `<span title="${esc(E.sp(g.s).n)}" role="img" aria-label="${esc(E.sp(g.s).n)}">${icon(g.s)}</span>`).join('')}</span><span class="small muted">${x.list.length === n ? `all ${n}` : `${x.list.length} of ${n}`}${x.list.length <= 2 ? ': ' + x.list.map(g => esc(E.sp(g.s).n)).join(', ') : ''}</span></div>`; }).join('') : '<div class="small">nobody: you have a safe answer to every Pokémon in both fights.</div>'}
      ${G.weak.length ? `<div class="small">Weak spots: ${G.weak.map(w => `${typeChip(w.t)} ${w.n} of ${G.size} weak`).join(', ')}.</div>` : ''}
      <div class="note">Each route below says what to hope for there, judged against this.</div></div>`;
  }

  // ---------------- what to catch for a fight: everything you can get before it, ranked against its team ----------------
  const PREPV = new Map();   // fight, difficulty, your TMs and the items in reach -> { vals: Map(sid -> ADV.prepValue), running, wait }
  const MEET_LABEL = { land: 'grass', rock: 'Rock Smash', water: 'surfing' };
  const PF_WORD = { safe: 'beats it safely', ok: 'beats it', risky: 'risky', lose: 'loses' };
  /** The step on the run path a fight is on (-1: not on it). */
  function stepOfFight(bi) { const g = FLOW.groupOf(bi); return g ? FLOW.steps.findIndex(s => s.kind === 'fight' && s.g === g) : -1; }
  /** Everything you can still get before a fight (flow.js sourcesBefore) and the scores worked out so far. */
  function prepState(bi) {
    const k = stepOfFight(bi);
    if (k < 0) return null;
    const src = FLOW.sourcesBefore(k, S.run);
    const jk = [modeNow(), bi, tmsByFight(bi).join(','), [...src.items].sort((a, b) => a - b).join(',')].join('|');
    let job = PREPV.get(jk);
    if (!job) { job = { vals: new Map(), running: false, wait: [] }; PREPV.set(jk, job); if (PREPV.size > 8) PREPV.delete(PREPV.keys().next().value); }
    return { bi, src, job, todo: [...src.species.keys()].filter(sid => !job.vals.has(sid)) };
  }
  /** Score what's left a slice at a time (a couple of hundred species: the page stays responsive), then call done. */
  function prepFill(bi, done) {
    const P = prepState(bi); if (!P) return;
    if (!P.todo.length) { if (done) done(); return; }
    if (done) P.job.wait.push(done);
    if (P.job.running) return;
    P.job.running = true;
    const total = P.src.species.size, opts = { items: P.src.items, tms: tmsByFight(bi) };
    const slice = () => {
      const t = performance.now();
      while (P.todo.length && performance.now() - t < 35) {
        const sid = P.todo.shift();
        let v = null;
        try { v = ADV.prepValue(sid, bi, opts); } catch (e) { v = null; }
        P.job.vals.set(sid, v);
      }
      document.querySelectorAll(`[data-prep-progress="${bi}"]`).forEach(el => { el.textContent = `Scoring ${total - P.todo.length} of ${total} Pokémon…`; });
      if (P.todo.length) { setTimeout(slice, 0); return; }
      P.job.running = false;
      P.job.wait.splice(0).forEach(f => { try { f(); } catch (e) { /* the page moved on */ } });
    };
    setTimeout(slice, 0);
  }
  /** The ranking: what each would add to your team in this fight (matchups it wins or saves that your Pokémon don't; with
   *  no team yet, all of them), dupes last. null while it's still being worked out. */
  function prepRows(bi) {
    const P = prepState(bi); if (!P || P.todo.length) return null;
    const ans = alive().length ? teamAnswers(bi) : [];
    const owned = ownedFamilies();
    const rows = [];
    for (const [sid, where] of P.src.species) {
      const v = P.job.vals.get(sid); if (!v) continue;
      let gain = 0; const fills = [];
      v.per.forEach((x, k) => { const have = ans[k] ? ans[k].best : 0; if (x.v > have + 0.05) { gain += x.v - have; if (have < VSV.ok - 0.05 && x.v >= VSV.ok - 0.05) fills.push(x.foe); } });
      const dupe = S.run.dupes !== false && owned.has(familyOf(sid));
      rows.push({ sid, v, where, gain: dupe ? 0 : gain, fills, dupe });
    }
    rows.sort((a, b) => (a.dupe - b.dupe) || (b.gain - a.gain) || (b.v.score - a.v.score));
    return { rows, src: P.src };
  }
  function trainerLabel(id) { const b = D.bosses.find(x => x.id === id); return b ? `${b.cls} ${b.n}${b.loc ? ' (' + b.loc[0] + ')' : ''}` : 'an optional fight'; }
  /** Where to get one: the area, how and how often, and what opens the area if it's off the path. */
  function prepWhere(x) {
    const via = x.via === true ? ', open early' : x.via != null ? `, once you beat ${trainerLabel(x.via)}` : '';
    if (x.how === 'gift' || x.how === 'egg') return `${x.area} ${x.how}${via}`;
    return `${x.area} · ${MEET_LABEL[x.how] || x.how} ${x.pct}%${via}`;
  }
  const aAn = n => (/^[AEIOU]/.test(n) ? 'an ' : 'a ') + n;
  function prepRowHTML(r, src, team) {
    const v = r.v, sp = E.sp(r.sid), to = E.sp(v.as);
    const itemAt = v.item ? ((D.itemWhere || {})[v.item] || []).find(([n]) => src.areas.has(n)) : null;
    const evo = v.as !== r.sid ? ` → ${to.n}${v.item ? ` with ${aAn(E.itemName(v.item))}${itemAt ? ' (' + itemAt[0] + ')' : ''}` : ''}` : '';
    const ab = v.abilities.length > 1 && Math.abs(v.abilities[0].score - v.abilities[1].score) > 1.5 ? v.abilities.slice().sort((a, b) => b.score - a.score)[0].ab : null;
    const where = r.where.slice().sort((a, b) => (b.pct - a.pct) || ((a.via != null) - (b.via != null))).slice(0, 3).map(prepWhere).join('; ');
    const foes = v.per.map((x, k) => `<span class="pf v-${x.verdict}" title="${esc(x.foe)}: ${PF_WORD[x.verdict]}" role="img" aria-label="${esc(x.foe)}: ${PF_WORD[x.verdict]}">${icon(team[k] ? team[k].s : 0) || esc(x.foe)}</span>`).join('');
    return `<div class="slot catch-row prep-row">${icon(r.sid)}<div class="who"><span class="cr-n"><b>${esc(sp.n)}</b>${evo ? `<span class="small muted">${esc(evo)}</span>` : ''}${r.dupe ? ' <span class="tag">dupe</span>' : ''}</span>
      <span class="small muted">${esc(where)}</span>
      <span class="prep-foes">${foes}</span>${ab ? `<span class="small">Much better with ${esc(ab)} (you get one of its two abilities at random).</span>` : ''}</div>
      <span class="num">${r.gain > 0.05 ? '+' + r.gain.toFixed(1) : '—'}</span></div>`;
  }
  /** Which team the list is for: in a fight with versions, the one you picked here, else the one you'll face. */
  function prepVersion(bi) {
    const g = FLOW.groupOf(bi);
    if (!g || g.members.length < 2) return bi;
    const pick = (S.prepVer || {})[g.first];
    return pick != null && g.members.includes(pick) ? pick : fightOf(g);
  }
  function prepBodyHTML(bi) {
    const b = D.bosses[bi], g = FLOW.groupOf(bi), R = prepRows(bi);
    const team = E.bossTeam(bi, b.cap);
    const vers = g && g.members.length > 1 ? `<div class="chips" role="group" aria-label="Which team">${g.members.map(i => `<button class="chipbtn" data-prepver="${i}" data-g="${g.first}" aria-pressed="${i === bi}">${esc(variantLabel(g, i))} (${E.bossTeam(i, D.bosses[i].cap).length})</button>`).join('')}</div>` : '';
    const wx = b.wx ? { Rain: ', in the rain', Sun: ', in harsh sun', Sand: ', in the sandstorm' }[b.wx] || '' : '';
    const intro = `<p class="small" style="margin:0">Everything you can still get before ${esc(b.n)} (wild Pokémon on the routes before ${esc(b.n)} and those you can reach early, gifts and eggs), ranked by what each would add to ${alive().length ? 'your team' : 'a team'} here: one on one against each of ${esc(b.n)}’s Pokémon at the level cap (Lv ${b.cap})${wx}, evolved as far as it gets by then, with its own level-up moves${tmsByFight(bi).length ? ' and the TMs you can have by then' : ''}.</p>`;
    if (!R) return vers + intro + `<p class="note" data-prep-progress="${bi}" style="margin:0">Scoring every Pokémon you can get…</p>`;
    const shown = S.prepAll ? R.rows : R.rows.slice(0, 12);
    const tagOn = S.run.prep === (g ? g.first : bi);
    return vers + intro + `<div class="prep-legend small muted"><span class="pf v-safe">safe</span><span class="pf v-ok">wins</span><span class="pf v-risky">risky</span><span class="pf v-lose">loses</span> against each of their Pokémon, in order: ${team.map(t => esc(E.sp(t.s).n)).join(', ')}</div>
      <div class="section" style="gap:6px">${shown.map(r => prepRowHTML(r, R.src, team)).join('') || '<div class="small">Nothing left to catch before this fight.</div>'}</div>
      <div class="row">${R.rows.length > 12 ? `<button class="btn small" id="prep-all">${S.prepAll ? 'Show the top 12' : `Show all ${R.rows.length}`}</button>` : ''}${S.example ? '' : `<button class="btn small${tagOn ? ' primary' : ''}" data-preptag="${g ? g.first : bi}" aria-pressed="${tagOn}">${tagOn ? `Marked on the routes ✓` : 'Mark these on the routes'}</button>`}</div>
      <p class="note" style="margin:0">The number is what it adds: matchups against this team it wins or saves that ${alive().length ? 'your Pokémon don’t' : 'nothing else covers yet'}. Neutral nature; both of its regular abilities are played and averaged, since you get one at random; a stone or other item counts when you can find it before the fight.${tagOn ? ' Each route’s card now says which of these it has.' : ''}</p>`;
  }
  /** The card on a fight's page and on Plan any fight. Scoring starts when you open it. */
  function prepHTML(bi, open) {
    if (!FLOW || stepOfFight(bi) < 0) return '';
    const v = prepVersion(bi), b = D.bosses[v];
    return `<details class="more card prep-card" id="prep-card" data-prep="${v}" ${open ? 'open' : ''}><summary>What to catch for ${esc(b.n)}</summary><div class="prep-body">${open ? prepBodyHTML(v) : ''}</div></details>`;
  }
  /** Fill the card (once its scores are in) and wire its buttons. */
  function wirePrep() {
    const card = $('#prep-card'); if (!card) return;
    const fill = () => {
      if (!card.isConnected || !card.open) return;
      const bi = +card.dataset.prep, body = card.querySelector('.prep-body');
      body.innerHTML = prepBodyHTML(bi);
      body.querySelectorAll('[data-prepver]').forEach(btn => btn.onclick = () => { S.prepVer = Object.assign({}, S.prepVer, { [btn.dataset.g]: +btn.dataset.prepver }); card.dataset.prep = btn.dataset.prepver; fill(); });
      const all = body.querySelector('#prep-all'); if (all) all.onclick = () => { S.prepAll = !S.prepAll; fill(); };
      const tag = body.querySelector('[data-preptag]');
      if (tag) tag.onclick = () => { const g = +tag.dataset.preptag; S.run.prep = S.run.prep === g ? null : g; store.saveRun(); fill(); flash(S.run.prep != null ? `Each route now shows its best catches for ${D.bosses[g].n}.` : 'Route marks off.'); };
      if (!prepRows(bi)) prepFill(bi, fill);
    };
    card.addEventListener('toggle', fill);
    if (card.open) fill();
  }
  // ---- the fight you're getting ready for, marked on the routes ----
  /** The fight you asked the routes to mark (its version you'll face), unless it's behind you. */
  function prepTarget() {
    if (S.run.prep == null || !FLOW) return null;
    const g = FLOW.groupOf(S.run.prep);
    if (!g || g.members.some(i => S.run.beaten.includes(i))) return null;
    return prepVersion(g.first);
  }
  /** The top picks for that fight, by species: rank (1 = best), once its scores are in; else starts them and redraws. */
  function prepRanks() {
    const bi = prepTarget(); if (bi == null) return null;
    const R = prepRows(bi);
    if (!R) { prepFill(bi, () => { if (S.screen === 'run' || S.screen === 'areas') render(); }); return null; }
    const out = new Map();
    let k = 0;
    for (const r of R.rows) { if (r.dupe || r.gain <= 0.05) continue; if (++k > 12) break; out.set(r.sid, k); }
    return { bi, ranks: out };
  }
  function prepTagHTML(sid) {
    const P = prepRanks(); if (!P || !P.ranks.has(sid)) return '';
    return `<span class="tag prep" title="One of the best catches for ${esc(D.bosses[P.bi].n)}">#${P.ranks.get(sid)} for ${esc(D.bosses[P.bi].n)}</span>`;
  }
  /** One line on a route: which of the top picks for that fight live here. */
  function prepLine(a) {
    const P = prepRanks(); if (!P) return '';
    const here = areaSpecies(a).filter(sid => P.ranks.has(sid)).sort((x, y) => P.ranks.get(x) - P.ranks.get(y));
    if (!here.length) return '';
    return ` <span class="prep-line">For ${esc(D.bosses[P.bi].n)}: ${here.slice(0, 3).map(sid => `<b>${esc(E.sp(sid).n)}</b> (#${P.ranks.get(sid)})`).join(', ')}.</span>`;
  }

  // ---------------- YOUR RUN: the whole run as one path, step by step ----------------
  // Start → starter → catch on the new routes → the next fight (get ready, plan, play it, log it) → new routes → …
  // Steps you've done fold into one line; the step to do now is open; chapters follow the level caps (flow.js).
  let lastNow = null;
  function starterEntry() { return TIERS && TIERS.starters && S.run.starter ? TIERS.starters.find(x => x.s === S.run.starter) || null : null; }
  /** Which team you'll face in a fight with versions: your pick, else your rival's from your starter. */
  function fightOf(g) { const st = starterEntry(); return FLOW.chosenFight(g, S.run, st ? st.rival : null); }
  function topLevel() { const p = party().length ? party() : alive(); return Math.max(1, ...p.map(m => m.lv)); }
  function runProgress() { return FLOW.progress(S.run, { starterKnown: S.roster.some(m => /starter/i.test(m.met || '')) }); }
  function scrollToNow() { const el = $('#now'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  function monShort(m) { return m.nick || (E.sp(m.s) || {}).n || '?'; }
  function partyStrip(cap) {
    return `<div class="party-strip">${party().map(m => `<button class="pmon" data-edit="${esc(m.key)}" aria-label="Edit ${esc(monName(m))}">${icon(m.s, 'hop')}<span class="nm">${esc(monShort(m))}</span><span class="lv${m.lv > cap ? ' over' : m.lv < cap ? ' under' : ''}">Lv ${m.lv}</span></button>`).join('')}</div>`;
  }

  let entering = false;
  // ---------------- the run, one screen at a time ----------------
  // Each step of the path becomes pages: the start, your starter, then each new area (and its trainers) on a page of
  // its own, then the fight (get ready, plan, battle, result). Back and Next walk them; your place is saved with the run.
  function runPages(P) {
    const pages = [];
    const cur = P.current < P.steps.length ? P.steps[P.current] : null;
    const curCh = cur ? cur.step.ch : -1;
    P.steps.forEach((st, k) => {
      const s = st.step;
      if ((k > P.current && s.ch !== curCh) || (s.post && !S.run.postgame && s.kind !== 'champion')) return;
      const base = { k, st, ch: s.ch };
      if (s.kind === 'areas') {
        for (const n of s.areas) {
          const a = D.areas.find(x => x.n === n); if (!a) continue;
          pages.push(Object.assign({ id: 'area:' + n, kind: 'area', area: a, label: n }, base));
          const cap = (FLOW.chapters[s.ch] || {}).cap || capNow();
          if (trainersNow(a, cap).length) pages.push(Object.assign({ id: 'trainers:' + n, kind: 'trainers', area: a, cap, label: 'Trainers: ' + n }, base));
        }
      } else if (s.kind === 'fight') pages.push(Object.assign({ id: s.id, kind: 'fight', label: D.bosses[fightOf(s.g)].n }, base));
      else pages.push(Object.assign({ id: s.id, kind: s.kind, label: s.kind === 'start' ? 'Start' : s.kind === 'starter' ? 'Starter' : 'Champion' }, base));
    });
    return { pages, cur };
  }
  const trainerState = b => ((S.run.tr || {})[b.id] || '');
  function pageDone(pg) {
    if (pg.kind === 'area') return !FLOW.isWild(pg.area.n) || !!(S.run.enc || {})[pg.area.n];
    if (pg.kind === 'trainers') return trainersNow(pg.area, pg.cap).every(b => trainerState(b));
    return pg.st.done || pg.st.passed;
  }
  /** Where you are: your saved place in the step you're on, else its first page still to do. */
  function herePage(pages, P) {
    const inStep = pages.filter(pg => pg.k === P.current);
    const at = inStep.find(pg => pg.id === S.run.at);
    if (at) return pages.indexOf(at);
    const todo = inStep.find(pg => !pageDone(pg)) || inStep[0];
    return todo ? pages.indexOf(todo) : pages.length - 1;
  }
  function renderRun() {
    if (!store.ready && !S.example) { main.innerHTML = '<div class="empty">Loading your run…</div>'; return; }
    const P = runProgress();
    const R = runPages(P), pages = R.pages;
    const here = herePage(pages, P);
    let vi = S.view ? pages.findIndex(pg => pg.id === S.view) : -1;
    if (vi < 0 || vi >= here) { vi = here; S.view = null; }
    const pg = pages[vi];
    entering = lastNow !== (pg && pg.id);
    const wiped = !S.example && S.roster.length > 0 && !alive().length;
    let html = '';
    if (S.example) html += `<div class="banner" style="display:grid;gap:8px"><span>This is the example team: nothing is saved and it isn't part of a run.</span><div><button class="btn small" id="ex-clear">Clear the example</button></div></div>`;
    html += runHeadHTML();
    if (wiped) html += wipeHTML();
    if (pg) {
      html += pagerHTML(pages, vi, here, P);
      html += `<section class="runpage${entering ? ' enter' : ''}" id="now" data-page="${esc(pg.id)}">${pageBodyHTML(pg, P)}</section>`;
      html += pageNavHTML(pages, vi, here, P);
    }
    html += `<details class="more overview" id="overview" ${S.overviewOpen ? 'open' : ''}><summary>The whole run, step by step</summary>${pathHTML(P, wiped, true)}</details>`;
    main.innerHTML = html;
    wireRun();
    wirePages(pages, vi, here, P);
    if (lastNow != null && pg && lastNow !== pg.id) setTimeout(() => keepInView($('#pager')), 60);
    lastNow = pg ? pg.id : null;
  }
  /** Chapter, where this page sits in it (a dot per page), and its name. */
  function pagerHTML(pages, vi, here, P) {
    const pg = pages[vi];
    const c = FLOW.chapters[pg.ch];
    const inCh = pages.filter(x => x.ch === pg.ch);
    const dots = inCh.map(x => {
      const i = pages.indexOf(x);
      const cls = i === vi ? 'on' : i === here ? 'here' : pageDone(x) || i < here ? 'done' : '';
      return `<button class="pdot ${cls}" data-goto="${esc(x.id)}" aria-label="${esc(x.label)}" ${i > here ? 'disabled' : ''}></button>`;
    }).join('');
    const n = inCh.indexOf(pg) + 1;
    return `<div class="pager" id="pager"><div class="row"><span class="ch-cap">Cap ${c ? c.cap : capNow()}</span><span class="grow small muted">${c ? esc(FLOW.chapterTitle(c)) : ''}</span><span class="small muted">${n} of ${inCh.length}</span></div>
      <div class="pdots">${dots}</div>${vi < here ? `<div class="row small"><span class="grow muted">Looking back: you're at <b>${esc(pages[here].label)}</b>.</span><button class="btn small" data-goto="${esc(pages[here].id)}">Back to where you are</button></div>` : ''}</div>`;
  }
  function pageBodyHTML(pg, P) {
    if (pg.kind === 'start') return startHTML();
    if (pg.kind === 'starter') return starterHTML();
    if (pg.kind === 'champion') return championHTML();
    if (pg.kind === 'area') return areaPageHTML(pg, P);
    if (pg.kind === 'trainers') return S.trainerBi != null && D.bosses[S.trainerBi] && (D.bosses[S.trainerBi].areas || []).includes(pg.area.n) ? trainerFightHTML(S.trainerBi, pg.area) : trainersPageHTML(pg);
    if (pg.st.done || pg.st.passed) return `<div class="card"><h2>${esc(pg.label)}</h2>${reviewHTML(pg.st)}</div>`;
    return fightHTML(pg.st, P);
  }
  /** Back and Next: Next on the page you're at moves you on (an area left without an encounter stays open for later). */
  function pageNavHTML(pages, vi, here, P) {
    const pg = pages[vi];
    const back = vi > 0 ? `<button class="btn" data-pnav="back" aria-label="Back to ${esc(pages[vi - 1].label)}">← Back</button>` : '<span></span>';
    // a fight moves on when you log it; the start and the starter when you've done them
    if (vi === here && (pg.kind === 'fight' || pg.kind === 'start' || pg.kind === 'starter' || pg.kind === 'champion')) return vi > 0 ? `<div class="pnav">${back}</div>` : '';
    if (S.trainerBi != null && pg.kind === 'trainers') return '';
    const next = pages[vi + 1];
    const nextLabel = vi < here ? (next ? next.label : '') : next ? next.label : (() => { const nf = P.steps.slice(P.current + 1).find(x => x.step.kind === 'fight'); return nf ? D.bosses[fightOf(nf.step.g)].n : 'the next step'; })();
    const why = vi === here && pg.kind === 'area' && FLOW.isWild(pg.area.n) && !(S.run.enc || {})[pg.area.n] ? '<span class="note">No encounter logged here: it stays open for later.</span>' : '';
    return `<div class="pnav">${back}<button class="btn primary" data-pnav="next">Next: ${esc(nextLabel)} →</button></div>${why}`;
  }
  function wirePages(pages, vi, here, P) {
    const pg = pages[vi];
    const go2 = id => { const i = pages.findIndex(x => x.id === id); if (i < 0) return; S.trainerBi = null; if (i >= here) { S.view = null; if (pages[i].k === P.current) S.run.at = id; } else S.view = id; render(); keepInView($('#pager')); };
    main.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => go2(b.dataset.goto));
    main.querySelectorAll('[data-pnav]').forEach(b => b.onclick = () => {
      if (b.dataset.pnav === 'back') { if (vi > 0) go2(pages[vi - 1].id); return; }
      if (vi < here) { go2(pages[vi + 1].id); return; }
      // moving on from where you are
      const next = pages[vi + 1];
      if (next && next.k === pg.k) { S.run.at = next.id; S.view = null; S.trainerBi = null; render(); keepInView($('#pager')); store.saveRun(); return; }
      if (pg.st.step.kind === 'areas') S.run.passed = [...new Set((S.run.passed || []).concat(pg.st.step.id))];
      S.run.at = null; S.view = null; S.trainerBi = null; S.extraArea = null; S.openArea = null;
      render(); keepInView($('#pager')); store.saveRun();
    });
    const ov = $('#overview'); if (ov) ov.addEventListener('toggle', () => { S.overviewOpen = ov.open; });
  }
  function areaPageHTML(pg, P) {
    const a = pg.area, s = pg.st.step;
    const wild = FLOW.isWild(a.n);
    const older = FLOW.stillOpen(S.run, s.k).filter(n => !s.areas.includes(n));
    const card = (n, pin) => areaCard(D.areas.find(x => x.n === n), FLOW.needOf(n), pin);
    const first = s.areas.find(n => FLOW.isWild(n)) === a.n;
    let h = `<p class="small muted" style="margin:0">${wild ? 'Only your first encounter here counts: tap <b>Caught</b> on what you got, or <b>✕</b> if it fainted or fled. Not here yet, or waiting for a rod or Surf? Tap Next: it stays open for later.' : 'No wild Pokémon here: just items, gifts and one-time encounters.'}</p>`;
    if (first && pg.k === P.current) h += whereNextHTML(pg.st, false);
    h += card(a.n, true);
    if (wild && !s.post) h += `<details class="more small"><summary>What your team still needs</summary>${gapsHTML()}</details>`;
    if (older.length && first) h += `<details class="more" id="older" ${S.olderOpen ? 'open' : ''}><summary>Still open from earlier (${older.length})</summary><div class="section" style="margin-top:8px">${older.map(n => card(n)).join('')}</div></details>`;
    if (first) h += earlyHTML(s, older) + sideNowHTML(s);
    if (first) h += otherAreaHTML(s, older);
    return h;
  }
  /** Areas the story order puts later that you can already reach (the ROM's maps say so), some behind an optional fight. */
  function earlyHTML(s, older) {
    const here = s.areas || [];
    const early = FLOW.openEarly(S.run, s.k).filter(x => !here.includes(x.area) && !older.includes(x.area));
    if (!early.length) return '';
    const chains = [...new Set(early.filter(x => x.chain.length).map(x => x.chain.join(',')))];
    const open = early.filter(x => !x.chain.length);
    let body = '';
    if (open.length) body += `<p class="small" style="margin:0">You can already walk there and meet wild Pokémon, though the story takes you later:</p>${open.map(x => areaCard(D.areas.find(a => a.n === x.area), FLOW.needOf(x.area))).join('')}`;
    for (const c of chains) {
      const ts = c.split(',').map(Number), list = early.filter(x => x.chain.join(',') === c).map(x => x.area);
      const who = ts.map(t => `<b>${esc(trainerName(t))}</b>`).join(', then ');
      body += `<p class="small" style="margin:8px 0 0">Win the optional fight${ts.length > 1 ? 's' : ''} with ${who} and these open: ${list.map(esc).join(', ')}.</p>${list.map(n => areaCard(D.areas.find(a => a.n === n), FLOW.needOf(n))).join('')}`;
    }
    return `<details class="more" id="early" ${S.earlyOpen ? 'open' : ''}><summary>Open early (${early.length}): you don't have to go in order</summary><div class="section" style="margin-top:8px">${body}</div></details>`;
  }
  /** "Rocket Grunt (Cerulean City)": a fight by its trainer id. */
  function trainerName(t) { const b = D.bosses.find(x => x.id === t); return b ? `${b.cls} ${b.n}${b.loc && b.loc.length ? ` (${b.loc[0]})` : ''}` : 'a fight'; }
  /** A gift the world data reaches: the Pokemon, and where the ROM's scripts hand it out. */
  function giftText(r) {
    if (r.k === 'puzzle') return TRIAL_NAMES[r.w] || 'a puzzle battle';
    const [sid, lv, kind] = r.w, sp = E.sp(sid);
    const fk = kind === 'egg' ? 'e' : 'g';
    let area = null;
    for (const [n, f] of Object.entries(D.finds || {})) if ((f.g || []).some(([k2, s2, l2]) => k2 === fk && s2 === sid && (fk === 'e' || l2 === lv))) { area = n; break; }
    return `${kind === 'egg' ? `${sp ? sp.n : '?'} egg` : `${sp ? sp.n : '?'}${lv ? ` Lv ${lv}` : ''}`}${area ? ` (${area})` : ''}`;
  }
  /** Gifts worth listing: Pokemon, and trials that aren't the same gift again. */
  function giftsShown(list) {
    const mons = list.filter(r => r.k === 'mon');
    return mons.concat(list.filter(r => r.k === 'puzzle' && !mons.some(m => m.m === r.m)));
  }
  function teamLevels(bi) {
    const t = E.bossTeam(bi, topLevel()).map(m => m.lv);
    const lo = Math.min(...t), hi = Math.max(...t);
    return `${t.length} Pokémon, Lv ${lo}${hi > lo ? '–' + hi : ''}`;
  }
  // ---------------- Where to next, by the odds: each way you could go, played out to the next big fight ----------------
  const ROUTE_RUNS = 120;
  let ROUTE = { key: '' };   // { key, state: 'building' | 'running' | 'done' | 'failed' | 'none', frac, text, meta, res, ctl }
  const pause = () => new Promise(r => setTimeout(r, 0));
  /** A simulated chance as a whole percent ("<1" and ">99" when it isn't quite 0 or 100). */
  const pc = p => { const x = 100 * p; return x <= 0 ? '0' : x >= 100 ? '100' : x < 1 ? '<1' : x > 99 ? '>99' : String(Math.round(x)); };
  /** How an option did against going straight on the same battles: 1 ahead, -1 behind, 0 too close to call. */
  function routeCall(R, id) {
    if (!R || R.state !== 'done') return null;
    const i = R.meta.options.findIndex(m => m.id === id);
    if (i <= 0) return null;
    const d = SIM.paired(R.res.options[i].u, R.res.options[0].u);
    return { i, r: R.res.options[i], base: R.res.options[0], way: d.mean > 2 * d.se && d.mean > 0.01 ? 1 : d.mean < -2 * d.se && d.mean < -0.01 ? -1 : 0 };
  }
  /** One line for the route card: what the Coach's route does to your odds in the next big fight. */
  function routeVerdictHTML(R) {
    if (!R || !R.state || R.state === 'none' || R.state === 'failed') return '';
    if (R.state !== 'done') return '<span class="muted">Working out what this route does to your odds in the next big fight…</span>';
    const c = routeCall(R, 'route'), big = D.bosses[R.meta.big];
    if (!c) return '';
    if (R.res.options.every(o => o.pWin < 0.05)) return `<b>By the odds:</b> whichever way you go, your team as it is now doesn’t beat ${esc(big.n)} yet. It needs stronger Pokémon or better moves before the badge (your battle plan for it works the six and lead out in full).`;
    const from = pc(c.base.pWin), to = pc(c.r.pWin);
    return c.way > 0 ? `<b>By the odds:</b> this route raises your chance to beat ${esc(big.n)} from ${from}% to ${to}%, the risk on the way included.`
      : c.way < 0 ? `<b>By the odds:</b> this route lowers your chance to beat ${esc(big.n)} from ${from}% to ${to}%: the fights on the way cost more than what they open. Going straight is safer for now.`
      : `<b>By the odds:</b> this route makes little difference to your chance to beat ${esc(big.n)} (${from}% going straight, ${to}% this way).`;
  }
  /** One of yours (or a catch, or a gift) as it would go into a big fight: at the cap, evolved by level by then, with its
   *  best four for that fight (ADV.fourFor) from what it knows, the level-up moves it learns on the way there (and the
   *  older ones once you have the Move Relearner), the TMs you'd have (tms) and tutors. */
  function readyFor(spec, bi, team, tms) {
    const at = ADV.atFight(spec, bi);
    const known = (at.mv || []).filter(id => E.mv(id));
    const rl = hasRelearner() !== false;
    const pool = ADV.available(at, at.lv, tms).filter(x => known.includes(x.id) || x.tm != null || x.tutor || (x.lv != null && (rl || x.lv > spec.lv)));
    const set = ADV.fourFor(at, team, pool, known, !!D.bosses[bi].dbl);
    return Object.assign({}, at, { mv: set.length ? set.map(x => x.id) : known });
  }
  /** What the odds for Where to next depend on. */
  function routeKey(O, sug, hand) {
    return JSON.stringify([modeNow(), O.next.g.first, sug ? sug.items : null, hand ? hand.first : null, tmsHave(), S.run.dupes !== false, !!S.run.tutors,
      S.run.beaten.slice().sort((a, b) => a - b), Object.keys(S.run.enc || {}).sort(),
      alive().map(m => [m.key, m.s, m.lv, m.nat, m.ab, m.it || 0, m.mv, m.noEvo ? 1 : 0, m.iv || 0, m.ev || 0])]);
  }
  /** What to play out (SIM.routeOdds): your Pokemon as they are now; the optional fights on the way (their levels as
   *  they'd be now); the next big fight with yours at its cap; and each way you could go: straight there; the Coach's
   *  route (each fight, the catches in the areas it opens with the method and time your Coach picks there, dupes left
   *  out, its gifts and the TMs it opens); only the catches that need no fight; the optional fight you're at, now.
   *  { input, meta } or null. Works a little at a time so the page stays responsive. */
  async function routeInput(O, sug, hand) {
    const big = fightOf(O.next.g), B = D.bosses[big], cap = B.cap;
    const live = alive();
    if (!live.length) return null;
    const top = planTop();
    const teamOf = (bi, lv) => E.bossTeam(bi, lv).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    const bigTeam = teamOf(big, cap), bigRule = bossRule(big);
    const now = live.map(m => specOf(m, { label: monName(m) }));
    const step = FLOW.steps.find(st => st.kind === 'fight' && st.g === O.next.g);
    const src = step ? tmSources(step.k) : new Map(), base = tmsByFight(big);
    // the TMs by the big fight, and those the fights on a route open (a TM behind an optional fight)
    const tmsWith = ts => { const out = new Set(base); for (const [t, x] of src) if (x.via != null && ts.has(x.via)) out.add(t); return [...out].sort((a, b) => a - b); };
    const mineMemo = new Map();
    const mineWith = async tms => {
      const k = tms.join(',');
      if (!mineMemo.has(k)) { const out = []; for (const sp of now) { out.push(readyFor(sp, big, bigTeam, tms)); await pause(); } mineMemo.set(k, out); }
      return mineMemo.get(k);
    };
    const fights = [], fightAt = new Map(), meta = { big, cap, fights: [], options: [], runs: ROUTE_RUNS };
    const addFight = g => {
      if (!fightAt.has(g)) {
        const bi = fightOf(g), rule = bossRule(bi);
        fights.push({ team: teamOf(bi, top), doubles: !!D.bosses[bi].dbl, ban: rule ? now.filter(sp => breaksRule(rule, sp)).map(sp => sp.key) : [] });
        meta.fights.push({ g: g.first, bi });
        fightAt.set(g, fights.length - 1);
      }
      return fightAt.get(g);
    };
    const poolIds = new Map();
    const poolOf = async (n, tms) => {
      const a = D.areas.find(x => x.n === n);
      if (!a || !FLOW.isWild(n) || (S.run.enc || {})[n]) return null;
      let C = null;
      try { C = catchFor(a); } catch (e) { return null; }
      await pause();
      const o = C && C.pick;
      if (!o) return null;
      const rows = [];
      for (const r of o.ranked) {
        const sp = E.sp(r.sid);
        if (!sp || r.dupe || !r.pct) continue;
        // you get one of its two regular abilities at random
        const abs = [...new Set((sp.a || []).slice(0, 2).filter(Boolean))];
        if (!abs.length) abs.push(null);
        for (const [k, ab] of abs.entries()) {
          const spec = readyFor({ key: `c${r.sid}.${k}`, label: sp.n, s: r.sid, lv: cap, nat: 0, ab: ab && E.canonAbility(E.hardcoreAbility(ab, r.sid)), it: null, mv: wildMoves(r.sid, cap) }, big, bigTeam, tms);
          if (!(bigRule && breaksRule(bigRule, spec))) rows.push({ spec, p: r.pct / 100 / abs.length, fam: familyOf(r.sid) });
          await pause();
        }
      }
      if (!poolIds.has(n)) poolIds.set(n, poolIds.size);
      return rows.length ? { pool: poolIds.get(n), rows } : null;
    };
    const giftOf = (r, tms) => {
      const [sid, lv] = r.w, sp = E.sp(sid);
      if (!sp) return null;
      const at = Math.max(1, lv || 1);
      const spec = readyFor({ key: 'g' + sid, label: sp.n, s: sid, lv: at, nat: 0, ab: E.canonAbility(E.hardcoreAbility(sp.a[0], sid)), it: null, mv: wildMoves(sid, at) }, big, bigTeam, tms);
      return bigRule && breaksRule(bigRule, spec) ? null : spec;
    };
    const options = [];
    const baseMine = await mineWith(base);
    options.push({ mine: baseMine, steps: [] });
    meta.options.push({ id: 'straight' });
    if (sug && sug.items.length) {
      const tms = tmsWith(new Set(sug.fights.map(f => D.bosses[f.g.first].id)));
      const steps = [], free = [];
      let fought = false;
      for (const it of sug.items) {
        if (it.f != null) {
          const f = sug.fights.find(x => x.g.first === it.f);
          if (!f) continue;
          steps.push({ fight: addFight(f.g) });
          fought = true;
          for (const r of f.opens.gifts) if (r.k === 'mon') { const g = giftOf(r, tms); if (g) steps.push({ gift: g }); }
        } else {
          const x = await poolOf(it.a, tms);
          if (x) steps.push(x);
          if (!fought) { const y = tms.join() === base.join() ? x : await poolOf(it.a, base); if (y) free.push(y); }
        }
      }
      if (steps.length) { options.push({ mine: await mineWith(tms), steps }); meta.options.push({ id: 'route' }); }
      if (fought && free.length) { options.push({ mine: baseMine, steps: free }); meta.options.push({ id: 'free' }); }
    }
    if (hand) {
      const tms = tmsWith(new Set([D.bosses[hand.first].id]));
      const f = O.fights.find(x => x.g === hand);
      const steps = [{ fight: addFight(hand) }];
      if (f) {
        for (const n of f.opens.areas) { const x = await poolOf(n, tms); if (x) steps.push(x); }
        for (const r of f.opens.gifts) if (r.k === 'mon') { const g = giftOf(r, tms); if (g) steps.push({ gift: g }); }
      }
      options.push({ mine: await mineWith(tms), steps });
      meta.options.push({ id: 'now', g: hand.first });
    }
    const ban = bigRule ? baseMine.filter(sp => breaksRule(bigRule, sp)).map(sp => sp.key) : [];
    return { input: { now, fights, big: { team: bigTeam, doubles: !!B.dbl, ban }, options }, meta };
  }
  /** The odds for what Where to next shows now: the ones worked out already, or a new job (the old one is dropped).
   *  The page is painted again (paintRoute) when they're in. */
  function routeOddsFor(O, sug, hand) {
    if (!O.next || !alive().length || (!sug && !hand)) return null;
    const key = routeKey(O, sug, hand);
    if (ROUTE.key === key) return ROUTE;
    if (ROUTE.ctl && ROUTE.ctl.cancel) ROUTE.ctl.cancel();
    const job = ROUTE = { key, state: 'building', frac: 0, text: '', ctl: {} };
    setTimeout(async () => {
      if (ROUTE !== job) return;
      try {
        const built = await routeInput(O, sug, hand);
        if (ROUTE !== job) return;
        if (!built || built.input.options.length < 2) { job.state = 'none'; paintRoute(); return; }
        job.meta = built.meta; job.state = 'running';
        paintRoute();
        const opts = { runs: ROUTE_RUNS, seed: 23 };
        const onProgress = (frac, text) => { if (ROUTE !== job) return; job.frac = frac; job.text = text; paintRouteProgress(); };
        job.res = await inWorker({ kind: 'route', input: built.input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, opts) }, onProgress,
          () => SIM.routeOdds(built.input, Object.assign({}, opts, { onProgress, stop: () => ROUTE !== job })), job.ctl);
        if (ROUTE !== job) return;
        job.state = 'done';
      } catch (e) {
        if (ROUTE !== job) return;
        job.state = 'failed'; job.text = String((e && e.message) || e);
      }
      paintRoute();
    }, 60);
    return job;
  }
  /** Show the odds where the page has room for them (the odds card, and each fight's line). */
  function paintRoute() {
    const box = document.getElementById('ro-box');
    if (box) box.innerHTML = routeOddsHTML(ROUTE);
    document.querySelectorAll('[data-frisk]').forEach(el => { el.innerHTML = fightRiskHTML(ROUTE, +el.dataset.frisk); });
    document.querySelectorAll('[data-rverdict]').forEach(el => { el.innerHTML = routeVerdictHTML(ROUTE); });
    // the button the odds favor leads
    const take = document.querySelector('[data-route="take"]'), c = routeCall(ROUTE, 'route');
    if (take) take.classList.toggle('primary', !(c && c.way < 0));
    const later = document.querySelector('[data-later]'), n = routeCall(ROUTE, 'now');
    if (later) later.classList.toggle('primary', !!(n && n.way < 0));
  }
  function paintRouteProgress() {
    const bar = document.querySelector('#ro-box .progress span');
    if (bar) bar.style.width = Math.round(100 * (ROUTE.frac || 0)) + '%';
    const st = document.getElementById('ro-status');
    if (st) st.textContent = `Playing it out: ${ROUTE.text || ''}`;
  }
  /** A fight on the way, with your team as it is now: how often you win, and lose a Pokemon (or more). */
  function fightRiskHTML(R, first) {
    if (!R || !R.state) return '';
    if (R.state === 'building' || R.state === 'running') return R.meta && !R.meta.fights.some(f => f.g === first) ? '' : '<span class="muted">Working out the risk with your team now…</span>';
    if (R.state !== 'done') return '';
    const j = R.meta.fights.findIndex(f => f.g === first);
    if (j < 0) return '';
    const o = R.res.fights[j], loss = 1 - o.pNoLoss;
    const tag = o.pWin < 0.6 ? ['v-lose', 'Too risky now'] : loss > 0.35 ? ['v-risky', 'Risky'] : loss > 0.05 ? ['v-ok', 'Some risk'] : ['v-safe', 'Safe'];
    return `With your team as it is now: you win <b>${pc(o.pWin)}%</b> of the time and lose a Pokémon in <b>${pc(loss)}%</b> <span class="verdict ${tag[0]}">${tag[1]}</span>`;
  }
  /** The odds card: each way you could go, how often you then win the next big fight (and without losing anyone), what
   *  the fights on the way cost, and which comes out ahead on the same battles. */
  function routeOddsHTML(R) {
    if (!R || !R.state || R.state === 'none') return '';
    const big = R.meta ? D.bosses[R.meta.big] : null;
    const head = `<div class="lbl">Odds against ${big ? esc(big.n) : 'the next big fight'}${big && big.ms && /Badge/.test(big.ms) ? ` (${esc(big.ms)})` : ''}, each way you could go</div>`;
    if (R.state === 'building' || R.state === 'running') {
      return `<div class="card">${head}<div class="progress" style="margin-top:8px"><span style="width:${Math.round(100 * (R.frac || 0))}%"></span></div>
        <div class="small muted" id="ro-status">${R.state === 'building' ? 'Getting your team ready…' : `Playing it out: ${esc(R.text || '')}`}</div></div>`;
    }
    if (R.state === 'failed') return `<div class="card">${head}<p class="small muted" style="margin:4px 0 0">Couldn’t work out the odds (${esc(R.text || 'unknown error')}).</p></div>`;
    const meta = R.meta, res = R.res, base = res.options[0];
    const nameOf = first => esc(D.bosses[fightOf(FLOW.groupOf(first))].n);
    const label = m => (m.id === 'straight' ? `Straight to ${esc(big.n)}, with your team as it is` : m.id === 'route' ? 'Your Coach’s route first'
      : m.id === 'free' ? 'Only the catches that need no fight' : `Fight ${nameOf(m.g)} now`);
    const diff = (a, b) => { const d = Math.round(100 * (a - b)); return d ? ` <span class="small ${d > 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</span>` : ''; };
    const clean = r => (r.pClean != null ? r.pClean : r.pNoLoss);
    const rows = meta.options.map((m, i) => {
      const r = res.options[i];
      const way = r.way && (r.way.pLoss > 0 || r.way.pEnd > 0) ? `<div class="small muted">On the way you lose a Pokémon in ${pc(r.way.pLoss)}% of runs${r.way.pEnd > 0 ? ` and the whole run in ${pc(r.way.pEnd)}%` : ''}.</div>` : '';
      return `<div class="ro-row" style="display:flex;gap:8px;align-items:baseline;margin-top:8px"><div class="grow"><b class="small">${label(m)}</b>${way}</div>
        <div class="small" style="text-align:right;white-space:nowrap"><b>${pc(r.pWin)}%</b> win${i ? diff(r.pWin, base.pWin) : ''}<br><span class="muted">${pc(clean(r))}% with no losses</span></div></div>`;
    }).join('');
    const say = [];
    if (res.options.every(o => o.pWin < 0.05)) say.push(`Every way loses to ${esc(big.n)} with your team as it is now: it needs stronger Pokémon or better moves before the badge.`);
    else meta.options.forEach((m, i) => {
      if (!i) return;
      const c = routeCall(R, m.id), ahead = c.way > 0, behind = c.way < 0;
      if (m.id === 'route') say.push(ahead ? 'Your Coach’s route comes out ahead: what it opens is worth more than what the fights on the way risk.'
        : behind ? 'Going straight comes out ahead: the fights on the way cost more than what they open.' : 'The route and going straight come out about the same.');
      else if (m.id === 'free') say.push(ahead ? 'The catches you can reach without a fight are worth taking either way.' : behind ? 'Even the catches that need no fight don’t help here.' : 'The catches that need no fight make little difference on their own.');
      else if (m.id === 'now') say.push(ahead ? `Fighting ${nameOf(m.g)} now helps your odds against ${esc(big.n)}.` : behind ? `${nameOf(m.g)} can wait: fighting it now lowers your odds against ${esc(big.n)}.` : `Fighting ${nameOf(m.g)} now makes little difference to your odds against ${esc(big.n)}.`);
    });
    return `<div class="card">${head}${rows}${say.length ? `<p class="small" style="margin:10px 0 0">${say.join(' ')}</p>` : ''}
      <p class="note" style="margin:8px 0 0">Each way is played out ${meta.runs} times on the same luck: the fights on the way with your Pokémon as they are now (whoever faints there is gone, and a loss ends the run), then ${esc(big.n)} with everyone at the level cap (${meta.cap}), evolved by level and with their best four moves from what they can have by then, TMs included. A catch is drawn by how often each species appears, with the method and time your Coach picks there (dupes left out). Who goes in comes from the matchups; the battle plan for each fight works that out in full. A +/− by a chance to win is how many points better or worse than going straight; “ahead” and “behind” count the Pokémon lost too, and only when the difference is bigger than the luck in that many battles.</p></div>`;
  }
  /** Where to next: the story's order isn't the only one. What you can reach before the next milestone that the story puts
   *  later (the Coach's pick: optional fights that open somewhere new to catch or a gift, in the order you can do them),
   *  and for an optional fight at hand, whether it can wait (Bugsy: nothing needs him). onFight: the fight page. */
  function whereNextHTML(st, onFight) {
    if (!FLOW.WORLD || st.step.post) return '';
    let O = null, sug = null;
    try { O = FLOW.options(S.run); sug = FLOW.suggest(S.run, O); } catch (e) { return ''; }
    if (!O || !O.at) return '';
    const nextB = O.next ? D.bosses[fightOf(O.next.g)] : null;
    const nextName = nextB ? `${nextB.n}${nextB.ms && /Badge/.test(nextB.ms) ? ` (${nextB.ms})` : ''}` : 'the next badge';
    // an optional fight at hand (not one your route just brought here), and whether the next badge needs it first
    const g = onFight && !st.step.moved ? st.step.g : null;
    const atHand = g && !g.ms && g === O.at.g ? g : null;
    const handNeed = atHand ? FLOW.neededFor(D.bosses[atHand.first].id) : null;
    const blocks = !!(handNeed && O.next && handNeed.includes(D.bosses[O.next.g.first].id));
    // the odds each way you could go (worked out off the page; painted in when they're in)
    const sugOn = sug && S.run.sugOff !== JSON.stringify(sug.items);
    const R = routeOddsFor(O, sugOn ? sug : null, atHand && !blocks ? atHand : null);
    let h = '';
    // the Coach's pick
    if (sug) {
      const key = JSON.stringify(sug.items);
      const off = S.run.sugOff === key;
      const gifts = giftsShown(sug.gifts);
      const fightLine = f => {
        const bi = fightOf(f.g), b = D.bosses[bi];
        const opens = f.opens.areas.filter(n => FLOW.isWild(n) && !(S.run.enc || {})[n]);
        const gs = giftsShown(f.opens.gifts);
        return `<li><b>${esc(b.cls)} ${esc(b.n)}</b>${b.loc && b.loc.length ? ` <span class="muted">· ${esc(b.loc[0])}</span>` : ''} <span class="muted small">· ${esc(teamLevels(bi))}</span>
          ${opens.length || gs.length ? `<div class="small">Opens ${opens.map(esc).join(', ')}${opens.length && gs.length ? '; ' : ''}${gs.length ? gs.map(r => `<span style="white-space:nowrap">${r.k === 'mon' ? icon(r.w[0]) : ''}<b>${esc(giftText(r))}</b></span>`).join(', ') : ''}</div>` : ''}
          <div class="small" data-frisk="${f.g.first}">${fightRiskHTML(R, f.g.first)}</div></li>`;
      };
      const list = [];
      for (const it of sug.items) {
        if (it.f != null) { const f = sug.fights.find(x => x.g.first === it.f); if (f) list.push(fightLine(f)); }
        else list.push(`<li>${esc(it.a)} <span class="muted small">· catch here</span></li>`);
      }
      const nAreas = sug.areas.filter(n => FLOW.isWild(n)).length;
      const sum = `Before ${esc(nextName)}, you can already reach ${nAreas} new area${nAreas === 1 ? '' : 's'}${gifts.length ? ` and ${gifts.map(r => esc(r.k === 'mon' ? E.sp(r.w[0]).n : TRIAL_NAMES[r.w] || 'a trial')).join(', ')}` : ''}`;
      h += `<details class="more card rec" id="where-next" ${off ? '' : 'open'}><summary><b>Where to next:</b> ${sum}</summary>
        <p class="small" style="margin:8px 0 0">The story's order isn't the only one. Your Coach's pick: ${sug.after.length ? `after ${sug.after.length > 1 ? `the ${sug.after.length} fights on your way up to ` : ''}${esc(trainerName(D.bosses[sug.after[sug.after.length - 1].first].id))}, ` : ''}do these before ${esc(D.bosses[fightOf(sug.at.g)].n)}, in this order${sug.fights.length ? ' (each fight opens the next places)' : ''}:</p>
        <ol class="small" style="margin:6px 0 0;padding-left:20px">${list.join('')}</ol>
        ${R ? `<p class="small" data-rverdict style="margin:8px 0 0">${routeVerdictHTML(R)}</p>` : ''}
        <div class="row" style="margin-top:8px"><button class="btn ${(routeCall(R, 'route') || {}).way < 0 ? '' : 'primary '}small" data-route="take">Take this route</button>${off ? '' : '<button class="btn small ghost" data-route="off">Not now</button>'}</div></details>`;
    }
    // an optional fight at hand: can it wait?
    if (atHand) {
      const bi = fightOf(g), b = D.bosses[bi];
      const need = handNeed;
      const fixed = b.party.every(m => m.lv != null);
      const lines = [];
      if (need && !need.length) lines.push('Nothing later needs this fight: you can come back for it any time.');
      else if (need && need.length) lines.push(`You need it before ${esc(trainerName(need[0]))}.`);
      if (fixed) lines.push(`Their team is fixed (${esc(teamLevels(bi))})${nextB && nextB.capAfter ? `: after ${esc(nextB.n)} your cap goes up to ${nextB.capAfter}, so it only gets easier` : ''}.`);
      else lines.push(`Their levels follow yours (${esc(teamLevels(bi))} now): waiting won't lower them, but you'll have more Pokémon, moves and TMs.`);
      if (alive().length) {
        const ans = teamAnswers(bi), good = ans.filter(a => a.best >= VSV.ok - 0.05).length;
        lines.push(`One on one at the level cap, you have a good answer to ${good} of their ${ans.length}.`);
      }
      if (R) lines.push(`<span data-frisk="${g.first}">${fightRiskHTML(R, g.first)}</span>`);
      const later = blocks ? null : FLOW.postpone(S.run.route, g);
      h += `<div class="card" id="can-wait"><div class="lbl">Optional fight</div>${lines.map(l => `<p class="small" style="margin:4px 0 0">${l}</p>`).join('')}
        ${later ? `<div class="row" style="margin-top:8px"><button class="btn ${(routeCall(R, 'now') || {}).way < 0 ? 'primary ' : ''}small" data-later="${g.first}">Fight ${esc(b.n)} later</button><span class="note">moves it to just before the badge after ${esc(nextB ? nextB.n : 'the next one')}</span></div>` : ''}</div>`;
    }
    if (R) h += `<div id="ro-box">${routeOddsHTML(R)}</div>`;
    if ((S.run.route || []).length) h += `<div class="row small"><span class="grow muted">Your run follows your own order.</span><button class="linkbtn" data-route="story">Back to the story's order</button></div>`;
    return h;
  }
  /** Side quests, services and trials whose place opens around here (and nothing you've already passed). */
  function sideNowHTML(s) {
    if (!FLOW.WORLD) return '';
    const L = FLOW.sideList();
    const now = x => x.open && x.open.step < s.k;
    const fresh = x => now(x) && x.open.step >= (FLOW.progress(S.run).last || -1) - 1;
    const items = L.trials.filter(now).map(t => ({ name: trialName(t), area: t.area, what: trialPrize(t) }))
      .concat(L.extras.filter(e => fresh(e) && ['skill', 'gift', 'trial'].includes(e.k)).map(e => ({ name: e.n, area: e.area, what: e.takes })));
    const seen = new Set();
    const list = items.filter(x => !seen.has(x.name) && seen.add(x.name));
    if (!list.length) return '';
    return `<details class="more" id="sidenow" ${S.sideOpen ? 'open' : ''}><summary>Side quests you can do now (${list.length})</summary><div class="section" style="margin-top:8px">
      ${list.map(x => `<div class="small"><b>${esc(x.name)}</b> · ${esc(x.area)}${x.what ? ` · ${esc(x.what)}` : ''}</div>`).join('')}
      <div class="row" style="margin-top:6px"><button class="btn small" data-go="side">All side quests and services</button></div></div></details>`;
  }
  const TRIAL_NAMES = { 7: 'PokéVial trial', 6: 'Move Relearner trial', 5: 'Day Care rental battle (Eevee)', 14: 'Metronome bet' };
  function trialName(t) { return TRIAL_NAMES[t.tr] || `${t.kind === 'puzzle' ? 'Puzzle' : 'Rental'} battle`; }
  /** "Open from the start", "Opens after Leader Misty (Cerulean City)": when a place opens in your run (the ROM's maps). */
  function opensText(o) {
    if (!o) return '';
    if (o.after === 'start') return 'Open from the start';
    const b = D.bosses.find(x => x.id === o.after);
    return b ? `Opens after ${b.cls} ${b.n}${b.loc && b.loc.length ? ` (${b.loc[0]})` : ''}` : '';
  }
  const KIND_TITLES = { skill: 'Skills and key unlocks', gift: 'Gifts you can earn', service: 'Services', codes: 'Cheat codes', item: 'Items' };
  const stripCodes = t => String(t || '').replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
  // ---------------- SIDE QUESTS & SERVICES ----------------
  function renderSide() {
    const L = FLOW.sideList();
    const monLine = m => `${esc(E.sp(m.s).n)}${m.lv ? ` Lv ${m.lv}` : ''}${m.it ? ` @ ${esc(E.itemName(m.it))}` : ''}${m.ab ? ` · ${esc(m.ab)}` : ''}<span class="muted"> · ${m.mv.map(id => esc((E.mv(id) || {}).f || '?')).join(', ')}</span>`;
    let h = `<div class="card"><h2>Side quests &amp; services</h2><p class="small" style="margin:0">Everything on the side, read from the game's own map scripts: trials with a prize, skills, gifts, rematches, and the people who change natures, IVs, EVs and moves. Each says where it is and when your run can first reach it (worked out from the game's maps, not the story order).</p></div>`;
    h += `<div class="section"><div class="lbl">Trials: borrowed Pokémon, a real prize</div>`;
    for (const t of L.trials) {
      const solved = t.sol && t.sol[0];
      const how = solved
        ? `<div class="lbl" style="margin-top:6px">How to win${solved.odds != null ? ` (won ${Math.round(100 * solved.odds)}% of replays with real dice)` : ''}</div>
          <p class="small" style="margin:0">Take <b>${solved.lineup.map(esc).join(', ')}</b>, leading with ${esc(solved.lineup[0])}. ${solved.sure !== false ? 'It wins whatever he picks each turn:' : 'No line wins against every move he could pick: on half his turns his AI picks any move that isn’t useless, at random. This line does best in the Coach’s replays:'}</p>
          <ol class="small">${solved.turns.map(tt => `<li><b>${esc(tt.you)}</b><div class="muted">${tt.log.map(esc).join(' · ')}</div></li>`).join('')}</ol>`
        : t.bets && t.bets.length ? '<p class="small">Every Pokémon on both sides only knows Metronome: it is luck, so save before you bet.</p>'
          : t.odds != null ? `<p class="small">With all six, the Coach's planner wins about ${Math.round(100 * t.odds)}% of the time. Nothing of yours is at stake: try again as often as you like.</p>` : '';
      h += `<details class="card more"><summary><b>${esc(trialName(t))}</b> · ${esc(t.area)}${trialPrize(t) ? ` · ${esc(trialPrize(t))}` : ''}<div class="small muted">${esc(opensText(t.open))}</div></summary>
        <p class="small">${t.kind === 'puzzle' ? `Pick ${t.pick} of the ${t.rentals.length} Pokémon he lends you. His Pokémon come out in order and he never switches. A draw (your last Pokémon and his go down together) counts as a loss.` : 'He lends you all six.'}</p>
        <div class="lbl">Yours to ${t.kind === 'puzzle' ? 'pick from' : 'use'}</div><div class="small">${t.rentals.map(monLine).join('<br>')}</div>
        <div class="lbl" style="margin-top:6px">His team</div><div class="small">${t.opp.map(monLine).join('<br>')}</div>
        ${how}
        ${t.hint ? `<p class="small muted">His hint after a loss: “${esc(stripCodes(t.hint))}”</p>` : ''}
        ${t.bets && t.bets.length ? `<p class="small">Bets: ${t.bets.map(b => `$${b.bet.toLocaleString()} wins $${b.win.toLocaleString()}`).join(', ')}</p>` : ''}</details>`;
    }
    h += `</div>`;
    for (const kind of ['skill', 'item', 'gift', 'service', 'codes']) {
      const list = L.extras.filter(e => e.k === kind);
      if (!list.length) continue;
      h += `<div class="section"><div class="lbl">${esc(KIND_TITLES[kind])}</div>${list.map(e => `<div class="card"><b>${esc(e.n)}</b> · ${esc(e.area)}
        <div class="small">${esc(e.what)}</div><div class="small muted">Takes: ${esc(e.takes)}${e.open ? ` · ${esc(opensText(e.open))}` : ''}</div></div>`).join('')}</div>`;
    }
    if (L.rematches.length) {
      h += `<div class="section"><div class="lbl">Leader rematches</div><p class="small" style="margin:0">Once you have their badge, these trainers battle again when you carry the item, for a prize.</p>
        ${L.rematches.map(r => { const b = D.bosses.find(x => x.id === r.tr); return `<div class="card"><b>${esc(b ? `${b.cls} ${b.n}` : 'Trainer ' + r.tr)}</b> · ${esc(r.area)}${b ? ` · cap ${b.cap}` : ''}
          <div class="small">Needs the ${r.needs.map(esc).join(' and the ')} · gives ${r.gives.map(esc).join(', ')}</div></div>`; }).join('')}</div>`;
    }
    main.innerHTML = h;
  }
  function trialPrize(t) {
    if (t.prize && t.prize.unlocks && t.prize.unlocks.length) return t.prize.unlocks.join(', ');
    if (t.prize && t.prize.mons && t.prize.mons.length) return t.prize.mons.map(m => `${E.sp(m.s).n} (Lv ${m.lv})`).join(', ');
    if (t.bets && t.bets.length) return 'double your bet';
    return '';
  }
  function trainersPageHTML(pg) {
    const a = pg.area, list = trainersNow(a, pg.cap);
    const later = routeTrainers(a).filter(b => !list.includes(b));
    const done = list.filter(b => trainerState(b)).length;
    return `<div class="card rec"><div class="lbl">Trainers</div><h2>Trainers on ${esc(a.n)}</h2>
        <p class="small" style="margin:0">Plan each one you have to fight and play it turn by turn, like a boss. Walked around one? Mark it skipped. ${done ? `${done} of ${list.length} done.` : ''}</p></div>
      <div class="section">${list.map(b => {
        const stt = trainerState(b), team = E.bossTeam(b.i, topLevel());
        return `<div class="card trainer ${stt}"><div class="row"><b class="grow">${esc(b.cls)} ${esc(b.n)}${b.dbl ? ' <span class="tag">double</span>' : ''}</b>${stt === 'won' ? '<span class="verdict v-safe">won</span>' : stt === 'skipped' ? '<span class="verdict v-ok">skipped</span>' : ''}</div>
          <div class="team-icons">${team.map(m => `<span class="t">${icon(m.s)}<span>Lv ${m.lv}</span></span>`).join('')}</div>
          <div class="row">${stt ? `<button class="btn small ghost" data-trundo="${b.id}">Undo</button>` : `<button class="btn small primary" data-trfight="${b.i}">Plan and fight</button><button class="btn small" data-trwon="${b.id}">Already beat it</button><button class="btn small ghost" data-trskip="${b.id}">Skipped it</button>`}</div></div>`;
      }).join('')}</div>
      ${later.length ? `<p class="note" style="margin:0">Later here: ${later.length} more trainer${later.length === 1 ? '' : 's'} (Lv ${Math.min(...later.map(trainerTopLv))}–${Math.max(...later.map(trainerTopLv))}), for when you come back stronger.</p>` : ''}`;
  }
  // a fight in three parts, one at a time: the plan (who to bring, in what order, with which items and natures), the battle, the result
  const FIGHT_TABS = [['plan', 'Plan'], ['battle', 'Battle'], ['result', 'Result']];
  function setFightTab(key, tab) { S.fightTab = Object.assign({}, S.fightTab, { [key]: tab }); }
  function fightTab(key, bi) {
    if (S.resultForm && S.resultForm.g === key) return 'result';
    const t = (S.fightTab || {})[key];
    if (t && FIGHT_TABS.some(([k]) => k === t)) return t;
    return S.live && S.live.bi === bi ? 'battle' : 'plan';
  }
  function fightTabsHTML(key, tab) {
    return `<div class="ftabs" role="tablist" aria-label="This fight, step by step">${FIGHT_TABS.map(([k, l], i) => `<button role="tab" class="ftab${k === tab ? ' on' : ''}" aria-selected="${k === tab}" data-ftab="${k}" data-fkey="${esc(String(key))}"><span class="n">${i + 1}</span>${l}</button>`).join('')}</div>`;
  }
  function fightPanelHTML(key, tab, bi, cap, result) {
    const nextBtn = (t, l) => `<div class="pnav"><span></span><button class="btn primary" data-ftab="${t}" data-fkey="${esc(String(key))}">${l} →</button></div>`;
    if (tab === 'plan') return readyHTML(cap) + howTheyFightHTML(bi) + prepHTML(bi, !alive().length) + (alive().length ? battlePlanHTML(planKey(), true) + theaterHTML() + '<div id="fight-more" class="section"><div class="note">Working out every matchup…</div></div>' : '<div class="empty">Add your Pokémon first.</div>') + nextBtn('battle', 'Next: the battle');
    if (tab === 'battle') return `<section class="section" id="live">${liveBlockHTML(bi)}</section>` + (S.live && S.live.bi === bi && !S.live.st.over ? '' : nextBtn('result', 'Next: log the result'));
    return `<div id="result">${result}</div>`;
  }
  function trainerFightHTML(bi, a) {
    const b = D.bosses[bi];
    b.cap = capNow();
    S.planBoss = bi;
    const key = 'tr:' + b.id, tab = fightTab(key, bi);
    const team = E.bossTeam(bi, topLevel());
    return `<div class="card rec fight-head" id="fight-page" data-fkey="${esc(key)}">
        <div class="row"><button class="linkbtn" id="tr-back">← All trainers on ${esc(a.n)}</button></div>
        <div class="lbl">Trainer</div><div class="row"><h2 class="grow">${esc(b.cls)} ${esc(b.n)}</h2>${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}</div>
        <div class="vs-team">${team.map((m, k) => `<span class="vs-mon" style="--k:${k}" title="${esc(E.sp(m.s).n)}">${front(m.s, 's48') || icon(m.s)}<span>Lv ${m.lv}</span></span>`).join('')}</div></div>
      ${fightTabsHTML(key, tab)}${fightPanelHTML(key, tab, bi, capNow(), trainerResultHTML(b))}`;
  }
  function trainerResultHTML(b) {
    const key = 'tr:' + b.id, F = S.resultForm && S.resultForm.g === key ? S.resultForm : null;
    if (!F) return `<div class="card"><p class="small" style="margin:0">When it's over, log it. Pokémon that fainted are gone for good.</p>
      <div class="row"><button class="btn primary" id="res-won">I won</button><button class="btn" id="res-skip">I skipped it</button><button class="btn ghost" id="res-lost">I lost (run over)</button></div></div>`;
    const p = party().length ? party() : alive();
    return `<div class="card rec"><div class="lbl">You won! Did any of your Pokémon faint? Tap them.</div>
      <div class="chips">${p.map(m => `<button class="chipbtn" data-fainted="${esc(m.key)}" aria-pressed="${F.fainted.includes(m.key)}">${icon(m.s)}${esc(monShort(m))}</button>`).join('')}</div>
      <div class="row"><button class="btn primary" id="res-save">${F.fainted.length ? `Save: won, ${F.fainted.length} fainted` : 'Save: won, nobody fainted'}</button><button class="btn ghost" id="res-cancel">Cancel</button></div></div>`;
  }
  function setTrainer(id, v) { S.run.tr = Object.assign({}, S.run.tr || {}); if (v) S.run.tr[id] = v; else delete S.run.tr[id]; }
  async function logTrainer(b, fainted) {
    setTrainer(b.id, 'won');
    const dead = [];
    for (const key of fainted) { const m = S.roster.find(x => x.key === key); if (m && m.box !== 'dead') { m.box = 'dead'; m.died = Object.assign({ at: Date.now(), before: `${b.cls} ${b.n}` }, liveCause(key) || {}); dead.push(m); } }
    if (S.live && S.live.bi === b.i) dropLive('won');
    S.resultForm = null; S.trainerBi = null;
    render();
    flash(`Beat ${b.cls} ${b.n}.`);
    funeral(dead);
    for (const m of dead) await store.saveMon(m);
    await store.saveRun();
  }
  /** Start over: save this run to your history (how and where it ended) and begin the next one at step 1. */
  function startNewRun() {
    if (!S.roster.length && !S.run.beaten.length && !S.run.started) { flash('This run hasn’t started yet: start it below.'); go('run'); return; }
    openEndRun('wipe');
  }
  function runHeadHTML() {
    const r = runSummary();
    const no = S.run.no || S.history.length + 1;
    const box = S.roster.filter(m => m.box === 'box').length;
    return `<section class="card runhead">
      <div class="row"><h2 class="grow">Run #${no}</h2><span class="pill">${esc(MODE_NAME[modeNow()])}</span><span class="pill">${r.milestones} of 16 milestones</span></div>
      ${badgesHTML()}
      ${party().length ? partyStrip(r.cap) : ''}
      ${wallHTML()}
      <div class="row small"><span class="muted grow">${S.roster.length ? `${party().length}/6 in party · ${box} in box · ${r.fainted} fainted · ${r.caught} caught` : 'No Pokémon yet'}</span><button class="btn small ghost" data-go="team">Pokémon</button>${S.run.started || S.roster.length ? '<button class="btn small ghost" data-go="newrun">Start a new run</button>' : ''}${S.run.started ? `<button class="btn small ghost" data-modeswitch="1">Difficulty: ${modeNow() === 'normal' ? 'Normal' : 'Hardcore'}</button>` : ''}</div>
    </section>`;
  }
  /** The fight your recent runs ended at, when it's still ahead in this one: { bi (the version you'll face), runs }. */
  function lastWall() {
    if (!FLOW || S.example) return null;
    const ends = (S.history || []).filter(h => h.result !== 'win' && h.endedAt && (h.mode || 'hardcore') === modeNow()).slice(0, 3);
    for (const h of ends) {
      const m = /^(.*) \(cap (\d+)\)$/.exec(h.endedAt); if (!m) continue;
      const gs = FLOW.groups.filter(g => D.bosses[g.first].n === m[1] && !g.members.some(i => S.run.beaten.includes(i)));
      const g = gs.find(x => D.bosses[x.first].cap === +m[2]) || gs[0];
      if (!g) continue;
      const runs = ends.filter(x => (x.endedAt || '').startsWith(m[1] + ' (')).map(x => x.no).filter(Boolean).sort((a, b) => a - b);
      return { bi: fightOf(g), g, runs };
    }
    return null;
  }
  function wallHTML() {
    const W = lastWall(); if (!W) return '';
    const b = D.bosses[W.bi], tagged = S.run.prep === W.g.first;
    const which = W.runs.length > 1 ? `Runs ${W.runs.map(n => '#' + n).join(' and ')} ended at ${esc(b.n)}.` : W.runs.length ? `Run #${W.runs[0]} ended at ${esc(b.n)}.` : `Your last run ended at ${esc(b.n)}.`;
    return `<div class="row small wall"><span class="grow">${which}${tagged ? ` Routes show the best catches for ${esc(b.n)}.` : ''}</span><button class="btn small${tagged ? ' ghost' : ''}" data-prepfor="${W.bi}">What to catch for ${esc(b.n)}</button></div>`;
  }
  function wipeHTML() {
    const no = S.run.no || S.history.length + 1;
    return `<div class="card rec lost"><h2>Run over</h2><p class="small" style="margin:0">Every Pokémon you had has fainted. Save run #${no} to your history and start run #${no + 1}.</p>
      <div class="row"><button class="btn primary" id="wipe-end">Save and start run #${no + 1}</button></div></div>`;
  }
  function pathHTML(P, wiped, lines) {
    const cur = P.current < P.steps.length ? P.steps[P.current] : null;
    const curCh = cur ? cur.step.ch : FLOW.chapters.length - 1;
    const open = S.openChapters || (S.openChapters = new Set());
    let h = '';
    for (const c of FLOW.chapters) {
      if (c.post && !S.run.postgame) continue;
      if (c.k > curCh + 1) break;
      const sts = c.steps.map(k => P.steps[k]);
      const endB = c.end ? D.bosses[c.end.first] : null;
      const title = `<span class="ch-cap">Cap ${c.cap}</span>${endB && /Badge/.test(endB.ms) ? badgeSVG(endB.ms, !S.run.beaten.some(i => c.end.members.includes(i))) : ''}<span class="ch-t">${esc(FLOW.chapterTitle(c))}</span>`;
      if (c.k < curCh) {
        const won = sts.filter(s => s.won).length;
        const lost = S.roster.filter(m => m.died && sts.some(s => s.step.kind === 'fight' && s.step.g.first === m.died.fight)).length;
        h += `<details class="chap done" data-ch="${c.k}" ${open.has(c.k) ? 'open' : ''}><summary>${title}<span class="ch-sum">✓ ${won} won${lost ? ` · ✝ ${lost}` : ''}</span></summary><ol class="path">${sts.map(s => stepHTML(s, false)).join('')}</ol></details>`;
      } else if (c.k === curCh) {
        h += `<section class="chap now"><div class="ch-head">${title}</div><ol class="path">${sts.map(s => lines ? stepHTML(s, false, P, s === cur) : stepHTML(s, s === cur && !wiped, P)).join('')}</ol></section>`;
      } else {
        const nf = sts.filter(s => s.step.kind === 'fight').length;
        const na = sts.filter(s => s.step.kind === 'areas').reduce((n, s) => n + s.step.areas.filter(a => FLOW.isWild(a)).length, 0);
        h += `<div class="chap next"><div class="ch-head">${title}</div><p class="small muted" style="margin:0">Next chapter: ${nf} fight${nf === 1 ? '' : 's'}${na ? ` and ${na} new area${na === 1 ? '' : 's'}` : ''}.</p></div>`;
      }
    }
    return h;
  }
  function stepHTML(st, isNow, P, here) {
    const s = st.step;
    if (isNow) return `<li class="step now${entering ? ' enter' : ''}" id="now"><span class="dot" aria-hidden="true"></span><div class="now-body">${stepBodyHTML(st, P)}</div></li>`;
    if (here) return `<li class="step here"><span class="dot" aria-hidden="true"></span><div class="line">${stepLineHTML(st)} <span class="tag">you are here</span></div></li>`;
    const state = st.done ? 'done' : st.passed ? 'passed' : 'todo';
    const canOpen = (st.done || st.passed) && (s.kind === 'areas' || s.kind === 'fight');
    const opened = canOpen && S.openStep === s.id;
    const line = stepLineHTML(st);
    return `<li class="step ${state}"><span class="dot" aria-hidden="true"></span>${canOpen
      ? `<button class="line linebtn" data-openstep="${esc(s.id)}" aria-expanded="${opened}">${line}</button>` : `<div class="line">${line}</div>`}${opened ? `<div class="now-body">${reviewHTML(st)}</div>` : ''}</li>`;
  }
  function areaChipHTML(n) {
    const e = (S.run.enc || {})[n];
    if (!FLOW.isWild(n)) return `<span class="achip finds">${esc(n)}</span>`;
    if (!e) return `<span class="achip">${esc(n)}</span>`;
    if (e.r === 'caught') return `<span class="achip caught">${e.s ? icon(e.s) : ''}${esc(n)}</span>`;
    if (e.r === 'failed') return `<span class="achip failed">${e.s ? icon(e.s) : ''}${esc(n)} ✕</span>`;
    return `<span class="achip">${esc(n)} –</span>`;
  }
  function stepLineHTML(st) {
    const s = st.step;
    if (s.kind === 'start') return S.run.started ? `Run started ${esc(fmtDate(S.run.started))}` : 'Start the run';
    if (s.kind === 'starter') { const sp = S.run.starter ? E.sp(S.run.starter) : null; return sp ? `${icon(S.run.starter)}<span>Starter: <b>${esc(sp.n)}</b></span>` : st.done || st.passed ? 'Starter' : 'Choose your starter'; }
    if (s.kind === 'champion') return 'Beat the Champion';
    if (s.kind === 'areas') return `<span class="achips">${s.areas.map(areaChipHTML).join('')}</span>`;
    const b = D.bosses[fightOf(s.g)];
    const res = st.won ? '<span class="verdict v-safe">won</span>' : st.skipped ? '<span class="verdict v-ok">skipped</span>' : st.passed ? '<span class="verdict v-ok">not logged</span>' : '';
    const lost = st.won ? S.roster.filter(m => m.died && m.died.fight === s.g.first).length : 0;
    return `<span class="grow"><b>${esc(b.n)}</b> <span class="muted small">${esc(b.cls)}${b.loc ? ' · ' + esc(b.loc[0]) : ''}</span>${b.dbl ? ' <span class="tag">double</span>' : ''}${s.g.ms ? ' <span class="tag capup">cap ↑</span>' : ''}</span>${res}${lost ? `<span class="verdict v-lose">✝ ${lost}</span>` : ''}`;
  }
  /** A finished step, opened again: fix an encounter, or undo a result. */
  function reviewHTML(st) {
    const s = st.step;
    if (s.kind === 'areas') return s.areas.map(n => areaCard(D.areas.find(a => a.n === n), FLOW.needOf(n))).join('');
    const b = D.bosses[fightOf(s.g)];
    if (st.passed && !st.done) return `<div class="row small"><span class="grow muted">You went past ${esc(b.n)} without logging it.</span><button class="btn small" data-markwon="${s.g.first}">I beat it</button><button class="btn small ghost" data-markskip="${s.g.first}">I skipped it</button></div>`;
    return `<div class="row small"><span class="grow muted">${st.won ? `Beaten.` : 'Skipped.'} Undo it if that was a mistake (Pokémon marked as fainted stay fainted; fix them under Pokémon).</span><button class="btn small ghost" data-undofight="${s.g.first}">${st.won ? 'Undo the win' : 'Undo the skip'}</button></div>`;
  }
  function stepBodyHTML(st, P) {
    const s = st.step;
    if (s.kind === 'start') return startHTML();
    if (s.kind === 'starter') return starterHTML();
    if (s.kind === 'areas') return areasHTML(st, P);
    if (s.kind === 'fight') return fightHTML(st, P);
    return championHTML();
  }
  function startHTML() {
    const no = S.run.no || S.history.length + 1;
    const H = S.history;
    const best = H.length ? Math.max(...H.map(h => (h.progress || {}).milestones || 0)) : 0;
    return `<div class="card rec"><h2>Start run #${no}</h2>
      <p class="small" style="margin:0">The Coach takes you through the run in order: choose your starter, log the first encounter on each route, then for each fight get your team ready, plan it, play it turn by turn and log how it went. Then the next routes and the next fight, until you win or wipe.</p>
      <div class="lbl">Difficulty: what you picked in the game</div>
      <div class="seg mode-pick" role="group" aria-label="Difficulty"><button data-mode="hardcore" aria-pressed="${modeNow() === 'hardcore'}">Hardcore</button><button data-mode="normal" aria-pressed="${modeNow() === 'normal'}">Normal + Minimal Grinding</button></div>
      <p class="note" style="margin:0">${modeNow() === 'normal' ? 'Normal Mode with Minimal Grinding: the regular boss teams (Brock has 4 Pokémon), level caps 15, 22, 27, 34…, no boss EVs, every move and ability allowed.' : 'Hardcore Mode: its own boss teams (Brock has 6 Pokémon), level caps 16, 23, 28, 36…, no boss EVs, 82 moves banned and some of your abilities changed.'} Nuzlocke rules either way: a fainted Pokémon is gone, no items in battle, set mode, level caps.</p>
      <div class="lbl">Rules</div>
      <label class="row small" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" id="r-dupes" ${S.run.dupes !== false ? 'checked' : ''}> Dupes clause: flag Pokémon from families you already caught</label>
      <label class="row small" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" id="r-tutors" ${S.run.tutors ? 'checked' : ''}> Move tutors: let move advice suggest tutor moves</label>
      <div class="row"><button class="btn primary" id="run-start">Start run #${no}</button><button class="btn" id="run-import">Already playing? Import your save</button></div>
      ${H.length ? `<p class="note" style="margin:0">${H.length} past run${H.length > 1 ? 's' : ''}, furthest ${best} of 16 milestones. <button class="linkbtn" data-go="runs">See past runs</button></p>` : ''}</div>`;
  }
  function starterHTML() {
    return `<div class="card rec"><h2>Choose your starter</h2><p class="small" style="margin:0">Your starter carries the early game. These are all 27 that Oak's Lab offers, ranked for ${modeNow() === 'normal' ? 'Normal Mode' : 'Hardcore'} against the game's own boss teams. Tap one for details, then choose it.</p></div>
      ${tierListHTML(true)}
      <div class="row"><button class="btn small ghost" id="st-skip">Already have your team? Skip this</button></div>`;
  }
  function championHTML() {
    const no = S.run.no || S.history.length + 1;
    return `<div class="card rec"><h2>You beat the Champion!</h2><p class="small" style="margin:0">Run #${no} is a win. Save it to your history, or keep going into the post-game: the Sevii Islands and the fights after the Champion.</p>
      <div class="row"><button class="btn primary" id="win-save">Save run #${no} as a win</button><button class="btn" id="win-more">Keep going</button></div></div>`;
  }
  function areasHTML(st, P) {
    const s = st.step;
    const nextF = P.steps.slice(s.k + 1).find(x => x.step.kind === 'fight');
    const nb = nextF ? D.bosses[fightOf(nextF.step.g)] : null;
    const wild = s.areas.filter(n => FLOW.isWild(n));
    const older = FLOW.stillOpen(S.run, s.k).filter(n => !s.areas.includes(n));
    const title = s.post ? 'Areas after the Champion' : wild.length <= 4 ? wild.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'New areas';
    const card = n => areaCard(D.areas.find(a => a.n === n), FLOW.needOf(n));
    let h = `<div class="card rec"><div class="lbl">Catch</div><h2>${esc(title)}</h2>
      <p class="small" style="margin:0">Only your first encounter in each area counts. Open an area and tap <b>Caught</b> on what you got (it joins your team with the level and moves a wild one has), or <b>✕</b> if it fainted or fled. Gifts, one-time encounters and items are listed in each area.</p>
      ${s.post ? '' : gapsHTML()}</div>`;
    h += s.areas.map(card).join('');
    if (older.length) h += `<details class="more" id="older" ${S.olderOpen ? 'open' : ''}><summary>Still open from earlier (${older.length})</summary><div class="section" style="margin-top:8px">${older.map(card).join('')}</div></details>`;
    h += otherAreaHTML(s, older);
    h += `<div class="row"><button class="btn primary" id="step-next" data-id="${esc(s.id)}">Move on${nb ? `: next, ${esc(nb.n)}` : ''}</button>
      <span class="note">${st.open.length === 1 ? 'An area without an encounter stays open for later, under “Still open”.' : `Areas without an encounter (${st.open.length}) stay open for later, under “Still open”.`}</span></div>`;
    return h;
  }
  function otherAreaHTML(s, older) {
    const shown = new Set(s.areas.concat(older));
    const enc = S.run.enc || {};
    const order = FLOW.steps.filter(x => x.kind === 'areas').flatMap(x => x.areas).filter(n => FLOW.isWild(n) && !enc[n] && !shown.has(n));
    const extra = S.extraArea && !shown.has(S.extraArea) ? D.areas.find(a => a.n === S.extraArea) : null;
    if (!order.length && !extra) return '';
    return `<div class="field"><label for="other-area">Caught something in another area?</label><select id="other-area" class="inline"><option value="">Pick the area…</option>${order.map(n => `<option ${S.extraArea === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      ${extra ? areaCard(extra, FLOW.needOf(extra.n)) : ''}`;
  }
  function variantLabel(g, i) {
    const b = D.bosses[i];
    if (b.v) return 'with ' + b.v;
    const parties = g.members.map(j => D.bosses[j].party.map(m => m.s));
    const n = Math.max(...parties.map(x => x.length));
    for (let k = 0; k < n; k++) if (new Set(parties.map(x => x[k])).size > 1) { const sp = b.party[k] ? E.sp(b.party[k].s) : null; return sp ? (k ? 'has ' : 'leads with ') + sp.n : 'smaller team'; }
    return 'version ' + (g.members.indexOf(i) + 1);
  }
  function variantHTML(g, bi) {
    const rival = D.bosses[g.first].cat === 'rival' && g.members.length === 3;
    const label = rival ? (starterEntry() ? "Your rival's team, from your starter (change it if you see another)" : "Your rival's team depends on your starter: pick the one you see") : `This fight has ${g.members.length} versions: pick the one you see`;
    return `<div class="lbl">${esc(label)}</div><div class="chips">${g.members.map(i => `<button class="chipbtn" data-variant="${i}" data-g="${g.first}" aria-pressed="${i === bi}">${esc(variantLabel(g, i))}</button>`).join('')}</div>`;
  }
  function focusHTML(st, g) {
    const pathB = D.bosses[fightOf(st.step.g)];
    if (g !== st.step.g) return `<div class="row small"><span class="muted grow">Out of order: ${esc(pathB.n)} is next on the path.</span><button class="linkbtn" id="focus-clear">Back to ${esc(pathB.n)}</button></div>`;
    const beaten = new Set(S.run.beaten), skipped = new Set(S.run.skipped || []);
    const later = FLOW.steps.filter(x => x.kind === 'fight' && x.k > st.step.k && !x.post && !x.g.members.some(i => beaten.has(i)) && !skipped.has(x.g.first)).map(x => x.g).slice(0, 30);
    if (!later.length) return '';
    return `<details class="more small"><summary>Fighting someone else first?</summary><select id="focus-fight" class="inline" style="margin-top:6px"><option value="">Pick the fight…</option>${later.map(x => { const b = D.bosses[fightOf(x)]; return `<option value="${x.first}">${esc(b.n)} (${esc(b.cls)}${b.loc ? ', ' + esc(b.loc[0]) : ''}, cap ${b.cap})</option>`; }).join('')}</select></details>`;
  }
  /** Before you plan: party Pokemon under the level cap and evolutions that are due (nothing when all is set).
   *  Natures and held items come with the plan, for the six it picks. */
  /** How their AI plays this fight, and what to exploit (strategy.js): the fight as a whole, then each of their Pokemon. */
  function howTheyFightHTML(bi, open) {
    if (!STR) return '';
    let r;
    try { r = STR.bossNotes(bi, topLevel()); } catch (e) { return ''; }
    const li = n => `<li class="k-${n.k}">${esc(n.t)}</li>`;
    return `<details class="more card" id="how-they-fight"${open ? ' open' : ''}><summary>How they fight, and what to exploit</summary><div class="hows">
      <ul>${r.team.map(li).join('')}</ul>
      ${r.mons.map(m => `<div><div class="mon-h">${icon(m.s)}<b>${esc(m.name)}</b><span class="lv">Lv ${m.lv}</span></div><ul>${m.notes.map(li).join('')}</ul></div>`).join('')}
      <h3>Exploits: how their AI decides</h3><ul>${r.exploits.map(li).join('')}</ul>
      <p class="note" style="margin:0">From their sets and the boss AI's own rules (the engine Radical Red is built on); Radical Red may change details its public source doesn't show.</p>
    </div></details>`;
  }
  function readyHTML(cap) {
    const p = party();
    if (!p.length) return '';
    const under = p.filter(m => m.lv < cap);
    const evo = p.map(m => ({ m, to: evolvedBy(m.s, m.lv) })).filter(x => x.to !== x.m.s && E.sp(x.to));
    // evolutions you make happen with an item you have, or can get where your run has been
    const P = runProgress();
    const byItem = p.filter(m => !m.noEvo).map(m => ({ m, ways: E.evoWays(m.s).filter(w => w.item && (haveItem(w.item) || itemSources(w.item, P).some(x => x.now))) })).filter(x => x.ways.length);
    if (!under.length && !evo.length && !byItem.length) return '';
    return `<div class="card" id="ready"><div class="lbl">Before you plan</div>
      ${under.length ? `<div class="row"><button class="btn small" id="to-cap">Level ${under.length === p.length ? 'everyone' : esc(under.map(monShort).join(', '))} up to ${cap}</button><span class="note">the cap. The plan works with the levels the Coach has; new moves and evolutions come up as you go.</span></div>` : ''}
      ${evo.map(x => `<div class="evo-row">${icon(x.to)}<span>${esc(monName(x.m))} evolves into <b>${esc(E.sp(x.to).n)}</b> by Lv ${x.m.lv}.</span><button class="btn small" data-evolve="${esc(x.m.key)}" data-to="${x.to}">Evolve</button></div>`).join('')}
      ${byItem.map(x => `<div class="evo-row">${icon(x.m.s)}<span>${esc(monName(x.m))} can evolve: ${x.ways.map(w => `${esc(E.itemName(w.item))} → <b>${esc(E.sp(w.to).n)}</b>`).join(', ')}.</span><button class="btn small" data-evopick="${esc(x.m.key)}">${x.ways.length > 1 || E.evoWays(x.m.s).length > 1 ? 'Which one?' : 'Should I?'}</button></div>`).join('')}</div>`;
  }
  function resultHTML(g, bi) {
    const b = D.bosses[bi];
    const F = S.resultForm && S.resultForm.g === g.first ? S.resultForm : null;
    if (!F) return `<div class="card"><p class="small" style="margin:0">When the fight is over, log how it went. Pokémon that fainted are gone for good${b.ms ? `; a win raises the level cap to ${b.capAfter}` : ''}.</p>
      <div class="row"><button class="btn primary" id="res-won">I won</button>${g.ms ? '' : '<button class="btn" id="res-skip">I skipped it</button>'}<button class="btn ghost" id="res-lost">I lost (run over)</button></div></div>`;
    const p = party().length ? party() : alive();
    return `<div class="card rec"><div class="lbl">You won! Did any of your Pokémon faint? Tap them.</div>
      <div class="chips">${p.map(m => `<button class="chipbtn" data-fainted="${esc(m.key)}" aria-pressed="${F.fainted.includes(m.key)}">${icon(m.s)}${esc(monShort(m))}</button>`).join('')}</div>
      <div class="row"><button class="btn primary" id="res-save">${F.fainted.length ? `Save: won, ${F.fainted.length} fainted` : 'Save: won, nobody fainted'}</button><button class="btn ghost" id="res-cancel">Cancel</button></div></div>`;
  }
  function fightHTML(st) {
    const g = S.focus != null && FLOW.groupOf(S.focus) ? FLOW.groupOf(S.focus) : st.step.g;
    const bi = fightOf(g);
    S.planBoss = bi;   // the plan, the matchups, held items and the live battle all work on this fight
    const b = D.bosses[bi];
    const cap = capNow();
    const team = E.bossTeam(bi, topLevel());
    let h = `<div class="card rec fight-head" id="fight-page" data-fkey="${g.first}">
      <div class="lbl">${g === st.step.g ? (b.ms ? 'Next fight · raises the level cap' : 'Next fight') : 'Fighting out of order'}</div>
      <div class="row"><h2 class="grow">${esc(b.n)}</h2>${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}</div>
      <div class="small muted">${esc(b.cls)}${b.loc ? ' · ' + esc(b.loc.join(', ')) : ''} · cap ${cap}${b.ms ? ` · a win raises it to ${b.capAfter}` : ''}</div>
      <div class="vs-team">${team.map((m, k) => `<span class="vs-mon" style="--k:${k}" title="${esc(E.sp(m.s).n)}">${front(m.s, 's48') || icon(m.s)}<span>Lv ${m.lv}</span></span>`).join('')}</div>
      ${g.members.length > 1 ? variantHTML(g, bi) : ''}
      ${ruleHTML(bi)}
      ${weatherHTML(bi)}
      ${focusHTML(st, g)}
    </div>`;
    if (g === st.step.g && !st.done) h += whereNextHTML(st, true);
    const tab = fightTab(g.first, bi);
    h += fightTabsHTML(g.first, tab);
    h += fightPanelHTML(g.first, tab, bi, cap, resultHTML(g, bi));
    // what else you could do before this fight: areas and side quests the story order puts later
    if (g === st.step.g) h += `<div class="section">${earlyHTML(st.step, FLOW.stillOpen(S.run, st.step.k))}${sideNowHTML(st.step)}</div>`;
    return h;
  }
  /** The weather of the map the fight is on (rain on Route 25 for Bugsy, harsh sun on Cinnabar Island for Blaine...): the
   *  battle starts with it and it lasts until a weather ability or move replaces it. */
  const WX_PILL = { Rain: 'Rain', Sun: 'Harsh sun', Sand: 'Sandstorm' };
  const WX_LINE = {
    Rain: 'Water moves do 1.5x and Fire moves half; Thunder and Hurricane never miss; Swift Swim doubles Speed.',
    Sun: 'Fire moves do 1.5x and Water moves half; Solar Beam needs no charge turn; Chlorophyll doubles Speed.',
    Sand: 'Everything but Rock, Ground and Steel types loses 1/16 of its HP each turn (Focus Sash and Sturdy break); Rock types get 1.5x Sp. Def.',
  };
  function weatherHTML(bi) {
    const b = D.bosses[bi];
    if (!b || !b.wx) return '';
    const where = (b.loc && b.loc[0]) || (b.areas && b.areas[0]) || 'This place';
    return `<div class="banner warn" style="margin-top:8px"><b>${esc(WX_PILL[b.wx] || b.wx)} all battle:</b> ${esc(where)}'s weather starts the fight. ${esc(WX_LINE[b.wx] || '')} A weather ability or move replaces it for 5 turns, then the sky stays clear. The plan and its odds assume it.</div>`;
  }
  /** The boss's rule, and who in your party breaks it (box them before you talk to the boss). */
  function ruleHTML(bi) {
    const r = bossRule(bi);
    if (!r) return '';
    const bad = alive().filter(m => breaksRule(r, m));
    return `<div class="banner warn" style="margin-top:8px"><b>Gym rule:</b> ${esc(r.text)}${bad.length ? `<br>Put these in your PC before you talk to ${esc(D.bosses[bi].n)}: <b>${bad.map(m => esc(monShort(m))).join(', ')}</b>. The plan leaves them out.` : ' Your team is fine.'}</div>`;
  }
  function evolveMon(m, to) {
    const from = E.sp(m.s), into = E.sp(to);
    const slot = from ? from.a.indexOf(m.ab) : 0;
    m.s = to; m.ab = (into.a[slot >= 0 ? slot : 0]) || into.a[0];
  }
  /** You won a fight further on in your path (an optional one): your path now has it where you are. */
  function routeWon(g) {
    const r = FLOW.wonEarly(S.run.route, S.run, g);
    if (r) S.run.route = r;
  }
  async function logWin(g, bi, fainted) {
    const b = D.bosses[bi];
    const capBefore = capNow();
    routeWon(g);
    S.run.beaten = [...new Set(S.run.beaten.concat(g.members))];
    const dead = [];
    for (const key of fainted) { const m = S.roster.find(x => x.key === key); if (m && m.box !== 'dead') { m.box = 'dead'; m.died = Object.assign({ at: Date.now(), before: b.n, fight: g.first }, liveCause(key) || {}); dead.push(m); } }
    if (S.live && g.members.includes(S.live.bi)) dropLive('won');
    S.resultForm = null; S.focus = null; S.openStep = null; S.extraArea = null; S.run.at = null; S.view = null;
    const cap = capNow();
    render();
    if (FLOW.champ && g.first === FLOW.champ.first) celebrateHoF();
    else celebrateWin(b, capBefore, cap, dead);
    funeral(dead);
    for (const m of dead) await store.saveMon(m);
    await store.saveRun();
  }
  function wireRun() {
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    wirePrep();
    main.querySelectorAll('[data-prepfor]').forEach(b => b.onclick = () => { S.planBoss = +b.dataset.prepfor; S.prepOpen = S.planBoss; go('fight'); });
    on('#ex-clear', () => { S.example = false; S.roster = []; render(); });
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const m = S.roster.find(x => x.key === b.dataset.edit); if (m) openMon(m); });
    main.querySelectorAll('details.chap').forEach(d => d.addEventListener('toggle', () => { const k = +d.dataset.ch; if (d.open) S.openChapters.add(k); else S.openChapters.delete(k); }));
    main.querySelectorAll('[data-openstep]').forEach(b => b.onclick = () => { S.openStep = S.openStep === b.dataset.openstep ? null : b.dataset.openstep; render(); });
    main.querySelectorAll('[data-undofight]').forEach(b => b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirm: undo'; b.classList.add('primary'); return; }
      const g = FLOW.groupOf(+b.dataset.undofight);
      S.run.beaten = S.run.beaten.filter(i => !g.members.includes(i));
      S.run.skipped = (S.run.skipped || []).filter(i => i !== g.first);
      S.openStep = null; render(); store.saveRun();
    });
    main.querySelectorAll('[data-markwon]').forEach(b => b.onclick = () => { const g = FLOW.groupOf(+b.dataset.markwon); routeWon(g); S.run.beaten = [...new Set(S.run.beaten.concat(g.members))]; S.openStep = null; render(); store.saveRun(); });
    main.querySelectorAll('[data-route]').forEach(b => b.onclick = () => {
      const how = b.dataset.route;
      if (how === 'off') { const O = FLOW.options(S.run), sug = FLOW.suggest(S.run, O); S.run.sugOff = sug ? JSON.stringify(sug.items) : null; render(); store.saveRun(); return; }
      if (how === 'story') { S.run.route = FLOW.storyOrder(); S.run.at = null; S.view = null; flash('Back to the story’s order.'); render(); keepInView($('#pager')); store.saveRun(); return; }
      const sug = FLOW.suggest(S.run);
      if (!sug) return;
      S.run.route = FLOW.withSuggestion(S.run.route, sug); S.run.sugOff = null; S.run.at = null; S.view = null; S.focus = null;
      render();
      const nb = D.bosses[nextBoss()];
      flash(`Your route is set: next, ${nb.n}${nb.loc && nb.loc.length ? ' in ' + nb.loc[0] : ''}.`);
      keepInView($('#pager')); store.saveRun();
    });
    main.querySelectorAll('[data-later]').forEach(b => b.onclick = () => {
      const g = FLOW.groupOf(+b.dataset.later), r = g && FLOW.postpone(S.run.route, g);
      if (!r) return;
      S.run.route = r; S.run.at = null; S.view = null; S.focus = null; S.resultForm = null;
      render();
      const s = FLOW.steps.find(x => x.kind === 'fight' && x.g === g), after = s && FLOW.steps.slice(s.k + 1).find(x => x.kind === 'fight' && x.g.ms);
      flash(`${D.bosses[fightOf(g)].n} can wait: it's now just before ${after ? D.bosses[fightOf(after.g)].n : 'the next badge'} (cap ${D.bosses[g.first].cap}).`);
      keepInView($('#pager')); store.saveRun();
    });
    main.querySelectorAll('[data-markskip]').forEach(b => b.onclick = () => { S.run.skipped = [...new Set((S.run.skipped || []).concat(+b.dataset.markskip))]; S.openStep = null; render(); store.saveRun(); });
    on('#wipe-end', () => openEndRun('wipe'));
    on('#win-save', () => openEndRun('win', D.bosses[FLOW.champ.first]));
    on('#win-more', () => { S.run.postgame = true; render(); store.saveRun(); });
    // start
    const du = $('#r-dupes'); if (du) du.onchange = () => { S.run.dupes = du.checked; store.saveRun(); };
    const tu = $('#r-tutors'); if (tu) tu.onchange = () => { S.run.tutors = tu.checked; ADV.setOptions({ tutors: S.run.tutors }); store.saveRun(); };
    on('#run-start', () => { if (S.example) { S.example = false; S.roster = []; } S.run.started = Date.now(); render(); store.saveRun(); });
    main.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { if (b.dataset.mode === modeNow()) return; S.run.mode = b.dataset.mode; render(); store.saveRun(); });
    main.querySelectorAll('[data-modeswitch]').forEach(b => b.onclick = () => {
      // changing the difficulty mid-run: the boss teams and level caps change with it
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = `Confirm: switch to ${modeNow() === 'normal' ? 'Hardcore' : 'Normal + Minimal Grinding'}`; b.classList.add('primary'); return; }
      S.run.mode = modeNow() === 'normal' ? 'hardcore' : 'normal'; flash(`Difficulty: ${MODE_NAME[modeNow()]}. Boss teams and level caps changed with it.`); render(); store.saveRun();
    });
    on('#run-import', () => openImport());
    // starter
    wireTiers();
    on('#st-skip', () => { S.run.passed = [...new Set((S.run.passed || []).concat('starter'))]; render(); store.saveRun(); });
    // areas
    wireRoutes();
    const older = $('#older'); if (older) older.addEventListener('toggle', () => { S.olderOpen = older.open; });
    const early = $('#early'); if (early) early.addEventListener('toggle', () => { S.earlyOpen = early.open; });
    const sidenow = $('#sidenow'); if (sidenow) sidenow.addEventListener('toggle', () => { S.sideOpen = sidenow.open; });
    const oa = $('#other-area'); if (oa) oa.onchange = () => { S.extraArea = oa.value || null; S.openArea = oa.value || null; render(); };
    on('#step-next', () => { const id = $('#step-next').dataset.id; S.run.passed = [...new Set((S.run.passed || []).concat(id))]; S.extraArea = null; S.openArea = null; render(); store.saveRun(); });
    wireFight();
  }
  function wireFight() {
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    // trainers on a route: fight one, or mark it beaten or skipped
    main.querySelectorAll('[data-trfight]').forEach(b => b.onclick = () => { S.trainerBi = +b.dataset.trfight; render(); keepInView($('#pager')); });
    main.querySelectorAll('[data-trwon]').forEach(b => b.onclick = () => { setTrainer(+b.dataset.trwon, 'won'); render(); store.saveRun(); });
    main.querySelectorAll('[data-trskip]').forEach(b => b.onclick = () => { setTrainer(+b.dataset.trskip, 'skipped'); render(); store.saveRun(); });
    main.querySelectorAll('[data-trundo]').forEach(b => b.onclick = () => { setTrainer(+b.dataset.trundo, null); render(); store.saveRun(); });
    on('#tr-back', () => { S.trainerBi = null; S.resultForm = null; render(); keepInView($('#pager')); });
    if (!$('#fight-page')) return;   // no fight on the page
    main.querySelectorAll('[data-ftab]').forEach(b => b.onclick = () => { setFightTab(b.dataset.fkey, b.dataset.ftab); render(); keepInView($('#fight-page')); });
    const bi = S.planBoss;
    const tb = D.bosses[bi];
    if (tb && tb.route) {
      // a route trainer: its result is kept with the run, it never moves the level cap
      on('#res-won', () => { S.resultForm = { g: 'tr:' + tb.id, fainted: [] }; render(); });
      on('#res-skip', () => { setTrainer(tb.id, 'skipped'); S.trainerBi = null; S.resultForm = null; render(); store.saveRun(); });
      on('#res-lost', () => openEndRun('wipe', tb));
      main.querySelectorAll('[data-fainted]').forEach(c => c.onclick = () => { const F = S.resultForm, k = c.dataset.fainted; F.fainted = F.fainted.includes(k) ? F.fainted.filter(x => x !== k) : F.fainted.concat(k); render(); });
      on('#res-cancel', () => { S.resultForm = null; render(); });
      on('#res-save', () => logTrainer(tb, S.resultForm.fainted.slice()));
    }
    const g = FLOW.groupOf(bi) || { first: bi, members: [bi] };
    main.querySelectorAll('[data-variant]').forEach(b => b.onclick = () => { S.run.variants = Object.assign({}, S.run.variants, { [b.dataset.g]: +b.dataset.variant }); render(); store.saveRun(); });
    const ff = $('#focus-fight'); if (ff) ff.onchange = () => { if (!ff.value) return; S.focus = +ff.value; S.resultForm = null; render(); scrollToNow(); };
    on('#focus-clear', () => { S.focus = null; S.resultForm = null; render(); scrollToNow(); });
    on('#to-cap', () => levelPartyTo(capNow()));
    main.querySelectorAll('[data-evopick]').forEach(b => b.onclick = () => { const m = S.roster.find(x => x.key === b.dataset.evopick); if (m) { S.sumPage = 'info'; openMon(m); } });
    main.querySelectorAll('[data-evolve]').forEach(b => b.onclick = async () => {
      const m = S.roster.find(x => x.key === b.dataset.evolve); if (!m) return;
      const from = monName(m); evolveMon(m, +b.dataset.to); flash(`${from} evolved into ${E.sp(m.s).n}. Check its moves and ability.`); render(); await store.saveMon(m);
    });
    wireBattlePlan();
    wireTheater();
    wireLiveBlock(bi);
    if (!(tb && tb.route)) {
      on('#res-won', () => { S.resultForm = { g: g.first, fainted: [] }; render(); });
      on('#res-skip', () => { S.run.skipped = [...new Set((S.run.skipped || []).concat(g.first))]; S.focus = null; S.resultForm = null; S.run.at = null; render(); store.saveRun(); });
      on('#res-lost', () => openEndRun('wipe', D.bosses[bi]));
      main.querySelectorAll('[data-fainted]').forEach(c => c.onclick = () => { const F = S.resultForm, k = c.dataset.fainted; F.fainted = F.fainted.includes(k) ? F.fainted.filter(x => x !== k) : F.fainted.concat(k); render(); });
      on('#res-cancel', () => { S.resultForm = null; render(); });
      on('#res-save', () => logWin(g, bi, S.resultForm.fainted.slice()));
    }
    // one-on-one matchups and movesets once the page is up
    const key = planKey();
    setTimeout(() => {
      const box = $('#fight-more');
      if (box && S.screen === 'run' && S.planBoss === bi && planKey() === key) {
        const P = matchups();
        box.innerHTML = planExtrasHTML(P, true);
        wirePlan(P);
      }
    }, 30);
  }

  // ---------------- import from a save file ----------------
  const BADGES = ['Boulder Badge', 'Cascade Badge', 'Thunder Badge', 'Rainbow Badge', 'Soul Badge', 'Marsh Badge', 'Volcano Badge', 'Earth Badge'];
  function openImport() {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    let parsed = null;
    function draw(msg) {
      const p = parsed;
      sheet.innerHTML = `<div class="inner"><div class="row"><h2 class="grow">Import from your save file</h2><button class="btn ghost" id="im-close">Close</button></div>
        <div class="card"><p class="small" style="margin:0">In My Boy!, save in-game, then export the save: menu → <b>Export save</b> (it makes a <b>.sav</b> file). Pick that file here. Nothing is uploaded: the file is read on your phone.</p>
          <div class="dropzone"><input type="file" id="im-file" accept=".sav,.srm,.sa1,application/octet-stream"><span class="note">Beta: Radical Red's save layout was read from the engine source, not yet checked against a real save. Check the preview before importing.</span></div>
          ${msg ? `<div class="banner">${esc(msg)}</div>` : ''}</div>
        ${p ? `<div class="card"><h3>Your party (${p.party.length})</h3>${p.party.map(m => { const sp = E.sp(m.s); return `<div class="slot">${icon(m.s, 'x2')}<div class="who"><b>${esc(m.nick ? m.nick + ' (' + sp.n + ')' : sp.n)}</b>
              <span class="small">Lv ${m.lv} · ${esc(natureText(m.nat))} · ${esc(m.ab || '')}${m.it ? ' · ' + esc(E.itemName(m.it)) : ''}</span>
              <span class="small muted">${m.mv.map(id => esc(E.mv(id) ? E.mv(id).f : '?')).join(', ')}</span></div>${m.maxHp ? `<div style="width:90px">${hpBar(100 * m.hp / m.maxHp)}</div>` : ''}</div>`; }).join('') || '<p class="muted small">No party Pokémon found.</p>'}
            <p class="small" style="margin:0">PC boxes: ${p.boxes.length} Pokémon. Badges: ${p.badges.length}.${p.bag ? ` Bag: ${p.bag.filter(x => tmOfItem(x.id) != null).length} TMs and ${p.bag.filter(x => tmOfItem(x.id) == null && (D.items[x.id] || {}).c).length} held items.` : ''}</p>
            ${p.bag ? '<label class="row small"><input type="checkbox" id="im-bag" checked> Also import your TMs and held items (beta)</label>' : ''}
            ${p.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
            <label class="row small"><input type="checkbox" id="im-boxes" ${p.boxes.length ? '' : 'disabled'}> Also import the ${p.boxes.length} Pokémon in your PC boxes</label>
            <label class="row small"><input type="checkbox" id="im-badges" checked ${p.badges.length ? '' : 'disabled'}> Mark the gyms of your ${p.badges.length} badges as beaten</label>
            <div class="row"><button class="btn primary" id="im-go">Import</button><span class="note">Pokémon already in the Coach are updated (matched by the game's personality value); the rest are added. Nothing is deleted.</span></div></div>` : ''}
      </div>`;
      $('#im-close').onclick = close;
      $('#im-file').onchange = async ev => {
        const f = ev.target.files[0]; if (!f) return;
        try { parsed = SR.read(await f.arrayBuffer()); draw(''); }
        catch (e) { parsed = null; draw(e.message || String(e)); }
      };
      const go = $('#im-go');
      if (go) go.onclick = async () => {
        if (S.example) { S.example = false; S.roster = []; }
        const take = p.party.map(m => Object.assign({}, m, { box: 'party' })).concat($('#im-boxes').checked ? p.boxes.map(m => Object.assign({}, m, { box: 'box' })) : []);
        const changed = [];
        let partyCount = 0;
        for (const t of take) {
          let m = t.pid ? S.roster.find(r => r.pid === t.pid && r.box !== 'dead') : null;
          const fields = { s: t.s, lv: t.lv, nat: t.nat, ab: t.ab, it: t.it, mv: t.mv.slice(0, 4), nick: t.nick || (m && m.nick) || '', pid: t.pid };
          if (m) Object.assign(m, fields);
          else { m = Object.assign({ key: 'mon-' + uid(), met: 'Imported', ord: Date.now() + changed.length }, fields); S.roster.push(m); }
          m.box = t.box === 'party' && partyCount < 6 ? 'party' : (m.box === 'party' && t.box !== 'party' ? 'box' : t.box === 'party' ? 'box' : m.box || 'box');
          if (m.box === 'party') partyCount++;
          changed.push(m);
        }
        // anything else still marked as in the party goes to the box, so the party matches the game
        for (const r of S.roster) if (r.box === 'party' && !changed.includes(r)) r.box = 'box';
        if ($('#im-bag') && $('#im-bag').checked && p.bag) {
          const inCase = new Set(p.bag.map(x => tmOfItem(x.id)).filter(t => t != null));
          S.run.tms = [...new Set((S.run.tms || []).concat([...inCase]))].sort((x, y) => x - y);
          // the save's TM case is the truth: TMs the Coach thought you'd picked up but your case doesn't have, you missed
          if (inCase.size) S.run.tmNo = [...tmsAuto()].filter(t => !inCase.has(t)).concat(S.run.tmNo || []).filter((t, k, a) => a.indexOf(t) === k).sort((x, y) => x - y);
          S.run.bag = [...new Set((S.run.bag || []).concat(p.bag.filter(x => tmOfItem(x.id) == null && (D.items[x.id] || {}).c).map(x => x.id)))];
        }
        if ($('#im-badges').checked) for (const k of p.badges) { const b = D.bosses.find(x => x.ms === BADGES[k]); if (b && !S.run.beaten.includes(b.i)) S.run.beaten.push(b.i); }
        close(); render();
        for (const m of S.roster) await store.saveMon(m);
        await store.saveRun();
        flash(`Imported ${changed.length} Pokémon from your save.`);
      };
    }
    draw('');
  }

  // ---------------- RUNS: the current run, starting over, past runs and the starter tier list ----------------
  const RESULT = { wipe: ['Wiped out', 'v-lose'], quit: ['Gave up', 'v-risky'], crash: ['Game crashed', 'v-ok'], win: ['Won', 'v-safe'] };
  const fmtDate = t => (t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
  function lastBeatenMajor() {
    let last = null;
    for (const b of D.bosses) if (!b.route && S.run.beaten.includes(b.i) && (b.ms || b.cat === 'gym' || b.cat === 'e4' || b.cat === 'rival')) last = b;
    return last;
  }
  function runSummary() {
    const enc = Object.values(S.run.enc || {});
    const last = lastBeatenMajor();
    return {
      milestones: milestonesDone(), cap: capNow(), beaten: S.run.beaten.length, lastBeaten: last ? last.n : null,
      caught: enc.filter(e => e && e.r === 'caught').length, missed: enc.filter(e => e && e.r === 'failed').length, areas: enc.length,
      alive: alive().length, fainted: S.roster.filter(m => m.box === 'dead').length, mode: modeNow(),
    };
  }
  function teamIcons(team) {
    return `<div class="team-icons">${team.map(m => `<span class="t" style="${m.box === 'dead' ? 'opacity:.45;filter:grayscale(1)' : ''}" title="${esc((E.sp(m.s) || {}).n || '')}">${icon(m.s) || esc((E.sp(m.s) || {}).n || '?')}<span>${m.box === 'dead' ? '✝' : 'Lv ' + m.lv}</span></span>`).join('')}</div>`;
  }
  let TIERS = null, tiersLoading = null;
  function loadTiers() {
    if (TIERS || tiersLoading) return tiersLoading;
    const want = modeNow();
    tiersLoading = fetch(want === 'normal' ? 'starters-normal.json' : 'starters.json').then(r => (r.ok ? r.json() : null)).then(v => { if (modeNow() !== want) return; TIERS = v; if (S.screen === 'runs' || S.screen === 'run') render(); }).catch(() => { TIERS = { error: true }; });
    return tiersLoading;
  }
  const TIER_COLORS = { S: '#e0523e', A: '#e8963a', B: '#e8c22c', C: '#5bb36a', D: '#5b8fd6' };
  function tierListHTML(choose) {
    if (!TIERS) { loadTiers(); return '<div class="empty">Loading the starter tier list…</div>'; }
    if (TIERS.error || !TIERS.starters) return '<div class="empty">The starter tier list didn’t load.</div>';
    const pick = S.tierPick != null ? TIERS.starters.find(x => x.s === S.tierPick) : null;
    const byFirst = S.tierSort === 'first' && TIERS.starters[0].first != null;
    const firstRows = byFirst ? `<ol class="first-rank">${TIERS.starters.slice().sort((a, b) => b.first - a.first).map(x => {
        const ff = (x.fights || []).filter(f => f[5] != null);
        return `<li><button class="chipbtn" data-tier="${x.s}" aria-pressed="${S.tierPick === x.s}">${icon(x.s)}${esc(x.name)}</button><span class="small muted">${ff.map(f => `${esc(f[0])} ${(f[5] * f[4]).toFixed(1)}/${f[4]}`).join(' · ')}</span></li>`;
      }).join('')}</ol>` : '';
    const rows = byFirst ? firstRows : ['S', 'A', 'B', 'C', 'D'].map(t => {
      const list = TIERS.starters.filter(x => x.tier === t);
      if (!list.length) return '';
      return `<div class="tier"><span class="tl" style="background:${TIER_COLORS[t]}">${t}</span><div class="chips">${list.map(x =>
        `<button class="chipbtn" data-tier="${x.s}" aria-pressed="${S.tierPick === x.s}">${icon(x.s)}${esc(x.name)}</button>`).join('')}</div></div>`;
    }).join('');
    let detail = '';
    if (pick) {
      const bar = (v, label) => `<div class="small" style="display:grid;grid-template-columns:7.5em 1fr 3em;gap:6px;align-items:center"><span>${label}</span><div class="progress"><span style="width:${Math.max(0, Math.min(100, 100 * (v + 1) / 4))}%"></span></div><span class="num">${v.toFixed(2)}</span></div>`;
      const fightLine = f => `${esc(f.name)} (cap ${f.cap}): ${f.handles.toFixed(f.handles % 1 ? 1 : 0)} of ${f.size}`;
      detail = `<div class="card" style="box-shadow:none;border-width:2px">
        <div class="slot">${front(pick.stages[pick.stages.length - 1].s)}<div class="who"><b>#${pick.rank} ${esc(pick.name)} <span class="tag">tier ${pick.tier}</span></b>
          <span class="small">${pick.stages.map((st, k) => `${esc(E.sp(st.s).n)}${k ? ' (Lv ' + st.lv + ')' : ''}`).join(' → ')}</span>
          <div class="row" style="gap:4px">${typesHTML(pick.types)}<span class="small muted">Gen ${pick.gen} · ${esc(pick.type)} ball · final base total ${pick.bst}</span></div></div></div>
        ${pick.first != null ? bar(pick.first, 'First fights') : ''}${bar(pick.early, 'Early game')}${bar(pick.late, 'Rest of the run')}
        ${(pick.fights || []).some(f => f[5] != null) ? `<div class="small"><b>The first fights, alone</b> (one on one from full HP · against their whole team, no items):
          <ul class="first-fights">${(pick.fights || []).filter(f => f[5] != null).map(f => `<li><b>${esc(f[0])}</b> (cap ${f[1]}): beats ${(+f[3]).toFixed(f[3] % 1 ? 1 : 0)} of ${f[4]} one on one · knocks out ${(f[5] * f[4]).toFixed(1)} of ${f[4]} in a row</li>`).join('')}</ul>
          <span class="muted">Your catches have to cover the rest.</span></div>` : ''}
        <dl class="kv"><dt>Nature</dt><dd>${esc(pick.nature)} tested best (set it free with the Nature Change service)</dd>
          <dt>Ability</dt><dd>${esc(pick.ability || '—')}${pick.hidden ? ` · hidden: ${esc(pick.hidden)}` : ''}</dd>
          <dt>Rival</dt><dd>He takes the ${esc(pick.rival)} line, so his ${esc(pick.rival)} fights are the ones scored here</dd>
          <dt>Key moves</dt><dd>${pick.keyMoves.map(k => esc(E.mv(k.id) ? E.mv(k.id).f : '?') + (k.lv === 0 ? ' (on evolving)' : k.lv ? ` (Lv ${k.lv})` : '')).join(', ')}</dd>
          <dt>Best vs</dt><dd>${pick.best.map(fightLine).join('<br>')}</dd>
          <dt>Struggles vs</dt><dd>${pick.worst.map(fightLine).join('<br>')}</dd></dl>
        ${choose ? `<div class="row"><button class="btn primary" data-choose="${pick.s}">Choose ${esc(pick.name)}</button><span class="note">Then set the nature and ability you got.</span></div>` : ''}
      </div>`;
    }
    return `<div class="card"><p class="small" style="margin:0">All 27 starters Oak's Lab offers (the generation setting changes the three balls), ranked for ${esc(MODE_NAME[modeNow()])} from the game's data. Each one is tested at every major fight's level cap up to the Champion (${TIERS.fights} fights), evolved by level as it would be by then, with its best level-up moves and nature, one-on-one against each of the boss's Pokémon. The first fights (the rival, Falkner, Brock and Archer) are also played out whole, the starter alone against their whole team, and count 40%: a nuzlocke ends at its first wipe, and that's when your starter is most of your team. Tap one for details.</p>
      <div class="row small"><span class="seg" role="group" aria-label="Rank by"><button data-tiersort="run" aria-pressed="${!byFirst}">Whole run</button><button data-tiersort="first" aria-pressed="${byFirst}">First fights</button></span>${byFirst ? '<span class="muted">Their Pokémon knocked out in a row, alone, no items</span>' : ''}</div>
      ${rows}${detail}
      <p class="note" style="margin:0">Scores run from 3 (beats every boss Pokémon safely) to −1 (loses to all of them); one Pokémon alone rarely beats a whole boss team, so even the best sit near 1. TMs and tutors aren't assumed, so Pokémon that rely on them can do better than this.</p></div>`;
  }
  /** What your runs say: where you lose Pokemon, how each starter did, who you rely on, encounter luck, the AI check. */
  function insightsHTML() {
    const H = S.history || [];
    const AC = S.run.aiChecks;
    if (!H.length && !(AC && AC.n)) return '';
    const parts = [];
    if (H.length) {
      const ms = H.map(h => (h.progress || {}).milestones || 0);
      const wins = H.filter(h => h.result === 'win').length;
      parts.push(`<div class="small">${H.length} finished run${H.length > 1 ? 's' : ''}: ${wins} won, average ${(ms.reduce((a, b) => a + b, 0) / H.length).toFixed(1)} of 16 milestones, best ${Math.max(...ms)}.</div>`);
      // where Pokemon fall
      const deaths = new Map(), ends = new Map();
      for (const h of H) {
        for (const m of h.team || []) if (m.box === 'dead') { const k = (m.died && m.died.before) || 'unknown'; deaths.set(k, (deaths.get(k) || 0) + 1); }
        if (h.result !== 'win' && h.endedAt) ends.set(h.endedAt, (ends.get(h.endedAt) || 0) + 1);
      }
      const top = [...deaths.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (top.length) parts.push(`<div><div class="lbl">Where your Pokémon fall</div>${top.map(([k, n]) => `<div class="small">${k === 'unknown' ? 'Unrecorded' : 'Before ' + esc(k)}: ${n} lost</div>`).join('')}</div>`);
      const topEnds = [...ends.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (topEnds.length) parts.push(`<div><div class="lbl">Runs ended at</div>${topEnds.map(([k, n]) => `<div class="small">${esc(k)}: ${n} run${n > 1 ? 's' : ''}</div>`).join('')}</div>`);
      // starters you used, against the tier list
      const st = new Map();
      for (const h of H) if (h.starter) { const x = st.get(h.starter) || { n: 0, ms: 0, wins: 0 }; x.n++; x.ms += (h.progress || {}).milestones || 0; if (h.result === 'win') x.wins++; st.set(h.starter, x); }
      if (st.size) {
        const tierOf = sid => (TIERS && TIERS.starters ? (TIERS.starters.find(t => t.s === sid) || {}).tier : null);
        parts.push(`<div><div class="lbl">Your starters</div>${[...st.entries()].sort((a, b) => b[1].ms / b[1].n - a[1].ms / a[1].n).map(([sid, x]) =>
          `<div class="slot">${icon(+sid)}<div class="who"><span class="small"><b>${esc(E.sp(+sid) ? E.sp(+sid).n : '?')}</b>${tierOf(+sid) ? ` · tier ${tierOf(+sid)}` : ''}</span><span class="small muted">${x.n} run${x.n > 1 ? 's' : ''}, average ${(x.ms / x.n).toFixed(1)} milestones${x.wins ? `, ${x.wins} won` : ''}</span></div></div>`).join('')}</div>`);
      }
      // who you rely on
      const used = new Map();
      for (const h of H) for (const m of h.team || []) { const k = E.sp(m.s) ? E.sp(m.s).g : m.s; const x = used.get(k) || { s: m.s, n: 0, alive: 0 }; x.n++; if (m.box !== 'dead') x.alive++; used.set(k, x); }
      const favs = [...used.values()].filter(x => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 6);
      if (favs.length) parts.push(`<div><div class="lbl">Pokémon you keep using</div><div class="team-icons">${favs.map(x => `<span class="t">${icon(x.s)}<span>${x.n} runs, ${Math.round(100 * x.alive / x.n)}% lived</span></span>`).join('')}</div></div>`);
      const caught = H.reduce((a, h) => a + ((h.enc || {}).caught || 0), 0), missed = H.reduce((a, h) => a + ((h.enc || {}).missed || 0), 0);
      if (caught + missed) parts.push(`<div class="small">Encounters: ${caught} caught, ${missed} missed (${Math.round(100 * caught / (caught + missed))}% caught).</div>`);
    }
    if (AC && AC.n) {
      parts.push(`<div><div class="lbl">AI check (all your live battles)</div><div class="small">The boss did what the ported AI predicted ${AC.ok} of ${AC.n} times (${Math.round(100 * AC.ok / AC.n)}%).</div>
        ${(AC.misses || []).slice(-3).reverse().map(c => `<div class="small muted">${esc(c.boss)}: ${esc(c.mon)} used ${esc(c.actual)}, predicted ${esc(c.predicted)}</div>`).join('')}
        ${AC.n >= 10 ? '<div class="note">If you send me the misses, I can check them against the engine and tighten the AI.</div>' : ''}</div>`);
    }
    return `<section class="section"><div class="head"><h2>Insights</h2></div><div class="card" style="gap:10px">${parts.join('')}</div></section>`;
  }
  function renderRuns() {
    const r = runSummary();
    const runNo = S.run.no || S.history.length + 1;
    const wins = S.history.filter(h => h.result === 'win').length;
    const best = S.history.slice().sort((a, b) => ((b.progress || {}).milestones || 0) - ((a.progress || {}).milestones || 0))[0];
    let html = `<section class="section"><div class="card rec"><div class="row"><h2 class="grow">Run #${runNo}</h2><span class="pill">${S.example ? 'example team' : 'started ' + fmtDate(S.run.started || (S.roster.length ? Math.min(...S.roster.map(m => m.ord || Date.now())) : null))}</span></div>
      <dl class="kv"><dt>Progress</dt><dd>${r.milestones} of 16 milestones · cap ${r.cap}${r.lastBeaten ? ` · last beat ${esc(r.lastBeaten)}` : ''}</dd>
        <dt>Encounters</dt><dd>${r.caught} caught, ${r.missed} missed, ${r.areas} areas done</dd>
        <dt>Team</dt><dd>${r.alive} alive, ${r.fainted} fainted</dd></dl>
      ${S.roster.length ? teamIcons(S.roster) : '<p class="small muted" style="margin:0">No Pokémon yet. Pick a starter below, or add one under Pokémon.</p>'}
      <div class="row"><button class="btn primary" id="run-end" ${S.example || (!S.roster.length && !S.run.beaten.length) ? 'disabled' : ''}>End this run…</button><button class="btn" data-go="run">Back to the run</button>
        <span class="note">Saves it to your history, then clears your party, boxes, encounters, beaten bosses and TMs for a fresh start. Your settings stay.</span></div></div></section>`;
    html += insightsHTML();
    html += `<section class="section"><div class="head"><h2>Starter tier list</h2></div>${tierListHTML(false)}</section>`;
    html += `<section class="section"><div class="head"><h2>Past runs</h2>${S.history.length ? `<span class="muted small">${S.history.length} run${S.history.length > 1 ? 's' : ''} · ${wins} won${best && best.progress ? ` · furthest: ${best.progress.milestones} milestones (run #${best.no})` : ''}</span>` : ''}</div>
      ${S.history.length ? S.history.map(h => {
        const [label, cls] = RESULT[h.result] || ['Ended', 'v-ok'];
        const p = h.progress || {};
        const days = h.started && h.ended ? Math.max(1, Math.round((h.ended - h.started) / 86400000)) : null;
        const deaths = (h.team || []).filter(m => m.box === 'dead');
        return `<div class="card" data-hist="${esc(h.id)}"><div class="row"><b class="grow" style="font-family:var(--font-display);font-size:18px">Run #${h.no || '?'}</b><span class="tag">${h.mode === 'normal' ? 'Normal' : 'Hardcore'}</span><span class="verdict ${cls}">${label}</span></div>
          <div class="small">${fmtDate(h.started)} – ${fmtDate(h.ended)}${days ? ` · ${days} day${days > 1 ? 's' : ''}` : ''}${h.starter && E.sp(h.starter) ? ` · starter ${esc(E.sp(h.starter).n)}` : ''}</div>
          <dl class="kv"><dt>Reached</dt><dd>${p.milestones || 0} of 16 milestones · cap ${p.cap || '—'}${p.lastBeaten ? ` · last beat ${esc(p.lastBeaten)}` : ''}</dd>
            ${h.endedAt ? `<dt>Ended at</dt><dd>${esc(h.endedAt)}</dd>` : ''}
            <dt>Encounters</dt><dd>${(h.enc || {}).caught || 0} caught, ${(h.enc || {}).missed || 0} missed</dd>
            ${deaths.length ? `<dt>Lost</dt><dd>${deaths.map(m => `${esc((E.sp(m.s) || {}).n || '?')}${m.died && m.died.before ? ` (before ${esc(m.died.before)})` : ''}`).join(', ')}</dd>` : ''}
            ${h.notes ? `<dt>Notes</dt><dd>${esc(h.notes)}</dd>` : ''}</dl>
          ${teamIcons(h.team || [])}
          <div class="row"><button class="btn small ghost" data-delhist="${esc(h.id)}">Delete…</button></div></div>`;
      }).join('') : '<div class="empty">Finished runs show up here: how far you got, your team, who fell and where.</div>'}</section>`;
    html += battleLogsHTML();
    main.innerHTML = html;
    const end = $('#run-end'); if (end) end.onclick = () => openEndRun(alive().length ? 'quit' : 'wipe');
    const fl = $('#fl-load');
    if (fl) fl.onclick = async () => {
      S.fightLogs = 'loading'; renderRuns();
      try { S.fightLogs = await store.loadFights(); } catch (e) { S.fightLogs = { error: (e && e.code) || 'error' }; }
      if (S.screen === 'runs') renderRuns();
    };
    // a log's text is filled in when you open it (a long list stays light)
    main.querySelectorAll('details[data-fl]').forEach(el => el.addEventListener('toggle', () => {
      const pre = el.querySelector('pre'), d = Array.isArray(S.fightLogs) ? S.fightLogs.find(x => x.key === el.dataset.fl) : null;
      if (el.open && pre && d && !pre.textContent) pre.textContent = fightText(d);
    }));
    // replay a log through the simulator: the AI's picks, damage ranges, who moved first (replay.js)
    main.querySelectorAll('[data-flcheck]').forEach(b => b.onclick = () => {
      const d = Array.isArray(S.fightLogs) ? S.fightLogs.find(x => x.key === b.dataset.flcheck) : null;
      const out = b.closest('details').querySelector('.fl-check'); if (!d || !out || !RP) return;
      b.disabled = true; out.hidden = false; out.textContent = 'Replaying…';
      setTimeout(() => {
        let r = null;
        try { r = RP.check(d); } catch (e) { out.textContent = 'Couldn’t replay it: ' + (e && e.message ? e.message : e); b.disabled = false; return; }
        const lines = RP.details(r);
        out.innerHTML = `<p style="margin:4px 0">${esc(RP.summary(r))}</p>${lines.length ? `<ul style="margin:4px 0;padding-left:18px">${lines.slice(0, 30).map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="muted" style="margin:4px 0">Everything matched.</p>'}
          <p class="note" style="margin:4px 0">Each turn is replayed from where the battle stood, as you reported it. "Its first pick" is what the boss AI as ported now does most often there; a damage range covers every damage roll, without critical hits you didn't report.</p>`;
        b.disabled = false;
      }, 30);
    });
    wireTiers();
    main.querySelectorAll('[data-delhist]').forEach(b => b.onclick = () => {
      if (b.dataset.armed) { const id = b.dataset.delhist; S.history = S.history.filter(h => h.id !== id); renderRuns(); store.deleteHist(id); return; }
      b.dataset.armed = '1'; b.textContent = 'Confirm delete'; b.classList.add('primary');
    });
  }
  const FIGHT_RESULT = { won: 'won', lost: 'lost', draw: 'draw (a loss)', ended: 'left unfinished', open: 'in progress' };
  /** Past runs: your saved battle logs, loaded when you ask, newest first; each opens to its turn-by-turn text. */
  function battleLogsHTML() {
    const F = S.fightLogs;
    let body;
    if (!F) body = `<div class="row"><button class="btn" id="fl-load">Show battle logs</button><span class="note">Every battle you play live in the Coach is saved here turn by turn: what both sides did, what the Coach expected, HP after each turn.</span></div>`;
    else if (F === 'loading') body = '<p class="small muted" style="margin:0">Loading…</p>';
    else if (F.error) body = `<p class="small" style="margin:0">Couldn’t load them (${esc(F.error)}).</p>`;
    else if (!F.length) body = '<p class="small muted" style="margin:0">No battle logs yet. Play a fight live in the Coach and every turn you report is saved here.</p>';
    else body = F.map(d => `<details data-fl="${esc(d.key)}"><summary class="small"><b>${esc(d.fight || '?')}</b> · run #${esc(d.run || '?')} · ${fmtDate(d.started)} · ${(d.turns || []).length} turn${(d.turns || []).length === 1 ? '' : 's'} · ${esc(FIGHT_RESULT[d.result] || d.result || '')}</summary>${RP ? `<div class="row"><button class="btn small" data-flcheck="${esc(d.key)}">Check against the simulator</button></div><div class="small fl-check" hidden></div>` : ''}<pre class="fightlog"></pre></details>`).join('');
    return `<section class="section"><div class="head"><h2>Battle logs</h2>${Array.isArray(F) && F.length ? `<span class="muted small">${F.length} saved</span>` : ''}</div><div class="card">${body}</div></section>`;
  }
  function wireTiers() {
    main.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => { S.tierPick = S.tierPick === +b.dataset.tier ? null : +b.dataset.tier; render(); });
    main.querySelectorAll('[data-tiersort]').forEach(b => b.onclick = () => { S.tierSort = b.dataset.tiersort; render(); });
    main.querySelectorAll('[data-choose]').forEach(b => b.onclick = () => {
      const sid = +b.dataset.choose;
      openEditor(null, { s: sid, lv: 5, met: 'Starter', onSave: m => { S.run.starter = sid; if (!S.run.started) S.run.started = Date.now(); S.tierPick = null; store.saveRun(); celebrateCatch(m.s, 'starter'); } });
    });
  }
  /** End the run: how it ended and where, saved to your history; the next run starts fresh. at: the fight it ended at. */
  function openEndRun(preset, at) {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    let result = preset || 'wipe';
    const nb = at || D.bosses[nextBoss()];
    const majors = D.bosses.filter(b => !b.route && (b.ms || b.cat === 'gym' || b.cat === 'e4' || b.cat === 'rival')).filter((b, k, arr) => k === arr.findIndex(x => x.n === b.n && x.cap === b.cap));
    function draw() {
      const r = runSummary();
      const no = S.run.no || S.history.length + 1;
      sheet.innerHTML = `<div class="inner"><div class="row"><h2 class="grow">Start run #${no + 1}</h2><button class="btn ghost" id="er-close">Cancel</button></div>
        <div class="card"><div class="lbl">How did run #${no} end?</div>
          <span class="seg" role="group" aria-label="Result">${Object.entries(RESULT).map(([k, [l]]) => `<button data-res="${k}" aria-pressed="${result === k}">${l}</button>`).join('')}</span>
          <div class="field"><label for="er-at">Where</label><select id="er-at" class="inline">
            <option value="">—</option>
            ${(nb && !majors.some(b => b.n === nb.n && b.cap === nb.cap) ? [nb] : []).concat(majors).map(b => `<option value="${esc(b.n)} (cap ${b.cap})" ${b.n === nb.n && b.cap === nb.cap ? 'selected' : ''}>${esc(b.n)} (${esc(b.cls)}, cap ${b.cap})</option>`).join('')}
            <option value="A route or wild battle">A route or wild battle</option><option value="Somewhere else">Somewhere else</option></select></div>
          <div class="field"><label for="er-notes">Notes (optional)</label><textarea id="er-notes" rows="3" style="padding:8px 10px;border-radius:10px;border:1px solid var(--line);background:var(--surface)" placeholder="What went wrong, what to try next time"></textarea></div>
          <p class="small" style="margin:0">Run #${no} goes into your history: ${r.milestones} milestones, cap ${r.cap}, ${S.roster.length} Pokémon (${r.fainted} fainted), ${r.caught} catches. Run #${no + 1} starts right away with the same rules, at choosing your starter.</p>
          <div class="row"><button class="btn primary" id="er-go">Save run #${no} and start run #${no + 1}</button></div></div></div>`;
      $('#er-close').onclick = close;
      sheet.querySelectorAll('[data-res]').forEach(b => b.onclick = () => { result = b.dataset.res; const n = $('#er-notes').value, at = $('#er-at').value; draw(); $('#er-notes').value = n; $('#er-at').value = at; });
      $('#er-go').onclick = async () => {
        const btn = $('#er-go'); btn.disabled = true; btn.textContent = 'Saving…';
        await endRun(result, $('#er-at').value, $('#er-notes').value.trim());
        S.run.started = Date.now();          // the next run starts now: straight to choosing a starter
        await store.saveRun();
        close(); go('run'); scrollToNow();
        celebrate(`<div class="cele-kicker">Run #${S.run.no} begins!</div><div class="cele-sub">Run #${S.run.no - 1} is in your history. Now choose your starter.</div>`, 2600, 'is-start');
      };
    }
    draw();
  }
  async function endRun(result, endedAt, notes) {
    const r = runSummary();
    const no = S.run.no || S.history.length + 1;
    const starter = S.run.starter || (S.roster.find(m => /starter/i.test(m.met || '')) || {}).s || null;
    const h = {
      id: uid(), no, result, endedAt: endedAt || '', notes: notes || '', starter,
      started: S.run.started || (S.roster.length ? Math.min(...S.roster.map(m => m.ord || Date.now())) : Date.now()), ended: Date.now(),
      progress: { milestones: r.milestones, cap: r.cap, beaten: r.beaten, lastBeaten: r.lastBeaten }, mode: r.mode,
      enc: { caught: r.caught, missed: r.missed, areas: r.areas },
      team: S.roster.map(m => ({ s: m.s, lv: m.lv, nick: m.nick || '', box: m.box, met: m.met || '', died: m.died || null })),
    };
    S.history = [h].concat(S.history);
    await store.saveHist(h);
    const keys = S.roster.map(m => m.key);
    S.roster = [];
    S.run = newRun(no + 1, S.run);
    if (S.live) dropLive('ended');
    S.focus = null; S.resultForm = null; S.openStep = null; S.extraArea = null; S.openChapters = new Set(); lastNow = null;
    S.plans = {}; planCache = { key: '', plan: null }; S.planBoss = null; S.tierPick = null;
    S.battle = { boss: null, them: 0, me: null, themHp: 100, meHp: 100, themBoost: {}, meBoost: {}, weather: 'auto', themStatus: '', meStatus: '' };
    for (const k of keys) await store.deleteMon(k);
    await store.saveRun();
  }

  /** Regular trainers on each route become plannable fights after the bosses (they never count as progress). */
  function addRouteTrainers() {
    D.routeStart = D.bosses.length;
    const trials = new Set(((D.side && D.side.trials) || []).map(t => t.tr));   // a trial's trainer battles with the trial's team, not its own
    for (const [tid, t] of Object.entries(D.trainers || {})) {
      if (trials.has(+tid)) continue;
      const party = t.party.filter(m => E.sp(m.s)).map(m => ({ s: m.s, lv: m.lv, rel: m.rel, iv: m.iv || [31, 31, 31, 31, 31, 31], ev: m.ev || null,
        nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0], abr: m.abr || undefined, it: m.it || null, mv: (m.mv || []).filter(id => E.mv(id)) }));
      if (!party.length) continue;
      D.bosses.push({ i: D.bosses.length, id: +tid, n: t.n, cls: t.cls, cat: 'trainer', dbl: t.dbl, cap: null, party, route: true, areas: t.a, ai: t.ai, wx: t.wx, way: t.way || 0 });
    }
  }

  // ---------------- boot ----------------
  async function boot() {
    if (!window.calc || !window.createEngine || !window.createSim || !window.createAdvice || !window.createFlow) { main.innerHTML = '<div class="empty">The damage calculator didn’t load. Check your connection and reload.</div>'; return; }
    try {
      const r = await fetch('rrdata.json'); if (!r.ok) throw new Error('HTTP ' + r.status);
      D = await r.json();
    } catch (e) { main.innerHTML = `<div class="empty">The game data didn’t load (${esc(e.message)}). Reload to try again.</div>`; return; }
    E = window.createEngine(window.calc, D);
    SIM = window.createSim(E);
    ADV = window.createAdvice(E, SIM);
    STR = window.createStrategy ? window.createStrategy(E, SIM) : null;
    RP = window.createReplay ? window.createReplay(E, SIM) : null;
    SR = window.createSaveReader ? window.createSaveReader(D) : null;
    LIVE = window.createLive ? window.createLive(D, SR) : null;
    FLOW = window.createFlow(D);
    addRouteTrainers();
    loadTiers();
    const sprites = fetch('sprites/index.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
    SPR = await Promise.race([sprites, new Promise(res => setTimeout(() => res(null), 4000))]);
    if (!SPR) sprites.then(v => { if (v) { SPR = v; render(); } });
    render();
    store.init();
  }
  boot();
})();
