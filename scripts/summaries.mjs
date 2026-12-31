// 법률안별 제안이유·주요내용. API가 의안번호 하나씩만 받으므로 한 번 받은 것은 .cache에 두고 다시 묻지 않는다.
// .cache가 비어 있으면(GitHub Actions 첫 실행 등) 저장소에 있는 app/data/text를 이어받는다.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';

const DIR = new URL('../.cache/', import.meta.url);
const FILE = new URL('summaries.json', DIR);
const TEXT = new URL('../app/data/text/', import.meta.url);
const RECHECK_DAYS = 45; // 갓 발의된 법률안은 내용이 늦게 올라오므로 이 기간에는 다시 확인한다.

export async function loadSummaries(bills, call, pool) {
  const got = {};
  for (const f of await readdir(TEXT).catch(() => [])) Object.assign(got, JSON.parse(await readFile(new URL(f, TEXT), 'utf8')));
  Object.assign(got, JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}')));
  const recent = new Date(Date.now() - RECHECK_DAYS * 864e5).toISOString().slice(0, 10);
  const todo = bills.filter(b => b.kind === '법률안' && (got[b.no] === undefined || (got[b.no] === '' && b.date >= recent)));
  const save = async () => { await mkdir(DIR, { recursive: true }); await writeFile(FILE, JSON.stringify(got)); };
  let n = 0;
  try {
    await pool(todo, 12, async b => {
      const { rows } = await call('BPMBILLSUMMARY', { BILL_NO: b.no, pIndex: 1, pSize: 5 });
      got[b.no] = String(rows[0]?.SUMMARY ?? '').replace(/\r\n?/g, '\n').trim();
      if (++n % 1000 === 0 || n === todo.length) console.log(`법안 내용: ${n}/${todo.length}`);
      if (n % 4000 === 0) await save();
    });
  } finally {
    await save();
  }
  return got;
}
