// 열린국회정보 Open API → app/data/*.json
//   인증키 있음: 전체 데이터   /   인증키 없음: API가 허용하는 소량 샘플
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { STATUS_KEYS, statusOf } from '../app/status.js';
import { gistOf } from '../app/summary.js';
import { loadSummaries } from './summaries.mjs';

const BASE = 'https://open.assembly.go.kr/portal/openapi/';
const KEY = (process.env.ASSEMBLY_API_KEY || '').trim();
const AGE = '22';
const OUT = new URL('../app/data/', import.meta.url);
const CACHE = new URL('../.cache/', import.meta.url);
const PAGE = 1000;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = v => (v == null ? '' : String(v).trim());
const list = v => [...new Set(clean(v).split(',').map(s => s.trim()).filter(Boolean))];

async function call(service, params) {
  const qs = new URLSearchParams({ ...(KEY && { KEY }), Type: 'json', ...params });
  for (let attempt = 1; ; attempt++) {
    let json;
    try {
      const res = await fetch(`${BASE}${service}?${qs}`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = await res.json();
    } catch (e) {
      if (attempt >= 4) throw new Error(`${service} 요청 실패: ${e.message}`);
      await sleep(1000 * attempt);
      continue;
    }
    const result = json.RESULT || json[service]?.[0]?.head?.[1]?.RESULT;
    if (result?.CODE === 'INFO-200') return { total: 0, rows: [] }; // 해당 자료 없음
    if (result?.CODE !== 'INFO-000') throw new Error(`${service}: ${result?.CODE} ${result?.MESSAGE}`);
    return { total: json[service][0].head[0].list_total_count, rows: json[service][1]?.row || [] };
  }
}

async function all(label, service, params = {}) {
  if (!KEY) return (await call(service, { ...params, pIndex: 1, pSize: 5 })).rows;
  const rows = [];
  for (let page = 1; ; page++) {
    const { total, rows: got } = await call(service, { ...params, pIndex: page, pSize: PAGE });
    rows.push(...got);
    process.stdout.write(`\r${label}: ${rows.length}/${total}   `);
    if (rows.length >= total) break;
    if (!got.length) throw new Error(`${label}: ${total}건 중 ${rows.length}건만 받았습니다.`);
  }
  process.stdout.write('\n');
  return rows;
}

async function pool(items, size, fn) {
  const queue = items.values();
  await Promise.all(Array.from({ length: size }, async () => { for (const item of queue) await fn(item); }));
}

// ---------- 의원 ----------
const lastOf = v => clean(v).split('/').pop().trim();
const toMember = (r, former = false) => ({
  id: r.MONA_CD || r.NAAS_CD,
  name: clean(r.HG_NM || r.NAAS_NM),
  hanja: clean(r.HJ_NM || r.NAAS_CH_NM),
  party: lastOf(r.POLY_NM || r.PLPT_NM) || '무소속',
  district: lastOf(r.ORIG_NM || r.ELECD_NM) || lastOf(r.ELECD_DIV_NM),
  terms: clean(r.REELE_GBN_NM || r.RLCT_DIV_NM),
  committees: former ? [] : list(r.CMITS || r.CMIT_NM),
  room: clean(r.ASSEM_ADDR || r.OFFM_RNUM_NO),
  tel: clean(r.TEL_NO || r.NAAS_TEL_NO),
  email: clean(r.E_MAIL || r.NAAS_EMAIL_ADDR),
  home: clean(r.HOMEPAGE || r.NAAS_HP_URL),
  bio: clean(r.MEM_TITLE || r.BRF_HST),
  photo: '',
  ...(former && { former: true }),
});

async function loadMembers() {
  const members = (await all('현직 의원', 'nwvrqwxyaytdsfvhu')).map(r => toMember(r));
  const byId = new Map(members.map(m => [m.id, m]));
  if (KEY) {
    for (const r of await all('역대 의원(사진·전직)', 'ALLNAMEMBER')) {
      const inAge = list(r.GTELT_ERACO).includes(`제${AGE}대`);
      if (!byId.has(r.NAAS_CD) && inAge) {
        const m = toMember(r, true);
        members.push(m);
        byId.set(m.id, m);
      }
      if (byId.has(r.NAAS_CD)) byId.get(r.NAAS_CD).photo = clean(r.NAAS_PIC);
    }
  } else {
    for (const m of members) m.photo = clean((await call('ALLNAMEMBER', { NAAS_CD: m.id, pIndex: 1, pSize: 5 })).rows[0]?.NAAS_PIC);
  }
  return members;
}

// ---------- 의안 ----------
const FIELDS = ['no', 'id', 'name', 'date', 'kind', 'by', 'reps', 'proposer', 'cid', 'cname', 'result', 'referred', 'reviewed', 'done'];

const toBill = r => ({
  no: clean(r.BILL_NO), id: clean(r.BILL_ID), name: clean(r.BILL_NAME), date: clean(r.PROPOSE_DT),
  kind: '법률안', by: clean(r.PROPOSER_KIND) || '의원',
  reps: list(r.RST_MONA_CD), proposer: clean(r.PROPOSER),
  cid: clean(r.COMMITTEE_ID || r.CURR_COMMITTEE_ID), cname: clean(r.COMMITTEE || r.CURR_COMMITTEE),
  result: clean(r.PROC_RESULT || r.PROC_RESULT_CD),
  referred: clean(r.COMMITTEE_DT), reviewed: clean(r.CMT_PROC_DT || r.COMMITTEE_PROC_DT), done: clean(r.PROC_DT),
  co: list(r.PUBL_MONA_CD),
});

async function loadBills(members) {
  const bills = new Map();
  if (!KEY) {
    // 샘플: 최신 5건 + 샘플 의원별 최신 5건
    for (const r of await all('', 'nzmimeepazxkubdpn', { AGE })) bills.set(r.BILL_NO, toBill(r));
    for (const m of members) {
      const { total, rows } = await call('nzmimeepazxkubdpn', { AGE, PROPOSER: m.name, pIndex: 1, pSize: 5 });
      const own = rows.filter(r => list(r.RST_MONA_CD).includes(m.id));
      if (own.length === rows.length) m.repTotal = total;
      for (const r of own) bills.set(r.BILL_NO, toBill(r));
    }
    return bills;
  }

  for (const r of await all('의원 발의 법률안', 'nzmimeepazxkubdpn', { AGE })) bills.set(r.BILL_NO, toBill(r));
  // 정부·위원장 제출 법률안 보충
  for (const r of await all('전체 법률안', 'TVBPMBILL11', { AGE })) if (!bills.has(r.BILL_NO)) bills.set(r.BILL_NO, toBill(r));

  // 결의안·동의안·규칙안 등 법률안이 아닌 의안
  const others = [];
  for (const r of await all('전체 의안', 'BILLRCP', { ERACO: `제${AGE}대` })) {
    const known = bills.get(r.BILL_NO);
    if (known) { if (!known.result) known.result = clean(r.PROC_RSLT); continue; }
    const b = {
      no: clean(r.BILL_NO), id: clean(r.BILL_ID), name: clean(r.BILL_NM), date: clean(r.PPSL_DT),
      kind: clean(r.BILL_KIND) || '기타', by: clean(r.PPSR_KIND), reps: [], proposer: clean(r.PPSR_KIND),
      cid: '', cname: '', result: clean(r.PROC_RSLT), referred: '', reviewed: '', done: '', co: [],
    };
    bills.set(b.no, b);
    if (b.by === '의원') others.push(b);
  }
  // 이 의안들은 목록에 발의자가 없어 건별로 조회한다. 발의자는 바뀌지 않으므로 캐시한다.
  const cacheFile = new URL('proposers.json', CACHE);
  const cache = JSON.parse(await readFile(cacheFile, 'utf8').catch(() => '{}'));
  const todo = others.filter(b => !cache[b.id]);
  let n = 0;
  try {
    await pool(todo, 4, async b => {
      const { rows } = await call('BILLINFOPPSR', { BILL_ID: b.id, pIndex: 1, pSize: 300 });
      if (rows.length) {
        const isRep = r => clean(r.REP_DIV) === '대표발의';
        cache[b.id] = {
          proposer: clean(rows[0].PPSR_CN),
          reps: rows.filter(isRep).map(r => r.NASS_CD),
          co: rows.filter(r => !isRep(r)).map(r => r.NASS_CD),
        };
      }
      process.stdout.write(`\r결의안 등 발의자: ${++n}/${todo.length}   `);
    });
  } finally {
    await mkdir(CACHE, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(cache));
  }
  if (todo.length) process.stdout.write('\n');
  for (const b of others) Object.assign(b, cache[b.id]);
  return bills;
}

// ---------- 위원회 ----------
async function loadCommittees() {
  const roster = await all('위원 명단', 'nktulghcadyhmiqxi');
  const seats = new Map();
  for (const r of roster) {
    if (!seats.has(r.DEPT_CD)) seats.set(r.DEPT_CD, []);
    seats.get(r.DEPT_CD).push([r.MONA_CD, clean(r.JOB_RES_NM), clean(r.HG_NM), clean(r.POLY_NM)]);
  }
  return (await all('위원회', 'nxrvzonlafugpqjuh'))
    // 활동이 끝난 특별위원회는 현재 위원 명단이 없다.
    .filter(r => r.CMT_DIV_NM === '상임위원회' || seats.has(r.HR_DEPT_CD) || !KEY)
    .map(r => ({
      id: clean(r.HR_DEPT_CD), name: clean(r.COMMITTEE_NAME), type: clean(r.CMT_DIV_NM),
      chair: clean(r.HG_NM), vice: list(r.HG_NM_LIST), limit: r.LIMIT_CNT, count: r.CURR_CNT,
      members: KEY ? seats.get(r.HR_DEPT_CD) || [] : [],
    }));
}

// ---------- 저장 ----------
const save = (name, data) => writeFile(new URL(name, OUT), JSON.stringify(data));

if (!KEY) console.log('인증키(ASSEMBLY_API_KEY)가 없어 샘플 데이터만 받습니다. 전체 데이터는 README를 참고하세요.\n');

const members = await loadMembers();
const committees = await loadCommittees();
const bills = [...(await loadBills(members)).values()].sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no));

