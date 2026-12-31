// 법안 내용 검색. 본문을 세 글자씩 잘라 만든 색인에서 검색어가 걸리는 조각만 읽는다.
// 색인을 만드는 scripts/build-index.mjs와 앱이 함께 쓴다.
export const SHARDS = 1024;
// 띄어쓰기, 가운뎃점, 따옴표·낫표는 있으나 없으나 같은 글로 본다.
const SKIP = /[\s·ㆍ・•‧「」『』“”‘’"']/;
const SKIP_ALL = new RegExp(SKIP, 'g');
export const norm = s => s.toLowerCase().replace(SKIP_ALL, '');
// 글 끝에 있는 두 글자 낱말도 걸리도록 끝을 표시한다.
export const END = '\n';
// 앞 두 글자로 조각을 정한다. 그래서 두 글자 검색도 조각 하나로 끝난다.
export const shardOf = g => ((g.charCodeAt(0) * 31 + g.charCodeAt(1)) % 65521) % SHARDS;

// 의안번호 목록은 앞 번호와의 차이만 5비트씩 적는다.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE = new Map([...ABC].map((c, i) => [c, i]));
export function encode(ids) {
  let out = '', last = 0;
  for (const id of ids) {
    let d = id - last;
    last = id;
    while (d > 31) { out += ABC[32 | (d & 31)]; d >>= 5; }
    out += ABC[d];
  }
  return out;
}
export function decode(s) {
  const ids = [];
  let last = 0, d = 0, shift = 0;
  for (const c of s) {
    const v = VALUE.get(c);
    d |= (v & 31) << shift;
    if (v & 32) { shift += 5; continue; }
    ids.push(last += d);
    d = shift = 0;
  }
  return ids;
}

// 띄어 쓴 낱말은 모두 들어 있어야 한다. 한 글자 낱말은 찾지 않는다.
export const terms = q => [...new Set(q.split(/\s+/).map(norm).filter(w => w.length > 1))];

async function idsOf(word, read) {
  if (word.length === 2) {
    const part = await read(shardOf(word));
    return new Set(Object.keys(part).filter(g => g.startsWith(word)).flatMap(g => decode(part[g])));
  }
  const grams = [...new Set(Array.from({ length: word.length - 2 }, (_, i) => word.substr(i, 3)))];
  const parts = await Promise.all(grams.map(g => read(shardOf(g))));
  return grams.map((g, i) => new Set(decode(parts[i][g] || ''))).reduce((a, b) => a.intersection ? a.intersection(b) : new Set([...a].filter(x => b.has(x))));
}
// 내용에 검색어가 들어 있는 의안번호. base는 그 대수의 첫 번호(제22대면 2200000).
export async function findInside(q, read, base) {
  const words = terms(q);
  if (!words.length) return new Set();
  const sets = await Promise.all(words.map(w => idsOf(w, read)));
  return new Set([...sets.reduce((a, b) => new Set([...a].filter(x => b.has(x))))].map(id => String(base + id)));
}

// 검색어가 나오는 대목을 [글, 강조 여부] 조각으로 돌려준다. 없으면 null.
export function snippet(text, q, before = 24, size = 170) {
  const src = text.replace(/\s+/g, ' ').trim();
  const at = [];
  let flat = '';
  [...src].reduce((i, c) => { if (!SKIP.test(c)) { const low = c.toLowerCase(); flat += low; for (let k = 0; k < low.length; k++) at.push(i); } return i + c.length; }, 0);
  const marks = [];
  for (const w of terms(q)) for (let i = flat.indexOf(w); i >= 0; i = flat.indexOf(w, i + w.length)) marks.push([at[i], at[i + w.length - 1] + 1]);
  if (!marks.length) return null;
  marks.sort((a, b) => a[0] - b[0]);
  let from = Math.max(0, marks[0][0] - before);
  // 맨 앞의 '제안이유 및 주요내용' 같은 제목은 건너뛴다.
  const head = src.match(/^(제안\s?이유|주요\s?내용)(\s및\s(제안\s?이유|주요\s?내용))?\s/)?.[0].length || 0;
  if (!from) from = head <= marks[0][0] ? head : 0;
  else from = src.indexOf(' ', from) + 1 > marks[0][0] || src.indexOf(' ', from) < 0 ? marks[0][0] : src.indexOf(' ', from) + 1;
  const to = Math.min(src.length, from + size);
  const out = [];
  let pos = from;
  for (const [a, b] of marks) {
    if (a >= to) break;
    if (b <= pos) continue;
    const s = Math.max(a, pos);
    if (s > pos) out.push([src.slice(pos, s), false]);
    out.push([src.slice(s, b), true]);
    pos = b;
  }
  if (pos < to) out.push([src.slice(pos, to), false]);
  if (from > head) out.unshift(['…', false]);
  if (to < src.length) out.push(['…', false]);
  return out;
}
