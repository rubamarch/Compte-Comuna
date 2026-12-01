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
  members: [], cats: [], rules: [], settings: { opening_balance: 0, opening_date: '2026-01-01' }, tx: [],
  year: new Date().getFullYear(), month: new Date().getMonth(),
  f: { despeses: { m: 'all', c: 'all', p: 'all', q: '' }, ingressos: { m: 'all', c: 'all', p: 'all', q: '' } },
};
const catById = id => S.cats.find(c => c.id === id);
const memById = id => S.members.find(m => m.id === id);
const catName = id => catById(id)?.name || 'Sense categoria';
const catColor = id => catById(id)?.color || '#999999';
const catsOf = kind => S.cats.filter(c => c.kind === kind && !c.archived).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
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

/* ---------- data ---------- */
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
    S.tx.push(...data.map(t => ({ ...t, amount: Number(t.amount) })));
    if (data.length < 1000) break;
  }
  S.me = S.members.find(x => x.user_id === S.user?.id) || null;
  fillYears();
}

function fillYears() {
  const years = new Set([new Date().getFullYear(), Number(S.settings.opening_date.slice(0, 4))]);
  S.tx.forEach(t => years.add(Number(t.date.slice(0, 4))));
  const sel = $('#yearSel');
  sel.innerHTML = [...years].sort((a, b) => b - a).map(y => `<option ${y === S.year ? 'selected' : ''}>${y}</option>`).join('');
}

/* ---------- auth ---------- */
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) await enter(session.user); else showLogin();
}
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#lUser').focus(); }
async function enter(user) {
  S.user = user;
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#view').innerHTML = '<div class="empty">Carregant…</div>';
  try { await loadAll(); } catch (e) { fail(e); }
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
$('#yearSel').addEventListener('change', e => { S.year = Number(e.target.value); if (S.month > 11) S.month = 0; route(); });

/* ---------- charts ---------- */
let charts = [];
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function destroyCharts() { charts.forEach(c => c.destroy()); charts = []; }
function chart(canvasId, cfg) {
  const el = document.getElementById(canvasId); if (!el) return;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css('--text-2');
  Chart.defaults.borderColor = css('--grid');
  const c = new Chart(el, cfg); charts.push(c); return c;
}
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
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tip },
      scales: { x: moneyAxis, y: catAxis } },
  });
}

function catListHTML(rows) {
  if (!rows.length) return '<div class="empty">Sense despeses en aquest període.</div>';
  const max = Math.max(...rows.map(r => r.v));
  return `<div class="clist">${rows.map(r => `<div class="citem"><span class="ic" style="background:${r.color}">${esc(r.name.charAt(0).toUpperCase())}</span>
    <div class="body"><div class="row"><span>${esc(r.name)}</span><span class="num">${fmt(r.v)}</span></div>
    <div class="bar"><span style="width:${r.v / max * 100}%;background:${r.color}"></span></div></div></div>`).join('')}</div>`;
}
function moveListHTML(list, limit = 0) {
  if (!list.length) return '<div class="empty">Encara no hi ha moviments.</div>';
  const rows = limit ? list.slice(0, limit) : list;
  return `<div class="mlist">${rows.map(t => {
    const inc = t.kind === 'income', who = memById(t.member_id)?.name;
    return `<div class="mitem" data-tx="${t.id}" role="button" tabindex="0"><span class="ic round" style="color:${inc ? 'var(--good)' : 'var(--text)'}">${inc ? '+' : '−'}</span>
    <div class="body"><div class="t">${esc(t.description) || esc(catName(t.category_id))} ${t.is_fixed ? '<span class="tag">fix</span>' : ''}</div>
    <div class="s">${esc(catName(t.category_id))}${who ? ' · ' + esc(who) : ''} · ${fmtDate(t.date)}</div></div>
    <div class="amt" style="color:${inc ? 'var(--good)' : 'var(--text)'}">${inc ? '+' : '−'}${fmt(t.amount)}</div></div>`;
  }).join('')}</div>${limit && list.length > limit ? `<p class="muted" style="margin:10px 0 0;font-size:13px">Mostrant ${limit} de ${list.length}</p>` : ''}`;
}

