// 꼬붕이 해석 엔진: 규칙 기반, 기기 안에서만 동작. 말한 문장을 그대로 저장하고 없는 내용은 만들지 않는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(this, function () {
  'use strict';

  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const TYPE_NAME = { schedule: '일정', work: '업무일지', health: '건강 기록', shopping: '장보기', wish: '구매 예정', todo: '할 일', important: '중요 알림', insurance: '보험', memo: '메모' };

  // ---------- 날짜 (한국시간) ----------
  const kstToday = (now) => new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
  const toD = (s) => new Date(s + 'T00:00:00Z');
  const fmt = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = toD(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
  const diffDays = (a, b) => Math.round((toD(a) - toD(b)) / 864e5);
  const ymd = (y, m, d) => fmt(new Date(Date.UTC(y, m, d)));
  const label = (s) => { if (!s) return '날짜 없음'; const d = toD(s); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${WD[d.getUTCDay()]})`; };
  const timeLabel = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ' ' + m + '분' : ''}`; };

  const KNUM = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
  const PAST = /(았|었|였|했|갔|왔|탔|샀|봤|드렸|먹었|받았|[가-힣]겼|[가-힣]렸)(어|고|는|지|던|다|네|음|$| )|아팠|했던|지난/;

  // 연도를 말하지 않은 날짜가 지난 일인지 앞일인지 가리는 말
  function dateCue(text) {
    const booked = /(예약|예정|약속)(을|를|은|는)?\s?(했|해\s?(놨|뒀|두)|잡|됐|되어|돼|있)|잡혀|잡았/.test(text);
    const done = /다녀|갔다\s?왔|갔었|갔어|갔고|왔어|받았|받고\s?왔|했었|봤|였|샀|드렸|냈어|끝났|아팠/.test(text);
    const ahead = booked || /예약|예정|약속|해야|가야|받아야|받을|갈\s?(거|게|날)|할\s?(거|게|일)|있어|있고|있대|만나기/.test(text);
    if (booked) return /다녀|갔다\s?왔|받고\s?왔/.test(text) ? 'both' : 'future';
    if (done) return 'past';
    if (ahead) return PAST.test(text) ? 'both' : 'future';
    return PAST.test(text) ? 'past' : 'none';
  }
  // 그 월일이 실제로 있는 해만 고른다(2월 29일).
  function occurrence(today, month, day, dir) {
    for (let y = +today.slice(0, 4), i = 0; i < 9; i++, y += dir) {
      const v = ymd(y, month - 1, day);
      if (+v.slice(5, 7) !== month) continue;
      if (dir < 0 ? v <= today : v >= today) return v;
    }
    return null;
  }
  // { date } 또는 둘 중 골라야 하면 { options: [지난 날, 앞날] }
  function guessYear(today, month, day, cue) {
    const prev = occurrence(today, month, day, -1), next = occurrence(today, month, day, 1);
    if (!prev || !next) return null;
    if (prev === next || cue === 'past') return { date: prev };
    if (cue === 'future') return { date: next };
    const ago = diffDays(today, prev), ahead = diffDays(next, today);
    if (cue === 'none' && ago <= 90 && ago <= ahead) return { date: prev };
    if (cue === 'none' && ahead <= 90 && ahead < ago) return { date: next };
    return { options: [prev, next] };
  }

  // 문장에서 날짜·시간을 찾고, 찾은 표현을 뺀 나머지도 돌려준다.
  function parseWhen(text, now) {
    const today = kstToday(now);
    const past = PAST.test(text);
    let rest = text, date = null, time = null, uncertain = false, options = null;
    const take = (re, fn) => { if (date || options) return; const m = rest.match(re); if (!m) return; const v = fn(m); if (v) { date = v; rest = rest.replace(m[0], ' '); } };

    take(/그저께|그제/, () => addDays(today, -2));
    take(/어제|어저께/, () => addDays(today, -1));
    take(/오늘|이따가|이따|방금|아까/, () => today);
    take(/내일\s?모레|모레/, () => addDays(today, 2));
    take(/글피/, () => addDays(today, 3));
    take(/내일/, () => addDays(today, 1));
    take(/(\d+)\s?일\s?(뒤|후|있다가)/, (m) => addDays(today, +m[1]));
    take(/(\d+)\s?일\s?전/, (m) => addDays(today, -m[1]));
    take(/(이번\s?주|다다음\s?주|다음\s?주|담주|지난\s?주|저번\s?주)?\s?([월화수목금토일])(요일|욜)/, (m) => {
      const dow = toD(today).getUTCDay(), target = WD.indexOf(m[2]);
      const monday = addDays(today, -((dow + 6) % 7)), off = (target + 6) % 7;
      const w = (m[1] || '').replace(/\s/g, '');
      if (w) return addDays(monday, off + ({ 이번주: 0, 다음주: 7, 담주: 7, 다다음주: 14, 지난주: -7, 저번주: -7 })[w]);
      let diff = target - dow;
      if (past) { if (diff > 0) diff -= 7; } else if (diff < 0) diff += 7;
      return addDays(today, diff);
    });
    take(/(\d{4})\s?년\s?(\d{1,2})\s?월\s?(\d{1,2})\s?일/, (m) => ymd(+m[1], m[2] - 1, +m[3]));
    take(/(작년|올해|내년)\s?(\d{1,2})\s?월\s?(\d{1,2})\s?일/, (m) => ymd(+today.slice(0, 4) + { 작년: -1, 올해: 0, 내년: 1 }[m[1]], m[2] - 1, +m[3]));
    const md = !date && rest.match(/(?<!\d)(\d{1,2})\s?월\s?(\d{1,2})\s?일/);
    if (md && +md[1] >= 1 && +md[1] <= 12 && +md[2] >= 1 && +md[2] <= 31) {
      const g = guessYear(today, +md[1], +md[2], dateCue(text));
      if (g) { date = g.date || null; options = g.options || null; rest = rest.replace(md[0], ' '); }
    }
    take(/(이번\s?달|다음\s?달|담달|지난\s?달)?\s?(?<!\d)(\d{1,2})일(?!\s?(동안|간|치|째|분))/, (m) => {
      const y = +today.slice(0, 4); let mo = +today.slice(5, 7) - 1; const w = (m[1] || '').replace(/\s/g, ''), day = +m[2];
      if (day < 1 || day > 31) return null;
      if (w === '다음달' || w === '담달') mo += 1;
      else if (w === '지난달') mo -= 1;
      else if (!w) {
        const cue = dateCue(text), v = ymd(y, mo, day);
        if (cue === 'past' && v > today) mo -= 1;
        else if (cue === 'future' && v < today) mo += 1;
        else if (cue !== 'past' && cue !== 'future' && v !== today) {
          // 이번 달의 지난 날인지 다음 달인지 알 수 없으면 묻는다.
          if (v < today) { options = [v, ymd(y, mo + 1, day)]; rest = rest.replace(m[0], ' '); return null; }
        }
      }
      return ymd(y, mo, day);
    });
    if (!date && /며칠|다음\s?주|담주|이번\s?주|지난\s?주|저번\s?주|다음\s?달|지난\s?달|저번\s?달|월말|월초|주말|얼마\s?전/.test(rest)) uncertain = true;

    const tm = rest.match(/(오전|오후|아침|점심|저녁|밤|새벽|낮)?\s?(\d{1,2}|열한|열두|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉)\s?시(?!간)(\s?(반|(\d{1,2})\s?분))?(에)?/);
    if (tm) {
      let h = KNUM[tm[2]] || +tm[2];
      const ap = tm[1];
      if (/오후|저녁|밤|낮/.test(ap || '') && h < 12) h += 12;
      else if (ap === '점심' && h < 6) h += 12;
      else if (!ap && h >= 1 && h <= 6) h += 12;
      if (h < 24) {
        const min = tm[4] === '반' ? 30 : tm[5] ? +tm[5] : 0;
        time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
        rest = rest.replace(tm[0], ' ');
      }
    }
    return { date, time, uncertain: !date && (uncertain || !!options), options, rest: rest.replace(/\s+/g, ' ').trim() };
  }

  // ---------- 대상자(별칭) ----------
  const NOT_NAME = /^(날|글|솜|마음|아저|아가|선생|사장|손|부모|기사|아드|따|고객|어|할머|할아버|간호사|의사|원장|팀장|과장|스)$/;
  const TAIL = '(?=$|\\s|님|씨|어르신|할머니|할아버지|가|는|은|이|을|를|한테|에게|랑|의|도|네|댁|께|,)';
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function findSubject(text, known) {
    for (const s of known || []) if (new RegExp(`(^|\\s)${esc(s)}${TAIL}`).test(text)) return s;
    let m = text.match(/(?:^|\s)([A-Z])(?=$|\s|님|씨|어르신|할머니|할아버지|가|는|이|한테|랑|의|,)/);
    if (m) return m[1];
    m = text.match(/(?:^|\s)(에이치|에이|에프|제이|케이)\s?(?=님|씨|어르신|할머니|할아버지|가\s|는\s|한테|랑\s|\s|$)/);
    if (m) return { 에이: 'A', 에프: 'F', 에이치: 'H', 제이: 'J', 케이: 'K' }[m[1]];
    m = text.match(/([가-힣]{1,4})\s?(어르신|할머니|할아버지)/);
    if (m) return m[1] + ' ' + m[2];
    m = text.match(/(?:^|\s)([가-힣]{1,4})(님|씨)(?=$|\s|이|가|는|한테|랑|의|,|께)/);
    if (m && !NOT_NAME.test(m[1])) return m[1] + m[2];
    return null;
  }

  // ---------- 실명 → 별칭 ----------
  // 대응표는 휴대폰 안에만 저장된다. 보험 기록을 뺀 모든 기록은 저장·검색 전에 실명을 별칭으로 바꾼다.
  const spaced = (name) => Array.from(name.replace(/\s/g, '')).map(esc).join('\\s?');
  // 한 줄에 '이름/다른이름=별칭' (→ 도 가능). 잘못된 줄은 버리지 않고 알려 준다.
  function parseAliases(text) {
    const list = [], bad = [];
    for (const raw of String(text || '').split(/\n|,/)) {
      if (!raw.trim()) continue;
      const m = raw.trim().match(/^(.+?)\s*(?:=|→|->)\s*(.+)$/);
      const names = m ? m[1].split('/').map((s) => s.trim()).filter((s) => s.replace(/\s/g, '').length > 1) : [];
      const alias = m ? m[2].trim() : '';
      if (names.length && alias && !names.includes(alias)) list.push({ names, alias }); else bad.push(raw.trim());
    }
    return { list, bad };
  }
  // 가져온 설정의 별칭을 기존 것에 합친다. 기존 항목은 지우지 않는다.
  function mergeAliases(base, add) {
    const out = (base || []).map((a) => ({ alias: a.alias, names: a.names.slice() }));
    for (const a of add || []) {
      for (const o of out) if (o.alias !== a.alias) o.names = o.names.filter((n) => !a.names.includes(n));
      const hit = out.find((o) => o.alias === a.alias);
      if (hit) hit.names = [...new Set(a.names.concat(hit.names))];
      else out.push({ alias: a.alias, names: a.names.slice() });
    }
    return out.filter((a) => a.names.length);
  }
  function replaceNames(text, pairs) {
    pairs.sort((x, y) => y[0].length - x[0].length);
    // 이름 앞이 한글이 아닐 때만 바꾼다(낱말 속 우연한 일치 방지).
    return pairs.reduce((t, [n, to]) => t.replace(new RegExp('(^|[^가-힣])' + spaced(n), 'g'), (_m, pre) => pre + to), text);
  }
  const LETTER_KO = { A: '에이', F: '에프', H: '에이치', J: '제이', K: '케이' };
  function tidyLetters(text, aliases) {
    let t = text.replace(/[\[({<]\s*([A-Za-z])\s*[\])}>]/g, '$1');
    for (const a of aliases || []) {
      if (!/^[A-Z]$/.test(a.alias)) continue;
      const said = [a.alias, a.alias.toLowerCase(), LETTER_KO[a.alias]].filter(Boolean).join('|');
      t = t.replace(new RegExp(`(^|\\s)(?:${said})(?=$|\\s|님|씨|어르신|할머니|할아버지|이가|가|는|이|한테|에게|랑|의|도|,|\\.|\\?)`, 'g'), (_m, pre) => pre + a.alias);
    }
    return t;
  }
  function mask(text, aliases) {
    if (!aliases || !aliases.length || typeof text !== 'string') return text;
    text = tidyLetters(text, aliases);
    const pairs = [];
    aliases.forEach((a) => a.names.forEach((n) => pairs.push([n, a.alias])));
    return replaceNames(text, pairs);
  }
  // 보험 기록용: 잘못 들린 이름만 대표 이름(첫 번째)으로 바로잡고 실명은 그대로 둔다.
  function canonical(text, aliases) {
    const pairs = [];
    (aliases || []).forEach((a) => a.names.slice(1).forEach((n) => pairs.push([n, a.names[0]])));
    return replaceNames(text, pairs);
  }
  // 직접 정한 말 바꿈(잘못 들리는 낱말 → 바른 낱말)
  const applyFixes = (text, fixes) => (fixes || []).reduce((t, f) => t.split(f.from).join(f.to), text);
  function parseFixes(text) {
    const list = [], bad = [];
    for (const raw of String(text || '').split(/\n|,/)) {
      if (!raw.trim()) continue;
      const m = raw.trim().match(/^(.+?)\s*(?:=|→|->)\s*(.+)$/);
      if (m && m[1].trim().length > 1 && m[1].trim() !== m[2].trim()) list.push({ from: m[1].trim(), to: m[2].trim() }); else bad.push(raw.trim());
    }
    return { list, bad };
  }

  // 등록한 이름과 한 글자만 다른 이름이 들리면 임의로 연결하지 않고 물어본다.
  function similarName(text, aliases) {
    const names = [];
    (aliases || []).forEach((a) => a.names.forEach((n) => names.push({ n: n.replace(/\s/g, ''), alias: a.alias })));
    for (const word of text.split(/\s+/)) {
      const bare = word.replace(/[.,!?]/g, '').replace(/(님|씨|어르신|할머니|할아버지|이가|한테|에게|께서|가|는|은|이|을|를|랑|의|도|네)$/, '');
      for (const w of [word, bare]) {
        if (!/^[가-힣]{3}$/.test(w) || names.some((x) => x.n === w)) continue;
        const hit = names.find((x) => x.n.length === 3 && x.n[0] === w[0] && Array.from(x.n).filter((c, i) => c !== w[i]).length === 1);
        if (hit) return { heard: w, name: hit.n, alias: hit.alias };
      }
    }
    return nearShortName(text, names);
  }

  const jamo = (w) => Array.from(w).flatMap((c) => { const n = c.charCodeAt(0) - 0xac00; return n < 0 || n > 11171 ? [c, '', ''] : [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28]; });
  const jamoDiff = (a, b) => { const x = jamo(a), y = jamo(b); return x.length === y.length ? x.filter((v, i) => v !== y[i]).length : 9; };
  const COMMON = /^(경기|정리|전기|정기|공기|감기|장미|정말|청소|점심|병원|약국|내일|오늘|어제|언제|아침|저녁)$/;
  function nearShortName(text, names) {
    for (const word of text.split(/\s+/)) {
      const m = word.replace(/[.,!?]/g, '').match(/^([가-힣]{2})(이가|이는|이를|이한테|한테|에게|님|씨|가|는)$/);
      if (!m || COMMON.test(m[1]) || names.some((x) => x.n === m[1] || x.n === m[1] + m[2][0])) continue;
      const hit = names.find((x) => x.n.length === 2 && jamoDiff(x.n, m[1]) === 1);
      if (hit) return { heard: m[1], name: hit.n, alias: hit.alias };
    }
    return null;
  }

  // 이미 저장된 기록에도 적용. 바뀐 건수를 돌려준다. old 는 이전 대응표(별칭 변경 반영용).
  function applyAliases(state, old) {
    const aliases = state.aliases || [];
    const renames = [];
    for (const o of old || []) {
      const now = aliases.find((a) => a.names.some((n) => o.names.includes(n)));
      if (now && now.alias !== o.alias) renames.push([o.alias, now.alias]);
    }
    const fix = (s) => {
      if (typeof s !== 'string') return s;
      for (const [from, to] of renames) s = s.replace(new RegExp('(^|\\s)' + esc(from) + TAIL, 'g'), (_m, pre) => pre + to);
      return mask(s, aliases);
    };
    const known = aliases.map((a) => a.alias);
    let changed = 0;
    for (const r of state.records) {
      if (r.type === 'insurance') continue;
      const before = JSON.stringify(r);
      for (const k of ['text', 'original', 'item', 'subject']) if (r[k]) r[k] = fix(r[k]);
      if (r.symptoms) r.symptoms = r.symptoms.map(fix);
      for (const a of aliases) if (r.subject === a.alias + '님' || r.subject === a.alias + '씨') r.subject = a.alias;
      for (const h of r.history || []) for (const k of Object.keys(h.before || {})) h.before[k] = fix(h.before[k]);
      // 문장에 그 사람이 적혀 있는데 대상이 비어 있던 기록은 연결해 준다.
      if (!r.subject && r.type !== 'shopping' && JSON.stringify(r) !== before) r.subject = known.find((k) => findSubject(r.text, [k]) === k) || r.subject;
      if (JSON.stringify(r) !== before) changed++;
    }
    state.subjects = [...new Set((state.subjects || []).map(fix).map((x) => (aliases.find((a) => x === a.alias + '님' || x === a.alias + '씨') || {}).alias || x))];
    return changed;
  }

  // ---------- 문장 나누기 ----------
  const ENDINGS = /(해야\s?(?:해|돼|하고|되고|하는데)|사야\s?(?:해|돼|하고|되고|하는데)|가야\s?(?:해|돼|하고|되고)|야\s?(?:해|돼)|있고|있어|있대|있는데|갔고|갔어|왔어|왔고|했고|했어|드렸고|드렸어|받았고|받았어|탔고|탔어|아팠고|아팠어|샀고|샀어|해\s?줘|줘)(?=\s+(?!뭐|언제|어디|무엇|며칠|누))/g;
  function splitClauses(text) {
    return text.replace(ENDINGS, '$1\n')
      .split(/\n|[.!?;]+\s*|,\s*(?=(?:그리고|또|내일|오늘|모레|어제|아 )\s)|\s(?:그리고|그 ?다음에|또|아 ?맞다|아 ?참)\s|^(?:그리고|또|아 ?맞다|아 ?참)\s/)
      .map((s) => s.trim().replace(/^(그리고|또|음+|어+|아)\s+/, '').replace(/[,]+$/, ''))
      .filter((s) => s.length > 1);
  }

  // ---------- 분류 ----------
  const HEALTH = /병원|입원|퇴원|처방|진료|검진|외래|응급|약\s?(을\s?)?(타|탔|받|수령|지어|지었)|약국|아프|아팠|아파|열이|열\s?나|고열|발열|기침|통증|어지러|어지럽|설사|구토|토했|두통|혈압|혈당|감기|증상|증세|발작|경련|쓰러|기절|낙상|넘어지|넘어졌|숨\s?(이\s?)?(차|찼|가빠|가쁘)|잠을?\s?못\s?(자|잤|주무)|다쳤|다치|골절|수술|깁스|기브스|물리치료|재활(?!용)|치료|정형외과|내과|치과|안과|한의원|주사|검사/;
  const SHOP = /사야|사\s?와야|살\s?(것|거)|장\s?봐야|떨어졌|떨어져|다\s?먹었/;
  const WISH = /사려고|살까|사고\s?싶|살\s?(예정|생각)|장만|바꿔야\s?(겠|할)/;
  const WORK = /근무|업무|일지|청소해|도와\s?드|드렸|서비스|출근|퇴근|케어|목욕|식사\s?(도|수발|챙)|말벗|방문했/;
  const APPT = /예약|약속|진료|만나|모임|회의|방문|검진|면회|행사|교육/;
  const TODO = /해야|해야지|하기$|할\s?일|전화|연락|보내|내야|가야|챙겨야|야\s?(해|돼|지|겠)/;
  const IMPORTANT = /잊지|꼭\s|^꼭|중요|기억해|알려\s?줘/;
  const symptomsOf = (t) => (t.match(/열|기침|통증|어지러움|어지러|어지럽|설사|구토|두통|감기|콧물|몸살|가래|부었|넘어졌|발작|경련|쓰러|기절|[가-힣]+(?:가|이)\s?아(?:프|팠|파)[가-힣]*/g) || []);

  function shoppingItems(clause, w) {
    let head = w.rest.split(/사야|사\s?와야|살\s?(?:것|거)|장\s?봐야|떨어졌|떨어져|다\s?먹었/)[0];
    head = head.replace(/마트(에서|에|가서)?|시장(에서|에|가서)?|장\s?볼\s?때|집에|이제|좀|더|새로|가서|갈 때|올 때/g, ' ').trim();
    return head.split(/\s*(?:이랑|랑\s|하고\s|,|그리고)\s*/)
      .map((s) => s.trim().replace(/(을|를|은|는|이|가)$/, (p, _1, off, str) => (str.length > 2 ? '' : p)).replace(/(.{2,})도$/, '$1').trim())
      .filter((s) => s && s !== '거' && s !== '것');
  }

  function classify(clause, w, today) {
    const future = w.date && w.date > today;
    const past = PAST.test(clause) || !!(w.date && w.date < today);
    if (SHOP.test(clause)) return { type: 'shopping' };
    if (WISH.test(clause)) return { type: 'wish' };
    if (HEALTH.test(clause)) {
      if (!past && (/예약|진료|검진/.test(clause) || w.time)) return { type: 'schedule', appointment: true, health: true };
      if (!past && /해야|가야|야\s?(해|돼)|타러|받으러/.test(clause)) return { type: 'todo', health: true };
      if (!past && future) return { type: 'schedule', appointment: true, health: true };
      return { type: 'health', health: true };
    }
    if (WORK.test(clause) && !future && !TODO.test(clause)) return { type: 'work' };
    if (w.time && !past) return { type: 'schedule', appointment: true };
    if (APPT.test(clause) && !past) return { type: 'schedule', appointment: true };
    if (IMPORTANT.test(clause)) return { type: 'important' };
    if (TODO.test(clause)) return { type: 'todo' };
    if (WORK.test(clause)) return { type: 'work' };
    if (future) return { type: 'schedule' };
    return { type: 'memo' };
  }

  // 날짜가 바뀌어도 헷갈리지 않도록 보여 주는 문장에서 날짜·시간 말은 뺀다(원문은 original에 보존).
  const WHEN_WORDS = /(^|\s)(오늘|내일\s?모레|내일|모레|글피|어제|어저께|그저께|그제|(?:(?:이번|다다음|다음|지난|저번)\s?주\s?)?[월화수목금토일]요일|(?:(?:이번|다음|지난)\s?달\s?)?(?:\d{1,2}\s?월\s?)?\d{1,2}일|\d+\s?일\s?(?:뒤|후)|(?:(?:오전|오후|아침|점심|저녁|밤|새벽|낮)\s?)?(?:\d{1,2}|열한|열두|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉)\s?시(?:\s?(?:반|\d{1,2}\s?분))?)(?:에는|에)?(?=\s|$)/g;
  const shown = (clause) => { const t = clause.replace(WHEN_WORDS, '$1').trim().replace(/\s(있고|있어)$/, '').replace(/\s+/g, ' ').trim(); return t.length > 1 ? t : clause; };

  // ---------- 기록 ----------
  let seq = 0;
  const newId = (now) => now.getTime().toString(36) + '-' + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);
  const norm = (s) => String(s || '').replace(/[\s.,!?]/g, '');
  function change(rec, patch, action, now) {
    const before = {};
    for (const k of Object.keys(patch)) before[k] = rec[k];
    rec.history.push({ at: now.toISOString(), action, before });
    Object.assign(rec, patch);
  }
  const newRecord = (now, fields) => Object.assign({ id: newId(now), createdAt: now.toISOString(), history: [], status: 'open', date: null, time: null, subject: null, needs: null }, fields);
  function line(r, today) {
    const bits = [];
    if (r.date) {
      const late = r.status === 'open' && r.type === 'todo' && !r.time && r.date < today;
      const year = r.date.slice(0, 4) === today.slice(0, 4) ? '' : `${r.date.slice(0, 4)}년 `;
      bits.push(r.date === today ? '오늘' : r.date === addDays(today, 1) ? '내일' : year + label(r.date) + (late ? '부터' : ''));
    }
    if (r.time) bits.push(timeLabel(r.time));
    const state = r.status === 'done' ? ' (완료)' : r.status === 'cancelled' ? ' (취소)' : '';
    return `${bits.join(' ')}${bits.length ? ' · ' : ''}${r.text}${state}`;
  }
  // 검색 답에 쓰는 줄: 누구 것인지와, 날짜를 말하지 않은 기록은 적은 날을 함께 보여 준다.
  function hit(r, today) {
    const who = r.subject && !findSubject(r.text, [r.subject]) ? ` (${r.subject})` : '';
    const wrote = r.createdAt ? label(kstToday(new Date(r.createdAt))) : '';
    const note = !r.date && /health|work|memo/.test(r.type) ? ` (날짜 말 안 함 · ${wrote}에 적음)` : r.guessed ? ' (날짜 말 안 해서 적은 날)' : '';
    return line(r, today) + who + note;
  }

  // ---------- 보험 ----------
  // 보험 기록만 실명을 그대로 쓴다. 말한 사실만 저장하고 지급 여부는 판단하지 않는다.
  const INS_WORD = /보험|진단비|진단금|특약|담보|보장/;
  const KDIGIT = { 일: 1, 한: 1, 이: 2, 두: 2, 삼: 3, 세: 3, 사: 4, 네: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
  const AMOUNT = /(?:(?:\d[\d,]*(?:\.\d+)?|[일이삼사오육칠팔구한두세네])?\s?[십백천]?\s?[만억]\s?)+(?:(?:\d[\d,]*|[일이삼사오육칠팔구])?\s?[십백천]\s?)*(?:원)?|\d[\d,]*\s?원/g;
  function koNum(s) {
    let total = 0, section = 0, num = 0;
    for (const t of s.replace(/[,\s원]/g, '').match(/\d+(?:\.\d+)?|./g) || []) {
      if (/\d/.test(t)) num = +t;
      else if (KDIGIT[t]) num = KDIGIT[t];
      else if (t === '십' || t === '백' || t === '천') { section += (num || 1) * { 십: 10, 백: 100, 천: 1000 }[t]; num = 0; }
      else if (t === '만') { total += ((section + num) || 1) * 1e4; section = num = 0; }
      else if (t === '억') { total = (total + ((section + num) || 1)) * 1e8; section = num = 0; }
    }
    return Math.round(total + section + num);
  }
  function won(n) {
    const eok = Math.floor(n / 1e8), man = Math.floor((n % 1e8) / 1e4), rest = n % 1e4, p = [];
    if (eok) p.push(`${eok}억`);
    if (man) p.push(`${man.toLocaleString('en-US')}만`);
    if (rest || !p.length) p.push(rest.toLocaleString('en-US'));
    return p.join(' ') + '원';
  }
  const COMPANY = /(?:[가-힣A-Za-z]{1,6}\s?(?:생명|화재|해상|손해보험|손보|라이프)|DB\s?손해|KB\s?손해|메리츠|흥국|라이나|AIA|AXA|우체국|농협|새마을금고|신협|수협)/;
  const PRODUCT = /(?:(?:혈관|암|건강|실비|실손|종신|운전자|치아|치매|간병|어린이|연금|상해|질병|심장|뇌|화재|자동차|여행|수술비|통합|정기|변액|저축)\s?)+보험/;
  const coverKey = (name) => norm(name).replace(/(진단비|진단금|보장|특약|담보|금액)/g, '') || norm(name);
  const isAmountSaid = (t) => (t.match(AMOUNT) || []).some((a) => /원|만|억/.test(a));
  function isInsuranceStatement(t) {
    if (!INS_WORD.test(t)) return false;
    if (/내야|납부해야|전화|연락|갱신해야|가야|해야/.test(t) && !/진단비|특약|담보|가입했|보장/.test(t)) return false;
    return isAmountSaid(t) || /가입|들었|들어\s?(있|놨|놓)/.test(t);
  }
  const NOT_PERSON = /^(오늘|내일|어제|이번|지난|우리|보험|보장|가입|진단|그리고|월|매달|다달이|새로|추가|금액|보험료|보험사|가입자|피보험자|계약자|특약|담보)/;
  function personIn(word) {
    const w = String(word || '').replace(/[.,!?]/g, '').replace(/(씨|님)?(의|은|는|이|가|도|을|를|앞으로)?$/, '');
    if (w === '나' || w === '내') return '나';
    return /^[가-힣]{2,4}$/.test(w) && !NOT_PERSON.test(w) && !COMPANY.test(w) && !/보험|진단|암|뇌|심장|원$/.test(w) ? w : null;
  }
  function parseInsurance(text, now) {
    const company = (text.match(COMPANY) || [''])[0].trim() || null;
    const product = (text.replace(company || '\u0000', ' ').match(PRODUCT) || [''])[0].replace(/\s/g, '') || null;
    const role = (re) => { const m = text.match(re); return m ? personIn(m[1]) : null; };
    let insured = role(/피보험자(?:는|가|은|이)?\s*([가-힣]+)/);
    let holder = role(/(?:^|[^피])(?:보험\s?)?(?:가입자|계약자)(?:는|가|은|이)?\s*([가-힣]+)/);
    if (!insured) {
      const lead = personIn(text.split(/\s+/)[0]);
      if (lead) insured = lead;
      else if (holder) insured = null;
      else if (/(^|\s)(나|내|내가|나는)(\s|$)/.test(text)) insured = '나';
    }
    let joined = null;
    const jm = text.match(/(\d{4})\s?년(?:\s?(\d{1,2})\s?월)?(?:\s?(\d{1,2})\s?일)?(?=[^,]{0,8}(?:가입|들었|에))/) || text.match(/(?:작년|재작년|올해)(?:\s?(\d{1,2})\s?월)?/);
    if (jm) {
      const y = +kstToday(now).slice(0, 4);
      joined = /^\d{4}/.test(jm[0]) ? jm[0].replace(/\s+/g, ' ').trim() : `${jm[0].startsWith('재작년') ? y - 2 : jm[0].startsWith('작년') ? y - 1 : y}년${jm[1] ? ' ' + jm[1] + '월' : ''}`;
    }
    const coverages = [];
    let premium = null, from = 0;
    for (const m of text.matchAll(AMOUNT)) {
      if (!/원|만|억/.test(m[0])) continue;
      const amount = koNum(m[0]);
      let seg = text.slice(from, m.index);
      from = m.index + m[0].length;
      if (/보험료|매달|매월|다달이|한\s?달|(^|\s)월\s*$/.test(seg)) { premium = amount; continue; }
      for (const cut of [company, insured && insured !== '나' ? insured : null, holder]) if (cut) seg = seg.split(cut).join(' ');
      seg = seg.replace(PRODUCT, ' ').replace(/\d{4}\s?년(\s?\d{1,2}\s?월)?(\s?\d{1,2}\s?일)?(에)?|(작년|재작년|올해)(\s?\d{1,2}\s?월)?(에)?/g, ' ')
        .replace(/(피보험자|가입자|계약자)(는|가|은|이)?/g, ' ')
        .replace(/(^|\s)(씨|님|의|은|는|이|가|에|도|을|를|나|내|내가|나는|우리)(?=\s|$)/g, ' ')
        .replace(/가입(했고|했어|했는데|한|해)?|들어\s?(있고|있어|놨고|놨어|놓았고)|들었(고|어)|있(고|어|는데)|그리고|하고|이랑|랑|짜리|추가(로)?|바꿔\s?줘|바꿔|수정|변경|정정|으로|로\s|이고|이며|이야|예요|이에요|보험$/g, ' ')
        .replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
        .replace(/(은|는|이|가|도|을|를)$/, '').trim();
      coverages.push({ name: seg || '보장금액', amount });
    }
    return { company, product, insured, holder, joined, premium, coverages };
  }
  function insuranceText(r) {
    const head = [r.insured ? (r.insured === '나' ? '내' : r.insured) : '누구 것인지 모르는', r.company || '', r.product || '보험'].filter(Boolean).join(' ');
    const bits = r.coverages.map((c) => `${c.name} ${won(c.amount)}`);
    if (r.premium) bits.push(`보험료 ${won(r.premium)}`);
    if (r.joined) bits.push(`${r.joined} 가입`);
    if (r.holder && r.holder !== r.insured) bits.push(`가입자 ${r.holder}`);
    return bits.length ? `${head}: ${bits.join(', ')}` : head;
  }
  const liveIns = (state) => state.records.filter((r) => r.type === 'insurance' && r.status === 'open');
  const sameIns = (a, b) => a.insured === b.insured && norm(a.company) === norm(b.company) && norm(a.product) === norm(b.product);
  const COVER_WORDS = ['뇌혈관', '뇌출혈', '뇌졸중', '뇌경색', '허혈', '심근경색', '심장', '혈관', '유사암', '소액암', '암', '수술', '입원', '사망', '골절', '치매', '간병', '상해', '후유장해', '뇌'];
  function namesInInsurance(state) {
    return [...new Set(state.records.filter((r) => r.type === 'insurance').flatMap((r) => [r.insured, r.holder]).filter((n) => n && n !== '나'))];
  }
  const insuredAsked = (state, text) => namesInInsurance(state).find((n) => text.includes(n)) || (/(^|\s)(나|내|내가|나는)(\s|$)/.test(text) ? '나' : null);

  function addInsurance(state, text, now) {
    const p = parseInsurance(text, now);
    const known = insuredAsked(state, text);
    if (known) p.insured = known;
    const edit = /바꿔|수정|변경|정정/.test(text);
    let pool = liveIns(state).filter((r) => p.insured && r.insured === p.insured);
    if (p.company) pool = pool.filter((r) => norm(r.company) === norm(p.company));
    if (p.product) pool = pool.filter((r) => norm(r.product) === norm(p.product));
    state.context = { kind: 'insurance', name: p.insured };

    if (edit) {
      const c = p.coverages[0];
      const found = c ? pool.flatMap((r) => r.coverages.filter((x) => coverKey(x.name) === coverKey(c.name)).map(() => r)) : [];
      if (!found.length) return { reply: '고칠 보험 항목을 찾지 못했어요. 이름과 항목을 함께 말해 주세요.' };
      const make = (r) => ({ kind: 'cover', id: r.id, name: c.name, amount: c.amount });
      if (found.length === 1) return applyOp(state, make(found[0]), now);
      return { reply: '어느 보험을 고칠까요?', choices: found.slice(0, 4).map((r) => ({ label: r.text, op: make(r) })) };
    }

    const existing = liveIns(state).find((r) => sameIns(r, p));
    if (existing) {
      const fresh = [], clash = [];
      for (const c of p.coverages) {
        const old = existing.coverages.find((x) => coverKey(x.name) === coverKey(c.name));
        if (!old) fresh.push(c); else if (old.amount !== c.amount) clash.push([old, c]);
      }
      const patch = {};
      if (fresh.length) patch.coverages = existing.coverages.concat(fresh);
      for (const k of ['joined', 'premium', 'holder']) if (p[k] && !existing[k]) patch[k] = p[k];
      if (Object.keys(patch).length) {
        patch.text = insuranceText(Object.assign({}, existing, patch));
        change(existing, patch, '보험 내용 추가', now);
        state.lastIds = [existing.id];
      }
      if (clash.length) {
        const [old, c] = clash[0];
        return {
          reply: `${old.name}이(가) 전에는 ${won(old.amount)}이었는데 ${won(c.amount)}으로 들었어요. 바꿀까요?`,
          choices: [{ label: `${won(c.amount)}으로 바꾸기`, op: { kind: 'cover', id: existing.id, name: c.name, amount: c.amount } }, { label: '그대로 두기', op: { kind: 'noop' } }],
          ids: [existing.id],
        };
      }
      return Object.keys(patch).length ? { reply: `같은 보험에 더 적었어요.\n· ${existing.text}`, ids: [existing.id] } : { reply: `이미 적어 둔 보험이에요.\n· ${existing.text}`, ids: [existing.id] };
    }
    const rec = newRecord(now, Object.assign(p, { type: 'insurance', original: text }));
    rec.text = insuranceText(rec);
    state.records.push(rec);
    state.lastIds = [rec.id];
    const out = { reply: `보험 기록으로 적었어요.\n· ${rec.text}`, ids: [rec.id] };
    if (!p.insured) { state.pending = { id: rec.id, need: 'insured' }; out.reply += '\n누구 보험인가요?'; }
    return out;
  }

  function isInsuranceQuestion(state, text) {
    if (!state.records.some((r) => r.type === 'insurance') && !/보험|진단비|보장/.test(text)) return false;
    if (/보험|진단비|진단금|보장|특약|담보/.test(text)) return true;
    if (/얼마/.test(text) && (COVER_WORDS.some((w) => text.includes(w)) || insuredAsked(state, text))) return true;
    return !!(state.context && state.context.kind === 'insurance' && /^(그럼|그러면|그리고|그)/.test(text) && COVER_WORDS.some((w) => text.includes(w)));
  }
  function answerInsurance(state, text) {
    const ctx = state.context && state.context.kind === 'insurance' ? state.context : null;
    let name = insuredAsked(state, text);
    const all = liveIns(state);
    const company = (text.match(COMPANY) || [''])[0].trim();
    // 모르는 이름을 물으면 다른 사람 것을 대신 보여 주지 않는다.
    const lead = personIn(text.split(/\s+/)[0]);
    if (!name && lead && !COVER_WORDS.some((w) => lead.includes(w)) && !/^(그럼|그러면|전부|모두|보험|어디|무슨|얼마)/.test(lead)) {
      const names = namesInInsurance(state);
      return { reply: `‘${lead}’ 이름으로 적힌 보험은 없어요.${names.length ? '\n적힌 이름: ' + names.join(', ') : ''}` };
    }
    if (!name && ctx && ctx.name && /^(그럼|그러면|그리고|그)/.test(text)) name = ctx.name;
    let pool = name ? all.filter((r) => r.insured === name || r.holder === name) : all;
    if (company) pool = pool.filter((r) => norm(r.company).includes(norm(company)));
    state.context = { kind: 'insurance', name };
    const who = name ? (name === '나' ? '내 ' : name + ' ') : '';
    if (!pool.length) return { reply: all.length ? `${who}${company ? company + ' ' : ''}보험 기록은 없어요.` : '적어 둔 보험 기록이 없어요.' };

    const word = COVER_WORDS.find((w) => text.replace(company, '').replace(/보험료/g, '').includes(w));
    const rows = [];
    let note = '';
    for (const r of pool) for (const c of r.coverages) rows.push({ r, c });
    let picked = rows;
    if (word) {
      const byProduct = rows.filter((x) => norm(x.r.product).includes(word + '보험'));
      const test = word === '암' ? (n) => /암/.test(n) : word === '심장' ? (n) => /심장|심근/.test(n) : word === '혈관' ? (n) => /혈관|뇌|심장|심근|허혈/.test(n) : (n) => n.includes(word);
      const named = rows.filter((x) => test(norm(x.c.name)));
      picked = /보험/.test(text) && byProduct.length ? byProduct : named.length ? named : byProduct.filter((x) => x.c.name === '보장금액');
      if (!picked.length) {
        const near = /뇌|심|허혈|혈관/.test(word) ? rows.filter((x) => (/뇌/.test(word) ? /뇌/ : /심장|심근|허혈/).test(x.c.name)) : [];
        return { reply: `${who}‘${word}’라고 적힌 보장 항목은 없어요.${near.length ? '\n범위가 다른 항목은 있어요.\n' + near.map((x) => `· ${x.r.company || '보험사 모름'} · ${x.c.name} ${won(x.c.amount)}`).join('\n') : ''}`, ids: pool.map((r) => r.id) };
      }
    }
    if (!picked.length) return { reply: `${who}보험이에요.\n${pool.map((r) => '· ' + r.text).join('\n')}`, ids: pool.map((r) => r.id) };
    if (/보험료/.test(text)) {
      const p = pool.filter((r) => r.premium);
      return { reply: p.length ? `${who}보험료예요.\n${p.map((r) => `· ${r.company || '보험사 모름'} ${r.product || '보험'} ${won(r.premium)}`).join('\n')}` : `${who}보험료는 적혀 있지 않아요.`, ids: p.map((r) => r.id) };
    }
    const groups = {};
    picked.forEach((x) => (groups[x.r.company || '보험사 모름'] = groups[x.r.company || '보험사 모름'] || []).push(x));
    const lines = Object.entries(groups).map(([co, xs]) => `[${co}]\n` + xs.map((x) => `· ${name ? '' : (x.r.insured || '이름 모름') + ' '}${x.r.product || '보험'} · ${x.c.name} ${won(x.c.amount)}`).join('\n'));
    // 이름이 똑같은 보장 항목끼리만, 한 사람 것만 더한다.
    const sums = [];
    if (name) {
      const keys = {};
      picked.forEach((x) => (keys[coverKey(x.c.name)] = keys[coverKey(x.c.name)] || []).push(x.c));
      for (const cs of Object.values(keys)) if (cs.length > 1) sums.push(`${cs[0].name} 합계 ${won(cs.reduce((s, c) => s + c.amount, 0))}`);
    }
    note = '\n(말씀하신 내용 그대로예요. 약관과 실제 지급 보장은 확인하지 않았어요.)';
    return { reply: `${who}${word ? word + ' 관련 ' : ''}보험이에요.\n${lines.join('\n')}${sums.length ? '\n' + sums.join('\n') : ''}${note}`, ids: picked.map((x) => x.r.id) };
  }

  // ---------- 오늘 보기 / 이월 ----------
  function dayList(records, date, today) {
    const live = records.filter((r) => r.status !== 'cancelled');
    if (date === today) {
      return live.filter((r) => r.status === 'open' && !r.later && (
        ((r.type === 'schedule') && r.date === today) ||
        ((r.type === 'todo' || r.type === 'important') && (!r.date || r.date <= today))
      )).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    }
    return live.filter((r) => r.date === date && r.type !== 'shopping').sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  }
  const overdue = (records, today) => records.filter((r) => r.status === 'open' && !r.later && r.type === 'todo' && !r.time && r.date && diffDays(today, r.date) >= 3);

  // ---------- 대상 찾기 ----------
  const STOP = /^(그|저|이|거|것|좀|줘|해|해줘|나|내|우리|일정|할일|취소|완료|다|했어|끝냈어|끝났어|바꿔|변경|옮겨|미뤄|지워|삭제)$/;
  const tokens = (s) => s.split(/\s+/).map((t) => t.replace(/[.,!?]/g, '').replace(/(.{2,})(을|를|은|는|이|가|에|의|도)$/, '$1').replace(/^(.)(을|를|은|는)$/, '$1')).filter((t) => t && !STOP.test(t));
  function matchRecords(records, targetText, now, subject) {
    const w = parseWhen(targetText, now);
    const toks = tokens(w.rest);
    let pool = records.filter((r) => r.status === 'open');
    if (subject) pool = pool.filter((r) => r.subject === subject || r.insured === subject);
    if (w.date) { const f = pool.filter((r) => r.date === w.date); if (f.length) pool = f; else return []; }
    const scored = pool.map((r) => ({ r, s: toks.filter((t) => norm(r.text).includes(t) || r.subject === t).length })).filter((x) => x.s > 0 || (!toks.length && (w.date || subject)));
    const max = Math.max(0, ...scored.map((x) => x.s));
    return scored.filter((x) => x.s === max).map((x) => x.r);
  }

  // 날짜에 맞춰 '앞으로의 일정'과 '지난 건강 기록'을 바꾼다.
  function retype(r, date, today) {
    if (!date) return r.type;
    const health = HEALTH.test(`${r.text} ${r.original || ''}`);
    if (r.type === 'schedule' && health && date < today) return 'health';
    if (r.type === 'health' && date > today) return 'schedule';
    return r.type;
  }
  function applyOp(state, op, now) {
    const today = kstToday(now);
    if (op.kind === 'noop') return { reply: '그대로 두었어요.' };
    if (op.kind === 'report') return askReport(state, op.who, op.month, today);
    if (op.kind === 'name') {
      if (op.yes) state.aliases = mergeAliases(state.aliases, [{ alias: op.alias, names: [op.heard] }]);
      return handle(op.input, state, now, { skipName: true });
    }
    const r = state.records.find((x) => x.id === op.id);
    if (!r) return { reply: '기록을 찾지 못했어요.' };
    if (op.kind === 'done') { change(r, { status: 'done', doneAt: today }, '완료', now); return { reply: `완료로 표시했어요. ${r.text}`, ids: [r.id] }; }
    if (op.kind === 'delete') { change(r, { status: 'cancelled', prevStatus: r.status }, '삭제', now); return { reply: `휴지통으로 옮겼어요. ${r.text}`, ids: [r.id] }; }
    if (op.kind === 'restore') { change(r, { status: r.prevStatus && r.prevStatus !== 'cancelled' ? r.prevStatus : 'open' }, '되살리기', now); return { reply: `되살렸어요. ${r.text}`, ids: [r.id] }; }
    if (op.kind === 'cancel') { change(r, { status: 'cancelled' }, '취소', now); return { reply: `취소했어요. ${r.text}`, ids: [r.id] }; }
    if (op.kind === 'move') {
      const patch = {};
      if (op.date) { patch.date = op.date; patch.guessed = false; const type = retype(r, op.date, today); if (type !== r.type) patch.type = type; if (r.options) patch.options = null; }
      if (op.time) patch.time = op.time;
      patch.needs = null; patch.later = false;
      change(r, patch, '일정 변경', now);
      return { reply: `바꿨어요. ${line(r, today)}`, ids: [r.id] };
    }
    if (op.kind === 'keep') { change(r, { date: today, originalDate: r.originalDate || r.date }, '계속하기', now); return { reply: `계속 챙길게요. ${r.text}` }; }
    if (op.kind === 'later') { change(r, { later: true }, '나중에', now); return { reply: `나중 목록에 두었어요. ${r.text}` }; }
    if (op.kind === 'text') { change(r, { text: op.text }, '내용 수정', now); return { reply: `고쳤어요. ${line(r, today)}`, ids: [r.id] }; }
    if (op.kind === 'subject') { change(r, { subject: op.subject, needs: null }, '대상 지정', now); return { reply: `${op.subject === '나' ? '내' : op.subject} 기록으로 저장했어요.`, ids: [r.id] }; }
    if (op.kind === 'nodate') { change(r, { needs: null }, '날짜 없이 저장', now); return { reply: '날짜 없이 저장해 둘게요.', ids: [r.id] }; }
    if (op.kind === 'cover') {
      const coverages = r.coverages.map((c) => (coverKey(c.name) === coverKey(op.name) ? { name: c.name, amount: op.amount } : c));
      change(r, { coverages, text: insuranceText(Object.assign({}, r, { coverages })) }, '보장 금액 수정', now);
      return { reply: `바꿨어요.\n· ${r.text}`, ids: [r.id] };
    }
    if (op.kind === 'insured') { change(r, { insured: op.name, text: insuranceText(Object.assign({}, r, { insured: op.name })) }, '보험 대상 지정', now); return { reply: `적었어요.\n· ${r.text}`, ids: [r.id] }; }
    // 가족 관리에서 직접 고치기. 이전 값은 이력에 남는다.
    if (op.kind === 'edit') {
      const patch = {};
      const keys = r.type === 'insurance' ? ['insured', 'company', 'product', 'joined', 'premium', 'coverages', 'status'] : ['text', 'type', 'subject', 'date', 'time', 'status'];
      for (const k of keys) if (k in op.patch && JSON.stringify(op.patch[k]) !== JSON.stringify(r[k])) patch[k] = op.patch[k];
      if (r.type === 'insurance' && Object.keys(patch).length) patch.text = insuranceText(Object.assign({}, r, patch));
      if (r.type !== 'insurance') for (const k of ['text', 'subject']) if (patch[k]) patch[k] = mask(patch[k], state.aliases);
      if (patch.date !== undefined) { patch.guessed = false; if (r.options) patch.options = null; if (!patch.type && r.type !== 'insurance') { const type = retype(Object.assign({}, r, patch), patch.date, today); if (type !== r.type) patch.type = type; } }
      if (r.type === 'shopping' && patch.text) patch.item = patch.text;
      if (!Object.keys(patch).length) return { reply: '바뀐 것이 없어요.' };
      patch.needs = null;
      change(r, patch, '가족이 수정', now);
      if (r.subject && r.type !== 'insurance' && !state.subjects.includes(r.subject)) state.subjects.push(r.subject);
      return { reply: `고쳤어요. ${line(r, today)}`, ids: [r.id] };
    }
    return { reply: '처리하지 못했어요.' };
  }

  function choose(list, make, today, question) {
    return { reply: question, choices: list.slice(0, 4).map((r) => ({ label: line(r, today), op: make(r) })) };
  }

  // ---------- 명령 ----------
  function command(state, text, now) {
    const today = kstToday(now);
    const subject = findSubject(text, state.subjects);

    let m = text.match(/^(.*?)(?:으?로)\s*(바꿔|변경|옮겨|미뤄)\s?(줘|줄래|주라|놔|놓아)?[.!]?$/);
    if (m) {
      const words = m[1].trim().split(/\s+/);
      for (let k = Math.min(5, words.length); k >= 1; k--) {
        const tail = words.slice(-k).join(' ');
        const w = parseWhen(tail, now);
        if ((w.date || w.time) && !w.rest.replace(/(에|으로|로)$/, '').trim()) {
          const target = words.slice(0, -k).join(' ');
          const found = matchRecords(state.records, target, now, subject);
          if (!found.length) return { reply: '바꿀 기록을 찾지 못했어요. 어떤 일정인지 다시 말해 주세요.' };
          const make = (r) => ({ kind: 'move', id: r.id, date: w.date, time: w.time });
          return found.length === 1 ? applyOp(state, make(found[0]), now) : choose(found, make, today, '어느 것을 바꿀까요?');
        }
      }
      const e = m[1].match(/^(.+?)(?:을|를)\s+(.+)$/);
      if (e) {
        const found = state.records.filter((r) => r.status === 'open' && r.type !== 'insurance' && r.text.includes(e[1].trim()));
        if (!found.length) return { reply: `‘${e[1].trim()}’ 들어간 기록이 없어요.` };
        const make = (r) => ({ kind: 'text', id: r.id, text: r.text.replace(e[1].trim(), e[2].trim()) });
        return found.length === 1 ? applyOp(state, make(found[0]), now) : choose(found, make, today, '어느 것을 고칠까요?');
      }
      return { reply: '언제로 바꿀지 다시 말해 주세요.' };
    }

    const verb = (re, kind, ask) => {
      const x = text.match(re);
      if (!x) return null;
      const target = text.slice(0, x.index);
      const found = matchRecords(state.records, target, now, subject);
      if (!found.length) return { reply: '그런 기록을 찾지 못했어요.' };
      const make = (r) => ({ kind, id: r.id });
      return found.length === 1 ? applyOp(state, make(found[0]), now) : choose(found, make, today, ask);
    };
    if (/(취소(해|했|할게|야|됐|$)|지워\s?줘|삭제해|없던\s?일|안\s?(가|해)도\s?(돼|된대))/.test(text)) return verb(/취소|지워|삭제|없던|안\s?(가|해)도/, 'cancel', '어느 것을 취소할까요?');
    if (/(다\s?했|완료|끝냈|끝났)/.test(text) && !WORK.test(text)) return verb(/다\s?했|완료|끝냈|끝났/, 'done', '어느 것을 끝냈어요?');

    if (/(샀|사\s?왔|구매했)/.test(text)) {
      const open = state.records.filter((r) => r.type === 'shopping' || r.type === 'wish').filter((r) => r.status === 'open');
      const got = open.filter((r) => text.includes(r.item));
      if (got.length) {
        got.forEach((r) => applyOp(state, { kind: 'done', id: r.id }, now));
        const left = open.filter((r) => r.type === 'shopping' && r.status === 'open').map((r) => r.item);
        return { reply: `${got.map((r) => r.item).join(', ')} 샀다고 표시했어요. ${left.length ? '남은 것: ' + left.join(', ') : '장보기 다 끝났어요.'}`, ids: got.map((r) => r.id) };
      }
      if (/(다\s?샀)/.test(text) && open.length) {
        open.filter((r) => r.type === 'shopping').forEach((r) => applyOp(state, { kind: 'done', id: r.id }, now));
        return { reply: '장보기 목록을 모두 샀다고 표시했어요.' };
      }
    }
    return null;
  }

  // ---------- 질문 ----------
  // 음성은 물음표가 없으므로 묻는 말끝도 함께 본다.
  function isQuestion(t) {
    // '내일 3시에 알려줘'처럼 때를 정해 부탁하는 말만 알림으로 적고, 나머지 '알려줘'는 질문이다.
    if (/알려\s?줘$/.test(t) && /(\d|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?시|내일|모레|다음\s?(주|달)|요일에|\d일에|잊|꼭|때\s?알려/.test(t) && !/뭐|뭘|언제|며칠|얼마|몇\s?(번|건)|누가|목록|일정|할\s?일|기록|내역/.test(t)) return false;
    const said = t.match(/(\S)\s?(날|날짜)(은|는|이)?[.?]?$/);
    if (said && jongN(said[1]) && !/오늘|내일|모레|어제|그제|\d\s?[월일]|요일/.test(t)) return true;
    if (/어떻게\s?(돼|되|됐)/.test(t)) return true;
    if (/(는지|인지|나요|까요|일까|을까|던가|는가|인가요?)[.?]?$|궁금|(알려|보여|읽어|찾아)\s?주(세요|시겠|실래)|(간|온|받은|다녀온|방문한|방문|제공한|제공|준|먹은|드린)\s?(날|날짜)(은|는|이)?$|(날짜|언제)(요)?$/.test(t)) return true;
    return /\?$|(^|\s)(뭐|뭘|무엇|무슨|언제|며칠|어디|누구|누가|얼마)|몇\s?(시|번|회|건|개|차례)|(알려|보여|읽어|찾아)\s?(줘|줄래|주라|봐|달라)|(었|았|였|갔|왔|했|탔|렀|졌)(나|니|나요|던가|을까|었나|었지\?)$|적\s?(이\s?)?(있|없)(어|나|니|지|었어|었나)?$|횟수|얼마야|어땠|어때|더라$|(목록|일정|할\s?일|기록|내역)(은|는|이야)?\??$/.test(t);
  }

  // 같은 뜻의 다른 말을 하나로 묶는다. 띄어쓰기는 없앤 뒤 비교한다.
  const TOPICS = [
    ['치과', /치과|이빨|치아/], ['안과', /안과/], ['내과', /내과/], ['정형외과', /정형외과/], ['한의원', /한의원|한방/], ['피부과', /피부과/], ['이비인후과', /이비인후과/],
    ['발치', /발치|(이|이빨)를?(언제)?(뽑|뺐|뺀|빼)/], ['이발', /이발|머리.{0,3}(잘[랐라]|자[른르]|깎)|커트|미용실/],
    ['점심', /점심/], ['저녁밥', /저녁\s?(밥|식사)/], ['아침밥', /아침\s?(밥|식사)/],
    ['병원', /병원|진료|검진|외래|응급실/],
    ['약', /(?<![예계절])약(?!속|간)|처방/],
    ['입원', /입원/], ['퇴원', /퇴원/],
    ['발작', /발작|경련/],
    ['쓰러짐', /쓰러|기절|실신/],
    ['넘어짐', /넘어[지졌짐]|낙상/],
    ['열', /열이|열나|열난|열났|발열|고열/],
    ['기침', /기침/], ['감기', /감기|콧물|몸살/],
    ['두통', /두통|머리가?아/], ['어지러움', /어지/], ['구토', /구토|토했/], ['설사', /설사/],
    ['혈압', /혈압/], ['혈당', /혈당|당수치/],
    ['통증', /통증|아프|아팠|아파/],
    ['목욕', /목욕|씻겨|씻어/], ['청소', /청소/], ['식사', /식사|밥|반찬|점심/], ['빨래', /빨래|세탁/],
    ['수술', /수술/], ['면회', /면회/], ['깁스', /깁스|기브스/], ['상담', /상담/], ['치료', /치료|재활(?!용)/], ['방문', /방문|다녀/],
  ];
  const topicsIn = (t) => TOPICS.filter(([, re]) => re.test(norm(t)));
  const NARROW = /^(치과|안과|내과|정형외과|한의원|피부과|이비인후과)$/;
  function topicsFor(text) {
    let found = topicsIn(text);
    const names = found.map(([n]) => n);
    const drop = new Set();
    if (names.some((n) => NARROW.test(n))) drop.add('병원');
    if (names.some((n) => /^(점심|저녁밥|아침밥)$/.test(n))) drop.add('식사');
    if (names.includes('기침')) drop.add('감기');
    if (names.length > 1) drop.add('방문');
    return found.filter(([n]) => !drop.has(n));
  }
  const ASKING = /^(언제|며칠|뭐|뭘|무엇|무슨|어디|어떻|누구|누가|얼마|몇|알려|보여|읽어|찾아|줄래|주라|주세요|목록|기록|내역|요즘|최근|마지막|지난|저번|이번|다음|올해|작년|내년|그럼|그러면|그리고|그때|그건|전부|모두|혹시|횟수|궁금)|^(줘|날|날짜|또|좀|더|왜|나|내|저|제|그|내가|나는|적|거|게|건|것|데|때|번|수|중|쯤|후|전|잘|못|안|다|한|두|세|네|일|온|간|본|준|분|님|씨|(날|날짜|게|거|적|건)(이|은|는|을|가|야|지|요|에)?|거야|거지|거였지|돼|되지|때문|때문에)$/;
  const VERBISH = /(었|았|였|했|갔|왔|줬|탔|렀|셨|겼|녔|쳤|됐|봤|샀|났)[가-힣]{0,4}$|(는지|나요|까요|을까|일까|더라|던가)$|^(간|온|준|한|본|가|와|해|받은|먹은|드린|하는|가는|오는|받는|제공|방문|다녀온|다녀간|진행|실시|일|있나|있니|있어|있지|있음|건지|야|지|요)$/;
  // 지난 일 말끝(받침 ㅆ)은 찾을 낱말이 아니다.
  const pastForm = (t) => Array.from(t).some((c) => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n <= 11171 && n % 28 === 20; });
  const HELPER = /^(어르신|할머니|할아버지|기억|기억나|기억나니|기억해|모시고|데리고|같이|함께|가서|얼마나|언제부터|부터|했던|받은|드신|드셔|하신|가신|오신)|(다고|라고|냐고)$/;
  // '○○ 게/날/거' 앞의 꾸미는 말(받침 ㄴ)은 동작이라 찾을 낱말에서 뺀다.
  const jongN = (c) => { const n = (c || '').charCodeAt(0) - 0xac00; return n >= 0 && n <= 11171 && (n % 28 === 4 || c === '는' || c === '던'); };
  const dropModifiers = (t) => t.replace(/(\S+)(?=\s?(게|날|날짜|거|적)(이|은|는|을|가)?(\s|$))/g, (w) => (jongN(w.slice(-1)) && !topicsIn(w).length && w.length > 1 ? ' ' : w));
  // 주제가 이미 잡혔으면 그 주제를 풀어 말한 낱말은 따로 요구하지 않는다.
  const TOPIC_EXTRA = { 약: /^(타|탄|받|지어|가져|약국)/, 발치: /^(이|뽑|뺀|빼|치아)/, 이발: /^(머리|미용실|자른|깎)/, 목욕: /^(씻|시켜|시킨)/ };
  const PERIOD_WORD = /^(\d+|한|두|세|일)\s?(일|주|주일|달|개월|월|년)(간|동안|치|째)?(에|의)?$|^(일주일|한달|주말|며칠)|[월화수목금토일](요일|욜)/;
  function searchWords(rest, subject) {
    return dropModifiers(rest.replace(/[.,!?]/g, ' ')).replace(/(최근|지난|이번|저번)\s?(\d+|한|두|세)?\s?(일|주|달|개월|해)(간|동안)?(에|의)?/g, ' ').replace(/[.,!?]/g, ' ').split(/\s+/)
      .map((t) => t.replace(/(방문|제공|진료|입원|퇴원|수령|상담|치료|지급)(일|날짜?)(은|는|이)?$/, '$1'))
      .map((t) => t.replace(/(.{2,}?)(이었지|이였지|이야|이지|인가요|인가|인지|예요|이에요|이가|한테|에게|께서|에서|으로)$/, '$1'))
      .map((t) => t.replace(/(.{2,})(을|를|은|는|이|가|에|의|도|랑|만)$/, '$1').replace(/^(.)(을|를|은|는)$/, '$1'))
      .filter((t) => (t.length > 1 || /[A-Z가-힣]/.test(t)) && !ASKING.test(t) && !VERBISH.test(t) && !PERIOD_WORD.test(t) && !pastForm(t) && !HELPER.test(t)
        && !(subject && findSubject(t + ' ', [subject])) && !topicsIn(t).length);
  }
  function periodOf(text, today, w) {
    const y = +today.slice(0, 4), mo = +today.slice(5, 7) - 1, monday = addDays(today, -((toD(today).getUTCDay() + 6) % 7));
    const t = text.replace(/\s/g, '');
    let m;
    if ((m = t.match(/최근(\d+|한|두|세)(일|주|달|개월)/))) { const n = KNUM[m[1]] || +m[1]; return { from: addDays(today, -n * (m[2] === '일' ? 1 : m[2] === '주' ? 7 : 31)), to: today, name: m[0] }; }
    if (/지난주|저번주/.test(t)) return { from: addDays(monday, -7), to: addDays(monday, -1), name: '지난주' };
    if (/이번주/.test(t)) return { from: monday, to: addDays(monday, 6), name: '이번 주' };
    if (/지난달|저번달/.test(t)) return { from: ymd(y, mo - 1, 1), to: ymd(y, mo, 0), name: '지난달' };
    if (/이번달/.test(t)) return { from: ymd(y, mo, 1), to: ymd(y, mo + 1, 0), name: '이번 달' };
    if (/올해/.test(t)) return { from: `${y}-01-01`, to: `${y}-12-31`, name: '올해' };
    if ((m = t.match(/(\d{1,2})월(?!\d)/)) && !/(\d{1,2})월\d{1,2}일/.test(t)) { const yy = +m[1] - 1 > mo ? y - 1 : y; return { from: ymd(yy, m[1] - 1, 1), to: ymd(yy, +m[1], 0), name: `${m[1]}월` }; }
    if (w.date) return { from: w.date, to: w.date, name: w.date === today ? '오늘' : label(w.date) };
    return null;
  }

  function answer(state, text, now) {
    const today = kstToday(now);
    const recs = state.records.filter((r) => r.status !== 'cancelled' && r.type !== 'insurance');
    const prev = state.context && state.context.kind === 'record' ? state.context : null;
    let subject = findSubject(text, state.subjects);
    if (!subject && /(^|\s)(나|내|내가|나는)(\s|$)/.test(text)) subject = '나';
    const list = (rs, head, none) => rs.length ? { reply: `${head}\n${rs.map((r) => '· ' + hit(r, today)).join('\n')}`, ids: rs.map((r) => r.id) } : { reply: none };

    if (/(사야|살\s?(것|거)|장\s?(보|볼|바구니)|쇼핑|마트)/.test(text) && !/언제|몇\s?번/.test(text)) {
      const open = recs.filter((r) => r.type === 'shopping' && r.status === 'open');
      return open.length ? { reply: `살 것은 ${open.map((r) => r.item).join(', ')}예요.`, ids: open.map((r) => r.id) } : { reply: '지금 장보기 목록은 비어 있어요.' };
    }
    if (/나중/.test(text)) return list(recs.filter((r) => r.later && r.status === 'open'), '나중으로 둔 일이에요.', '나중으로 둔 일은 없어요.');

    const w = parseWhen(text, now);
    let topics = topicsFor(text);
    const count = /몇\s?(번|회|건|차례)|횟수/.test(text);
    const when = /언제|며칠|날짜|무슨\s?요일/.test(text);
    let words = searchWords(w.rest, subject);
    if (topics.length) words = words.filter((x) => !/^(증세|증상|약속|진료|기운)$/.test(x) && !topics.some(([n]) => TOPIC_EXTRA[n] && TOPIC_EXTRA[n].test(x)));
    words = words.filter((x) => x !== '이');
    if (words.length > 1) words = words.filter((x) => !/^(볼일|업무)$/.test(x));
    if (words.length || topics.length > 1) topics = topics.filter(([n]) => n !== '방문');
    // 앞 질문의 주제는 '그럼 …'처럼 이어 묻거나, 찾을 말이 하나도 없는 물음일 때만 물려받는다.
    const follow = /^(그럼|그러면|그리고|그때|그건|또)(\s|$)/.test(text) || (!!prev && !topics.length && !words.length && !subject && (count || when));
    let carried = '';
    if (follow && prev) {
      if (!subject && prev.subject) { subject = prev.subject; carried = subject; }
      if (!topics.length && !words.length && prev.topic) topics = TOPICS.filter(([n]) => n === prev.topic);
    }
    const period = periodOf(text, today, w);

    const ofSubject = (r) => !subject || r.subject === subject || (subject === '나' && !r.subject && /(^|\s)(나|내|내가)(\s|$)/.test(r.text));
    const inPeriod = (r) => { if (!period) return true; const d = r.date || kstToday(new Date(r.createdAt)); return d >= period.from && d <= period.to; };

    // 일정·할 일 묻기
    if (!topics.length && !count && (/일정|할\s?일|뭐\s?(해|하|있)/.test(text) || (w.date && !when && !/기록|했|갔|있었/.test(text)))) {
      const date = w.date || today;
      let rs = dayList(state.records, date, today);
      if (subject) rs = rs.filter(ofSubject);
      const name = date === today ? '오늘' : date === addDays(today, 1) ? '내일' : label(date);
      return list(rs, `${name} 챙길 것이에요.`, `${name}은 적어 둔 것이 없어요.`);
    }

    // 주제(병원, 발작 …)와 낱말이 모두 든 기록만 찾는다. 하나만 맞는 기록은 답에 넣지 않는다.
    const about = (r) => {
      const t = norm(r.text + ' ' + (r.original || ''));
      return topics.every(([, re]) => re.test(t)) && words.every((x) => t.includes(x.length > 2 ? x.slice(0, 2) : x));
    };
    const topicName = [...topics.map(([n]) => n), ...words].join(' ');
    state.context = { kind: 'record', subject, topic: topics.length ? topics[0][0] : null };
    const head = `${subject ? (subject === '나' ? '내 ' : subject + ' ') : ''}${period ? period.name + ' ' : ''}${topicName ? topicName + ' ' : ''}`;
    if (!subject && !topics.length && !words.length && !period && !/뭐|기록|한\s?일/.test(text)) return { reply: '무엇을 찾을지 한 번 더 말해 주세요. 예: 병원 언제 갔지?' };

    const wantFuture = /예약|다음\s?(번|병원|진료|약)|가야|가는\s?(날|게)|갈\s?(날|게|건)|받을|해야|있어\??$/.test(text) && !/갔|간\s?(게|날|적|거)|온\s?(게|날|적|거)|다녀|탔|받았|받은|했|였|었/.test(text);
    // 여러 낱말을 물으면 모두 든 기록을 먼저 찾는다.
    let found = recs.filter((r) => ofSubject(r) && about(r) && inPeriod(r));
    const effective = (r) => r.date || kstToday(new Date(r.createdAt));
    if (!period) {
      const side = found.filter((r) => (wantFuture ? r.date && r.date >= today : effective(r) <= today));
      if (side.length || !found.length) found = side;
      else if (when || count) {
        const other = found.slice().sort((a, b) => effective(a).localeCompare(effective(b)));
        return list(other.slice(0, 3), `${head}${wantFuture ? '앞으로의 일정은 없고, 지난 기록은 있어요.' : '지난 기록은 없고, 앞으로의 일정은 있어요.'}`, '');
      }
    }
    found.sort((a, b) => (wantFuture ? effective(a).localeCompare(effective(b)) : effective(b).localeCompare(effective(a))));

    if (!found.length) {
      // 없는 것은 없다고 말하고, 가까운 후보만 따로 보여 준다.
      const unassigned = subject ? recs.filter((r) => !r.subject && about(r) && (topics.length || words.length)) : [];
      if (unassigned.length) return list(unassigned.slice(-3).reverse(), `${head}기록은 없어요. 누구 것인지 안 적힌 비슷한 기록은 있어요.`, '');
      const elsePeriod = period ? recs.filter((r) => ofSubject(r) && about(r)) : [];
      if (elsePeriod.length) return list(elsePeriod.slice(-3).reverse(), `${head}기록은 없어요. 다른 날 기록은 있어요.`, '');
      return { reply: `${head}기록은 없어요.` };
    }

    const lead = carried ? `(${carried} 이야기로 알아들었어요)\n` : '';
    if (count) {
      const out = list(found.slice(0, 8), `${lead}${head}기록은 ${found.length}건이에요. 적어 둔 것만 센 거예요.`, '');
      return out;
    }
    if (when) return list(found.filter((r) => effective(r) === effective(found[0])).slice(0, 3), `${lead}${head}${wantFuture ? '가장 가까운' : '가장 최근'} 날은 ${label(effective(found[0]))}이에요.`, '');
    return list(found.slice(0, 8), `${lead}${head}기록 ${found.length}건이에요.`, '');
  }

  // ---------- 한 사람의 한 달 기록 ----------
  const MONTH_WORD = /(\d{1,2})\s?월(?!\s?\d)|이번\s?달|지난\s?달|저번\s?달|한\s?달/;
  const OUTPUT = /뽑아|뽑을|뽑아\s?줘|출력|인쇄|pdf|피디에프/i;
  function isMonthly(t) {
    if (OUTPUT.test(t)) return /기록|내역|한\s?달|월|달/.test(t);
    return MONTH_WORD.test(t) && /(기록|내역)/.test(t) && /(보여|알려|정리|볼래|줘|주라)/.test(t) && !topicsIn(t).length;
  }
  function monthOf(t, today) {
    const y = +today.slice(0, 4), mo = +today.slice(5, 7);
    const ym = (yy, m) => `${yy}-${String(m).padStart(2, '0')}`;
    if (/이번\s?달/.test(t)) return ym(y, mo);
    if (/지난\s?달|저번\s?달/.test(t)) return ymd(y, mo - 2, 1).slice(0, 7);
    const m = t.match(/(\d{1,2})\s?월/);
    if (!m || +m[1] < 1 || +m[1] > 12) return null;
    const said = t.match(/(\d{4})\s?년/);
    const year = said ? +said[1] : /작년/.test(t) ? y - 1 : /내년/.test(t) ? y + 1 : /올해/.test(t) ? y : +m[1] > mo ? y - 1 : y;
    return ym(year, +m[1]);
  }
  const effectiveDate = (r) => r.date || kstToday(new Date(r.createdAt));
  const monthRecords = (records, who, month) => records.filter((r) => r.status !== 'cancelled' && r.type !== 'insurance' && r.type !== 'shopping' && r.subject === who && effectiveDate(r).startsWith(month))
    .sort((a, b) => (effectiveDate(a) + (a.time || '')).localeCompare(effectiveDate(b) + (b.time || '')));
  function category(r) {
    const t = norm(r.text);
    if (/(?<![예계절])약(?!속|간)|처방/.test(t)) return '약';
    if (/병원|진료|검진|상담|치료|깁스|기브스|외래|응급|입원|퇴원|수술|검사|주사/.test(t)) return '병원';
    if (r.type === 'health') return '증상';
    if (r.type === 'work') return '업무';
    return r.type === 'schedule' ? '일정' : '기타';
  }
  function monthly(state, who, month) {
    const title = `${who === '나' ? '내' : who} ${month.slice(0, 4)}년 ${+month.slice(5)}월 기록`;
    const rows = monthRecords(state.records, who, month);
    if (!rows.length) return { reply: `${title}은 없어요.` };
    const lines = rows.map((r) => `· ${label(effectiveDate(r))}${r.time ? ' ' + timeLabel(r.time) : ''} [${category(r)}] ${r.text}${r.date ? '' : ' (날짜 말 안 함, 적은 날)'}`);
    return { reply: `${title} ${rows.length}건이에요.\n${lines.join('\n')}`, ids: rows.map((r) => r.id), report: { who, month } };
  }
  function askReport(state, who, month, today) {
    if (who && month) return monthly(state, who, month);
    state.pending = { need: 'report', who, month };
    if (!who) return { reply: '누구 기록을 볼까요?', choices: ['나', ...state.subjects.filter((x) => x !== '나')].slice(0, 7).map((x) => ({ label: x, op: { kind: 'report', who: x, month } })) };
    const now = today.slice(0, 7), before = ymd(+today.slice(0, 4), +today.slice(5, 7) - 2, 1).slice(0, 7);
    return { reply: '몇 월 기록을 볼까요?', choices: [{ label: '이번 달', op: { kind: 'report', who, month: now } }, { label: '지난달', op: { kind: 'report', who, month: before } }] };
  }

  // ---------- 입력 ----------
  const bare = (t) => t.replace(/\s?(이야|예요|이에요|야|요|거|것|꺼|기록)$/, '').trim() + ' ';
  const YES = /^(응|네|넵|예|어|맞아|맞어|맞아요|그래|그렇)/;
  const NO = /^(아니|아냐|아닌|틀려|틀렸|다른)/;
  function handle(input, state, now, opts) {
    now = now || new Date();
    opts = opts || {};
    const today = kstToday(now);
    state.records = state.records || [];
    state.subjects = state.subjects || [];
    for (const a of state.aliases || []) if (!state.subjects.includes(a.alias)) state.subjects.push(a.alias);
    const raw = applyFixes(String(input || '').replace(/\s+/g, ' ').trim(), state.fixes);
    if (!raw) return { reply: '다시 한 번 말씀해 주세요.' };
    const text = mask(raw, state.aliases);
    const asks = opts.mode === 'write' ? () => false : isQuestion;

    if (opts.mode === 'ask') {
      state.pending = null;
      const ins = canonical(raw, state.aliases);
      if (isInsuranceQuestion(state, ins)) return answerInsurance(state, ins);
      if (isMonthly(text)) return askReport(state, findSubject(text, state.subjects) || (/(^|\s)(나|내|내가)(\s|$)/.test(text) ? '나' : null), monthOf(text, today), today);
      return answer(state, text, now);
    }

    const pending = state.pending;
    state.pending = null;
    if (pending && pending.need === 'name') {
      const op = { kind: 'name', input: pending.input, heard: pending.heard, alias: pending.alias };
      if (YES.test(raw) && raw.length < 12) return applyOp(state, Object.assign(op, { yes: true }), now);
      if (NO.test(raw) && raw.length < 12) return applyOp(state, Object.assign(op, { yes: false }), now);
      // 대답 없이 다른 말을 하면 앞의 말도 잃지 않게 들은 그대로 적는다.
      const first = handle(pending.input, state, now, { skipName: true });
      state.pending = null;
      const next = handle(input, state, now, opts);
      return Object.assign({}, next, { reply: `앞의 말은 들은 그대로 적었어요.\n${next.reply}` });
    }
    if (pending && pending.need === 'report') {
      const who = pending.who || findSubject(bare(text), state.subjects) || (/^(나|내|저)/.test(text) ? '나' : null);
      const month = pending.month || monthOf(text, today);
      if (text.length <= 12 && (who !== pending.who || month !== pending.month)) return askReport(state, who, month, today);
    }
    if (pending) {
      const r = state.records.find((x) => x.id === pending.id);
      if (r && pending.need === 'date') {
        const w = parseWhen(text, now);
        if ((w.date || w.time) && w.rest.replace(/(이야|에|요|야|로|으로)/g, '').trim().length < 2) return applyOp(state, { kind: 'move', id: r.id, date: w.date, time: w.time }, now);
        if (/몰라|없어|나중/.test(text) && text.length < 10) return applyOp(state, { kind: 'nodate', id: r.id }, now);
      }
      if (r && pending.need === 'subject' && text.length <= 10 && !isQuestion(text)) {
        if (/^(나|내|저|제)(\s?(야|거|것|요|기록))?(이야|예요|야)?$/.test(text)) return applyOp(state, { kind: 'subject', id: r.id, subject: '나' }, now);
        const s = findSubject(bare(text), state.subjects);
        if (s) { if (!state.subjects.includes(s)) state.subjects.push(s); return applyOp(state, { kind: 'subject', id: r.id, subject: s }, now); }
        if (/몰라|없어|나중|아니/.test(text)) return { reply: '누구 것인지 비워 두었어요.' };
      }
      if (r && pending.need === 'insured' && raw.length <= 10 && !isQuestion(raw)) {
        const name = personIn(canonical(raw, state.aliases).replace(/(이야|야|예요|이에요|요|거|것|꺼)$/, '').trim());
        if (name) return applyOp(state, { kind: 'insured', id: r.id, name }, now);
      }
    }

    // 방금 적은 것 바로잡기
    const just = /^(방금|아까)\s?(거|것|꺼|말|기록)?\s?/;
    if (just.test(raw) && state.lastIds && state.lastIds.length) {
      if (/(지워|취소|삭제|빼)\s?(줘|라|해)?/.test(raw)) {
        const ids = state.lastIds.filter((id) => state.records.some((r) => r.id === id && r.status !== 'cancelled'));
        ids.forEach((id) => applyOp(state, { kind: 'cancel', id }, now));
        state.lastIds = [];
        return { reply: ids.length ? `방금 적은 ${ids.length}건을 지웠어요. 가족 관리에서 되살릴 수 있어요.` : '지울 것이 없어요.' };
      }
      const who = findSubject(bare(text.replace(just, '')), state.subjects);
      if (who && text.length <= 20) {
        state.lastIds.forEach((id) => { const r = state.records.find((x) => x.id === id); if (r && r.type !== 'insurance' && r.type !== 'shopping') applyOp(state, { kind: 'subject', id, subject: who }, now); });
        return { reply: `방금 것을 ${who} 기록으로 바꿨어요.` };
      }
    }

    const insName = canonical(raw, state.aliases);
    if (asks(raw) && isInsuranceQuestion(state, insName)) return answerInsurance(state, insName);

    // 보험 이야기는 실명을 지키며 따로 적고, 나머지 말은 별칭으로 바꿔 적는다.
    let rest = text, insured = null;
    if (!asks(raw) && INS_WORD.test(raw)) {
      const ins = [], other = [];
      for (const c of splitClauses(raw)) {
        const belongs = INS_WORD.test(c) ? isInsuranceStatement(c) || /바꿔|수정|변경|정정/.test(c) || ins.length > 0 : ins.length > 0 && isAmountSaid(c);
        (belongs ? ins : other).push(c);
      }
      // 이름만 앞에 말하고 보험은 뒤 조각에 있는 경우
      if (!ins.length && isInsuranceStatement(raw)) { ins.push(raw); other.length = 0; }
      if (ins.length && isInsuranceStatement(ins.join(' '))) {
        insured = addInsurance(state, canonical(ins.join(' '), state.aliases), now);
        if (!other.length) return insured;
        rest = mask(other.join(' 그리고 '), state.aliases);
      }
    }

    if (!opts.skipName && !insured) {
      const s = similarName(text, state.aliases);
      if (s) {
        state.pending = { need: 'name', input: raw, heard: s.heard, alias: s.alias };
        const op = { kind: 'name', input: raw, heard: s.heard, alias: s.alias };
        return { reply: `들린 이름은 ‘${s.heard}’이에요. ${s.alias} 말씀인가요?`, choices: [{ label: `네, ${s.alias} 맞아요`, op: Object.assign({ yes: true }, op) }, { label: '아니에요', op: Object.assign({ yes: false }, op) }] };
      }
    }

    if (!insured && opts.mode !== 'write' && isMonthly(rest)) {
      const who = findSubject(rest, state.subjects) || (/(^|\s)(나|내|내가)(\s|$)/.test(rest) ? '나' : null);
      return askReport(state, who, monthOf(rest, today), today);
    }

    if (!insured) {
      if (asks(rest)) return answer(state, rest, now);
      const c = command(state, rest, now);
      if (c) return c;
    }

    const added = [], dup = [];
    let carry = null, who = null;
    // 날짜·시간만 남은 조각은 앞 문장에 붙인다.
    const clauses = splitClauses(rest).reduce((acc, c) => {
      const symptomOnly = symptomsOf(c).length && !/병원|입원|퇴원|처방|(?<!예)약/.test(c) && !parseWhen(c, now).date && !findSubject(c, state.subjects);
      if (acc.length && (parseWhen(c, now).rest.length < 2 || (symptomOnly && HEALTH.test(acc[acc.length - 1])))) acc[acc.length - 1] += ' ' + c;
      else acc.push(c);
      return acc;
    }, []);
    for (const clause of clauses) {
      const w = parseWhen(clause, now);
      const k = classify(clause, w, today);
      let subject = findSubject(clause, state.subjects);
      if (!subject && /(^|\s)(나|내|내가|나는)(\s|$)/.test(clause)) subject = '나';
      if (!subject && k.type === 'work') subject = who;
      if (subject) who = subject;
      let date = w.date, guessed = false;
      if (!date && !w.uncertain && (k.type === 'work' || k.type === 'health' || k.type === 'memo')) { date = carry || today; guessed = !carry; }
      if (!date && w.time) date = today;
      if (w.date) carry = w.date;
      const base = { type: k.type, text: shown(clause), original: clause, date, time: w.time, subject, status: 'open', appointment: !!k.appointment, needs: null };
      if (guessed) base.guessed = true;
      if (subject && subject !== '나' && !state.subjects.includes(subject)) state.subjects.push(subject);

      const push = (rec) => {
        const same = state.records.concat(added).find((r) => r.status === 'open' && r.type === rec.type && r.date === rec.date && r.time === rec.time && r.subject === rec.subject &&
          (rec.item ? r.item === rec.item : norm(r.text) === norm(rec.text)));
        if (same) { dup.push(same); return; }
        added.push(Object.assign({ id: newId(now), createdAt: now.toISOString(), history: [] }, rec));
      };

      if (k.type === 'shopping') {
        const items = shoppingItems(clause, w);
        if (items.length) { items.forEach((item) => push(Object.assign({}, base, { text: item, item, date: null }))); continue; }
        base.type = 'memo';
      }
      if (k.type === 'wish') base.item = shoppingItems(clause.replace(WISH, '사야'), w)[0] || clause;
      if (k.type === 'health') base.symptoms = symptomsOf(clause);
      if (w.options) { base.needs = 'date'; base.options = w.options; base.date = null; delete base.guessed; }
      else if (w.uncertain && base.type !== 'memo') base.needs = 'date';
      if (!base.date && k.type === 'schedule') base.needs = 'date';
      if (k.health && !subject) base.needs = base.needs || 'subject';
      push(base);
    }
    state.records.push(...added);

    const before = insured ? insured.reply + '\n' : '';
    if (!added.length) {
      if (insured) return insured;
      return dup.length ? { reply: `이미 적어 둔 내용이에요.\n${dup.map((r) => '· ' + line(r, today)).join('\n')}`, ids: dup.map((r) => r.id) } : { reply: '저장할 내용을 찾지 못했어요. 다시 말씀해 주세요.' };
    }
    state.lastIds = added.map((r) => r.id).concat(insured && insured.ids ? insured.ids : []);
    state.context = { kind: 'record', subject: who, topic: (topicsIn(rest)[0] || [null])[0] };

    const groups = {};
    added.forEach((r) => (groups[r.type] = groups[r.type] || []).push(r));
    let reply = before + '적어 뒀어요.\n' + Object.entries(groups).map(([t, rs]) =>
      t === 'shopping' ? `· 장보기: ${rs.map((r) => r.item).join(', ')}` : rs.map((r) => `· ${TYPE_NAME[t]}: ${hit(r, today)}`).join('\n')).join('\n');
    if (dup.length) reply += `\n(이미 있던 ${dup.length}건은 다시 적지 않았어요.)`;

    const out = { reply, ids: added.map((r) => r.id) };
    const ask = added.find((r) => r.needs);
    if (ask) {
      state.pending = { id: ask.id, need: ask.needs };
      if (ask.needs === 'date') {
        out.reply += `\n‘${ask.text}’는 언제인가요?`;
        out.choices = ask.options
          ? ask.options.map((d) => ({ label: `${d.slice(0, 4)}년 ${label(d)}`, op: { kind: 'move', id: ask.id, date: d } }))
          : [{ label: '오늘', op: { kind: 'move', id: ask.id, date: today } }, { label: '내일', op: { kind: 'move', id: ask.id, date: addDays(today, 1) } }, { label: '날짜 없이', op: { kind: 'nodate', id: ask.id } }];
      } else {
        out.reply += `\n‘${ask.text}’는 누구 기록인가요?`;
        out.choices = ['나', ...state.subjects.filter((s) => s !== '나')].slice(0, 7).map((s) => ({ label: s, op: { kind: 'subject', id: ask.id, subject: s } }));
      }
    }
    return out;
  }

  // 화면의 '들은 말'에 쓰는 글자
  function display(input, state) {
    const raw = applyFixes(String(input || ''), state.fixes);
    return INS_WORD.test(raw) ? canonical(raw, state.aliases) : mask(raw, state.aliases);
  }
  // 음성인식 후보 가운데 등록한 이름이 들어 있는 것을 먼저 고른다.
  function pickAlternative(alts, state) {
    const names = (state.aliases || []).flatMap((a) => a.names).concat(namesInInsurance({ records: state.records || [] }));
    const score = (t) => names.filter((n) => t.replace(/\s/g, '').includes(n.replace(/\s/g, ''))).length;
    let best = alts[0] || '';
    for (const a of alts.slice(1)) if (score(a) > score(best)) best = a;
    return best;
  }

  // ---------- 개인 설정 (파일·링크 공통) ----------
  const SETTING_KEYS = { voiceReply: 'boolean', momMode: 'boolean', ntime: 'string', f1: 'string', f2: 'string' };
  function readSettings(data) {
    const str = (x) => typeof x === 'string' && x.trim().length > 0;
    if (!data || data.app !== 'kkobung-settings' || !Array.isArray(data.aliases) || !data.aliases.every((a) => str(a.alias) && Array.isArray(a.names) && a.names.length && a.names.every((n) => str(n) && n.replace(/\s/g, '').length > 1))) throw new Error('형식');
    const fixes = (Array.isArray(data.fixes) ? data.fixes : []).filter((f) => f && str(f.from) && str(f.to) && f.from.length > 1);
    const chosen = {};
    for (const [k, type] of Object.entries(SETTING_KEYS)) if (data.settings && typeof data.settings[k] === type) chosen[k] = data.settings[k];
    return { aliases: data.aliases.map((a) => ({ alias: a.alias, names: a.names.slice() })), fixes, settings: chosen };
  }
  // 링크의 # 뒤는 서버로 전송되지 않는다. 암호화해도 열쇠가 같은 링크에 있으므로 링크를 가진 사람은 읽을 수 있다.
  const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function makeLink(base, data) {
    const c = globalThis.crypto, raw = c.getRandomValues(new Uint8Array(32)), iv = c.getRandomValues(new Uint8Array(12));
    const key = await c.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    const body = new Uint8Array(await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))));
    const all = new Uint8Array(12 + body.length); all.set(iv); all.set(body, 12);
    return `${base}#setup=1.${b64(raw)}.${b64(all)}`;
  }
  async function readLink(hash) {
    const m = String(hash).match(/#setup=1\.([\w-]+)\.([\w-]+)$/);
    if (!m) throw new Error('링크');
    const all = unb64(m[2]);
    const key = await globalThis.crypto.subtle.importKey('raw', unb64(m[1]), 'AES-GCM', false, ['decrypt']);
    const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12));
    return readSettings(JSON.parse(new TextDecoder().decode(plain)));
  }

  return { isQuestion, readSettings, makeLink, readLink, SETTING_KEYS, monthRecords, category, handle, applyOp, mask, canonical, display, pickAlternative, parseAliases, mergeAliases, parseFixes, applyAliases, similarName, parseWhen, splitClauses, findSubject, dayList, overdue, line, hit, label, timeLabel, kstToday, addDays, koNum, won, parseInsurance, TYPE_NAME };
});
