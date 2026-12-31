// app/data/text의 법안 내용으로 검색 색인(app/data/index)을 만든다.
// 언제든 다시 만들 수 있으므로 저장소에는 넣지 않고, 배포할 때 만든다.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { END, encode, norm, SHARDS, shardOf } from '../app/search.js';

const DATA = new URL('../app/data/', import.meta.url);
const OUT = new URL('index/', DATA);

const { age } = JSON.parse(await readFile(new URL('meta.json', DATA), 'utf8'));
const base = age * 100000;
const docs = [];
for (const f of await readdir(new URL('text/', DATA))) {
  for (const [no, text] of Object.entries(JSON.parse(await readFile(new URL(`text/${f}`, DATA), 'utf8')))) docs.push([no - base, norm(text) + END]);
}
docs.sort((a, b) => a[0] - b[0]);
if (!docs.length || docs[0][0] < 1 || !docs.every(([id]) => Number.isInteger(id))) throw new Error('색인을 만들 수 없는 의안번호가 있습니다.');

const posts = new Map();
for (const [id, text] of docs) {
  const seen = new Set();
  for (let i = 0; i + 3 <= text.length; i++) seen.add(text.substr(i, 3));
  for (const g of seen) { const p = posts.get(g); if (p) p.push(id); else posts.set(g, [id]); }
}
const parts = Array.from({ length: SHARDS }, () => ({}));
for (const [g, ids] of posts) parts[shardOf(g)][g] = encode(ids);

// 빈 조각도 써 둔다. 그래야 '없는 낱말'과 '불러오기 실패'가 구분된다.
await mkdir(OUT, { recursive: true });
await Promise.all(parts.map((p, i) => writeFile(new URL(`${i}.json`, OUT), JSON.stringify(p))));
console.log(`검색 색인: 법안 ${docs.length}건, 조각 ${SHARDS}개`);
