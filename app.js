/* Compte Comuna — app principal */
(() => {
'use strict';

const CFG = window.CC_CONFIG;
const sb = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);

const MONTHS = ['gener','febrer','març','abril','maig','juny','juliol','agost','setembre','octubre','novembre','desembre'];
const MSHORT = ['gen','feb','mar','abr','mai','jun','jul','ago','set','oct','nov','des'];
const fmtE = new Intl.NumberFormat('ca-ES', { style: 'currency', currency: 'EUR' });
const fmtE0 = new Intl.NumberFormat('ca-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmt = n => fmtE.format(n || 0);
const fmt0 = n => fmtE0.format(n || 0);
const pct = n => isFinite(n) ? (n * 100).toFixed(0) + ' %' : '—';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const pad = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const sum = (arr, f = x => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const signed = t => t.kind === 'income' ? Number(t.amount) : -Number(t.amount);

function parseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/[€\s ]/g, '').replace(/EUR/i, '');
  if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s); if (neg) s = s.slice(1, -1);
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) {
    if (lc > ld) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  } else if (lc > -1) s = s.replace(/\./g, '').replace(',', '.');
  else if (ld > -1 && /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return neg ? -n : n;
}

/* ---------- state ---------- */
const S = {
  user: null, me: null,
  members: [], cats: [], rules: [], settings: { opening_balance: 0, opening_date: '2026-01-01' }, tx: [], goals: [], gmoves: [], trips: [],
  year: new Date().getFullYear(), month: new Date().getMonth(),
  f: { despeses: { m: null, c: 'all', p: 'all', q: '' }, ingressos: { m: null, c: 'all', p: 'all', q: '' } },
};
const catById = id => S.cats.find(c => c.id === id);
const memById = id => S.members.find(m => m.id === id);
const catName = id => catById(id)?.name || 'Sense categoria';
const catColor = id => catById(id)?.color || '#999999';
/* ---------- categories per any ----------
   Cada categoria té l'any des del qual val (c.year). Un any fa servir el joc de categories que va
   començar aquell any o, si no en té, el de l'últim any anterior que en té. Així, quan comença un any
   es poden fer categories noves sense tocar les dels anys anteriors. */
const setYears = () => [...new Set(S.cats.map(c => c.year || 0))].sort((a, b) => a - b);
function setOf(y) { const ys = setYears(); let r = ys[0]; for (const v of ys) if (v <= y) r = v; return r ?? y; }
const ownSet = y => setYears().includes(y);
const inSet = (c, y = S.year) => !!c && (c.year || 0) === setOf(y);
const yearOfDate = d => Number(String(d || todayISO()).slice(0, 4));
// nom del període d'un joc: "2024–2026" o "des de 2027"
function setName(y) { const s0 = setOf(y), n = setYears().find(v => v > s0); return n ? (n - 1 === s0 ? String(s0) : `${s0}–${n - 1}`) : `des de ${s0}`; }
// la mateixa categoria (pel nom) dins del joc d'un altre any
const sameIn = (c, y) => !c ? null : inSet(c, y) ? c : S.cats.find(x => x.kind === c.kind && !x.archived && inSet(x, y) && norm(x.name).trim() === norm(c.name).trim()) || null;
const catLabel = id => { const c = catById(id); return c && !inSet(c) ? `${c.name} (${setName(c.year)})` : catName(id); };
const catsOf = (kind, y = S.year) => S.cats.filter(c => c.kind === kind && !c.archived && inSet(c, y)).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
// totes, també les arxivades (per als informes i l'històric): les arxivades van al final
const catsAll = (kind, y = S.year) => { const used = new Set(S.tx.filter(t => t.date.startsWith(y + '-')).map(t => rawOf(t).category_id)); return S.cats.filter(c => c.kind === kind && (inSet(c, y) || used.has(c.id))).sort((a, b) => a.archived - b.archived || a.sort - b.sort || a.name.localeCompare(b.name)); };
const catsArch = (kind, y = S.year) => S.cats.filter(c => (!kind || c.kind === kind) && c.archived && inSet(c, y)).sort((a, b) => a.name.localeCompare(b.name));
// opcions de filtre amb les categories arxivades (en un grup a part)
const archOpts = (kinds, sel) => { const l = [].concat(...[].concat(kinds).map(k => catsArch(k))); return l.length ? `<optgroup label="Arxivades">${l.map(c => `<option value="${c.id}" ${String(c.id) === String(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : ''; };
// opció per a un moviment que encara té una categoria arxivada
const archSel = (sel, y = S.year) => { const c = catById(sel); return c && (c.archived || !inSet(c, y)) ? `<option value="${c.id}" selected>${esc(c.name)} (${c.archived ? 'arxivada' : setName(c.year)})</option>` : ''; };
const yearTx = (y = S.year) => S.tx.filter(t => t.date.startsWith(y + '-'));
const monthTx = (y, m) => S.tx.filter(t => t.date.startsWith(`${y}-${pad(m + 1)}-`));
const monthsElapsed = y => { const n = new Date(); return y < n.getFullYear() ? 12 : y > n.getFullYear() ? 0 : n.getMonth() + 1; };

function balanceAt(iso) {
  const od = S.settings.opening_date;
  return Number(S.settings.opening_balance) + sum(S.tx.filter(t => t.date >= od && t.date <= iso), signed);
}
const lastDay = (y, m) => `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;

/* ---------- toast ---------- */
let toastT;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}
function fail(e) { console.error(e); toast('Error: ' + (e?.message || e)); }

/* ---------- pantalla i tàctil ---------- */
const deskMQ = matchMedia('(min-width: 900px)');
const isDesk = () => deskMQ.matches;
deskMQ.addEventListener('change', () => { if (S.user) route(); });
// cap camp de text no ha de suggerir valors escrits abans
const noSuggest = root => (root.querySelectorAll ? root : document).querySelectorAll('input:not([type=password]):not([type=checkbox]):not([type=color]):not([type=file]), textarea').forEach(el => {
  el.setAttribute('autocomplete', 'off'); el.setAttribute('autocorrect', 'off'); el.setAttribute('autocapitalize', el.id === 'lUser' ? 'none' : 'sentences'); el.setAttribute('spellcheck', 'false');
});
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches && n.matches('input,textarea')) noSuggest(n.parentElement || document); else noSuggest(n); } }))).observe(document.documentElement, { childList: true, subtree: true });
noSuggest(document);

/* ---------- data ---------- */
// Un moviment d'una categoria de retorn (p. ex. "Retorn a Robert") no és una despesa:
// es tracta com una aportació negativa d'aquella persona. L'original es guarda a t.raw per editar-lo.
function derive(t0) {
  const t = { ...t0, amount: Number(t0.amount) };
  const c = catById(t.category_id);
  if (t.kind === 'expense' && c && c.return_member_id) return { ...t, kind: 'income', amount: -t.amount, member_id: c.return_member_id, ret: true, raw: t };
  return t;
}
const rawOf = t => (t && t.raw) || t;
const amtTxt = t => { const v = t.kind === 'income' ? t.amount : -t.amount; return (v >= 0 ? '+' : '−') + fmt(Math.abs(v)); };
const amtPos = t => t.kind === 'income' && t.amount > 0;
async function loadAll() {
  const [m, c, r, s] = await Promise.all([
    sb.from('members').select('*').order('id'),
    sb.from('categories').select('*').order('sort'),
    sb.from('rules').select('*').order('id'),
    sb.from('settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  for (const x of [m, c, r, s]) if (x.error) throw x.error;
  S.members = m.data; S.cats = c.data; S.rules = r.data;
  if (s.data) S.settings = s.data;
  S.tx = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('transactions').select('*').order('date', { ascending: false }).order('id', { ascending: false }).range(from, from + 999);
    if (error) throw error;
    S.tx.push(...data.map(derive));
    if (data.length < 1000) break;
  }
  await reloadGoals().then(runAutoGoals).catch(e => { console.warn('objectius', e); });
  await reloadTrips().catch(e => { console.warn('viatges', e); S.trips = []; });
  S.me = S.members.find(x => x.user_id === S.user?.id) || null;
  fillYears();
}

function fillYears() {
  const years = new Set([new Date().getFullYear(), Number(S.settings.opening_date.slice(0, 4)), S.year]);
  S.tx.forEach(t => years.add(Number(t.date.slice(0, 4))));
  setYears().forEach(y => { if (y) years.add(y); });
  const sel = $('#yearSel');
  sel.innerHTML = [...years].sort((a, b) => b - a).map(y => `<option ${y === S.year ? 'selected' : ''}>${y}</option>`).join('');
}

/* ---------- auth ---------- */
function hideSplash() {
  const el = $('#splash'); if (!el || el.classList.contains('out')) return;
  el.classList.add('out'); setTimeout(() => el.remove(), 250);
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = '#ffffff';
}
$('#splash').addEventListener('click', hideSplash);
setTimeout(hideSplash, 8000);
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) await enter(session.user); else showLogin();
  hideSplash();
}
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#lUser').focus(); }
async function enter(user) {
  S.user = user;
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#view').innerHTML = '<div class="empty">Carregant…</div>';
  try { await loadAll(); askNewYear(); } catch (e) { fail(e); }
  route();
}
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const u = $('#lUser').value.trim().toLowerCase();
  const email = u.includes('@') ? u : `${u}@${CFG.loginDomain}`;
  $('#lErr').textContent = '';
  const btn = e.submitter; btn.disabled = true;
  const { data, error } = await sb.auth.signInWithPassword({ email, password: $('#lPass').value });
  btn.disabled = false;
  if (error) { $('#lErr').textContent = 'Usuari o contrasenya incorrectes'; return; }
  $('#lPass').value = '';
  enter(data.user);
});
$('#logoutBtn').addEventListener('click', async () => { await sb.auth.signOut(); S.tx = []; showLogin(); });
$('#yearSel').addEventListener('change', e => { S.year = Number(e.target.value); S.f.despeses.c = S.f.ingressos.c = 'all'; if (S.mv) S.mv.c = 'all'; if (S.month > 11) S.month = 0; route(); });

/* ---------- charts ---------- */
let charts = [];
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function destroyCharts() { charts.forEach(c => c.destroy()); charts = []; }
function chart(canvasId, cfg, reg) {
  const el = document.getElementById(canvasId); if (!el) return;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css('--text-2');
  Chart.defaults.borderColor = css('--grid');
  Chart.defaults.animation = false;
  Chart.defaults.events = [];
  Chart.defaults.plugins.tooltip.enabled = false;
  Chart.defaults.layout.padding = { top: 20, right: 12 };
  const c = new Chart(el, cfg); (reg || charts).push(c); return c;
}
const valueLabels = {
  id: 'valueLabels',
  afterDatasetsDraw(ch) {
    if (ch.config.type === 'doughnut') return;
    const { ctx } = ch, horiz = ch.options.indexAxis === 'y';
    const stacked = !!(ch.options.scales && ((ch.options.scales.x || {}).stacked || (ch.options.scales.y || {}).stacked));
    const metas = ch.getSortedVisibleDatasetMetas(); if (!metas.length) return;
    ctx.save(); ctx.font = '700 10px ' + Chart.defaults.font.family; ctx.fillStyle = css('--text');
    const k = v => { const a = Math.abs(v), sg = v < 0 ? '−' : ''; return a >= 1000 ? sg + (a / 1000).toFixed(1).replace('.', ',').replace(',0', '') + 'k' : sg + Math.round(a); };
    const text = (t, x, y, rot) => { if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t, 0, 0); ctx.restore(); } else ctx.fillText(t, x, y); };
    if (stacked) {
      const last = metas[metas.length - 1];
      last.data.forEach((el, i) => {
        const tot = metas.reduce((acc, m) => acc + (Number(ch.data.datasets[m.index].data[i]) || 0), 0); if (!tot) return;
        const t = k(tot), w = ctx.measureText(t).width;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; text(t, el.x, el.y - 3, w > el.width + 8);
      });
    } else metas.forEach(m => {
      const ds = ch.data.datasets[m.index];
      const step = m.data.length > 1 ? Math.abs(m.data[1].x - m.data[0].x) : 999;
      m.data.forEach((el, i) => {
        const v = Number(ds.data[i]); if (!v && v !== 0 || v === 0 && m.type !== 'line') return;
        const t = k(v), w = ctx.measureText(t).width;
        if (m.type === 'line') { if (w + 4 > step && i % 2) return; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; text(t, el.x, el.y - 6); }
        else if (horiz) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; text(t, el.x + 6, el.y); }
        else { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; text(t, el.x, el.y - 3, w > el.width + 4); }
      });
    });
    ctx.restore();
  },
};
if (window.Chart) Chart.register(valueLabels);

/* ---------- popup genèric ---------- */
let popCharts = [], popOnClose = null;
const pchart = (id, cfg) => chart(id, cfg, popCharts);
const lockBg = on => document.documentElement.classList.toggle('lock', on || $('#popDialog').open || $('#txDialog').open);
function openPop({ title, sub = '', render, after, onClose, wide = true, full = false, fit = false }) {
  const d = $('#popDialog');
  d.classList.toggle('full', full);
  d.classList.toggle('fit', fit);
  const draw = () => { popCharts.forEach(c => c.destroy()); popCharts = []; $('#popBody').innerHTML = render(); if (after) after($('#popBody'), draw); };
  $('#popTitle').textContent = title; $('#popSub').textContent = sub;
  d.classList.toggle('narrow', !wide);
  popOnClose = onClose || null;
  if (!d.open) d.showModal();
  lockBg(true);
  draw(); $('#popBody').scrollTop = 0;
}
function closePop() { if ($('#popDialog').open) $('#popDialog').close(); }
$('#popClose').onclick = closePop;
$('#popDialog').addEventListener('close', () => { lockBg(false); popCharts.forEach(c => c.destroy()); popCharts = []; const f = popOnClose; popOnClose = null; if (f) f(); });
$('#popDialog').addEventListener('click', e => { if (e.target === e.currentTarget) closePop(); });
(() => {
  const d = $('#popDialog'); let y0 = null, dy = 0;
  const start = e => { if (isDesk() || d.classList.contains('full')) return; if (e.target.closest('.pop-body') && $('#popBody').scrollTop > 0) return; y0 = e.touches[0].clientY; dy = 0; d.style.transition = 'none'; };
  const move = e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) { d.style.transform = `translateY(${dy}px)`; if (e.cancelable && dy > 8) e.preventDefault(); } };
  const end = () => { if (y0 == null) return; d.style.transition = 'transform .15s ease-out'; if (dy > 110) closePop(); d.style.transform = ''; y0 = null; };
  d.addEventListener('touchstart', start, { passive: true }); d.addEventListener('touchmove', move, { passive: false }); d.addEventListener('touchend', end); d.addEventListener('touchcancel', end);
})();
const lineOpts = () => ({ maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip }, scales: { y: moneyAxis, x: catAxis } });
const barOpts = lineOpts;
function para(t) { return `<p class="explain">${t}</p>`; }
function miniKpis(items) { return `<div class="mkpis">${items.map(([l, v, s, cls]) => `<div class="mk"><div class="lbl">${l}</div><div class="val ${cls || ''}">${v}</div>${s ? `<div class="sub">${s}</div>` : ''}</div>`).join('')}</div>`; }
const tip = {
  backgroundColor: () => css('--surface'), titleColor: () => css('--text'), bodyColor: () => css('--text'),
  borderColor: () => css('--border'), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true,
  callbacks: { label: ctx => ` ${ctx.dataset.label ? ctx.dataset.label + ': ' : ''}${fmt(ctx.parsed[ctx.chart.options.indexAxis === 'y' ? 'x' : 'y'])}` },
};
const moneyAxis = { grid: { color: () => css('--grid') }, border: { display: false }, ticks: { callback: v => fmt0(v), maxTicksLimit: 6 } };
const catAxis = { grid: { display: false }, border: { display: false } };
const barDs = (label, data, color) => ({ label, data, backgroundColor: color, borderRadius: 99, borderSkipped: false, maxBarThickness: 12, borderWidth: 0 });

function legendHTML(items) { return `<div class="legend">${items.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`; }

function monthlyIncExp(y) {
  const inc = Array(12).fill(0), exp = Array(12).fill(0);
  yearTx(y).forEach(t => { const m = Number(t.date.slice(5, 7)) - 1; (t.kind === 'income' ? inc : exp)[m] += t.amount; });
  return { inc, exp };
}
function byCategory(list, top = 8) {
  const map = new Map();
  list.forEach(t => map.set(t.category_id, (map.get(t.category_id) || 0) + t.amount));
  let rows = [...map].map(([id, v]) => ({ id, name: catName(id), color: catColor(id), v })).sort((a, b) => b.v - a.v);
  if (rows.length > top) {
    const rest = rows.slice(top - 1);
    rows = rows.slice(0, top - 1).concat({ id: 'altres', name: 'Resta', color: '#999999', v: sum(rest, r => r.v) });
  }
  return rows;
}
function catBarChart(id, rows) {
  if (!rows.length) { const el = document.getElementById(id); if (el) el.parentElement.innerHTML = '<div class="empty">Sense despeses en aquest període.</div>'; return; }
  return chart(id, {
    type: 'bar',
    data: { labels: rows.map(r => r.name), datasets: [{ ...barDs('', rows.map(r => r.v), rows.map(r => r.color)), maxBarThickness: 14 }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { top: 4, right: 48 } }, plugins: { legend: { display: false }, tooltip: tip },
      scales: { x: moneyAxis, y: catAxis } },
  });
}

function catListHTML(rows) {
  if (!rows.length) return '<div class="empty">Sense despeses en aquest període.</div>';
  const max = Math.max(...rows.map(r => r.v));
  return `<div class="clist">${rows.map(r => `<div class="citem"><div class="body"><div class="row"><span class="pill"><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</span><span class="num">${fmt(r.v)}</span></div>
    <div class="bar"><span style="width:${r.v / max * 100}%;background:${r.color}"></span></div></div></div>`).join('')}</div>`;
}
function moveListHTML(list, limit = 0) {
  if (!list.length) return '<div class="empty">Encara no hi ha moviments.</div>';
  const rows = limit ? list.slice(0, limit) : list;
  return `<div class="mlist">${rows.map(t => {
    const inc = t.kind === 'income', who = memById(t.member_id)?.name;
    return `<div class="mitem" data-tx="${t.id}" role="button" tabindex="0"><div class="body"><div class="t">${esc(t.description) || esc(catName(t.category_id))} ${t.is_fixed ? '<span class="tag">fix</span>' : ''}${t.ret ? '<span class="tag">retorn</span>' : ''}${tripTag(t)}</div>
    <div class="s">${esc(catName(t.category_id))}${who ? ' · ' + esc(who) : ''} · ${fmtDate(t.date)}</div></div>
    <div class="amt" style="color:${amtPos(t) ? 'var(--good)' : 'var(--text)'}">${amtTxt(t)}</div></div>`;
  }).join('')}</div>${limit && list.length > limit ? `<p class="muted" style="margin:12px 0 0;font-size:13px">Mostrant ${limit} de ${list.length}</p>` : ''}`;
}

/* ---------- router ---------- */
const routes = { resum: viewResum, despeses: () => viewList('expense'), ingressos: () => viewList('income'), moviments: viewMoves, objectius: viewGoals, viatges: viewTrips, importar: viewImport, config: viewConfig };
function current() { return (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'resum'; }
function route() {
  if (!S.user) return;
  if (current() === 'mes') { S.f.despeses.m = String(S.month); location.replace('#/despeses'); return; }
  const r = routes[current()] ? current() : 'resum';
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === (r === 'importar' ? 'config' : r)));
  const add = $('#addBtn');
  add.innerHTML = `<span class="l-long">${(r === 'despeses' ? '+ Afegir despesa' : r === 'ingressos' ? '+ Afegir ingrés' : r === 'objectius' ? '+ Nou objectiu' : r === 'viatges' ? '+ Nou viatge' : '+ Nou moviment')}</span><span class="l-short">${(r === 'despeses' ? '+ Despesa' : r === 'ingressos' ? '+ Ingrés' : r === 'objectius' ? '+ Objectiu' : r === 'viatges' ? '+ Viatge' : '+ Moviment')}</span>`;
  add.classList.toggle('exp', r === 'despeses'); add.classList.toggle('inc', r === 'ingressos');
  document.documentElement.style.setProperty('--head-h', $('#top').offsetHeight + 'px');
  const on = $('#nav a.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  destroyCharts();
  routes[r]();
}
window.addEventListener('hashchange', route);

/* ---------- shared rendering ---------- */
function kpi(lbl, val, sub = '', cls = '') {
  return `<div class="card kpi"><div class="lbl">${lbl}</div><div class="val ${cls}">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}
function txTable(list, { showCat = true, showMember = true, limit = 0 } = {}) {
  if (!list.length) return '<div class="empty">Encara no hi ha moviments.</div>';
  const rows = limit ? list.slice(0, limit) : list;
  return `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Descripció</th>${showCat ? '<th>Categoria</th>' : ''}${showMember ? '<th class="hide-sm">Persona</th>' : ''}<th class="r">Import</th></tr></thead><tbody>
  ${rows.map(t => `<tr class="click" data-tx="${t.id}"><td class="num">${fmtDate(t.date)}</td>
    <td class="desc" title="${esc(t.description)}">${esc(t.description) || '<span class="muted">—</span>'} ${t.is_fixed ? '<span class="tag">fix</span>' : ''}</td>
    ${showCat ? `<td><span class="pill"><span class="dot" style="background:${catColor(t.category_id)}"></span>${esc(catName(t.category_id))}</span></td>` : ''}
    ${showMember ? `<td class="hide-sm">${esc(memById(t.member_id)?.name || '')}</td>` : ''}
    <td class="r ${amtPos(t) ? 'pos' : ''}">${amtTxt(t)}</td></tr>`).join('')}
  </tbody></table></div>${limit && list.length > limit ? `<p class="muted" style="margin:12px 0 0;font-size:13px">Mostrant ${limit} de ${list.length}</p>` : ''}`;
}
function bindTxClicks(root = $('#view')) {
  $$('[data-tx]', root).forEach(tr => { const go = () => openTx(S.tx.find(t => t.id == tr.dataset.tx)); tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
}

/* ---------- RESUM ---------- */
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const kfmt = v => { const a = Math.abs(v), s = v < 0 ? '−' : ''; return a >= 1000 ? s + (a / 1000).toFixed(1).replace('.', ',').replace(',0', '') + 'k' : s + Math.round(a); };
function resumData(y) {
  const yt = yearTx(y);
  const incL = yt.filter(t => t.kind === 'income'), expL = yt.filter(t => t.kind === 'expense');
  const inc = sum(incL, t => t.amount), exp = sum(expL, t => t.amount);
  const isCur = y === new Date().getFullYear();
  const upto = isCur ? new Date().getMonth() + 1 : 12;
  const { inc: mi, exp: me } = monthlyIncExp(y);
  const active = MONTHS.map((n, i) => ({ n, i, a: mi[i], b: me[i], s: mi[i] - me[i] })).filter(r => r.a || r.b);
  return { y, yt, incL, expL, inc, exp, sav: inc - exp, isCur, upto, mi, me, active, nm: Math.max(active.length, 1) };
}

/* ---- peces visuals (sense hover: els valors sempre visibles) */
function sparkHTML(vals, color) {
  const max = Math.max(1, ...vals.map(Math.abs));
  return `<div class="spark" aria-hidden="true">${vals.map(v => `<span style="height:${Math.max(4, Math.abs(v) / max * 100)}%;${color ? `background:${color}` : ''}"></span>`).join('')}</div>`;
}
function ringHTML(p) {
  const c = 2 * Math.PI * 15, f = Math.max(0, Math.min(1, p || 0)) * c;
  return `<svg width="64" height="64" viewBox="0 0 36 36" role="img" aria-label="${pct(p)}"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--grid)" stroke-width="5"/>
    <circle cx="18" cy="18" r="15" fill="none" stroke="var(--good-bar)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${f.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 18 18)"/></svg>`;
}
// escriptori: barres verticals per mes amb el valor escrit en vertical
function fluxColsHTML(rows) {
  if (!rows.length) return '<div class="empty">Sense dades.</div>';
  const max = Math.max(1, ...rows.flatMap(r => [r.a, r.b]));
  const bar = (v, c, ink) => `<div class="fxb"><span class="fxv" style="color:${ink}">${v ? kfmt(v) : ''}</span><span class="fxr" style="height:${Math.max(0, v) / max * 100}%;background:${c}"></span></div>`;
  return `<div class="fxcols">${rows.map(r => `<div class="fxc"><div class="fxbars">${bar(r.a, css('--income'), css('--income-ink'))}${bar(r.b, css('--expense'), css('--expense-ink'))}</div><span class="fxm">${MSHORT[r.i]}</span></div>`).join('')}</div>`;
}
// files per mes amb dues barres (o més) i el valor escrit
function fluxRowsHTML(rows, series, withDiff) {
  if (!rows.length) return '<div class="empty">Sense dades.</div>';
  const max = Math.max(1, ...rows.flatMap(r => series.map(s => r[s.k])));
  return `<div class="frows">${rows.map(r => `<div class="frow"><span class="m">${r.label}</span><div class="bars">
    ${series.map(s => `<div class="vbar"><span style="width:${Math.max(0, r[s.k]) / max * 76}%;background:${s.color}"></span><b style="color:${s.ink || s.color}">${fmt0(r[s.k])}</b></div>`).join('')}
    ${withDiff ? `<span class="diff ${r.s < 0 ? 'neg' : 'pos'}">${r.s < 0 ? '−' : '+'}${fmt0(Math.abs(r.s))}</span>` : ''}</div></div>`).join('')}</div>`;
}
// línia: amb el valor de cada punt, o només amb eixos per orientar-se
function niceTicks(hi) {
  if (hi <= 0) return [0, 1];
  const raw = hi / 3, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p, t = [];
  for (let v = 0; v < hi + step * 0.999; v += step) t.push(v);
  return t;
}
function lineHTML(vals, labels, { h = 190, color = 'var(--primary)', values = true, axis = false } = {}) {
  if (!vals.length) return '<div class="empty">Sense dades.</div>';
  const n = vals.length, lo = Math.min(0, ...vals);
  const ticks = axis ? niceTicks(Math.max(1, ...vals)) : null;
  const hi = axis ? ticks[ticks.length - 1] : Math.max(1, ...vals);
  const top = values ? 14 : 4, span = values ? 80 : 90;
  const X = i => n === 1 ? 50 : i / (n - 1) * 100, Y = v => top + (1 - (v - lo) / (hi - lo)) * span;
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(2)} ${Y(v).toFixed(2)}`).join(' ');
  return `<div class="lchart ${axis ? 'axis' : ''}" style="height:${h}px">
    ${axis ? ticks.map(t => `<span class="gl" style="top:${Y(t)}%"><b>${kfmt(t)}</b></span>`).join('') : ''}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="${d} L${X(n - 1)} ${Y(lo)} L${X(0)} ${Y(lo)} Z" fill="${color}" fill-opacity=".08"/>
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
    ${vals.map((v, i) => `<span class="pt" style="left:${X(i)}%;top:${Y(v)}%;border-color:${color}"></span>${values ? `<span class="lb" style="left:${X(i)}%;top:${Y(v)}%">${kfmt(v)}</span>` : ''}`).join('')}</div>
    <div class="lmonths ${axis ? 'axis' : ''}">${labels.map(l => `<span>${l}</span>`).join('')}</div>`;
}
// columnes apilades o amb signe, amb el total escrit a dalt
function colsHTML(items, { signed = false, h = 130, fill = false } = {}) {
  if (!items.length) return '<div class="empty">Sense dades.</div>';
  const max = Math.max(1, ...items.map(it => Math.abs(signed ? it.v : sum(it.parts, p => p.v))));
  const room = h - 30;
  const H = v => fill ? `${(v / max * 74).toFixed(2)}%` : `${v / max * room}px`;
  return `<div class="cols ${fill ? 'fill' : ''}" ${fill ? '' : `style="height:${h}px"`}>${items.map(it => {
    if (signed) {
      return `<div><span class="t ${it.v < 0 ? 'neg' : ''}">${it.t ?? kfmt(it.v)}</span><span class="c rt" style="height:max(2px, ${H(Math.abs(it.v))});background:${it.v < 0 ? 'var(--bad)' : 'var(--good-bar)'}"></span><span class="m">${it.m}</span></div>`;
    }
    const tot = sum(it.parts, p => p.v);
    return `<div><span class="t">${tot ? kfmt(tot) : ''}</span>${it.parts.slice().reverse().map((p, j) => `<span class="c ${j === 0 ? 'rt' : ''}" style="height:${H(Math.max(0, p.v))};background:${p.color}"></span>`).join('')}${tot ? '' : '<span class="zero"></span>'}<span class="m">${it.m}</span></div>`;
  }).join('')}</div>`;
}
function donutHTML(rows, center) {
  const tot = sum(rows, r => r.v); if (!tot) return '';
  let acc = 0; const stops = rows.map(r => { const a = acc / tot * 360, b = (acc += r.v) / tot * 360; return `${r.color} ${a.toFixed(1)}deg ${Math.max(a, b - 1.5).toFixed(1)}deg, var(--surface) ${Math.max(a, b - 1.5).toFixed(1)}deg ${b.toFixed(1)}deg`; });
  return `<div class="donut" style="background:conic-gradient(${stops.join(',')})"><div>${center}</div></div>`;
}
function chips2x2(a, b, c, d) { return `<div class="ichips quad">${a}${b}${c}${d}</div>`; }
function chipHTML(l, v, s = '', cls = '') { return `<div class="ichip ${cls}"><div class="l">${l}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`; }
function catRows(expL, nm) {
  const kind = 'expense';
  // agrupa pel nom: una llista pot tenir moviments d'anys amb jocs de categories diferents
  const byName = new Map();
  S.cats.filter(c => c.kind === kind).sort((a, b) => inSet(b) - inSet(a)).forEach(c => {
    const k = norm(c.name).trim();
    if (!byName.has(k)) byName.set(k, { id: c.id, ids: new Set(), name: c.name, color: c.color, budget: c.archived || !inSet(c) ? 0 : Number(c.budget) || 0 });
    byName.get(k).ids.add(c.id);
  });
  const groups = [...byName.values()].concat([{ id: null, ids: null, name: 'Sense categoria', color: '#94a3b8', budget: 0 }]);
  return groups.map(g => {
    const l = expL.filter(t => g.id === null ? !catById(t.category_id) : g.ids.has(t.category_id));
    const v = sum(l, t => t.amount);
    return { ...g, v, n: l.length, avg: v / nm };
  }).filter(r => r.v).sort((a, b) => b.v - a.v);
}
function catListHTML2(rows, tot, withAvg) {
  rows = rows.filter(r => r.v > 0);
  const max = Math.max(1, ...rows.map(r => r.v));
  return `<div class="clist">${rows.map(r => `<div class="crow">
    <span class="pill" style="font-weight:600"><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</span>
    <span class="num" style="font-weight:700">${fmt0(r.v)}</span>
    <div class="bar"><span style="width:${r.v / max * 100}%;background:${r.color}"></span></div>
    <span class="r2 ${withAvg && r.budget && r.avg > r.budget ? 'over' : ''}">${pct(r.v / tot)}${withAvg ? ` · ${withAvg && r.budget && r.avg > r.budget ? '⚠ ' : ''}${fmt0(r.avg)}/mes` : ''}</span></div>`).join('')}</div>`;
}

function viewResum() {
  const D = resumData(S.year), { y, inc, exp, sav, isCur, mi, me, upto, nm, active } = D;
  const bal = balanceAt(isCur ? todayISO() : `${y}-12-31`);
  const bals = MONTHS.slice(0, upto).map((_, i) => balanceAt(lastDay(y, i)));
  const contrib = S.members.map(m => ({ m, v: sum(D.incL.filter(t => t.member_id === m.id), t => t.amount), n: D.incL.filter(t => t.member_id === m.id && t.amount > 0).length }));
  const totC = sum(contrib, c => c.v);
  const cats = catRows(D.expL, nm), te = sum(cats, r => r.v);
  const catsTop = cats.length > 6 ? cats.slice(0, 5).concat([{ name: 'Resta', color: '#94a3b8', v: sum(cats.slice(5), r => r.v) }]) : cats;
  const savs = mi.slice(0, upto).map((v, i) => v - me[i]);
  const det = id => `<button class="btn soft sm" data-pop="${id}">Detall</button>`;

  $('#view').innerHTML = `
  <div class="first">
    <section class="hero tap" data-pop="full" role="button" tabindex="0" aria-label="Saldo de la compte. Obrir el detall">
      <div class="top-l">${isCur ? 'Saldo de la compte' : 'Saldo a 31/12/' + y}</div>
      <div><div class="big ${bal < 0 ? 'neg' : ''}">${fmt(bal)}</div>${bals.length > 1 ? sparkHTML(bals) : ''}</div>
      <div class="chips">${contrib.map(c => `<span class="chip">${esc(c.m.name)} ${totC ? pct(c.v / totC) : '—'}</span>`).join('')}</div>
    </section>
    <div class="kpi4">
      <div class="kpi tap" data-pop="kinc" role="button" tabindex="0"><div class="lbl">Ingressos</div><div class="val" style="color:var(--income-ink)">${fmt0(inc)}</div>${sparkHTML(mi.slice(0, upto), 'var(--income)')}<div class="sub">${fmt0(inc / nm)}/mes</div></div>
      <div class="kpi tap" data-pop="kexp" role="button" tabindex="0"><div class="lbl">Despeses</div><div class="val" style="color:var(--expense-ink)">${fmt0(exp)}</div>${sparkHTML(me.slice(0, upto), 'var(--expense)')}<div class="sub">${fmt0(exp / nm)}/mes</div></div>
      <div class="kpi tap" data-pop="ksav" role="button" tabindex="0"><div class="lbl">Estalvi</div><div class="val ${sav < 0 ? 'neg' : 'pos'}">${fmt0(sav)}</div>${sparkHTML(savs.map(v => Math.max(0, v)), 'var(--good-bar)')}<div class="sub">${fmt0(sav / nm)}/mes</div></div>
      <div class="kpi tap" data-pop="krate" role="button" tabindex="0"><div class="lbl">Taxa d'estalvi</div><div class="ring">${ringHTML(inc ? sav / inc : 0)}<div class="val pos" style="margin:0">${inc ? pct(sav / inc) : '—'}</div></div></div>
    </div>
  </div>
  <div class="gres-wrap">${goalsResumCardHTML()}</div>
  <div class="secs">
    <section class="card"><div class="sec-h"><h3>Flux mensual</h3>${det('flux')}</div>
      ${legendHTML([['Ingressos', css('--income')], ['Despeses', css('--expense')]])}
      ${isDesk() ? fluxColsHTML(active) : fluxRowsHTML(active.map(r => ({ ...r, label: MSHORT[r.i] })), [{ k: 'a', color: css('--income'), ink: css('--income-ink') }, { k: 'b', color: css('--expense'), ink: css('--expense-ink') }])}</section>
    <section class="card"><div class="sec-h"><h3>Evolució del saldo</h3>${det('saldo')}</div>
      ${bals.length ? `<div class="sec-sub">De ${fmt0(balanceAt(`${y - 1}-12-31`))} a ${fmt0(bals[bals.length - 1])}</div>` : ''}
      ${lineHTML(bals, MSHORT.slice(0, upto).map(m => m.charAt(0).toUpperCase()), { values: false, axis: true, h: 170 })}</section>
    <section class="card"><div class="sec-h"><h3>On van els diners</h3>${det('cats')}</div>
      ${cats.length ? `<div class="stack">${catsTop.map(r => `<span style="width:${r.v / te * 100}%;background:${r.color}"></span>`).join('')}</div>${catListHTML2(catsTop, te)}` : '<div class="empty">Encara no hi ha despeses.</div>'}</section>
    <section class="card"><div class="sec-h"><h3>Aportacions per persona</h3>${det('aport')}</div>
      ${totC ? `<div class="split">${contrib.filter(c => c.v).map((c, i, a) => `<span style="width:${c.v / totC * 100}%;background:${c.m.color};${i === a.length - 1 && a.length > 1 ? 'justify-content:flex-end;' : ''}">${esc(c.m.name)} ${pct(c.v / totC)}</span>`).join('')}</div>` : ''}
      <div class="pboxes">${contrib.map(c => `<div class="pbox"><div class="n">${esc(c.m.name)}</div><div class="v">${fmt0(c.v)}</div><div class="s">${c.n} aportacions</div></div>`).join('')}</div></section>
  </div>
  <div class="secs year">${annualHTML(y)}${catMonthHTML(y)}</div>`;

  $$('[data-gom]').forEach(el => el.onclick = () => {
    const F = S.f.despeses; F.m = el.dataset.gom; F.c = el.dataset.goc || 'all'; location.hash = '#/despeses'; scrollTo({ top: 0 });
  });
  const pops = { flux: popFlux, cats: popCats, saldo: popSaldo, aport: popAport, full: popSaldoFull, kinc: popKInc, kexp: popKExp, ksav: popKSav, krate: popKRate };
  $$('[data-pop]').forEach(el => {
    const go = e => { e.stopPropagation(); pops[el.dataset.pop](resumData(S.year)); };
    el.onclick = go;
    el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } };
  });
}

/* ---- pop-up: flux mensual */
function popFlux(D) {
  const { y, active, nm } = D, ti = sum(active, r => r.a), te = sum(active, r => r.b);
  openPop({ title: 'Flux mensual', sub: String(y), render: () => {
    if (!active.length) return '<div class="empty">Encara no hi ha moviments aquest any.</div>';
    const bySav = [...active].sort((a, b) => b.s - a.s), best = bySav[0], worst = bySav[bySav.length - 1];
    const left = (ti - te) / nm;
    return `<div class="ichips three">${chipHTML('Entrades', fmt0(ti), fmt0(ti / nm) + '/mes', 'blue')}${chipHTML('Sortides', fmt0(te), fmt0(te / nm) + '/mes', 'orange')}
      ${chipHTML('Us queda', fmt0(left), 'cada mes', left < 0 ? 'red' : 'green')}</div>
      <div class="ichips two">${chipHTML('Millor mes', cap(best.n), (best.s >= 0 ? '+' : '') + fmt0(best.s), 'green')}
      ${chipHTML('Pitjor mes', cap(worst.n), (worst.s >= 0 ? '+' : '') + fmt0(worst.s), worst.s < 0 ? 'red' : 'orange')}</div>
      <h4>Mes a mes</h4>${legendHTML([['Ingressos', css('--income')], ['Despeses', css('--expense')]])}
      ${fluxRowsHTML(active.map(r => ({ ...r, label: MSHORT[r.i] })), [{ k: 'a', color: css('--income'), ink: css('--income-ink') }, { k: 'b', color: css('--expense'), ink: css('--expense-ink') }], true)}`;
  } });
}

/* ---- pop-up: on van els diners */
function popCats(D) {
  const { y, expL, nm } = D, rows = catRows(expL, nm), te = sum(rows, r => r.v);
  const fixed = sum(expL.filter(t => t.is_fixed), t => t.amount);
  openPop({ title: 'On van els diners', sub: String(y), render: () => {
    if (!rows.length) return '<div class="empty">Encara no hi ha despeses aquest any.</div>';
    const withB = rows.filter(r => r.budget), over = withB.filter(r => r.avg > r.budget);
    return `<div class="donut-row">${donutHTML(rows, `<span class="s">${y}</span><span class="v">${fmt0(te)}</span><span class="s">${fmt0(te / nm)}/mes</span>`)}
        <div class="ichips">${chipHTML(esc(rows[0].name), pct(rows[0].v / te), '', 'blue')}${chipHTML('Fixes', pct(fixed / te), fmt0(fixed), 'orange')}
        ${withB.length ? chipHTML('Pressupost', over.length ? `⚠ ${over.length} passades` : 'Dins ✓', '', over.length ? 'red' : 'green') : ''}</div></div>
      <h4>Categories</h4>${catListHTML2(rows, te, true)}`;
  } });
}

/* ---- pop-up: evolució del saldo */
function popSaldo(D) {
  const { y, upto, isCur } = D;
  const start = balanceAt(`${y - 1}-12-31`);
  const fi = MONTHS.slice(0, upto).map((_, i) => balanceAt(lastDay(y, i)));
  const now = isCur ? balanceAt(todayISO()) : fi[fi.length - 1];
  openPop({ title: 'Evolució del saldo', sub: String(y), fit: true, render: () => {
    const diff = now - start, mx = Math.max(...fi), mxi = fi.indexOf(mx);
    const vari = fi.map((v, i) => v - (i ? fi[i - 1] : start));
    const avg = diff / Math.max(fi.length, 1);
    return `${chips2x2(chipHTML('1 de gener', fmt0(start)), chipHTML(isCur ? 'Ara' : '31 de desembre', fmt0(now), '', 'blue'),
      chipHTML('Variació', (diff >= 0 ? '+' : '−') + fmt0(Math.abs(diff)), '', diff < 0 ? 'red' : 'green'),
      chipHTML('Al mes', (avg >= 0 ? '+' : '−') + fmt0(Math.abs(avg)), avg >= 0 ? 'de mitjana puja' : 'de mitjana baixa', avg < 0 ? 'red' : 'green'))}
      <h4 class="tight">Saldo a final de mes</h4>${lineHTML(fi, MSHORT.slice(0, upto).map(m => m.charAt(0).toUpperCase()), { h: 160 })}
      <h4 class="tight">Quant puja o baixa cada mes</h4>${colsHTML(vari.map((v, i) => ({ m: MSHORT[i].charAt(0).toUpperCase(), v })), { signed: true, fill: true })}`;
  } });
}

/* ---- pop-up: saldo a pantalla completa, en blau */
function popSaldoFull(D) {
  const { y, upto, isCur } = D;
  const fi = MONTHS.slice(0, upto).map((_, i) => balanceAt(lastDay(y, i)));
  const now = isCur ? balanceAt(todayISO()) : fi[fi.length - 1];
  const cur = isCur ? new Date().getMonth() : fi.length - 1;
  openPop({ title: isCur ? 'Saldo de la compte' : 'Saldo a 31/12/' + y, sub: String(y), full: true, render: () => {
    const ticks = niceTicks(Math.max(1, ...fi)), hi = ticks[ticks.length - 1];
    const h = Math.max(180, innerHeight - 500);
    const start = balanceAt(`${y - 1}-12-31`), diff = now - start, avg = diff / Math.max(fi.length, 1);
    return `<div class="fbig">${fmt(now)}</div>
    <div class="fchart" style="height:${h}px">
      ${ticks.map(t => `<span class="fgl" style="bottom:${t / hi * 100}%"><b>${kfmt(t)}</b></span>`).join('')}
      <div class="fbars">${fi.map((v, i) => `<div class="fcol ${i === cur ? 'now' : ''}">
        <span class="fv"><span>${kfmt(v)}</span></span><span class="fb" style="height:${Math.max(0, v) / hi * 100}%"></span></div>`).join('')}</div>
      <svg class="ftrend" aria-hidden="true"><polyline points=""/></svg>
    </div>
    <div class="fmonths">${fi.map((_, i) => `<span class="${i === cur ? 'now' : ''}">${MSHORT[i]}</span>`).join('')}</div>
    <div class="ffocus">
      <div class="ff-l">Des de l'1 de gener</div>
      <div class="ff-big">${diff >= 0 ? '+' : '−'}${fmt0(Math.abs(diff))}</div>
      <div class="ff-s">${avg >= 0 ? '+' : '−'}${fmt0(Math.abs(avg))} al mes de mitjana</div>
    </div>
    ${isCur ? `<div class="fforecast"><div><div class="ff-l">Si seguiu així</div><div class="ff-s">d'aquí a un any tindreu</div></div><div class="ff-v">≈ ${fmt0(Math.round((now + avg * 12) / 100) * 100)}</div></div>` : ''}`;
  }, after: root => {
    const box = $('.fchart', root), svg = $('.ftrend', root); if (!box || !svg) return;
    const r0 = box.getBoundingClientRect();
    const pts = $$('.fb', root).map(el => { const r = el.getBoundingClientRect(); return [(r.left + r.width / 2 - r0.left).toFixed(1), (r.top - r0.top).toFixed(1)]; });
    svg.setAttribute('viewBox', `0 0 ${r0.width} ${r0.height}`);
    $('polyline', svg).setAttribute('points', pts.map(p => p.join(',')).join(' '));
    svg.insertAdjacentHTML('beforeend', pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5"/>`).join(''));
  } });
}
/* ---- pop-ups de les quatre targetes */
const monthItems = (D, f) => MSHORT.slice(0, D.upto).map((m, i) => ({ m: m.charAt(0).toUpperCase(), ...f(i) }));
function popKInc(D) {
  const { y, incL, mi, nm } = D, tot = sum(incL, t => t.amount);
  openPop({ title: 'Ingressos', sub: String(y), fit: true, render: () => {
    if (!incL.length) return '<div class="empty">Encara no hi ha ingressos aquest any.</div>';
    const best = D.active.filter(r => r.a).sort((a, b) => b.a - a.a)[0];
    const per = S.members.map(m => ({ name: m.name, color: m.color, v: sum(incL.filter(t => t.member_id === m.id), t => t.amount) })).filter(p => p.v);
    const other = tot - sum(per, p => p.v);
    if (other > 0.005) per.push({ name: 'Altres', color: '#94a3b8', v: other });
    const worstI = D.active.filter(r => r.a).sort((a, b) => a.a - b.a)[0];
    return `${chips2x2(chipHTML('Total', fmt0(tot), '', 'blue'), chipHTML('Mitjana mensual', fmt0(tot / nm), '', 'blue'),
      best ? chipHTML('Millor mes', cap(best.n), fmt0(best.a), 'green') : '', worstI ? chipHTML('Pitjor mes', cap(worstI.n), fmt0(worstI.a), 'red') : '')}
      <div class="pcols"><div class="pc-a"><h4 class="tight">Per mes</h4>${colsHTML(monthItems(D, i => ({ parts: [{ v: mi[i], color: css('--income') }] })), { fill: true })}</div>
      <div class="pc-b"><h4 class="tight">Qui ho aporta</h4><div class="compact">${catListHTML2(per.slice(0, 3), tot)}</div></div></div>`;
  } });
}
function popKExp(D) {
  const { y, expL, me, nm } = D, tot = sum(expL, t => t.amount), fixed = sum(expL.filter(t => t.is_fixed), t => t.amount);
  openPop({ title: 'Despeses', sub: String(y), fit: true, render: () => {
    if (!expL.length) return '<div class="empty">Encara no hi ha despeses aquest any.</div>';
    const most = D.active.filter(r => r.b).sort((a, b) => b.b - a.b)[0];
    const fx = Array(12).fill(0); expL.filter(t => t.is_fixed).forEach(t => fx[Number(t.date.slice(5, 7)) - 1] += t.amount);
    const least = D.active.filter(r => r.b).sort((a, b) => a.b - b.b)[0];
    return `${chips2x2(chipHTML('Total', fmt0(tot), '', 'blue'), chipHTML('Mitjana mensual', fmt0(tot / nm), '', 'blue'),
      least ? chipHTML('Millor mes', cap(least.n), fmt0(least.b), 'green') : '', most ? chipHTML('Pitjor mes', cap(most.n), fmt0(most.b), 'red') : '')}
      <div class="pcols"><div class="pc-a"><div class="h4row"><h4 class="tight">Per mes</h4>${legendHTML([['Fixes', css('--expense')], ['Variables', css('--variable')]])}</div>
      ${colsHTML(monthItems(D, i => ({ parts: [{ v: fx[i], color: css('--expense') }, { v: me[i] - fx[i], color: css('--variable') }] })), { fill: true })}</div>
      <div class="pc-b"><h4 class="tight">On més gasteu</h4><div class="compact">${catListHTML2(byCategory(expL, 50).filter(r => r.id !== 'altres').slice(0, 6), tot)}</div></div></div>`;
  } });
}
function popKSav(D) {
  const { y, sav, nm, active } = D;
  openPop({ title: 'Estalvi', sub: String(y), fit: true, render: () => {
    if (!active.length) return '<div class="empty">Encara no hi ha moviments aquest any.</div>';
    const sorted = [...active].sort((a, b) => b.s - a.s), best = sorted[0], worst = sorted[sorted.length - 1];
    const neg = active.filter(r => r.s < 0).length;
    return `${chips2x2(chipHTML('Total', fmt0(sav), '', 'blue'), chipHTML('Mitjana mensual', fmt0(sav / nm), '', 'blue'),
      chipHTML('Millor mes', cap(best.n), fmt0(best.s), 'green'), chipHTML('Pitjor mes', cap(worst.n), fmt0(worst.s), 'red'))}
      <h4 class="tight">Per mes</h4>${colsHTML(monthItems(D, i => ({ v: D.mi[i] - D.me[i] })), { signed: true, fill: true })}
      <h4 class="tight">Mesos</h4><div class="ichips">${chipHTML('Amb estalvi', String(active.length - neg), '', 'green')}${chipHTML('Gastant més', String(neg), '', neg ? 'red' : '')}</div>`;
  } });
}
function popKRate(D) {
  const { y, inc, sav, mi, me, active } = D, rate = inc ? sav / inc : 0;
  openPop({ title: "Taxa d'estalvi", sub: String(y), fit: true, render: () => {
    if (!active.length) return '<div class="empty">Encara no hi ha moviments aquest any.</div>';
    const withInc = active.filter(r => r.a), best = [...withInc].sort((a, b) => b.s / b.a - a.s / a.a)[0];
    return `<div class="donut-row"><div class="bigring">${ringHTML(rate).replace('width="64" height="64"', 'width="150" height="150"')}<span>${pct(rate)}</span></div>
        <div class="ichips">${chipHTML('De cada 100 €', `en estalvieu ${Math.round(rate * 100)}`, '', 'green')}${best ? chipHTML('Millor mes', cap(best.n), pct(best.s / best.a)) : ''}${chipHTML('Estalviat', fmt0(sav))}</div></div>
      <h4 class="tight">Taxa per mes</h4>${colsHTML(monthItems(D, i => { const r = mi[i] ? (mi[i] - me[i]) / mi[i] : 0; return { v: r, t: mi[i] ? Math.round(r * 100) + '%' : '' }; }), { signed: true, fill: true })}`;
  } });
}

