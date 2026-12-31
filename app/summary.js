// 국회가 공개한 '제안이유 및 주요내용' 원문을 나누고 발췌한다. 새 문장을 만들지 않는다.
const HEAD = /^\s*(?:\d+\.\s*)?(?:대안의\s*)?((?:제안\s*이유|주요\s*내용)(?:\s*및\s*(?:제안\s*이유|주요\s*내용))?|참고\s*사항|부대\s*의견)\s*[.:]?\s*$/;
const ITEM = /^\s*(?:[가-하]\.|\d{1,2}[).]|[①-⑳])\s*/;

// → [{ title, blocks: [{ item: bool, text }] }]
export function parseSummary(text) {
  const out = [];
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line === '.') continue;
    const h = line.match(HEAD);
    if (h) { cur = { title: h[1].replace(/\s+/g, ' '), blocks: [] }; out.push(cur); continue; }
    if (!cur) { cur = { title: '제안이유 및 주요내용', blocks: [] }; out.push(cur); }
    cur.blocks.push({ item: ITEM.test(line), text: line });
  }
  return out.filter(s => s.blocks.length);
}

const sentences = t => t.split(/(?<=[음임함됨짐님슴]\s?(?:\([^()]*\))?\.{1,2})\s+/).map(s => s.trim()).filter(Boolean);
const tidy = s => s
  .replace(/\s*\((?:안|현행|법률|법|제\d|부칙|별표|종전)[^()]*(?:\([^()]*\)[^()]*)*\)/g, '')
  .replace(ITEM, '').replace(/^(?:이에 따라|이에|따라서|그래서)[,\s]+/, '')
  .replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();

// 항목 제목이 짧으면 앞의 몇 개를 이어 보여준다.
function firstItems(parts) {
  const items = parts.find(s => /^주요/.test(s.title))?.blocks.filter(b => b.item).map(b => tidy(b.text)).filter(Boolean) || [];
  let out = items[0] || "";
  for (let i = 1; i < items.length && out.length < 40; i++) out += ` / ${items[i]}`;
  return out;
}

// 원문에서 '그래서 무엇을 바꾸려는지'를 말하는 문장 하나를 고른다.
export function gistOf(text, max = 200) {
  const parts = parseSummary(text).filter(s => !/참고|부대/.test(s.title));
  const lines = parts.flatMap(s => s.blocks.flatMap(b => sentences(b.text)));
  if (!lines.length) return '';
  const pick = lines.findLast(s => /^(?:이에|따라서|그래서)[,\s]/.test(s))
    || firstItems(parts)
    || lines.findLast(s => /(?:려는|하고자|도록)/.test(s)) || lines.at(-1);
  const g = tidy(pick);
  return g.length > max ? g.slice(0, max).replace(/\s+\S*$/, '') + '…' : g;
}
