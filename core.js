// 꼬붕이 해석 엔진: 규칙 기반, 기기 안에서만 동작. 말한 문장을 그대로 저장하고 없는 내용은 만들지 않는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(this, function () {
  'use strict';

  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const TYPE_NAME = { schedule: '일정', work: '업무일지', health: '건강 기록', shopping: '장보기', wish: '구매 예정', todo: '할 일', important: '중요 알림', memo: '메모' };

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

  // 문장에서 날짜·시간을 찾고, 찾은 표현을 뺀 나머지도 돌려준다.
  function parseWhen(text, now) {
    const today = kstToday(now);
    const past = PAST.test(text);
    let rest = text, date = null, time = null, uncertain = false;
    const take = (re, fn) => { if (date) return; const m = rest.match(re); if (!m) return; const v = fn(m); if (v) { date = v; rest = rest.replace(m[0], ' '); } };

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
    take(/(\d{1,2})\s?월\s?(\d{1,2})\s?일/, (m) => {
      const y = +today.slice(0, 4); let v = ymd(y, m[1] - 1, +m[2]);
      if (!past && diffDays(today, v) > 0) v = ymd(y + 1, m[1] - 1, +m[2]);
      if (past && diffDays(v, today) > 0) v = ymd(y - 1, m[1] - 1, +m[2]);
      return v;
    });
    take(/(이번\s?달|다음\s?달|담달|지난\s?달)?\s?(?<!\d)(\d{1,2})일(?!\s?(동안|간|치|째|분))/, (m) => {
      const y = +today.slice(0, 4); let mo = +today.slice(5, 7) - 1; const w = (m[1] || '').replace(/\s/g, ''), day = +m[2];
      if (day < 1 || day > 31) return null;
      if (w === '다음달' || w === '담달') mo += 1;
      else if (w === '지난달') mo -= 1;
      else if (!w) { if (!past && ymd(y, mo, day) < today) mo += 1; if (past && ymd(y, mo, day) > today) mo -= 1; }
      return ymd(y, mo, day);
    });
    if (!date && /며칠|다음\s?주|담주|이번\s?주|다음\s?달|월말|월초|주말/.test(rest)) uncertain = true;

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
    return { date, time, uncertain: uncertain && !date, rest: rest.replace(/\s+/g, ' ').trim() };
  }

  // ---------- 대상자(별칭) ----------
  const NOT_NAME = /^(날|글|솜|마음|아저|아가|선생|사장|손|부모|기사|아드|따|고객|어|할머|할아버|간호사|의사|원장|팀장|과장|스)$/;
  function findSubject(text, known) {
    for (const s of known || []) if (new RegExp(`(^|\\s)${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|\\s|님|씨|어르신|가|는|이|을|를|한테|에게|랑|의|도|네|댁|,)`).test(text)) return s;
    let m = text.match(/(?:^|\s)([A-Z])(?=$|\s|님|씨|어르신|할머니|할아버지|가|는|이|한테|랑|의|,)/);
    if (m) return m[1];
    m = text.match(/(?:^|\s)(에이치|에이|에프|제이|케이)\s?(?=님|씨|어르신|할머니|할아버지|가\s|는\s|한테|랑\s|\s)/);
    if (m) return { 에이: 'A', 에프: 'F', 에이치: 'H', 제이: 'J', 케이: 'K' }[m[1]];
    m = text.match(/([가-힣]{1,4})\s?(어르신|할머니|할아버지)/);
    if (m) return m[1] + ' ' + m[2];
    m = text.match(/(?:^|\s)([가-힣]{1,4})(님|씨)(?=$|\s|이|가|는|한테|랑|의|,|께)/);
    if (m && !NOT_NAME.test(m[1])) return m[1] + m[2];
    return null;
  }

  // ---------- 실명 → 별칭 ----------
  // 대응표는 휴대폰 안에만 저장된다. 저장·검색 전에 실명을 별칭으로 바꾼다.
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
  function mask(text, aliases) {
    if (!aliases || !aliases.length || typeof text !== 'string') return text;
    const pairs = [];
    aliases.forEach((a) => a.names.forEach((n) => pairs.push([n, a.alias])));
    pairs.sort((x, y) => y[0].length - x[0].length);
    // 이름 앞이 한글이 아닐 때만 바꾼다(낱말 속 우연한 일치 방지).
    return pairs.reduce((t, [n, al]) => t.replace(new RegExp('(^|[^가-힣])' + spaced(n), 'g'), (_m, pre) => pre + al), text);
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
      for (const [from, to] of renames) s = s.replace(new RegExp('(^|\\s)' + esc(from) + '(?=$|\\s|님|씨|어르신|할머니|할아버지|가|는|이|을|를|한테|에게|랑|의|도|네|댁|,)', 'g'), (_m, pre) => pre + to);
      return mask(s, aliases);
    };
    let changed = 0;
    for (const r of state.records) {
      const before = JSON.stringify(r);
      for (const k of ['text', 'original', 'item', 'subject']) if (r[k]) r[k] = fix(r[k]);
      if (r.symptoms) r.symptoms = r.symptoms.map(fix);
      for (const a of aliases) if (r.subject === a.alias + '님' || r.subject === a.alias + '씨') r.subject = a.alias;
      for (const h of r.history || []) for (const k of Object.keys(h.before || {})) h.before[k] = fix(h.before[k]);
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
  const HEALTH = /병원|입원|퇴원|처방|진료|검진|약\s?(을\s?)?(타|탔|받|수령)|약국|아프|아팠|아파|열이|열\s?나|기침|통증|어지러|어지럽|설사|구토|토했|두통|혈압|혈당|감기|증상|넘어지|넘어졌/;
  const SHOP = /사야|사\s?와야|살\s?(것|거)|장\s?봐야|떨어졌|떨어져|다\s?먹었/;
  const WISH = /사려고|살까|사고\s?싶|살\s?(예정|생각)|장만|바꿔야\s?(겠|할)/;
  const WORK = /근무|업무|일지|청소해|도와\s?드|드렸|서비스|출근|퇴근|케어|목욕|식사\s?(도|수발|챙)|말벗|방문했/;
  const APPT = /예약|약속|진료|만나|모임|회의|방문|검진|면회|행사|교육/;
  const TODO = /해야|해야지|하기$|할\s?일|전화|연락|보내|내야|가야|챙겨야|야\s?(해|돼|지|겠)/;
  const IMPORTANT = /잊지|꼭\s|^꼭|중요|기억해|알려\s?줘/;
  const symptomsOf = (t) => (t.match(/열|기침|통증|어지러움|어지러|어지럽|설사|구토|두통|감기|콧물|몸살|가래|부었|넘어졌|[가-힣]+(?:가|이)\s?아(?:프|팠|파)[가-힣]*/g) || []);

  function shoppingItems(clause, w) {
    let head = w.rest.split(/사야|사\s?와야|살\s?(?:것|거)|장\s?봐야|떨어졌|떨어져|다\s?먹었/)[0];
    head = head.replace(/마트(에서|에|가서)?|시장(에서|에|가서)?|장\s?볼\s?때|집에|이제|좀|더|새로|가서|갈 때|올 때/g, ' ').trim();
    return head.split(/\s*(?:이랑|랑\s|하고\s|,|그리고)\s*/)
      .map((s) => s.trim().replace(/(을|를|은|는|이|가)$/, (p, _1, off, str) => (str.length > 2 ? '' : p)).replace(/(.{2,})도$/, '$1').trim())
      .filter((s) => s && s !== '거' && s !== '것');
  }

  function classify(clause, w, today) {
    const future = w.date && w.date > today;
    const past = PAST.test(clause);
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
  const norm = (s) => s.replace(/[\s.,!?]/g, '');
  function change(rec, patch, action, now) {
    const before = {};
    for (const k of Object.keys(patch)) before[k] = rec[k];
    rec.history.push({ at: now.toISOString(), action, before });
    Object.assign(rec, patch);
  }
  function line(r, today) {
    const bits = [];
    if (r.date) {
      const late = r.status === 'open' && r.type === 'todo' && !r.time && r.date < today;
      bits.push(r.date === today ? '오늘' : r.date === addDays(today, 1) ? '내일' : late ? `${label(r.date)}부터` : label(r.date));
    }
    if (r.time) bits.push(timeLabel(r.time));
    const state = r.status === 'done' ? ' (완료)' : r.status === 'cancelled' ? ' (취소)' : '';
    return `${bits.join(' ')}${bits.length ? ' · ' : ''}${r.text}${state}`;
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
    if (subject) pool = pool.filter((r) => r.subject === subject);
    if (w.date) { const f = pool.filter((r) => r.date === w.date); if (f.length) pool = f; else return []; }
    const scored = pool.map((r) => ({ r, s: toks.filter((t) => norm(r.text).includes(t) || r.subject === t).length })).filter((x) => x.s > 0 || (!toks.length && (w.date || subject)));
    const max = Math.max(0, ...scored.map((x) => x.s));
    return scored.filter((x) => x.s === max).map((x) => x.r);
  }

  function applyOp(state, op, now) {
    const today = kstToday(now);
    const r = state.records.find((x) => x.id === op.id);
    if (!r) return { reply: '기록을 찾지 못했어요.' };
    if (op.kind === 'done') { change(r, { status: 'done', doneAt: today }, '완료', now); return { reply: `완료로 표시했어요. ${r.text}`, ids: [r.id] }; }
    if (op.kind === 'cancel') { change(r, { status: 'cancelled' }, '취소', now); return { reply: `취소했어요. ${r.text}`, ids: [r.id] }; }
    if (op.kind === 'move') {
      const patch = {};
      if (op.date) patch.date = op.date;
      if (op.time) patch.time = op.time;
      patch.needs = null; patch.later = false;
      change(r, patch, '일정 변경', now);
      return { reply: `바꿨어요. ${line(r, today)}`, ids: [r.id] };
    }
    if (op.kind === 'keep') { change(r, { date: today, originalDate: r.originalDate || r.date }, '계속하기', now); return { reply: `계속 챙길게요. ${r.text}` }; }
    if (op.kind === 'later') { change(r, { later: true }, '나중에', now); return { reply: `나중 목록에 두었어요. ${r.text}` }; }
    if (op.kind === 'text') { change(r, { text: op.text }, '내용 수정', now); return { reply: `고쳤어요. ${line(r, today)}`, ids: [r.id] }; }
    if (op.kind === 'subject') { change(r, { subject: op.subject, needs: null }, '대상 지정', now); return { reply: `${op.subject} 기록으로 저장했어요.`, ids: [r.id] }; }
    if (op.kind === 'nodate') { change(r, { needs: null }, '날짜 없이 저장', now); return { reply: '날짜 없이 저장해 둘게요.', ids: [r.id] }; }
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
        const found = state.records.filter((r) => r.status === 'open' && r.text.includes(e[1].trim()));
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
      const hit = open.filter((r) => text.includes(r.item));
      if (hit.length) {
        hit.forEach((r) => applyOp(state, { kind: 'done', id: r.id }, now));
        const left = open.filter((r) => r.type === 'shopping' && r.status === 'open').map((r) => r.item);
        return { reply: `${hit.map((r) => r.item).join(', ')} 샀다고 표시했어요. ${left.length ? '남은 것: ' + left.join(', ') : '장보기 다 끝났어요.'}`, ids: hit.map((r) => r.id) };
      }
      if (/(다\s?샀)/.test(text) && open.length) {
        open.filter((r) => r.type === 'shopping').forEach((r) => applyOp(state, { kind: 'done', id: r.id }, now));
        return { reply: '장보기 목록을 모두 샀다고 표시했어요.' };
      }
    }
    return null;
  }

  // ---------- 질문 ----------
  const isQuestion = (t) => /\?$|(^|\s)(뭐|뭘|무엇|무슨|언제|며칠|어디|누구)|몇\s?시|(알려|보여|읽어|찾아)\s?(줘|줄래|주라)|(목록|일정|할\s?일)(은|는|이야)?\??$/.test(t) && !(/알려\s?줘$/.test(t) && !/뭐|뭘|언제|며칠|목록|일정|할\s?일|살\s?(것|거)|장\s?보|나중(으로|에)\s?(둔|미룬)/.test(t));

  function answer(state, text, now) {
    const today = kstToday(now);
    const recs = state.records.filter((r) => r.status !== 'cancelled');
    const subject = findSubject(text, state.subjects);
    const list = (rs, head, none) => rs.length ? { reply: `${head}\n${rs.map((r) => '· ' + line(r, today)).join('\n')}`, ids: rs.map((r) => r.id) } : { reply: none };

    if (/(사야|살\s?(것|거)|장\s?(보|볼|바구니)|쇼핑|마트)/.test(text) && !/언제/.test(text)) {
      const open = recs.filter((r) => r.type === 'shopping' && r.status === 'open');
      return open.length ? { reply: `살 것은 ${open.map((r) => r.item).join(', ')}예요.`, ids: open.map((r) => r.id) } : { reply: '지금 장보기 목록은 비어 있어요.' };
    }
    if (/나중/.test(text)) return list(recs.filter((r) => r.later && r.status === 'open'), '나중으로 둔 일이에요.', '나중으로 둔 일은 없어요.');
    if (/언제|며칠/.test(text)) {
      const keys = [['약', /(?<!예)약/], ['병원', /병원|진료|검진/], ['입원', /입원/], ['퇴원', /퇴원/]];
      let q = tokens(parseWhen(text, now).rest.replace(/언제|며칠|날|였지|이지|이야|였어|지\??$|\?/g, ' '));
      const key = keys.slice().reverse().find(([, re]) => re.test(text));
      let found = recs.filter((r) => !subject || r.subject === subject);
      if (key) found = found.filter((r) => key[1].test(r.text));
      else {
        q = q.filter((t) => t !== subject && t.length > 1);
        found = q.length ? found.filter((r) => q.some((t) => norm(r.text).includes(t.slice(0, 2)))) : (subject ? found : []);
      }
      const wantFuture = /예약|다음|가야|가는\s?날|갈\s?날|해야|돼|있어|있지/.test(text) && !/갔|탔|받았|했|였/.test(text);
      const dated = found.filter((r) => r.date);
      const side = dated.filter((r) => (wantFuture ? r.date >= today : r.date <= today));
      side.sort((a, b) => (wantFuture ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
      if (!side.length) return { reply: `${subject ? subject + ' ' : ''}관련 ${wantFuture ? '앞으로의 일정' : '지난 기록'}은 없어요.` };
      return list(side.slice(0, 3), `${subject ? subject + ' ' : ''}기록이에요. 가장 ${wantFuture ? '가까운' : '최근'} 날은 ${label(side[0].date)}이에요.`, '');
    }
    const w = parseWhen(text, now);
    if (w.date || /일정|할\s?일|뭐\s?(해|하|있)/.test(text)) {
      const date = w.date || today;
      let rs = dayList(state.records, date, today);
      if (subject) rs = rs.filter((r) => r.subject === subject);
      const name = date === today ? '오늘' : date === addDays(today, 1) ? '내일' : label(date);
      return list(rs, `${name} 챙길 것이에요.`, `${name}은 적어 둔 것이 없어요.`);
    }
    const q = tokens(w.rest.replace(/알려|보여|읽어|찾아|줘|줄래|목록|뭐|였지|\?/g, ' ')).filter((t) => t.length > 1 || /[A-Z]/.test(t));
    const found = q.length ? recs.filter((r) => q.every((t) => norm(r.text).includes(t) || r.subject === t)) : [];
    return list(found.slice(-6), '찾은 기록이에요.', '기록에 없어요.');
  }

  // ---------- 입력 ----------
  function handle(input, state, now) {
    now = now || new Date();
    const today = kstToday(now);
    state.records = state.records || [];
    state.subjects = state.subjects || [];
    for (const a of state.aliases || []) if (!state.subjects.includes(a.alias)) state.subjects.push(a.alias);
    const text = mask(String(input || '').replace(/\s+/g, ' ').trim(), state.aliases);
    if (!text) return { reply: '다시 한 번 말씀해 주세요.' };

    const pending = state.pending;
    state.pending = null;
    if (pending) {
      const r = state.records.find((x) => x.id === pending.id);
      if (r && pending.need === 'date') {
        const w = parseWhen(text, now);
        if ((w.date || w.time) && w.rest.replace(/(이야|에|요|야|로|으로)/g, '').trim().length < 2) return applyOp(state, { kind: 'move', id: r.id, date: w.date, time: w.time }, now);
        if (/몰라|없어|나중/.test(text) && text.length < 10) return applyOp(state, { kind: 'nodate', id: r.id }, now);
      }
      if (r && pending.need === 'subject' && text.length <= 8 && !isQuestion(text)) {
        const s = findSubject(text + ' ', state.subjects) || text.replace(/(이야|야|요|거)$/, '').trim();
        if (!state.subjects.includes(s)) state.subjects.push(s);
        return applyOp(state, { kind: 'subject', id: r.id, subject: s }, now);
      }
    }

    if (isQuestion(text)) return answer(state, text, now);
    const c = command(state, text, now);
    if (c) return c;

    const added = [], dup = [];
    let carry = null, who = null;
    // 날짜·시간만 남은 조각은 앞 문장에 붙인다.
    const clauses = splitClauses(text).reduce((acc, c) => {
      const symptomOnly = symptomsOf(c).length && !/병원|입원|퇴원|처방|(?<!예)약/.test(c) && !parseWhen(c, now).date && !findSubject(c, state.subjects);
      if (acc.length && (parseWhen(c, now).rest.length < 2 || (symptomOnly && HEALTH.test(acc[acc.length - 1])))) acc[acc.length - 1] += ' ' + c;
      else acc.push(c);
      return acc;
    }, []);
    for (const clause of clauses) {
      const w = parseWhen(clause, now);
      const k = classify(clause, w, today);
      let subject = findSubject(clause, state.subjects);
      if (!subject && k.type === 'work') subject = who;
      if (subject) who = subject;
      let date = w.date;
      if (!date && (k.type === 'work' || k.type === 'health')) date = carry || today;
      if (!date && w.time) date = today;
      if (w.date) carry = w.date;
      const base = { type: k.type, text: shown(clause), original: clause, date, time: w.time, subject, status: 'open', appointment: !!k.appointment, needs: null };
      if (subject && !state.subjects.includes(subject)) state.subjects.push(subject);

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
      if (w.uncertain && base.type !== 'memo') base.needs = 'date';
      if (!base.date && k.type === 'schedule') base.needs = 'date';
      if (k.health && !subject && !/나|내가|내\s/.test(clause)) base.needs = base.needs || 'subject';
      push(base);
    }
    state.records.push(...added);

    if (!added.length) return dup.length ? { reply: `이미 적어 둔 내용이에요.\n${dup.map((r) => '· ' + line(r, today)).join('\n')}`, ids: dup.map((r) => r.id) } : { reply: '저장할 내용을 찾지 못했어요. 다시 말씀해 주세요.' };

    const groups = {};
    added.forEach((r) => (groups[r.type] = groups[r.type] || []).push(r));
    let reply = '적어 뒀어요.\n' + Object.entries(groups).map(([t, rs]) =>
      t === 'shopping' ? `· 장보기: ${rs.map((r) => r.item).join(', ')}` : rs.map((r) => `· ${TYPE_NAME[t]}: ${line(r, today)}`).join('\n')).join('\n');
    if (dup.length) reply += `\n(이미 있던 ${dup.length}건은 다시 적지 않았어요.)`;

    const out = { reply, ids: added.map((r) => r.id) };
    const ask = added.find((r) => r.needs);
    if (ask) {
      state.pending = { id: ask.id, need: ask.needs };
      if (ask.needs === 'date') {
        out.reply += `\n‘${ask.text}’는 언제인가요?`;
        out.choices = [{ label: '오늘', op: { kind: 'move', id: ask.id, date: today } }, { label: '내일', op: { kind: 'move', id: ask.id, date: addDays(today, 1) } }, { label: '날짜 없이', op: { kind: 'nodate', id: ask.id } }];
      } else {
        out.reply += `\n‘${ask.text}’는 누구 기록인가요?`;
        out.choices = ['나', ...state.subjects.filter((s) => s !== '나')].slice(0, 4).map((s) => ({ label: s, op: { kind: 'subject', id: ask.id, subject: s } }));
      }
    }
    return out;
  }

  return { handle, applyOp, mask, parseAliases, applyAliases, parseWhen, splitClauses, findSubject, dayList, overdue, line, label, timeLabel, kstToday, addDays, TYPE_NAME };
});