/* ---- pop-up: aportacions per persona */
function popAport(D) {
  const { y, incL, upto } = D;
  const per = S.members.map(m => { const l = incL.filter(t => t.member_id === m.id).sort((a, b) => b.date.localeCompare(a.date)); return { m, l, v: sum(l, t => t.amount) }; });
  const tot = sum(per, p => p.v), otherL = incL.filter(t => !t.member_id), other = sum(otherL, t => t.amount);
  openPop({ title: 'Aportacions per persona', sub: String(y), render: () => {
    if (!incL.length) return '<div class="empty">Encara no hi ha ingressos aquest any.</div>';
    let eq = '';
    if (per.length === 2 && tot) { const [a, b] = per, d = Math.abs(a.v - b.v); eq = d < 0.01 ? chipHTML('Igualats', '50 / 50 ✓', '', 'green') : chipHTML('Per igualar', `${esc((a.v > b.v ? b : a).m.name)} +${fmt0(d)}`, '', 'orange'); }
    const inM = (l, i) => sum(l.filter(t => Number(t.date.slice(5, 7)) - 1 === i), t => t.amount);
    const rows = MONTHS.slice(0, upto).map((n, i) => { const r = { label: MSHORT[i] }; per.forEach((p, j) => r['p' + j] = inM(p.l, i)); return r; }).filter(r => per.some((_, j) => r['p' + j]));
    return `${tot ? `<div class="split">${per.filter(p => p.v).map((p, i, a) => `<span style="width:${p.v / tot * 100}%;background:${p.m.color};${i === a.length - 1 && a.length > 1 ? 'justify-content:flex-end;' : ''}">${esc(p.m.name)} ${pct(p.v / tot)}</span>`).join('')}</div>` : ''}
      <div class="pboxes">${per.map(p => `<div class="pbox"><div class="n">${esc(p.m.name)}</div><div class="v">${fmt0(p.v)}</div><div class="s">${p.l.filter(t => t.amount > 0).length} aportacions${p.l[0] ? ` · última ${fmtDate(p.l[0].date).slice(0, 5)}` : ''}</div></div>`).join('')}</div>
      <div class="ichips" style="margin-top:12px">${eq}${other ? chipHTML('Altres entrades', fmt0(other)) : ''}</div>
      <h4>Per mes</h4>${legendHTML(per.map(p => [p.m.name, p.m.color]))}${fluxRowsHTML(rows, per.map((p, j) => ({ k: 'p' + j, color: p.m.color, ink: 'var(--text)' })))}`;
  } });
}

/* ---------- OBJECTIUS D'ESTALVI ----------
   Els diners no es mouen: es queden a la compte i només se n'aparta una part per a cada objectiu.
   - A l'inici de cada mes s'aparta sola l'aportació automàtica de cada objectiu.
   - En acabar el mes es mira el pressupost: si n'ha sobrat, es pot posar a un objectiu;
     si us heu passat, es pot regularitzar amb el que aquell mes havia anat als objectius. */
