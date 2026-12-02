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
  f: { despeses: { m: null, c: 'all', p: 'all', q: '' }, ingressos: { m: null, c: 'all', p: 'all', q: '' } },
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
  const years = new Set([new Date().getFullYear(), Number(S.settings.opening_date.slice(0, 4)), S.year]);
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
function chart(canvasId, cfg, reg) {
  const el = document.getElementById(canvasId); if (!el) return;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css('--text-2');
  Chart.defaults.borderColor = css('--grid');
  Chart.defaults.animation = false;
  const c = new Chart(el, cfg); (reg || charts).push(c); return c;
}

/* ---------- popup genèric ---------- */
let popCharts = [], popOnClose = null;
const pchart = (id, cfg) => chart(id, cfg, popCharts);
function openPop({ title, sub = '', render, after, onClose, wide = true }) {
  const d = $('#popDialog');
  const draw = () => { popCharts.forEach(c => c.destroy()); popCharts = []; $('#popBody').innerHTML = render(); if (after) after($('#popBody'), draw); };
  $('#popTitle').textContent = title; $('#popSub').textContent = sub;
  d.classList.toggle('narrow', !wide);
  popOnClose = onClose || null;
  if (!d.open) d.showModal();
  draw(); $('#popBody').scrollTop = 0;
}
function closePop() { if ($('#popDialog').open) $('#popDialog').close(); }
$('#popClose').onclick = closePop;
$('#popDialog').addEventListener('close', () => { popCharts.forEach(c => c.destroy()); popCharts = []; const f = popOnClose; popOnClose = null; if (f) f(); });
$('#popDialog').addEventListener('click', e => { if (e.target === e.currentTarget) closePop(); });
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
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tip },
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
    return `<div class="mitem" data-tx="${t.id}" role="button" tabindex="0"><div class="body"><div class="t">${esc(t.description) || esc(catName(t.category_id))} ${t.is_fixed ? '<span class="tag">fix</span>' : ''}</div>
    <div class="s">${esc(catName(t.category_id))}${who ? ' · ' + esc(who) : ''} · ${fmtDate(t.date)}</div></div>
    <div class="amt" style="color:${inc ? 'var(--good)' : 'var(--text)'}">${inc ? '+' : '−'}${fmt(t.amount)}</div></div>`;
  }).join('')}</div>${limit && list.length > limit ? `<p class="muted" style="margin:12px 0 0;font-size:13px">Mostrant ${limit} de ${list.length}</p>` : ''}`;
}

/* ---------- router ---------- */
const routes = { resum: viewResum, despeses: () => viewList('expense'), ingressos: () => viewList('income'), mes: viewMes, importar: viewImport, config: viewConfig };
function current() { return (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'resum'; }
function route() {
  if (!S.user) return;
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
  </tbody></table></div>${limit && list.length > limit ? `<p class="muted" style="margin:12px 0 0;font-size:13px">Mostrant ${limit} de ${list.length}</p>` : ''}`;
}
function bindTxClicks(root = $('#view')) {
  $$('[data-tx]', root).forEach(tr => { const go = () => openTx(S.tx.find(t => t.id == tr.dataset.tx)); tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
}

/* ---------- RESUM ---------- */
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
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
function tile(id, title, body) {
  return `<div class="tile" data-pop="${id}" role="button" tabindex="0" aria-label="${title}. Obrir el detall">
    <div class="tile-h"><h3>${title}</h3><span class="tile-more">Detall</span></div>${body}</div>`;
}
function donutHTML(id, rows) {
  const tot = sum(rows, r => r.v);
  if (!tot) return '<div class="empty">Sense dades.</div>';
  return `<div class="donut-wrap"><div class="chart-box donut"><canvas id="${id}"></canvas></div>
    <div class="dlegend">${rows.map(r => `<div><span class="dot" style="background:${r.color}"></span><span class="n">${esc(r.name)}</span><span class="num">${pct(r.v / tot)}</span></div>`).join('')}</div></div>`;
}
function donutChart(id, rows) {
  pchart(id, { type: 'doughnut', data: { labels: rows.map(r => r.name), datasets: [{ data: rows.map(r => r.v), backgroundColor: rows.map(r => r.color), borderColor: css('--surface'), borderWidth: 3 }] },
    options: { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { display: false }, tooltip: { ...tip, callbacks: { label: ctx => ` ${ctx.label}: ${fmt(ctx.parsed)}` } } } } });
}

function viewResum() {
  const D = resumData(S.year), { y, inc, exp, sav, isCur, mi, me, upto, nm } = D;
  const bal = balanceAt(isCur ? todayISO() : `${y}-12-31`);
  const contrib = S.members.map(m => ({ m, v: sum(D.incL.filter(t => t.member_id === m.id), t => t.amount) }));
  const totC = sum(contrib, c => c.v);

  $('#view').innerHTML = `
  <div class="card board">
    <div class="hero-row">
      <section class="hero">
        <div class="top-l"><span>${isCur ? 'Saldo de la compte' : 'Saldo a 31/12/' + y}</span></div>
        <div class="big ${bal < 0 ? 'neg' : ''}">${fmt(bal)}</div>
        <div class="chips">${contrib.map(c => `<span class="chip">${esc(c.m.name)} ${totC ? pct(c.v / totC) : '—'}</span>`).join('')}</div>
      </section>
      <div class="kpi-grid">
        <div class="kpi"><div class="lbl">Ingressos</div><div class="val" style="color:var(--income)">${fmt0(inc)}</div><div class="sub">${fmt0(inc / nm)}/mes</div></div>
        <div class="kpi"><div class="lbl">Despeses</div><div class="val" style="color:var(--expense)">${fmt0(exp)}</div><div class="sub">${fmt0(exp / nm)}/mes</div></div>
        <div class="kpi"><div class="lbl">Estalvi</div><div class="val ${sav < 0 ? 'neg' : ''}">${fmt0(sav)}</div><div class="sub">${fmt0(sav / nm)}/mes</div></div>
        <div class="kpi"><div class="lbl">Taxa d'estalvi</div><div class="val" style="color:var(--good)">${inc ? pct(sav / inc) : '—'}</div></div>
      </div>
    </div>
    <div class="tiles">
      ${tile('flux', 'Flux mensual', `${legendHTML([['Ingressos', css('--income')], ['Despeses', css('--expense')]])}<div class="chart-box sm"><canvas id="cMonths"></canvas></div>`)}
      ${tile('cats', 'On van els diners', catListHTML(byCategory(D.expL, 5)))}
      ${tile('saldo', 'Evolució del saldo', `<div class="chart-box sm"><canvas id="cBal"></canvas></div>`)}
      ${tile('aport', 'Aportacions per persona', `<div class="clist">${contrib.map(c => `<div class="citem"><div class="body"><div class="row"><span class="pill"><span class="dot" style="background:${c.m.color}"></span>${esc(c.m.name)}</span><span class="num">${fmt(c.v)}</span></div>
        <div class="bar"><span style="width:${totC ? c.v / totC * 100 : 0}%;background:${c.m.color}"></span></div></div></div>`).join('')}</div>`)}
    </div>
  </div>`;

  chart('cMonths', { type: 'bar', data: { labels: MSHORT, datasets: [barDs('Ingressos', mi, css('--income')), barDs('Despeses', me, css('--expense'))] }, options: barOpts() });
  chart('cBal', { type: 'line', data: { labels: MSHORT, datasets: [{ label: 'Saldo', data: MSHORT.map((_, m) => m < upto ? balanceAt(lastDay(y, m)) : null), borderColor: css('--primary'), backgroundColor: css('--primary'), borderWidth: 2.5, pointRadius: 3, tension: .25 }] }, options: lineOpts() });
  const pops = { flux: popFlux, cats: popCats, saldo: popSaldo, aport: popAport };
  $$('[data-pop]').forEach(el => {
    const go = () => pops[el.dataset.pop](resumData(S.year));
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

/* ---- pop-up: flux mensual */
function popFlux(D) {
  const { y, active, nm, mi, me, upto } = D;
  const ti = sum(active, r => r.a), te = sum(active, r => r.b);
  openPop({ title: 'Flux mensual', sub: String(y), render: () => {
    if (!active.length) return '<div class="empty">Encara no hi ha moviments aquest any.</div>';
    const withExp = active.filter(r => r.b).sort((a, b) => b.b - a.b);
    const bySav = [...active].sort((a, b) => b.s - a.s), neg = active.filter(r => r.s < 0);
    const t = [`Aquest any han entrat ${fmt(ti)} i han sortit ${fmt(te)}. De mitjana entren ${fmt0(ti / nm)} al mes i en surten ${fmt0(te / nm)}, així que cada mes us queden uns ${fmt0((ti - te) / nm)}.`];
    if (withExp.length > 1) t.push(`El mes amb més despesa va ser ${withExp[0].n}, amb ${fmt(withExp[0].b)}. El de menys va ser ${withExp[withExp.length - 1].n}, amb ${fmt(withExp[withExp.length - 1].b)}.`);
    t.push(`On més vau estalviar va ser ${bySav[0].n}, amb ${fmt(bySav[0].s)}.` + (neg.length ? ` Vau gastar més del que va entrar en aquests mesos: ${neg.map(r => r.n).join(', ')}.` : ' Cap mes no heu gastat més del que ha entrat.'));
    return miniKpis([['Entrades', fmt(ti)], ['Sortides', fmt(te)], ['Diferència', fmt(ti - te), '', ti - te < 0 ? 'neg' : 'pos'], ['Despesa mitjana', fmt0(te / nm) + '/mes']])
      + t.map(para).join('')
      + `<h4>Per mes</h4>${legendHTML([['Ingressos', css('--income')], ['Despeses', css('--expense')]])}<div class="chart-box"><canvas id="pFlux"></canvas></div>
      <h4>Acumulat de l'any</h4>${legendHTML([['Ingressos', css('--income')], ['Despeses', css('--expense')]])}<div class="chart-box sm"><canvas id="pCum"></canvas></div>
      <h4>Detall per mes</h4><div class="table-wrap"><table><thead><tr><th>Mes</th><th class="r">Ingressos</th><th class="r">Despeses</th><th class="r">Diferència</th><th class="r">Taxa d'estalvi</th></tr></thead><tbody>
      ${active.map(r => `<tr><td>${cap(r.n)}</td><td class="r">${fmt(r.a)}</td><td class="r">${fmt(r.b)}</td><td class="r ${r.s < 0 ? 'neg' : 'pos'}">${fmt(r.s)}</td><td class="r">${r.a ? pct(r.s / r.a) : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td><td class="r">${fmt(ti)}</td><td class="r">${fmt(te)}</td><td class="r">${fmt(ti - te)}</td><td class="r">${ti ? pct((ti - te) / ti) : '—'}</td></tr></tfoot></table></div>`;
  }, after: () => {
    if (!active.length) return;
    pchart('pFlux', { type: 'bar', data: { labels: MSHORT, datasets: [barDs('Ingressos', mi, css('--income')), barDs('Despeses', me, css('--expense'))] }, options: barOpts() });
    let a = 0, b = 0; const ca = mi.map((v, i) => i < upto ? (a += v) : null), cb = me.map((v, i) => i < upto ? (b += v) : null);
    pchart('pCum', { type: 'line', data: { labels: MSHORT, datasets: [
      { label: 'Ingressos', data: ca, borderColor: css('--income'), backgroundColor: css('--income'), borderWidth: 2.5, pointRadius: 2, tension: .25 },
      { label: 'Despeses', data: cb, borderColor: css('--expense'), backgroundColor: css('--expense'), borderWidth: 2.5, pointRadius: 2, tension: .25 }] }, options: lineOpts() });
  } });
}

/* ---- pop-up: on van els diners */
function popCats(D) {
  const { y, expL, nm } = D, te = sum(expL, t => t.amount);
  const groups = catsOf('expense').map(c => ({ id: c.id, name: c.name, color: c.color, budget: Number(c.budget) || 0 }))
    .concat([{ id: null, name: 'Sense categoria', color: '#64748b', budget: 0 }]);
  const rows = groups.map(g => {
    const l = expL.filter(t => g.id === null ? !catById(t.category_id) : t.category_id === g.id);
    return { ...g, v: sum(l, t => t.amount), n: l.length, avg: sum(l, t => t.amount) / nm };
  }).filter(r => r.v).sort((a, b) => b.v - a.v);
  const fixed = sum(expL.filter(t => t.is_fixed), t => t.amount);
  openPop({ title: 'On van els diners', sub: String(y), render: () => {
    if (!rows.length) return '<div class="empty">Encara no hi ha despeses aquest any.</div>';
    const top = rows[0], big = [...expL].sort((a, b) => b.amount - a.amount)[0];
    const t = [`Aquest any heu gastat ${fmt(te)} en ${expL.length} moviments. On més gasteu és ${top.name}, amb ${fmt(top.v)}. Això és el ${pct(top.v / te)} del total, uns ${fmt0(top.avg)} al mes.`];
    if (rows.length >= 3) t.push(`Les tres primeres categories (${rows.slice(0, 3).map(r => r.name).join(', ')}) sumen el ${pct(sum(rows.slice(0, 3), r => r.v) / te)} de tot el que gasteu.`);
    t.push(`Les despeses fixes, les que es repeteixen cada mes, sumen ${fmt(fixed)} (${pct(fixed / te)}). Les variables sumen ${fmt(te - fixed)}.`);
    const withB = rows.filter(r => r.budget), over = withB.filter(r => r.avg > r.budget);
    t.push(!withB.length ? 'Encara no teniu pressupostos. Els podeu posar a Configuració.'
      : over.length ? `De mitjana us passeu del pressupost a ${over.map(r => `${r.name} (${fmt0(r.avg)} de ${fmt0(r.budget)} al mes)`).join(', ')}.`
      : 'De mitjana, totes les categories amb pressupost queden per sota.');
    if (big) t.push(`La despesa més gran de l'any va ser ${esc(big.description || catName(big.category_id))}, de ${fmt(big.amount)}, el ${fmtDate(big.date)}.`);
    const pie = rows.length > 7 ? rows.slice(0, 6).concat([{ name: 'Resta', color: '#64748b', v: sum(rows.slice(6), r => r.v) }]) : rows;
    return miniKpis([['Total', fmt(te)], ['Al mes', fmt0(te / nm)], ['Fixes', fmt0(fixed), pct(fixed / te)], ['Variables', fmt0(te - fixed), pct((te - fixed) / te)]])
      + t.map(para).join('')
      + `<h4>Repartiment</h4>${donutHTML('pPie', pie)}
      <h4>Fixes i variables per mes</h4>${legendHTML([['Fixes', css('--expense')], ['Variables', css('--variable')]])}<div class="chart-box sm"><canvas id="pFix"></canvas></div>
      <h4>Totes les categories</h4><div class="table-wrap"><table><thead><tr><th>Categoria</th><th class="r">Total</th><th class="r">% del total</th><th class="r">Al mes</th><th class="r">Pressupost/mes</th><th class="r">Moviments</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><span class="pill"><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</span></td><td class="r">${fmt(r.v)}</td><td class="r">${pct(r.v / te)}</td>
        <td class="r ${r.budget && r.avg > r.budget ? 'over' : ''}">${r.budget && r.avg > r.budget ? '⚠ ' : ''}${fmt0(r.avg)}</td><td class="r">${r.budget ? fmt0(r.budget) : '—'}</td><td class="r">${r.n}</td></tr>`).join('')}
      </tbody></table></div>`;
  }, after: () => {
    if (!rows.length) return;
    donutChart('pPie', rows.length > 7 ? rows.slice(0, 6).concat([{ name: 'Resta', color: '#64748b', v: sum(rows.slice(6), r => r.v) }]) : rows);
    const fx = Array(12).fill(0), vr = Array(12).fill(0);
    expL.forEach(t => (t.is_fixed ? fx : vr)[Number(t.date.slice(5, 7)) - 1] += t.amount);
    pchart('pFix', { type: 'bar', data: { labels: MSHORT, datasets: [{ ...barDs('Fixes', fx, css('--expense')), borderRadius: 0 }, barDs('Variables', vr, css('--variable'))] },
      options: { ...barOpts(), scales: { y: { ...moneyAxis, stacked: true }, x: { ...catAxis, stacked: true } } } });
  } });
}

/* ---- pop-up: evolució del saldo */
function popSaldo(D) {
  const { y, upto, mi, me, isCur } = D;
  const start = balanceAt(`${y - 1}-12-31`);
  const rows = MONTHS.slice(0, upto).map((n, i) => ({ n, ini: i ? balanceAt(lastDay(y, i - 1)) : start, a: mi[i], b: me[i], fi: balanceAt(lastDay(y, i)) }));
  const now = isCur ? balanceAt(todayISO()) : rows[rows.length - 1].fi;
  openPop({ title: 'Evolució del saldo', sub: String(y), render: () => {
    const diff = now - start, mx = [...rows].sort((a, b) => b.fi - a.fi)[0], mn = [...rows].sort((a, b) => a.fi - b.fi)[0];
    const avg = diff / Math.max(rows.length, 1);
    const t = [`A 1 de gener la compte tenia ${fmt(start)} i ara en té ${fmt(now)}. Són ${fmt(Math.abs(diff))} ${diff >= 0 ? 'més' : 'menys'}${start > 0 ? ` (${diff >= 0 ? '+' : '−'}${pct(Math.abs(diff) / start)})` : ''}.`];
    if (rows.length > 1) t.push(`El saldo més alt a final de mes va ser a ${mx.n}, amb ${fmt(mx.fi)}. El més baix va ser a ${mn.n}, amb ${fmt(mn.fi)}.`);
    t.push(`De mitjana el saldo ${avg >= 0 ? 'puja' : 'baixa'} ${fmt0(Math.abs(avg))} cada mes.` + (isCur && upto < 12 ? ` Si seguiu així, a final d'any tindreu uns ${fmt0(now + avg * (12 - upto))}.` : ''));
    t.push(`El càlcul parteix del saldo inicial de ${fmt(Number(S.settings.opening_balance))} el ${fmtDate(S.settings.opening_date)}. El podeu canviar a Configuració.`);
    return miniKpis([['1 de gener', fmt(start)], [isCur ? 'Ara' : '31 de desembre', fmt(now)], ['Variació', `${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff))}`, '', diff < 0 ? 'neg' : 'pos'], ['Màxim', fmt(mx.fi), cap(mx.n)]])
      + t.map(para).join('')
      + `<h4>Saldo a final de mes</h4><div class="chart-box"><canvas id="pBal"></canvas></div>
      <h4>Quant puja o baixa cada mes</h4><div class="chart-box sm"><canvas id="pVar"></canvas></div>
      <h4>Detall per mes</h4><div class="table-wrap"><table><thead><tr><th>Mes</th><th class="r">Saldo inicial</th><th class="r">Entrades</th><th class="r">Sortides</th><th class="r">Saldo final</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${cap(r.n)}</td><td class="r">${fmt(r.ini)}</td><td class="r pos">+${fmt(r.a)}</td><td class="r">−${fmt(r.b)}</td><td class="r"><strong>${fmt(r.fi)}</strong></td></tr>`).join('')}
      </tbody></table></div>`;
  }, after: () => {
    pchart('pBal', { type: 'line', data: { labels: rows.map(r => r.n.slice(0, 3)), datasets: [{ label: 'Saldo', data: rows.map(r => r.fi), borderColor: css('--primary'), backgroundColor: css('--primary'), borderWidth: 2.5, pointRadius: 3, tension: .25 }] }, options: lineOpts() });
    const v = rows.map(r => Math.round((r.fi - r.ini) * 100) / 100);
    pchart('pVar', { type: 'bar', data: { labels: rows.map(r => r.n.slice(0, 3)), datasets: [{ ...barDs('Variació', v, v.map(x => x < 0 ? css('--bad') : css('--good'))), maxBarThickness: 16 }] }, options: barOpts() });
  } });
}

/* ---- pop-up: aportacions per persona */
function popAport(D) {
  const { y, incL, nm, upto } = D;
  const per = S.members.map(m => {
    const l = incL.filter(t => t.member_id === m.id).sort((a, b) => b.date.localeCompare(a.date));
    return { m, l, v: sum(l, t => t.amount) };
  });
  const tot = sum(per, p => p.v), otherL = incL.filter(t => !t.member_id), other = sum(otherL, t => t.amount);
  openPop({ title: 'Aportacions per persona', sub: String(y), render: () => {
    if (!incL.length) return '<div class="empty">Encara no hi ha ingressos aquest any.</div>';
    const t = [];
    if (per.length === 2 && tot) {
      const [a, b] = per, d = Math.abs(a.v - b.v);
      t.push(`${esc(a.m.name)} ha aportat ${fmt(a.v)} (${pct(a.v / tot)}) i ${esc(b.m.name)} ${fmt(b.v)} (${pct(b.v / tot)}).`);
      t.push(d < 0.01 ? 'Heu aportat exactament el mateix.' : `${esc((a.v > b.v ? a : b).m.name)} ha posat ${fmt(d)} més. Perquè quedi igualat, ${esc((a.v > b.v ? b : a).m.name)} hauria d'aportar ${fmt(d)}.`);
    }
    if (other) {
      const cats = [...new Set(otherL.map(t => catName(t.category_id)))];
      t.push(`A més, han entrat ${fmt(other)} que no són aportacions de cap de vosaltres (${cats.map(esc).join(', ')}).`);
    }
    return `<div class="pcards">${per.map(p => `<div class="pcard"><div class="pill"><span class="dot" style="background:${p.m.color}"></span><strong>${esc(p.m.name)}</strong></div>
        <div class="val">${fmt(p.v)}</div>
        <dl><dt>Del total</dt><dd>${tot ? pct(p.v / tot) : '—'}</dd><dt>Aportacions</dt><dd>${p.l.length}</dd><dt>Al mes</dt><dd>${fmt0(p.v / nm)}</dd>
        <dt>Última</dt><dd>${p.l[0] ? `${fmt(p.l[0].amount)}, ${fmtDate(p.l[0].date)}` : '—'}</dd></dl></div>`).join('')}</div>`
      + t.map(para).join('')
      + `<h4>Per mes</h4>${legendHTML(per.map(p => [p.m.name, p.m.color]))}<div class="chart-box"><canvas id="pAp"></canvas></div>
      <h4>Acumulat de l'any</h4>${legendHTML(per.map(p => [p.m.name, p.m.color]))}<div class="chart-box sm"><canvas id="pApC"></canvas></div>
      <h4>Detall per mes</h4><div class="table-wrap"><table><thead><tr><th>Mes</th>${per.map(p => `<th class="r">${esc(p.m.name)}</th>`).join('')}${other ? '<th class="r">Altres</th>' : ''}<th class="r">Total</th></tr></thead><tbody>
      ${MONTHS.slice(0, upto).map((n, i) => {
        const inM = l => sum(l.filter(t => Number(t.date.slice(5, 7)) - 1 === i), t => t.amount);
        const vals = per.map(p => inM(p.l)), o = inM(otherL);
        return vals.some(Boolean) || o ? `<tr><td>${cap(n)}</td>${vals.map(v => `<td class="r">${fmt(v)}</td>`).join('')}${other ? `<td class="r">${fmt(o)}</td>` : ''}<td class="r"><strong>${fmt(sum(vals) + o)}</strong></td></tr>` : '';
      }).join('')}
      </tbody></table></div>`;
  }, after: () => {
    if (!incL.length) return;
    const inM = (l, i) => sum(l.filter(t => Number(t.date.slice(5, 7)) - 1 === i), t => t.amount);
    pchart('pAp', { type: 'bar', data: { labels: MSHORT, datasets: per.map(p => barDs(p.m.name, MSHORT.map((_, i) => inM(p.l, i)), p.m.color)) }, options: barOpts() });
    pchart('pApC', { type: 'line', data: { labels: MSHORT, datasets: per.map(p => { let acc = 0; return { label: p.m.name, data: MSHORT.map((_, i) => i < upto ? (acc += inM(p.l, i)) : null), borderColor: p.m.color, backgroundColor: p.m.color, borderWidth: 2.5, pointRadius: 2, tension: .25 }; }) }, options: lineOpts() });
  } });
}

