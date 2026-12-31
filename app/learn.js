// 입법과정·기본개념 도식. 내용은 헌법과 국회법 조문을 따른다.
// 법이 바뀌면 LAW와 아래 문구를 함께 고친다. (확인한 조문: 국회법 법률 제21883호)
const LAW = {
  text: '헌법, 국회법(2026.10.2. 시행)',
  links: [
    ['국회법 원문', 'https://www.law.go.kr/법령/국회법'],
    ['헌법 원문', 'https://www.law.go.kr/법령/대한민국헌법'],
    ['국회 입법예고 안내', 'https://pal.assembly.go.kr/napal/main/contents.do?menuNo=1100024'],
  ],
};
const sources = `<footer><p>근거: ${LAW.text}. 이해를 돕기 위해 줄여 쓴 설명이라 예외가 있을 수 있습니다.</p>${LAW.links.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`).join('')}</footer>`;

export const learnNav = on => `<nav class="sub" aria-label="국회 알기">${[['org', '조직도'], ['process', '입법과정'], ['basics', '기본개념']].map(([k, t]) => `<a href="#/${k}"${k === on ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;

// ---------- 입법과정 ----------
const FLOW = [
  { who: '의원 · 정부', name: '법안을 낸다', term: '발의 · 제출', text: '의원은 10명 이상의 찬성으로 발의하고, 정부도 제출할 수 있습니다. 위원회가 직접 만들어 위원장 이름으로 내기도 합니다.', law: '헌법 52조, 국회법 51·79조' },
  { who: '국회의장', name: '담당 위원회로 보낸다', term: '본회의 보고 · 회부', text: '의장이 본회의에 보고하고, 내용에 맞는 상임위원회에 넘깁니다.', law: '국회법 81조' },
  { who: '위원회', name: '국민에게 미리 알린다', term: '입법예고', text: '10일 이상 인터넷 등에 공개하고, 누구나 의견을 낼 수 있습니다. 긴급한 경우 등에는 생략하기도 합니다.', law: '국회법 82조의2' },
  {
    who: '위원회', name: '위원회가 꼼꼼히 따진다', term: '위원회 심사', big: true,
    text: '법안을 가장 자세히 살피는 단계입니다.',
    sub: [['상정', '일부개정안은 회부 15일, 제정·전부개정안은 20일이 지나야'], ['검토보고 · 대체토론', '전문위원 보고를 듣고 전체 문제를 토론'], ['소위원회 심사', '적은 인원이 조문을 자세히 검토'], ['찬반토론 · 표결', '절반 넘게 출석하고, 출석한 위원의 절반 넘게 찬성']],
    exits: [['대안반영폐기', '비슷한 법안들을 위원회 대안 하나로 합치고 원래 법안은 폐기합니다. 내용은 대안에 담깁니다.'], ['폐기', '본회의에 올리지 않기로 결정하면 끝납니다. 7일 안에(폐회·휴회 기간 제외) 의원 30명 이상이 요구하면 본회의에 올립니다.']],
    law: '국회법 54·58·59·87조',
  },
  { who: '법제사법위원회', name: '다른 법과 맞는지 본다', term: '체계 · 자구 심사', text: '법률끼리 충돌하지 않는지, 문구가 정확한지 살핍니다. 이 범위를 벗어나 심사할 수 없습니다. 이유 없이 60일을 넘기면 담당 위원회가 본회의에 바로 올려 달라고 요구할 수 있습니다.', law: '국회법 86조' },
  { who: '본회의', name: '전체 의원이 투표한다', term: '심의 · 의결', text: '재적의원의 절반 넘게 출석하고, 출석의원의 절반 넘게 찬성하면 통과합니다. 찬반이 같으면 부결입니다.', exits: [['부결', '찬성이 모자라면 끝납니다.']], law: '헌법 49조, 국회법 109조' },
  { who: '국회의장', name: '정부로 보낸다', term: '이송', text: '통과된 법안을 의장이 정부에 보냅니다.', law: '국회법 98조' },
];

function presidentFork() {
  return `<div class="fork" role="group" aria-label="대통령의 선택: 공포 또는 재의요구">
    <div class="fork-top"><b>대통령</b>15일 안에 결정</div>
    <div class="fork-cols">
      <div><p class="path">받아들이면</p><div class="box"><b>공포</b>국민에게 널리 알림</div><p class="path">기한 안에 아무 결정도 안 하면</p><div class="box"><b>그대로 법률로 확정</b></div></div>
      <div><p class="path">이의가 있으면</p><div class="box warn"><b>재의요구</b>흔히 '거부권'이라 부름</div><div class="down"></div><div class="box"><b>국회가 다시 투표</b>절반 넘게 출석, 출석 3분의 2 이상 찬성</div>
        <div class="split"><div class="box"><b>찬성</b>법률로 확정</div><div class="box end"><b>모자람</b>폐기</div></div></div>
    </div>
    <div class="fork-end"><b>시행</b>따로 정하지 않으면 공포 후 20일이 지나 효력 발생</div>
    <p class="law">헌법 53조</p></div>`;
}

export function processHtml({ stats, example }) {
  const step = (s, i) => `<li class="${s.big ? 'big' : ''}"><span class="no">${i + 1}</span><div class="step">
      <span class="who-tag">${s.who}</span><h3>${s.name}</h3><p class="term">${s.term}</p><p>${s.text}</p>
      ${s.sub ? `<ol class="mini">${s.sub.map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ol>` : ''}
      ${s.exits ? `<div class="exits"><p>여기서 끝나는 경우</p>${s.exits.map(([t, d]) => `<div><b>${t}</b> ${d}</div>`).join('')}</div>` : ''}
      <p class="law">${s.law}</p></div></li>`;
  return `<p class="lead">법안 하나가 법이 되기까지 거치는 길입니다.</p>
    <ol class="flow">${FLOW.map(step).join('')}<li><span class="no">${FLOW.length + 1}</span><div class="step"><span class="who-tag">대통령</span><h3>법으로 알리거나, 다시 논의해 달라고 한다</h3><p class="term">공포 · 재의요구</p>${presidentFork()}</div></li></ol>
    <p class="notice plain">처리되지 못한 법안은 회기가 끝나도 남아 있지만, 국회의원 임기(4년)가 끝나면 모두 폐기됩니다. <span class="law">헌법 51조</span></p>
    <h2>빠른 길: 신속처리안건</h2>
    <p>흔히 '패스트트랙'이라고 합니다. 재적의원 또는 담당 위원회 위원의 5분의 3 이상이 찬성하면 지정되고, 기한을 넘기면 다음 단계로 자동으로 넘어갑니다.</p>
    <div class="track" role="img" aria-label="담당 위원회 최대 60일, 법제사법위원회 최대 30일, 그다음 처음 열리는 본회의에 상정"><div style="flex:60"><b>60일</b>담당 위원회</div><div style="flex:34"><b>30일</b>법사위</div><div class="goal" style="flex:34"><b>상정</b>다음 본회의</div></div>
    <p class="law">국회법 85조의2 (2026년 9월 개정으로 바뀐 기간)</p>
    <h2>제22대 법률안은 지금</h2>
    <div id="stats">${stats}</div>
    ${example ? `<h2>실제 법안으로 따라가 보기</h2><ul class="cards">${example}</ul>` : ''}
    ${sources}`;
}

// ---------- 기본개념 ----------
function votes(total) {
  const up = f => Math.ceil(total * f - 1e-9), half = Math.floor(total / 2) + 1;
  return [
    [10, '10명', '법안 발의', '의원 10명 이상 찬성'],
    [20, '20명', '교섭단체 구성', '소속 의원 20명 이상인 정당 등'],
    [up(1 / 5), '5분의 1', '본회의 열기', '재적 5분의 1 이상 출석'],
    [up(1 / 4), '4분의 1', '임시회 요구', '재적 4분의 1 이상 요구'],
    [up(1 / 3), '3분의 1', '무제한토론 요구, 장관 탄핵·해임건의 발의', '재적 3분의 1 이상'],
    [half, '과반', '의장 선출, 장관 탄핵소추·해임건의 의결', '재적 과반수 찬성'],
    [up(3 / 5), '5분의 3', '신속처리안건 지정, 무제한토론 끝내기', '재적 5분의 3 이상 찬성'],
    [up(2 / 3), '3분의 2', '헌법개정안, 대통령 탄핵소추, 의원 제명', '재적 3분의 2 이상 찬성'],
  ];
}

function yearChart() {
  const start = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
  const x = d => 6 + d * 348 / 365;
  const span = (m, d, m2, d2) => [x(start[m - 1] + d - 1), x(start[m2 - 1] + d2)];
  const bar = ([a, b], cls) => `<rect class="${cls}" x="${a.toFixed(1)}" y="26" width="${(b - a).toFixed(1)}" height="26" rx="3"/>`;
  const extra = [[2, 1, 2, 28], [3, 1, 3, 30], [4, 1, 4, 30], [5, 1, 5, 30], [6, 1, 6, 30], [8, 16, 8, 31]].map(a => bar(span(...a), 'ex')).join('');
  const due = x(start[11] + 1.5);
  return `<svg class="year" viewBox="0 0 360 92" role="img" aria-label="국회의 1년: 임시회는 2월부터 6월까지 매월 1일과 8월 16일에, 정기회는 9월 1일부터 100일 동안 열린다. 예산안 의결 기한은 12월 2일이다.">
    ${start.slice(0, 12).map((s, i) => `<text x="${((x(s) + x(start[i + 1])) / 2).toFixed(1)}" y="16" font-size="11">${i + 1}월</text>`).join('')}
    <rect class="base" x="6" y="26" width="348" height="26" rx="3"/>${extra}${bar(span(9, 1, 12, 9), 'reg')}
    <text x="${x(105).toFixed(1)}" y="43" font-size="12" class="on-ex">임시회</text><text x="${x(290).toFixed(1)}" y="43" font-size="12" class="on-reg">정기회 100일</text>
    <path d="M${due.toFixed(1)} 52V66" class="due"/><text x="354" y="80" font-size="11.5" class="end">12월 2일 예산안 의결 기한</text></svg>`;
}

const JOBS = [
  ['법을 만든다', '법률을 새로 만들고 고치고 없앱니다. 헌법개정안도 의결합니다.', '헌법 40·52·130조'],
  ['나라 살림을 정한다', '정부가 낸 예산안을 심의해 확정하고 결산을 살핍니다.', '헌법 54조, 국회법 45조'],
  ['정부를 살핀다', '국정감사와 국정조사를 하고, 법을 어긴 고위 공직자의 탄핵소추를 의결합니다.', '헌법 61·65조'],
];
const ROLES = [
  ['국회의장', '1명 · 임기 2년', '국회를 대표하고 회의를 진행합니다. 상임위원회 위원은 맡을 수 없습니다.'],
  ['국회부의장', '2명 · 임기 2년', '의장이 자리를 비우면 의장이 지정한 부의장이 대신합니다.'],
  ['위원장', '위원회마다 1명', '상임위원장은 본회의에서 뽑고, 위원회를 이끕니다.'],
  ['간사', '교섭단체마다 1명', '위원회 안에서 각 교섭단체를 대표해 일정과 안건을 협의합니다.'],
  ['교섭단체', '의원 20명 이상', '국회 운영을 협의하는 단위입니다. 대표를 흔히 원내대표라고 부릅니다.'],
];
const WORDS = [
  ['계류', '법안이 아직 처리되지 않고 심사를 기다리거나 심사 중인 상태.'],
  ['회부', '의장이 법안을 담당 위원회로 넘기는 것.'],
  ['상정', '회의에서 다룰 안건으로 올리는 것.'],
  ['원안가결 · 수정가결', '낸 그대로 통과하면 원안가결, 내용을 고쳐 통과하면 수정가결.'],
  ['대안', '위원회가 여러 법안의 내용을 합치거나 고쳐 새로 만든 법안.'],
  ['대안반영폐기', '내용이 대안에 담겨 원래 법안은 폐기로 정리하는 것. 내용까지 버려졌다는 뜻이 아닙니다.'],
  ['제정 · 전부개정 · 일부개정', '새 법을 만들면 제정, 전체를 새로 쓰면 전부개정, 일부만 고치면 일부개정.'],
  ['대표발의 · 공동발의', '여러 의원이 함께 낸 법안에서 중심이 된 의원이 대표발의자, 함께 이름을 올린 의원이 공동발의자.'],
  ['무제한토론', '시간 제한 없이 이어 가는 본회의 토론. 흔히 필리버스터라고 합니다.'],
  ['회기', '국회가 회의를 여는 기간. 정기회는 100일, 임시회는 30일을 넘을 수 없습니다.'],
];

export function basicsHtml({ total, standing }) {
  const v = votes(total), half = Math.floor(total / 2) + 1, pass = Math.floor(half / 2) + 1;
  return `<h2>국회가 하는 일</h2>
    <ul class="cards three">${JOBS.map(([t, d, l]) => `<li><div class="card"><strong>${t}</strong><span>${d}</span><span class="law">${l}</span></div></li>`).join('')}</ul>
    <h2>어디서 결정할까</h2>
    <div class="nest"><p><b>본회의</b> 의원 ${total}명 전체가 모여 최종 결정</p>
      <div class="nest"><p><b>위원회</b> 분야별로 나눠 먼저 심사</p>
        <div class="pair"><a href="#/committees"><b>상임위원회 ${standing}개</b>교육, 국방처럼 분야마다 늘 있음</a><a href="#/committees"><b>특별위원회</b>특정 안건을 위해 기간을 정해 둠. 예산결산특위는 늘 있음</a></div>
        <div class="nest"><p><b>소위원회</b> 위원 몇 명이 조문을 하나하나 검토</p></div></div></div>
    <p class="law">국회법 35·44·45·57조 · 안쪽에서 심사해 바깥으로 올립니다</p>
    <h2>누가 어떤 역할을 할까</h2>
    <ul class="roles">${ROLES.map(([n, k, d]) => `<li><div><b>${n}</b><span>${k}</span></div><p>${d}</p></li>`).join('')}</ul>
    <p class="law">헌법 48조, 국회법 9·10·12·33·39·41·50조</p>
    <h2>몇 명이 필요할까</h2>
    <div class="callout"><b>일반 법안은 최소 ${half}명 출석, 그중 ${pass}명 찬성</b><span>재적 ${total}명의 절반 넘게 나와서, 나온 사람의 절반 넘게 찬성해야 합니다. 많이 나올수록 필요한 찬성도 늘어납니다.</span></div>
    <ul class="votes">${v.map(([n, f, t, d]) => `<li><div class="v-head"><b>${t}</b><span>${n}명</span></div><div class="v-bar" aria-hidden="true"><i style="width:${(n / total * 100).toFixed(1)}%"></i></div><p>${f === `${n}명` ? d : `${d} · 지금 재적 ${total}명 기준`}</p></li>`).join('')}</ul>
    <p class="law">헌법 47·63·64·65·130조, 국회법 15·33·73·79·85조의2·106조의2</p>
    <h2>국회의 1년</h2>${yearChart()}
    <p class="small dim">국회법이 정한 기본일정입니다. 실제 일정은 교섭단체 협의로 달라지고, 임시회는 다른 때에도 열 수 있습니다.</p>
    <p class="law">헌법 47·54조, 국회법 4·5조의2</p>
    <h2>자주 나오는 말</h2>
    <dl class="words">${WORDS.map(([w, d]) => `<div><dt>${w}</dt><dd>${d}</dd></div>`).join('')}</dl>
    <a class="btn primary" href="#/process" style="margin-top:20px">입법과정 그림으로 보기</a>
    ${sources}`;
}