const G_EMOJIS = ['✈️', '🛟', '🚗', '🏠', '💍', '👶', '🎁', '🐶', '🎓', '🛋️', '💻', '🎯'];
const G_COLORS = ['#2563eb', '#16a34a', '#a855f7', '#ec4899', '#f59e0b', '#14b8a6'];
const ymOf = d => d.getFullYear() * 12 + d.getMonth();
const ymIso = iso => { const [y, m] = iso.split('-').map(Number); return y * 12 + m - 1; };
const ymKey = ym => `${Math.floor(ym / 12)}-${pad(ym % 12 + 1)}`;
const ymLabel = ym => `${MONTHS[ym % 12]} de ${Math.floor(ym / 12)}`;
const ymFirst = ym => `${ymKey(ym)}-01`;
const goalMoves = g => S.gmoves.filter(x => x.goal_id === g.id);
const goalSaved = g => sum(goalMoves(g), x => x.amount);
const goalLeft = g => Math.max(0, Number(g.target) - goalSaved(g));
const goalAuto = g => Number(g.monthly) || 0;
function goalMonths(g) { return g.target_date ? Math.max(1, ymIso(g.target_date) - ymOf(new Date())) : null; }
// el que caldria apartar cada mes per arribar a la data
function goalNeedByDate(g) { const n = goalMonths(g), left = goalLeft(g); return n && left > 0 ? left / n : 0; }
// quan hi arribareu: amb l'aportació automàtica (la d'aquest mes ja hi és)
function goalEta(g) { const left = goalLeft(g), a = goalAuto(g); if (left <= 0) return 0; return a > 0 ? ymOf(new Date()) + Math.ceil(left / a) : null; }
const activeGoals = () => S.goals.filter(g => !g.archived).sort((a, b) => a.sort - b.sort || a.id - b.id);
const goalsApartat = () => sum(activeGoals(), g => Math.max(0, goalSaved(g)));
const goalsDisponible = () => balanceAt(todayISO()) - goalsApartat();
function gRing(p, color, size = 56, stroke = 6, inner = '') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, p)) * c;
  return `<div class="gring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--grid)" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${f.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg><div class="gin">${inner}</div></div>`;
}

async function reloadGoals() {
  const [g, m] = await Promise.all([sb.from('goals').select('*').order('sort').order('id'), sb.from('goal_moves').select('*').order('date', { ascending: false }).order('id', { ascending: false })]);
  if (g.error) throw g.error; if (m.error) throw m.error;
  S.goals = g.data.map(x => ({ ...x, target: Number(x.target), monthly: x.monthly == null ? null : Number(x.monthly) }));
  S.gmoves = m.data.map(x => ({ ...x, amount: Number(x.amount) }));
}
// aportació automàtica: una per objectiu i mes, des del mes que es va crear (si no s'havia obert l'app, es posen les que falten)
async function runAutoGoals() {
  const now = ymOf(new Date()), rows = [];
  for (const g of activeGoals()) {
    const a = goalAuto(g); if (!(a > 0)) continue;
    let left = goalLeft(g);
    for (let ym = ymIso((g.created_at || todayISO()).slice(0, 10)); ym <= now && left > 0; ym++) {
      const key = `${g.id}-${ymKey(ym)}`;
      if (S.gmoves.some(x => x.auto_key === key)) continue;
      const v = Math.min(a, left); left -= v;
      rows.push({ goal_id: g.id, date: ymFirst(ym), amount: Math.round(v * 100) / 100, note: `Aportació automàtica de ${MONTHS[ym % 12]}`, kind: 'auto', auto_key: key });
    }
  }
  if (!rows.length) return false;
  const { error } = await sb.from('goal_moves').upsert(rows, { onConflict: 'auto_key', ignoreDuplicates: true });
  if (error) { console.warn('aportació automàtica', error); return false; }
  await reloadGoals();
  return true;
}

// revisió del mes tancat: pressupost total contra el que s'ha gastat
function reviewInfo() {
  const now = ymOf(new Date()), ym = now - 1, y = Math.floor(ym / 12), m = ym % 12;
  const budget = sum(catsOf('expense', new Date().getFullYear()).filter(c => !c.return_member_id), c => c.budget);
  const mt = monthTx(y, m), spent = sum(mt.filter(t => t.kind === 'expense'), t => t.amount);
  const autos = activeGoals().map(g => ({ g, v: sum(goalMoves(g).filter(x => x.kind === 'auto' && ymIso(x.date) === now), x => x.amount) })).filter(r => r.v > 0);
  return { key: ymKey(ym), ym, m, y, budget, spent, diff: budget - spent, has: mt.length > 0, done: S.settings.goals_split === ymKey(ym), autos, autoTot: sum(autos, r => r.v) };
}
function reviewPending() {
  const r = reviewInfo();
  if (r.done || !r.has || !r.budget || !activeGoals().length) return null;
  if (r.diff > 0.5) return { ...r, type: 'left' };
  if (r.diff < -0.5 && r.autoTot > 0) return { ...r, type: 'over' };
  return null;
}
async function saveSplitKey(key) {
  const { error } = await sb.from('settings').update({ goals_split: key }).eq('id', 1);
  if (error) return fail(error);
  S.settings.goals_split = key;
}

// targeta compacta per al Resum
function goalsResumCardHTML() {
  const goals = activeGoals();
  if (!goals.length) return `<a class="card gresum tap" href="#/objectius"><h3>Objectius <small>Crear-ne un ›</small></h3><p class="muted s13" style="margin:0">Aparteu cada mes una part per a unes vacances, imprevistos o el que vulgueu.</p></a>`;
  const pend = reviewPending();
  return `<a class="card gresum tap" href="#/objectius" aria-label="Obrir Objectius"><h3>Objectius <small>Veure tots ›</small></h3>
    <div class="gres-top"><div><div class="muted s12">Disponible de veritat</div><div class="gres-v">${fmt0(goalsDisponible())}</div></div><div style="text-align:right"><div class="muted s12">Apartat</div><div class="gres-v2">${fmt0(goalsApartat())}</div></div></div>
    ${goals.slice(0, 4).map(g => { const p = goalSaved(g) / g.target; return `<div class="li"><span class="gemo">${g.emoji}</span><div class="b"><div class="row s13"><span class="t">${esc(g.name)}</span><b>${goalSaved(g) >= g.target ? '✓' : pct(p)}</b></div>
      <div class="bar"><span style="width:${Math.min(1, Math.max(0, p)) * 100}%;background:${g.color}"></span></div></div></div>`; }).join('')}
    ${pend ? `<div class="gres-alert ${pend.type}">${pend.type === 'left' ? `Al ${MONTHS[pend.m]} us han sobrat ${fmt0(pend.diff)} del pressupost` : `Al ${MONTHS[pend.m]} us vau passar ${fmt0(-pend.diff)} del pressupost`} ›</div>` : ''}</a>`;
}

function viewGoals() {
  const goals = activeGoals(), arch = S.goals.filter(g => g.archived);
  const saldo = balanceAt(todayISO()), ap = goalsApartat(), disp = saldo - ap, auto = sum(goals.filter(g => goalLeft(g) > 0), goalAuto);
  const pend = reviewPending(), now = ymOf(new Date());
  const card = g => {
    const s = goalSaved(g), p = s / g.target, done = s >= g.target, a = goalAuto(g);
    return `<div class="card tap gcard" data-goal="${g.id}" role="button" tabindex="0" aria-label="${esc(g.name)}, ${pct(p)}">
      <div class="row">${gRing(p, g.color, 56, 6, `<span class="gemo">${g.emoji}</span>`)}<div class="gnum"><div class="gp">${done ? '✓' : pct(p)}</div><div class="muted s12">${g.target_date ? cap(ymLabel(ymIso(g.target_date))) : 'Sense data'}</div></div></div>
      <div class="gname">${esc(g.name)}${done ? ' <span class="tag gdone">aconseguit</span>' : ''}</div>
      <div class="bar"><span style="width:${Math.min(1, Math.max(0, p)) * 100}%;background:${g.color}"></span></div>
      <div class="row s13"><span><b>${fmt0(s)}</b> <span class="muted">de ${fmt0(g.target)}</span></span><span class="muted">${done ? 'complet' : a ? fmt0(a) + ' cada mes' : 'sense aportació'}</span></div></div>`;
  };
  const hist = [];
  for (let k = 5; k >= 0; k--) { const ym = now - k; hist.push({ m: cap(MSHORT[ym % 12]), parts: goals.map(g => ({ color: g.color, v: Math.max(0, sum(goalMoves(g).filter(x => ymIso(x.date) === ym), x => x.amount)) })) }); }
  $('#view').innerHTML = `<div class="gpage">
  <div class="ghead"><h2>Objectius</h2><div class="gacts"><button class="btn primary" id="gNew">+ Nou objectiu</button></div></div>
  ${pend ? `<div class="card gbanner ${pend.type}"><div><b>${pend.type === 'left' ? `Al ${MONTHS[pend.m]} us han sobrat ${fmt0(pend.diff)} del pressupost.` : `Al ${MONTHS[pend.m]} us vau passar ${fmt0(-pend.diff)} del pressupost.`}</b>
    <div class="muted s13">${pend.type === 'left' ? 'Voleu posar-los també a un objectiu?' : `Voleu regularitzar-ho amb els ${fmt0(pend.autoTot)} que aquest mes han anat als objectius?`}</div></div>
    <div class="gacts"><button class="btn ghost sm" id="gSkip">No</button><button class="btn primary sm" id="gReview">${pend.type === 'left' ? 'Posar-los' : 'Regularitzar'}</button></div></div>` : ''}
  <div class="gtop">
    <div class="card ghero"><div class="lbl">Disponible de veritat</div><div class="big">${fmt0(disp)}</div>
      <div class="s13 gsub">El que tindríeu si traguéssiu els diners dels objectius</div>
      <div class="gsplitbar">${goals.map(g => `<span style="width:${saldo > 0 ? Math.max(0, goalSaved(g)) / saldo * 100 : 0}%;background:${g.color}"></span>`).join('')}</div>
      <div class="row s12"><span>Saldo de la compte ${fmt0(saldo)}</span><span>− apartat ${fmt0(ap)}</span></div></div>
    ${goals.length ? `<div class="gchips">${chipHTML('Apartat als objectius', fmt0(ap), `${goals.length} ${goals.length === 1 ? 'objectiu' : 'objectius'}`, 'blue')}
      ${chipHTML('Cada inici de mes', fmt0(auto), 'aportació automàtica', 'green')}
      ${(() => { const r = reviewInfo(); return r.budget ? chipHTML(`Pressupost de ${MONTHS[r.m]}`, (r.diff >= 0 ? 'Sobren ' : 'Passat ') + fmt0(Math.abs(r.diff)), `${fmt0(r.spent)} de ${fmt0(r.budget)}`, r.diff >= 0 ? 'green' : 'red') : chipHTML('Pressupost', 'Sense pressupost', 'posa-ho a Configuració'); })()}</div>` : ''}
  </div>
  ${goals.length ? `<div class="ggrid">${goals.map(card).join('')}</div>
    <div class="card"><h3>Apartat cada mes <small>últims 6 mesos</small></h3>${legendHTML(goals.map(g => [g.name, g.color]))}${colsHTML(hist)}</div>`
    : `<div class="card gempty"><div class="gemo-big">🎯</div><h3>Encara no teniu cap objectiu</h3><p class="muted">Per exemple unes vacances, un fons per a imprevistos o un cotxe. Cada inici de mes se n'aparta una quantitat sola, i els diners es queden a la compte.</p><button class="btn primary" id="gNew2">Crear el primer objectiu</button></div>`}
  ${arch.length ? `<details class="card garch"><summary><h3>Arxivats <small>${arch.length}</small></h3></summary>${arch.map(g => `<div class="li tap" data-goal="${g.id}" role="button" tabindex="0"><span class="gemo">${g.emoji}</span><div class="b"><div class="t">${esc(g.name)}</div><div class="s">${fmt0(goalSaved(g))} de ${fmt0(g.target)}</div></div><span class="muted">›</span></div>`).join('')}</details>` : ''}</div>`;
  $$('[data-goal]').forEach(el => { const o = () => popGoal(Number(el.dataset.goal)); el.onclick = o; el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o(); } }; });
  for (const id of ['gNew', 'gNew2']) if ($('#' + id)) $('#' + id).onclick = () => popGoalEdit(null);
  if ($('#gReview')) $('#gReview').onclick = () => (pend.type === 'left' ? popLeftover(pend) : popRegularize(pend));
  if ($('#gSkip')) $('#gSkip').onclick = async () => { await saveSplitKey(pend.key); route(); };
}

function popGoal(id) {
  const g0 = S.goals.find(x => x.id === id); if (!g0) return;
  let mode = null; // 'in' | 'out'
  const kindLbl = { auto: 'automàtica', extra: 'sobrant del pressupost', regul: 'regularització', manual: '' };
  openPop({ title: `${g0.emoji} ${g0.name}`, sub: g0.archived ? 'Arxivat' : '', onClose: route, render: () => {
    const g = S.goals.find(x => x.id === id), s = goalSaved(g), p = s / g.target, left = goalLeft(g), a = goalAuto(g), eta = goalEta(g), mv = goalMoves(g);
    const now = ymOf(new Date()), items = [];
    for (let k = 11; k >= 0; k--) { const ym = now - k; items.push({ m: MSHORT[ym % 12].charAt(0).toUpperCase(), parts: [{ color: g.color, v: Math.max(0, sum(mv.filter(x => ymIso(x.date) === ym), x => x.amount)) }] }); }
    const tgt = g.target_date ? ymIso(g.target_date) : null, need = goalNeedByDate(g);
    return `<div class="gdet">${gRing(p, g.color, 120, 11, `<div class="gp">${pct(p)}</div><div class="muted s12">fet</div>`)}
      <div><div class="muted s12">Apartat</div><div class="big">${fmt(s)}</div><div class="s13"><span class="muted">de</span> <b>${fmt0(g.target)}</b>${left > 0 ? ` <span class="muted">· falten ${fmt0(left)}</span>` : ' · <b style="color:var(--good)">aconseguit ✓</b>'}</div>
      ${tgt != null ? `<div class="s13"><span class="muted">Per al</span> <b>${ymLabel(tgt)}</b></div>` : ''}</div></div>
      ${left > 0 ? `<div class="ichips two">${chipHTML('Cada inici de mes', a ? fmt0(a) : 'Res', a ? 'aportació automàtica' : 'no s\'hi aparta res sol', 'blue')}
        ${chipHTML('Hi arribareu', eta == null ? '—' : cap(ymLabel(eta)), eta == null ? 'poseu-hi una aportació automàtica' : tgt == null ? 'amb l\'aportació de cada mes' : eta <= tgt ? 'a temps ✓' : `tard: caldrien ${fmt0(need)} al mes`, eta == null ? '' : tgt == null || eta <= tgt ? 'green' : 'red')}</div>` : ''}
      ${g.archived ? '' : `<div class="gform ${mode ? '' : 'hidden'}" id="gForm"><div class="grid2"><label>Import (€)<input id="gAmt" inputmode="decimal" placeholder="0,00"></label><label>Nota<input id="gNote" placeholder="${mode === 'out' ? 'p. ex. reserva de l\'hotel' : 'opcional'}"></label></div>
        <div class="actions"><button class="btn ghost" id="gCancel">Cancel·lar</button><button class="btn primary ${mode === 'out' ? 'exp' : 'inc'}" id="gOk">${mode === 'out' ? 'Treure' : 'Apartar'}</button></div></div>
      <div class="ichips two gbtns ${mode ? 'hidden' : ''}"><button class="btn" id="gOut">− Treure</button><button class="btn primary" id="gIn">+ Apartar més</button></div>`}
      <h4>Apartat cada mes</h4>${colsHTML(items, { h: 120 })}
      <h4>Moviments <small class="muted">${mv.length}</small></h4>
      ${mv.length ? `<div class="glist">${mv.map(x => `<div class="li"><div class="b"><div class="t">${esc(x.note) || (x.amount >= 0 ? 'Apartat' : 'Tret')}</div><div class="s">${fmtDate(x.date)}${kindLbl[x.kind] ? ' · ' + kindLbl[x.kind] : ''}</div></div><span class="amt" style="color:${x.amount >= 0 ? 'var(--good)' : 'var(--text)'}">${x.amount >= 0 ? '+' : '−'}${fmt(Math.abs(x.amount))}</span><button class="gdel" data-del="${x.id}" aria-label="Esborrar aquest moviment">✕</button></div>`).join('')}</div>` : '<div class="empty">Encara no hi heu apartat res.</div>'}
      <div class="actions gfoot"><button class="btn ghost sm" id="gEdit">Editar</button><button class="btn ghost sm" id="gArch">${g.archived ? 'Recuperar' : 'Arxivar'}</button><button class="btn danger sm" id="gDel">Esborrar</button></div>`;
  }, after: (root, draw) => {
    const g = S.goals.find(x => x.id === id);
    const setMode = m => { mode = m; draw(); if (m) setTimeout(() => $('#gAmt')?.focus(), 30); };
    if ($('#gIn', root)) $('#gIn', root).onclick = () => setMode('in');
    if ($('#gOut', root)) $('#gOut', root).onclick = () => setMode('out');
    if ($('#gCancel', root)) $('#gCancel', root).onclick = () => setMode(null);
    if ($('#gOk', root)) $('#gOk', root).onclick = async () => {
      const a = parseNum($('#gAmt').value);
      if (!(a > 0)) return toast("Escriu l'import");
      const before = goalSaved(g), out = mode === 'out';
      const { error } = await sb.from('goal_moves').insert({ goal_id: id, date: todayISO(), amount: out ? -a : a, note: $('#gNote').value.trim() || null, kind: 'manual' });
      if (error) return fail(error);
      await reloadGoals().catch(fail); mode = null; draw();
      toast(fmt(a) + (out ? ' trets' : ' apartats'));
      if (before < g.target && goalSaved(g) >= g.target) popGoalDone(id);
    };
    $$('[data-del]', root).forEach(b => b.onclick = async () => {
      const mv = S.gmoves.find(x => x.id === Number(b.dataset.del));
      if (!confirm(mv?.kind === 'auto' ? "Esborrar l'aportació automàtica d'aquest mes? Aquest mes ja no es tornarà a posar." : "Esborrar aquest moviment de l'objectiu?")) return;
      // l'automàtica es deixa a 0 en lloc d'esborrar-la, així no es torna a crear
      const r = mv?.kind === 'auto' ? await sb.from('goal_moves').update({ amount: 0, note: (mv.note || '') + ' (anul·lada)' }).eq('id', mv.id) : await sb.from('goal_moves').delete().eq('id', Number(b.dataset.del));
      if (r.error) return fail(r.error); await reloadGoals().catch(fail); draw();
    });
    $('#gEdit', root).onclick = () => popGoalEdit(id);
    $('#gArch', root).onclick = async () => {
      const { error } = await sb.from('goals').update({ archived: !g.archived }).eq('id', id);
      if (error) return fail(error); await reloadGoals().catch(fail); toast(g.archived ? 'Objectiu recuperat' : 'Objectiu arxivat. Els diners tornen a quedar disponibles.'); closePop();
    };
    $('#gDel', root).onclick = async () => {
      if (!confirm(`Esborrar l'objectiu «${g.name}» i tot el que s'hi ha apartat? Els diners de la compte no es toquen.`)) return;
      const { error } = await sb.from('goals').delete().eq('id', id);
      if (error) return fail(error); await reloadGoals().catch(fail); toast('Objectiu esborrat'); closePop();
    };
  } });
}

function popGoalDone(id) {
  const g = S.goals.find(x => x.id === id); if (!g) return;
  const first = goalMoves(g).slice(-1)[0], months = first ? Math.max(1, ymOf(new Date()) - ymIso(first.date) + 1) : 1;
  openPop({ title: 'Objectiu aconseguit!', wide: false, onClose: route, render: () => `<div class="gdone-pop">${gRing(1, '#16a34a', 130, 12, `<span style="font-size:46px">${g.emoji}</span>`)}
    <h2>${esc(g.name)}: complet!</h2><p class="muted">Heu apartat ${fmt0(goalSaved(g))} en ${months} ${months === 1 ? 'mes' : 'mesos'}. Bona feina! L'aportació automàtica s'atura sola.</p>
    <div class="actions" style="flex-direction:column;align-items:stretch"><button class="btn primary" id="gdNew">Crear un altre objectiu</button><button class="btn" id="gdKeep">Mantenir-lo</button><button class="btn ghost" id="gdArch">Arxivar-lo</button></div></div>`,
  after: root => {
    $('#gdNew', root).onclick = () => popGoalEdit(null);
    $('#gdKeep', root).onclick = closePop;
    $('#gdArch', root).onclick = async () => { const { error } = await sb.from('goals').update({ archived: true }).eq('id', id); if (error) return fail(error); await reloadGoals().catch(fail); closePop(); };
  } });
}

function popGoalEdit(id) {
  const g = id ? S.goals.find(x => x.id === id) : null;
  const st = { emoji: g?.emoji || '🎯', color: g?.color || G_COLORS[S.goals.length % G_COLORS.length] };
  openPop({ title: g ? 'Editar objectiu' : 'Nou objectiu', wide: false, onClose: route, render: () => `<form id="gEditF" class="gedit">
    <label>Nom<input id="geName" required maxlength="60" value="${esc(g?.name || '')}" placeholder="p. ex. Vacances a Itàlia"></label>
    <div class="flabel">Icona</div><div class="gemos">${G_EMOJIS.map(e => `<button type="button" class="gemo-b ${e === st.emoji ? 'on' : ''}" data-e="${e}" aria-label="Icona ${e}">${e}</button>`).join('')}</div>
    <div class="grid2"><label>Quant necessiteu (€)<input id="geTarget" inputmode="decimal" required value="${g ? String(g.target).replace('.', ',') : ''}" placeholder="2.000"></label>
      <label>Per a quan, si hi ha data<input id="geDate" type="month" value="${g?.target_date ? g.target_date.slice(0, 7) : ''}"></label></div>
    <label>Cada inici de mes, apartar (€)<input id="geMonthly" inputmode="decimal" value="${g?.monthly != null ? String(g.monthly).replace('.', ',') : ''}" placeholder="p. ex. 100"></label>
    ${g ? '' : '<label>Ja hi teniu apartat (€)<input id="geInit" inputmode="decimal" placeholder="Opcional"></label>'}
    <div class="flabel">Color</div><div class="gcolors">${G_COLORS.map(c => `<button type="button" class="gcol ${c === st.color ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>
    <div class="card gcalc" id="geCalc"></div>
    <div class="actions"><span class="sp"></span><button type="button" class="btn ghost" id="geCancel">Cancel·lar</button><button class="btn primary" type="submit">${g ? 'Desar' : 'Crear objectiu'}</button></div></form>`,
  after: root => {
    const calc = () => {
      const t = parseNum($('#geTarget').value), init = g ? goalSaved(g) : (parseNum($('#geInit')?.value) || 0), d = $('#geDate').value, mo = parseNum($('#geMonthly').value);
      const box = $('#geCalc');
      if (!(t > 0)) { box.innerHTML = '<span class="muted s13">Posa quant necessiteu i quant hi voleu apartar cada mes.</span>'; return; }
      const left = Math.max(0, t - init), now = ymOf(new Date());
      const need = d ? left / Math.max(1, ymIso(d + '-01') - now) : 0;
      const sug = d ? Math.ceil(need / 5) * 5 : 0;
      if (mo > 0) {
        const eta = now + Math.max(0, Math.ceil(left / mo) - 1), late = d && eta > ymIso(d + '-01');
        box.innerHTML = `<div class="row"><b style="color:var(--income-ink)">Hi arribareu</b><b class="big2">${cap(ymLabel(eta))}</b></div><div class="s13">Apartant ${fmt0(mo)} l'1 de cada mes${g ? '' : ' (el primer, ara)'}.${late ? ` ⚠ És tard: per arribar al ${MONTHS[ymIso(d + '-01') % 12]} calen ${fmt0(need)} al mes. <button type="button" class="linkbtn" id="geUse">Posar ${fmt0(sug)}</button>` : d ? ' A temps ✓' : ''}</div>`;
      } else if (d) {
        box.innerHTML = `<div class="row"><b style="color:var(--income-ink)">Cal apartar</b><b class="big2">${fmt0(need)} / mes</b></div><div class="s13">Per arribar-hi al ${MONTHS[ymIso(d + '-01') % 12]}. <button type="button" class="linkbtn" id="geUse">Posar ${fmt0(sug)} cada mes</button></div>`;
      } else box.innerHTML = '<span class="muted s13">Digueu quant hi voleu apartar cada mes, o deixeu-ho buit i hi aparteu quan vulgueu.</span>';
      if ($('#geUse')) $('#geUse').onclick = () => { $('#geMonthly').value = String(sug); calc(); };
    };
    root.addEventListener('input', calc); calc();
    $$('.gemo-b', root).forEach(b => b.onclick = () => { st.emoji = b.dataset.e; $$('.gemo-b', root).forEach(x => x.classList.toggle('on', x === b)); });
    $$('.gcol', root).forEach(b => b.onclick = () => { st.color = b.dataset.c; $$('.gcol', root).forEach(x => x.classList.toggle('on', x === b)); });
    $('#geCancel', root).onclick = () => (g ? popGoal(id) : closePop());
    $('#gEditF', root).onsubmit = async e => {
      e.preventDefault();
      const target = parseNum($('#geTarget').value), d = $('#geDate').value, mo = parseNum($('#geMonthly').value), name = $('#geName').value.trim();
      if (!name) return toast('Posa-li un nom');
      if (!(target > 0)) return toast('Escriu quant necessiteu');
      const row = { name, emoji: st.emoji, color: st.color, target, target_date: d ? d + '-01' : null, monthly: mo > 0 ? mo : null };
      if (g) {
        const { error } = await sb.from('goals').update(row).eq('id', id); if (error) return fail(error);
        await reloadGoals().catch(fail); await runAutoGoals().catch(fail); toast('Objectiu desat'); popGoal(id);
      } else {
        const { data, error } = await sb.from('goals').insert({ ...row, sort: S.goals.length }).select().single(); if (error) return fail(error);
        const init = parseNum($('#geInit').value);
        if (init > 0) { const r = await sb.from('goal_moves').insert({ goal_id: data.id, date: todayISO(), amount: init, note: 'El que ja hi teníeu', kind: 'manual' }); if (r.error) fail(r.error); }
        await reloadGoals().catch(fail); await runAutoGoals().catch(fail);
        toast(mo > 0 ? `Objectiu creat. Aquest mes ja s'hi han apartat ${fmt0(Math.min(mo, target))}` : 'Objectiu creat'); closePop();
      }
    };
  } });
}