/* ---------- DESPESES / INGRESSOS ---------- */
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

  const total = sum(list, t => t.amount);
  const nm = F.m === 'all' ? Math.max(monthsElapsed(y), 1) : 1;
  const fixed = sum(list.filter(t => t.is_fixed), t => t.amount);
  const periodLbl = F.m === 'all' ? y : MONTHS[F.m] + ' ' + y;

  // monthly series
  const monthly = Array(12).fill(0); list.forEach(t => monthly[Number(t.date.slice(5, 7)) - 1] += t.amount);
  const memberKPIs = S.members.map(m => [m, sum(list.filter(t => t.member_id === m.id), t => t.amount)]);

  $('#view').innerHTML = `
  <div class="page-head"><h2>${isExp ? 'Despeses' : 'Ingressos'}</h2>
    <div class="month-nav"><button class="btn" id="mPrev" aria-label="Mes anterior">‹</button>
      <select id="fM" aria-label="Mes">${MONTHS.map((n, i) => `<option value="${i}" ${String(i) === String(F.m) ? 'selected' : ''}>${cap(n)} ${y}</option>`).join('')}<option value="all" ${F.m === 'all' ? 'selected' : ''}>Tot l'any ${y}</option></select>
      <button class="btn" id="mNext" aria-label="Mes següent">›</button>
      <button class="btn primary" id="addHere">+ Afegir ${isExp ? 'despesa' : 'ingrés'}</button></div></div>
  <div class="filters">
    <select id="fC"><option value="all">Totes les categories</option>${catsOf(kind).map(c => `<option value="${c.id}" ${String(c.id) === F.c ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="none" ${F.c === 'none' ? 'selected' : ''}>Sense categoria</option></select>
    <select id="fP"><option value="all">Totes les persones</option>${S.members.map(m => `<option value="${m.id}" ${String(m.id) === F.p ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}<option value="none" ${F.p === 'none' ? 'selected' : ''}>Sense persona</option></select>
    <input type="search" id="fQ" placeholder="Cercar descripció…" value="${esc(F.q)}">
  </div>
  <div class="grid kpis">
    ${kpi('Total · ' + periodLbl, fmt(total), list.length + ' moviments')}
    ${F.m === 'all' ? kpi('Mitjana mensual', fmt(total / nm), `sobre ${nm} ${nm === 1 ? 'mes' : 'mesos'}`) : kpi('% de l\'any', all.length ? pct(total / sum(all, t => t.amount)) : '—', 'del total ' + y)}
    ${isExp
      ? kpi('Fixes', fmt(fixed), total ? pct(fixed / total) + ' del total' : '') + kpi('Variables', fmt(total - fixed), total ? pct((total - fixed) / total) + ' del total' : '')
      : memberKPIs.slice(0, 2).map(([m, v]) => kpi(esc(m.name), fmt(v), total ? pct(v / total) + ' del total' : '')).join('')}
  </div>
  <div class="grid cols2e">
    <div class="card"><h3>Per categoria</h3><div class="chart-box"><canvas id="cCat"></canvas></div></div>
    <div class="card"><h3>${isExp ? 'Fixes i variables per mes' : 'Aportacions per mes'}</h3>
      <div id="lg"></div><div class="chart-box"><canvas id="cMon"></canvas></div></div>
  </div>
  <div class="card"><h3>Moviments</h3>${txTable(list, { showMember: !isExp || S.tx.some(t => t.kind === 'expense' && t.member_id) })}</div>`;

  catBarChart('cCat', byCategory(list));
  if (isExp) {
    const fx = Array(12).fill(0), vr = Array(12).fill(0);
    list.forEach(t => (t.is_fixed ? fx : vr)[Number(t.date.slice(5, 7)) - 1] += t.amount);
    const c1 = css('--expense'), c2 = css('--variable');
    $('#lg').innerHTML = legendHTML([['Fixes', c1], ['Variables', c2]]);
    chart('cMon', { type: 'bar', data: { labels: MSHORT, datasets: [{ ...barDs('Fixes', fx, c1), borderSkipped: false, borderRadius: 0 }, { ...barDs('Variables', vr, c2) }] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip },
        scales: { y: { ...moneyAxis, stacked: true }, x: { ...catAxis, stacked: true } } } });
  } else {
    const ds = S.members.map(m => barDs(m.name, MSHORT.map((_, i) => sum(list.filter(t => t.member_id === m.id && Number(t.date.slice(5, 7)) - 1 === i), t => t.amount)), m.color));
    const other = MSHORT.map((_, i) => sum(list.filter(t => !t.member_id && Number(t.date.slice(5, 7)) - 1 === i), t => t.amount));
    if (other.some(v => v)) ds.push(barDs('Altres', other, '#999999'));
    $('#lg').innerHTML = legendHTML(ds.map(d => [d.label, d.backgroundColor]));
    chart('cMon', { type: 'bar', data: { labels: MSHORT, datasets: ds },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip }, scales: { y: moneyAxis, x: catAxis } } });
  }

  const upd = () => route();
  $('#fM').onchange = e => { F.m = e.target.value; upd(); };
  const step = d => {
    let m = F.m === 'all' ? (y === new Date().getFullYear() ? new Date().getMonth() : 11) : Number(F.m) + d, yy = y;
    if (m < 0) { m = 11; yy--; } else if (m > 11) { m = 0; yy++; }
    S.year = yy; F.m = String(m); fillYears(); upd();
  };
  $('#mPrev').onclick = () => step(-1);
  $('#mNext').onclick = () => step(1);
  $('#fC').onchange = e => { F.c = e.target.value; upd(); };
  $('#fP').onchange = e => { F.p = e.target.value; upd(); };
  let qt; $('#fQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { F.q = e.target.value; upd(); setTimeout(() => { const i = $('#fQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 350); };
  $('#addHere').onclick = () => openTx(null, kind);
  bindTxClicks();
}

