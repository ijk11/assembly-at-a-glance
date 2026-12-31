// 국회 자료의 약력 등에는 &middot; 같은 HTML 표기가 글자 그대로 들어 있다. 원래 기호로 되돌린다.
const NAMED = {
  middot: '·', bull: '•', nbsp: ' ', shy: '', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', quot: '"', apos: "'", lt: '<', gt: '>',
  sim: '∼', ndash: '–', mdash: '—', hellip: '…', times: '×', deg: '°', rarr: '→', larr: '←', prime: '′', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™',
};
export const decodeEntities = s => s.replace(/&amp;/g, '&').replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => {
  if (name) return NAMED[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