// sliders per repartir una quantitat entre objectius
function sliderPop({ title, sub, total, rows, okLbl, note, kind, sign, freeLbl, key }) {
  const val = {}; rows.forEach(r => val[r.g.id] = r.def);
  openPop({ title, sub, wide: false, onClose: route, render: () => `
    ${rows.map(r => `<div class="gsl"><div class="row"><b>${r.g.emoji} ${esc(r.g.name)}</b><span class="amt" id="gv${r.g.id}">${fmt0(val[r.g.id])}</span></div>
      <input type="range" min="0" max="${Math.max(1, Math.round(r.max))}" step="1" value="${val[r.g.id]}" data-g="${r.g.id}" style="--c:${r.g.color}" aria-label="${esc(r.g.name)}">
      <div class="muted s12">${r.hint}</div></div>`).join('')}
    <div class="card gfree"><div class="row"><b>${freeLbl}</b><span class="amt" id="gFree"></span></div></div>
    <div class="actions"><button class="btn ghost" id="gsNo">No</button><span class="sp"></span><button class="btn primary" id="gsOk"></button></div>`,
  after: root => {
    const upd = () => { const tot = sum(Object.values(val)); $('#gFree').textContent = fmt0(total - tot); $('#gFree').style.color = total - tot < -0.5 ? 'var(--bad)' : ''; $('#gsOk').textContent = `${okLbl} ${fmt0(tot)}`; $$('input[type=range]', root).forEach(r => r.style.setProperty('--p', (r.value / r.max * 100) + '%')); };
    $$('input[type=range]', root).forEach(r => r.oninput = () => { val[r.dataset.g] = Number(r.value); $('#gv' + r.dataset.g).textContent = fmt0(val[r.dataset.g]); upd(); });
    upd();
    $('#gsNo', root).onclick = async () => { await saveSplitKey(key); closePop(); };
    $('#gsOk', root).onclick = async () => {
      if (sum(Object.values(val)) > total + 0.5) return toast(`No pot passar de ${fmt0(total)}`);
      const ins = rows.filter(r => val[r.g.id] > 0).map(r => ({ goal_id: r.g.id, date: todayISO(), amount: sign * val[r.g.id], note, kind }));
      if (ins.length) { const { error } = await sb.from('goal_moves').insert(ins); if (error) return fail(error); }
      await saveSplitKey(key); await reloadGoals().catch(fail);
      toast(ins.length ? `${okLbl} ${fmt0(sum(ins, r => Math.abs(r.amount)))}` : 'Fet');
      const doneNow = sign > 0 && rows.find(r => goalSaved(r.g) >= r.g.target && val[r.g.id] > 0);
      if (doneNow) popGoalDone(doneNow.g.id); else closePop();
    };
  } });
}
// ha sobrat pressupost: posar-lo també als objectius (per defecte, tot al primer que no està complet)
function popLeftover(r) {
  const goals = activeGoals().filter(g => goalLeft(g) > 0), total = Math.round(r.diff);
  let rest = total;
  const rows = goals.map(g => { const max = Math.min(total, Math.round(goalLeft(g))), def = Math.min(max, rest); rest -= def; return { g, max, def, hint: `falten ${fmt0(goalLeft(g))}` }; });
  sliderPop({ title: `Al ${MONTHS[r.m]} us han sobrat ${fmt0(r.diff)}`, sub: `Pressupost ${fmt0(r.budget)} · gastat ${fmt0(r.spent)}. Ho podeu posar també als objectius.`, total, rows,
    okLbl: 'Apartar', note: `Sobrant del pressupost de ${MONTHS[r.m]}`, kind: 'extra', sign: 1, freeLbl: 'Queda disponible', key: r.key });
}
// us heu passat del pressupost: recuperar part del que aquest mes ha anat als objectius
function popRegularize(r) {
  const over = Math.round(-r.diff), take = Math.min(over, Math.round(r.autoTot));
  let rest = take;
  const rows = r.autos.map((a, i) => { const def = i === r.autos.length - 1 ? Math.min(Math.round(a.v), rest) : Math.min(Math.round(a.v), Math.round(take * a.v / r.autoTot)); rest -= def; return { g: a.g, max: Math.round(a.v), def, hint: `aquest mes s'hi han apartat ${fmt0(a.v)}` }; });
  sliderPop({ title: `Al ${MONTHS[r.m]} us vau passar ${fmt0(over)}`, sub: `Pressupost ${fmt0(r.budget)} · gastat ${fmt0(r.spent)}. Podeu tornar a la compte el que aquest mes havia anat als objectius.`, total: over, rows,
    okLbl: 'Regularitzar', note: `Regularització del pressupost de ${MONTHS[r.m]}`, kind: 'regul', sign: -1, freeLbl: 'Quedarà sense cobrir', key: r.key });
}

/* ---------- PREVISIÓ DE FINAL DE MES ---------- */
const expBudgetCats = (y = new Date().getFullYear()) => catsOf('expense', y).filter(c => !c.return_member_id);
// Previsió del mes en curs: el que ja s'ha gastat + el ritme de les variables + les fixes del mes passat que encara no han arribat
function forecastInfo(y, m) {
  const now = new Date(), D = new Date(y, m + 1, 0).getDate(), d = Math.min(now.getDate(), D), left = D - d;
  const exp = monthTx(y, m).filter(t => t.kind === 'expense');
  const pm = m === 0 ? monthTx(y - 1, 11) : monthTx(y, m - 1), pexp = pm.filter(t => t.kind === 'expense');
  // referència: la mitjana de variables dels 3 mesos anteriors que tenen dades
  const base = [1, 2, 3].map(k => { const ym = y * 12 + m - k; return monthTx(Math.floor(ym / 12), ym % 12).filter(t => t.kind === 'expense'); }).filter(l => l.length);
  const key = t => (catById(t.category_id) ? t.category_id : 'none');
  const keys = new Set([...exp, ...pexp].map(key)); expBudgetCats().forEach(c => keys.add(c.id));
  const cats = [...keys].map(k => {
    const c = k === 'none' ? { id: 'none', name: 'Sense categoria', color: '#94a3b8', budget: 0 } : catById(k);
    const cur = exp.filter(t => key(t) === k), prev = pexp.filter(t => key(t) === k);
    const spent = sum(cur, t => t.amount), fixNow = sum(cur.filter(t => t.is_fixed), t => t.amount), varNow = spent - fixNow;
    const fixPrev = sum(prev.filter(t => t.is_fixed), t => t.amount);
    const baseVar = base.length ? sum(base, l => sum(l.filter(t => key(t) === k && !t.is_fixed), t => t.amount)) / base.length : null;
    // al principi del mes mana el que soleu gastar; a mesura que avança, el ritme d'aquest mes. Els viatges no s'extrapolen.
    const frac = d / D, paceAll = varNow / d * D;
    const varProj = c.is_trip ? varNow : baseVar == null ? paceAll : Math.max(varNow, frac * paceAll + (1 - frac) * baseVar);
    const pend = Math.max(0, fixPrev - fixNow);
    return { c, spent, pend, proj: fixNow + varProj + pend, budget: Number(c.budget) || 0 };
  }).filter(r => r.spent || r.proj > 0.5 || r.budget);
  const budget = sum(expBudgetCats(), c => c.budget);
  const spent = sum(exp, t => t.amount), pend = sum(cats, r => r.pend), proj = sum(cats, r => r.proj);
  const cum = []; let acc = 0;
  for (let i = 1; i <= d; i++) { acc += sum(exp.filter(t => Number(t.date.slice(8, 10)) === i), t => t.amount); cum.push(acc); }
  return { y, m, D, d, left, budget, spent, pend, proj, remain: budget - spent - pend, daily: (budget - spent - pend) / (left + 1), cum, cats };
}
function forecastSVG(F) {
  const desk = isDesk(), W = desk ? 640 : 340, H = desk ? 230 : 170, pt = 24, pb = 22, fs = desk ? 12 : 11;
  const top = Math.max(F.budget, F.proj, F.spent, 1) * 1.08;
  const X = day => day / F.D * W, Y = v => pt + (H - pt - pb) * (1 - v / top);
  const real = [[0, 0], ...F.cum.map((v, i) => [i + 1, v])].map(([a, b]) => `${X(a).toFixed(1)},${Y(b).toFixed(1)}`).join(' ');
  const xd = X(F.d), yd = Y(F.spent), ye = Y(F.proj), yb = Y(F.budget);
  const todayLbl = xd > W * 0.62 ? `<text x="${(xd - 8).toFixed(1)}" y="${(yd - 10).toFixed(1)}" text-anchor="end" font-size="${fs}" font-weight="700" fill="${css('--text')}">avui ${fmt0(F.spent)}</text>`
    : `<text x="${(xd + 6).toFixed(1)}" y="${(yd > H - pb - 24 ? yd - 10 : yd + 18).toFixed(1)}" font-size="${fs}" font-weight="700" fill="${css('--text')}">avui ${fmt0(F.spent)}</text>`;
  return `<svg class="fc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gastat fins avui ${fmt0(F.spent)}, previsió ${fmt0(F.proj)}${F.budget ? ', pressupost ' + fmt0(F.budget) : ''}">
    ${[0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${W}" y1="${Y(top * f).toFixed(1)}" y2="${Y(top * f).toFixed(1)}" stroke="${css('--grid')}"/>`).join('')}
    ${F.budget ? `<line x1="0" x2="${W}" y1="${yb.toFixed(1)}" y2="${yb.toFixed(1)}" stroke="${css('--bad')}" stroke-width="1.5" stroke-dasharray="5 4"/>
      <text x="0" y="${(yb - 7).toFixed(1)}" font-size="${fs}" font-weight="700" fill="${css('--bad')}">Pressupost ${fmt0(F.budget)}</text>` : ''}
    ${F.left ? `<line x1="${xd.toFixed(1)}" y1="${yd.toFixed(1)}" x2="${W}" y2="${ye.toFixed(1)}" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="6 5" stroke-linecap="round"/>
      <text x="${W}" y="${(F.budget && yb > ye && yb - ye < 28 || ye > H - pb - 22 ? ye - 10 : ye + 20).toFixed(1)}" text-anchor="end" font-size="${fs}" font-weight="700" fill="${css('--text-2')}">previsió ${fmt0(F.proj)}</text>` : ''}
    <polyline points="${real}" fill="none" stroke="${css('--primary')}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${xd.toFixed(1)}" cy="${yd.toFixed(1)}" r="5" fill="${css('--primary')}" stroke="#fff" stroke-width="2"/>${todayLbl}
    <text x="0" y="${H - 4}" font-size="${fs - 1}" fill="${css('--text-2')}">1 ${MSHORT[F.m]}</text><text x="${W}" y="${H - 4}" text-anchor="end" font-size="${fs - 1}" fill="${css('--text-2')}">${F.D} ${MSHORT[F.m]}</text></svg>`;
}
function forecastHTML(y, m) {
  const F = forecastInfo(y, m), over = F.budget && F.remain < 0;
  const days = F.left + 1;
  const hero = `<div class="card fc-hero ${over ? 'over' : ''}"><div class="lbl">${cap(MONTHS[m])} · dia ${F.d} de ${F.D}</div>
    <div class="big">${!F.budget ? `Porteu ${fmt0(F.spent)} gastats` : over ? `Us heu passat ${fmt0(-F.remain)}` : `Podeu gastar ${fmt0(F.daily)} al dia`}</div>
    <div class="s13 sub">${!F.budget ? 'Poseu un pressupost a Configuració i us direm quant podeu gastar cada dia.'
      : over ? `El pressupost del mes és de ${fmt0(F.budget)}${F.pend > 0.5 ? `, comptant ${fmt0(F.pend)} de despeses fixes que encara han d'arribar` : ''}.`
      : `Queden ${fmt0(F.remain)} per ${days === 1 ? 'avui' : `a ${days} dies`}${F.pend > 0.5 ? ` · ja hi hem restat ${fmt0(F.pend)} de fixes pendents` : ''}`}</div></div>`;
  const diff = F.budget - F.proj;
  const verdict = F.budget ? (diff >= 0
    ? `<div class="fc-note ok"><b>Al ritme d'ara acabareu amb ${fmt0(F.proj)}</b>, ${fmt0(diff)} per sota del pressupost ✓</div>`
    : `<div class="fc-note bad"><b>Al ritme d'ara acabareu amb ${fmt0(F.proj)}</b>, ${fmt0(-diff)} per sobre del pressupost.</div>`)
    : `<div class="fc-note"><b>Al ritme d'ara acabareu amb ${fmt0(F.proj)}</b>.</div>`;
  return `<div class="fc-grid">${hero}<div class="card fc-chart"><h3>Com acabarà el mes <small>gastat i previsió</small></h3>${forecastSVG(F)}${verdict}</div></div>`;
}

/* ---------- CALENDARI DE DESPESES ---------- */
const WD = ['Dl', 'Dt', 'Dc', 'Dj', 'Dv', 'Ds', 'Dg'];
const WDL = ['dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte', 'diumenge'];
const wdOf = (y, m, d) => (new Date(y, m, d).getDay() + 6) % 7;
const calAmt = v => (v >= 1000 ? (v / 1000).toFixed(1).replace('.', ',').replace(',0', '') + 'k' : Math.round(v)) + ' €';
function calInfo(y, m, list) {
  const now = new Date(), D = new Date(y, m + 1, 0).getDate();
  const cur = y === now.getFullYear() && m === now.getMonth(), past = y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth());
  const upto = cur ? now.getDate() : past ? D : 0;
  const byDay = Array(D + 1).fill(0); list.forEach(t => { byDay[Number(t.date.slice(8, 10))] += t.amount; });
  let maxDay = 0; for (let i = 1; i <= D; i++) if (byDay[i] > byDay[maxDay]) maxDay = i;
  return { D, cur, upto, byDay, maxDay, today: cur ? now.getDate() : 0 };
}
function calDayHTML(y, m, day, list) {
  const l = list.filter(t => Number(t.date.slice(8, 10)) === day), wd = WDL[wdOf(y, m, day)];
  return `<div class="cal-dh"><b>${cap(wd)} ${day} de ${MONTHS[m]}</b><span class="num">${l.length ? fmt(sum(l, t => t.amount)) : ''}</span></div>
    ${l.length ? moveListHTML(l) : `<div class="muted s13 cal-none">Cap despesa aquest dia.</div>`}`;
}
function calTagsHTML(C) {
  const free = C.upto ? C.byDay.slice(1, C.upto + 1).filter(v => !v).length : 0;
  return `<div class="cal-tags">${C.upto ? `<span class="cal-tag">Dies sense despeses: ${free}</span>` : ''}${C.maxDay ? `<span class="cal-tag">Dia més car: ${C.maxDay} · ${fmt0(C.byDay[C.maxDay])}</span>` : ''}</div>`;
}
function calGridHTML(y, m, C, sel, mini = false) {
  const max = Math.max(1, ...C.byDay);
  let cells = WD.map(d => `<div class="cal-wh">${d}</div>`).join('') + '<div></div>'.repeat(wdOf(y, m, 1));
  for (let i = 1; i <= C.D; i++) {
    const v = C.byDay[i], fut = C.cur && i > C.today, a = v ? 0.14 + 0.86 * Math.sqrt(v / max) : 0;
    const st = v ? `background:rgba(220,38,38,${a.toFixed(2)});${a > 0.55 ? 'color:#fff;' : ''}` : '';
    cells += mini ? `<span class="cal-m ${fut ? 'fut' : ''} ${i === C.today ? 'today' : ''}" style="${st}">${i}</span>`
      : `<button type="button" class="cal-c ${i === sel ? 'sel' : ''} ${fut ? 'fut' : ''} ${i === C.today ? 'today' : ''}" data-day="${i}" style="${st}" aria-label="${i} de ${MONTHS[m]}${v ? ': ' + fmt(v) : ''}"><span class="n">${i}</span>${v ? `<span class="v">${calAmt(v)}</span>` : ''}</button>`;
  }
  return `<div class="cal-grid ${mini ? 'mini' : ''}">${cells}</div>`;
}
// ordinador: el calendari i, a la dreta, els moviments del dia triat
function calendarHTML(y, m, list, sel) {
  const C = calInfo(y, m, list);
  return `<div class="card calcard blk" id="calCard"><h3>Calendari de despeses <small>${cap(MONTHS[m])} ${y}</small></h3>${calTagsHTML(C)}
    <div class="cal-body">${calGridHTML(y, m, C, sel)}<div id="calDay" class="cal-day">${calDayHTML(y, m, sel, list)}</div></div></div>`;
}
// mòbil: un calendari petit que obre el gran
function calMiniHTML(y, m, list) {
  const C = calInfo(y, m, list);
  return `<div class="card tap calmini blk" id="calMini" role="button" tabindex="0" aria-label="Obrir el calendari de despeses"><h3>Calendari de despeses <small>Obrir ›</small></h3>${calGridHTML(y, m, C, 0, true)}</div>`;
}
function bindCalDays(root, y, m, list, F, inPop) {
  const txs = () => $$('.cal-day [data-tx]', root).forEach(el => {
    const go = () => { const t = S.tx.find(x => x.id == el.dataset.tx); if (inPop) closePop(); openTx(t); };
    el.addEventListener('click', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  });
  txs();
  $$('.cal-c', root).forEach(b => b.onclick = () => {
    if (b.classList.contains('fut')) return;
    F.day = Number(b.dataset.day);
    $$('.cal-c', root).forEach(x => x.classList.toggle('sel', x === b));
    $('.cal-day', root).innerHTML = calDayHTML(y, m, F.day, list); txs();
  });
}
function popCalendar(y, m, list, F) {
  openPop({ title: 'Calendari de despeses', sub: `${cap(MONTHS[m])} ${y}`, wide: false,
    render: () => { const C = calInfo(y, m, list); return `${calTagsHTML(C)}${calGridHTML(y, m, C, F.day)}<div class="cal-day pop">${calDayHTML(y, m, F.day, list)}</div>`; },
    after: root => bindCalDays(root, y, m, list, F, true) });
}
function bindCalendar(y, m, list, F) {
  if ($('#calCard')) bindCalDays($('#calCard'), y, m, list, F, false);
  const mini = $('#calMini'); if (!mini) return;
  const o = () => popCalendar(y, m, list, F);
  mini.onclick = o; mini.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o(); } };
}

/* ---------- VIATGES ---------- */
const T_EMOJIS = ['✈️', '🏖️', '🏔️', '🏛️', '🗼', '🚗', '🚆', '⛺', '🎿', '🌴', '🗺️', '🚢'];
const isTripCat = id => !!catById(id)?.is_trip;
const tripById = id => S.trips.find(x => x.id === id);
const tripTx = tr => S.tx.filter(t => t.trip_id === tr.id && t.kind === 'expense');
const tripTotal = tr => sum(tripTx(tr), t => t.amount);
const tripOrphans = () => S.tx.filter(t => t.kind === 'expense' && isTripCat(t.category_id) && !tripById(t.trip_id));
function tripTag(t) { const tr = t.trip_id && tripById(t.trip_id); return tr ? `<span class="tag">${tr.emoji} ${esc(tr.name)}</span>` : ''; }
function tripSortKey(tr) { const l = tripTx(tr); return tr.start_date || (l.length ? l.map(t => t.date).sort().pop() : (tr.created_at || '').slice(0, 10)); }
const sortedTrips = () => [...S.trips].sort((a, b) => tripSortKey(b).localeCompare(tripSortKey(a)) || b.id - a.id);
const dParts = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m: m - 1, d }; };
function tripWhen(tr) {
  const a = tr.start_date && dParts(tr.start_date), b = tr.end_date && dParts(tr.end_date);
  if (a && b) {
    if (a.y === b.y && a.m === b.m) return a.d === b.d ? `${a.d} ${MSHORT[a.m]}. ${a.y}` : `${a.d}–${b.d} ${MSHORT[a.m]}. ${a.y}`;
    return a.y === b.y ? `${a.d} ${MSHORT[a.m]}. – ${b.d} ${MSHORT[b.m]}. ${b.y}` : `${a.d} ${MSHORT[a.m]}. ${a.y} – ${b.d} ${MSHORT[b.m]}. ${b.y}`;
  }
  const x = a || b; return x ? `${x.d} ${MSHORT[x.m]}. ${x.y}` : '';
}
const tripDays = tr => (tr.start_date && tr.end_date ? Math.round((new Date(tr.end_date) - new Date(tr.start_date)) / 864e5) + 1 : 0);
function paidSpan(l) {
  if (!l.length) return '';
  const ms = l.map(t => ymIso(t.date)), a = Math.min(...ms), b = Math.max(...ms), lb = ym => `${MSHORT[ym % 12]}. ${Math.floor(ym / 12)}`;
  return a === b ? `pagat el ${lb(a)}` : `pagat entre ${lb(a)} i ${lb(b)}`;
}
async function reloadTrips() {
  const { data, error } = await sb.from('trips').select('*').order('id');
  if (error) throw error;
  S.trips = data.map(x => ({ ...x, budget: x.budget == null ? null : Number(x.budget) }));
}
async function setTrip(ids, tripId) {
  if (!ids.length) return true;
  const { error } = await sb.from('transactions').update({ trip_id: tripId }).in('id', ids);
  if (error) { fail(error); return false; }
  S.tx.forEach(t => { if (ids.includes(t.id)) { t.trip_id = tripId; if (t.raw) t.raw.trip_id = tripId; } });
  return true;
}
const tripOpts = (sel = '') => sortedTrips().map(tr => `<option value="${tr.id}" ${String(tr.id) === String(sel) ? 'selected' : ''}>${tr.emoji} ${esc(tr.name)}</option>`).join('');
function personSplitHTML(list) {
  const tot = sum(list, t => t.amount);
  const rows = S.members.map(m => ({ name: m.name, color: m.color, v: sum(list.filter(t => t.member_id === m.id), t => t.amount) }));
  rows.push({ name: 'Comunes', color: '#94a3b8', v: sum(list.filter(t => !memById(t.member_id)), t => t.amount) });
  return `<div class="budget">${rows.filter(r => r.v).map(c => `<div class="brow"><div class="bl"><span class="pill"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span><span class="num">${fmt(c.v)} <span class="muted">· ${pct(c.v / tot)}</span></span></div>
    <div class="bar"><span style="width:${c.v / tot * 100}%;background:${c.color}"></span></div></div>`).join('')}</div>`;
}

function viewTrips() {
  const trips = sortedTrips(), orph = tripOrphans(), tot = sum(trips, tripTotal);
  const top = trips.length ? trips.reduce((a, b) => (tripTotal(b) > tripTotal(a) ? b : a)) : null;
  const withDays = trips.filter(tr => tripDays(tr) && tripTotal(tr)), perDay = sum(withDays, tripTotal) / Math.max(1, sum(withDays, tripDays));
  const card = tr => {
    const l = tripTx(tr), v = sum(l, t => t.amount), b = tr.budget, when = tripWhen(tr), days = tripDays(tr), over = b && v > b;
    const p = b ? v / b : l.length ? 1 : 0, col = over ? css('--bad') : tr.color;
    return `<div class="card tap gcard tcard" data-trip="${tr.id}" role="button" tabindex="0" aria-label="${esc(tr.name)}, ${fmt0(v)}">
      <div class="row">${gRing(p, col, 56, 6, `<span class="gemo">${tr.emoji}</span>`)}<div class="gnum"><div class="gp">${fmt0(v)}</div><div class="muted s12">${when || 'Sense dates'}</div></div></div>
      <div class="gname">${esc(tr.name)}${over ? ' <span class="tag tover">passat</span>' : ''}</div>
      <div class="bar"><span style="width:${Math.min(1, p) * 100}%;background:${col}"></span></div>
      <div class="row s13"><span>${b ? `<b>${fmt0(v)}</b> <span class="muted">de ${fmt0(b)}</span>` : `<b>${l.length}</b> <span class="muted">${l.length === 1 ? 'moviment' : 'moviments'}</span>`}</span>
        <span class="muted">${days ? `${days} ${days === 1 ? 'dia' : 'dies'}${v ? ' · ' + fmt0(v / days) + ' al dia' : ''}` : b ? (over ? 'passat ' + fmt0(v - b) : 'queden ' + fmt0(b - v)) : 'sense pressupost'}</span></div>
      ${l.length ? `<div class="s12 muted tfoot">${b ? `${l.length} ${l.length === 1 ? 'moviment' : 'moviments'} · ` : ''}${paidSpan(l)}</div>` : ''}</div>`;
  };
  $('#view').innerHTML = `<div class="gpage">
  <div class="ghead"><h2>Viatges</h2><div class="gacts"><button class="btn primary" id="tNew">+ Nou viatge</button></div></div>
  ${trips.length ? `<div class="gtop"><div class="card ghero"><div class="lbl">Gastat en viatges</div><div class="big">${fmt0(tot)}</div>
      <div class="s13 gsub">${trips.length} ${trips.length === 1 ? 'viatge' : 'viatges'}, amb tot el que s'hi ha pagat, sigui del mes que sigui</div>
      <div class="gsplitbar">${trips.map(tr => `<span style="width:${tot > 0 ? tripTotal(tr) / tot * 100 : 0}%;background:${tr.color}"></span>`).join('')}</div>
      <div class="row s12"><span>${top && tripTotal(top) ? `El més car: ${top.emoji} ${esc(top.name)}` : ''}</span><span>${top && tripTotal(top) ? fmt0(tripTotal(top)) : ''}</span></div></div>
    <div class="gchips">${chipHTML('Per viatge', fmt0(tot / trips.length), 'de mitjana', 'blue')}${chipHTML('Per dia de viatge', withDays.length ? fmt0(perDay) : '—', withDays.length ? 'de mitjana' : 'poseu dates als viatges', 'green')}
      ${chipHTML('Sense viatge', orph.length ? fmt0(sum(orph, t => t.amount)) : 'Res', orph.length ? `${orph.length} ${orph.length === 1 ? 'moviment' : 'moviments'} per agrupar` : 'tot agrupat ✓', orph.length ? 'orange' : '')}</div></div>` : ''}
  ${orph.length ? `<div class="card torph"><h3>Sense viatge <small>${orph.length} · ${fmt0(sum(orph, t => t.amount))}</small></h3>
    <p class="muted s13 tp">Són de la categoria Viatges però encara no són de cap viatge. Tria de quin són.</p>
    ${orph.slice(0, 40).map(t => { const who = memById(t.member_id)?.name; return `<div class="li"><div class="b"><div class="t">${esc(t.description) || '—'}</div><div class="s">${fmtDate(t.date)}${who ? ' · ' + esc(who) : ' · Comunes'}</div></div><span class="amt">−${fmt(t.amount)}</span>
      <select class="tsel" data-assign="${t.id}" aria-label="Viatge de ${esc(t.description)}"><option value="">Tria el viatge…</option>${tripOpts()}<option value="__new">+ Nou viatge…</option></select></div>`; }).join('')}
    ${orph.length > 40 ? `<p class="muted s13">I ${orph.length - 40} més.</p>` : ''}</div>` : ''}
  ${trips.length ? `<div class="ggrid">${trips.map(card).join('')}</div>`
    : `<div class="card gempty"><div class="gemo-big">🧳</div><h3>Encara no teniu cap viatge</h3><p class="muted">Creeu-ne un i hi podreu posar el vol, l'hotel i la resta de despeses, encara que les pagueu en mesos o anys diferents. Així veureu quant us ha costat cada viatge.</p><button class="btn primary" id="tNew2">Crear el primer viatge</button></div>`}</div>`;
  $$('[data-trip]').forEach(el => { const o = () => popTrip(Number(el.dataset.trip)); el.onclick = o; el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o(); } }; });
  for (const id of ['tNew', 'tNew2']) if ($('#' + id)) $('#' + id).onclick = () => popTripEdit(null);
  $$('[data-assign]').forEach(s => s.onchange = async () => {
    const txId = Number(s.dataset.assign);
    if (s.value === '__new') { s.value = ''; popTripEdit(null, [txId]); return; }
    if (!s.value) return;
    if (await setTrip([txId], Number(s.value))) { toast(`Afegit a ${tripById(Number(s.value)).name}`); route(); }
  });
}

