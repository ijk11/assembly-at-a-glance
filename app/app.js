import { STATUS, STATUS_KEYS, statusOf } from './status.js';

const view = document.getElementById('view');
const PAGE = 50;

// ---------- 도우미 ----------
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = n => Number(n || 0).toLocaleString('ko-KR');
const day = d => d ? d.replaceAll('-', '.') : '';
const squash = s => s.toLowerCase().replace(/\s+/g, '');
const webUrl = u => /^https?:\/\//i.test(u) ? u : /^[\w-]+(\.[\w-]+)+/.test(u) ? `https://${u}` : '';

const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
const initials = s => [...s].map(c => {
  const i = c.charCodeAt(0) - 0xac00;
  return i >= 0 && i < 11172 ? CHO[Math.floor(i / 588)] : c;
}).join('');
// 이름은 초성(ㄱㅅㅎ)으로도 찾는다.
const nameHit = (name, q) => squash(name).includes(q) || (/^[ㄱ-ㅎ]+$/.test(q) && initials(name).includes(q));

const PARTY = {
  더불어민주당: 'dem', 국민의힘: 'ppp', 조국혁신당: 'rebuild', 진보당: 'prog',
  개혁신당: 'reform', 기본소득당: 'basic', 사회민주당: 'sdp',
};
const color = p => `var(--p-${PARTY[p] || 'none'})`;
const party = p => `<span class="party"><i class="dot" style="--c:${color(p)}"></i>${esc(p)}</span>`;

