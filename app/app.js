import { STATUS, STATUS_KEYS, statusOf } from './status.js';
import { TOPICS, topicById, topicsOf, readInterests, saveInterests, isMine } from './topics.js';
import { gistOf, parseSummary } from './summary.js';
import { findInside, snippet, terms } from './search.js';
import { basicsHtml, learnNav, processHtml } from './learn.js';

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
// 업데이트를 누른 뒤 10분(서버가 정한 브라우저 보관 시간) 동안은 데이터도 서버에 새로 확인한다.
const kept = (store, key, value) => { try { if (value === undefined) return globalThis[store].getItem(key); globalThis[store].setItem(key, value); } catch { return null; } }; // 저장이 막힌 브라우저에서도 앱은 열리게
const fetchMode = Date.now() - Number(kept('localStorage', 'updatedAt')) < 600000 ? 'no-cache' : 'default';
function load(name) {
  if (!cache.has(name)) {
    const p = fetch(`data/${name}.json`, { cache: fetchMode }).then(r => {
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
const total = n => n.reduce((a, b) => a + b, 0);

// '관심분야만 보기'가 켜져 있으면 모든 목록과 집계를 관심분야 의안만으로 다시 만든다.
// 분야·낱말은 셀 의안을, 상임위는 보여줄 의원을 정한다. 의안 목록에는 그 의원들이 대표발의한 것만 남긴다.
// focus: { key, picked, ids: 관심 상임위 소속 의원(없으면 null), pool: 분야 의안, bills: 목록에 보일 의안,
//          rep: Map(의원 → 상태별 대표발의), co: Map(의원 → 공동발의), cmt: Map(위원회 → 상태별) }
let focus = null;
const readPicks = () => { const v = readInterests(); return { ...v, cmts: v.cmts.filter(findCommittee) }; };
const byTopic = v => v.topics.length + v.words.length > 0;
const hasPicks = v => byTopic(v) || v.cmts.length > 0;
const cmtMembers = v => v.cmts.length ? new Set(current().filter(m => m.committees.some(c => v.cmts.includes(c))).map(m => m.id)) : null;
const matcher = v => { const topic = byTopic(v), ids = cmtMembers(v); return b => (!topic || isMine(b, v)) && (!ids || b.reps.some(id => ids.has(id))); };
async function prepareFocus() {
  const picked = readPicks();
  if (!picked.only || !hasPicks(picked)) { focus = null; return; }
  const key = JSON.stringify(picked);
  if (focus?.key === key) return;
  const [all, cos] = await Promise.all([loadBills(), load('cosponsors')]);
  const pool = byTopic(picked) ? all.filter(b => isMine(b, picked)) : all, ids = cmtMembers(picked);
  const bills = ids ? pool.filter(b => b.reps.some(id => ids.has(id))) : pool;
  const zero = () => STATUS_KEYS.map(() => 0);
  const rep = new Map(), co = new Map(), cmt = new Map(committees.map(c => [c.id, zero()]));
  for (const b of pool) {
    const s = STATUS_KEYS.indexOf(b.status);
    for (const id of b.reps) { if (!rep.has(id)) rep.set(id, zero()); rep.get(id)[s]++; }
    for (const i of cos.bills[b.no] || []) co.set(cos.members[i], (co.get(cos.members[i]) || 0) + 1);
    for (const c of committees) if (inCommittee(b, c)) cmt.get(c.id)[s]++;
  }
  focus = { key, picked, ids, pool, bills, rep, co, cmt };
}
const inPool = bills => focus && byTopic(focus.picked) ? bills.filter(b => isMine(b, focus.picked)) : bills;
const listBills = async () => focus ? focus.bills : loadBills();
const poolBills = async () => focus ? focus.pool : loadBills();
const shownMembers = () => focus?.ids ? current().filter(m => focus.ids.has(m.id)) : current();
const repCount = m => focus ? total(focus.rep.get(m.id) || []) : m.repTotal ?? total(m.n);
// 반영법안: 대표발의한 의안 가운데 가결됐거나 대안에 반영된 것
const doneCount = m => { const n = focus ? focus.rep.get(m.id) || [] : m.n; return (n[STATUS_KEYS.indexOf('passed')] || 0) + (n[STATUS_KEYS.indexOf('merged')] || 0); };
const coCount = m => focus ? focus.co.get(m.id) || 0 : m.co;
const cmtCount = c => focus ? focus.cmt.get(c.id) || [] : c.n || [];
const shortCmt = n => n.replace(/위원회$/, '');
const pickedNames = v => [...v.cmts.map(c => `${shortCmt(c)}위`), ...v.topics.map(id => topicById.get(id).name), ...v.words];
const FOCUS_PAGES = new Set(['', 'search', 'members', 'member', 'bills', 'committees', 'committee', 'process']);
let routeName = '';
const focusBar = () => {
  if (!focus || !FOCUS_PAGES.has(routeName)) return '';
  const names = pickedNames(focus.picked);
  return `<div class="focus-bar"><a href="#/settings"><b>관심분야만 보는 중</b><span>${esc(names.slice(0, 2).join(', '))}${names.length > 2 ? ` 외 ${names.length - 2}개` : ''}</span></a><button data-unfocus>전체 보기</button></div>`;
};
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
const header = (title, back) => `<div class="top">${back ? `<button class="back" data-back="${back}" aria-label="뒤로"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>` : ''}${title ? `<h1 tabindex="-1">${routeName === '' ? '<svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17a9 9 0 0 1 18 0M8 17a4 4 0 0 1 8 0M2 21h20"/></svg>' : ''}<span>${esc(title)}</span></h1>` : ''}<span class="tools"><button class="update" data-update aria-label="업데이트" title="업데이트"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.500-5.800M20 3.500V8h-4.500"/></svg>${routeName === '' ? '업데이트' : ''}</button>${routeName === '' ? '<a class="gear" href="#/settings" aria-label="설정"><svg viewBox="0 0 24 24"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg></a>' : ''}</span></div>${focusBar()}`;
const loading = '<div class="skel" role="status" aria-label="불러오는 중"><i></i><i></i><i></i></div>';
// 항상 보이는 정렬 버튼
const segment = (label, options, value) => `<div class="sub segment" role="group" aria-label="${label}">${options.map(([k, t]) => `<button data-s="${k}" aria-pressed="${k === value}">${t}</button>`).join('')}</div>`;
function bindSegment(root, pick) {
  root.querySelectorAll('.segment [data-s]').forEach((b, _, all) => b.onclick = () => { all.forEach(x => x.setAttribute('aria-pressed', x === b)); pick(b.dataset.s); });
}
const sampleNotice = text => meta.sample ? `<p class="notice">${text}</p>` : '';
const select = (key, label, options, value) => `<select data-f="${key}" aria-label="${label}" class="${value ? 'on' : ''}"><option value="">${label}</option>${options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;

const memberRowOf = (count, label, { rank, top, role } = {}) => m => `<li><a href="#/member/${esc(m.id)}">${rank ? `<span class="rank${rank.get(m) <= 3 ? ' hi' : ''}"><span class="sr">순위 </span>${rank.get(m)}</span>` : ''}${face(m)}<span class="grow"><strong>${esc(m.name)}</strong>${m.terms ? ` <span class="terms">${esc(m.terms)}</span>` : ''}${m.former ? ' <span class="tag">전직</span>' : ''}${role?.(m) ? ` <span class="tag on">${esc(role(m))}</span>` : ''}<span class="sub-line">${party(m.party)} · ${esc(m.district)}</span>${top ? `<span class="meter" aria-hidden="true"><i style="width:${(count(m) / top * 100).toFixed(1)}%"></i></span>` : ''}</span><span class="num">${num(count(m))}<small>${label}</small></span></a></li>`;
const COUNTS = { rep: [m => repCount(m), '대표발의'], done: [m => doneCount(m), '반영법안'], co: [m => coCount(m), '공동발의'] };
const SORTS = [['rep', '대표발의순'], ['done', '반영법안순'], ['co', '공동발의순']];
const sortNote = sort => sort === 'done' ? '<p class="small dim sort-note">대표발의한 의안 가운데 가결됐거나 대안에 반영된 건수입니다.</p>' : '';
const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
// 많은 순으로 세우고 순위를 붙인다. 건수가 같으면 같은 순위다.
function ranked(list, sort, extra) {
  const [count, label] = COUNTS[sort];
  const sorted = [...list].sort((a, b) => count(b) - count(a) || byName(a, b));
  const rank = new Map();
  sorted.forEach((m, i) => rank.set(m, i && count(sorted[i - 1]) === count(m) ? rank.get(sorted[i - 1]) : i + 1));
  return { list: sorted, rank, row: memberRowOf(count, label, { rank, top: sorted.length ? count(sorted[0]) : 0, ...extra }) };
}
const memberRow = memberRowOf(...COUNTS.rep);

function proposerOf(b) {
  const reps = b.reps.map(id => memberById.get(id)).filter(Boolean);
  return reps.length ? reps.map(m => m.name).join(', ') + ' 대표발의' : b.proposer || b.by;
}
const statusTag = b => `<span class="st ${b.status}">${esc(b.result || STATUS[b.status].label)}</span>`;
// 핵심 내용은 화면에 들어올 때 읽어 온다(의원별 목록에는 이미 들어 있다).
const gistSlot = b => b.gist ? `<span class="gist">${esc(b.gist)}</span>` : b.gist === undefined && b.kind === '법률안' ? `<span class="gist wait" data-gist="${esc(b.no)}"></span>` : '';
const billRowOf = slot => { const row = b => `<li><a class="card bill" href="#/bill/${esc(b.no)}"><span class="meta">${statusTag(b)}${b.cname ? `<span>${esc(b.cname)}</span>` : ''}</span><strong>${esc(b.name)}</strong>${slot(b)}<span class="meta"><span>${esc(proposerOf(b))}</span><span>${day(b.date)}</span></span></a></li>`; row.cards = true; return row; };
const billRow = billRowOf(gistSlot);
const foundRow = (q, ids) => Object.assign(billRowOf(b => ids.has(b.no) ? `<span class="gist wait" data-gist="${esc(b.no)}" data-q="${esc(q)}"></span>` : gistSlot(b)), { found: ids.size > 0 });
// 내용에 검색어가 든 의안번호. 색인을 못 읽으면 null.
const inside = q => findInside(q, i => load(`index/${i}`), meta.age * 100000)
  .then(ids => { wrong.get(q)?.forEach(no => ids.delete(no)); return ids; })
  .catch(e => { console.warn('내용 검색 실패', e); return null; });
// 색인은 세 글자 단위라 드물게 검색어가 없는 의안이 섞인다. 카드를 보여줄 때 원문과 대조해 목록과 건수에서 뺀다.
const wrong = new Map();
const counted = n => `<span data-found>${num(n)}</span>`;
function dropWrong(el, no, q) {
  if (!wrong.has(q)) wrong.set(q, new Set());
  wrong.get(q).add(no);
  el.closest('li').remove();
  view.querySelectorAll('[data-found]').forEach(x => { x.textContent = num(x.textContent.replace(/\D/g, '') - 1); });
}
const NO_INDEX = '<p class="small dim hid">내용 검색 자료를 불러오지 못해 이름과 발의자에서만 찾았습니다.</p>';
const shard = no => no.slice(0, 5);
const gistWatch = new IntersectionObserver(entries => {
  for (const { isIntersecting, target: el } of entries) {
    if (!isIntersecting) continue;
    gistWatch.unobserve(el);
    const { gist: no, q } = el.dataset;
    if (q) {
      load(`text/${shard(no)}`).then(t => {
        const found = t[no] && snippet(t[no], q);
        if (!el.isConnected) return;
        if (!found) return dropWrong(el, no, q);
        el.innerHTML = found.map(([s, hit]) => hit ? `<mark>${esc(s)}</mark>` : esc(s)).join('');
        el.classList.remove('wait');
      }).catch(() => el.remove());
      continue;
    }
    load(`gist/${shard(no)}`).then(g => { if (g[no]) { el.textContent = g[no]; el.classList.remove('wait'); } else el.remove(); }, () => el.remove());
  }
}, { rootMargin: '500px 0px' });
const watchGists = el => el.querySelectorAll('[data-gist]').forEach(x => gistWatch.observe(x));
const billCards = bills => `<ul class="cards">${bills.map(billRow).join('')}</ul>`;

// 긴 목록은 나눠 그린다. 뒤로 돌아왔을 때 같은 길이로 복원되도록 개수를 기억한다.
const shown = new Map();
function drawList(el, items, row, unit, { top = '', end = '' } = {}) {
  const key = location.hash;
  const n = Math.max(PAGE, shown.get(key) || 0);
  el.innerHTML = top + `<p class="count" role="status">${row.found ? counted(items.length) : num(items.length)}${unit}</p>` + (items.length
    ? `<ul class="${row.cards ? 'cards' : 'rows'}">${items.slice(0, n).map(row).join('')}</ul>${items.length > n ? `<button class="more">${num(Math.min(PAGE, items.length - n))}${unit} 더 보기</button>` : ''}`
    : `<p class="empty">조건에 맞는 결과가 없습니다.</p>`) + end;
  watchGists(el);
  const more = el.querySelector('.more');
  if (more) more.onclick = () => { shown.set(key, n + PAGE); drawList(el, items, row, unit, { top, end }); };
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
  const seats = seatTable(), top = ranked(shownMembers(), 'rep');
  view.innerHTML = `${header('국회 한눈에')}
    <input class="search" type="search" enterkeyhint="search" placeholder="의원, 법안 내용, 위원회, 부서 검색" aria-label="통합 검색">
    ${sampleNotice('샘플 데이터입니다. 의원 5명과 최근 법안 일부만 들어 있습니다. 조직도와 의석수는 전체입니다.')}
    <section id="mine"></section>
    <h2>${focus ? '관심분야 의안 현황' : `제${esc(meta.age)}대 의안 현황`}</h2>
    <section class="panel" id="stats">${loading}</section>
    <h2>대표발의 많은 의원 <a href="#/members?sort=rep">전체 순위</a></h2>
    ${top.list.length ? `<ul class="rows">${top.list.slice(0, 5).map(top.row).join('')}</ul>` : '<p class="empty">해당하는 의원이 없습니다.</p>'}
    <h2>의석 현황</h2>
    <section class="panel">${hemicycle(seats)}
    <ul class="legend">${seats.map(([p, n]) => `<li><a href="#/members?party=${encodeURIComponent(p)}"><i class="dot" style="--c:${color(p)}"></i>${esc(p)}<b>${n}</b></a></li>`).join('')}</ul></section>
    <h2>국회 알기</h2>
    <ul class="cards three tight"><li><a class="card" href="#/process"><strong>입법과정</strong><span>법안이 법이 되기까지</span></a></li><li><a class="card" href="#/org"><strong>조직도</strong><span>의장단부터 실·국·과까지</span></a></li><li><a class="card" href="#/basics"><strong>기본개념</strong><span>역할, 표결 기준, 용어</span></a></li></ul>
    ${focus ? '' : '<h2>최근 발의된 의안 <a href="#/bills">전체 보기</a></h2><div id="recent">' + loading + '</div>'}
    <footer>
      <p>자료: 열린국회정보 · ${day(new Date(meta.updatedAt).toLocaleDateString('sv-SE'))} 수집</p>
      <p>공개 자료로 만든 비공식 앱입니다. 국회가 운영하지 않습니다.</p>
      <button class="btn" id="install" hidden style="margin-top:12px">홈 화면에 앱 설치</button>
    </footer>`;
  const box = view.querySelector('.search');
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && box.value.trim()) go(`#/search?q=${encodeURIComponent(box.value.trim())}`); });
  showInstall();
  const mine = view.querySelector('#mine'), el = view.querySelector('#recent');
  const picked = readPicks();
  const has = hasPicks(picked);
  mine.innerHTML = has ? `<h2>내 관심분야 <a href="#/settings">바꾸기</a></h2>${loading}`
    : `<h2>관심분야</h2><section class="panel"><p class="dim small">고르면 새로 나온 관련 법안을 여기에 모아 보여줍니다.</p><div class="picks">${TOPICS.slice(0, 8).map(t => `<button data-pick="${t.id}">${t.name}</button>`).join('')}<a href="#/settings">분야·상임위 모두 보기</a></div></section>`;
  mine.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { saveInterests({ ...picked, topics: [b.dataset.pick] }); go('#/settings'); });
  const alive = guard();
  const bills = await loadBills();
  if (!alive()) return;
  const stats = view.querySelector('#stats'), listed = focus ? focus.bills : bills;
  stats.innerHTML = `<p class="big-num">${num(listed.length)}<span>건</span></p>${statusKey(countStatus(listed), '')}`;
  stats.querySelectorAll('[data-st]').forEach(x => { x.removeAttribute('aria-pressed'); x.onclick = () => go(`#/bills?st=${x.dataset.st}`); });
  if (has) {
    const hits = bills.filter(matcher(picked));
    mine.innerHTML = `<h2>내 관심분야 <a href="#/settings">바꾸기</a></h2>
      <div class="picks">${[...picked.cmts.map(c => [`members?cmt=${encodeURIComponent(c)}`, c]), ...picked.topics.map(id => [`bills?topic=${id}`, topicById.get(id).name]), ...picked.words.map(w => [`bills?q=${encodeURIComponent(w)}`, w])].map(([q, t]) => `<a href="#/${q}">${esc(t)}</a>`).join('')}</div>
      ${hits.length ? billCards(hits.slice(0, focus ? 5 : 3)) + `<a class="more" href="#/bills?topic=mine">관심분야 의안 ${num(hits.length)}건 모두 보기</a>` : '<p class="empty">아직 해당하는 의안이 없습니다.</p>'}`;
    watchGists(mine);
  }
  if (el) { el.innerHTML = billCards(bills.slice(0, 4)); watchGists(el); }
}

// ---------- 설정 ----------
async function settingsPage() {
  const v = readPicks();
  view.innerHTML = `${header('설정', '#/')}
    <button class="switch" role="switch" id="only"><span><b>관심분야만 보기</b><span id="only-note"></span></span><i aria-hidden="true"></i></button>
    <h2>관심분야</h2>
    <p class="dim small">여러 개를 고를 수 있습니다. 고른 내용은 이 기기에만 저장됩니다.</p>
    <div class="topics">${TOPICS.map(t => `<button data-t="${t.id}" aria-pressed="${v.topics.includes(t.id)}"><b>${t.name}</b><span data-n="${t.id}"></span></button>`).join('')}</div>
    <h2>관심 상임위</h2>
    <p class="dim small">고르면 지금 그 위원회에 소속된 의원과, 그 의원이 대표발의한 의안만 모읍니다. 여러 곳을 고를 수 있습니다.</p>
    <div class="picks toggles">${committees.filter(c => /^상/.test(c.type)).map(c => `<button data-c="${esc(c.name)}" aria-pressed="${v.cmts.includes(c.name)}">${esc(shortCmt(c.name))}<span>${current().filter(m => m.committees.includes(c.name)).length}명</span></button>`).join('')}</div>
    <h2>직접 넣는 낱말</h2>
    <p class="dim small">법안 이름에 이 낱말이 들어 있으면 함께 모읍니다. 예: 반려동물, 전세사기</p>
    <form class="add"><input class="search" maxlength="20" placeholder="낱말 입력" aria-label="관심 낱말"><button class="btn">추가</button></form>
    <div class="picks" id="words"></div>
    <footer><p>분야는 법률 이름과 소관위원회를 보고 이 앱이 나눈 것입니다. 국회의 공식 분류가 아니며, 한 법안이 여러 분야에 들어갈 수 있습니다.</p></footer>
    <div class="cta"><p id="sum" role="status"></p><a class="btn primary" id="go" href="#/">적용해서 보기</a></div>`;
  let bills = [];
  const words = view.querySelector('#words'), sum = view.querySelector('#sum'), only = view.querySelector('#only');
  const draw = () => {
    const any = hasPicks(v);
    only.setAttribute('aria-checked', v.only && any);
    only.disabled = !any;
    view.querySelector('#only-note').textContent = any ? '켜면 고른 분야와 상임위 밖의 의안·의원을 가리고, 발의 수와 순위도 그 안에서만 셉니다.' : '아래에서 관심분야나 상임위를 먼저 고르면 켤 수 있습니다.';
    words.innerHTML = v.words.map((w, i) => `<button data-del="${i}" aria-label="${esc(w)} 빼기">${esc(w)} ×</button>`).join('');
    words.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { v.words.splice(+b.dataset.del, 1); keep(); });
    sum.innerHTML = !any ? '아직 고른 것이 없습니다.' : bills.length ? `<span class="nowrap">의안 <b>${num(bills.filter(matcher(v)).length)}건</b></span>${v.cmts.length ? ` <span class="nowrap">의원 <b>${num(cmtMembers(v).size)}명</b></span>` : ''}` : '세는 중…';
  };
  const keep = () => { if (!saveInterests(v)) sum.textContent = '이 브라우저에서는 저장할 수 없습니다.'; else draw(); };
  only.onclick = () => { v.only = !v.only; keep(); };
  view.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
    const id = b.dataset.t, on = !v.topics.includes(id);
    v.topics = on ? [...v.topics, id] : v.topics.filter(x => x !== id);
    b.setAttribute('aria-pressed', on);
    keep();
  });
  view.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    const name = b.dataset.c, on = !v.cmts.includes(name);
    v.cmts = on ? [...v.cmts, name] : v.cmts.filter(x => x !== name);
    b.setAttribute('aria-pressed', on);
    keep();
  });
  view.querySelector('.add').onsubmit = e => {
    e.preventDefault();
    const input = e.target.querySelector('input'), w = input.value.trim();
    if (w && !v.words.includes(w)) { v.words.push(w); keep(); }
    input.value = '';
  };
  draw();
  const alive = guard();
  bills = await loadBills();
  if (!alive()) return;
  const n = {};
  for (const b of bills) for (const id of topicsOf(b)) n[id] = (n[id] || 0) + 1;
  view.querySelectorAll('[data-n]').forEach(x => { x.textContent = `${num(n[x.dataset.n])}건`; });
  draw();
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
  view.innerHTML = `${header('검색', '#/')}<input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="의원, 법안 내용, 위원회, 부서 검색" aria-label="통합 검색"><div id="out">${loading}</div>`;
  const out = view.querySelector('#out');
  const alive = guard();
  const bills = await listBills();
  if (!alive()) return;
  const units = orgUnits();
  let seq = 0;
  const update = async () => {
    const q = squash(state.q), mine = ++seq;
    if (!q) { out.innerHTML = '<p class="empty">이름 초성(예: ㄱㅅㅎ)으로도 찾을 수 있습니다.</p>'; return; }
    const block = (title, hits, row, link, max = 5) => hits.length ? `<h2><span>${title} ${row.found ? counted(hits.length) : num(hits.length)}</span> ${hits.length > max && link ? `<a href="${link}">모두 보기</a>` : ''}</h2><ul class="${row === memberRow ? 'rows' : `cards${row === committeeCard ? ' two' : ''}`}">${hits.slice(0, max).map(row).join('')}</ul>` : '';
    const e = encodeURIComponent(state.q);
    out.innerHTML = block('의원', members.filter(m => nameHit(m.name, q) || (squash(m.district).includes(q) && (!focus?.ids || focus.ids.has(m.id)))), memberRow, `#/members?q=${e}`)
      + block('위원회', committees.filter(c => squash(c.name).includes(q) || squash(org.scope[c.name] || '').includes(q)), committeeCard, '', 40)
      + block('조직', units.filter(u => squash(u.name).includes(q)), u => `<li><a class="card" href="#/org?q=${encodeURIComponent(u.name)}"><strong>${esc(u.name)}</strong><span>${esc(u.path.join(' › ') || '국회 소속기관')}</span></a></li>`, `#/org?q=${e}`)
      + block('의안 이름·발의자', bills.filter(b => billHit(b, q)), billRow, `#/bills?q=${e}&in=name`);
    const none = '<p class="empty">검색 결과가 없습니다.</p>';
    watchGists(out);
    if (!terms(state.q).length) { out.innerHTML ||= none; return; }
    out.insertAdjacentHTML('beforeend', `<section id="inside"><h2>의안 내용</h2>${loading}</section>`);
    const text = state.q, ids = await inside(text);
    if (mine !== seq || !alive()) return;
    const el = out.querySelector('#inside'), hits = ids ? bills.filter(b => ids.has(b.no) && !billHit(b, q)) : [];
    el.outerHTML = ids ? block('의안 내용', hits, foundRow(text, ids), `#/bills?q=${e}&in=text`) : NO_INDEX;
    if (!out.children.length) out.innerHTML = none;
    watchGists(out);
  };
  bindFilters(state, update);
  await update();
}