function popTrip(id) {
  const t0 = tripById(id); if (!t0) return;
  openPop({ title: `${t0.emoji} ${t0.name}`, sub: tripWhen(t0), onClose: route, render: () => {
    const tr = tripById(id), l = tripTx(tr).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id), v = sum(l, t => t.amount), b = tr.budget, days = tripDays(tr), over = b && v > b;
    const head = `<div class="gdet">${gRing(b ? v / b : l.length ? 1 : 0, over ? css('--bad') : tr.color, 120, 11, `<span style="font-size:42px;line-height:1">${tr.emoji}</span>`)}
      <div><div class="muted s12">Total del viatge</div><div class="big">${fmt(v)}</div>
      <div class="s13">${b ? `<span class="muted">de</span> <b>${fmt0(b)}</b> · ${over ? `<b style="color:var(--bad)">passat ${fmt0(v - b)}</b>` : `<span class="muted">queden ${fmt0(b - v)}</span>`}` : `<span class="muted">${l.length} ${l.length === 1 ? 'moviment' : 'moviments'} · sense pressupost</span>`}</div>
      ${tripWhen(tr) ? `<div class="s13 muted">${tripWhen(tr)}${days ? ` · ${days} ${days === 1 ? 'dia' : 'dies'}` : ''}</div>` : ''}</div></div>`;
    const foot = `<div class="actions gfoot"><button class="btn ghost sm" id="tEdit">Editar</button><button class="btn danger sm" id="tDel">Esborrar</button></div>`;
    if (!l.length) return `${head}<p class="muted">Encara no hi ha cap moviment en aquest viatge. Afegiu-hi el vol, l'hotel o el que hàgiu pagat, sigui del mes que sigui.</p>
      <div class="gbtns"><button class="btn primary" id="tpAdd">+ Afegir moviments</button></div>${foot}`;
    const ms = l.map(t => ymIso(t.date)), a = Math.min(...ms), z = Math.max(...ms), items = [];
    for (let ym = Math.max(a, z - 23); ym <= z; ym++) items.push({ m: cap(MSHORT[ym % 12]), parts: [{ color: tr.color, v: sum(l.filter(t => ymIso(t.date) === ym), t => t.amount) }] });
    const cats = byCategory(l, 8);
    return `${head}
      <div class="ichips two">${chipHTML('Per dia', days ? fmt0(v / days) : '—', days ? `${days} ${days === 1 ? 'dia' : 'dies'} de viatge` : 'poseu-hi les dates', 'blue')}
        ${chipHTML('Quan es va pagar', a === z ? cap(MSHORT[a % 12]) + '. ' + Math.floor(a / 12) : `En ${z - a + 1} mesos`, a === z ? 'tot el mateix mes' : paidSpan(l).replace('pagat ', ''), 'green')}</div>
      <div class="gbtns"><button class="btn primary" id="tpAdd">+ Afegir o treure moviments</button></div>
      ${a !== z ? `<h4>Quan ho heu pagat</h4>${colsHTML(items, { h: 110 })}` : ''}
      <div class="tcols"><div><h4>Qui ho ha pagat</h4>${personSplitHTML(l)}</div>${cats.length > 1 ? `<div><h4>En què</h4>${catListHTML2(cats, v)}</div>` : ''}</div>
      <h4>Moviments <small class="muted">${l.length}</small></h4>${moveListHTML(l)}${foot}`;
  }, after: root => {
    $$('[data-tx]', root).forEach(el => { const go = () => { const t = S.tx.find(x => x.id == el.dataset.tx); closePop(); openTx(t); }; el.addEventListener('click', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
    $('#tpAdd', root).onclick = () => popTripPick(id);
    $('#tEdit', root).onclick = () => popTripEdit(id);
    $('#tDel', root).onclick = async () => {
      const tr = tripById(id);
      if (!confirm(`Esborrar el viatge «${tr.name}»? Els moviments no s'esborren: només deixen de ser d'aquest viatge.`)) return;
      const { error } = await sb.from('trips').delete().eq('id', id); if (error) return fail(error);
      S.tx.forEach(t => { if (t.trip_id === id) { t.trip_id = null; if (t.raw) t.raw.trip_id = null; } });
      S.trips = S.trips.filter(x => x.id !== id); toast('Viatge esborrat'); closePop();
    };
  } });
}

function popTripPick(id) {
  const tr = tripById(id); if (!tr) return;
  const was = new Set(tripTx(tr).map(t => t.id)), sel = new Set(was);
  let all = false, q = '';
  const cands = () => {
    let l = S.tx.filter(t => t.kind === 'expense' && (sel.has(t.id) || all || isTripCat(t.category_id)));
    if (q) { const n = norm(q); l = l.filter(t => norm(t.description + ' ' + (t.notes || '') + ' ' + catName(t.category_id)).includes(n)); }
    return l;
  };
  const listHTML = () => {
    const l = cands(), shown = l.slice(0, 150);
    if (!l.length) return `<div class="empty">${all ? 'No hi ha cap despesa amb aquesta cerca.' : 'No hi ha despeses de la categoria Viatges. Marqueu «Totes les despeses» per triar-ne d\'altres.'}</div>`;
    return shown.map(t => { const other = t.trip_id && t.trip_id !== id && tripById(t.trip_id);
      return `<label class="tp-row"><input type="checkbox" data-id="${t.id}" ${sel.has(t.id) ? 'checked' : ''}><div class="b"><div class="t">${esc(t.description) || '—'}</div><div class="s">${esc(catName(t.category_id))} · ${fmtDate(t.date)}${other ? ` · ara a ${other.emoji} ${esc(other.name)}` : ''}</div></div><span class="amt">−${fmt(t.amount)}</span></label>`; }).join('')
      + (l.length > shown.length ? `<p class="muted s13">Mostrant ${shown.length} de ${l.length}. Cerqueu per trobar-ne més.</p>` : '');
  };
  const count = () => { const l = S.tx.filter(t => sel.has(t.id)); $('#tpN').textContent = `${l.length} ${l.length === 1 ? 'moviment' : 'moviments'} · ${fmt0(sum(l, t => t.amount))}`; };
  openPop({ title: `${tr.emoji} ${tr.name}`, sub: "Marqueu els moviments d'aquest viatge, siguin del mes que siguin", wide: false, onClose: route, render: () => `
    <div class="tpick-h"><input type="search" id="tpQ" placeholder="Cerca, p. ex. Vueling o hotel" aria-label="Cerca"><label class="check"><input type="checkbox" id="tpAll"> Totes les despeses, no només les de Viatges</label></div>
    <div id="tpList" class="tplist"></div>
    <div class="actions tp-foot"><span class="muted s13" id="tpN"></span><span class="sp"></span><button class="btn ghost" id="tpCancel">Cancel·lar</button><button class="btn primary" id="tpOk">Desar</button></div>`,
  after: root => {
    const draw = () => { $('#tpList').innerHTML = listHTML(); count(); };
    $('#tpList', root).addEventListener('change', e => { const c = e.target.closest('[data-id]'); if (!c) return; const i = Number(c.dataset.id); if (c.checked) sel.add(i); else sel.delete(i); count(); });
    let qt; $('#tpQ', root).oninput = e => { clearTimeout(qt); qt = setTimeout(() => { q = e.target.value; draw(); }, 200); };
    $('#tpAll', root).onchange = e => { all = e.target.checked; draw(); };
    $('#tpCancel', root).onclick = () => popTrip(id);
    $('#tpOk', root).onclick = async () => {
      const add = [...sel].filter(i => !was.has(i)), rem = [...was].filter(i => !sel.has(i));
      if (!(await setTrip(add, id)) || !(await setTrip(rem, null))) return;
      if (add.length || rem.length) toast('Viatge actualitzat');
      popTrip(id);
    };
    draw();
  } });
}

function popTripEdit(id, assign = null) {
  const tr = id ? tripById(id) : null;
  const st = { emoji: tr?.emoji || '✈️', color: tr?.color || G_COLORS[S.trips.length % G_COLORS.length] };
  openPop({ title: tr ? 'Editar viatge' : 'Nou viatge', wide: false, onClose: route, render: () => `<form id="tEditF" class="gedit">
    <label>Nom<input id="teName" required maxlength="60" value="${esc(tr?.name || '')}" placeholder="p. ex. Roma"></label>
    <div class="flabel">Icona</div><div class="gemos">${T_EMOJIS.map(e => `<button type="button" class="gemo-b ${e === st.emoji ? 'on' : ''}" data-e="${e}" aria-label="Icona ${e}">${e}</button>`).join('')}</div>
    <div class="flabel">Color</div><div class="gcolors">${G_COLORS.map(c => `<button type="button" class="gcol ${c === st.color ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>
    <div class="grid2"><label>Del<input id="teFrom" type="date" value="${tr?.start_date || ''}"></label><label>Al<input id="teTo" type="date" value="${tr?.end_date || ''}"></label></div>
    <label>Pressupost del viatge (€)<input id="teBudget" inputmode="decimal" value="${tr?.budget != null ? String(tr.budget).replace('.', ',') : ''}" placeholder="Opcional"></label>
    <p class="muted s13" style="margin:0">Les dates són les del viatge. Els moviments poden ser de qualsevol mes: el vol pagat al novembre, l'hotel a l'octubre…</p>
    <div class="actions"><span class="sp"></span><button type="button" class="btn ghost" id="teCancel">Cancel·lar</button><button class="btn primary" type="submit">${tr ? 'Desar' : 'Crear viatge'}</button></div></form>`,
  after: root => {
    $$('.gemo-b', root).forEach(b => b.onclick = () => { st.emoji = b.dataset.e; $$('.gemo-b', root).forEach(x => x.classList.toggle('on', x === b)); });
    $$('.gcol', root).forEach(b => b.onclick = () => { st.color = b.dataset.c; $$('.gcol', root).forEach(x => x.classList.toggle('on', x === b)); });
    $('#teCancel', root).onclick = () => (tr ? popTrip(id) : closePop());
    $('#tEditF', root).onsubmit = async e => {
      e.preventDefault();
      const name = $('#teName').value.trim(), b = parseNum($('#teBudget').value);
      let from = $('#teFrom').value || null, to = $('#teTo').value || null;
      if (!name) return toast('Posa-li un nom');
      if (from && to && to < from) [from, to] = [to, from];
      const row = { name, emoji: st.emoji, color: st.color, start_date: from, end_date: to, budget: b > 0 ? b : null };
      if (tr) {
        const { error } = await sb.from('trips').update(row).eq('id', id); if (error) return fail(error);
        await reloadTrips().catch(fail); toast('Viatge desat'); popTrip(id);
      } else {
        const { data, error } = await sb.from('trips').insert(row).select().single(); if (error) return fail(error);
        await reloadTrips().catch(fail);
        if (assign) await setTrip(assign, data.id);
        toast('Viatge creat'); popTrip(data.id);
      }
    };
    if (!tr) setTimeout(() => $('#teName')?.focus(), 30);
  } });
}

/* ---------- INFORME MENSUAL EN PDF ---------- */
let jspdfP = null;
const loadJsPDF = () => jspdfP || (jspdfP = new Promise((ok, ko) => {
  if (window.jspdf) return ok(window.jspdf.jsPDF);
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
  s.onload = () => ok(window.jspdf.jsPDF); s.onerror = () => { jspdfP = null; ko(new Error("No s'ha pogut carregar el generador de PDF. Comproveu la connexió.")); };
  document.head.appendChild(s);
}));
const deMes = m => (/^[aeiou]/.test(MONTHS[m]) ? "d'" : 'de ') + MONTHS[m];
function monthReport(y, m) {
  const mt = monthTx(y, m), inc = mt.filter(t => t.kind === 'income'), exp = mt.filter(t => t.kind === 'expense');
  const pym = y * 12 + m - 1, pmt = monthTx(Math.floor(pym / 12), pym % 12);
  const ti = sum(inc, t => t.amount), te = sum(exp, t => t.amount);
  const cats = expBudgetCats(y).map(c => ({ name: c.name, color: c.color, b: Number(c.budget) || 0, v: sum(exp.filter(t => t.category_id === c.id), t => t.amount) }));
  const none = sum(exp.filter(t => !catById(t.category_id)), t => t.amount);
  if (none) cats.push({ name: 'Sense categoria', color: '#94a3b8', b: 0, v: none });
  const end = lastDay(y, m);
  return {
    y, m, ti, te, sav: ti - te, pm: pym % 12, pti: sum(pmt.filter(t => t.kind === 'income'), t => t.amount), pte: sum(pmt.filter(t => t.kind === 'expense'), t => t.amount), hasPrev: pmt.length > 0,
    b0: balanceAt(m === 0 ? `${y - 1}-12-31` : lastDay(y, m - 1)), b1: balanceAt(end),
    cats: cats.filter(c => c.v || c.b).sort((a, b) => b.v - a.v || b.b - a.b),
    payers: [...S.members.map(mm => ({ name: mm.name, color: mm.color, v: sum(exp.filter(t => t.member_id === mm.id), t => t.amount) })), { name: 'Comunes', color: '#94a3b8', v: sum(exp.filter(t => !memById(t.member_id)), t => t.amount) }],
    contrib: S.members.map(mm => ({ name: mm.name, color: mm.color, v: sum(inc.filter(t => t.member_id === mm.id), t => t.amount) })),
    fixed: sum(exp.filter(t => t.is_fixed), t => t.amount),
    goals: S.goals.filter(g => !g.archived && (g.created_at || '').slice(0, 10) <= end).map(g => ({ name: g.name, color: g.color, target: g.target, saved: sum(goalMoves(g).filter(x => x.date <= end), x => x.amount) })),
    trips: S.trips.map(tr => ({ name: tr.name, color: tr.color, v: sum(exp.filter(t => t.trip_id === tr.id), t => t.amount), tot: tripTotal(tr) })).filter(r => r.v),
    top: [...exp].sort((a, b) => b.amount - a.amount).slice(0, 5), n: mt.length,
  };
}
async function monthPDF(y, m) {
  const JsPDF = await loadJsPDF(), R = monthReport(y, m);
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const T = s => String(s ?? '').replace(/[   ]/g, ' ').replace(/−/g, '-').replace(/[‘’]/g, "'").replace(/[^\x20-\xFF€]/g, '').replace(/\s+/g, ' ').trim();
  const PW = 210, PH = 297, M = 16, CW = PW - 2 * M; let Y = 0;
  const rgb = h => { const n = parseInt(String(h || '#999999').replace('#', '').slice(0, 6), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const fill = c => doc.setFillColor(...rgb(c)), ink = c => doc.setTextColor(...rgb(c));
  const font = (sz, bold) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(sz); };
  const text = (s, x, y, o) => doc.text(T(s), x, y, o || {});
  const fit = (s, w) => { let t = T(s); while (t.length > 3 && doc.getTextWidth(t) > w) t = t.slice(0, -2); return t === T(s) ? t : t.trim() + '…'; };
  const need = h => { if (Y + h > PH - 13) { doc.addPage(); Y = M + 4; } };
  const section = (t, sub) => { need(16); Y += 5; font(11.5, true); ink('#0f172a'); text(t, M, Y); if (sub) { font(8); ink('#5b6478'); text(sub, M + CW, Y, { align: 'right' }); } Y += 5; };
  const bar = (x, y, w, h, p, c) => { fill('#eef1f6'); doc.roundedRect(x, y, w, h, h / 2, h / 2, 'F'); if (p > 0.002) { fill(c); doc.roundedRect(x, y, Math.max(h, w * Math.min(1, p)), h, h / 2, h / 2, 'F'); } };
  const dot = (x, y, c) => { fill(c); doc.circle(x, y, 1.3, 'F'); };
  const signed0 = v => (v < 0 ? '-' : '') + fmt0(Math.abs(v));

  // capçalera
  fill('#2563eb'); doc.roundedRect(M, 13, 14, 14, 3.5, 3.5, 'F'); font(11, true); ink('#ffffff'); text('2D', M + 7, 21.8, { align: 'center' });
  font(18, true); ink('#0f172a'); text(`Informe ${deMes(m)} de ${y}`, M + 19, 20);
  font(9); ink('#5b6478'); text(`Compte Comuna · ${R.n} moviments · generat el ${fmtDate(todayISO())}`, M + 19, 25.5);
  Y = 34;
  // xifres
  const vs = (a, b) => (R.hasPrev ? `${a >= b ? '+' : '-'}${fmt0(Math.abs(a - b))} vs ${MONTHS[R.pm]}` : '');
  const kp = [['Ingressos', fmt0(R.ti), vs(R.ti, R.pti), '#ecfdf3', '#15803d'], ['Despeses', fmt0(R.te), vs(R.te, R.pte), '#fef2f2', '#dc2626'],
    ['Estalvi', signed0(R.sav), R.ti ? 'taxa ' + pct(R.sav / R.ti) : '', '#eef3ff', '#1d4ed8'], ['Saldo a final de mes', fmt0(R.b1), "a l'inici " + fmt0(R.b0), '#f1f4f9', '#334155']];
  const bw = (CW - 9) / 4;
  kp.forEach(([l, v, s, bg, c], i) => {
    const x = M + i * (bw + 3); fill(bg); doc.roundedRect(x, Y, bw, 21.5, 3, 3, 'F');
    font(8, true); ink(c); text(l, x + 4, Y + 6); font(15, true); ink('#0f172a'); text(v, x + 4, Y + 14); font(7.5); ink('#5b6478'); text(fit(s, bw - 8), x + 4, Y + 18.5);
  });
  Y += 25;
  // categories i pressupost
  const tb = sum(R.cats, c => c.b);
  section('Despeses per categoria', tb ? `gastat ${fmt0(R.te)} de ${fmt0(tb)} de pressupost` : '');
  if (!R.cats.length) { font(9); ink('#5b6478'); text('Aquest mes no hi ha despeses.', M, Y + 3); Y += 6; }
  else {
    const xG = M + 92, xB = M + 118, xBar = M + 123, wBar = CW - 123 - 13;
    font(7.5, true); ink('#5b6478'); text('Categoria', M, Y + 2); text('Gastat', xG, Y + 2, { align: 'right' }); text('Pressupost', xB, Y + 2, { align: 'right' }); text('Ús del pressupost', xBar, Y + 2); Y += 4;
    R.cats.forEach(c => {
      need(7); const over = c.b && c.v > c.b + 0.5;
      doc.setDrawColor(238, 241, 246); doc.line(M, Y, M + CW, Y);
      dot(M + 1.5, Y + 3.6, c.color); font(9); ink('#0f172a'); text(fit(c.name, 80), M + 5, Y + 4.6);
      font(9, true); ink(over ? '#dc2626' : '#0f172a'); text(fmt0(c.v), xG, Y + 4.6, { align: 'right' });
      font(9); ink('#5b6478'); text(c.b ? fmt0(c.b) : '—', xB, Y + 4.6, { align: 'right' });
      if (c.b) { bar(xBar, Y + 2.6, wBar, 2.4, c.v / c.b, over ? '#dc2626' : c.color); font(8, true); ink(over ? '#dc2626' : '#5b6478'); text(pct(c.v / c.b), M + CW, Y + 4.6, { align: 'right' }); }
      Y += 6.2;
    });
  }
  // qui paga i qui aporta
  section('Qui ha pagat les despeses i qui ha aportat');
  const colW = (CW - 10) / 2, y0 = Y;
  const people = (rows, x, title, tot) => {
    let yy = y0; font(8, true); ink('#5b6478'); text(title, x, yy + 2); yy += 5;
    rows.forEach(r => { dot(x + 1.5, yy + 1.6, r.color); font(9); ink('#0f172a'); text(r.name, x + 5, yy + 2.6); font(9, true); text(`${fmt0(r.v)}${tot ? ' · ' + pct(r.v / tot) : ''}`, x + colW, yy + 2.6, { align: 'right' });
      bar(x, yy + 4.2, colW, 2, tot ? Math.max(0, r.v) / tot : 0, r.color); yy += 8.4; });
    return yy;
  };
  need(40);
  Y = Math.max(people(R.payers, M, 'DESPESES', R.te), people(R.contrib, M + colW + 10, 'APORTACIONS', R.ti));
  // fixes i variables
  if (R.te) {
    section('Fixes i variables');
    const pf = R.fixed / R.te; fill('#a855f7'); doc.roundedRect(M, Y, CW, 6, 3, 3, 'F');
    if (pf > 0.002) { fill('#f97316'); doc.roundedRect(M, Y, Math.max(6, CW * pf), 6, 3, 3, 'F'); }
    Y += 10; font(9); ink('#0f172a');
    dot(M + 1.5, Y - 1, '#f97316'); text(`Fixes ${fmt0(R.fixed)} (${pct(pf)})`, M + 5, Y);
    dot(M + CW / 2 + 1.5, Y - 1, '#a855f7'); text(`Variables ${fmt0(R.te - R.fixed)} (${pct(1 - pf)})`, M + CW / 2 + 5, Y); Y += 2;
  }
  // objectius
  if (R.goals.length) {
    section("Objectius d'estalvi", 'apartat a final de mes');
    R.goals.forEach(g => { need(9); font(9); ink('#0f172a'); text(fit(g.name, 100), M, Y + 2.6); font(9, true); text(`${fmt0(g.saved)} de ${fmt0(g.target)} · ${pct(g.saved / g.target)}`, M + CW, Y + 2.6, { align: 'right' }); bar(M, Y + 4.4, CW, 2, g.saved / g.target, g.color); Y += 9; });
  }
  // viatges
  if (R.trips.length) {
    section('Viatges', 'pagat aquest mes');
    R.trips.forEach(r => { need(7); dot(M + 1.5, Y + 1.6, r.color); font(9); ink('#0f172a'); text(fit(r.name, 100), M + 5, Y + 2.6); font(9, true); text(fmt0(r.v), M + CW, Y + 2.6, { align: 'right' }); font(8); ink('#5b6478'); text(`total del viatge ${fmt0(r.tot)}`, M + CW - 22, Y + 2.6, { align: 'right' }); Y += 6.5; });
  }
  // les més grans
  if (R.top.length) {
    section('Les despeses més grans del mes');
    R.top.forEach(t => {
      need(7); doc.setDrawColor(238, 241, 246); doc.line(M, Y, M + CW, Y);
      font(8.5); ink('#5b6478'); text(fmtDate(t.date).slice(0, 5), M, Y + 4.6);
      ink('#0f172a'); font(9, true); text(fit(t.description || catName(t.category_id), 78), M + 13, Y + 4.6);
      font(8.5); ink('#5b6478'); text(fit(`${catName(t.category_id)} · ${memById(t.member_id)?.name || 'Comunes'}`, 50), M + 100, Y + 4.6);
      font(9, true); ink('#0f172a'); text(fmt(t.amount), M + CW, Y + 4.6, { align: 'right' }); Y += 6.6;
    });
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); font(7.5); ink('#94a3b8'); text(`Compte Comuna 2D · ${MONTHS[m]} de ${y}`, M, PH - 8); if (n > 1) text(`${i} / ${n}`, M + CW, PH - 8, { align: 'right' }); }
  return { doc, name: `Compte-2D-${y}-${pad(m + 1)}.pdf` };
}
async function downloadMonthPDF(y, m) {
  const { doc, name } = await monthPDF(y, m);
  if (!isDesk() && navigator.canShare) {
    const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `Informe ${deMes(m)} de ${y}` }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  doc.save(name);
}

/* ---------- DESPESES / INGRESSOS ---------- */
function catCardHTML(list, isExp) {
  const r = byCategory(list, 50), t = sum(r, x => x.v);
  return `<div class="card"><h3>${isExp ? 'Despeses per categoria' : 'Per categoria'}</h3>${r.length ? catListHTML2(r, t) : '<div class="empty">Sense moviments en aquest període.</div>'}</div>`;
}
// despeses repartides entre cada persona i les comunes (sense persona)
function personCardHTML(list) {
  const tot = sum(list, t => t.amount);
  const rows = S.members.map(m => ({ name: m.name, color: m.color, v: sum(list.filter(t => t.member_id === m.id), t => t.amount) }));
  rows.push({ name: 'Comunes', color: '#94a3b8', v: sum(list.filter(t => !memById(t.member_id)), t => t.amount) });
  return `<div class="card"><h3>Despeses per persona</h3><div class="budget">${rows.map(c => `<div class="brow"><div class="bl"><span class="pill"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span><span class="num">${fmt(c.v)}${tot ? ` <span class="muted">· ${pct(c.v / tot)}</span>` : ''}</span></div>
    <div class="bar"><span style="width:${tot > 0 ? Math.max(0, c.v) / tot * 100 : 0}%;background:${c.color}"></span></div></div>`).join('')}</div></div>`;
}
function viewList(kind) {
  const key = kind === 'expense' ? 'despeses' : 'ingressos';
  const F = S.f[key];
  if (F.m == null) F.m = String(S.year === new Date().getFullYear() ? new Date().getMonth() : 11);
  const y = S.year;
  const isExp = kind === 'expense';
  let list = yearTx(y).filter(t => t.kind === kind);
  const all = list;
  if (F.m !== 'all') list = list.filter(t => Number(t.date.slice(5, 7)) - 1 === Number(F.m));
  if (F.c !== 'all') list = list.filter(t => String(t.category_id ?? 'none') === F.c);
  if (F.p !== 'all') list = list.filter(t => String(t.member_id ?? 'none') === F.p);
  if (F.q) { const q = norm(F.q); list = list.filter(t => norm(t.description + ' ' + (t.notes || '')).includes(q)); }
  const nF = (F.c !== 'all') + (F.p !== 'all') + (!!F.q);
  let calSel = 0;
  if (isExp && F.m !== 'all') {
    const ck = `${y}-${F.m}`, C = calInfo(y, Number(F.m), list);
    if (F.dayKey !== ck || !F.day || F.day > C.D || (C.cur && F.day > C.today)) { F.dayKey = ck; F.day = C.cur ? C.today : (C.maxDay || 1); }
    calSel = F.day;
  }

  const total = sum(list, t => t.amount);
  const nm = F.m === 'all' ? Math.max(monthsElapsed(y), 1) : 1;
  const fixed = sum(list.filter(t => t.is_fixed), t => t.amount);
  const periodLbl = F.m === 'all' ? y : MONTHS[F.m] + ' ' + y;
  const memberKPIs = S.members.map(m => [m, sum(list.filter(t => t.member_id === m.id), t => t.amount)]);
  const fieldsHTML = `      <label>Categoria<select id="fC"><option value="all">Totes</option>${catsOf(kind).map(c => `<option value="${c.id}" ${String(c.id) === F.c ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}${archOpts(kind, F.c)}<option value="none" ${F.c === 'none' ? 'selected' : ''}>Sense categoria</option></select></label>
      <label>Persona<select id="fP"><option value="all">Totes</option>${S.members.map(m => `<option value="${m.id}" ${String(m.id) === F.p ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}<option value="none" ${F.p === 'none' ? 'selected' : ''}>Comunes</option></select></label>
      <label>Descripció<input type="search" id="fQ" placeholder="p. ex. Mercadona" value="${esc(F.q)}"></label>
`;

  $('#view').innerHTML = `
  <div class="month-bar ${isDesk() ? 'desk' : ''}">
    <button class="btn arrow" id="mPrev" aria-label="Mes anterior">‹</button>
    <select id="fM" aria-label="Mes">${MONTHS.map((n, i) => `<option value="${i}" ${String(i) === String(F.m) ? 'selected' : ''}>${cap(n)}</option>`).join('')}<option value="all" ${F.m === 'all' ? 'selected' : ''}>Tot l'any</option></select>
    <button class="btn arrow" id="mNext" aria-label="Mes següent">›</button>
    ${isDesk() ? `<div class="frow inline">${fieldsHTML}</div>${nF ? '<button class="btn ghost sm" id="fClear">Treure els filtres</button>' : ''}` : `<button class="btn ${F.open || nF ? 'on' : ''}" id="fBtn" aria-expanded="${!!F.open}" aria-controls="fPanel">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M4.5 8h7M7 12h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span class="flbl">Filtres</span>${nF ? ' · ' + nF : ''}</button>`}
  </div>
  ${isDesk() ? '' : `<div class="card filters ${F.open ? '' : 'hidden'}" id="fPanel">
    <div class="frow">${fieldsHTML}</div>
    ${nF ? '<div><button class="btn ghost sm" id="fClear">Treure els filtres</button></div>' : ''}
  </div>`}
  <div class="grid kpis">
    ${kpi('Total · ' + periodLbl, `<span style="color:var(${isExp ? '--expense-ink' : '--income-ink'})">${fmt(total)}</span>`, list.length + ' moviments')}
    ${F.m === 'all' ? kpi('Mitjana mensual', fmt(total / nm), `sobre ${nm} ${nm === 1 ? 'mes' : 'mesos'}`) : (() => {
      const pm = Number(F.m) === 0 ? monthTx(y - 1, 11) : monthTx(y, Number(F.m) - 1), pv = sum(pm.filter(t => t.kind === kind), t => t.amount), d = total - pv;
      return kpi('Vs ' + MONTHS[Number(F.m) === 0 ? 11 : Number(F.m) - 1], pm.length ? `${d > 0 ? '+' : d < 0 ? '−' : ''}${fmt(Math.abs(d))}` : '—', pm.length ? 'el mes anterior: ' + fmt0(pv) : 'sense dades del mes anterior');
    })()}
    ${isExp
      ? kpi('Fixes', fmt(fixed), total ? pct(fixed / total) + ' del total' : '') + kpi('Variables', fmt(total - fixed), total ? pct((total - fixed) / total) + ' del total' : '')
      : memberKPIs.slice(0, 2).map(([m, v]) => kpi(esc(m.name), fmt(v), total ? pct(v / total) + ' del total' : '')).join('')}
  </div>
  ${isExp && F.m !== 'all' && y === new Date().getFullYear() && Number(F.m) === new Date().getMonth() ? forecastHTML(y, Number(F.m)) : ''}
  ${isExp ? `<div class="grid cols2e">${F.m !== 'all' ? budgetCardHTML(y, Number(F.m)) : catCardHTML(list, isExp)}${personCardHTML(list)}</div>
  ${F.m !== 'all' ? (isDesk() ? calendarHTML(y, Number(F.m), list, calSel) : calMiniHTML(y, Number(F.m), list)) : ''}
  <div class="card blk"><h3>Fixes i variables per mes</h3><div id="monBox"></div></div>`
  : `${F.m !== 'all' ? `<div class="grid cols2e">${balanceCardHTML(y, Number(F.m)) + contribCardHTML(y, Number(F.m))}</div>` : ''}
  <div class="grid cols2e">${catCardHTML(list, isExp)}<div class="card"><h3>Aportacions per mes</h3><div id="monBox"></div></div></div>`}
  <div class="card"><h3>Moviments</h3>${moveListHTML(list)}</div>`;

  // per mes (de tot l'any, amb els filtres de categoria i persona)
  let yl = all;
  if (F.c !== 'all') yl = yl.filter(t => String(t.category_id ?? 'none') === F.c);
  if (F.p !== 'all') yl = yl.filter(t => String(t.member_id ?? 'none') === F.p);
  if (F.q) { const q = norm(F.q); yl = yl.filter(t => norm(t.description + ' ' + (t.notes || '')).includes(q)); }
  const upto = y === new Date().getFullYear() ? new Date().getMonth() + 1 : 12;
  const mIdx = t => Number(t.date.slice(5, 7)) - 1;
  if (isExp) {
    const items = MSHORT.slice(0, upto).map((m, i) => ({ m: m.charAt(0).toUpperCase(), parts: [
      { v: sum(yl.filter(t => mIdx(t) === i && t.is_fixed), t => t.amount), color: css('--expense') },
      { v: sum(yl.filter(t => mIdx(t) === i && !t.is_fixed), t => t.amount), color: css('--variable') }] }));
    $('#monBox').innerHTML = legendHTML([['Fixes', css('--expense')], ['Variables', css('--variable')]]) + colsHTML(items);
  } else {
    const rows = MSHORT.slice(0, upto).map((m, i) => { const r = { label: m }; S.members.forEach((mm, j) => r['p' + j] = sum(yl.filter(t => mIdx(t) === i && t.member_id === mm.id), t => t.amount)); return r; })
      .filter(r => S.members.some((_, j) => r['p' + j]));
    $('#monBox').innerHTML = legendHTML(S.members.map(m => [m.name, m.color])) + fluxRowsHTML(rows, S.members.map((m, j) => ({ k: 'p' + j, color: m.color, ink: 'var(--text)' })));
  }

  const upd = () => route();
  $('#fM').onchange = e => { F.m = e.target.value; upd(); };
  if ($('#budgetCard')) { $('#budgetCard').onclick = () => popBudget(y, Number(F.m)); $('#budgetCard').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); popBudget(y, Number(F.m)); } }; }
  const step = d => {
    let m = F.m === 'all' ? (y === new Date().getFullYear() ? new Date().getMonth() : 11) : Number(F.m) + d, yy = y;
    if (m < 0) { m = 11; yy--; } else if (m > 11) { m = 0; yy++; }
    S.year = yy; F.m = String(m); fillYears(); upd();
  };
  $('#mPrev').onclick = () => step(-1);
  $('#mNext').onclick = () => step(1);
  if ($('#fBtn')) $('#fBtn').onclick = () => { F.open = !F.open; upd(); };
  $('#fC').onchange = e => { F.c = e.target.value; upd(); };
  $('#fP').onchange = e => { F.p = e.target.value; upd(); };
  if ($('#fClear')) $('#fClear').onclick = () => { F.c = 'all'; F.p = 'all'; F.q = ''; upd(); };
  let qt; $('#fQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { F.q = e.target.value; upd(); setTimeout(() => { const i = $('#fQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 350); };
  bindTxClicks();
  if (isExp && F.m !== 'all') bindCalendar(y, Number(F.m), list, F);
}

/* ---------- blocs mensuals i anuals (abans a Mes a mes) ---------- */
function annualHTML(y) {
  const annual = MONTHS.map((n, i) => {
    const t = monthTx(y, i); const a = sum(t.filter(x => x.kind === 'income'), x => x.amount), b = sum(t.filter(x => x.kind === 'expense'), x => x.amount);
    return { i, n, a, b, s: a - b, bal: balanceAt(lastDay(y, i)), has: t.length > 0 };
  });
  return `<div class="card"><h3>Resum anual ${y} <small>toca un mes</small></h3><div class="table-wrap"><table class="annual">
    <thead><tr><th>Mes</th><th class="r">Ingressos</th><th class="r">Despeses</th><th class="r">Estalvi</th><th class="r hide-sm">Saldo final</th></tr></thead><tbody>
    ${annual.map(r => `<tr class="click" data-gom="${r.i}"><td style="text-transform:capitalize"><span class="hide-sm">${r.n}</span><span class="only-sm">${MSHORT[r.i]}</span></td>
      <td class="r">${r.has ? fmt0(r.a) : '<span class="muted">—</span>'}</td><td class="r">${r.has ? fmt0(r.b) : '<span class="muted">—</span>'}</td>
      <td class="r ${r.s < 0 ? 'neg' : r.s > 0 ? 'pos' : ''}">${r.has ? fmt0(r.s) : '<span class="muted">—</span>'}</td><td class="r hide-sm">${r.has ? fmt0(r.bal) : '<span class="muted">—</span>'}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td class="r">${fmt0(sum(annual, r => r.a))}</td><td class="r">${fmt0(sum(annual, r => r.b))}</td><td class="r">${fmt0(sum(annual, r => r.s))}</td><td class="hide-sm"></td></tr></tfoot></table></div></div>`;
}
function catMonthHTML(y) {
  const catMonth = catsAll('expense', y).filter(c => !c.return_member_id).map(c => ({ c, v: MONTHS.map((_, i) => sum(monthTx(y, i).filter(t => t.kind === 'expense' && t.category_id === c.id), t => t.amount)) })).filter(r => r.v.some(Boolean));
  const unc = MONTHS.map((_, i) => sum(monthTx(y, i).filter(t => t.kind === 'expense' && !catById(t.category_id)), t => t.amount));
  if (unc.some(Boolean)) catMonth.push({ c: { name: 'Sense categoria', color: '#94a3b8' }, v: unc });
  const maxCell = Math.max(1, ...catMonth.flatMap(r => r.v));
  return `<div class="card"><h3>Despeses per categoria i mes</h3>${catMonth.length ? `<div class="table-wrap"><table class="cmtab">
    <thead><tr><th>Categoria</th>${MSHORT.map(n => `<th class="r">${n}</th>`).join('')}<th class="r">Total</th></tr></thead><tbody>
    ${catMonth.map(r => `<tr><td><span class="pill"><span class="dot" style="background:${r.c.color}"></span>${esc(r.c.name)}</span></td>
      ${r.v.map((v, i) => `<td class="r ${v ? 'click' : ''}" ${v ? `data-gom="${i}" data-goc="${r.c.id ?? 'none'}"` : ''} style="${v ? `background:color-mix(in srgb, var(--primary) ${Math.round(6 + v / maxCell * 30)}%, transparent)` : ''}">${v ? fmt0(v) : '<span class="muted">·</span>'}</td>`).join('')}
      <td class="r"><strong>${fmt0(sum(r.v))}</strong></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Sense dades.</div>'}</div>`;
}
// Despeses d'un mes: comparació i pressupost per categoria
function budgetCardHTML(y, m) {
  const exp = monthTx(y, m).filter(t => t.kind === 'expense'), te = sum(exp, t => t.amount);
  const spentBy = new Map(); exp.forEach(t => spentBy.set(t.category_id, (spentBy.get(t.category_id) || 0) + t.amount));
  const bRows = catsAll('expense', y).filter(c => !c.return_member_id && ((c.budget && !c.archived) || spentBy.get(c.id))).map(c => ({ c, spent: spentBy.get(c.id) || 0, budget: c.archived ? 0 : Number(c.budget) || 0 }))
    .sort((a, b) => b.spent - a.spent || b.budget - a.budget);
  const totBudget = sum(catsOf('expense', y), c => c.budget);
  return `<div class="card tap" id="budgetCard" role="button" tabindex="0" aria-label="Pressupost per categoria. Obrir el detall"><h3>Pressupost per categoria ${totBudget ? `<small>${fmt0(te)} / ${fmt0(totBudget)}</small>` : ''}</h3>
    ${bRows.length ? `<div class="budget">${bRows.map(r => {
      const p = r.budget ? r.spent / r.budget : 0, over = r.budget && r.spent > r.budget;
      return `<div class="brow"><div class="bl"><span class="pill"><span class="dot" style="background:${r.c.color}"></span>${esc(r.c.name)}</span>
      <span class="num ${over ? 'over' : ''}">${over ? '⚠ ' : ''}${fmt(r.spent)}${r.budget ? ` <span class="muted">/ ${fmt0(r.budget)}</span>` : ''}</span></div>
      <div class="bar"><span style="width:${r.budget ? Math.min(p, 1) * 100 : 100}%;background:${over ? css('--bad') : r.budget ? r.c.color : css('--border')}"></span></div></div>`;
    }).join('')}</div>` : '<div class="empty">Sense despeses aquest mes.</div>'}</div>`;
}
// Ingressos d'un mes: balanç (entrades − sortides, saldo) i aportacions
function balanceCardHTML(y, m) {
  const mt = monthTx(y, m), ti = sum(mt.filter(t => t.kind === 'income'), t => t.amount), te = sum(mt.filter(t => t.kind === 'expense'), t => t.amount), sav = ti - te;
  const b0 = balanceAt(m === 0 ? `${y - 1}-12-31` : lastDay(y, m - 1)), b1 = balanceAt(lastDay(y, m));
  return `<div class="card"><h3>Balanç del mes</h3>
    <div class="ichips quad">${chipHTML('Ha entrat', fmt0(ti), '', 'blue')}${chipHTML('Ha sortit', fmt0(te), '', 'orange')}
      ${chipHTML('Estalvi', (sav >= 0 ? '+' : '−') + fmt0(Math.abs(sav)), ti ? 'taxa ' + pct(sav / ti) : '', sav < 0 ? 'red' : 'green')}${chipHTML('Saldo', fmt0(b1), 'inici ' + fmt0(b0))}</div></div>`;
}
function contribCardHTML(y, m) {
  const inc = monthTx(y, m).filter(t => t.kind === 'income'), ti = sum(inc, t => t.amount);
  const contrib = S.members.map(mm => ({ m: mm, v: sum(inc.filter(t => t.member_id === mm.id), t => t.amount) }));
  return `<div class="card"><h3>Aportacions del mes</h3><div class="budget">${contrib.map(c => `<div class="brow"><div class="bl"><span class="pill"><span class="dot" style="background:${c.m.color}"></span>${esc(c.m.name)}</span><span class="num">${fmt(c.v)}</span></div>
    <div class="bar"><span style="width:${ti > 0 ? Math.max(0, c.v) / ti * 100 : 0}%;background:${c.m.color}"></span></div></div>`).join('')}</div></div>`;
}
function popBudget(y, m) {
  openPop({ title: 'Pressupost de ' + MONTHS[m], sub: String(y), render: () => {
    const exp = monthTx(y, m).filter(t => t.kind === 'expense');
    const rows = catsAll('expense', y).filter(c => !c.return_member_id).map(c => {
      const l = exp.filter(t => t.category_id === c.id);
      return { c, l, spent: sum(l, t => t.amount), n: l.length, b: c.archived ? 0 : Number(c.budget) || 0 };
    });
    const noneL = exp.filter(t => !catById(t.category_id)), none = sum(noneL, t => t.amount);
    const withB = rows.filter(r => r.b).sort((a, b) => b.spent - a.spent || b.b - a.b), noB = rows.filter(r => !r.b && r.spent).sort((a, b) => b.spent - a.spent);
    const tb = sum(withB, r => r.b), ts = sum(withB, r => r.spent), over = withB.filter(r => r.spent > r.b);
    const row = r => {
      const p = r.b ? r.spent / r.b : 0, isOver = r.b && r.spent > r.b;
      return `<details name="bdacc" class="bd-row" ${r.n ? '' : 'data-empty'}><summary><div class="bd-top"><span class="pill" style="font-weight:600"><span class="dot" style="background:${r.c.color}"></span>${esc(r.c.name)}</span>
        <span class="num ${isOver ? 'over' : ''}">${isOver ? '⚠ ' : ''}${fmt0(r.spent)}${r.b ? ` <span class="muted">/ ${fmt0(r.b)}</span>` : ''}</span></div>
        ${r.b ? `<div class="bar"><span style="width:${Math.min(p, 1) * 100}%;background:${isOver ? 'var(--bad)' : r.c.color}"></span></div>` : ''}
        <div class="bd-sub"><span class="bd-n">${r.n} ${r.n === 1 ? 'moviment' : 'moviments'}</span>${r.b ? `<span class="${isOver ? 'over' : ''}">${pct(p)} · ${isOver ? 'passat ' + fmt0(r.spent - r.b) : 'queden ' + fmt0(r.b - r.spent)}</span>` : ''}</div></summary>
        ${r.n ? `<div class="bd-moves">${moveListHTML(r.l)}</div>` : ''}</details>`;
    };
    return `${chips2x2(chipHTML('Pressupost', fmt0(tb), 'al mes', 'blue'), chipHTML('Gastat', fmt0(ts), tb ? pct(ts / tb) : '', 'orange'),
        chipHTML(ts > tb ? 'Passat' : 'Queda', fmt0(Math.abs(tb - ts)), '', ts > tb ? 'red' : 'green'), chipHTML('Categories passades', String(over.length), `de ${withB.length}`, over.length ? 'red' : 'green'))}
      ${withB.length ? `<h4 class="tight">Amb pressupost</h4><div class="clist">${withB.map(row).join('')}</div>` : '<p class="muted">Encara no hi ha pressupostos. Els pots posar a Configuració.</p>'}
      ${noB.length || none ? `<h4 class="tight">Sense pressupost</h4><div class="clist">${noB.map(row).join('')}${none ? `<details name="bdacc" class="bd-row"><summary><div class="bd-top"><span class="pill pend-tag">Sense categoria</span><span class="num">${fmt0(none)}</span></div>
        <div class="bd-sub"><span class="bd-n">${noneL.length} ${noneL.length === 1 ? 'moviment' : 'moviments'}</span></div></summary><div class="bd-moves">${moveListHTML(noneL)}</div></details>` : ''}</div>` : ''}`;
  }, after: root => {
    $$('[data-tx]', root).forEach(el => {
      const go = () => { const t = S.tx.find(x => x.id == el.dataset.tx); closePop(); openTx(t); };
      el.addEventListener('click', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
  } });
}
function popMonthMoves(y, m) {
  openPop({ title: 'Moviments de ' + MONTHS[m], sub: String(y), render: () => {
    const mt = monthTx(y, m), inc = mt.filter(t => t.kind === 'income'), exp = mt.filter(t => t.kind === 'expense');
    return `<div class="ichips">${chipHTML('Ingressos', fmt(sum(inc, t => t.amount)), inc.length + ' moviments', 'green')}${chipHTML('Despeses', fmt(sum(exp, t => t.amount)), exp.length + ' moviments', 'red')}</div>`
      + moveListHTML(mt);
  }, after: root => {
    $$('[data-tx]', root).forEach(el => {
      const go = () => { const t = S.tx.find(x => x.id == el.dataset.tx); closePop(); openTx(t); };
      el.addEventListener('click', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
  }, wide: false });
}

/* ---------- APRENDRE CATEGORIES ---------- */
// Treu el nom del comerç d'una descripció del banc ("TARJETA VISA · MERCADONA ZARAGOZA" → "MERCADONA")
const MK_SKIP = /TRANSFER|BIZUM|NOMINA|TRASPAS|INGRESO|LIQUIDACION|DEVOLUCION|RETORN/;
const MK_STOP = new Set(['TARJ', 'TARJETA', 'VISA', 'MASTERCARD', 'COMPRA', 'COMPRAS', 'PAGO', 'PAG', 'RECIBO', 'ADEUDO', 'CARGO', 'CON', 'EN', 'DE', 'DEL', 'LA', 'EL', 'LES', 'LOS', 'LAS', 'SL', 'SA', 'SAU', 'SLU', 'TPV', 'WWW', 'COM', 'ES']);
function merchantKey(desc) {
  const d = norm(desc); if (!d || MK_SKIP.test(d)) return null;
  const parts = d.split(' · '), m = parts.length > 1 ? parts.slice(1).join(' ') : parts[0];
  const words = m.replace(/[^A-Z0-9&' ]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !/\d/.test(w) && !MK_STOP.has(w));
  if (!words.length) return null;
  return words[0].length >= 5 || words.length === 1 ? words[0] : words.slice(0, 2).join(' ');
}
// Quan poses una categoria a un moviment: desa la regla del comerç i categoritza els altres moviments iguals que no en tenen
async function learnCategory(t, catId) {
  if (!catId) return '';
  const key = merchantKey(t.description); if (!key) return '';
  const cur = matchRule(t.description, t.kind, yearOfDate(t.date));
  if (!(cur && cur.category_id === catId)) {
    const { data, error } = await sb.from('rules').insert({ pattern: key, category_id: catId }).select().single();
    if (error || !data) { console.warn(error); return ''; }
    S.rules.push(data);
  }
  const others = S.tx.map(rawOf).filter(x => x.id !== t.id && !catById(x.category_id) && x.kind === t.kind && inSet(catById(catId), yearOfDate(x.date)) && norm(x.description).includes(key));
  if (others.length) {
    const { error } = await sb.from('transactions').update({ category_id: catId }).in('id', others.map(x => x.id));
    if (!error) others.forEach(x => { x.category_id = catId; S.tx[S.tx.findIndex(y => y.id === x.id)] = derive(x); });
  }
  return `${key} → ${catName(catId)}${others.length ? ` (i ${others.length} més)` : ''}`;
}

/* ---------- categories noves en començar l'any ---------- */
function askNewYear() {
  const Y = new Date().getFullYear();
  if (!S.cats.length || ownSet(Y) || setYears().some(v => v > Y) || new Date().getMonth() > 1) return;
  let seen = false; try { seen = !!localStorage.getItem('cats-ny-' + Y); } catch (e) { /* sense emmagatzematge */ }
  if (!seen) setTimeout(() => popNewYear(Y, true), 700);
}
function popNewYear(Y, auto = false) {
  const from = setOf(Y), next = setYears().find(v => v > Y), nTx = S.tx.filter(t => t.date >= `${Y}-01-01` && (!next || t.date < `${next}-01-01`)).length;
  const mark = () => { try { localStorage.setItem('cats-ny-' + Y, '1'); } catch (e) { /* res */ } };
  openPop({ title: `Categories de ${Y}`, sub: `a partir de l'1 de gener de ${Y}`, wide: false, render: () => `
    <p class="muted s13" style="margin-top:0">${auto ? `Comença el ${Y}. ` : ''}Tria quines categories vols continuar fent servir. Després les podràs reanomenar, canviar-ne el pressupost i afegir-ne de noves. <b>Els anys anteriors es queden amb les seves categories</b> i no canvien.</p>
    ${['expense', 'income'].map(k => `<h4>${k === 'expense' ? 'Despeses' : 'Ingressos'} <small class="muted">(${setName(from)})</small></h4>
      <div class="nyl">${catsOf(k, from).map(c => `<label class="check"><input type="checkbox" data-ny="${c.id}" checked><span class="dot" style="background:${c.color}"></span><span class="nyn">${esc(c.name)}</span>${k === 'expense' && Number(c.budget) ? `<span class="muted s13">${fmt0(c.budget)}/mes</span>` : ''}</label>`).join('')}</div>
      <label class="nyadd">Noves categories de ${k === 'expense' ? 'despesa' : 'ingrés'} <small class="muted">(una per línia)</small><textarea rows="2" data-nynew="${k}" placeholder="${k === 'expense' ? 'p. ex. Gimnàs' : 'p. ex. Lloguer cobrat'}"></textarea></label>`).join('')}
    ${nTx ? `<p class="muted s13">Els ${nTx} moviments que ja tens del ${Y} passen a la categoria nova del mateix nom (o queden sense categoria).</p>` : ''}
    <div class="actions" style="margin-top:16px"><button class="btn ghost" id="nyLater">${auto ? 'Ara no' : 'Cancel·lar'}</button><span class="sp"></span><button class="btn primary" id="nyGo">Crear les categories de ${Y}</button></div>`,
    after: root => {
      $('#nyLater', root).onclick = () => { mark(); closePop(); };
      $('#nyGo', root).onclick = async e => {
        const ids = $$('[data-ny]', root).filter(x => x.checked).map(x => Number(x.dataset.ny));
        const extra = $$('[data-nynew]', root).flatMap(x => x.value.split('\n').map(v => v.trim()).filter(Boolean).map(name => ({ name, kind: x.dataset.nynew })));
        if (!ids.length && !extra.length) return toast('Tria o escriu almenys una categoria');
        e.target.disabled = true; e.target.textContent = 'Creant…';
        try { await makeYearSet(Y, ids, extra); } catch (err) { e.target.disabled = false; e.target.textContent = `Crear les categories de ${Y}`; return fail(err); }
        mark(); closePop(); S.year = Y; fillYears(); toast(`Categories de ${Y} creades`);
        if (current() !== 'config') location.hash = '#/config'; else route();
        setTimeout(() => { const b = $('[data-open="catE"]'); if (b) b.click(); }, 120);
      };
    } });
}
// copia les categories triades al nou any i hi passa els moviments d'aquell any
async function makeYearSet(Y, ids, extra = []) {
  const from = setOf(Y), next = setYears().find(v => v > Y);
  const prev = S.cats.filter(c => (c.year || 0) === from);
  const palette = ['#60a5fa', '#34d399', '#f59e0b', '#f472b6', '#a78bfa', '#fb7185', '#22d3ee', '#facc15'];
  const rows = prev.filter(c => ids.includes(c.id)).map(({ id, ...c }) => ({ ...c, year: Y, archived: false }))
    .concat(extra.map((x, i) => ({ name: x.name, kind: x.kind, color: palette[i % 8], sort: 200 + i, year: Y })));
  const { data: made, error } = await sb.from('categories').insert(rows).select();
  if (error) throw error;
  for (const c of prev) {
    const n = made.find(x => x.kind === c.kind && norm(x.name).trim() === norm(c.name).trim());
    if (!S.tx.some(t => rawOf(t).category_id === c.id && t.date >= `${Y}-01-01` && (!next || t.date < `${next}-01-01`))) continue;
    let q = sb.from('transactions').update({ category_id: n ? n.id : null }).eq('category_id', c.id).gte('date', `${Y}-01-01`);
    if (next) q = q.lt('date', `${next}-01-01`);
    const { error: e2 } = await q; if (e2) throw e2;
  }
  await loadAll();
}
// desfà les categories pròpies d'un any: els moviments tornen a les del mateix nom de l'any anterior
async function dropYearSet(Y) {
  const prevY = setOf(Y - 1), mine = S.cats.filter(c => (c.year || 0) === Y);
  if (!confirm(`Esborrar les categories de ${setName(Y)} i tornar a fer servir les de ${setName(prevY)}?\nEls moviments passaran a la categoria del mateix nom (o quedaran sense categoria).`)) return;
  for (const c of mine) {
    const pc = S.cats.find(x => (x.year || 0) === prevY && x.kind === c.kind && norm(x.name).trim() === norm(c.name).trim());
    if (S.tx.some(t => rawOf(t).category_id === c.id)) { const { error } = await sb.from('transactions').update({ category_id: pc ? pc.id : null }).eq('category_id', c.id); if (error) throw error; }
    if (pc && S.rules.some(r => r.category_id === c.id)) { const { error } = await sb.from('rules').update({ category_id: pc.id }).eq('category_id', c.id); if (error) throw error; }
  }
  const { error } = await sb.from('categories').delete().in('id', mine.map(c => c.id)); if (error) throw error;
  await loadAll(); fillYears(); toast(`Ara el ${Y} fa servir les categories de ${setName(prevY)}`); route();
}

/* ---------- TOTS ELS MOVIMENTS ---------- */
S.mv = { k: 'all', m: 'all', c: 'all', p: 'all', q: '', n: 80, open: null, showF: false, pend: false };
const isPending = t => !catById(rawOf(t).category_id);
function viewMoves() {
  const F = S.mv, y = S.year;
  let list = yearTx(y);
  if (F.k !== 'all') list = list.filter(t => t.kind === F.k);
  if (F.m !== 'all') list = list.filter(t => Number(t.date.slice(5, 7)) - 1 === Number(F.m));
  if (F.c !== 'all') list = list.filter(t => F.c === 'none' ? !catById(rawOf(t).category_id) : String(rawOf(t).category_id) === F.c);
  if (F.p !== 'all') list = list.filter(t => String(t.member_id ?? 'none') === F.p);
  if (F.q) { const q = norm(F.q); list = list.filter(t => norm(t.description + ' ' + (t.notes || '') + ' ' + catName(t.category_id)).includes(q)); }
  const nPend = list.filter(isPending).length;
  if (F.pend) list = list.filter(isPending);
  const nF = (F.k !== 'all') + (F.m !== 'all') + (F.c !== 'all') + (F.p !== 'all') + (!!F.q);
  const inc = sum(list.filter(t => t.kind === 'income'), t => t.amount), exp = sum(list.filter(t => t.kind === 'expense'), t => t.amount);
  const shown = list.slice(0, F.n);
  const catOpts = (kind, sel) => archSel(sel) + catsOf(kind).map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('') + `<option value="" ${catById(sel) ? '' : 'selected'}>Sense categoria</option>`;
  const memOpts = sel => '<option value="">Comunes</option>' + S.members.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  let lastDate = '';
  const mvFieldsHTML = `      <label>Tipus<select id="mvK"><option value="all">Tots</option><option value="expense" ${F.k === 'expense' ? 'selected' : ''}>Despeses</option><option value="income" ${F.k === 'income' ? 'selected' : ''}>Ingressos</option></select></label>
      <label>Categoria<select id="mvC"><option value="all">Totes</option>${[['expense', 'Despeses'], ['income', 'Ingressos']].filter(([k]) => F.k === 'all' || F.k === k).map(([k, n]) => `<optgroup label="${n}">${catsOf(k).map(c => `<option value="${c.id}" ${String(c.id) === F.c ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}${archOpts(F.k === 'all' ? ['expense', 'income'] : F.k, F.c)}<option value="none" ${F.c === 'none' ? 'selected' : ''}>Sense categoria</option></select></label>
      <label>Persona<select id="mvP"><option value="all">Totes</option>${S.members.map(m => `<option value="${m.id}" ${String(m.id) === F.p ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}<option value="none" ${F.p === 'none' ? 'selected' : ''}>Comunes</option></select></label>
      <label>Descripció<input type="search" id="mvQ" placeholder="p. ex. Mercadona" value="${esc(F.q)}"></label>
`;
  const quickOf = t => {
    const used = {}; S.tx.forEach(x => { const r = rawOf(x); if (r.kind === rawOf(t).kind && catById(r.category_id)) used[r.category_id] = (used[r.category_id] || 0) + 1; });
    return catsOf(rawOf(t).kind).filter(c => !c.return_member_id).sort((a, b) => (used[b.id] || 0) - (used[a.id] || 0)).slice(0, 6);
  };
  const deskTable = () => `<div class="table-wrap"><table class="mvtable"><thead><tr><th>#</th><th>Data</th><th>Descripció</th><th>Categoria</th><th>Persona</th><th>Fix</th><th class="r">Import</th></tr></thead><tbody>
    ${shown.map((t, i) => { const pend = isPending(t), r = rawOf(t);
      return `<tr class="mvt ${pend ? 'pending' : ''}" data-id="${t.id}">
        <td><span class="mv-n">${i + 1}</span></td><td class="muted num">${fmtDate(t.date)}</td>
        <td><button class="mv-t" data-full="${t.id}">${esc(t.description) || esc(catName(t.category_id))}</button>${t.ret ? ' <span class="tag">retorn</span>' : ''}</td>
        <td><select data-f="category_id" aria-label="Categoria">${catOpts(r.kind, r.category_id)}</select></td>
        <td><select data-f="member_id" aria-label="Persona">${memOpts(r.member_id)}</select></td>
        <td><input type="checkbox" data-f="is_fixed" aria-label="Fix" ${t.is_fixed ? 'checked' : ''}></td>
        <td class="r mv-amt ${amtPos(t) ? 'pos' : ''}">${amtTxt(t)}</td></tr>
        ${pend ? `<tr class="mvq" data-id="${t.id}"><td></td><td colspan="6"><div class="mv-quick">${quickOf(t).map(c => `<button class="qcat" data-qcat="${c.id}"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</button>`).join('')}</div></td></tr>` : ''}`;
    }).join('')}</tbody></table></div>`;

  $('#view').innerHTML = `
  <div class="month-bar ${isDesk() ? 'desk' : ''}">
    <select id="mvM" aria-label="Mes"><option value="all">Tot l'any ${y}</option>${MONTHS.map((n, i) => `<option value="${i}" ${String(i) === String(F.m) ? 'selected' : ''}>${cap(n)}</option>`).join('')}</select>
    ${isDesk() ? `<div class="frow inline">${mvFieldsHTML}</div>${nF ? '<button class="btn ghost sm" id="mvClear">Treure els filtres</button>' : ''}` : `<button class="btn ${F.showF || nF ? 'on' : ''}" id="mvFBtn" aria-expanded="${!!F.showF}">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M4.5 8h7M7 12h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span class="flbl">Filtres</span>${nF ? ' · ' + nF : ''}</button>`}
  </div>
  ${isDesk() ? '' : `<div class="card filters ${F.showF ? '' : 'hidden'}">
    <div class="frow">${mvFieldsHTML}</div>
    ${nF ? '<div><button class="btn ghost sm" id="mvClear">Treure els filtres</button></div>' : ''}
  </div>`}
  ${nPend || F.pend ? `<button class="pend-bar ${F.pend ? 'on' : ''}" id="mvPend">${F.pend ? 'Veure tots els moviments' : `<b>${nPend}</b> ${nPend === 1 ? 'moviment' : 'moviments'} sense categoria · Posar-los`}</button>` : ''}
  <div class="ichips three" style="margin-bottom:12px">${chipHTML('Moviments', String(list.length))}${chipHTML('Ingressos', fmt0(inc), '', 'green')}${chipHTML('Despeses', fmt0(exp), '', 'red')}</div>
  <div class="card mv-card">
    ${shown.length && isDesk() ? deskTable() : shown.length ? shown.map((t, i) => {
      const head = t.date !== lastDate ? `<div class="mv-date">${fmtDate(t.date)}</div>` : ''; lastDate = t.date;
      const isInc = t.kind === 'income', open = F.open === t.id, who = memById(t.member_id)?.name;
      const pend = isPending(t);
      const used = {}; S.tx.forEach(x => { const r = rawOf(x); if (r.kind === rawOf(t).kind && catById(r.category_id)) used[r.category_id] = (used[r.category_id] || 0) + 1; });
      const quick = catsOf(rawOf(t).kind).filter(c => !c.return_member_id).sort((a, b) => (used[b.id] || 0) - (used[a.id] || 0)).slice(0, 6);
      return `${head}<div class="mv ${open ? 'open' : ''} ${pend ? 'pending' : ''}" data-id="${t.id}">
        <button class="mv-row" data-tog="${t.id}" aria-expanded="${open}">
          <span class="mv-n">${i + 1}</span>
          <span class="mv-body"><span class="mv-t">${esc(t.description) || esc(catName(t.category_id))}</span>
            <span class="mv-s">${pend ? '<span class="pend-tag">Sense categoria</span>' : esc(catName(t.category_id))}${who ? ' · ' + esc(who) : ''}${t.is_fixed ? ' · fix' : ''}</span></span>
          <span class="mv-amt ${amtPos(t) ? 'pos' : ''}">${amtTxt(t)}</span>
        </button>
        ${open && pend ? `<div class="mv-quick">${quick.map(c => `<button class="qcat" data-qcat="${c.id}"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</button>`).join('')}</div>` : ''}
        ${open ? `<div class="mv-edit">
          <label>Categoria<select data-f="category_id">${catOpts(rawOf(t).kind, rawOf(t).category_id)}</select></label>
          <label>Persona<select data-f="member_id">${memOpts(rawOf(t).member_id)}</select></label>
          <label class="mv-fix"><input type="checkbox" data-f="is_fixed" ${t.is_fixed ? 'checked' : ''}> Fix</label>
          <button class="btn sm" data-full="${t.id}">Editar tot</button>
        </div>` : ''}</div>`;
    }).join('') : '<div class="empty">No hi ha moviments amb aquests filtres.</div>'}
    ${list.length > F.n ? `<div class="actions" style="justify-content:center;margin-top:12px"><button class="btn" id="mvMore">Veure'n més (${list.length - F.n})</button></div>` : ''}
  </div>`;

  const upd = () => { F.n = 80; F.open = null; route(); };
  $('#mvM').onchange = e => { F.m = e.target.value; upd(); };
  if ($('#mvFBtn')) $('#mvFBtn').onclick = () => { F.showF = !F.showF; route(); };
  $('#mvK').onchange = e => { F.k = e.target.value; if (F.c !== 'all' && F.c !== 'none' && catById(Number(F.c))?.kind !== F.k && F.k !== 'all') F.c = 'all'; upd(); };
  $('#mvC').onchange = e => { F.c = e.target.value; F.n = 80; F.open = null; upd(); };
  $('#mvP').onchange = e => { F.p = e.target.value; upd(); };
  if ($('#mvClear')) $('#mvClear').onclick = () => { F.k = 'all'; F.c = 'all'; F.p = 'all'; F.q = ''; F.m = 'all'; upd(); };
  let qt; $('#mvQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { F.q = e.target.value; upd(); setTimeout(() => { const i = $('#mvQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
  if ($('#mvPend')) $('#mvPend').onclick = () => { F.pend = !F.pend; F.n = 80; F.open = null; route(); };
  if ($('#mvMore')) $('#mvMore').onclick = () => { F.n += 80; const y0 = scrollY; route(); scrollTo(0, y0); };
  $$('[data-tog]').forEach(b => b.onclick = () => { const id = Number(b.dataset.tog); F.open = F.open === id ? null : id; const y0 = scrollY; route(); scrollTo(0, y0); });
  $$('[data-full]').forEach(b => b.onclick = () => openTx(S.tx.find(t => t.id == b.dataset.full)));
  $$('.mv.open, .mvt, .mvq').forEach(row => {
    const t = rawOf(S.tx.find(x => x.id == row.dataset.id));
    const save = async (f, v) => {
      const { error } = await sb.from('transactions').update({ [f]: v }).eq('id', t.id);
      if (error) { fail(error); route(); return; }
      t[f] = v; S.tx[S.tx.findIndex(x => x.id === t.id)] = derive(t);
      const learned = f === 'category_id' ? await learnCategory(t, v) : '';
      toast(learned ? 'Après: ' + learned : 'Desat');
      if (f === 'category_id' && F.pend) F.open = null;
      const y0 = scrollY; route(); scrollTo(0, y0);
    };
    $$('[data-f]', row).forEach(inp => inp.addEventListener('change', () => {
      const f = inp.dataset.f;
      save(f, f === 'is_fixed' ? inp.checked : (inp.value ? Number(inp.value) : null));
    }));
    $$('[data-qcat]', row).forEach(b => b.onclick = () => save('category_id', Number(b.dataset.qcat)));
  });
}

/* ---------- TRANSACTION DIALOG ---------- */
let editing = null, dKind = 'expense';
const txYear = () => yearOfDate($('#txDate').value);
function setKind(k) {
  dKind = k;
  $$('#txKind button').forEach(b => b.classList.toggle('on', b.dataset.k === k)); $('#txForm').dataset.kind = k;
  const cur = $('#txCat').value, curC = catById(Number(cur)), y = txYear();
  $('#txCat').innerHTML = catsOf(k, y).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('') + '<option value="">Sense categoria</option>';
  if ([...$('#txCat').options].some(o => o.value === cur)) $('#txCat').value = cur;
  else { const m = curC && curC.kind === k && sameIn(curC, y); if (m) $('#txCat').value = m.id; }
  $('#txMemberLbl').textContent = k === 'income' ? 'Qui ho aporta' : 'Qui ho ha pagat';
  syncTripRow();
}
function fillTripSel(v) { $('#txTrip').innerHTML = '<option value="">Cap viatge</option>' + tripOpts(v ?? '') + '<option value="__new">+ Nou viatge…</option>'; $('#txTrip').value = v ?? ''; }
// el camp Viatge surt quan la categoria és de viatges (o si el moviment ja en té un)
function syncTripRow() {
  const v = $('#txTrip').value;
  $('#txTripRow').classList.toggle('hidden', !(dKind === 'expense' && (isTripCat(Number($('#txCat').value)) || (v && v !== '__new'))));
}
function openTx(t, kind) {
  t = rawOf(t);
  editing = t || null;
  $('#txTitle').textContent = t ? 'Editar moviment' : 'Nou moviment';
  $('#txDate').value = t ? t.date : todayISO();
  setKind(t ? t.kind : (kind || (current() === 'ingressos' ? 'income' : 'expense')));
  $('#txMember').innerHTML = '<option value="">Comunes (dels dos)</option>' + S.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  $('#txDate').value = t ? t.date : todayISO();
  $('#txAmount').value = t ? String(t.amount).replace('.', ',') : '';
  $('#txDesc').value = t?.description || '';
  $('#txNotes').value = t?.notes || '';
  if (t) $('#txCat').insertAdjacentHTML('afterbegin', archSel(t.category_id, txYear()));
  $('#txCat').value = t ? (t.category_id ?? '') : (catsOf(dKind, txYear())[0]?.id ?? '');
  $('#txMember').value = t ? (t.member_id ?? '') : (dKind === 'income' && S.me ? S.me.id : '');
  $('#txFixed').checked = t ? t.is_fixed : !!catById(Number($('#txCat').value))?.is_fixed;
  fillTripSel(t?.trip_id ?? ''); syncTripRow();
  $('#txDelete').classList.toggle('hidden', !t);
  $('#txDialog').showModal(); lockBg(true);
  if (!t) $('#txAmount').focus();
}
$$('#txKind button').forEach(b => b.onclick = () => { setKind(b.dataset.k); if (!editing) { $('#txCat').value = catsOf(dKind, txYear())[0]?.id ?? ''; $('#txFixed').checked = !!catById(Number($('#txCat').value))?.is_fixed; } });
$('#txDate').addEventListener('change', () => setKind(dKind));
$('#txCat').onchange = () => { if (!editing) $('#txFixed').checked = !!catById(Number($('#txCat').value))?.is_fixed; syncTripRow(); };
$('#txTrip').onchange = async () => {
  if ($('#txTrip').value !== '__new') return;
  const name = (prompt('Nom del viatge (p. ex. Roma)') || '').trim();
  if (!name) { $('#txTrip').value = ''; return; }
  const { data, error } = await sb.from('trips').insert({ name, color: G_COLORS[S.trips.length % G_COLORS.length] }).select().single();
  if (error) { $('#txTrip').value = ''; return fail(error); }
  await reloadTrips().catch(fail); fillTripSel(data.id); toast('Viatge creat');
};
$('#txCancel').onclick = () => $('#txDialog').close();
$('#txDialog').addEventListener('close', () => lockBg(false));
$('#homeBtn').onclick = () => { S.year = new Date().getFullYear(); fillYears(); if (current() === 'resum') route(); else location.hash = '#/resum'; scrollTo({ top: 0 }); };
$('#addBtn').onclick = () => current() === 'objectius' ? popGoalEdit(null) : current() === 'viatges' ? popTripEdit(null) : openTx(null, current() === 'ingressos' ? 'income' : 'expense');
$('#txForm').addEventListener('submit', async e => {
  e.preventDefault();
  const amount = Math.abs(parseNum($('#txAmount').value));
  if (!amount) { toast('Import no vàlid'); return; }
  const row = {
    date: $('#txDate').value, amount, kind: dKind,
    category_id: $('#txCat').value ? Number($('#txCat').value) : null,
    member_id: $('#txMember').value ? Number($('#txMember').value) : null,
    description: $('#txDesc').value.trim(), notes: $('#txNotes').value.trim() || null, is_fixed: $('#txFixed').checked,
    trip_id: !$('#txTripRow').classList.contains('hidden') && /^\d+$/.test($('#txTrip').value) ? Number($('#txTrip').value) : null,
  };
  const catChanged = editing && editing.category_id !== row.category_id;
  const q = editing ? sb.from('transactions').update(row).eq('id', editing.id).select().single() : sb.from('transactions').insert(row).select().single();
  const { data, error } = await q;
  if (error) return fail(error);
  const dv = derive(data);
  if (editing) S.tx[S.tx.findIndex(t => t.id === editing.id)] = dv; else S.tx.push(dv);
  if (catChanged) { const l = await learnCategory(data, row.category_id); if (l) setTimeout(() => toast('Après: ' + l), 1200); }
  S.tx.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  $('#txDialog').close(); toast(editing ? 'Moviment actualitzat' : 'Moviment afegit'); fillYears(); route();
});
$('#txDelete').onclick = async () => {
  if (!editing || !confirm('Esborrar aquest moviment?')) return;
  const { error } = await sb.from('transactions').delete().eq('id', editing.id);
  if (error) return fail(error);
  S.tx = S.tx.filter(t => t.id !== editing.id);
  $('#txDialog').close(); toast('Moviment esborrat'); route();
};

/* ---------- IMPORT ---------- */
let IMP = null;
// la regla apunta a una categoria; si és d'un altre any, fa servir la del mateix nom de l'any del moviment
function matchRule(desc, kind, y = S.year) {
  const d = norm(desc);
  const list = [...S.rules].sort((a, b) => norm(b.pattern).length - norm(a.pattern).length || inSet(catById(b.category_id), y) - inSet(catById(a.category_id), y));
  for (const r of list) {
    if (!r.pattern || !d.includes(norm(r.pattern))) continue;
    const c = catById(r.category_id); if (!c || (kind && c.kind !== kind)) continue;
    const m = c.archived && inSet(c, y) ? null : sameIn(c, y);
    if (m && !m.archived) return { ...r, category_id: m.id };
  }
  return null;
}
function guessCols(header) {
  const h = header.map(x => norm(x).replace(/\s+/g, ' ').trim());
  const find = (...keys) => h.findIndex(x => keys.some(k => x.includes(k)));
  let date = h.findIndex(x => /FECHA|DATA/.test(x) && /OPER/.test(x));
  if (date < 0) date = find('FECHA', 'DATA', 'DATE', 'F.');
  const amount = find('IMPORTE', 'IMPORT', 'CANTIDAD', 'AMOUNT');
  const desc = find('CONCEPTO', 'CONCEPTE', 'DESCRIPCION', 'DESCRIPCIO', 'DETALLE', 'MOVIMIENTO');
  let desc2 = h.findIndex((x, i) => i !== desc && /DESCRIPCION|DESCRIPCIO|DETALLE|OBSERV|INFORMACION|REFERENCIA|BENEFICIARIO|ORDENANTE/.test(x));
  const saldo = find('SALDO', 'BALANCE');
  return { date, amount, desc, desc2, saldo };
}
function parseDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : null; }
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) { let y = Number(m[3]); if (y < 100) y += 2000; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}
function viewImport() {
  $('#view').innerHTML = `
  <button class="backlink" id="impBack">‹ Configuració</button>
  <div class="page-head"><h2>Importar extracte</h2></div>
  <div class="card" style="margin-bottom:16px">
    <h3>Com descarregar-lo d'Ibercaja</h3>
    <ol class="muted" style="margin:0;padding-left:20px;font-size:14px">
      <li>Entra a la Banca Digital d'Ibercaja (web) i ves a la compte comuna.</li>
      <li>Consulta els <em>Movimientos</em> i tria el rang de dates (p. ex. des de l'1/1/2026).</li>
      <li>Clica <em>Descargar / Exportar</em> en format Excel i puja aquí el fitxer.</li>
    </ol>
    <p class="muted" style="font-size:13px;margin:12px 0 0">Pots importar el mateix fitxer més d'un cop. Els moviments repetits no es dupliquen.</p>
  </div>
  <label class="drop" id="drop"><input type="file" id="file" accept=".xls,.xlsx,.csv,.txt" hidden>
    <div><strong>Clica o arrossega el fitxer aquí</strong></div><div style="font-size:13px">.xls, .xlsx o .csv</div></label>
  <div id="impArea"></div>`;
  const drop = $('#drop');
  $('#impBack').onclick = () => { location.hash = '#/config'; };
  $('#file').onchange = e => e.target.files[0] && readFile(e.target.files[0]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]); };
}
async function readFile(file) {
  try {
    let wb;
    if (/\.(csv|txt)$/i.test(file.name)) {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
      wb = XLSX.read(text, { type: 'string', raw: true });
    } else wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }).filter(r => r.some(c => String(c).trim() !== ''));
    let hi = rows.findIndex(r => { const g = guessCols(r); return g.date >= 0 && g.amount >= 0; });
    if (hi < 0) hi = 0;
    IMP = { name: file.name, header: rows[hi].map(String), data: rows.slice(hi + 1), map: guessCols(rows[hi]) };
    renderMapping();
  } catch (e) { fail(e); }
}
function renderMapping() {
  const { header, map } = IMP;
  const opts = (sel, optional) => (optional ? '<option value="-1">— cap —</option>' : '') + header.map((h, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(h || 'Columna ' + (i + 1))}</option>`).join('');
  $('#impArea').innerHTML = `
  <div class="card" style="margin-top:16px"><h3>1. Columnes del fitxer <small>${esc(IMP.name)}</small></h3>
    <div class="map-grid">
      <label>Data<select data-k="date">${opts(map.date)}</select></label>
      <label>Import<select data-k="amount">${opts(map.amount)}</select></label>
      <label>Concepte<select data-k="desc">${opts(map.desc, true)}</select></label>
      <label>Concepte 2 (opcional)<select data-k="desc2">${opts(map.desc2, true)}</select></label>
      <label>Saldo (opcional)<select data-k="saldo">${opts(map.saldo, true)}</select></label>
    </div></div>
  <div id="impPrev"></div>`;
  $$('#impArea [data-k]').forEach(s => s.onchange = () => { IMP.map[s.dataset.k] = Number(s.value); buildPreview(); });
  buildPreview();
}
function buildPreview() {
  const { map, data } = IMP;
  const existing = new Set(S.tx.map(t => t.import_hash).filter(Boolean));
  const seen = new Map();
  const defInc = S.cats.find(c => c.kind === 'income' && c.name === 'Aportació');
  const defIncOther = S.cats.find(c => c.kind === 'income' && c.name === 'Altres ingressos');
  const defExp = S.cats.find(c => c.kind === 'expense' && c.name === 'Altres despeses');
  IMP.rows = [];
  for (const r of data) {
    const date = parseDate(r[map.date]); const a = parseNum(r[map.amount]);
    if (!date || !isFinite(a) || a === 0) continue;
    const desc = [map.desc >= 0 ? r[map.desc] : '', map.desc2 >= 0 && map.desc2 !== map.desc ? r[map.desc2] : ''].map(x => String(x).trim()).filter(Boolean).join(' · ');
    const saldo = map.saldo >= 0 ? parseNum(r[map.saldo]) : NaN;
    const base = `${date}|${a.toFixed(2)}|${norm(desc)}|${isFinite(saldo) ? saldo.toFixed(2) : ''}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const hash = base + '|' + n;
    const kind = a < 0 ? 'expense' : 'income';
    const rule = matchRule(desc, kind, yearOfDate(date));
    let cat = rule && catById(rule.category_id)?.kind === kind ? rule.category_id : null;
    const member = rule?.member_id ?? null;
    if (!cat && kind === 'income' && member) cat = sameIn(defInc, yearOfDate(date))?.id;
    IMP.rows.push({ date, amount: Math.abs(a), signedAmt: a, kind, description: desc, saldo: isFinite(saldo) ? saldo : null, hash,
      category_id: cat ?? null, member_id: member, dup: existing.has(hash), include: !existing.has(hash) });
  }
  const rows = IMP.rows, nNew = rows.filter(r => !r.dup).length;
  // opening balance suggestion
  let opening = null;
  if (rows.length && rows.some(r => r.saldo != null)) {
    let desc = rows.length > 1 && rows[0].date > rows[rows.length - 1].date;
    const [r0, r1] = rows;
    if (r1 && r0.saldo != null && r1.saldo != null && r0.date === rows[rows.length - 1].date) {
      if (Math.abs(r0.saldo - r0.signedAmt - r1.saldo) < 0.01) desc = true;
      else if (Math.abs(r1.saldo - r1.signedAmt - r0.saldo) < 0.01) desc = false;
    }
    const first = desc ? rows[rows.length - 1] : rows[0];
    if (first.saldo != null) opening = { date: first.date, value: Math.round((first.saldo - first.signedAmt) * 100) / 100 };
  }
  IMP.opening = opening;
  const optCats = (kind, sel, y) => archSel(sel, y) + catsOf(kind, y).map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('') + `<option value="" ${sel == null ? 'selected' : ''}>Sense categoria</option>`;
  const optMem = sel => '<option value="">—</option>' + S.members.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  $('#impPrev').innerHTML = `
  <div class="card" style="margin-top:16px"><h3>2. Revisa i classifica ${rows.length - nNew ? `<small>${rows.length - nNew} ja importats</small>` : ''}</h3>
    <p class="muted" style="font-size:13px;margin:-4px 0 12px">Revisa la categoria de cada moviment i, als ingressos, qui l'ha aportat. Les <a href="#/config">regles</a> les omplen soles.</p>
    ${opening ? `<label class="check" style="margin-bottom:12px"><input type="checkbox" id="setOpen" ${Number(S.settings.opening_balance) === 0 ? 'checked' : ''}> Fixar el saldo inicial a <strong>&nbsp;${fmt(opening.value)}&nbsp;</strong> el ${fmtDate(opening.date)}</label>` : ''}
    <div class="table-wrap imp-table" style="max-height:520px;overflow:auto"><table><thead><tr><th><input type="checkbox" id="allChk" checked></th><th>Data</th><th>Concepte</th><th class="r">Import</th><th>Categoria</th><th>Persona</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${r.dup ? 'dup' : ''}"><td><input type="checkbox" data-i="${i}" class="inc" ${r.include ? 'checked' : ''} ${r.dup ? 'disabled' : ''}></td>
      <td class="num">${fmtDate(r.date)}</td><td class="desc" title="${esc(r.description)}">${esc(r.description)}${r.dup ? ' <span class="tag">ja importat</span>' : ''}</td>
      <td class="r ${r.kind === 'income' ? 'pos' : ''}">${r.kind === 'income' ? '+' : '−'}${fmt(r.amount)}</td>
      <td><select data-i="${i}" class="ic">${optCats(r.kind, r.category_id, yearOfDate(r.date))}</select></td>
      <td><select data-i="${i}" class="im">${optMem(r.member_id)}</select></td></tr>`).join('')}
    </tbody></table></div>
    <div class="actions" style="margin-top:14px"><span class="sp"></span><button class="btn primary" id="doImp" ${nNew ? '' : 'disabled'}>Importar ${nNew} moviments</button></div>
  </div>`;
  const cnt = () => { const n = rows.filter(r => r.include && !r.dup).length; $('#doImp').textContent = `Importar ${n} moviments`; $('#doImp').disabled = !n; };
  $$('.inc').forEach(c => c.onchange = () => { rows[c.dataset.i].include = c.checked; cnt(); });
  $('#allChk').onchange = e => { $$('.inc:not(:disabled)').forEach(c => { c.checked = e.target.checked; rows[c.dataset.i].include = c.checked; }); cnt(); };
  $$('.ic').forEach(s => s.onchange = () => rows[s.dataset.i].category_id = s.value ? Number(s.value) : null);
  $$('.im').forEach(s => s.onchange = () => rows[s.dataset.i].member_id = s.value ? Number(s.value) : null);
  $('#doImp').onclick = doImport;
}
async function doImport() {
  const btn = $('#doImp'); btn.disabled = true; btn.textContent = 'Important…';
  const sel = IMP.rows.filter(r => r.include && !r.dup).map(r => ({
    date: r.date, amount: r.amount, kind: r.kind, description: r.description, category_id: r.category_id, member_id: r.member_id,
    is_fixed: r.kind === 'expense' && !!catById(r.category_id)?.is_fixed, source: 'import', bank_balance: r.saldo, import_hash: r.hash,
  }));
  try {
    for (let i = 0; i < sel.length; i += 500) {
      const { error } = await sb.from('transactions').upsert(sel.slice(i, i + 500), { onConflict: 'import_hash', ignoreDuplicates: true });
      if (error) throw error;
    }
    if (IMP.opening && $('#setOpen')?.checked) {
      const { error } = await sb.from('settings').update({ opening_balance: IMP.opening.value, opening_date: IMP.opening.date }).eq('id', 1);
      if (error) throw error;
    }
    await loadAll();
    const ys = sel.map(r => Number(r.date.slice(0, 4)));
    if (ys.length && !ys.includes(S.year)) { S.year = Math.max(...ys); fillYears(); }
    toast(`${sel.length} moviments importats`);
    IMP = null; location.hash = '#/resum';
  } catch (e) { btn.disabled = false; btn.textContent = 'Tornar-ho a provar'; fail(e); }
}

/* ---------- CONFIG ---------- */
function budgetSplitHTML() {
  const cs = catsOf('expense').filter(c => Number(c.budget) > 0).sort((a, b) => b.budget - a.budget), tot = sum(cs, c => c.budget);
  if (!tot) return '<div class="bsplit"><div class="muted" style="font-size:13px">Encara no hi ha pressupostos. Escriu-los a cada categoria.</div></div>';
  return `<div class="bsplit"><div class="bsplit-h"><span>Pressupost total</span><strong>${fmt0(tot)} al mes</strong></div>
    <div class="stack">${cs.map(c => `<span style="width:${c.budget / tot * 100}%;background:${c.color}"></span>`).join('')}</div>
    <div class="bsplit-l">${cs.map(c => `<span><span class="dot" style="background:${c.color}"></span>${esc(c.name)} <b>${pct(c.budget / tot)}</b></span>`).join('')}</div></div>`;
}
function catEditorHTML(kind) {
  return `${kind === 'expense' ? budgetSplitHTML() : ''}${kind === 'expense' ? '<p class="muted" style="font-size:13px;margin:0 0 12px">Color · nom · pressupost mensual · fixa. "Fixa" marca per defecte les despeses noves d\'aquesta categoria com a fixes.</p>' : ''}
  <div>${catsOf(kind).map(c => `
    <div class="cfg-row ${kind === 'income' ? 'inc' : ''}" data-cat="${c.id}">
      <input type="color" value="${c.color}" data-f="color" aria-label="Color de ${esc(c.name)}">
      <input value="${esc(c.name)}" data-f="name" aria-label="Nom">
      ${kind === 'expense' ? `<input type="text" inputmode="decimal" placeholder="Pressupost/mes" value="${c.budget ?? ''}" data-f="budget" aria-label="Pressupost mensual de ${esc(c.name)}">
      <label class="fx"><input type="checkbox" data-f="is_fixed" ${c.is_fixed ? 'checked' : ''}> fixa</label>` : ''}
      <span class="cbtns"><button class="btn ghost sm" data-arch="${c.id}" title="Arxivar: deixar de fer-la servir. Els moviments antics la conserven." aria-label="Arxivar ${esc(c.name)}"><span class="al">Arxivar</span><svg class="ai" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5h12v3H2zM3 6.5v6.5h10V6.5M6.5 9h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg></button><button class="btn ghost sm danger" data-del="${c.id}" aria-label="Esborrar ${esc(c.name)}">✕</button></span>
    </div>`).join('')}</div>
  <div class="form-inline" style="margin-top:16px"><label>Nova categoria<input id="newCat" placeholder="Nom"></label><button class="btn" id="addCat">Afegir</button></div>
  ${catsArch(kind).length ? `<details class="carch"><summary>Arxivades (${catsArch(kind).length})</summary><p class="muted s13">Ja no surten per triar ni al pressupost, però els moviments antics les conserven i surten als informes dels anys que es van fer servir.</p>${catsArch(kind).map(c => { const n = S.tx.filter(t => rawOf(t).category_id === c.id).length; return `<div class="carow"><span class="pill"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span><span class="muted s13">${n} moviments</span><button class="btn ghost sm" data-unarch="${c.id}">Recuperar</button></div>`; }).join('')}</details>` : ''}`;
}
function bindCatEditor(root, kind, redraw) {
  $$('[data-cat]', root).forEach(row => {
    const id = Number(row.dataset.cat);
    $$('[data-f]', row).forEach(inp => inp.addEventListener('change', async () => {
      const f = inp.dataset.f; let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (f === 'budget') { v = inp.value.trim() ? Math.abs(parseNum(inp.value)) : null; if (v !== null && !isFinite(v)) return toast('Pressupost no vàlid'); }
      if (f === 'name' && !String(v).trim()) return;
      const { error } = await sb.from('categories').update({ [f]: v }).eq('id', id);
      if (error) return fail(error);
      Object.assign(catById(id), { [f]: v }); toast('Desat');
      if ((f === 'budget' || f === 'color') && $('.bsplit', root)) $('.bsplit', root).outerHTML = budgetSplitHTML();
    }));
  });
  $$('[data-arch], [data-unarch]', root).forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.arch || b.dataset.unarch), arch = !!b.dataset.arch;
    if (arch && !confirm(`Arxivar "${catName(id)}"?\nJa no sortirà per triar, però els moviments que ja la tenen la conserven.`)) return;
    const { error } = await sb.from('categories').update({ archived: arch }).eq('id', id);
    if (error) return fail(error);
    catById(id).archived = arch; toast(arch ? 'Categoria arxivada' : 'Categoria recuperada'); redraw();
  });
  $$('[data-del]', root).forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.del), n = S.tx.filter(t => t.category_id === id).length;
    if (!confirm(`Esborrar la categoria "${catName(id)}"?${n ? `\n${n} moviments quedaran "Sense categoria".` : ''}`)) return;
    const { error } = await sb.from('categories').delete().eq('id', id);
    if (error) return fail(error);
    S.cats = S.cats.filter(c => c.id !== id); S.tx.forEach(t => { if (t.category_id === id) t.category_id = null; }); S.rules = S.rules.filter(r => r.category_id !== id);
    redraw();
  });
  const add = async () => {
    const name = $('#newCat', root).value.trim(); if (!name) return;
    const palette = ['#60a5fa', '#34d399', '#f59e0b', '#f472b6', '#a78bfa', '#fb7185', '#22d3ee', '#facc15'];
    const { data, error } = await sb.from('categories').insert({ name, kind, color: palette[catsOf(kind).length % 8], sort: 100 + catsOf(kind).length, year: setOf(S.year) }).select().single();
    if (error) return fail(error);
    S.cats.push(data); redraw(); toast('Categoria afegida');
  };
  $('#addCat', root).onclick = add;
  $('#newCat', root).onkeydown = e => { if (e.key === 'Enter') add(); };
}
function rulesEditorHTML() {
  return `<div class="form-inline" style="margin-bottom:12px">
      <label>El concepte conté<input id="rPat" placeholder="p. ex. MERCADONA"></label>
      <label>Categoria<select id="rCat">${['expense', 'income'].map(k => `<optgroup label="${k === 'expense' ? 'Despeses' : 'Ingressos'}">${catsOf(k).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <label>Persona<select id="rMem"><option value="">—</option>${S.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label>
      <button class="btn" id="addRule">Afegir</button></div>
    <p class="muted" style="font-size:13px;margin:0 0 12px">Per a les aportacions, crea una regla amb el nom que surt a la transferència de cadascú i tria Aportació i la persona.</p>
    <div class="rules-bar">
      <div class="seg" id="rView">${[['cat', 'Per categoria'], ['new', 'Per data']].map(([k, n]) => `<button data-v="${k}" class="${(S.ruleView || 'cat') === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <input type="search" id="rQ" placeholder="Cercar regla" aria-label="Cercar regla">
    </div>
    <div id="rList">${rulesListHTML()}</div>
    <div class="actions" style="margin-top:16px"><span class="sp"></span><button class="btn sm" id="reapply">Tornar a aplicar les regles als moviments importats</button></div>`;
}
function ruleRowHTML(r, withCat = true) {
  const d = r.created_at ? fmtDate(r.created_at.slice(0, 10)) : '';
  if (S.ruleEdit === r.id) {
    return `<div class="rule-edit" data-q="${esc(norm(r.pattern + ' ' + catName(r.category_id)))}" data-rid="${r.id}">
      <label>El concepte conté<input data-re="pattern" value="${esc(r.pattern)}"></label>
      <div class="grid2">
        <label>Categoria<select data-re="category_id">${['expense', 'income'].map(k => `<optgroup label="${k === 'expense' ? 'Despeses' : 'Ingressos'}">${catsOf(k).map(c => `<option value="${c.id}" ${c.id === r.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label>Persona<select data-re="member_id"><option value="">—</option>${S.members.map(m => `<option value="${m.id}" ${m.id === r.member_id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      </div>
      <div class="actions"><button class="btn ghost sm danger" data-delrule="${r.id}">Esborrar</button><span class="sp"></span>
        <button class="btn sm" data-recancel>Cancel·lar</button><button class="btn primary sm" data-resave="${r.id}">Desar</button></div>
    </div>`;
  }
  return `<div class="rule-row" data-q="${esc(norm(r.pattern + ' ' + catName(r.category_id)))}">
    <button class="rule-open" data-reopen="${r.id}" aria-label="Editar la regla ${esc(r.pattern)}"><code>${esc(r.pattern)}</code></button>
    ${withCat ? `<span class="pill"><span class="dot" style="background:${catColor(r.category_id)}"></span>${esc(catName(r.category_id))}</span>` : `<span class="muted rm">${d}</span>`}
    <span class="muted rm">${esc(memById(r.member_id)?.name || '')}</span>
    <button class="btn ghost sm" data-reopen="${r.id}" aria-label="Editar la regla ${esc(r.pattern)}"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></button></div>`;
}
function rulesListHTML() {
  if (!S.rules.length) return '<div class="empty">Sense regles</div>';
  if ((S.ruleView || 'cat') === 'new') {
    const rows = [...S.rules].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || b.id - a.id);
    return rows.map(r => ruleRowHTML(r)).join('');
  }
  const groups = new Map();
  S.rules.forEach(r => { const k = catById(r.category_id) ? r.category_id : 0; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const order = [...S.cats].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'expense' ? -1 : 1) || inSet(b) - inSet(a) || (b.year || 0) - (a.year || 0) || a.sort - b.sort).map(c => c.id).filter(id => groups.has(id)).concat(groups.has(0) ? [0] : []);
  return order.map(id => {
    const list = groups.get(id).sort((a, b) => a.pattern.localeCompare(b.pattern));
    return `<details class="rgroup" data-g="${id}" ${list.some(r => r.id === S.ruleEdit) ? 'open' : ''}><summary><span class="pill"><span class="dot" style="background:${id ? catColor(id) : '#94a3b8'}"></span>${esc(id ? catLabel(id) : 'Sense categoria')}</span><span class="muted">${list.length}</span></summary>
      ${list.map(r => ruleRowHTML(r, false)).join('')}</details>`;
  }).join('');
}
function bindRulesEditor(root, redraw) {
  $$('#rView button', root).forEach(b => b.onclick = () => { S.ruleView = b.dataset.v; S.ruleEdit = null; redraw(); });
  const keepScroll = () => { const y0 = $('#popBody').scrollTop; redraw(); $('#popBody').scrollTop = y0; };
  $$('[data-reopen]', root).forEach(b => b.onclick = () => { S.ruleEdit = Number(b.dataset.reopen); keepScroll(); });
  $$('[data-recancel]', root).forEach(b => b.onclick = () => { S.ruleEdit = null; keepScroll(); });
  $$('[data-resave]', root).forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.resave), box = b.closest('.rule-edit');
    const upd = { pattern: $('[data-re=pattern]', box).value.trim(), category_id: Number($('[data-re=category_id]', box).value), member_id: $('[data-re=member_id]', box).value ? Number($('[data-re=member_id]', box).value) : null };
    if (!upd.pattern) return toast('Escriu el text a buscar');
    const { error } = await sb.from('rules').update(upd).eq('id', id);
    if (error) return fail(error);
    Object.assign(S.rules.find(r => r.id === id), upd); S.ruleEdit = null; toast('Regla desada'); keepScroll();
  });
  $('#addRule', root).onclick = async () => {
    const pattern = $('#rPat', root).value.trim(); if (!pattern) return toast('Escriu el text a buscar');
    const { data, error } = await sb.from('rules').insert({ pattern, category_id: Number($('#rCat', root).value), member_id: $('#rMem', root).value ? Number($('#rMem', root).value) : null }).select().single();
    if (error) return fail(error);
    S.rules.push(data); redraw(); toast('Regla afegida');
  };
  $('#rQ', root).oninput = e => {
    const q = norm(e.target.value);
    $$('.rule-row', root).forEach(r => r.classList.toggle('hidden', !!q && !r.dataset.q.includes(q)));
    $$('.rgroup', root).forEach(g => { const any = $$('.rule-row:not(.hidden)', g).length; g.classList.toggle('hidden', !!q && !any); if (q) g.open = !!any; });
  };
  $$('[data-delrule]', root).forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.delrule);
    const { error } = await sb.from('rules').delete().eq('id', id);
    if (error) return fail(error);
    S.rules = S.rules.filter(r => r.id !== id); redraw();
  });
  $('#reapply', root).onclick = async () => {
    const changes = [];
    S.tx.map(rawOf).filter(t => t.source === 'import').forEach(t => {
      const r = matchRule(t.description, t.kind, yearOfDate(t.date)); if (!r) return;
      const upd = {};
      if (catById(r.category_id)?.kind === t.kind && r.category_id !== t.category_id) upd.category_id = r.category_id;
      if (r.member_id && r.member_id !== t.member_id) upd.member_id = r.member_id;
      if (Object.keys(upd).length) changes.push([t, upd]);
    });
    if (!changes.length) return toast('No hi ha res a canviar');
    if (!confirm(`S'actualitzaran ${changes.length} moviments importats. Continuar?`)) return;
    for (const [t, upd] of changes) {
      const { error } = await sb.from('transactions').update(upd).eq('id', t.id);
      if (error) return fail(error);
      Object.assign(t, upd); S.tx[S.tx.findIndex(x => x.id === t.id)] = derive(t);
    }
    toast(`${changes.length} moviments actualitzats`);
  };
}
function chipsHTML(list) {
  return `<div class="chiplist">${list.map(c => `<span class="pill"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span>`).join('')}</div>`;
}

function viewConfig() {
  const eC = catsOf('expense'), iC = catsOf('income'), totB = sum(eC, c => c.budget);
  $('#view').innerHTML = `
  <div class="page-head"><h2>Configuració</h2></div>
  <div class="grid cols2e">
    <div class="card"><h3>Importar extracte del banc</h3>
      <p class="muted s13" style="margin:-8px 0 12px">Pugeu l'Excel d'Ibercaja i s'hi afegiran els moviments nous. Els repetits no es dupliquen.</p>
      <div class="actions"><button class="btn primary" id="goImport">Importar moviments</button></div></div>
    <div class="card"><h3>Informe mensual en PDF</h3>
      <p class="muted s13" style="margin:-8px 0 12px">El resum d'un mes en una pàgina: xifres, categories i pressupost, qui ha pagat què, objectius i les despeses més grans.</p>
      <div class="pdfrow"><label>Mes<select id="pdfM">${(() => { const now = ymOf(new Date()), from = Math.min(now, ymIso(S.settings.opening_date)), o = [];
        for (let ym = now; ym >= from; ym--) o.push(`<option value="${ym}" ${ym === now - 1 || (now === from && ym === now) ? 'selected' : ''}>${cap(MONTHS[ym % 12])} ${Math.floor(ym / 12)}</option>`); return o.join(''); })()}</select></label>
      <button class="btn primary" id="pdfX">Descarregar PDF</button></div></div>
  </div>
  <div class="grid cols2e">
    <div class="grid" style="gap:16px;align-content:start">
      <div class="card ycard"><h3>Categories de ${S.year} <small>${setName(S.year)}</small></h3>
        <p class="muted s13" style="margin:-8px 0 12px">${ownSet(S.year) ? `Des de l'1 de gener de ${S.year} fas servir aquestes categories. Els anys anteriors conserven les seves.` : `El ${S.year} fa servir les categories que tens ${setOf(S.year) < S.year ? `des del ${setOf(S.year)}` : 'des del principi'}. Pots fer-ne de noves només per a aquest any i els següents.`}</p>
        <div class="actions">${!ownSet(S.year) ? `<button class="btn ${S.year === new Date().getFullYear() && !ownSet(S.year + 1) ? '' : 'primary'}" id="ySetNew">Fer categories noves per a ${S.year}</button>` : ''}
          ${S.year === new Date().getFullYear() && !ownSet(S.year + 1) ? `<button class="btn primary" id="ySetNext">Preparar les de ${S.year + 1}</button>` : ''}
          ${ownSet(S.year) && S.year > setYears()[0] ? `<button class="btn ghost sm danger" id="ySetDel">Tornar a les d'abans</button>` : ''}</div></div>
      <div class="card"><h3>Categories de despesa <small>${eC.length}</small></h3>
        ${totB ? `<p class="muted" style="font-size:13px;margin:-8px 0 12px">Pressupost total: ${fmt0(totB)} al mes</p>` : ''}
        ${chipsHTML(eC)}<div class="actions" style="margin-top:16px"><button class="btn" data-open="catE">Editar categories de despesa</button></div></div>
      <div class="card"><h3>Categories d'ingrés <small>${iC.length}</small></h3>
        ${chipsHTML(iC)}<div class="actions" style="margin-top:16px"><button class="btn" data-open="catI">Editar categories d'ingrés</button></div></div>
      <div class="card"><h3>Regles d'importació <small>${S.rules.length}</small></h3>
        <p class="muted" style="font-size:13px;margin:-8px 0 12px">Si el concepte d'un moviment importat conté un text, li posen la categoria i la persona.</p>
        <div class="actions"><button class="btn" data-open="rules">Gestionar les regles</button></div></div>
    </div>
    <div class="grid" style="gap:16px;align-content:start">
      <div class="card"><h3>Persones i usuaris <small>nom · usuari per entrar</small></h3>${S.members.map(m => `
        <div class="cfg-row mem" data-mem="${m.id}">
          <input type="color" value="${m.color || '#60a5fa'}" data-f="color" aria-label="Color de ${esc(m.name)}">
          <label class="ml">Nom<input value="${esc(m.name)}" data-f="name" aria-label="Nom" title="Nom que surt a la web"></label>
          <label class="ml">Usuari<input value="${esc(m.username || '')}" data-f="username" aria-label="Usuari per entrar" autocapitalize="none"></label>
          <button class="btn sm" data-pw="${m.id}">Contrasenya</button></div>`).join('')}
        <p class="muted" style="font-size:13px;margin:12px 0 0">L'usuari per entrar no pot tenir espais. Majúscules i minúscules compten igual.</p></div>
      <div class="card"><h3>Saldo inicial</h3>
        <div class="oneline opbal"><label>Saldo (€)<input id="opBal" inputmode="decimal" value="${String(S.settings.opening_balance).replace('.', ',')}"></label><label>Data<input type="date" id="opDate" value="${S.settings.opening_date}"></label><button class="btn" id="saveOp">Desar</button></div>
        <p class="muted" style="font-size:13px;margin:8px 0 0">Saldo abans del primer moviment.</p></div>
      ${installEvt ? '<div class="card"><h3>App al mòbil</h3><button class="btn primary" id="installX">Instal·lar l\'app</button></div>' : ''}
      <div class="card"><h3>Còpia de seguretat</h3><button class="btn" id="exportX">Descarregar Excel</button></div>
    </div>
  </div>`;

  // pop-ups
  const opens = {
    catE: () => openPop({ title: 'Categories de despesa', sub: setName(S.year), render: () => catEditorHTML('expense'), after: (r, d) => bindCatEditor(r, 'expense', d), onClose: route, wide: false }),
    catI: () => openPop({ title: "Categories d'ingrés", sub: setName(S.year), render: () => catEditorHTML('income'), after: (r, d) => bindCatEditor(r, 'income', d), onClose: route, wide: false }),
    rules: () => openPop({ title: "Regles d'importació", render: rulesEditorHTML, after: bindRulesEditor, onClose: route }),
  };
  $$('[data-open]').forEach(b => b.onclick = opens[b.dataset.open]);
  if ($('#ySetNew')) $('#ySetNew').onclick = () => popNewYear(S.year);
  if ($('#ySetNext')) $('#ySetNext').onclick = () => popNewYear(S.year + 1);
  if ($('#ySetDel')) $('#ySetDel').onclick = () => dropYearSet(S.year).catch(fail);
  // members
  $$('[data-mem]').forEach(row => {
    const id = Number(row.dataset.mem);
    $$('[data-f]', row).forEach(inp => inp.addEventListener('change', async () => {
      const f = inp.dataset.f; let v = inp.value.trim(); if (!v) return;
      if (f === 'username') {
        if (!/^[A-Za-z0-9._-]{3,30}$/.test(v)) { inp.value = memById(id).username; return toast('Usuari: només lletres, números, punt o guió, sense espais (3-30)'); }
        if (!confirm(`Canviar l'usuari per entrar a "${v}"? La contrasenya no canvia.`)) { inp.value = memById(id).username; return; }
        const { error } = await sb.rpc('set_username', { p_member: id, p_username: v });
        if (error) { inp.value = memById(id).username; return fail(error); }
        memById(id).username = v; inp.value = v; return toast('Usuari canviat a ' + v);
      }
      const { error } = await sb.from('members').update({ [f]: v }).eq('id', id);
      if (error) return fail(error);
      memById(id)[f] = v; toast('Desat');
    }));
  });
  // opening
  $('#saveOp').onclick = async () => {
    const v = parseNum($('#opBal').value || '0'); if (!isFinite(v)) return toast('Saldo no vàlid');
    const row = { opening_balance: v, opening_date: $('#opDate').value };
    const { error } = await sb.from('settings').update(row).eq('id', 1);
    if (error) return fail(error);
    Object.assign(S.settings, row); fillYears(); toast('Saldo inicial desat');
  };
  // password (per persona)
  $$('[data-pw]').forEach(b => b.onclick = async () => {
    const m = memById(Number(b.dataset.pw));
    const a = prompt(`Nova contrasenya per a ${m.name} (usuari: ${m.username}). Mínim 8 caràcters:`); if (a == null) return;
    if (a.length < 8) return toast('Mínim 8 caràcters');
    if (prompt('Repeteix la contrasenya:') !== a) return toast('Les contrasenyes no coincideixen');
    const { error } = await sb.rpc('set_member_password', { p_member: m.id, p_password: a });
    if (error) return fail(error);
    toast('Contrasenya canviada per a ' + m.name);
  });
  if ($('#installX')) $('#installX').onclick = installApp;
  // export
  $('#goImport').onclick = () => { location.hash = '#/importar'; };
  loadJsPDF().catch(() => {});
  $('#pdfX').onclick = async () => {
    const b = $('#pdfX'), ym = Number($('#pdfM').value); b.disabled = true; b.textContent = 'Preparant…';
    try { await downloadMonthPDF(Math.floor(ym / 12), ym % 12); } catch (e) { fail(e); }
    b.disabled = false; b.textContent = 'Descarregar PDF';
  };
  $('#exportX').onclick = () => {
    const rows = S.tx.map(rawOf).sort((a, b) => a.date.localeCompare(b.date)).map(t => ({
      Data: t.date, Tipus: t.kind === 'income' ? 'Ingrés' : 'Despesa', Import: t.kind === 'income' ? t.amount : -t.amount,
      Categoria: catName(t.category_id), Persona: memById(t.member_id)?.name || '', Descripció: t.description, Fixa: t.is_fixed ? 'Sí' : '', Notes: t.notes || '',
    }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Moviments');
    XLSX.writeFile(wb, `compte-comuna-${todayISO()}.xlsx`);
  };
}

/* ---------- app instal·lable (PWA) ---------- */
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e)));
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (current() === 'config') route(); });
window.addEventListener('appinstalled', () => { installEvt = null; toast('App instal·lada'); if (current() === 'config') route(); });
async function installApp() {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice;
  installEvt = null; route();
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showLogin(); });
boot();
})();

// Pressupost per categoria: només una categoria oberta alhora
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.open || !d.classList.contains('bd-row')) return;
  d.closest('.pop-body')?.querySelectorAll('details.bd-row[open]').forEach(o => { if (o !== d) o.open = false; });
}, true);
