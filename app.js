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
  const settings = Object.assign({ voiceReply: true, voiceOk: false, notify: false, ntime: '09:00', f1: '', f2: '', sent: '' }, await get('meta', (s) => s.get('settings')));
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
    const u = new SpeechSynthesisUtterance(text.replace(/·/g, ' '));
    if (voice) u.voice = voice;
    u.lang = 'ko-KR'; u.rate = 0.95;
    synth.speak(u);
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
    // 소리 답은 말로 시작한 때에만. 집중 시간에는 화면으로만 답한다.
    if (byVoice && settings.voiceReply && !inFocus(new Date().toTimeString().slice(0, 5))) speakOut(out.reply);
  }
  $('form').onsubmit = (e) => { e.preventDefault(); submit($('text').value, false); };
  $('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); } };

  // ---------- 음성 입력 (휴대폰 브라우저의 음성인식) ----------
  // 음성은 인식 회사 서버에서 처리될 수 있다. 앱은 소리를 저장하지 않고, 최종 글자만 받는다.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const useKeyboard = (why) => { note(`${why} 아래 칸을 누른 뒤 자판의 마이크로 말하거나 적어 주세요.`); $('text').focus(); };
  const ERRORS = {
    'not-allowed': '마이크 권한이 꺼져 있어요. 주소창 왼쪽 표시 또는 앱 정보의 권한에서 마이크를 허용해 주세요.',
    'service-not-allowed': '이 휴대폰에서 음성인식이 막혀 있어요.',
    'audio-capture': '마이크를 찾지 못했어요.',
    'no-speech': '아무 말도 못 들었어요. 버튼을 다시 눌러 주세요.',
    network: '인터넷 연결 때문에 말을 알아듣지 못했어요.',
    'language-not-supported': '이 휴대폰은 한국어 음성인식을 지원하지 않아요.',
  };
  let session = null;
  let last = { text: '', at: 0 };
  function micState(on) {
    $('mic').classList.toggle('on', on);
    $('mic').querySelector('b').textContent = on ? '듣고 있어요' : '눌러서 말하기';
    $('cancel').hidden = !on;
  }
  function finish(s) {
    if (session !== s) return;
    session = null;
    clearTimeout(s.timer);
    micState(false);
    if (s.cancelled) return note('말하기를 취소했어요. 적지 않았어요.');
    if (s.error && !s.final) return useKeyboard(ERRORS[s.error] || '말을 알아듣지 못했어요.');
    const text = s.final.trim();
    if (!text) return note('아무 말도 못 들었어요. 버튼을 다시 눌러 주세요.');
    // 같은 결과가 연달아 오면 한 번만 적는다.
    if (text === last.text && Date.now() - last.at < 4000) return;
    last = { text, at: Date.now() };
    note(`들은 말: ${Core.mask(text, state.aliases)}`);
    submit(text, true);
  }
  function listen() {
    hush();
    if (!SR) return useKeyboard('이 브라우저는 음성인식을 지원하지 않아요.');
    if (navigator.onLine === false) return useKeyboard('인터넷이 끊겨 있어 음성인식을 쓸 수 없어요.');
    const s = { final: '', error: '', cancelled: false };
    try {
      s.rec = new SR();
      s.rec.lang = 'ko-KR';
      s.rec.continuous = false;
      s.rec.interimResults = true;
      s.rec.maxAlternatives = 1;
      s.rec.onresult = (e) => {
        if (session !== s) return;
        let fin = '', interim = '';
        for (const r of Array.from(e.results)) (r.isFinal ? (fin += r[0].transcript) : (interim += r[0].transcript));
        if (fin) s.final = fin;
        note(Core.mask(fin || interim, state.aliases));
      };
      s.rec.onerror = (e) => { s.error = e.error || 'unknown'; finish(s); };
      s.rec.onend = () => finish(s);
      session = s;
      s.rec.start();
    } catch (e) { session = null; return useKeyboard('음성인식을 시작하지 못했어요.'); }
    s.timer = setTimeout(() => { if (session !== s) return; try { s.rec.stop(); } catch (e) {} setTimeout(() => finish(s), 2000); }, 20000);
    micState(true);
    note('말씀하세요. 처음이면 마이크 허용을 눌러 주세요.');
  }
  $('mic').onclick = () => {
    if (session) { try { session.rec.stop(); } catch (e) {} return; }
    if (!settings.voiceOk) { $('consent').hidden = false; return; }
    listen();
  };
  $('agree').onclick = () => { settings.voiceOk = true; $('consent').hidden = true; listen(); save(); };
  $('later').onclick = () => { $('consent').hidden = true; useKeyboard('알겠어요.'); };
  $('cancel').onclick = () => { const s = session; if (!s) return; s.cancelled = true; try { s.rec.abort(); } catch (e) {} finish(s); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && session) $('cancel').onclick(); });

  // ---------- 설정·알림 ----------
  for (const id of ['voiceReply', 'notify']) $(id).checked = settings[id];
  for (const id of ['ntime', 'f1', 'f2']) $(id).value = settings[id];
  for (const id of ['voiceReply', 'notify', 'ntime', 'f1', 'f2']) {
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
  if (navigator.serviceWorker) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) $('update').hidden = false; });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); })).catch(() => note('오프라인 준비를 하지 못했어요.'));
  }
  $('update').onclick = () => location.reload();

  render();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); tick(); } });
  document.body.dataset.ready = '1';
})().catch(() => { document.getElementById('micnote').textContent = '저장소를 열지 못했어요. 일반(비공개 아님) 창에서 열어 주세요.'; });