// ---------- 의원 ----------
const region = m => m.district.split(' ')[0];
function membersPage(_, params) {
  const state = Object.fromEntries(['q', 'party', 'cmt', 'area', 'sort', 'who'].map(k => [k, params.get(k) || '']));
  if (state.sort !== 'name' && !COUNTS[state.sort]) state.sort = 'rep';
  const live = current();
  const uniq = f => [...new Set(live.flatMap(f))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  view.innerHTML = `${header('국회의원')}
    <input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="이름, 초성, 지역구" aria-label="의원 검색">
    ${segment('정렬', [...SORTS, ['name', '이름순']], state.sort)}
    <div class="filters">${select('party', '정당', seatTable().map(s => s[0]), state.party)}${select('cmt', '위원회', uniq(m => m.committees), state.cmt)}${select('area', '지역', uniq(region), state.area)}${select('who', '현직', [['former', '전직 의원']], state.who)}</div>
    ${sampleNotice('샘플 데이터라 5명만 보입니다.')}<div id="out"></div>`;
  const out = view.querySelector('#out');
  const update = () => {
    const q = squash(state.q);
    const hits = members.filter(m => !!m.former === (state.who === 'former')
      && (!q || nameHit(m.name, q) || squash(m.district).includes(q))
      && (!state.party || m.party === state.party)
      && (!state.cmt || m.committees.includes(state.cmt))
      && (!state.area || region(m) === state.area));
    // 관심분야만 볼 때 관심 상임위 밖이거나 관련 발의가 없는 의원은 가리되, 이름으로 찾으면 보여준다.
    const seen = focus ? hits.filter(m => (q && nameHit(m.name, q)) || ((!focus.ids || focus.ids.has(m.id)) && repCount(m) + coCount(m))) : hits;
    const r = state.sort === 'name' ? { list: seen.sort(byName), row: memberRow } : ranked(seen, state.sort);
    drawList(out, r.list, r.row, '명', { top: sortNote(state.sort), end: seen.length < hits.length ? `<p class="small dim hid">관심분야 설정에 따라 의원 ${num(hits.length - seen.length)}명은 가렸습니다.</p>` : '' });
  };
  const changed = bindFilters(state, update);
  bindSegment(view, k => { state.sort = k; changed(); });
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
  el.innerHTML = `<section class="panel">${statusKey(countStatus(bills), state.st).replace('class="bar"', 'class="bar" style="margin-top:0"')}</section><p class="small dim">대안반영은 법안 내용이 위원회 대안 등에 합쳐져 반영된 경우입니다.</p>
    <input class="search" type="search" value="${esc(state.q)}" placeholder="법안 이름·내용으로 찾기" aria-label="법안 이름·내용으로 찾기"><div class="list"></div>`;
  let seq = 0;
  const draw = async () => {
    const q = squash(state.q), text = state.q, mine = ++seq;
    const ids = q ? await inside(text) : new Set();
    const list = el.querySelector('.list');
    if (mine !== seq || !list) return;
    const pool = bills.filter(b => !state.st || b.status === state.st), named = pool.filter(b => !q || squash(b.name).includes(q)), has = new Set(named);
    const more = ids ? pool.filter(b => ids.has(b.no) && !has.has(b)) : [];
    drawList(list, [...named, ...more], foundRow(text, new Set(more.map(b => b.no))), '건', { end: ids ? '' : NO_INDEX });
  };
  el.querySelectorAll('[data-st]').forEach(btn => btn.onclick = () => {
    state.st = state.st === btn.dataset.st ? '' : btn.dataset.st;
    el.querySelectorAll('[data-st]').forEach(x => x.setAttribute('aria-pressed', x.dataset.st === state.st));
    sync(); draw();
  });
  let timer;
  el.querySelector('.search').oninput = e => { state.q = e.target.value; clearTimeout(timer); timer = setTimeout(() => { if (el.contains(e.target)) { sync(); draw(); } }, 120); };
  return draw();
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
    panel.innerHTML = loading;
    // 불러오는 사이 다른 탭이나 화면으로 옮겼으면 그리지 않는다.
    const alive = () => state.tab === tab && panel.isConnected;
    try { await render(tab, panel, sync, alive); } catch (e) { if (alive()) panel.innerHTML = failed(e); }
  };
  el.querySelectorAll('button').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; state.st = state.q = ''; sync(); show(); });
  return show();
}
const panelState = (params, tab) => ({ tab: params.get('tab') || tab, st: params.get('st') || '', q: params.get('q') || '', sort: params.get('sort') || '' });

