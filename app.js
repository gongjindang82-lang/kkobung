'use strict';
(async function () {
  // 가족이 보낸 설정 링크: # 뒤의 내용은 서버로 가지 않는다. 읽자마자 주소에서 지운다.
  const inApp = /KAKAOTALK/i.test(navigator.userAgent);
  let setupHash = location.hash.startsWith('#setup=') ? location.hash : '';
  if (setupHash && !inApp) history.replaceState(null, '', location.pathname + location.search);
  const $ = (id) => document.getElementById(id);
  const PUBLIC_MSG = '꼬붕이가 할 말이 있어요';

  // ---------- 저장 (IndexedDB) ----------
  const db = await new Promise((ok, no) => {
    const q = indexedDB.open('kkobung', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('records', { keyPath: 'id' }); q.result.createObjectStore('meta'); };
    q.onsuccess = () => ok(q.result);
    q.onerror = () => no(q.error);
  });
  const done = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error); });
  const get = (store, fn) => new Promise((ok, no) => { const q = fn(db.transaction(store).objectStore(store)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });

  const state = { records: await get('records', (s) => s.getAll()), subjects: [], pending: null, aliases: [], fixes: [], context: null, lastIds: [] };
  const settings = Object.assign({ voiceReply: true, momMode: false, voiceOk: false, notify: false, ntime: '09:00', f1: '', f2: '', sent: '' }, await get('meta', (s) => s.get('settings')));
  const meta = await get('meta', (s) => s.get('state'));
  if (meta) Object.assign(state, meta);
  state.aliases = (await get('meta', (s) => s.get('aliases'))) || [];
  state.fixes = (await get('meta', (s) => s.get('fixes'))) || [];
  const known = () => state.aliases.forEach((a) => { if (!state.subjects.includes(a.alias)) state.subjects.push(a.alias); });
  known();
  state.records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  async function save() {
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    state.records.forEach((r) => tx.objectStore('records').put(r));
    tx.objectStore('meta').put({ subjects: state.subjects, pending: state.pending, context: state.context, lastIds: state.lastIds }, 'state');
    tx.objectStore('meta').put(settings, 'settings');
    tx.objectStore('meta').put(state.aliases, 'aliases');
    tx.objectStore('meta').put(state.fixes, 'fixes');
    await done(tx);
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- 화면 ----------
  const today = () => Core.kstToday(new Date());
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  const button = (text, fn) => { const b = el('button', text); b.type = 'button'; b.onclick = fn; return b; };
  function item(text, buttons) {
    const li = el('li');
    li.append(el('span', text));
    (buttons || []).forEach(([label, fn]) => li.append(button(label, fn)));
    return li;
  }
  const fill = (id, items, empty) => $(id).replaceChildren(...(items.length ? items : empty ? [item(empty)] : []));
  const run = async (op) => {
    if (op.kind === 'name') { const work = copy(state); work.pending = null; return settle(work, Core.applyOp(work, Object.assign({}, op), new Date()), false); }
    state.pending = null; show(Core.applyOp(state, Object.assign({}, op), new Date())); await save(); render();
  };

  let view = 'home';
  let tab = 'date';
  function open(name) {
    view = name;
    for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== name;
    $('flash').hidden = true;
    bar();
    render();
    scrollTo(0, 0);
  }
  const go = (name) => { history.pushState({ view: name }, ''); open(name); };
  addEventListener('popstate', (e) => open((e.state && e.state.view) || 'home'));
  for (const b of document.querySelectorAll('.back')) b.onclick = () => history.back();
  $('todayopen').onclick = () => go('todayview');
  $('allopen').onclick = () => go('allview');
  let familyTap = 0;
  $('familyopen').onclick = () => {
    if (settings.momMode && Date.now() - familyTap > 3000) { familyTap = Date.now(); $('familyopen').textContent = '가족 관리를 열려면 한 번 더 눌러 주세요'; setTimeout(() => { $('familyopen').textContent = '가족 관리'; }, 3000); return; }
    $('familyopen').textContent = '가족 관리';
    go('family');
  };
  $('typeopen').onclick = () => { $('form').hidden = !$('form').hidden; if (!$('form').hidden) $('text').focus(); };
  for (const b of $('tabs').querySelectorAll('button')) b.onclick = () => { tab = b.dataset.tab; render(); };

  const effective = (r) => r.date || Core.kstToday(new Date(r.createdAt));
  const described = (r, t) => (r.type === 'insurance' ? r.text + (r.status === 'cancelled' ? ' (지움)' : '') : `${Core.TYPE_NAME[r.type]} · ${Core.hit(r, t)}`);
  function groups(rows, key, head, t) {
    const map = new Map();
    rows.forEach((r) => { const k = key(r); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
    return [...map].flatMap(([k, rs]) => { const ul = el('ul'); ul.append(...rs.map((r) => item(tab === 'ins' ? r.text : described(r, t)))); return [el('h3', head(k)), ul]; });
  }
  function renderAll(t) {
    for (const b of $('tabs').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.tab === tab);
    const live = state.records.filter((r) => r.status !== 'cancelled').slice().sort((a, b) => (effective(b) + (b.time || '')).localeCompare(effective(a) + (a.time || '')));
    const person = (r) => (r.type === 'insurance' ? r.insured : r.subject) || '';
    const name = (k) => (k === '나' ? '내 기록' : k || '사람을 정하지 않은 것');
    let nodes;
    if (tab === 'date') nodes = groups(live.filter((r) => r.type !== 'insurance'), effective, Core.label, t);
    else if (tab === 'type') nodes = groups(live, (r) => r.type, (k) => Core.TYPE_NAME[k], t);
    else if (tab === 'who') nodes = groups(live.filter((r) => r.type !== 'shopping'), person, name, t);
    else nodes = groups(live.filter((r) => r.type === 'insurance'), (r) => r.insured || '', (k) => (k === '나' ? '내 보험' : k || '이름을 모르는 보험'), t);
    $('allbody').replaceChildren(...(nodes.length ? nodes : [el('p', '아직 없어요.')]));
  }

  // 가족 관리에서 한 건 고치기
  function editor(r, li) {
    const box = el('div', '', 'edit');
    const field = (title, node, value) => { const l = el('label', title); node.value = value == null ? '' : value; l.append(node); box.append(l); return node; };
    const input = (title, value, type) => { const n = el('input'); if (type) n.type = type; return field(title, n, value); };
    let patch;
    if (r.type === 'insurance') {
      const insured = input('피보험자 이름', r.insured), company = input('보험사', r.company), product = input('상품 이름', r.product), joined = input('가입 시기', r.joined);
      const premium = input('보험료', r.premium ? Core.won(r.premium) : '');
      const cov = field('보장 (한 줄에 ‘항목 금액’)', el('textarea'), r.coverages.map((c) => `${c.name} ${Core.won(c.amount)}`).join('\n'));
      cov.rows = 5;
      patch = () => {
        const coverages = cov.value.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^(.*?)\s+([\d,.억만천백십\s]+원?)$/); return m && Core.koNum(m[2]) ? { name: m[1].trim(), amount: Core.koNum(m[2]) } : null; });
        if (coverages.includes(null)) return null;
        return { insured: insured.value.trim() || null, company: company.value.trim() || null, product: product.value.trim() || null, joined: joined.value.trim() || null, premium: premium.value.trim() ? Core.koNum(premium.value) : null, coverages };
      };
    } else {
      const text = field('내용', el('textarea'), r.text);
      const type = el('select');
      type.append(...Object.entries(Core.TYPE_NAME).filter(([k]) => k !== 'insurance' && (k !== 'shopping' || r.item)).map(([k, v]) => new Option(v, k)));
      field('구분', type, r.type);
      const who = input('누구 (별칭, 나, 비우면 없음)', r.subject), date = input('날짜', r.date, 'date'), time = input('시간', r.time, 'time');
      patch = () => ({ text: text.value.trim() || r.text, type: type.value, subject: who.value.trim() || null, date: date.value || null, time: time.value || null });
    }
    box.append(
      button('고친 것 저장', () => { const p = patch(); if (!p) return show({ reply: '보장 줄은 ‘항목 금액’으로 적어 주세요. 예: 암 진단비 3,000만원' }); run({ kind: 'edit', id: r.id, patch: p }); }),
      button('닫기', () => box.remove()),
    );
    li.append(box);
  }

  const picked = new Set();
  const delText = (r) => { const who = r.type === 'insurance' ? r.insured : r.subject; return `대상: ${who === '나' ? '나' : who || '없음'}\n내용: ${r.text}\n날짜: ${r.date ? r.date.slice(0, 4) + '년 ' + Core.label(r.date) : '없음'}`; };
  function recordRow(r, t, selectable) {
    const extra = r.type !== 'insurance' && r.subject && !r.text.startsWith(r.subject) ? ' (' + r.subject + ')' : '';
    const li = item(`${described(r, t)}${extra}${r.history.length ? ` · 수정 ${r.history.length}회` : ''}`);
    if (selectable) {
      const label = el('label', '', 'pick'), box = el('input');
      box.type = 'checkbox'; box.checked = picked.has(r.id); box.dataset.id = r.id;
      box.onchange = () => { if (box.checked) picked.add(r.id); else picked.delete(r.id); pickState(); };
      label.append(box, el('span', '선택'));
      li.prepend(label);
    }
    const remove = button('삭제하기', () => {
      if (li.querySelector('.confirm')) return;
      const box = el('div', `삭제할까요? (1건)\n${delText(r)}\n휴지통에서 되살릴 수 있어요.`, 'confirm');
      box.append(button('네, 삭제', () => { picked.delete(r.id); run({ kind: 'delete', id: r.id }); }), button('취소', () => box.remove()));
      li.append(box);
    });
    remove.className = 'danger';
    li.append(button('고치기', () => { if (!li.querySelector('.edit')) editor(r, li); }), remove);
    return li;
  }
  function pickState() {
    $('pickcount').textContent = `${picked.size}개 선택`;
    $('pickdel').disabled = !picked.size;
    $('pickconfirm').hidden = true;
  }
  const boxes = () => [...$('all').querySelectorAll('.pick input')];
  $('pickall').onclick = () => { boxes().forEach((b) => { b.checked = true; picked.add(b.dataset.id); }); pickState(); };
  $('picknone').onclick = () => { boxes().forEach((b) => { b.checked = false; }); picked.clear(); pickState(); };
  $('pickdel').onclick = () => {
    const rows = state.records.filter((r) => picked.has(r.id) && r.status !== 'cancelled');
    if (!rows.length) return;
    const list = el('ul'); list.append(...rows.map((r) => el('li', delText(r))));
    const yes = button(`네, ${rows.length}개 삭제`, async () => {
      yes.disabled = true;
      rows.forEach((r) => Core.applyOp(state, { kind: 'delete', id: r.id }, new Date()));
      picked.clear(); state.pending = null;
      try { await save(); } catch (e) { return show({ reply: '저장하지 못했어요. 앱을 다시 열어 확인해 주세요.' }); }
      render(); show({ reply: `${rows.length}건을 휴지통으로 옮겼어요. 되살릴 수 있어요.` });
    });
    $('pickconfirm').replaceChildren(el('b', `선택한 ${rows.length}개를 삭제할까요?`), list, el('p', '휴지통에서 되살릴 수 있어요.'), yes, button('취소', () => { $('pickconfirm').hidden = true; }));
    $('pickconfirm').hidden = false;
    $('pickconfirm').scrollIntoView({ block: 'nearest' });
  };

  function render() {
    const t = today();
    $('today').textContent = Core.label(t);
    $('typeopen').hidden = settings.momMode;
    if (view === 'todayview') {
      fill('list', Core.dayList(state.records, t, t).map((r) => item(Core.line(r, t) + (r.subject ? ` [${r.subject}]` : ''), [['완료', () => run({ kind: 'done', id: r.id })]])), '챙길 것이 없어요.');
      fill('shop', state.records.filter((r) => r.type === 'shopping' && r.status === 'open').map((r) => item(r.item, [['샀어', () => run({ kind: 'done', id: r.id })]])), '비어 있어요.');
      const old = Core.overdue(state.records, t);
      $('over').hidden = !old.length;
      fill('overlist', old.map((r) => item(Core.line(r, t), [['계속', () => run({ kind: 'keep', id: r.id })], ['나중', () => run({ kind: 'later', id: r.id })], ['취소', () => run({ kind: 'cancel', id: r.id })], ['완료', () => run({ kind: 'done', id: r.id })]])));
      fill('todayrecs', state.records.filter((r) => r.status !== 'cancelled' && r.type !== 'shopping' && (r.date === t || Core.kstToday(new Date(r.createdAt)) === t)).map((r) => recordRow(r, t)), '오늘 남긴 기록이 없어요.');
    }
    if (view === 'allview') renderAll(t);
    if (view === 'family') {
      const summary = (r) => `${described(r, t)}${r.type !== 'insurance' && r.subject && !r.text.startsWith(r.subject) ? ' [' + r.subject + ']' : ''}`;
      const shownRows = state.records.filter((r) => r.status !== 'cancelled').reverse().slice(0, 300);
      const ids = new Set(shownRows.map((r) => r.id));
      for (const id of picked) if (!ids.has(id)) picked.delete(id);
      fill('all', shownRows.map((r) => recordRow(r, t, true)), '아직 없어요.');
      pickState();
      fill('trash', state.records.filter((r) => r.status === 'cancelled').reverse().map((r) => item(summary(r), [['되살리기', () => run({ kind: 'restore', id: r.id })]])), '비어 있어요.');
      const who = $('pdfwho').value;
      $('pdfwho').replaceChildren(...['전체', '나', ...state.subjects.filter((s) => s !== '나')].map((s) => new Option(s, s)));
      if (who) $('pdfwho').value = who;
    }
  }

  // ---------- 답과 소리 ----------
  const synth = window.speechSynthesis;
  if (synth) synth.getVoices();
  const hush = () => { if (synth) synth.cancel(); };
  function speakOut(text) {
    if (!synth) return note('이 휴대폰은 읽어 주기를 지원하지 않아요.');
    const ko = synth.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('ko'));
    const voice = ko.find((v) => v.localService);
    // 글자를 바깥으로 보내는 온라인 목소리는 쓰지 않는다. 목록이 비어 있으면 휴대폰 기본 읽기를 쓴다.
    if (ko.length && !voice) return note('휴대폰 안의 한국어 목소리가 없어 읽지 않았어요.');
    hush();
    const u = new SpeechSynthesisUtterance(text.replace(/[·\[\]()‘’]/g, ' '));
    if (voice) u.voice = voice;
    u.lang = 'ko-KR'; u.rate = 0.95;
    synth.speak(u);
  }
  function show(out) {
    $('flash').hidden = view === 'home';
    $('flash').textContent = out.reply;
    $('answer').hidden = false;
    $('reply').textContent = out.reply;
    $('reportpdf').hidden = !out.report;
    $('reportpdf').onclick = out.report ? () => printMonth(out.report.who, out.report.month) : null;
    $('choices').replaceChildren(...(out.choices || []).map((c) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c.label; b.onclick = () => run(c.op); return b; }));
  }
  const note = (t) => { $('micnote').textContent = t; };
  $('read').onclick = () => speakOut($('reply').textContent);

  // ---------- 저장 전 확인 ----------
  // 말한 것은 사본에서 먼저 해석한다. 기록이 바뀌는 경우에는 '등록하기'를 눌러야 저장한다.
  const copy = (x) => JSON.parse(JSON.stringify(x));
  let draft = null;
  const changed = (next) => { const old = new Map(state.records.map((r) => [r.id, JSON.stringify(r)])); return next.records.filter((r) => old.get(r.id) !== JSON.stringify(r)); };
  const speakIf = (byVoice, text) => { if (byVoice && settings.voiceReply && !inFocus(new Date().toTimeString().slice(0, 5))) speakOut(text); };
  function adopt(next) { for (const k of ['subjects', 'pending', 'context', 'lastIds', 'aliases']) state[k] = next[k]; }
  // 아래에 고정된 '등록하기 / 다시 말하기' 막대. 듣기 시작할 때부터 같은 자리에 있다.
  let barOn = false;
  function bar(on, label, disabled) {
    if (on !== undefined) barOn = on;
    if (label) $('draftok').textContent = label;
    if (disabled !== undefined) $('draftok').disabled = disabled;
    $('bar').hidden = !barOn || view !== 'home';
    document.body.classList.toggle('barred', !$('bar').hidden);
  }
  function hidePanel() { $('draft').hidden = true; $('draftlist').replaceChildren(); $('draftchoices').replaceChildren(); $('draftno').hidden = true; bar(false); }
  function closeDraft() { draft = null; hidePanel(); }
  const DRAFT_HINT = '아직 저장하지 않았어요.';
  function draftRow(r, isNew, readonly) {
    const t = today(), li = el('li');
    if (r.type === 'insurance') { li.append(el('b', isNew ? '보험' : '바꿀 보험'), el('span', ' ' + r.text)); return li; }
    const state_ = r.status === 'cancelled' ? '지우기' : r.status === 'done' ? '완료' : isNew ? '' : '바꾸기';
    li.append(el('small', `${state_ ? state_ + ' · ' : ''}${r.subject === '나' ? '내 것' : r.subject || '대상 없음'} · ${Core.TYPE_NAME[r.type]}${r.time ? ' · ' + Core.timeLabel(r.time) : ''}`));
    li.append(el('b', r.text));
    if (r.type !== 'shopping') {
      const box = el('small', r.date ? `${r.date.slice(0, 4) === t.slice(0, 4) ? '' : r.date.slice(0, 4) + '년 '}${Core.label(r.date)}${r.guessed ? ' (날짜 말 안 해서 오늘)' : ''} ` : '날짜 없음 ');
      if (readonly) { li.append(box); return li; }
      const input = el('input'); input.type = 'date'; input.value = r.date || ''; input.setAttribute('aria-label', '날짜 고치기');
      input.onchange = () => {
        if (!input.value) { r.date = null; return drawDraft(); }
        const kept = r.history.length;
        Core.applyOp(draft.next, { kind: 'move', id: r.id, date: input.value }, new Date());
        if (isNew) r.history.length = kept;
        if (draft.next.pending && draft.next.pending.id === r.id) draft.next.pending = null;
        draft.out = { reply: '', choices: [] };
        drawDraft();
      };
      box.append(input); li.append(box);
    }
    return li;
  }
  function drawDraft() {
    const rows = changed(draft.next), old = new Set(state.records.map((r) => r.id));
    const fresh = rows.some((r) => !old.has(r.id));
    const ask = (draft.out.reply || '').split('\n').filter((l) => /\?$|요\?/.test(l)).join('\n');
    $('draft').hidden = false;
    $('draftmsg').textContent = `${fresh ? '이대로 등록할까요?' : '이렇게 바꿀까요?'}\n${DRAFT_HINT}${ask ? '\n' + ask : ''}`;
    $('draftno').hidden = false;
    bar(true, fresh ? '등록하기' : '바꾸기', false);
    $('draftlist').replaceChildren(...rows.map((r) => draftRow(r, !old.has(r.id))));
    $('draftchoices').replaceChildren(...(draft.out.choices || []).map((c) => button(c.label, () => {
      const work = draft.next; work.pending = null;
      draft.out = Core.applyOp(work, Object.assign({}, c.op), new Date());
      draft.out.choices = draft.out.choices || [];
      drawDraft();
    })));
  }
  // 해석 결과를 보고: 기록이 그대로면 바로 답하고, 달라지면 확인을 받는다.
  async function settle(work, out, byVoice) {
    if (!changed(work).length) {
      adopt(work); show(out); speakIf(byVoice, out.report ? out.reply.split('\n')[0] : out.reply);
      try { await save(); } catch (e) { show({ reply: '저장하지 못했어요. 휴대폰 저장 공간을 확인해 주세요.' }); }
      render(); return;
    }
    $('answer').hidden = true; $('flash').hidden = true;
    draft = { next: work, out };
    drawDraft();
    speakIf(byVoice, `${$('draftmsg').textContent.split('\n')[0]} ${changed(work).map((r) => r.text).join(', ')}`);
    $('draft').scrollIntoView({ block: 'nearest' });
  }
  async function commit(byVoice) {
    if (!draft) return;
    const d = draft, rows = changed(d.next);
    // 연도가 갈리는 날짜는 고르기 전에는 저장하지 않는다.
    if (rows.some((r) => r.options)) return note('날짜를 먼저 골라 주세요.');
    closeDraft();
    const before = copy(state);
    for (const r of rows) { const i = state.records.findIndex((x) => x.id === r.id); if (i < 0) state.records.push(r); else state.records[i] = r; }
    adopt(d.next);
    try { await save(); } catch (e) { Object.assign(state, before); draft = d; drawDraft(); return note('저장하지 못했어요. 휴대폰 저장 공간을 확인해 주세요.'); }
    render();
    show({ reply: `저장했어요.\n${rows.map((r) => '· ' + (r.type === 'insurance' ? r.text : Core.hit(r, today()))).join('\n')}` });
    note('');
    speakIf(byVoice, '저장했어요.');
  }

  // 말한 문장을 사본에서 해석한다. 확인 중에 되물은 것(누구, 언제)에 대한 답이면 저장 전 내용만 고친다.
  function interpret(text, mode) {
    if (draft && draft.next.pending && mode !== 'ask') {
      const work = copy(draft.next), ids = new Set(work.records.map((r) => r.id));
      const out = Core.handle(text, work, new Date());
      if (work.records.every((r) => ids.has(r.id)) && JSON.stringify(work.records) !== JSON.stringify(draft.next.records)) return { work, out, answer: true };
    }
    const work = copy(state);
    return { work, out: Core.handle(text, work, new Date(), { mode }) };
  }
  // 화면에 보여 준 내용과 마지막 인식 결과가 같은지 비교하는 값
  const signature = (a) => JSON.stringify(changed(a.work).map((r) => [r.type, r.subject, r.insured, r.date, r.time, r.text, r.item, r.status, r.coverages]));
  // 새 기록만 있고 날짜·대상·분류를 되물을 것이 없을 때만 바로 등록할 수 있다.
  const clear = (a) => {
    const rows = changed(a.work), old = new Set(state.records.map((r) => r.id));
    return rows.length > 0 && !a.work.pending && !(a.out.choices || []).length && rows.every((r) => !old.has(r.id) && !r.needs && r.type !== 'memo');
  };

  async function submit(text, byVoice, approved, mode) {
    if (!text.trim()) return;
    $('text').value = '';
    if (draft && !draft.next.pending && /^(응|네|넵|예|맞아|맞아요|그래|등록해\s?줘?|저장해\s?줘?)[.!]?$/.test(text.trim())) { drawDraft(); return note('‘등록하기’ 버튼을 눌러 주세요.'); }
    const a = interpret(text, mode);
    // 듣는 중에 누른 '등록하기': 그때 보여 준 내용과 똑같고 분명할 때만 저장한다.
    if (approved && clear(a) && signature(a) === approved) { draft = { next: a.work, out: a.out }; return commit(byVoice); }
    if (a.answer) { draft = { next: a.work, out: a.out }; return drawDraft(); }
    // 새로 적는 말이면 앞의 미확인 내용은 버린다. 질문은 그대로 둔다.
    if (draft && changed(a.work).length) closeDraft();
    await settle(a.work, a.out, byVoice);
    if (draft) drawDraft(); else hidePanel();
    if (approved && draft) note('내용을 한 번 더 확인하고 눌러 주세요.');
  }
  // 적어 두기를 눌렀는데 묻는 말처럼 보이면 저장 전에 어느 쪽인지 고르게 한다.
  $('form').onsubmit = (e) => {
    e.preventDefault();
    const text = $('text').value.trim();
    if (!text) return;
    if (!Core.isQuestion(text)) return submit(text, false, undefined, 'write');
    show({ reply: '물어보시는 건가요, 적어 둘까요?' });
    $('choices').replaceChildren(button('물어보기', () => submit(text, false, undefined, 'ask')), button('그대로 적어 두기', () => { $('answer').hidden = true; submit(text, false, undefined, 'write'); }));
  };
  $('ask').onclick = () => submit($('text').value, false, undefined, 'ask');
  $('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); } };

  // ---------- 음성 입력 (휴대폰 브라우저의 음성인식) ----------
  // 음성은 인식 회사 서버에서 처리될 수 있다. 앱은 소리를 저장하지 않고, 최종 글자만 받는다.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const useKeyboard = (why) => { note(`${why} 아래 칸을 누른 뒤 자판의 마이크로 말하거나 적어 주세요.`); $('form').hidden = false; $('text').focus(); };
  const ERRORS = {
    'not-allowed': '마이크 권한이 꺼져 있어요. 주소창 왼쪽 표시 또는 앱 정보의 권한에서 마이크를 허용해 주세요.',
    'service-not-allowed': '이 휴대폰에서 음성인식이 막혀 있어요.',
    'audio-capture': '마이크를 찾지 못했어요.',
    'no-speech': '아무 말도 못 들었어요. 버튼을 다시 눌러 주세요.',
    network: '인터넷 연결 때문에 말을 알아듣지 못했어요.',
    'language-not-supported': '이 휴대폰은 한국어 음성인식을 지원하지 않아요.',
  };
  const QUIET = 5000; // 마지막 말 뒤에 기다리는 시간
  const MAX_SEGMENTS = 8, MAX_TOTAL = 60000; // 끝없이 다시 듣지 않는다
  let session = null;
  let last = { text: '', at: 0 };
  function micState(on) {
    $('mic').classList.toggle('on', on);
    $('mic').querySelector('b').textContent = on ? '듣고 있어요' : '눌러서 말하기';
    $('cancel').hidden = !on;
  }
  function joined(s) {
    const f = s.final.trim(), i = s.interim.trim();
    if (!f) return i;
    if (!i || f.endsWith(i)) return f;
    return i.startsWith(f) ? i : `${f} ${i}`;
  }
  function addPart(s) {
    const t = joined(s);
    if (!s.final && s.interim.trim()) s.rough = true;
    s.final = s.interim = '';
    if (!t) return;
    const prev = s.parts[s.parts.length - 1];
    if (prev === t || (prev && t.length >= 5 && prev.endsWith(t))) return;
    // 앞 내용을 포함해서 다시 돌려주는 휴대폰도 있다.
    if (prev && t.startsWith(prev)) s.parts[s.parts.length - 1] = t; else s.parts.push(t);
  }
  // 듣는 동안 지금까지의 내용을 미리 보여 주고, '등록하기'는 내용이 있을 때만 켠다.
  function livePreview(s) {
    const text = s.parts.concat(joined(s)).join(' ').trim();
    $('draft').hidden = false;
    $('draftno').hidden = true;
    $('draftchoices').replaceChildren();
    s.shown = '';
    if (!text) {
      $('draftmsg').textContent = '말씀하세요.\n아직 저장하지 않았어요.';
      $('draftlist').replaceChildren();
      return bar(true, '등록하기', true);
    }
    const a = interpret(text), rows = changed(a.work), old = new Set(state.records.map((r) => r.id));
    s.shown = signature(a);
    $('draftmsg').textContent = rows.length ? '다 말했으면 등록하기를 누르세요.\n아직 저장하지 않았어요.' : '질문이면 잠시 뒤 답해 드려요.';
    $('draftlist').replaceChildren(...rows.map((r) => draftRow(r, !old.has(r.id), true)));
    bar(true, rows.length ? '등록하기' : '바로 답 듣기', false);
  }
  const restorePanel = () => (draft ? drawDraft() : hidePanel());
  function finish(s) {
    if (session !== s) return;
    session = null;
    clearTimeout(s.quiet); clearTimeout(s.total);
    micState(false);
    if (s.cancelled) { restorePanel(); return note('말하기를 취소했어요. 적지 않았어요.'); }
    addPart(s);
    const text = s.parts.join(' ').trim();
    if (!text) restorePanel();
    if (!text) return s.error && s.error !== 'aborted' ? useKeyboard(ERRORS[s.error] || '말을 알아듣지 못했어요.') : note('아무 말도 못 들었어요. 버튼을 다시 눌러 주세요.');
    // 같은 결과가 연달아 오면 한 번만 처리한다.
    if (text === last.text && Date.now() - last.at < 4000 && !s.approved) return restorePanel();
    last = { text, at: Date.now() };
    note(`들은 말: ${Core.display(text, state)}${s.error && s.error !== 'aborted' ? '\n(중간에 끊겼어요. 빠진 말이 있으면 다시 말해 주세요.)' : ''}`);
    // 마지막 최종 글자를 받지 못했거나 오류가 있었으면 바로 저장하지 않는다.
    submit(text, true, s.approved && !s.rough && !s.error ? s.approved : (s.approved ? 'recheck' : undefined));
  }
  // 그만 듣기: 지금까지 들은 것으로 처리한다.
  function wrapUp(s) {
    if (session !== s) return;
    s.done = true;
    clearTimeout(s.quiet);
    bar(undefined, null, true);
    note('알아듣는 중이에요…');
    try { s.rec.stop(); } catch (e) {}
    setTimeout(() => finish(s), 2000);
  }
  function segment(s) {
    if (session !== s || s.done) return finish(s);
    const rec = new SR();
    s.rec = rec;
    s.segments++;
    rec.lang = 'ko-KR';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.onresult = (e) => {
      if (session !== s || s.rec !== rec) return;
      let fin = '', interim = '';
      for (const r of Array.from(e.results)) {
        if (r.isFinal) fin += Core.pickAlternative(Array.from(r, (a) => a.transcript), state);
        else interim += r[0].transcript;
      }
      const clean = (x) => x.replace(/[\[\]{}<>*#]/g, '');
      s.final = clean(fin); s.interim = clean(interim); s.heard = Date.now();
      if (s.done) return; // 마무리 중에 늦게 온 글자는 저장 전 비교에만 쓴다.
      note(`듣는 중: ${Core.display(s.parts.concat(joined(s)).join(' '), state)}`);
      livePreview(s);
      clearTimeout(s.quiet);
      s.quiet = setTimeout(() => wrapUp(s), QUIET);
    };
    rec.onerror = (e) => { if (session === s && s.rec === rec && !(e.error === 'no-speech' && s.parts.length)) s.error = e.error || 'unknown'; };
    rec.onend = () => {
      if (session !== s || s.rec !== rec) return;
      addPart(s);
      // 휴대폰이 잠깐 쉰 사이에 스스로 끝내면, 4초 안에서는 다시 이어 듣는다.
      const more = !s.done && !s.error && s.parts.length && s.segments < MAX_SEGMENTS && Date.now() - s.heard < QUIET && Date.now() - s.started < MAX_TOTAL;
      if (!more) return finish(s);
      setTimeout(() => { try { segment(s); } catch (e) { finish(s); } }, 150);
    };
    rec.start();
  }
  function listen() {
    hush();
    if (!SR) return useKeyboard('이 브라우저는 음성인식을 지원하지 않아요.');
    if (navigator.onLine === false) return useKeyboard('인터넷이 끊겨 있어 음성인식을 쓸 수 없어요.');
    const s = { parts: [], final: '', interim: '', error: '', cancelled: false, done: false, segments: 0, started: Date.now(), heard: 0 };
    session = s;
    try { segment(s); } catch (e) { session = null; return useKeyboard('음성인식을 시작하지 못했어요.'); }
    s.total = setTimeout(() => wrapUp(s), MAX_TOTAL);
    micState(true);
    $('answer').hidden = true;
    livePreview(s);
    note('듣고 있어요. 다 말하고 잠시 기다리거나 마이크를 한 번 더 누르세요.');
  }
  $('draftok').onclick = () => {
    const s = session;
    if (!s) return commit();
    if (s.done) return;
    s.approved = s.shown || 'recheck';
    wrapUp(s);
  };
  $('draftno').onclick = () => { closeDraft(); note('취소했어요. 저장하지 않았어요.'); };
  // 다시 말하기: 저장 전 내용만 버리고 새로 듣는다. 이미 저장한 기록은 건드리지 않는다.
  $('draftagain').onclick = () => {
    const s = session;
    closeDraft();
    if (s) { s.cancelled = true; try { s.rec.abort(); } catch (e) {} finish(s); }
    setTimeout(() => { if (!session) $('mic').onclick(); }, s ? 250 : 0);
  };
  $('mic').onclick = () => {
    if (session) return wrapUp(session);
    if (!settings.voiceOk) { $('consent').hidden = false; return; }
    listen();
  };
  $('agree').onclick = () => { settings.voiceOk = true; $('consent').hidden = true; listen(); save(); };
  $('later').onclick = () => { $('consent').hidden = true; useKeyboard('알겠어요.'); };
  $('cancel').onclick = () => { const s = session; if (!s) return; s.cancelled = true; try { s.rec.abort(); } catch (e) {} finish(s); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && session) $('cancel').onclick(); });

  // ---------- 설정·알림 ----------
  for (const id of ['voiceReply', 'momMode', 'notify']) $(id).checked = settings[id];
  for (const id of ['ntime', 'f1', 'f2']) $(id).value = settings[id];
  for (const id of ['voiceReply', 'momMode', 'notify', 'ntime', 'f1', 'f2']) {
    $(id).onchange = async () => {
      settings[id] = $(id).type === 'checkbox' ? $(id).checked : $(id).value;
      if (id === 'notify' && settings.notify) {
        const ok = 'Notification' in window && (await Notification.requestPermission()) === 'granted';
        if (!ok) { settings.notify = $('notify').checked = false; note('알림 권한이 없어 켜지 않았어요.'); }
      }
      await save();
      render();
    };
  }
  const inFocus = (hm) => settings.f1 && settings.f2 && (settings.f1 <= settings.f2 ? hm >= settings.f1 && hm < settings.f2 : hm >= settings.f1 || hm < settings.f2);
  async function tick() {
    const t = today(), hm = new Date().toTimeString().slice(0, 5);
    if (!settings.notify || settings.sent === t || hm < settings.ntime || inFocus(hm) || Notification.permission !== 'granted') return;
    if (!Core.dayList(state.records, t, t).length) return;
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(PUBLIC_MSG, { tag: 'daily', vibrate: [200], icon: 'icon-192.png' });
    settings.sent = t;
    await save();
  }
  setInterval(tick, 60000);

  const brief = () => { const t = today(); const l = Core.dayList(state.records, t, t); return l.length ? `오늘 챙길 것이에요.\n${l.map((r) => '· ' + Core.line(r, t)).join('\n')}` : '오늘은 챙길 것이 없어요.'; };
  if (new URLSearchParams(location.search).has('heard')) $('heard').hidden = false;
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'heard') $('heard').hidden = false; });
  $('heard').onclick = () => { const text = brief(); show({ reply: text }); speakOut(text); $('heard').hidden = true; };

  // ---------- 백업·달력·PDF ----------
  function download(name, type, body) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  $('export').onclick = async () => { settings.backedUp = today(); await save(); storageInfo(); download(`꼬붕_백업_${today()}.json`, 'application/json', JSON.stringify({ app: 'kkobung', version: 1, at: new Date().toISOString(), records: state.records, subjects: state.subjects }, null, 1)); };
  $('import').onchange = async () => {
    const file = $('import').files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const ok = (r) => r && typeof r.id === 'string' && typeof r.text === 'string' && Core.TYPE_NAME[r.type] && typeof r.createdAt === 'string' && Array.isArray(r.history);
      if (data.app !== 'kkobung' || !Array.isArray(data.records) || !data.records.every(ok)) throw new Error('형식');
      const have = new Set(state.records.map((r) => r.id));
      const fresh = data.records.filter((r) => !have.has(r.id));
      state.records.push(...fresh);
      state.records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      state.subjects = [...new Set([...state.subjects, ...(data.subjects || []).filter((s) => typeof s === 'string')])];
      Core.applyAliases(state);
      await save(); render();
      show({ reply: `백업에서 ${fresh.length}건을 되살렸어요. 이미 있는 기록은 그대로 두었어요.` });
    } catch (e) { show({ reply: '꼬붕이 백업 파일이 아니에요. 아무것도 바꾸지 않았어요.' }); }
    $('import').value = '';
  };
  $('ics').onclick = () => {
    const list = state.records.filter((r) => r.type === 'schedule' && r.status === 'open' && r.date && r.time && r.date >= today());
    if (!list.length) return show({ reply: '달력으로 보낼 시간 약속이 없어요.' });
    const stamp = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const ev = list.map((r) => ['BEGIN:VEVENT', `UID:${r.id}@kkobung`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(new Date(`${r.date}T${r.time}:00+09:00`))}`, 'DURATION:PT1H', `SUMMARY:${PUBLIC_MSG}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${PUBLIC_MSG}`, 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT'].join('\r\n'));
    download('꼬붕_예약.ics', 'text/calendar', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//kkobung//KR', ...ev, 'END:VCALENDAR'].join('\r\n'));
  };
  function buildPrint(who, month) {
    const when = (r) => r.date || Core.kstToday(new Date(r.createdAt));
    const rows = who === '전체'
      ? state.records.filter((r) => r.status !== 'cancelled' && r.type !== 'shopping' && r.type !== 'insurance' && when(r).startsWith(month)).sort((a, b) => (when(a) + (a.time || '')).localeCompare(when(b) + (b.time || '')))
      : Core.monthRecords(state.records, who, month);
    const el = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
    const table = el('table');
    const head = el('tr'); ['날짜', '시간', '대상', '구분', '내용'].forEach((h) => head.append(el('th', h))); table.append(head);
    rows.forEach((r) => { const tr = el('tr'); [Core.label(when(r)) + (r.date ? '' : ' (적은 날)'), Core.timeLabel(r.time), Core.mask(r.subject || '', state.aliases), Core.category(r), Core.mask(r.text, state.aliases) + (r.status === 'done' ? ' (완료)' : '')].forEach((v) => tr.append(el('td', v))); table.append(tr); });
    $('print').replaceChildren(el('h2', `${month} ${who} 기록 (${rows.length}건)`), table);
    return rows.length;
  }
  $('pdfmonth').value = today().slice(0, 7);
  const printMonth = (who, month) => { if (!buildPrint(who, month)) return show({ reply: '그 달에는 기록이 없어요.' }); window.print(); };
  $('pdf').onclick = () => printMonth($('pdfwho').value, $('pdfmonth').value);

  // ---------- 설치·저장 공간 ----------
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('install').hidden = false; });
  $('install').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('install').hidden = true; };
  async function storageInfo() {
    const lines = [];
    if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); lines.push(`저장 공간 사용: ${(e.usage / 1048576).toFixed(1)}MB / 사용 가능 약 ${Math.round(e.quota / 1048576)}MB`); }
    if (navigator.storage && navigator.storage.persisted) lines.push((await navigator.storage.persisted()) ? '자동 삭제 보호: 켜짐' : '자동 삭제 보호: 꺼짐 (홈 화면에 설치하고 자주 쓰면 켜질 수 있어요)');
    lines.push(`마지막 백업: ${settings.backedUp ? Core.label(settings.backedUp) : '아직 없음'}`);
    $('storage').textContent = lines.join(' · ');
  }
  storageInfo();

  // ---------- 별칭·설정 파일 (실명은 이 휴대폰에만 저장) ----------
  const aliasLines = () => state.aliases.map((a) => `${a.names.join('/')}=${a.alias}`).join('\n');
  const aliasCount = () => { $('aliascount').textContent = `등록된 별칭 ${state.aliases.length}개`; };
  aliasCount();
  async function useAliases(aliases, fixes) {
    const old = state.aliases;
    state.aliases = aliases;
    state.fixes = fixes;
    const changed = Core.applyAliases(state, old);
    state.pending = null;
    state.context = null;
    known();
    await save(); render(); aliasCount();
    return changed;
  }
  $('aliasopen').onclick = () => { $('aliasbox').hidden = false; $('aliases').value = aliasLines(); $('fixes').value = state.fixes.map((f) => `${f.from}=${f.to}`).join('\n'); };
  $('aliasclose').onclick = () => { $('aliases').value = ''; $('fixes').value = ''; $('aliasbox').hidden = true; };
  $('aliassave').onclick = async () => {
    const { list, bad } = Core.parseAliases($('aliases').value);
    const fx = Core.parseFixes($('fixes').value);
    if (bad.length || fx.bad.length) return show({ reply: `형식이 맞지 않는 줄이 ${bad.length + fx.bad.length}개 있어 저장하지 않았어요. ‘이름=별칭’으로 적어 주세요.` });
    const changed = await useAliases(list, fx.list);
    $('aliasclose').onclick();
    show({ reply: `별칭 ${list.length}개를 저장했어요.${changed ? ` 기존 기록 ${changed}건도 별칭으로 바꿨어요.` : ''}` });
  };

  const SETTING_KEYS = Core.SETTING_KEYS;
  let incoming = null;
  const closePreview = () => { incoming = null; $('setpreview').hidden = true; $('setlist').replaceChildren(); $('setimport').value = ''; };
  async function applySettings({ aliases, fixes, settings: chosen }) {
    Object.assign(settings, chosen);
    for (const [k, type] of Object.entries(SETTING_KEYS)) { if (type === 'boolean') $(k).checked = settings[k]; else $(k).value = settings[k]; }
    const merged = state.fixes.filter((f) => !fixes.some((g) => g.from === f.from)).concat(fixes);
    closeDraft();
    return useAliases(Core.mergeAliases(state.aliases, aliases), merged);
  }
  $('setimport').onchange = async () => {
    const file = $('setimport').files[0];
    if (!file) return;
    try {
      incoming = Core.readSettings(JSON.parse(await file.text()));
      const { aliases, fixes, settings: chosen } = incoming;
      const rows = aliases.map((a) => `${a.names.join(', ')} → ${a.alias}`);
      if (fixes.length) rows.push(`말 바꿈 ${fixes.length}개`);
      if ('voiceReply' in chosen) rows.push(`음성 답변 ${chosen.voiceReply ? '켜기' : '끄기'}`);
      if ('momMode' in chosen) rows.push(`엄마 화면 모드 ${chosen.momMode ? '켜기' : '끄기'}`);
      rows.push(`기존 기록 ${state.records.length}건은 지우지 않고, 적힌 이름만 별칭으로 바꿔요 (보험 제외).`);
      $('setlist').replaceChildren(...rows.map((r) => el('li', r)));
      $('setpreview').hidden = false;
    } catch (e) { closePreview(); show({ reply: '꼬붕이 설정 파일이 아니에요. 아무것도 바꾸지 않았어요.' }); }
  };
  $('setcancel').onclick = closePreview;
  $('setapply').onclick = async () => {
    if (!incoming) return;
    const n = await applySettings(incoming);
    closePreview();
    show({ reply: `설정을 적용했어요. 별칭 ${state.aliases.length}개.${n ? ` 기존 기록 ${n}건의 이름을 별칭으로 바꿨어요.` : ''}` });
  };
  const exported = () => {
    const chosen = {};
    for (const k of Object.keys(SETTING_KEYS)) chosen[k] = settings[k];
    return { app: 'kkobung-settings', version: 1, aliases: state.aliases, fixes: state.fixes, settings: chosen };
  };
  $('linkmake').onclick = async () => {
    if (!state.aliases.length) return show({ reply: '먼저 별칭을 등록하거나 설정 파일을 가져와 주세요.' });
    $('linktext').value = await Core.makeLink(location.origin + location.pathname, exported());
    $('linkbox').hidden = false;
  };
  $('linkcopy').onclick = async () => { try { await navigator.clipboard.writeText($('linktext').value); show({ reply: '링크를 복사했어요. 엄마에게만 보내 주세요.' }); } catch (e) { $('linktext').select(); show({ reply: '길게 눌러 직접 복사해 주세요.' }); } };
  $('linkclose').onclick = () => { $('linktext').value = ''; $('linkbox').hidden = true; };

  // 엄마 휴대폰: 링크로 열면 한 번만 누르면 적용된다.
  let fromLink = null;
  const setupClose = () => { fromLink = null; $('setup').hidden = true; };
  async function openSetup(hash) {
    if (!hash) return;
    if (view !== 'home') { history.replaceState({ view: 'home' }, '', location.pathname); open('home'); }
    $('setup').hidden = false;
    $('setupok').hidden = false; $('setupok').textContent = '적용하기'; $('setupno').hidden = false;
    $('setupok').onclick = applyLink;
    if (inApp) {
      $('setupmsg').textContent = '카카오톡 안에서는 저장이 따로 돼요.\nChrome에서 열어 주세요.';
      $('setupok').textContent = 'Chrome에서 열기';
      $('setupok').onclick = () => { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.origin + location.pathname + hash); };
      return;
    }
    try {
      fromLink = await Core.readLink(hash);
      const mine = new Map(state.aliases.flatMap((a) => a.names.map((n) => [n, a.alias])));
      const already = fromLink.aliases.every((a) => a.names.every((n) => mine.get(n) === a.alias));
      $('setupmsg').textContent = `가족이 보낸 설정이에요.\n${already ? `이미 적용돼 있어요. 지금 별칭 ${state.aliases.length}명.` : `별칭 ${fromLink.aliases.length}명을 알아들을 수 있게 해요. 지금은 ${state.aliases.length}명.`}\n적어 둔 것은 지우지 않아요.`;
    } catch (e) { $('setupmsg').textContent = '설정 링크가 잘렸거나 맞지 않아요. 가족에게 다시 보내 달라고 해 주세요.'; $('setupok').hidden = true; }
  }
  async function applyLink() {
    if (!fromLink) return;
    const data = fromLink;
    fromLink = null;
    try { await applySettings(data); } catch (e) { $('setupmsg').textContent = '저장하지 못했어요. 휴대폰 저장 공간을 확인해 주세요.'; return; }
    $('setupmsg').textContent = `별칭 ${state.aliases.length}명 적용 완료!\n이제 마이크를 누르고 말씀하세요.`;
    $('setupok').textContent = '확인';
    $('setupok').onclick = setupClose;
    $('setupno').hidden = true;
  }
  $('linkopen').onclick = () => {
    const m = $('linkpaste').value.match(/#setup=1\.[\w-]+\.[\w-]+/);
    if (!m) return show({ reply: '설정 링크가 아니에요. 링크 전체를 붙여넣어 주세요.' });
    $('linkpaste').value = '';
    openSetup(m[0]);
  };
  // 설치한 앱이 링크를 받아 열리는 휴대폰
  if (window.launchQueue) window.launchQueue.setConsumer((params) => {
    const url = params && params.targetURL;
    const i = url ? url.indexOf('#setup=') : -1;
    if (i >= 0 && !fromLink) openSetup(url.slice(i));
  });
  $('setupno').onclick = setupClose;
  addEventListener('hashchange', () => { if (!location.hash.startsWith('#setup=')) return; const h = location.hash; if (!inApp) history.replaceState(history.state, '', location.pathname + location.search); openSetup(h); });

  $('setexport').onclick = () => download(`꼬붕_설정_개인용_${today()}.json`, 'application/json', JSON.stringify(exported(), null, 1));

  $('ntest').onclick = async () => {
    if (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted') return show({ reply: '알림 권한이 없어요.' });
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(PUBLIC_MSG, { tag: 'test', vibrate: [200], icon: 'icon-192.png' });
    show({ reply: '시험 알림을 보냈어요. 알림창과 잠금화면을 확인해 주세요.' });
  };
  if (navigator.serviceWorker) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) $('update').hidden = false; });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); })).catch(() => note('오프라인 준비를 하지 못했어요.'));
  }
  $('update').onclick = () => location.reload();

  history.replaceState({ view: 'home' }, '', inApp && setupHash ? location.href : location.pathname + location.search);
  render();
  openSetup(setupHash);
  setupHash = '';
  // 가족이 기록을 고치는 중에는 화면을 다시 그리지 않는다(입력하던 것이 사라지지 않게).
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (view !== 'family' && !document.querySelector('.edit, .confirm')) render(); tick(); } });
  document.body.dataset.ready = '1';
})().catch(() => { document.getElementById('micnote').textContent = '저장소를 열지 못했어요. 일반(비공개 아님) 창에서 열어 주세요.'; });