if (KEY && (members.length < 250 || bills.length < 1000 || committees.length < 17)) {
  throw new Error(`받은 자료가 비정상적으로 적어 저장하지 않았습니다 (의원 ${members.length}, 의안 ${bills.length}, 위원회 ${committees.length}).`);
}

const byId = new Map(members.map(m => [m.id, m]));
const reps = new Map(members.map(m => [m.id, []]));
for (const m of members) { m.n = STATUS_KEYS.map(() => 0); m.co = 0; }
for (const b of bills) {
  for (const id of b.reps) if (byId.has(id)) {
    reps.get(id).push(b);
    byId.get(id).n[STATUS_KEYS.indexOf(statusOf(b.result))]++;
  }
  for (const id of b.co) if (byId.has(id)) byId.get(id).co++;
}
const row = b => FIELDS.map(f => b[f]);

const org = JSON.parse(await readFile(new URL('org.json', OUT), 'utf8'));
for (const c of committees) {
  c.n = STATUS_KEYS.map(() => 0);
  for (const b of bills) if ((b.cid && b.cid === c.id) || b.cname === c.name || (b.cname && b.cname === org.renamed?.[c.name])) c.n[STATUS_KEYS.indexOf(statusOf(b.result))]++;
}

// 법안 내용은 양이 많아 의안번호 앞 다섯 자리(100건)씩 나눠 두고 화면에서 필요한 만큼만 읽는다.
const texts = await loadSummaries(bills, call, pool);
const shards = { text: new Map(), gist: new Map() };
for (const b of bills) {
  b.gist = texts[b.no] ? gistOf(texts[b.no]) : '';
  if (!texts[b.no]) continue;
  const k = b.no.slice(0, 5);
  for (const [kind, v] of [['text', texts[b.no]], ['gist', b.gist]]) {
    if (!shards[kind].has(k)) shards[kind].set(k, {});
    shards[kind].get(k)[b.no] = v;
  }
}
for (const [kind, map] of Object.entries(shards)) {
  await rm(new URL(`${kind}/`, OUT), { recursive: true, force: true });
  await mkdir(new URL(`${kind}/`, OUT), { recursive: true });
  for (const [k, v] of map) await save(`${kind}/${k}.json`, v);
}