async function memberPage(id, params) {
  const m = memberById.get(id);
  if (!m) return missing('의원을 찾을 수 없습니다.', '#/members');
  const home = webUrl(m.home);
  const group = !m.former && shownMembers().includes(m) ? shownMembers() : current();
  const place = k => { const r = ranked(group, k).rank.get(m); return `<li><a href="#/members?sort=${k}"><span>${COUNTS[k][1]}</span><b>${num(r)}<small>위</small></b><span>${num(COUNTS[k][0](m))}건</span></a></li>`; };
  view.innerHTML = `${header('', '#/members')}
    <section class="panel"><div class="who">${face(m)}<div><h1 tabindex="-1">${esc(m.name)} <span class="small dim" style="font-weight:400">${esc(m.hanja)}</span></h1>
      <p>${party(m.party)}</p><p class="dim">${esc(m.district)}${m.terms ? ` · ${esc(m.terms)}` : ''}${m.former ? ' · 전직' : ''}</p>${m.room ? `<p class="dim small">${esc(m.room)}</p>` : ''}</div></div>
    ${m.committees.length ? `<div class="chips">${m.committees.map(n => { const c = findCommittee(n); return `<a href="${c ? `#/committee/${encodeURIComponent(c.id)}` : `#/members?cmt=${encodeURIComponent(n)}`}">${esc(n)}</a>`; }).join('')}</div>` : ''}
    ${m.former ? '' : `<div class="actions">${m.tel ? `<a href="tel:${esc(m.tel.split(/[ (,]/)[0])}">전화</a>` : ''}${m.email ? `<a href="mailto:${esc(m.email)}">이메일</a>` : ''}${home ? `<a href="${esc(home)}" target="_blank" rel="noopener noreferrer">홈페이지</a>` : ''}</div>`}</section>
    ${m.former || meta.sample ? '' : `<ul class="tiles">${place('rep')}${place('done')}${place('co')}</ul><p class="small dim rank-note">의원 ${num(group.length)}명 중 순위입니다. 반영법안은 대표발의한 의안 가운데 가결됐거나 대안에 반영된 것입니다.</p>`}
    <div class="seg"></div><div id="panel"></div>`;
  const state = panelState(params, 'rep');
  await tabs([['rep', `대표발의 ${num(repCount(m))}`], ['co', `공동발의 ${meta.sample ? '' : num(coCount(m))}`], ['bio', '약력']], state, async (tab, panel, sync, alive) => {
    if (tab === 'co') {
      const [bills, co] = await Promise.all([poolBills(), load('cosponsors')]);
      if (!alive()) return;
      const i = co.members.indexOf(id);
      return billPanel(panel, bills.filter(b => co.bills[b.no]?.includes(i)), state, sync);
    }
    const own = await load(`members/${id}`);
    if (!alive()) return;
    if (tab === 'bio') { panel.innerHTML = own.bio ? `<p class="bio">${esc(own.bio)}</p>` : '<p class="empty">등록된 약력이 없습니다.</p>'; return; }
    await billPanel(panel, inPool(decode(own.bills)), state, sync);
    if (meta.sample && m.repTotal) panel.insertAdjacentHTML('afterbegin', `<p class="notice">전체 ${num(m.repTotal)}건 중 최근 ${own.bills.rows.length}건만 담긴 샘플입니다.</p>`);
  });
}

// ---------- 의안 ----------
const billHit = (b, q) => squash(b.name).includes(q) || b.no === q || squash(proposerOf(b)).includes(q);
async function billsPage(_, params) {
  const state = Object.fromEntries(['q', 'topic', 'st', 'kind', 'by', 'cmt', 'in'].map(k => [k, params.get(k) || '']));
  view.innerHTML = `${header('법안·의안')}${loading}`;
  const alive = guard();
  const bills = await listBills();
  if (!alive()) return;
  const uniq = k => [...new Set(bills.map(b => b[k]))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  view.innerHTML = `${header('법안·의안')}
    <input class="search" type="search" data-f="q" value="${esc(state.q)}" placeholder="법안 이름, 내용, 발의자, 의안번호" aria-label="의안 검색">
    <div class="filters">${select('topic', '분야', focus ? TOPICS.filter(t => focus.picked.topics.includes(t.id) || t.id === state.topic).map(t => [t.id, t.name]) : [['mine', '내 관심분야'], ...TOPICS.map(t => [t.id, t.name])], state.topic)}${select('st', '처리 상태', STATUS_KEYS.map(k => [k, STATUS[k].label]), state.st)}${select('cmt', '소관위원회', uniq('cname'), state.cmt)}${select('kind', '의안 종류', uniq('kind'), state.kind)}${select('by', '제안자', uniq('by'), state.by)}</div>
    ${sampleNotice('샘플 데이터라 일부 법안만 보입니다.')}<div id="scope"></div><div id="out">${loading}</div>`;
  const scope = view.querySelector('#scope');
  let seq = 0;
  const update = async () => {
    const q = squash(state.q), text = state.q, turnNo = ++seq;
    const mine = readPicks(), isPicked = matcher(mine);
    if (state.topic === 'mine' && !hasPicks(mine)) { view.querySelector('#out').innerHTML = '<p class="empty">아직 고른 관심분야가 없습니다.</p><a class="more" href="#/settings">관심분야 고르기</a>'; return; }
    const ids = q ? await inside(text) : new Set();
    if (turnNo !== seq || !alive()) return;
    const pool = bills.filter(b => (!state.topic || (state.topic === 'mine' ? isPicked(b) : topicsOf(b).includes(state.topic))) && (!state.st || b.status === state.st) && (!state.cmt || b.cname === state.cmt)
      && (!state.kind || b.kind === state.kind) && (!state.by || b.by === state.by));
    const named = pool.filter(b => !q || billHit(b, q)), has = new Set(named);
    const more = ids ? pool.filter(b => ids.has(b.no) && !has.has(b)) : [];
    // 이름에서 찾은 것을 먼저, 내용에서만 찾은 것을 그다음에 최근 순으로 보여준다.
    scope.innerHTML = q && terms(text).length && ids ? segment('찾을 곳', [['', `전체&nbsp;${counted(named.length + more.length)}`], ['name', `이름·발의자&nbsp;${num(named.length)}`], ['text', `내용&nbsp;${counted(more.length)}`]], state.in) : '';
    bindSegment(scope, k => { state.in = k; changed(); });
    const show = !scope.innerHTML ? named : state.in === 'name' ? named : state.in === 'text' ? more : [...named, ...more];
    drawList(view.querySelector('#out'), show, state.in === 'name' ? billRow : foundRow(text, new Set(more.map(b => b.no))), '건', { end: ids ? '' : NO_INDEX });
  };
  const changed = bindFilters(state, update);
  await update();
}

async function billPage(no) {
  view.innerHTML = `${header('', '#/bills')}${loading}`;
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
    <section class="title"><p>${statusTag(b)} <span class="dim small">${esc(STATUS[b.status].note)}</span></p><h1 tabindex="-1">${esc(b.name)}</h1></section>
    <section id="text"></section>
    <dl class="facts"><div><dt>의안번호</dt><dd>${esc(b.no)}</dd></div><div><dt>종류</dt><dd>${esc(b.kind)}</dd></div><div><dt>제안자</dt><dd>${esc(b.proposer || b.by)}</dd></div>
      <div><dt>소관위</dt><dd>${c ? `<a class="link" href="#/committee/${encodeURIComponent(c.id)}">${esc(b.cname)}</a>` : esc(b.cname || '아직 정해지지 않음')}</dd></div></dl>
    ${reps.length ? `<h2>대표발의</h2><ul class="rows">${reps.map(memberRow).join('')}</ul>` : ''}
    ${others.length ? `<h2>공동발의 ${meta.sample ? '' : others.length}</h2>${sampleNotice('샘플에 있는 의원만 보입니다.')}<div class="people">${others.map(person).join('')}</div>` : ''}
    <h2>처리 과정 <a href="#/process">입법과정 알아보기</a></h2><ol class="steps">${step('제안', b.date)}${b.kind === '법률안' ? step('위원회 회부', b.referred) + step('위원회 처리', b.reviewed) : ''}${b.done || !b.result ? step('최종 처리', b.done, b.result) : `<li class="ok"><strong>최종 처리</strong> · ${esc(b.result)}</li>`}</ol>
    <a class="btn primary" target="_blank" rel="noopener noreferrer" href="https://likms.assembly.go.kr/bill/billDetail.do?billId=${encodeURIComponent(b.id)}">국회에서 원문 보기</a>
    <p class="small dim" style="margin-top:8px">국회 의안정보시스템으로 이동합니다.</p>`;
  await billText(b, view.querySelector('#text'), alive);
}
async function billText(b, el, alive) {
  const tags = topicsOf(b).map(id => `<a href="#/bills?topic=${id}">${topicById.get(id).name}</a>`).join('');
  const chips = tags && `<div class="chips">${tags}</div>`;
  el.innerHTML = chips;
  if (b.kind !== '법률안') return;
  let text;
  try { text = (await load(`text/${shard(b.no)}`))[b.no]; } catch { text = null; }
  if (!alive()) return;
  if (!text) { el.innerHTML = `${chips}<h2>핵심 내용</h2><p class="dim">${text === null ? '내용을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.' : '국회가 아직 제안이유를 공개하지 않았거나 자료가 없습니다.'}</p>`; return; }
  const parts = parseSummary(text), points = parts.filter(s => !/참고|부대/.test(s.title)).flatMap(s => s.blocks).filter(x => x.item).length;
  el.innerHTML = `${chips}<h2>핵심 내용</h2><p class="key-point">${esc(gistOf(text))}</p>
    <details class="full"${text.length < 700 ? ' open' : ''}><summary>제안이유와 주요내용 전체${points > 1 ? ` · ${points}개 항목` : ''}</summary>${parts.map(s => `<h3>${esc(s.title)}</h3>${s.blocks.map(x => `<p${x.item ? ' class="item"' : ''}>${esc(x.text)}</p>`).join('')}`).join('')}</details>
    <p class="small dim">국회에 제출된 글에서 그대로 뽑았습니다. 제안한 쪽의 설명이므로 중립적인 평가가 아닐 수 있습니다.</p>`;
}

// ---------- 위원회 ----------
const committeeCard = c => {
  const n = cmtCount(c), sum = total(n), scope = org.scope[c.name];
  const [, chair, p] = c.chair?.match(/^(.*?)\s*\((.*)\)$/) || [, c.chair, ''];
  return `<li><a class="card cmt" href="#/committee/${encodeURIComponent(c.id)}"><strong>${esc(c.name.replace(/위원회$/, '')).replace(/(식품|통상자원|에너지|기술정보)(?=.)/g, '$1<wbr>')}<wbr>위원회</strong>${scope ? `<span class="scope">${esc(scope)}</span>` : ''}
    <span class="foot">${sum ? `<span class="bar" aria-hidden="true">${STATUS_KEYS.map((k, i) => n[i] ? `<i style="flex:${n[i]};background:var(--${k})"></i>` : '').join('')}</span><span><span class="nowrap">의안 <b>${num(sum)}</b></span> <span class="nowrap">계류 ${num(n[0])}</span></span>` : ''}
    ${chair ? `<span>위원장 ${p ? `<i class="dot" style="--c:${color(p)}"></i>` : ''}${esc(chair)}</span>` : ''}${c.count ? `<span>위원 ${num(c.count)}명</span>` : ''}</span></a></li>`;
};
function committeesPage() {
  const live = !focus ? committees : committees.filter(c => focus.picked.cmts.length ? focus.picked.cmts.includes(c.name) : total(cmtCount(c)));
  const types = [...new Set(live.map(c => c.type))];
  view.innerHTML = `${header('위원회')}${sampleNotice('샘플 데이터라 위원장·간사는 일부 위원회만 보입니다.')}
    ${types.map(t => { const v = live.filter(c => c.type === t); return `<h2>${esc(t)} ${v.length}</h2><ul class="cards two">${v.map(committeeCard).join('')}</ul>`; }).join('')}
    ${live.length < committees.length ? `<p class="small dim hid">관심분야 설정에 따라 위원회 ${committees.length - live.length}개는 가렸습니다.</p>` : ''}
    <footer><p>막대는 제22대 소관 의안${focus ? ' 중 관심분야 의안' : ''}의 처리 상태입니다. ${STATUS_KEYS.map(k => `<span class="nowrap"><i class="dot sq" style="--c:var(--${k})"></i> ${STATUS[k].label}</span>`).join(' ')}</p><p>소관: 국회법 제37조, 제45조</p></footer>`;
}
async function committeePage(id, params) {
  const c = committees.find(x => x.id === id);
  if (!c) return missing('위원회를 찾을 수 없습니다.', '#/committees');
  const parse = s => { const [, name, p] = s.match(/^(.*?)\s*\((.*)\)$/) || [, s, '']; return `${personLink(name)}${p ? ` <span class="small dim">${party(p)}</span>` : ''}`; };
  view.innerHTML = `${header(c.name, '#/committees')}
    <dl class="facts"><div><dt>구분</dt><dd>${esc(c.type)}</dd></div>${org.scope[c.name] ? `<div><dt>맡는 일</dt><dd>${esc(org.scope[c.name])}</dd></div>` : ''}${oldName(c) ? `<div><dt>옛 이름</dt><dd>${esc(oldName(c))} <span class="dim small">그때 처리된 의안도 포함</span></dd></div>` : ""}${c.chair ? `<div><dt>위원장</dt><dd>${parse(c.chair)}</dd></div>` : ''}${c.vice.length ? `<div><dt>간사</dt><dd>${c.vice.map(parse).join('<br>')}</dd></div>` : ''}${c.count ? `<div><dt>위원</dt><dd>${num(c.count)}명${c.limit ? ` <span class="dim small">정원 ${num(c.limit)}명</span>` : ''}</dd></div>` : ''}</dl>
    <div class="seg"></div><div id="panel"></div>`;
  const state = panelState(params, 'people');
  await tabs([['people', '위원 명단'], ['bills', '소관 의안']], state, async (tab, panel, sync, alive) => {
    if (tab === 'bills') {
      const bills = await poolBills();
      return alive() && billPanel(panel, bills.filter(b => inCommittee(b, c)), state, sync);
    }
    const rank = r => r === '위원장' ? 0 : r === '간사' ? 1 : 2;
    // 명단 자료가 없으면 의원 정보의 소속 위원회로 찾는다.
    const list = c.members.length ? c.members.map(([mid, role, name, p]) => ({ m: memberById.get(mid), role, name, p }))
      : current().filter(m => m.committees.includes(c.name)).map(m => ({ m, role: '', name: m.name, p: m.party }));
    list.sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name, 'ko'));
    if (!COUNTS[state.sort]) state.sort = 'role';
    panel.innerHTML = segment('정렬', [['role', '직위순'], ...SORTS], state.sort) + '<div class="list"></div>';
    const roles = new Map(list.map(x => [x.m, rank(x.role) < 2 ? x.role : '']));
    const draw = () => {
      const known = list.map(x => x.m).filter(Boolean);
      const r = COUNTS[state.sort] ? ranked(known, state.sort, { role: m => roles.get(m) }) : { list: known, row: memberRowOf(...COUNTS.rep, { role: m => roles.get(m) }) };
      const lost = list.filter(x => !x.m);
      panel.querySelector('.list').innerHTML = sortNote(state.sort) + sampleNotice('샘플에 있는 의원만 보입니다.') + (list.length ? `<ul class="rows">${r.list.map(r.row).join('')}${lost.map(({ role, name, p }) => {
        return `<li><div>${face({ name })}<span class="grow"><strong>${esc(name)}</strong>${rank(role) < 2 ? ` <span class="tag on">${esc(role)}</span>` : ''}<span class="sub-line">${party(p)}</span></span></div></li>`;
      }).join('')}</ul>` : '<p class="empty">표시할 위원이 없습니다.</p>');
    };
    bindSegment(panel, k => { state.sort = k; sync(); draw(); });
    draw();
  });
}

// ---------- 조직 ----------
function orgPage(_, params) {
  const state = { q: params.get('q') || '' };
  const seats = seatTable();
  const total = seats.reduce((a, [, n]) => a + n, 0);
  const tops = a => a.units.flatMap(u => u.group ? u.units : [u]);
  const groups = seats.filter(([p, n]) => n >= 20 && p !== '무소속').length;
  view.innerHTML = `${header('국회 알기')}${learnNav('org')}
    <div class="chart"><div class="upper">
      <div class="lead-row"><div class="node lead"><b>국회의장</b>${personPlain(org.speaker)}</div><div class="node aide">의장비서실</div></div><div class="stem"></div>
      <div class="node"><b>국회부의장</b>${org.viceSpeakers.map(personPlain).join(' · ')}</div><div class="stem"></div>
      <div class="branch" style="--n:3">
        <a class="node" href="#/members"><b>본회의</b>의원 ${total}명</a>
        <a class="node" href="#/committees"><b>위원회</b>상임위 ${org.standing.length}개</a>
        <a class="node" href="#/"><b>교섭단체</b>${groups}개</a>
      </div>
      <p class="cap">의장 소속·출연 기관</p></div>
      <ul class="cards two">${org.agencies.map(a => `<li><button class="card" data-open="${a.id}"><strong>${esc(a.name)}</strong><span>${esc(a.role)}</span><span class="foot">${a.affiliated ? '출연기관' : `주요 부서 ${tops(a).length}개`}</span></button></li>`).join('')}</ul>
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
// ---------- 입법과정·기본개념 ----------
async function processPage() {
  view.innerHTML = `${header('국회 알기')}${learnNav('process')}${loading}`;
  const alive = guard();
  const laws = (await poolBills()).filter(b => b.kind === '법률안');
  if (!alive()) return;
  const counts = countStatus(laws);
  const stats = `<p>지금까지 나온 ${focus ? '관심분야 ' : ''}법률안 <b>${num(laws.length)}건</b> 가운데 ${num(counts[0])}건이 심사를 기다리거나 심사받는 중입니다.</p>${statusKey(counts, '')}`;
  const sample = laws.find(b => b.status === 'passed' && b.reps.length && b.referred && b.reviewed && b.done);
  view.innerHTML = `${header('국회 알기')}${learnNav('process')}${processHtml({ stats, example: sample && billRow(sample) })}`;
  view.querySelectorAll('[data-st]').forEach(x => { x.removeAttribute('aria-pressed'); x.onclick = () => go(`#/bills?st=${x.dataset.st}&kind=${encodeURIComponent('법률안')}`); });
  watchGists(view);
}
function basicsPage() {
  view.innerHTML = `${header('국회 알기')}${learnNav('basics')}${basicsHtml({ total: seatTable().reduce((a, [, n]) => a + n, 0), standing: org.standing.length })}`;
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
  org: [orgPage, 'org'], process: [processPage, 'org'], basics: [basicsPage, 'org'],
  settings: [settingsPage, 'home'], interests: [settingsPage, 'home'],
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
  routeName = routes[name] ? name : '';
  const y = isForward ? 0 : scrolls.get(location.hash) || 0;
  if (isForward) shown.delete(location.hash);
  scrollTo(0, 0);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) view.animate([{ opacity: .3 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  try {
    const slow = readInterests().only && !focus && setTimeout(() => { if (t === turn) view.innerHTML = loading; }, 150);
    try { await prepareFocus(); } finally { clearTimeout(slow); }
    if (t !== turn) return;
    await page(decodeURIComponent(id || ''), new URLSearchParams(qs));
  }
  catch (e) { if (t === turn) view.innerHTML = failed(e); }
  if (t !== turn) return;
  const h1 = view.querySelector('h1');
  const sub = view.querySelector('.sub [aria-current]')?.textContent;
  document.title = sub ? `${sub} · 국회 한눈에` : h1 && name ? `${(h1.querySelector('span:not(.small)') || h1.firstChild).textContent.trim()} · 국회 한눈에` : '국회 한눈에';
  if (isForward) h1?.focus({ preventScroll: true });
  scrollTo(0, y);
}

function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = Object.assign(document.createElement('p'), { className: 'toast', role: 'status' });
  document.body.append(el);
  el.textContent = text;
  setTimeout(() => el.remove(), 5000);
}
// 화면 파일을 서버에서 새로 받고 다시 연다. 저장해 둔 것과 달라졌는지도 알려준다.
let updating = false;
async function update() {
  if (updating) return;
  updating = true;
  document.body.classList.add('updating');
  try {
    if (!navigator.onLine) throw new Error('offline');
    const files = performance.getEntriesByType('resource').map(r => new URL(r.name)).filter(u => u.origin === location.origin && /\.(js|css)$/.test(u.pathname) && !u.pathname.endsWith('/sw.js')).map(u => u.href);
    const fresh = async url => {
      const r = await fetch(url, { cache: 'reload', signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r;
    };
    const changes = await Promise.all([...new Set([new URL('./', location.href.split('#')[0]).href, ...files])].map(async url => {
      const old = await globalThis.caches?.match(url).then(r => r?.text());
      const now = await (await fresh(url)).text();
      return old !== undefined && old !== now;
    }));
    const next = await (await fresh('data/meta.json')).json();
    kept('localStorage', 'updatedAt', Date.now());
    kept('sessionStorage', 'updated', changes.includes(true) || next.updatedAt !== meta.updatedAt ? 'new' : 'same');
    location.reload();
  } catch (e) {
    console.warn('업데이트 실패', e);
    updating = false;
    document.body.classList.remove('updating');
    toast('업데이트하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
  }
}

document.addEventListener('click', e => {
  if (e.target.closest('[data-update]')) { update(); return; }
  const link = e.target.closest('a[href^="#/"]');
  if (link) { if (link.getAttribute('href') !== location.hash) leave(); else scrollTo(0, 0); }
  if (e.target.closest('[data-unfocus]')) { saveInterests({ ...readInterests(), only: false }); forward = true; render(); return; }
  const back = e.target.closest('[data-back]');
  if (back) { if (depth > 0) history.back(); else go(back.dataset.back); }
});
// 사진을 받을 수 없으면 이름 첫 글자가 대신 보인다.
document.addEventListener('error', e => { if (e.target.matches?.('.face img')) e.target.remove(); }, true);
addEventListener('hashchange', render);

try { await boot(); await render(); } catch (e) { view.innerHTML = failed(e); }
const result = kept('sessionStorage', 'updated');
if (result && meta) {
  const when = new Date(meta.updatedAt).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  toast(`${result === 'new' ? '새로 받아 왔습니다.' : '바뀐 것이 없습니다.'} 국회 자료는 ${when}에 받은 것입니다.`);
  kept('sessionStorage', 'updated', '');
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