/* ---------- router ---------- */
const routes = { resum: viewResum, despeses: () => viewList('expense'), ingressos: () => viewList('income'), importar: viewImport, config: viewConfig };
function current() { return (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'resum'; }
function route() {
  if (!S.user) return;
  if (current() === 'mes') { S.f.despeses.m = String(S.month); location.replace('#/despeses'); return; }
  const r = routes[current()] ? current() : 'resum';
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === r));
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
    <td class="r ${t.kind === 'income' ? 'pos' : ''}">${t.kind === 'income' ? '+' : '−'}${fmt(t.amount)}</td></tr>`).join('')}
  </tbody></table></div>${limit && list.length > limit ? `<p class="muted" style="margin:10px 0 0;font-size:13px">Mostrant ${limit} de ${list.length}</p>` : ''}`;
}
function bindTxClicks(root = $('#view')) {
  $$('[data-tx]', root).forEach(tr => { const go = () => openTx(S.tx.find(t => t.id == tr.dataset.tx)); tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
}

/* ---------- RESUM ---------- */
function viewResum() {
  const y = S.year, yt = yearTx(y);
  const inc = sum(yt.filter(t => t.kind === 'income'), t => t.amount);
  const exp = sum(yt.filter(t => t.kind === 'expense'), t => t.amount);
  const sav = inc - exp;
  const isCur = y === new Date().getFullYear();
  const balDate = isCur ? todayISO() : `${y}-12-31`;
  const bal = balanceAt(balDate);
  const { inc: mi, exp: me } = monthlyIncExp(y);
  const nm = Math.max(monthsElapsed(y), 1);
  const contrib = S.members.map(m => ({ m, v: sum(yt.filter(t => t.kind === 'income' && t.member_id === m.id), t => t.amount) }));
  const totC = sum(contrib, c => c.v);

  const cm = new Date().getMonth();
  const monthExp = isCur ? sum(monthTx(y, cm).filter(t => t.kind === 'expense'), t => t.amount) : 0;
  const totBudget = sum(catsOf('expense'), c => c.budget);
  $('#view').innerHTML = `
  <div class="hero-row">
    <section class="hero">
      <div class="top-l"><span>${isCur ? 'Saldo de la compte' : 'Saldo a 31/12/' + y}</span><small>Compte comuna</small></div>
      <div><div class="big ${bal < 0 ? 'neg' : ''}">${fmt(bal)}</div>
        <div class="big-sub">${sav >= 0 ? '+' : '−'}${fmt0(Math.abs(sav))} d'estalvi el ${y}</div></div>
      <div class="chips">${contrib.map(c => `<span class="chip">${esc(c.m.name)} ${totC ? pct(c.v / totC) : '—'}</span>`).join('')}</div>
    </section>
    <div class="kpi-grid">
      <div class="card kpi"><div class="lbl">Ingressos ${y}</div><div class="val" style="color:var(--income)">${fmt0(inc)}</div><div class="sub">${fmt0(inc / nm)}/mes</div></div>
      <div class="card kpi"><div class="lbl">Despeses ${y}</div><div class="val" style="color:var(--expense)">${fmt0(exp)}</div><div class="sub">${fmt0(exp / nm)}/mes</div></div>
      ${isCur
        ? `<div class="card kpi"><div class="lbl" style="text-transform:capitalize">${MONTHS[cm]}</div><div class="val">${monthExp ? '−' : ''}${fmt0(monthExp)}</div><div class="sub">${totBudget ? pct(monthExp / totBudget) + ' del pressupost' : 'despeses del mes'}</div></div>`
        : `<div class="card kpi"><div class="lbl">Estalvi ${y}</div><div class="val">${fmt0(sav)}</div><div class="sub">ingressos − despeses</div></div>`}
      <div class="card kpi"><div class="lbl">Taxa d'estalvi</div><div class="val" style="color:var(--good)">${inc ? pct(sav / inc) : '—'}</div><div class="sub">de cada 100 € entrats</div></div>
    </div>
  </div>
  <div class="grid cols2">
    <div class="card"><h3>Flux mensual ${legendHTML([['Ingressos', css('--income')], ['Despeses', css('--expense')]]).replace('class="legend"', 'class="legend" style="margin:0;font-weight:500"')}</h3><div class="chart-box"><canvas id="cMonths"></canvas></div></div>
    <div class="card"><h3>On van els diners <small>${y}</small></h3>${catListHTML(byCategory(yt.filter(t => t.kind === 'expense'), 7))}</div>
  </div>
  <div class="grid cols2">
    <div class="card"><h3>Evolució del saldo <small>a final de mes</small></h3><div class="chart-box sm"><canvas id="cBal"></canvas></div></div>
    <div class="card"><h3>Aportacions per persona <small>${y}</small></h3>
      <div class="clist">${contrib.map(c => `<div class="citem"><span class="ic" style="background:${c.m.color}">${esc(c.m.name.charAt(0).toUpperCase())}</span><div class="body"><div class="row"><span>${esc(c.m.name)}</span><span class="num">${fmt(c.v)} <span class="muted">· ${totC ? pct(c.v / totC) : '—'}</span></span></div>
      <div class="bar"><span style="width:${totC ? c.v / totC * 100 : 0}%;background:${c.m.color}"></span></div></div></div>`).join('')}</div>
      ${contrib.length === 2 && totC ? `<p class="muted" style="font-size:13px;margin:14px 0 0">Diferència: ${fmt(Math.abs(contrib[0].v - contrib[1].v))} ${contrib[0].v !== contrib[1].v ? 'més de ' + esc((contrib[0].v > contrib[1].v ? contrib[0] : contrib[1]).m.name) : ''}</p>` : ''}
    </div>
  </div>
  <div class="grid cols2">
    <div class="card"><h3>Estalvi per mes ${legendHTML([['Estalvi', css('--good')], ['Pèrdua', css('--bad')]]).replace('class="legend"', 'class="legend" style="margin:0;font-weight:500"')}</h3><div class="chart-box" style="height:400px"><canvas id="cSav"></canvas></div></div>
    <div class="card"><h3>Resum anual <small>clica un mes</small></h3><div class="table-wrap"><table style="font-size:13px">
      <thead><tr><th>Mes</th><th class="r">Ingressos</th><th class="r">Despeses</th><th class="r">Estalvi</th></tr></thead><tbody>
      ${MONTHS.map((n, i) => ({ n, i, a: mi[i], b: me[i] })).filter(r => r.a || r.b).map(r => `<tr class="click" data-gomonth="${r.i}"><td style="text-transform:capitalize">${r.n}</td><td class="r">${fmt0(r.a)}</td><td class="r">${fmt0(r.b)}</td><td class="r ${r.a - r.b < 0 ? 'neg' : 'pos'}">${fmt0(r.a - r.b)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Sense dades</td></tr>'}
      </tbody></table></div></div>
  </div>
  <div class="card"><h3>Últims moviments <a href="#/despeses" style="font-size:13px;font-weight:600">Veure totes les despeses →</a></h3>${moveListHTML(S.tx, 8)}</div>`;

  chart('cMonths', { type: 'bar', data: { labels: MSHORT, datasets: [barDs('Ingressos', mi, css('--income')), barDs('Despeses', me, css('--expense'))] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip }, scales: { y: moneyAxis, x: catAxis } } });
  const upto = isCur ? new Date().getMonth() + 1 : 12;
  const bals = MSHORT.map((_, m) => m < upto ? balanceAt(lastDay(y, m)) : null);
  chart('cBal', { type: 'line', data: { labels: MSHORT, datasets: [{ label: 'Saldo', data: bals, borderColor: css('--primary'), backgroundColor: css('--primary'), borderWidth: 2.5, pointRadius: 3, pointHoverRadius: 6, tension: .25 }] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip }, scales: { y: moneyAxis, x: catAxis } } });
  const upto2 = isCur ? new Date().getMonth() + 1 : 12;
  const savs = MSHORT.map((_, i) => i < upto2 ? Math.round((mi[i] - me[i]) * 100) / 100 : null);
  chart('cSav', { type: 'bar', data: { labels: MSHORT, datasets: [{ ...barDs('Estalvi', savs, savs.map(v => v < 0 ? css('--bad') : css('--good'))), maxBarThickness: 16 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tip }, scales: { y: moneyAxis, x: catAxis } } });
  $$('[data-gomonth]').forEach(tr => tr.onclick = () => { S.f.despeses.m = tr.dataset.gomonth; location.hash = '#/despeses'; });
  bindTxClicks();
}

/* ---------- DESPESES / INGRESSOS (any o mes) ---------- */
const mIdx = t => Number(t.date.slice(5, 7)) - 1;
const amt = t => t.amount;
function donutBlock(id, rows) {
  // rows: [{name, v, color}]
  if (!rows.length || !sum(rows, r => r.v)) return '<div class="empty">Sense dades en aquest període.</div>';
  const tot = sum(rows, r => r.v);
  return `<div class="donut-wrap"><div class="chart-box donut"><canvas id="${id}"></canvas><div class="donut-c"><span class="muted">Total</span><strong>${fmt0(tot)}</strong></div></div>
    <div class="dlegend">${rows.map(r => `<div><span class="dot" style="background:${r.color}"></span><span class="n">${esc(r.name)}</span><span class="num">${pct(r.v / tot)}</span></div>`).join('')}</div></div>`;
}
function donutChart(id, rows) {
  if (!document.getElementById(id)) return;
  chart(id, { type: 'doughnut', data: { labels: rows.map(r => r.name), datasets: [{ data: rows.map(r => r.v), backgroundColor: rows.map(r => r.color), borderColor: css('--surface'), borderWidth: 3, hoverOffset: 6 }] },
    options: { maintainAspectRatio: false, cutout: '70%', plugins: { legend: { display: false },
      tooltip: { ...tip, callbacks: { label: ctx => ` ${ctx.label}: ${fmt(ctx.parsed)} · ${pct(ctx.parsed / sum(ctx.dataset.data))}` } } } } });
}
function lineChart(id, labels, datasets, xTicks = 12) {
  chart(id, { type: 'line', data: { labels, datasets: datasets.map(d => ({ borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 5, tension: .25, backgroundColor: d.borderColor, spanGaps: false, ...d })) },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip },
      scales: { y: { ...moneyAxis, beginAtZero: true }, x: { ...catAxis, ticks: { maxTicksLimit: xTicks, autoSkip: true } } } } });
}
function cumulDaily(list, y, m, stopToday) {
  const days = new Date(y, m + 1, 0).getDate(), per = Array(days).fill(0);
  list.forEach(t => per[Number(t.date.slice(8, 10)) - 1] += t.amount);
  const now = new Date(), lastD = stopToday && y === now.getFullYear() && m === now.getMonth() ? now.getDate() : days;
  let acc = 0; return per.map((v, i) => { acc += v; return i < lastD ? Math.round(acc * 100) / 100 : null; });
}
function heatTableHTML(rowsIn) {
  const rows = rowsIn.filter(r => r.v.some(Boolean));
  if (!rows.length) return '<div class="empty">Sense dades.</div>';
  const max = Math.max(1, ...rows.flatMap(r => r.v));
  return `<div class="table-wrap"><table style="font-size:13px"><thead><tr><th>${rowsIn.label || 'Categoria'}</th>${MSHORT.map(n => `<th class="r">${n}</th>`).join('')}<th class="r">Total</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td><span class="pill"><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</span></td>
      ${r.v.map((v, i) => `<td class="r click" data-gom="${i}" style="${v ? `background:color-mix(in srgb, ${r.color} ${Math.round(8 + v / max * 42)}%, transparent)` : ''}">${v ? fmt0(v) : '<span class="muted">·</span>'}</td>`).join('')}
      <td class="r"><strong>${fmt0(sum(r.v))}</strong></td></tr>`).join('')}
    </tbody></table></div>`;
}

function viewList(kind) {
  const key = kind === 'expense' ? 'despeses' : 'ingressos';
  const F = S.f[key], y = S.year, isExp = kind === 'expense';
  const isMonth = F.m !== 'all', m = Number(F.m);
  const filt = l => {
    if (F.c !== 'all') l = l.filter(t => String(t.category_id ?? 'none') === F.c);
    if (F.p !== 'all') l = l.filter(t => String(t.member_id ?? 'none') === F.p);
    if (F.q) { const q = norm(F.q); l = l.filter(t => norm(t.description + ' ' + (t.notes || '')).includes(q)); }
    return l;
  };
  const ofKind = l => l.filter(t => t.kind === kind);
  const yearL = filt(ofKind(yearTx(y)));
  const list = isMonth ? yearL.filter(t => mIdx(t) === m) : yearL;
  const total = sum(list, amt);
  const pY = m === 0 ? y - 1 : y, pM = m === 0 ? 11 : m - 1;
  const prevL = isMonth ? filt(ofKind(monthTx(pY, pM))) : [];
  const prevTot = sum(prevL, amt);
  const fixed = sum(list.filter(t => t.is_fixed), amt);
  const nm = Math.max(monthsElapsed(y), 1);
  const periodLbl = isMonth ? MONTHS[m] + ' ' + y : String(y);
  const members = S.members.map(mm => ({ m: mm, v: sum(list.filter(t => t.member_id === mm.id), amt) }));
  const cats = byCategory(list, isExp ? 8 : 6);
  const accent = css(isExp ? '--expense' : '--income');

  // ---- KPIs
  let k = [];
  if (isMonth) {
    const d = total - prevTot;
    k.push(kpi('Total · ' + MONTHS[m], fmt(total), list.length + ' moviments'));
    k.push(kpi('Vs ' + MONTHS[pM], prevL.length ? `${d > 0 ? '▲' : d < 0 ? '▼' : ''} ${fmt(Math.abs(d))}` : '—', prevL.length ? `${MONTHS[pM]}: ${fmt(prevTot)}` : 'sense dades del mes anterior'));
    if (isExp) {
      const tb = sum(catsOf('expense'), c => c.budget);
      k.push(kpi('Pressupost', tb ? fmt(tb - total) : '—', tb ? (total > tb ? '⚠ passat de ' + fmt(total - tb) : 'queden de ' + fmt0(tb)) : '<a href="#/config">Definir pressupostos</a>', tb && total > tb ? 'neg' : ''));
      k.push(kpi('Fixes / variables', `${fmt0(fixed)} · ${fmt0(total - fixed)}`, total ? pct(fixed / total) + ' són fixes' : ''));
    } else members.slice(0, 2).forEach(c => k.push(kpi(esc(c.m.name), fmt(c.v), total ? pct(c.v / total) + ' del mes' : '')));
  } else {
    k.push(kpi('Total ' + y, fmt(total), list.length + ' moviments'));
    k.push(kpi('Mitjana mensual', fmt(total / nm), `sobre ${nm} ${nm === 1 ? 'mes' : 'mesos'}`));
    if (isExp) {
      k.push(kpi('Fixes', fmt(fixed), total ? pct(fixed / total) + ' del total' : ''));
      k.push(kpi('Variables', fmt(total - fixed), total ? pct((total - fixed) / total) + ' del total' : ''));
    } else members.slice(0, 2).forEach(c => k.push(kpi(esc(c.m.name), fmt(c.v), total ? pct(c.v / total) + ' del total' : '')));
  }

  // ---- body by mode
  let body = '';
  if (isMonth && isExp) {
    const spentBy = new Map(); list.forEach(t => spentBy.set(t.category_id, (spentBy.get(t.category_id) || 0) + t.amount));
    const bRows = catsOf('expense').filter(c => c.budget || spentBy.get(c.id)).map(c => ({ c, spent: spentBy.get(c.id) || 0, budget: Number(c.budget) || 0 }))
      .sort((a, b) => (b.budget ? b.spent / b.budget : -1) - (a.budget ? a.spent / a.budget : -1) || b.spent - a.spent);
    body = `
    <div class="grid cols2e">
      <div class="card"><h3>Pressupost per categoria <small>${MONTHS[m]}</small></h3>
        ${bRows.length ? `<div class="clist">${bRows.map(r => { const over = r.budget && r.spent > r.budget;
          return `<div class="citem"><span class="ic" style="background:${r.c.color}">${esc(r.c.name.charAt(0))}</span><div class="body">
          <div class="row"><span>${esc(r.c.name)}</span><span class="num ${over ? 'over' : ''}">${over ? '⚠ ' : ''}${fmt(r.spent)}${r.budget ? ` <span class="muted">/ ${fmt0(r.budget)}</span>` : ''}</span></div>
          <div class="bar"><span style="width:${r.budget ? Math.min(r.spent / r.budget, 1) * 100 : 100}%;background:${over ? css('--bad') : r.budget ? r.c.color : css('--surface-3')}"></span></div>
          ${over ? `<div class="over" style="font-size:12px;margin-top:4px">T'has passat ${fmt(r.spent - r.budget)}</div>` : r.budget ? `<div class="muted" style="font-size:12px;margin-top:4px">Queden ${fmt(r.budget - r.spent)}</div>` : ''}</div></div>`; }).join('')}</div>`
          : '<div class="empty">Sense despeses aquest mes.</div>'}</div>
      <div class="card"><h3>Despesa acumulada <small>dia a dia</small></h3>${legendHTML([[MONTHS[m], accent], [MONTHS[pM], css('--text-2')]])}<div class="chart-box"><canvas id="cDaily"></canvas></div></div>
    </div>
    <div class="grid cols2e">
      <div class="card"><h3>Per categoria</h3>${donutBlock('cPie', cats)}</div>
      <div class="card"><h3>Fixes vs variables</h3>${donutBlock('cFix', total ? [{ name: 'Fixes', v: fixed, color: css('--expense') }, { name: 'Variables', v: total - fixed, color: css('--variable') }] : [])}</div>
    </div>`;
  } else if (isMonth) {
    body = `
    <div class="grid cols2e">
      <div class="card"><h3>Aportacions del mes</h3><div class="clist">${members.map(c => `<div class="citem"><span class="ic" style="background:${c.m.color}">${esc(c.m.name.charAt(0).toUpperCase())}</span><div class="body"><div class="row"><span>${esc(c.m.name)}</span><span class="num">${fmt(c.v)}</span></div>
        <div class="bar"><span style="width:${total ? c.v / total * 100 : 0}%;background:${c.m.color}"></span></div></div></div>`).join('')}</div></div>
      <div class="card"><h3>Ingressos acumulats <small>dia a dia</small></h3>${legendHTML([[MONTHS[m], accent], [MONTHS[pM], css('--text-2')]])}<div class="chart-box"><canvas id="cDaily"></canvas></div></div>
    </div>
    <div class="grid cols2e"><div class="card"><h3>Per categoria</h3>${donutBlock('cPie', cats)}</div>
      <div class="card"><h3>Per persona</h3>${donutBlock('cFix', members.filter(c => c.v).map(c => ({ name: c.m.name, v: c.v, color: c.m.color })))}</div></div>`;
  } else if (isExp) {
    const top = byCategory(list, 50).filter(r => r.id !== 'altres').slice(0, 4);
    body = `
    <div class="grid cols2e">
      <div class="card"><h3>Per mes · fixes i variables</h3>${legendHTML([['Fixes', css('--expense')], ['Variables', css('--variable')]])}<div class="chart-box"><canvas id="cMon"></canvas></div></div>
      <div class="card"><h3>Repartiment <small>${y}</small></h3>${donutBlock('cPie', cats)}</div>
    </div>
    <div class="grid cols2e">
      <div class="card"><h3>Evolució de les categories principals</h3>${legendHTML(top.map(r => [r.name, r.color]))}<div class="chart-box"><canvas id="cTrend"></canvas></div></div>
      <div class="card"><h3>Per categoria <small>${y}</small></h3><div class="chart-box"><canvas id="cCat"></canvas></div></div>
    </div>
    <div class="card" style="margin-bottom:18px"><h3>Categoria × mes <small>clica un mes per veure'l</small></h3>${heatTableHTML(catsOf('expense').map(c => ({ name: c.name, color: c.color, v: MONTHS.map((_, i) => sum(list.filter(t => t.category_id === c.id && mIdx(t) === i), amt)) }))
      .concat([{ name: 'Sense categoria', color: '#64748b', v: MONTHS.map((_, i) => sum(list.filter(t => !catById(t.category_id) && mIdx(t) === i), amt)) }]))}</div>`;
    S._top = top;
  } else {
    body = `
    <div class="grid cols2e">
      <div class="card"><h3>Aportacions per mes</h3><div id="lg"></div><div class="chart-box"><canvas id="cMon"></canvas></div></div>
      <div class="card"><h3>Aportació acumulada <small>${y}</small></h3>${legendHTML(S.members.map(mm => [mm.name, mm.color]))}<div class="chart-box"><canvas id="cCum"></canvas></div></div>
    </div>
    <div class="grid cols2e">
      <div class="card"><h3>Per categoria <small>${y}</small></h3>${donutBlock('cPie', cats)}</div>
      <div class="card"><h3>Per persona <small>${y}</small></h3>${donutBlock('cFix', members.filter(c => c.v).map(c => ({ name: c.m.name, v: c.v, color: c.m.color })))}</div>
    </div>`;
  }

  $('#view').innerHTML = `
  <div class="page-head"><div><h2>${isExp ? 'Despeses' : 'Ingressos'}</h2><p class="muted">${isExp ? 'Tot el que surt de la compte comuna' : 'Aportacions i altres entrades'}</p></div>
    <div class="month-nav"><button class="btn" id="mPrev" aria-label="Mes anterior">‹</button>
      <select id="fM" aria-label="Període"><option value="all">Tot l'any ${y}</option>${MONTHS.map((n, i) => `<option value="${i}" ${String(i) === String(F.m) ? 'selected' : ''}>${n[0].toUpperCase() + n.slice(1)} ${y}</option>`).join('')}</select>
      <button class="btn" id="mNext" aria-label="Mes següent">›</button>
      <button class="btn primary" id="addHere">+ ${isExp ? 'Despesa' : 'Ingrés'}</button></div></div>
  <div class="filters">
    <select id="fC"><option value="all">Totes les categories</option>${catsOf(kind).map(c => `<option value="${c.id}" ${String(c.id) === F.c ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="none" ${F.c === 'none' ? 'selected' : ''}>Sense categoria</option></select>
    <select id="fP"><option value="all">Totes les persones</option>${S.members.map(mm => `<option value="${mm.id}" ${String(mm.id) === F.p ? 'selected' : ''}>${esc(mm.name)}</option>`).join('')}<option value="none" ${F.p === 'none' ? 'selected' : ''}>Sense persona</option></select>
    <input type="search" id="fQ" placeholder="Cercar descripció…" value="${esc(F.q)}">
  </div>
  <div class="grid kpis">${k.join('')}</div>
  ${body}
  <div class="card"><h3>Moviments <small>${periodLbl} · ${list.length} · ${fmt(total)}</small></h3>${moveListHTML(list, F.all ? 0 : 25)}
    ${list.length > 25 ? `<div class="actions" style="margin-top:10px;justify-content:center"><button class="btn" id="showAll">${F.all ? 'Mostrar-ne menys' : `Veure'ls tots (${list.length})`}</button></div>` : ''}</div>`;

  // ---- charts
  donutChart('cPie', cats);
  if (isMonth) {
    const cur = cumulDaily(list, y, m, true), prev = cumulDaily(prevL, pY, pM, false);
    const n = Math.max(cur.length, prev.length);
    lineChart('cDaily', Array.from({ length: n }, (_, i) => String(i + 1)), [
      { label: MONTHS[pM], data: prev, borderColor: css('--text-2'), borderDash: [5, 4], borderWidth: 2 },
      { label: MONTHS[m], data: cur, borderColor: accent }], 8);
    donutChart('cFix', isExp ? (total ? [{ name: 'Fixes', v: fixed, color: css('--expense') }, { name: 'Variables', v: total - fixed, color: css('--variable') }] : [])
      : members.filter(c => c.v).map(c => ({ name: c.m.name, v: c.v, color: c.m.color })));
  } else if (isExp) {
    const fx = Array(12).fill(0), vr = Array(12).fill(0);
    list.forEach(t => (t.is_fixed ? fx : vr)[mIdx(t)] += t.amount);
    chart('cMon', { type: 'bar', data: { labels: MSHORT, datasets: [{ ...barDs('Fixes', fx, css('--expense')), borderRadius: 0 }, { ...barDs('Variables', vr, css('--variable')), borderRadius: { topLeft: 99, topRight: 99 } }] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip },
        scales: { y: { ...moneyAxis, stacked: true }, x: { ...catAxis, stacked: true } } } });
    const upto = list.length ? Math.max(...list.map(mIdx)) + 1 : 0;
    lineChart('cTrend', MSHORT, (S._top || []).map(r => ({ label: r.name, borderColor: r.color, pointRadius: 3,
      data: MSHORT.map((_, i) => i < upto ? sum(list.filter(t => t.category_id === r.id && mIdx(t) === i), amt) : null) })));
    catBarChart('cCat', byCategory(list));
  } else {
    const ds = S.members.map(mm => barDs(mm.name, MSHORT.map((_, i) => sum(list.filter(t => t.member_id === mm.id && mIdx(t) === i), amt)), mm.color));
    const other = MSHORT.map((_, i) => sum(list.filter(t => !t.member_id && mIdx(t) === i), amt));
    if (other.some(v => v)) ds.push(barDs('Altres', other, '#64748b'));
    $('#lg').innerHTML = legendHTML(ds.map(d => [d.label, d.backgroundColor]));
    chart('cMon', { type: 'bar', data: { labels: MSHORT, datasets: ds },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip }, scales: { y: moneyAxis, x: catAxis } } });
    const upto = list.length ? Math.max(...list.map(mIdx)) + 1 : 0;
    donutChart('cFix', members.filter(c => c.v).map(c => ({ name: c.m.name, v: c.v, color: c.m.color })));
    lineChart('cCum', MSHORT, S.members.map(mm => { let acc = 0; return { label: mm.name, borderColor: mm.color, pointRadius: 3,
      data: MSHORT.map((_, i) => { acc += sum(list.filter(t => t.member_id === mm.id && mIdx(t) === i), amt); return i < upto ? acc : null; }) }; }));
  }

  // ---- events
  const goMonth = d => {
    let mm = F.m === 'all' ? (y === new Date().getFullYear() ? new Date().getMonth() : 11) : Number(F.m) + d, yy = S.year;
    if (mm < 0) { mm = 11; yy--; } else if (mm > 11) { mm = 0; yy++; }
    S.year = yy; F.m = String(mm); fillYears(); route();
  };
  $('#mPrev').onclick = () => goMonth(-1);
  $('#mNext').onclick = () => goMonth(1);
  $('#fM').onchange = e => { F.m = e.target.value; route(); };
  $('#fC').onchange = e => { F.c = e.target.value; route(); };
  $('#fP').onchange = e => { F.p = e.target.value; route(); };
  let qt; $('#fQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { F.q = e.target.value; route(); setTimeout(() => { const i = $('#fQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 350); };
  $('#addHere').onclick = () => openTx(null, kind);
  if ($('#showAll')) $('#showAll').onclick = () => { F.all = !F.all; route(); };
  $$('[data-gom]').forEach(td => td.onclick = () => { F.m = td.dataset.gom; route(); scrollTo({ top: 0, behavior: 'smooth' }); });
  bindTxClicks();
}

/* ---------- TRANSACTION DIALOG ---------- */
let editing = null, dKind = 'expense';
function setKind(k) {
  dKind = k;
  $$('#txKind button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  const cur = $('#txCat').value;
  $('#txCat').innerHTML = catsOf(k).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('') + '<option value="">Sense categoria</option>';
  if ([...$('#txCat').options].some(o => o.value === cur)) $('#txCat').value = cur;
  $('#txMemberLbl').textContent = k === 'income' ? 'Qui ho aporta' : 'Qui ho ha pagat (opcional)';
}
function openTx(t, kind) {
  editing = t || null;
  $('#txTitle').textContent = t ? 'Editar moviment' : 'Nou moviment';
  setKind(t ? t.kind : (kind || (current() === 'ingressos' ? 'income' : 'expense')));
  $('#txMember').innerHTML = '<option value="">—</option>' + S.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  $('#txDate').value = t ? t.date : todayISO();
  $('#txAmount').value = t ? String(t.amount).replace('.', ',') : '';
  $('#txDesc').value = t?.description || '';
  $('#txNotes').value = t?.notes || '';
  $('#txCat').value = t ? (t.category_id ?? '') : (catsOf(dKind)[0]?.id ?? '');
  $('#txMember').value = t ? (t.member_id ?? '') : (dKind === 'income' && S.me ? S.me.id : '');
  $('#txFixed').checked = t ? t.is_fixed : !!catById(Number($('#txCat').value))?.is_fixed;
  $('#txDelete').classList.toggle('hidden', !t);
  $('#txDialog').showModal();
  if (!t) $('#txAmount').focus();
}
$$('#txKind button').forEach(b => b.onclick = () => { setKind(b.dataset.k); if (!editing) { $('#txCat').value = catsOf(dKind)[0]?.id ?? ''; $('#txFixed').checked = !!catById(Number($('#txCat').value))?.is_fixed; } });
$('#txCat').onchange = () => { if (!editing) $('#txFixed').checked = !!catById(Number($('#txCat').value))?.is_fixed; };
$('#txCancel').onclick = () => $('#txDialog').close();
$('#addBtn').onclick = () => openTx(null);
$('#txForm').addEventListener('submit', async e => {
  e.preventDefault();
  const amount = Math.abs(parseNum($('#txAmount').value));
  if (!amount) { toast('Import no vàlid'); return; }
  const row = {
    date: $('#txDate').value, amount, kind: dKind,
    category_id: $('#txCat').value ? Number($('#txCat').value) : null,
    member_id: $('#txMember').value ? Number($('#txMember').value) : null,
    description: $('#txDesc').value.trim(), notes: $('#txNotes').value.trim() || null, is_fixed: $('#txFixed').checked,
  };
  const q = editing ? sb.from('transactions').update(row).eq('id', editing.id).select().single() : sb.from('transactions').insert(row).select().single();
  const { data, error } = await q;
  if (error) return fail(error);
  data.amount = Number(data.amount);
  if (editing) S.tx[S.tx.findIndex(t => t.id === editing.id)] = data; else S.tx.push(data);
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
function matchRule(desc, kind) {
  const d = norm(desc);
  return S.rules.find(r => r.pattern && d.includes(norm(r.pattern)) && (!kind || catById(r.category_id)?.kind === kind));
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
  <div class="page-head"><div><h2>Importar extracte</h2><p class="muted">Puja l'Excel o CSV de moviments d'Ibercaja (o d'un altre banc)</p></div></div>
  <div class="card" style="margin-bottom:16px">
    <h3>Com descarregar-lo d'Ibercaja</h3>
    <ol class="muted" style="margin:0;padding-left:20px;font-size:14px">
      <li>Entra a la Banca Digital d'Ibercaja (web) i ves a la compte comuna.</li>
      <li>Consulta els <em>Movimientos</em> i tria el rang de dates (p. ex. des de l'1/1/2026).</li>
      <li>Clica <em>Descargar / Exportar</em> en format Excel i puja aquí el fitxer.</li>
    </ol>
    <p class="muted" style="font-size:13px;margin:10px 0 0">Pots importar el mateix fitxer més d'un cop: els moviments repetits es detecten i no es dupliquen.</p>
  </div>
  <label class="drop" id="drop"><input type="file" id="file" accept=".xls,.xlsx,.csv,.txt" hidden>
    <div style="font-size:30px">⬆</div><div><strong>Clica o arrossega el fitxer aquí</strong></div><div style="font-size:13px">.xls, .xlsx o .csv</div></label>
  <div id="impArea"></div>`;
  const drop = $('#drop');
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
  <div class="card" style="margin-top:16px"><h3>1. Columnes del fitxer <small>${esc(IMP.name)} · ${IMP.data.length} files</small></h3>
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
    const rule = matchRule(desc, kind);
    let cat = rule && catById(rule.category_id)?.kind === kind ? rule.category_id : null;
    const member = rule?.member_id ?? null;
    if (!cat) cat = kind === 'income' ? (member ? defInc?.id : defIncOther?.id) : defExp?.id;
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
  const optCats = (kind, sel) => catsOf(kind).map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('') + `<option value="" ${sel == null ? 'selected' : ''}>Sense categoria</option>`;
  const optMem = sel => '<option value="">—</option>' + S.members.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  $('#impPrev').innerHTML = `
  <div class="card" style="margin-top:16px"><h3>2. Revisa i classifica <small>${rows.length} moviments · ${nNew} nous · ${rows.length - nNew} ja importats</small></h3>
    <p class="muted" style="font-size:13px;margin:-4px 0 12px">Les categories s'assignen automàticament amb les <a href="#/config">regles</a>. Pots canviar-les aquí abans d'importar. Per als ingressos, tria qui ha fet l'aportació.</p>
    ${opening ? `<label class="check" style="margin-bottom:12px"><input type="checkbox" id="setOpen" ${Number(S.settings.opening_balance) === 0 ? 'checked' : ''}> Fixar el saldo inicial a <strong>&nbsp;${fmt(opening.value)}&nbsp;</strong> el ${fmtDate(opening.date)} (calculat de l'extracte)</label>` : ''}
    <div class="table-wrap imp-table" style="max-height:520px;overflow:auto"><table><thead><tr><th><input type="checkbox" id="allChk" checked></th><th>Data</th><th>Concepte</th><th class="r">Import</th><th>Categoria</th><th>Persona</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${r.dup ? 'dup' : ''}"><td><input type="checkbox" data-i="${i}" class="inc" ${r.include ? 'checked' : ''} ${r.dup ? 'disabled' : ''}></td>
      <td class="num">${fmtDate(r.date)}</td><td class="desc" title="${esc(r.description)}">${esc(r.description)}${r.dup ? ' <span class="tag">ja importat</span>' : ''}</td>
      <td class="r ${r.kind === 'income' ? 'pos' : ''}">${r.kind === 'income' ? '+' : '−'}${fmt(r.amount)}</td>
      <td><select data-i="${i}" class="ic">${optCats(r.kind, r.category_id)}</select></td>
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
function viewConfig() {
  const catRows = kind => catsOf(kind).map(c => `
    <div class="cfg-row" data-cat="${c.id}">
      <input type="color" value="${c.color}" data-f="color" aria-label="Color">
      <input value="${esc(c.name)}" data-f="name" aria-label="Nom">
      ${kind === 'expense' ? `<input type="text" inputmode="decimal" placeholder="Pressupost/mes" value="${c.budget ?? ''}" data-f="budget" aria-label="Pressupost mensual">
      <label class="fx"><input type="checkbox" data-f="is_fixed" ${c.is_fixed ? 'checked' : ''}> fixa</label>` : '<span></span><span></span>'}
      <button class="btn ghost sm danger" data-del="${c.id}" title="Esborrar">✕</button>
    </div>`).join('');
  const ruleRows = S.rules.map(r => `
    <div class="rule-row"><span><code>${esc(r.pattern)}</code></span>
      <span class="pill"><span class="dot" style="background:${catColor(r.category_id)}"></span>${esc(catName(r.category_id))}</span>
      <span class="muted rm">${esc(memById(r.member_id)?.name || '')}</span>
      <button class="btn ghost sm danger" data-delrule="${r.id}">✕</button></div>`).join('');

  $('#view').innerHTML = `
  <div class="page-head"><div><h2>Configuració</h2><p class="muted">Categories, pressupostos, persones i regles</p></div></div>
  <div class="grid cols2e">
    <div class="card"><h3>Categories de despesa <small>color · nom · pressupost mensual · fixa</small></h3>
      <div id="catsE">${catRows('expense')}</div>
      <div class="form-inline" style="margin-top:12px"><label>Nova categoria<input id="newCatE" placeholder="Nom"></label><button class="btn" id="addCatE">Afegir</button></div>
      <p class="muted" style="font-size:13px;margin:12px 0 0">Els canvis es desen sols en sortir de cada camp. "Fixa" marca per defecte les despeses noves d'aquesta categoria com a fixes.</p>
    </div>
    <div class="grid" style="gap:16px;align-content:start">
      <div class="card"><h3>Categories d'ingrés</h3><div id="catsI">${catRows('income')}</div>
        <div class="form-inline" style="margin-top:12px"><label>Nova categoria<input id="newCatI" placeholder="Nom"></label><button class="btn" id="addCatI">Afegir</button></div></div>
      <div class="card"><h3>Persones i usuaris <small>nom · usuari per entrar</small></h3>${S.members.map(m => `
        <div class="cfg-row" style="grid-template-columns:48px minmax(0,1fr) minmax(0,1fr) auto" data-mem="${m.id}">
          <input type="color" value="${m.color || '#257de0'}" data-f="color" aria-label="Color">
          <input value="${esc(m.name)}" data-f="name" aria-label="Nom" title="Nom que surt a la web">
          <input value="${esc(m.username || '')}" data-f="username" aria-label="Usuari" title="Usuari per entrar" autocapitalize="none">
          <button class="btn sm" data-pw="${m.id}">Contrasenya</button></div>`).join('')}
        <p class="muted" style="font-size:13px;margin:10px 0 0">1a casella: el nom que surt a la web. 2a: l'usuari per entrar (sense espais; majúscules o minúscules és igual). El botó "Contrasenya" permet posar-ne una de nova a qualsevol dels dos.</p></div>
      <div class="card"><h3>Saldo inicial</h3>
        <div class="form-inline"><label>Saldo (€)<input id="opBal" inputmode="decimal" value="${String(S.settings.opening_balance).replace('.', ',')}"></label><label>A data de<input type="date" id="opDate" value="${S.settings.opening_date}"></label><button class="btn" id="saveOp">Desar</button></div>
        <p class="muted" style="font-size:13px;margin:10px 0 0">El saldo que tenia la compte el dia indicat, abans de cap moviment. S'omple sol si importes un extracte amb columna de saldo.</p></div>
    </div>
  </div>
  <div class="grid cols2e">
    <div class="card"><h3>Regles d'importació <small>si el concepte conté… → categoria</small></h3>
      <div class="form-inline" style="margin-bottom:12px">
        <label>El concepte conté<input id="rPat" placeholder="p. ex. MERCADONA o el nom de qui transfereix"></label>
        <label>Categoria<select id="rCat">${['expense', 'income'].map(k => `<optgroup label="${k === 'expense' ? 'Despeses' : 'Ingressos'}">${catsOf(k).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label>Persona<select id="rMem"><option value="">—</option>${S.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label>
        <button class="btn" id="addRule">Afegir</button></div>
      <p class="muted" style="font-size:13px;margin:0 0 10px">Consell: crea una regla amb el nom que surt a les transferències de cadascú (p. ex. "TRANSF. DE JUAN") → Aportació + persona.</p>
      <div style="max-height:360px;overflow:auto">${ruleRows || '<div class="empty">Sense regles</div>'}</div>
      <div class="actions" style="margin-top:10px"><span class="sp"></span><button class="btn sm" id="reapply">Tornar a aplicar regles als moviments importats</button></div>
    </div>
    <div class="grid" style="gap:16px;align-content:start">
      <div class="card"><h3>Còpia de seguretat</h3><p class="muted" style="font-size:13px;margin:-4px 0 10px">Descarrega tots els moviments en un fitxer Excel.</p><button class="btn" id="exportX">Descarregar Excel</button></div>
    </div>
  </div>`;

  // categories
  $$('[data-cat]').forEach(row => {
    const id = Number(row.dataset.cat);
    $$('[data-f]', row).forEach(inp => inp.addEventListener('change', async () => {
      const f = inp.dataset.f; let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (f === 'budget') { v = inp.value.trim() ? Math.abs(parseNum(inp.value)) : null; if (v !== null && !isFinite(v)) return toast('Pressupost no vàlid'); }
      if (f === 'name' && !String(v).trim()) return;
      const { error } = await sb.from('categories').update({ [f]: v }).eq('id', id);
      if (error) return fail(error);
      Object.assign(catById(id), { [f]: v }); toast('Desat');
    }));
  });
  $$('[data-del]').forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.del), n = S.tx.filter(t => t.category_id === id).length;
    if (!confirm(`Esborrar la categoria "${catName(id)}"?${n ? `\n${n} moviments quedaran "Sense categoria".` : ''}`)) return;
    const { error } = await sb.from('categories').delete().eq('id', id);
    if (error) return fail(error);
    S.cats = S.cats.filter(c => c.id !== id); S.tx.forEach(t => { if (t.category_id === id) t.category_id = null; }); S.rules = S.rules.filter(r => r.category_id !== id);
    route();
  });
  const addCat = async (kind, inputId) => {
    const name = $(inputId).value.trim(); if (!name) return;
    const palette = ['#60a5fa', '#34d399', '#f59e0b', '#f472b6', '#a78bfa', '#fb7185', '#22d3ee', '#facc15'];
    const { data, error } = await sb.from('categories').insert({ name, kind, color: palette[catsOf(kind).length % 8], sort: 100 + catsOf(kind).length }).select().single();
    if (error) return fail(error);
    S.cats.push(data); route();
  };
  $('#addCatE').onclick = () => addCat('expense', '#newCatE');
  $('#addCatI').onclick = () => addCat('income', '#newCatI');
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
  // rules
  $('#addRule').onclick = async () => {
    const pattern = $('#rPat').value.trim(); if (!pattern) return toast('Escriu el text a buscar');
    const { data, error } = await sb.from('rules').insert({ pattern, category_id: Number($('#rCat').value), member_id: $('#rMem').value ? Number($('#rMem').value) : null }).select().single();
    if (error) return fail(error);
    S.rules.push(data); route(); toast('Regla afegida');
  };
  $$('[data-delrule]').forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.delrule);
    const { error } = await sb.from('rules').delete().eq('id', id);
    if (error) return fail(error);
    S.rules = S.rules.filter(r => r.id !== id); route();
  });
  $('#reapply').onclick = async () => {
    const changes = [];
    S.tx.filter(t => t.source === 'import').forEach(t => {
      const r = matchRule(t.description, t.kind); if (!r) return;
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
      Object.assign(t, upd);
    }
    toast(`${changes.length} moviments actualitzats`);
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
  // export
  $('#exportX').onclick = () => {
    const rows = [...S.tx].sort((a, b) => a.date.localeCompare(b.date)).map(t => ({
      Data: t.date, Tipus: t.kind === 'income' ? 'Ingrés' : 'Despesa', Import: t.kind === 'income' ? t.amount : -t.amount,
      Categoria: catName(t.category_id), Persona: memById(t.member_id)?.name || '', Descripció: t.description, Fixa: t.is_fixed ? 'Sí' : '', Notes: t.notes || '',
    }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Moviments');
    XLSX.writeFile(wb, `compte-comuna-${todayISO()}.xlsx`);
  };
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showLogin(); });
boot();
})();