await rm(new URL('members/', OUT), { recursive: true, force: true });
await mkdir(new URL('members/', OUT), { recursive: true });
// 약력은 의원 상세에서만 쓰므로 의원별 파일에 둔다.
for (const m of members) await save(`members/${m.id}.json`, { bio: m.bio, bills: { fields: [...FIELDS, 'gist'], rows: reps.get(m.id).map(b => [...row(b), b.gist]) } });
await save('members.json', members.map(({ bio, ...m }) => m));
await save('committees.json', committees);
await save('bills.json', { fields: FIELDS, rows: bills.map(row) });
const index = new Map(members.map((m, i) => [m.id, i]));
await save('cosponsors.json', {
  members: members.map(m => m.id),
  bills: Object.fromEntries(bills.map(b => [b.no, b.co.map(id => index.get(id)).filter(i => i !== undefined)]).filter(([, v]) => v.length)),
});
await save('meta.json', { sample: !KEY, updatedAt: new Date().toISOString(), age: AGE, texts: Object.values(texts).filter(Boolean).length, members: members.filter(m => !m.former).length, bills: bills.length });
await import('./build-index.mjs');

console.log(`\n저장 완료: 의원 ${members.length}명, 의안 ${bills.length}건, 위원회 ${committees.length}개${KEY ? '' : ' (샘플)'}`);
if (KEY) {
  const ids = new Set(committees.map(c => c.id)), names = new Set(committees.map(c => c.name));
  for (const old of Object.values(org.renamed || {})) names.add(old);
  const gone = new Map();
  for (const b of bills) if (b.cname && !ids.has(b.cid) && !names.has(b.cname)) gone.set(b.cname, (gone.get(b.cname) || 0) + 1);
  if (gone.size) console.log('현재 위원회 목록에 없는 소관위(활동이 끝난 특별위원회 등):', Object.fromEntries(gone));
  const orphan = bills.filter(b => b.by === '의원' && !b.reps.length).length;
  if (orphan) console.log(`대표발의자를 확인하지 못한 의원 발의 의안: ${orphan}건`);
}