// ---------- 데이터 ----------
const cache = new Map();
function load(name) {
  if (!cache.has(name)) {
    const p = fetch(`data/${name}.json`).then(r => {
      if (!r.ok) throw new Error(`${name}: ${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return cache.get(name);
}
const decode = ({ fields, rows }) => rows.map(r => {
  const b = Object.fromEntries(fields.map((f, i) => [f, r[i]]));
  b.status = statusOf(b.result);
  return b;
});
let allBills;
const loadBills = () => allBills ??= load('bills').then(decode).catch(e => { allBills = null; throw e; });

let meta, org, members, committees, memberById;
async function boot() {
  [meta, org, members, committees] = await Promise.all(['meta', 'org', 'members', 'committees'].map(load));
  memberById = new Map(members.map(m => [m.id, m]));
  // 공식 조직도에 있는 상임위·예결위는 상세 자료가 없어도 목록에 보인다.
  const have = new Set(committees.map(c => c.name));
  const blank = type => name => ({ id: name, name, type, chair: '', vice: [], members: [] });
  committees.push(
    ...org.standing.filter(n => !have.has(n)).map(blank('상임위원회')),
    ...org.standingSpecial.filter(n => !have.has(n)).map(blank('상설특별위원회')),
  );
}
const current = () => members.filter(m => !m.former);
const repCount = m => m.repTotal ?? m.n.reduce((a, b) => a + b, 0);
const findCommittee = name => committees.find(c => c.name === name);
// 이름이 바뀐 위원회는 옛 이름 때 처리된 의안도 함께 본다.
const oldName = c => org.renamed?.[c.name];
const inCommittee = (b, c) => (b.cid && b.cid === c.id) || b.cname === c.name || (!!b.cname && b.cname === oldName(c));
function seatTable() {
  if (meta.sample) return org.seats;
  const by = new Map();
  for (const m of current()) by.set(m.party, (by.get(m.party) || 0) + 1);
  return [...by].sort((a, b) => (a[0] === '무소속') - (b[0] === '무소속') || b[1] - a[1]);
}
const personLink = name => {
  const hit = current().filter(m => m.name === name);
  return hit.length === 1 ? `<a class="link" href="#/member/${esc(hit[0].id)}">${esc(name)}</a>` : esc(name);
};

// ---------- 조각 ----------
const face = m => `<span class="face" aria-hidden="true">${esc(m.name[0])}${webUrl(m.photo || '') ? `<img src="${esc(m.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>`;
const header = (title, back) => `<div class="top">${back ? `<button class="back" data-back="${back}" aria-label="뒤로"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>` : ''}${title ? `<h1 tabindex="-1">${esc(title)}</h1>` : ''}</div>`;
const sampleNotice = text => meta.sample ? `<p class="notice">${text}</p>` : '';
const select = (key, label, options, value) => `<select data-f="${key}" aria-label="${label}" class="${value ? 'on' : ''}"><option value="">${label}</option>${options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;

const memberRow = m => `<li><a href="#/member/${esc(m.id)}">${face(m)}<span class="grow"><strong>${esc(m.name)}</strong>${m.former ? ' <span class="small dim">전직</span>' : ''}<br><span class="small dim">${party(m.party)} · ${esc(m.district)}${m.terms ? ` · ${esc(m.terms)}` : ''}</span></span><span class="num">${num(repCount(m))}<small>대표발의</small></span></a></li>`;

function proposerOf(b) {
  const reps = b.reps.map(id => memberById.get(id)).filter(Boolean);
  return reps.length ? reps.map(m => m.name).join(', ') + ' 대표발의' : b.proposer || b.by;
}
const statusTag = b => `<span class="st ${b.status}">${esc(b.result || STATUS[b.status].label)}</span>`;
const billRow = b => `<li><a class="bill" href="#/bill/${esc(b.no)}"><strong>${esc(b.name)}</strong><span class="meta">${statusTag(b)}<span>${esc(proposerOf(b))}</span><span>${day(b.date)}</span></span>${b.cname ? `<span class="small dim">${esc(b.cname)}</span>` : ''}</a></li>`;

// 긴 목록은 나눠 그린다. 뒤로 돌아왔을 때 같은 길이로 복원되도록 개수를 기억한다.
const shown = new Map();
function drawList(el, items, row, unit) {
  const key = location.hash;
  const n = Math.max(PAGE, shown.get(key) || 0);
  el.innerHTML = `<p class="count" role="status">${num(items.length)}${unit}</p>` + (items.length
    ? `<ul class="rows">${items.slice(0, n).map(row).join('')}</ul>${items.length > n ? `<button class="more">${num(Math.min(PAGE, items.length - n))}${unit} 더 보기</button>` : ''}`
    : `<p class="empty">조건에 맞는 결과가 없습니다.</p>`);
  const more = el.querySelector('.more');
  if (more) more.onclick = () => { shown.set(key, n + PAGE); drawList(el, items, row, unit); };
}

// 검색어·필터를 주소에 담아 두면 뒤로 가기와 공유에서 그대로 살아난다.
function bindFilters(state, update) {
  const changed = () => {
    const qs = new URLSearchParams(Object.entries(state).filter(([, v]) => v)).toString();
    history.replaceState(null, '', location.hash.split('?')[0] + (qs ? `?${qs}` : ''));
    update();
  };
  let timer;
  view.querySelectorAll('[data-f]').forEach(el => {
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      state[el.dataset.f] = el.value;
      if (el.tagName === 'SELECT') { el.classList.toggle('on', !!el.value); changed(); }
      else { clearTimeout(timer); timer = setTimeout(() => el.isConnected && changed(), 120); }
    });
  });
  return changed;
}

// ---------- 홈 ----------
function hemicycle(seats) {
  const total = seats.reduce((a, [, n]) => a + n, 0);
  const radii = Array.from({ length: 8 }, (_, i) => 72 + i * 14);
  const sum = radii.reduce((a, b) => a + b);
  let left = total;
  const dots = radii.flatMap((r, i) => {
    const n = i === radii.length - 1 ? left : Math.round(total * r / sum);
    left -= n;
    return Array.from({ length: n }, (_, k) => {
      const a = Math.PI * (n === 1 ? .5 : k / (n - 1));
      return { a, r, x: 180 - Math.cos(a) * r, y: 178 - Math.sin(a) * r };
    });
  }).sort((p, q) => p.a - q.a || q.r - p.r);
  let i = 0;
  const body = seats.map(([p, n]) => `<g fill="${color(p)}">${dots.slice(i, i += n).map(d => `<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="4.4"/>`).join('')}</g>`).join('');
  return `<svg class="hemi" viewBox="0 0 360 186" role="img" aria-label="정당별 의석: ${seats.map(([p, n]) => `${esc(p)} ${n}석`).join(', ')}">${body}<text x="180" y="160" font-size="38" font-weight="750">${total}</text><text x="180" y="178" font-size="13">제${esc(meta.age)}대 국회 의석</text></svg>`;
}

let installEvent;
async function home() {
  const seats = seatTable();
  view.innerHTML = `${header('국회 한눈에')}
    <input class="search" type="search" enterkeyhint="search" placeholder="의원, 법안, 위원회, 부서 검색" aria-label="통합 검색">
    ${sampleNotice('샘플 데이터입니다. 의원 5명과 최근 법안 일부만 들어 있습니다. 조직도와 의석수는 전체입니다.')}
    ${hemicycle(seats)}
    <ul class="legend">${seats.map(([p, n]) => `<li><a href="#/members?party=${encodeURIComponent(p)}"><i class="dot" style="--c:${color(p)}"></i>${esc(p)}<b>${n}</b></a></li>`).join('')}</ul>
    <h2>최근 발의된 의안 <a href="#/bills">전체 보기</a></h2>
    <div id="recent"><p class="loading">불러오는 중…</p></div>
    <footer>
      <p>자료: 열린국회정보 · ${day(new Date(meta.updatedAt).toLocaleDateString('sv-SE'))} 수집</p>
      <p>공개 자료로 만든 비공식 앱입니다. 국회가 운영하지 않습니다.</p>
      <button class="btn" id="install" hidden style="margin-top:12px">홈 화면에 앱 설치</button>
    </footer>`;
  const box = view.querySelector('.search');
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && box.value.trim()) go(`#/search?q=${encodeURIComponent(box.value.trim())}`); });
  showInstall();
  const el = view.querySelector('#recent');
  const bills = await loadBills();
  el.innerHTML = `<ul class="rows">${bills.slice(0, 5).map(billRow).join('')}</ul>`;
}
function showInstall() {
  const btn = document.getElementById('install');
  if (!btn || !installEvent) return;
  btn.hidden = false;
  btn.onclick = async () => { await installEvent.prompt(); installEvent = null; btn.hidden = true; };
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; showInstall(); });

// ---------- 통합 검색 ----------
function orgUnits() {
  const out = [];
  const walk = (units, path, agency) => units.forEach(u => {
    const item = typeof u === 'string' ? { name: u } : u;
    out.push({ name: item.name, path, agency });
    if (item.units) walk(item.units, [...path, item.name], agency);
  });
  for (const a of org.agencies) { out.push({ name: a.name, path: [], agency: a }); walk(a.units, [a.name], a); }
  return out;
}
async function search(_, params) {
  const state = { q: params.get('q') || '' };
  view.innerHTML = `${header('검색', '#/')}<input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="의원, 법안, 위원회, 부서 검색" aria-label="통합 검색"><div id="out"><p class="loading">불러오는 중…</p></div>`;
  const out = view.querySelector('#out');
  const alive = guard();
  const bills = await loadBills();
  if (!alive()) return;
  const units = orgUnits();
  const update = () => {
    const q = squash(state.q);
    if (!q) { out.innerHTML = '<p class="empty">이름 초성(예: ㄱㅅㅎ)으로도 찾을 수 있습니다.</p>'; return; }
    const block = (title, hits, row, link, max = 5) => hits.length ? `<h2>${title} ${num(hits.length)} ${hits.length > max && link ? `<a href="${link}">모두 보기</a>` : ''}</h2><ul class="rows">${hits.slice(0, max).map(row).join('')}</ul>` : '';
    const e = encodeURIComponent(state.q);
    out.innerHTML = block('의원', members.filter(m => nameHit(m.name, q) || squash(m.district).includes(q)), memberRow, `#/members?q=${e}`)
      + block('위원회', committees.filter(c => squash(c.name).includes(q)), committeeRow, '', 40)
      + block('조직', units.filter(u => squash(u.name).includes(q)), u => `<li><a href="#/org?q=${encodeURIComponent(u.name)}"><span class="grow"><strong>${esc(u.name)}</strong><br><span class="small dim">${esc(u.path.join(' › ') || '국회 소속기관')}</span></span></a></li>`, `#/org?q=${e}`)
      + block('의안', bills.filter(b => billHit(b, q)), billRow, `#/bills?q=${e}`)
      || '<p class="empty">검색 결과가 없습니다.</p>';
  };
  bindFilters(state, update);
  update();
}

// ---------- 의원 ----------
const region = m => m.district.split(' ')[0];
function membersPage(_, params) {
  const state = Object.fromEntries(['q', 'party', 'cmt', 'area', 'sort'].map(k => [k, params.get(k) || '']));
  const live = current();
  const uniq = f => [...new Set(live.flatMap(f))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  view.innerHTML = `${header('국회의원')}
    <input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="이름, 초성, 지역구" aria-label="의원 검색">
    <div class="filters">${select('party', '정당', seatTable().map(s => s[0]), state.party)}${select('cmt', '위원회', uniq(m => m.committees), state.cmt)}${select('area', '지역', uniq(region), state.area)}${select('sort', '이름순', [['rep', '대표발의 많은 순'], ['former', '전직 의원']], state.sort)}</div>
    ${sampleNotice('샘플 데이터라 5명만 보입니다.')}<div id="out"></div>`;
  const out = view.querySelector('#out');
  const update = () => {
    const q = squash(state.q);
    const hits = members.filter(m => !!m.former === (state.sort === 'former')
      && (!q || nameHit(m.name, q) || squash(m.district).includes(q))
      && (!state.party || m.party === state.party)
      && (!state.cmt || m.committees.includes(state.cmt))
      && (!state.area || region(m) === state.area));
    hits.sort((a, b) => (state.sort === 'rep' && repCount(b) - repCount(a)) || a.name.localeCompare(b.name, 'ko'));
    drawList(out, hits, memberRow, '명');
  };
  bindFilters(state, update);
  update();
}

function statusKey(counts, active) {
  const total = counts.reduce((a, b) => a + b, 0);
  return `<div class="bar" aria-hidden="true">${STATUS_KEYS.map((k, i) => counts[i] ? `<i style="flex:${counts[i]};background:var(--${k})"></i>` : '').join('')}</div>
    <div class="key">${STATUS_KEYS.map((k, i) => `<button data-st="${k}" aria-pressed="${active === k}" title="${STATUS[k].note}"><b>${num(counts[i])}</b><i class="dot" style="--c:var(--${k})"></i>${STATUS[k].label}</button>`).join('')}</div>`;
}
const countStatus = bills => STATUS_KEYS.map(k => bills.filter(b => b.status === k).length);

// 의원·위원회 상세가 함께 쓰는 의안 목록: 상태 버튼 + 이름 검색
function billPanel(el, bills, state, sync) {
  el.innerHTML = `<div style="margin-top:18px">${statusKey(countStatus(bills), state.st)}</div><p class="small dim">대안반영은 법안 내용이 위원회 대안 등에 합쳐져 반영된 경우입니다.</p>
    <input class="search" type="search" value="${esc(state.q)}" placeholder="법안 이름으로 찾기" aria-label="법안 이름으로 찾기"><div class="list"></div>`;
  const draw = () => {
    const q = squash(state.q);
    drawList(el.querySelector('.list'), bills.filter(b => (!state.st || b.status === state.st) && (!q || squash(b.name).includes(q))), billRow, '건');
  };
  el.querySelectorAll('[data-st]').forEach(btn => btn.onclick = () => {
    state.st = state.st === btn.dataset.st ? '' : btn.dataset.st;
    el.querySelectorAll('[data-st]').forEach(x => x.setAttribute('aria-pressed', x.dataset.st === state.st));
    sync(); draw();
  });
  el.querySelector('.search').oninput = e => { state.q = e.target.value; sync(); draw(); };
  draw();
}

function tabs(items, state, render) {
  const el = view.querySelector('.seg');
  el.setAttribute('role', 'tablist');
  el.innerHTML = items.map(([k, t]) => `<button role="tab" data-tab="${k}">${t}</button>`).join('');
  const sync = () => {
    const qs = new URLSearchParams(Object.entries(state).filter(([, v]) => v)).toString();
    history.replaceState(null, '', location.hash.split('?')[0] + (qs ? `?${qs}` : ''));
  };
  const panel = view.querySelector('#panel');
  const show = async () => {
    el.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === state.tab));
    const tab = state.tab;
    panel.innerHTML = '<p class="loading">불러오는 중…</p>';
    // 불러오는 사이 다른 탭이나 화면으로 옮겼으면 그리지 않는다.
    const alive = () => state.tab === tab && panel.isConnected;
    try { await render(tab, panel, sync, alive); } catch (e) { if (alive()) panel.innerHTML = failed(e); }
  };
  el.querySelectorAll('button').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; state.st = state.q = ''; sync(); show(); });
  return show();
}
const panelState = (params, tab) => ({ tab: params.get('tab') || tab, st: params.get('st') || '', q: params.get('q') || '' });

async function memberPage(id, params) {
  const m = memberById.get(id);
  if (!m) return missing('의원을 찾을 수 없습니다.', '#/members');
  const home = webUrl(m.home);
  view.innerHTML = `${header('', '#/members')}
    <div class="who">${face(m)}<div><h1 tabindex="-1">${esc(m.name)} <span class="small dim" style="font-weight:400">${esc(m.hanja)}</span></h1>
      <p>${party(m.party)}</p><p class="dim">${esc(m.district)}${m.terms ? ` · ${esc(m.terms)}` : ''}${m.former ? ' · 전직' : ''}</p>${m.room ? `<p class="dim small">${esc(m.room)}</p>` : ''}</div></div>
    ${m.committees.length ? `<div class="chips">${m.committees.map(n => { const c = findCommittee(n); return `<a href="${c ? `#/committee/${encodeURIComponent(c.id)}` : `#/members?cmt=${encodeURIComponent(n)}`}">${esc(n)}</a>`; }).join('')}</div>` : ''}
    ${m.former ? '' : `<div class="actions">${m.tel ? `<a href="tel:${esc(m.tel.split(/[ (,]/)[0])}">의원실 전화</a>` : ''}${m.email ? `<a href="mailto:${esc(m.email)}">이메일</a>` : ''}${home ? `<a href="${esc(home)}" target="_blank" rel="noopener noreferrer">홈페이지</a>` : ''}</div>`}
    <div class="seg"></div><div id="panel"></div>`;
  const state = panelState(params, 'rep');
  await tabs([['rep', `대표발의 ${num(repCount(m))}`], ['co', `공동발의 ${meta.sample ? '' : num(m.co)}`], ['bio', '약력']], state, async (tab, panel, sync, alive) => {
    if (tab === 'co') {
      const [bills, co] = await Promise.all([loadBills(), load('cosponsors')]);
      if (!alive()) return;
      const i = co.members.indexOf(id);
      return billPanel(panel, bills.filter(b => co.bills[b.no]?.includes(i)), state, sync);
    }
    const own = await load(`members/${id}`);
    if (!alive()) return;
    if (tab === 'bio') { panel.innerHTML = own.bio ? `<p class="bio">${esc(own.bio)}</p>` : '<p class="empty">등록된 약력이 없습니다.</p>'; return; }
    billPanel(panel, decode(own.bills), state, sync);
    if (meta.sample && m.repTotal) panel.insertAdjacentHTML('afterbegin', `<p class="notice">전체 ${num(m.repTotal)}건 중 최근 ${own.bills.rows.length}건만 담긴 샘플입니다.</p>`);
  });
}

// ---------- 의안 ----------
const billHit = (b, q) => squash(b.name).includes(q) || b.no === q || squash(proposerOf(b)).includes(q);
async function billsPage(_, params) {
  const state = Object.fromEntries(['q', 'st', 'kind', 'by', 'cmt'].map(k => [k, params.get(k) || '']));
  view.innerHTML = `${header('법안·의안')}<p class="loading">의안 목록을 불러오는 중…</p>`;
  const alive = guard();
  const bills = await loadBills();
  if (!alive()) return;
  const uniq = k => [...new Set(bills.map(b => b[k]))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  view.innerHTML = `${header('법안·의안')}
    <input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="법안 이름, 대표발의자, 의안번호" aria-label="의안 검색">
    <div class="filters">${select('st', '처리 상태', STATUS_KEYS.map(k => [k, STATUS[k].label]), state.st)}${select('cmt', '소관위원회', uniq('cname'), state.cmt)}${select('kind', '의안 종류', uniq('kind'), state.kind)}${select('by', '제안자', uniq('by'), state.by)}</div>
    ${sampleNotice('샘플 데이터라 일부 법안만 보입니다.')}<div id="out"></div>`;
  const update = () => {
    const q = squash(state.q);
    drawList(view.querySelector('#out'), bills.filter(b => (!state.st || b.status === state.st) && (!state.cmt || b.cname === state.cmt)
      && (!state.kind || b.kind === state.kind) && (!state.by || b.by === state.by) && (!q || billHit(b, q))), billRow, '건');
  };
  bindFilters(state, update);
  update();
}

async function billPage(no) {
  view.innerHTML = `${header('', '#/bills')}<p class="loading">불러오는 중…</p>`;
  const alive = guard();
  const [bills, co] = await Promise.all([loadBills(), load('cosponsors')]);
  if (!alive()) return;
  const b = bills.find(x => x.no === no);
  if (!b) return missing('의안을 찾을 수 없습니다.', '#/bills');
  const c = committees.find(x => inCommittee(b, x));
  const reps = b.reps.map(id => memberById.get(id)).filter(Boolean);
  const others = (co.bills[no] || []).map(i => memberById.get(co.members[i])).filter(Boolean);
  const person = m => `<a href="#/member/${esc(m.id)}"><i class="dot" style="--c:${color(m.party)}"></i>${esc(m.name)}</a>`;
  const step = (name, date, note = '') => `<li class="${date ? 'ok' : ''}"><strong>${name}</strong>${note ? ` · ${esc(note)}` : ''}<br><span class="small">${day(date) || '아직 없음'}</span></li>`;
  view.innerHTML = `${header('', '#/bills')}
    <h1 tabindex="-1" style="font-size:22px">${esc(b.name)}</h1>
    <p style="margin-top:8px">${statusTag(b)} <span class="dim small">${esc(STATUS[b.status].note)}</span></p>
    <dl class="facts"><div><dt>의안번호</dt><dd>${esc(b.no)}</dd></div><div><dt>종류</dt><dd>${esc(b.kind)}</dd></div><div><dt>제안자</dt><dd>${esc(b.proposer || b.by)}</dd></div>
      <div><dt>소관위</dt><dd>${c ? `<a class="link" href="#/committee/${encodeURIComponent(c.id)}">${esc(b.cname)}</a>` : esc(b.cname || '아직 정해지지 않음')}</dd></div></dl>
    ${reps.length ? `<h2>대표발의</h2><ul class="rows">${reps.map(memberRow).join('')}</ul>` : ''}
    ${others.length ? `<h2>공동발의 ${meta.sample ? '' : others.length}</h2>${sampleNotice('샘플에 있는 의원만 보입니다.')}<div class="people">${others.map(person).join('')}</div>` : ''}
    <h2>처리 과정</h2><ol class="steps">${step('제안', b.date)}${b.kind === '법률안' ? step('위원회 회부', b.referred) + step('위원회 처리', b.reviewed) : ''}${b.done || !b.result ? step('최종 처리', b.done, b.result) : `<li class="ok"><strong>최종 처리</strong> · ${esc(b.result)}</li>`}</ol>
    <a class="btn primary" target="_blank" rel="noopener noreferrer" href="https://likms.assembly.go.kr/bill/billDetail.do?billId=${encodeURIComponent(b.id)}">원문과 제안이유 보기</a>
    <p class="small dim" style="margin-top:8px">국회 의안정보시스템으로 이동합니다.</p>`;
}

// ---------- 위원회 ----------
const committeeRow = c => `<li><a href="#/committee/${encodeURIComponent(c.id)}"><span class="grow"><strong>${esc(c.name)}</strong>${c.chair ? `<br><span class="small dim">위원장 ${esc(c.chair)}</span>` : ''}</span>${c.count ? `<span class="num">${num(c.count)}<small>위원</small></span>` : ''}</a></li>`;
function committeesPage() {
  const types = [...new Set(committees.map(c => c.type))];
  view.innerHTML = `${header('위원회')}${sampleNotice('샘플 데이터라 위원장·간사는 일부 위원회만 보입니다.')}
    ${types.map(t => { const v = committees.filter(c => c.type === t); return `<h2>${esc(t)} ${v.length}</h2><ul class="rows">${v.map(committeeRow).join('')}</ul>`; }).join('')}`;
}
async function committeePage(id, params) {
  const c = committees.find(x => x.id === id);
  if (!c) return missing('위원회를 찾을 수 없습니다.', '#/committees');
  const parse = s => { const [, name, p] = s.match(/^(.*?)\s*\((.*)\)$/) || [, s, '']; return `${personLink(name)}${p ? ` <span class="small dim">${party(p)}</span>` : ''}`; };
  view.innerHTML = `${header(c.name, '#/committees')}
    <dl class="facts"><div><dt>구분</dt><dd>${esc(c.type)}</dd></div>${oldName(c) ? `<div><dt>옛 이름</dt><dd>${esc(oldName(c))} <span class="dim small">그때 처리된 의안도 포함</span></dd></div>` : ""}${c.chair ? `<div><dt>위원장</dt><dd>${parse(c.chair)}</dd></div>` : ''}${c.vice.length ? `<div><dt>간사</dt><dd>${c.vice.map(parse).join('<br>')}</dd></div>` : ''}${c.count ? `<div><dt>위원</dt><dd>${num(c.count)}명${c.limit ? ` <span class="dim small">정원 ${num(c.limit)}명</span>` : ''}</dd></div>` : ''}</dl>
    <div class="seg"></div><div id="panel"></div>`;
  const state = panelState(params, 'people');
  await tabs([['people', '위원 명단'], ['bills', '소관 의안']], state, async (tab, panel, sync, alive) => {
    if (tab === 'bills') {
      const bills = await loadBills();
      if (alive()) billPanel(panel, bills.filter(b => inCommittee(b, c)), state, sync);
      return;
    }
    const rank = r => r === '위원장' ? 0 : r === '간사' ? 1 : 2;
    // 명단 자료가 없으면 의원 정보의 소속 위원회로 찾는다.
    const list = c.members.length ? c.members.map(([mid, role, name, p]) => ({ m: memberById.get(mid), role, name, p }))
      : current().filter(m => m.committees.includes(c.name)).map(m => ({ m, role: '', name: m.name, p: m.party }));
    list.sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name, 'ko'));
    panel.innerHTML = sampleNotice('샘플에 있는 의원만 보입니다.') + (list.length ? `<ul class="rows">${list.map(({ m, role, name, p }) => {
      const body = `${face(m || { name })}<span class="grow"><strong>${esc(name)}</strong>${rank(role) < 2 ? ` <span class="small" style="color:var(--accent);font-weight:700">${esc(role)}</span>` : ''}<br><span class="small dim">${party(p)}${m ? ` · ${esc(m.district)}` : ''}</span></span>`;
      return `<li>${m ? `<a href="#/member/${esc(m.id)}">${body}</a>` : `<div>${body}</div>`}</li>`;
    }).join('')}</ul>` : '<p class="empty">표시할 위원이 없습니다.</p>');
  });
}

// ---------- 조직 ----------
function orgPage(_, params) {
  const state = { q: params.get('q') || '' };
  const seats = seatTable();
  const total = seats.reduce((a, [, n]) => a + n, 0);
  const tops = a => a.units.flatMap(u => u.group ? u.units : [u]);
  const groups = seats.filter(([p, n]) => n >= 20 && p !== '무소속').length;
  view.innerHTML = `${header('국회 조직')}
    <div class="chart"><div class="upper">
      <div class="lead-row"><div class="node lead"><b>국회의장</b>${personPlain(org.speaker)}</div><div class="node aide">의장비서실</div></div><div class="stem"></div>
      <div class="node"><b>국회부의장</b>${org.viceSpeakers.map(personPlain).join(' · ')}</div><div class="stem"></div>
      <div class="branch" style="--n:3">
        <a class="node" href="#/members"><b>본회의</b>의원 ${total}명</a>
        <a class="node" href="#/committees"><b>위원회</b>상임위 ${org.standing.length}개</a>
        <a class="node" href="#/"><b>교섭단체</b>${groups}개</a>
      </div>
      <p class="cap">의장 소속·출연 기관</p></div>
      <div class="tiles">${org.agencies.map(a => `<button class="node" data-open="${a.id}"><b>${esc(a.name)}</b>${a.affiliated ? '출연기관' : `부서 ${tops(a).length}개`}</button>`).join('')}</div>
    </div>
    <h2>기관별 실·국·과</h2>
    <input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="부서 이름으로 찾기" aria-label="부서 이름으로 찾기">
    <div style="text-align:right"><button class="btn" id="all" style="border:0;color:var(--accent);padding-right:0">모두 펼치기</button></div>
    <div id="out"></div>
    <footer><p>조직 자료: 각 기관 공식 조직도, ${day(org.checkedAt)} 확인</p>${org.sources.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join('')}</footer>`;

  const out = view.querySelector('#out'), all = view.querySelector('#all');
  const label = () => { all.textContent = out.querySelector('details:not([open])') ? '모두 펼치기' : '모두 접기'; };
  const update = () => {
    const q = squash(state.q);
    const hit = n => q && squash(n).includes(q);
    const text = n => { const i = q ? n.indexOf(state.q.trim()) : -1; return i < 0 ? esc(n) : `${esc(n.slice(0, i))}<mark>${esc(n.slice(i, i + state.q.trim().length))}</mark>${esc(n.slice(i + state.q.trim().length))}`; };
    const unit = (u, whole) => {
      if (u.group) {
        const inner = u.units.map(x => unit(x, whole || hit(u.name))).join('');
        return inner && `<p class="group">${text(u.name)}</p>${inner}`;
      }
      const kids = u.units || [];
      const show = !q || whole || hit(u.name) ? kids : kids.filter(hit);
      if (q && !whole && !hit(u.name) && !show.length) return '';
      const note = u.note ? `<span class="small dim" style="font-weight:400">${esc(u.note)}</span>` : '';
      return kids.length
        ? `<details class="unit"${q ? ' open' : ''}><summary><span>${text(u.name)}</span><span class="small dim" style="font-weight:400">${kids.length}</span></summary>${note}<ul>${show.map(k => `<li>${text(k)}</li>`).join('')}</ul></details>`
        : `<div class="leaf">${text(u.name)} ${note}</div>`;
    };
    out.innerHTML = org.agencies.map(a => {
      const whole = hit(a.name);
      const body = a.units.map(u => unit(u, whole)).join('');
      if (q && !whole && !body) return '';
      const n = tops(a).length;
      return `<details class="agency" id="a-${a.id}"${q ? ' open' : ''}><summary><span><b>${text(a.name)}</b><br><span class="small dim">${a.affiliated ? '국회 출연기관' : `${esc(a.head)}${a.headName ? ` ${esc(a.headName)}` : ''} · 주요 부서 ${n}개`}</span></span></summary>
        <div class="body"><p class="small" style="margin-bottom:6px">${esc(a.role)}</p>${body}${a.url ? `<p style="margin-top:12px"><a class="link" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">공식 누리집 열기</a></p>` : ''}</div></details>`;
    }).join('') || '<p class="empty">일치하는 부서가 없습니다.</p>';
    label();
  };
  view.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
    if (state.q) { state.q = view.querySelector('.search').value = ''; changed(); }
    const d = document.getElementById('a-' + b.dataset.open);
    d.open = true;
    d.scrollIntoView({ block: 'start' });
  });
  out.addEventListener('toggle', label, true);
  all.onclick = () => { const open = !!out.querySelector('details:not([open])'); out.querySelectorAll('details').forEach(d => d.open = open); };
  const changed = bindFilters(state, update);
  update();
}
const personPlain = name => {
  const hit = current().filter(m => m.name === name);
  return hit.length === 1 ? `<a href="#/member/${esc(hit[0].id)}" style="text-decoration:underline">${esc(name)}</a>` : esc(name);
};

// ---------- 화면 전환 ----------
const failed = e => { console.error(e); return `<p class="empty">자료를 불러오지 못했습니다.<br>인터넷 연결을 확인해 주세요.</p><button class="more" onclick="location.reload()">다시 시도</button>`; };
const missing = (text, back) => { view.innerHTML = `${header('', back)}<p class="empty">${text}</p>`; };
const routes = {
  '': [home, 'home'], search: [search, 'home'],
  members: [membersPage, 'members'], member: [memberPage, 'members'],
  bills: [billsPage, 'bills'], bill: [billPage, 'bills'],
  committees: [committeesPage, 'committees'], committee: [committeePage, 'committees'],
  org: [orgPage, 'org'],
};

let turn = 0, forward = false, depth = 0; // depth: 앱 안에서 뒤로 갈 수 있는 화면 수
const guard = () => { const t = turn; return () => t === turn; };
const scrolls = new Map();
history.scrollRestoration = 'manual';

function leave() { scrolls.set(location.hash, scrollY); forward = true; depth++; }
function go(hash) { leave(); location.hash = hash; }

async function render() {
  const t = ++turn;
  const isForward = forward;
  forward = false;
  if (!isForward) depth = Math.max(0, depth - 1);
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = path.split('/');
  const [page, tab] = routes[name] || routes[''];
  document.querySelectorAll('#tabs a').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const y = isForward ? 0 : scrolls.get(location.hash) || 0;
  if (isForward) shown.delete(location.hash);
  scrollTo(0, 0);
  try { await page(decodeURIComponent(id || ''), new URLSearchParams(qs)); }
  catch (e) { if (t === turn) view.innerHTML = failed(e); }
  if (t !== turn) return;
  const h1 = view.querySelector('h1');
  document.title = h1 && name ? `${h1.firstChild.textContent.trim()} · 국회 한눈에` : '국회 한눈에';
  if (isForward) h1?.focus({ preventScroll: true });
  scrollTo(0, y);
}

document.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#/"]');
  if (link) { if (link.getAttribute('href') !== location.hash) leave(); else scrollTo(0, 0); }
  const back = e.target.closest('[data-back]');
  if (back) { if (depth > 0) history.back(); else go(back.dataset.back); }
});
// 사진을 받을 수 없으면 이름 첫 글자가 대신 보인다.
document.addEventListener('error', e => { if (e.target.matches?.('.face img')) e.target.remove(); }, true);
addEventListener('hashchange', render);

try { await boot(); await render(); } catch (e) { view.innerHTML = failed(e); }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