/* ---------- MES A MES ---------- */
function viewMes() {
  const y = S.year, m = S.month;
  const mt = monthTx(y, m);
  const inc = mt.filter(t => t.kind === 'income'), exp = mt.filter(t => t.kind === 'expense');
  const ti = sum(inc, t => t.amount), te = sum(exp, t => t.amount), sav = ti - te;
  const prevEnd = m === 0 ? `${y - 1}-12-31` : lastDay(y, m - 1);
  const b0 = balanceAt(prevEnd), b1 = balanceAt(lastDay(y, m));
  const fixed = exp.filter(t => t.is_fixed), tf = sum(fixed, t => t.amount);

  // budgets
  const spentBy = new Map(); exp.forEach(t => spentBy.set(t.category_id, (spentBy.get(t.category_id) || 0) + t.amount));
  const bRows = catsOf('expense').filter(c => c.budget || spentBy.get(c.id)).map(c => ({ c, spent: spentBy.get(c.id) || 0, budget: Number(c.budget) || 0 }))
    .sort((a, b) => (b.budget ? b.spent / b.budget : -1) - (a.budget ? a.spent / a.budget : -1) || b.spent - a.spent);
  const totBudget = sum(catsOf('expense'), c => c.budget);
  const contrib = S.members.map(mm => ({ m: mm, v: sum(inc.filter(t => t.member_id === mm.id), t => t.amount) }));

  // previous month comparison
  const pm = m === 0 ? monthTx(y - 1, 11) : monthTx(y, m - 1);
  const pe = sum(pm.filter(t => t.kind === 'expense'), t => t.amount);
  const diff = te - pe;

  // annual table
  const annual = MONTHS.map((n, i) => {
    const t = monthTx(y, i); const a = sum(t.filter(x => x.kind === 'income'), x => x.amount), b = sum(t.filter(x => x.kind === 'expense'), x => x.amount);
    return { i, n, a, b, s: a - b, bal: balanceAt(lastDay(y, i)), has: t.length > 0 };
  });
  const eCats = catsOf('expense');
  const catMonth = eCats.map(c => ({ c, v: MONTHS.map((_, i) => sum(monthTx(y, i).filter(t => t.kind === 'expense' && t.category_id === c.id), t => t.amount)) })).filter(r => r.v.some(Boolean));
  const unc = MONTHS.map((_, i) => sum(monthTx(y, i).filter(t => t.kind === 'expense' && !catById(t.category_id)), t => t.amount));
  if (unc.some(Boolean)) catMonth.push({ c: { name: 'Sense categoria', color: '#999999' }, v: unc });
  const maxCell = Math.max(1, ...catMonth.flatMap(r => r.v));

  $('#view').innerHTML = `
  <div class="page-head"><h2>Mes a mes</h2>
    <div class="month-nav"><button class="btn" id="mPrev" aria-label="Mes anterior">‹</button><strong>${MONTHS[m]} ${y}</strong><button class="btn" id="mNext" aria-label="Mes següent">›</button></div></div>
  <div class="grid kpis">
    ${kpi('Ingressos', fmt(ti), inc.length + ' moviments')}
    ${kpi('Despeses', fmt(te), pm.length ? `${diff >= 0 ? '▲' : '▼'} ${fmt(Math.abs(diff))} vs mes anterior` : exp.length + ' moviments')}
    ${kpi('Estalvi', fmt(sav), ti ? 'Taxa d\'estalvi ' + pct(sav / ti) : '', sav < 0 ? 'neg' : sav > 0 ? 'pos' : '')}
    ${kpi('Saldo final', fmt(b1), 'Inici de mes: ' + fmt(b0), b1 < 0 ? 'neg' : '')}
  </div>
  <div class="grid cols2e">
    <div class="card"><h3>Pressupost per categoria <small>${totBudget ? fmt(te) + ' de ' + fmt(totBudget) : '<a href="#/config">Definir pressupostos</a>'}</small></h3>
      ${bRows.length ? `<div class="budget">${bRows.map(r => {
        const p = r.budget ? r.spent / r.budget : 0, over = r.budget && r.spent > r.budget;
        return `<div class="brow"><div class="bl"><span class="pill"><span class="dot" style="background:${r.c.color}"></span>${esc(r.c.name)}</span>
        <span class="num ${over ? 'over' : ''}">${over ? '⚠ ' : ''}${fmt(r.spent)}${r.budget ? ` <span class="muted">/ ${fmt0(r.budget)}</span>` : ''}</span></div>
        <div class="bar"><span style="width:${r.budget ? Math.min(p, 1) * 100 : 100}%;background:${over ? css('--bad') : r.budget ? r.c.color : css('--border')}"></span></div>
        </div>`;
      }).join('')}</div>` : '<div class="empty">Sense despeses aquest mes.</div>'}
    </div>
    <div class="grid" style="gap:16px;align-content:start">
      <div class="card"><h3>Fixes vs variables</h3>
        <div style="display:flex;gap:24px;margin-bottom:12px"><div><div class="muted pill" style="font-size:13px"><span class="dot" style="background:${css('--expense')}"></span>Fixes</div><div class="num" style="font-size:20px;font-weight:600">${fmt(tf)}</div></div>
        <div><div class="muted pill" style="font-size:13px"><span class="dot" style="background:${css('--variable')}"></span>Variables</div><div class="num" style="font-size:20px;font-weight:600">${fmt(te - tf)}</div></div></div>
        <div class="bar" style="height:12px;display:flex;gap:2px;background:transparent">${te ? `<span style="width:${tf / te * 100}%;background:${css('--expense')}"></span><span style="width:${(te - tf) / te * 100}%;background:${css('--variable')}"></span>` : '<span style="width:100%;background:var(--surface-2)"></span>'}</div>
        ${fixed.length ? `<details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-size:13px">Veure despeses fixes (${fixed.length})</summary>${txTable(fixed, { showMember: false })}</details>` : ''}
      </div>
      <div class="card"><h3>Aportacions del mes</h3><div class="budget">${contrib.map(c => `<div class="brow"><div class="bl"><span class="pill"><span class="dot" style="background:${c.m.color}"></span>${esc(c.m.name)}</span><span class="num">${fmt(c.v)}</span></div>
        <div class="bar"><span style="width:${ti ? c.v / ti * 100 : 0}%;background:${c.m.color}"></span></div></div>`).join('')}</div></div>
    </div>
  </div>
  <div class="grid cols2e">
    <div class="card"><h3>Despeses per categoria</h3><div class="chart-box"><canvas id="cMC"></canvas></div></div>
    <div class="card"><h3>Moviments del mes</h3>${moveListHTML(mt.slice(0, 10))}
      ${mt.length ? `<div class="actions" style="margin-top:12px"><button class="btn" id="allMoves">Veure tots els moviments (${mt.length})</button></div>` : ''}</div>
  </div>
  <div class="card" style="margin-bottom:16px"><h3>Resum anual ${y}</h3><div class="table-wrap"><table>
    <thead><tr><th>Mes</th><th class="r">Ingressos</th><th class="r">Despeses</th><th class="r">Estalvi</th><th class="r hide-sm">Saldo final</th></tr></thead><tbody>
    ${annual.map(r => `<tr class="click" data-m="${r.i}" style="${r.i === m ? 'background:var(--surface-2)' : ''}"><td style="text-transform:capitalize">${r.n}</td>
      <td class="r">${r.has ? fmt(r.a) : '<span class="muted">—</span>'}</td><td class="r">${r.has ? fmt(r.b) : '<span class="muted">—</span>'}</td>
      <td class="r ${r.s < 0 ? 'neg' : r.s > 0 ? 'pos' : ''}">${r.has ? fmt(r.s) : '<span class="muted">—</span>'}</td><td class="r hide-sm">${r.has ? fmt(r.bal) : '<span class="muted">—</span>'}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td class="r">${fmt(sum(annual, r => r.a))}</td><td class="r">${fmt(sum(annual, r => r.b))}</td><td class="r">${fmt(sum(annual, r => r.s))}</td><td class="hide-sm"></td></tr></tfoot></table></div></div>
  <div class="card"><h3>Despeses per categoria i mes</h3>${catMonth.length ? `<div class="table-wrap"><table style="font-size:13px">
    <thead><tr><th>Categoria</th>${MSHORT.map(n => `<th class="r">${n}</th>`).join('')}<th class="r">Total</th></tr></thead><tbody>
    ${catMonth.map(r => `<tr><td><span class="pill"><span class="dot" style="background:${r.c.color}"></span>${esc(r.c.name)}</span></td>
      ${r.v.map(v => `<td class="r" style="${v ? `background:color-mix(in srgb, var(--primary) ${Math.round(6 + v / maxCell * 30)}%, transparent)` : ''}">${v ? fmt0(v) : '<span class="muted">·</span>'}</td>`).join('')}
      <td class="r"><strong>${fmt0(sum(r.v))}</strong></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Sense dades.</div>'}</div>`;

  catBarChart('cMC', byCategory(exp));
  $('#mPrev').onclick = () => { if (S.month === 0) { S.month = 11; S.year--; fillYears(); } else S.month--; route(); };
  $('#mNext').onclick = () => { if (S.month === 11) { S.month = 0; S.year++; fillYears(); } else S.month++; route(); };
  $$('[data-m]').forEach(tr => tr.onclick = () => { S.month = Number(tr.dataset.m); route(); scrollTo({ top: 0, behavior: 'smooth' }); });
  if ($('#allMoves')) $('#allMoves').onclick = () => popMonthMoves(y, m);
  bindTxClicks();
}
function popMonthMoves(y, m) {
  openPop({ title: 'Moviments de ' + MONTHS[m], sub: String(y), render: () => {
    const mt = monthTx(y, m), inc = mt.filter(t => t.kind === 'income'), exp = mt.filter(t => t.kind === 'expense');
    return miniKpis([['Ingressos', fmt(sum(inc, t => t.amount)), inc.length + ' moviments'], ['Despeses', fmt(sum(exp, t => t.amount)), exp.length + ' moviments']])
      + moveListHTML(mt);
  }, after: root => {
    $$('[data-tx]', root).forEach(el => {
      const go = () => { const t = S.tx.find(x => x.id == el.dataset.tx); closePop(); openTx(t); };
      el.addEventListener('click', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
  }, wide: false });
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
  <div class="card" style="margin-top:16px"><h3>2. Revisa i classifica ${rows.length - nNew ? `<small>${rows.length - nNew} ja importats</small>` : ''}</h3>
    <p class="muted" style="font-size:13px;margin:-4px 0 12px">Revisa la categoria de cada moviment i, als ingressos, qui l'ha aportat. Les <a href="#/config">regles</a> les omplen soles.</p>
    ${opening ? `<label class="check" style="margin-bottom:12px"><input type="checkbox" id="setOpen" ${Number(S.settings.opening_balance) === 0 ? 'checked' : ''}> Fixar el saldo inicial a <strong>&nbsp;${fmt(opening.value)}&nbsp;</strong> el ${fmtDate(opening.date)}</label>` : ''}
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
function catEditorHTML(kind) {
  return `${kind === 'expense' ? '<p class="muted" style="font-size:13px;margin:0 0 12px">Color · nom · pressupost mensual · fixa. "Fixa" marca per defecte les despeses noves d\'aquesta categoria com a fixes.</p>' : ''}
  <div>${catsOf(kind).map(c => `
    <div class="cfg-row ${kind === 'income' ? 'inc' : ''}" data-cat="${c.id}">
      <input type="color" value="${c.color}" data-f="color" aria-label="Color de ${esc(c.name)}">
      <input value="${esc(c.name)}" data-f="name" aria-label="Nom">
      ${kind === 'expense' ? `<input type="text" inputmode="decimal" placeholder="Pressupost/mes" value="${c.budget ?? ''}" data-f="budget" aria-label="Pressupost mensual de ${esc(c.name)}">
      <label class="fx"><input type="checkbox" data-f="is_fixed" ${c.is_fixed ? 'checked' : ''}> fixa</label>` : ''}
      <button class="btn ghost sm danger" data-del="${c.id}" aria-label="Esborrar ${esc(c.name)}">✕</button>
    </div>`).join('')}</div>
  <div class="form-inline" style="margin-top:16px"><label>Nova categoria<input id="newCat" placeholder="Nom"></label><button class="btn" id="addCat">Afegir</button></div>`;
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
    }));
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
    const { data, error } = await sb.from('categories').insert({ name, kind, color: palette[catsOf(kind).length % 8], sort: 100 + catsOf(kind).length }).select().single();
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
    <input type="search" id="rQ" placeholder="Cercar regla" aria-label="Cercar regla" style="margin-bottom:8px">
    <div id="rList">${S.rules.map(r => `
      <div class="rule-row" data-q="${esc(norm(r.pattern + ' ' + catName(r.category_id)))}"><span><code>${esc(r.pattern)}</code></span>
        <span class="pill"><span class="dot" style="background:${catColor(r.category_id)}"></span>${esc(catName(r.category_id))}</span>
        <span class="muted rm">${esc(memById(r.member_id)?.name || '')}</span>
        <button class="btn ghost sm danger" data-delrule="${r.id}" aria-label="Esborrar la regla ${esc(r.pattern)}">✕</button></div>`).join('') || '<div class="empty">Sense regles</div>'}</div>
    <div class="actions" style="margin-top:16px"><span class="sp"></span><button class="btn sm" id="reapply">Tornar a aplicar les regles als moviments importats</button></div>`;
}
function bindRulesEditor(root, redraw) {
  $('#addRule', root).onclick = async () => {
    const pattern = $('#rPat', root).value.trim(); if (!pattern) return toast('Escriu el text a buscar');
    const { data, error } = await sb.from('rules').insert({ pattern, category_id: Number($('#rCat', root).value), member_id: $('#rMem', root).value ? Number($('#rMem', root).value) : null }).select().single();
    if (error) return fail(error);
    S.rules.push(data); redraw(); toast('Regla afegida');
  };
  $('#rQ', root).oninput = e => { const q = norm(e.target.value); $$('.rule-row', root).forEach(r => r.classList.toggle('hidden', !!q && !r.dataset.q.includes(q))); };
  $$('[data-delrule]', root).forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.delrule);
    const { error } = await sb.from('rules').delete().eq('id', id);
    if (error) return fail(error);
    S.rules = S.rules.filter(r => r.id !== id); redraw();
  });
  $('#reapply', root).onclick = async () => {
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
}
function chipsHTML(list) {
  return `<div class="chiplist">${list.map(c => `<span class="pill"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span>`).join('')}</div>`;
}

function viewConfig() {
  const eC = catsOf('expense'), iC = catsOf('income'), totB = sum(eC, c => c.budget);
  $('#view').innerHTML = `
  <div class="page-head"><h2>Configuració</h2></div>
  <div class="grid cols2e">
    <div class="grid" style="gap:16px;align-content:start">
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
        <div class="cfg-row" style="grid-template-columns:48px minmax(0,1fr) minmax(0,1fr) auto" data-mem="${m.id}">
          <input type="color" value="${m.color || '#60a5fa'}" data-f="color" aria-label="Color de ${esc(m.name)}">
          <input value="${esc(m.name)}" data-f="name" aria-label="Nom" title="Nom que surt a la web">
          <input value="${esc(m.username || '')}" data-f="username" aria-label="Usuari per entrar" autocapitalize="none">
          <button class="btn sm" data-pw="${m.id}">Contrasenya</button></div>`).join('')}
        <p class="muted" style="font-size:13px;margin:12px 0 0">L'usuari per entrar no pot tenir espais. Majúscules i minúscules compten igual.</p></div>
      <div class="card"><h3>Saldo inicial</h3>
        <div class="form-inline"><label>Saldo (€)<input id="opBal" inputmode="decimal" value="${String(S.settings.opening_balance).replace('.', ',')}"></label><label>A data de<input type="date" id="opDate" value="${S.settings.opening_date}"></label><button class="btn" id="saveOp">Desar</button></div>
        <p class="muted" style="font-size:13px;margin:12px 0 0">El saldo que tenia la compte el dia indicat, abans de cap moviment. S'omple sol si importes un extracte amb columna de saldo.</p></div>
      <div class="card"><h3>Còpia de seguretat</h3><button class="btn" id="exportX">Descarregar Excel</button></div>
    </div>
  </div>`;

  // pop-ups
  const opens = {
    catE: () => openPop({ title: 'Categories de despesa', render: () => catEditorHTML('expense'), after: (r, d) => bindCatEditor(r, 'expense', d), onClose: route, wide: false }),
    catI: () => openPop({ title: "Categories d'ingrés", render: () => catEditorHTML('income'), after: (r, d) => bindCatEditor(r, 'income', d), onClose: route, wide: false }),
    rules: () => openPop({ title: "Regles d'importació", render: rulesEditorHTML, after: bindRulesEditor, onClose: route }),
  };
  $$('[data-open]').forEach(b => b.onclick = opens[b.dataset.open]);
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

/* ---------- app instal·lable (PWA) ---------- */
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e)));
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').classList.remove('hidden'); });
window.addEventListener('appinstalled', () => { installEvt = null; $('#installBtn').classList.add('hidden'); toast('App instal·lada'); });
$('#installBtn').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice;
  installEvt = null; $('#installBtn').classList.add('hidden');
};

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showLogin(); });
boot();
})();
