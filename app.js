'use strict';
(async function () {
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

  const state = { records: await get('records', (s) => s.getAll()), subjects: [], pending: null, aliases: [] };
  const settings = Object.assign({ speak: false, notify: false, ntime: '09:00', f1: '', f2: '', sent: '' }, await get('meta', (s) => s.get('settings')));
  const meta = await get('meta', (s) => s.get('state'));
  if (meta) Object.assign(state, meta);
  state.aliases = (await get('meta', (s) => s.get('aliases'))) || [];
  const known = () => state.aliases.forEach((a) => { if (!state.subjects.includes(a.alias)) state.subjects.push(a.alias); });
  known();
  state.records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  async function save() {
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    state.records.forEach((r) => tx.objectStore('records').put(r));
    tx.objectStore('meta').put({ subjects: state.subjects, pending: state.pending }, 'state');
    tx.objectStore('meta').put(settings, 'settings');
    tx.objectStore('meta').put(state.aliases, 'aliases');
    await done(tx);
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- 화면 ----------
  const today = () => Core.kstToday(new Date());
  function item(text, buttons) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = text;
    li.append(span);
    (buttons || []).forEach(([label, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = fn; li.append(b); });
    return li;
  }
  const fill = (id, items, empty) => $(id).replaceChildren(...(items.length ? items : empty ? [item(empty)] : []));
  const run = async (op) => { show(Core.applyOp(state, Object.assign({}, op), new Date())); state.pending = null; await save(); render(); };

  function render() {
    const t = today();
    $('today').textContent = Core.label(t);
    fill('list', Core.dayList(state.records, t, t).map((r) => item(Core.line(r, t), [['완료', () => run({ kind: 'done', id: r.id })]])), '챙길 것이 없어요.');
    fill('shop', state.records.filter((r) => r.type === 'shopping' && r.status === 'open').map((r) => item(r.item, [['샀어', () => run({ kind: 'done', id: r.id })]])), '비어 있어요.');
    const old = Core.overdue(state.records, t);
    $('over').hidden = !old.length;
    fill('overlist', old.map((r) => item(Core.line(r, t), [['계속', () => run({ kind: 'keep', id: r.id })], ['나중', () => run({ kind: 'later', id: r.id })], ['취소', () => run({ kind: 'cancel', id: r.id })], ['완료', () => run({ kind: 'done', id: r.id })]])));
    fill('all', state.records.slice().reverse().slice(0, 200).map((r) => item(`${Core.TYPE_NAME[r.type]} · ${Core.line(r, t)}${r.subject ? ' [' + r.subject + ']' : ''}${r.history.length ? ` · 수정 ${r.history.length}회` : ''}`)), '아직 없어요.');
    const who = $('pdfwho').value;
    $('pdfwho').replaceChildren(...['전체', ...state.subjects].map((s) => new Option(s, s)));
    if (who) $('pdfwho').value = who;
  }

  // ---------- 답과 소리 ----------
  function speakOut(text) {
    if (!window.speechSynthesis) return note('이 휴대폰은 읽어 주기를 지원하지 않아요.');
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith('ko') && v.localService);
    if (!voice) return note('휴대폰 안의 한국어 목소리가 없어 읽지 않았어요.');
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = 'ko-KR'; u.rate = 0.95;
    speechSynthesis.speak(u);
  }
  function show(out) {
    $('answer').hidden = false;
    $('reply').textContent = out.reply;
    $('choices').replaceChildren(...(out.choices || []).map((c) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c.label; b.onclick = () => run(c.op); return b; }));
  }
  const note = (t) => { $('micnote').textContent = t; };
  $('read').onclick = () => speakOut($('reply').textContent);

  async function submit(text, byVoice) {
    if (!text.trim()) return;
    const out = Core.handle(text, state, new Date());
    show(out);
    try { await save(); $('text').value = ''; } catch (e) { show({ reply: '저장하지 못했어요. 휴대폰 저장 공간을 확인해 주세요.' }); return; }
    render();
    if (byVoice && settings.speak) speakOut(out.reply);
  }
  $('form').onsubmit = (e) => { e.preventDefault(); submit($('text').value, false); };
  $('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); } };

  // ---------- 음성 입력: 기기 안 인식만 사용. 서버로 보내는 인식은 켜지 않는다. ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const local = { langs: ['ko-KR'], processLocally: true };
  const useKeyboard = () => { note('이 휴대폰에서는 아래 칸을 누른 뒤, 자판의 마이크를 눌러 말해 주세요.'); $('text').focus(); };
  let rec = null;
  $('mic').onclick = async () => {
    if (rec) return rec.stop();
    if (!SR || !SR.available) return useKeyboard();
    try {
      let status = await SR.available(local);
      if (status === 'downloadable' || status === 'downloading') {
        note('기기 안 한국어 음성인식을 준비하고 있어요…');
        if (await SR.install(local)) status = await SR.available(local);
      }
      if (status !== 'available') return useKeyboard();
      rec = new SR();
      rec.lang = 'ko-KR'; rec.processLocally = true;
      if (rec.processLocally !== true) { rec = null; return useKeyboard(); }
      rec.onresult = (e) => submit(e.results[0][0].transcript, true);
      rec.onerror = () => useKeyboard();
      rec.onend = () => { rec = null; $('mic').classList.remove('on'); };
      rec.start();
      $('mic').classList.add('on');
      note('듣고 있어요. 말씀하세요.');
    } catch (e) { rec = null; useKeyboard(); }
  };

  // ---------- 설정·알림 ----------
  for (const id of ['speak', 'notify']) $(id).checked = settings[id];
  for (const id of ['ntime', 'f1', 'f2']) $(id).value = settings[id];
  for (const id of ['speak', 'notify', 'ntime', 'f1', 'f2']) {
    $(id).onchange = async () => {
      settings[id] = $(id).type === 'checkbox' ? $(id).checked : $(id).value;
      if (id === 'notify' && settings.notify) {
        const ok = 'Notification' in window && (await Notification.requestPermission()) === 'granted';
        if (!ok) { settings.notify = $('notify').checked = false; note('알림 권한이 없어 켜지 않았어요.'); }
      }
      await save();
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
    const rows = state.records.filter((r) => r.status !== 'cancelled' && r.date && r.date.startsWith(month) && (who === '전체' || r.subject === who) && r.type !== 'shopping')
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const el = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
    const table = el('table');
    const head = el('tr'); ['날짜', '시간', '대상', '구분', '내용'].forEach((h) => head.append(el('th', h))); table.append(head);
    rows.forEach((r) => { const tr = el('tr'); [Core.label(r.date), Core.timeLabel(r.time), r.subject || '', Core.TYPE_NAME[r.type], r.text + (r.status === 'done' ? ' (완료)' : '')].forEach((v) => tr.append(el('td', v))); table.append(tr); });
    $('print').replaceChildren(el('h2', `${month} ${who} 기록 (${rows.length}건)`), table);
    return rows.length;
  }
  $('pdfmonth').value = today().slice(0, 7);
  $('pdf').onclick = () => { if (!buildPrint($('pdfwho').value, $('pdfmonth').value)) return show({ reply: '그 달에는 기록이 없어요.' }); window.print(); };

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

  // ---------- 별칭 (실명은 이 휴대폰에만 저장) ----------
  const aliasLines = () => state.aliases.map((a) => `${a.names.join('/')}=${a.alias}`).join('\n');
  const aliasCount = () => { $('aliascount').textContent = `등록된 별칭 ${state.aliases.length}개`; };
  aliasCount();
  $('aliasopen').onclick = () => { $('aliasbox').hidden = false; $('aliases').value = aliasLines(); };
  $('aliasclose').onclick = () => { $('aliases').value = ''; $('aliasbox').hidden = true; };
  $('aliassave').onclick = async () => {
    const { list, bad } = Core.parseAliases($('aliases').value);
    if (bad.length) return show({ reply: `형식이 맞지 않는 줄이 ${bad.length}개 있어 저장하지 않았어요. ‘이름=별칭’으로 적어 주세요.` });
    const old = state.aliases;
    state.aliases = list;
    const changed = Core.applyAliases(state, old);
    state.pending = null;
    known();
    await save(); render(); aliasCount(); $('aliasclose').onclick();
    show({ reply: `별칭 ${list.length}개를 저장했어요.${changed ? ` 기존 기록 ${changed}건도 별칭으로 바꿨어요.` : ''}` });
  };

  $('ntest').onclick = async () => {
    if (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted') return show({ reply: '알림 권한이 없어요.' });
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(PUBLIC_MSG, { tag: 'test', vibrate: [200], icon: 'icon-192.png' });
    show({ reply: '시험 알림을 보냈어요. 알림창과 잠금화면을 확인해 주세요.' });
  };
  if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => note('오프라인 준비를 하지 못했어요.'));

  render();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); tick(); } });
  document.body.dataset.ready = '1';
})().catch(() => { document.getElementById('micnote').textContent = '저장소를 열지 못했어요. 일반(비공개 아님) 창에서 열어 주세요.'; });
