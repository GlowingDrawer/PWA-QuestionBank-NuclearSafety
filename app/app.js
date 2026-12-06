(() => {
  'use strict';

  const STORE_KEY = 'nuclear_qbank_v1';
  const APP_VERSION = '1.6.0';
  const LETTERS = ['A', 'B', 'C', 'D', 'E'];
  const TRACK_LABELS = { common: '必考', engineering: '核工程', technology: '核技术' };
  const TYPE_LABELS = { single: '单选题', multi: '多选题', case: '案例分析', short: '问答题' };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const appEl = $('#app');
  const titleEl = $('#title');
  const backBtn = $('#backBtn');
  const timerEl = $('#timer');
  const modalEl = $('#modal');
  const toastEl = $('#toast');
  const tabbarEl = $('#tabbar');

  // ---------- state ----------
    const defaultState = () => ({
    track: 'engineering',
    history: {},
    wrong: [],
    wrongEntries: {},          // { [qid]: { wrong, streak, mastered, first } }
    fav: [],
    notes: {},
    exams: [],
    records: [],               // 统一历史记录（练习 + 考试，含逐题快照）
    progress: {},
    prefs: {
      fontSize: 16,
      autoNext: false,
      showSource: true,
      explainCollapsed: false,   // 解析默认收起（全局记忆，规格 §8.1）
      examAutoSubmit: false,     // 到时自动交卷（规格 §10.2：默认关）
    },
  });

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        prefs: { ...base.prefs, ...(parsed.prefs || {}) },
        history: parsed.history || {},
        wrong: Array.isArray(parsed.wrong) ? parsed.wrong : [],
        wrongEntries: parsed.wrongEntries && typeof parsed.wrongEntries === 'object' ? parsed.wrongEntries : {},
        fav: Array.isArray(parsed.fav) ? parsed.fav : [],
        notes: parsed.notes || {},
        exams: Array.isArray(parsed.exams) ? parsed.exams : [],
        records: Array.isArray(parsed.records) ? parsed.records : [],
        progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
      };
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      toast('本地存储空间不足，进度未能保存');
    }
  }

  function applyPrefs() {
    document.documentElement.style.fontSize = (state.prefs.fontSize || 16) + 'px';
  }

  // ---------- bank loading ----------
  let bankIndex = null;
  const banks = {};
  const inflight = {};
  let allLoaded = false;

  async function loadIndex() {
    if (bankIndex) return bankIndex;
    if (window.__BANK__) {
      bankIndex = window.__BANK__.index;
      Object.assign(banks, window.__BANK__.banks);
      allLoaded = true;
      return bankIndex;
    }
    const res = await fetch('data/index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('无法加载题库索引');
    bankIndex = await res.json();
    return bankIndex;
  }

  async function loadSubject(id) {
    if (banks[id]) return banks[id];
    if (!inflight[id]) {
      inflight[id] = (async () => {
        await loadIndex();
        const meta = bankIndex.subjects.find(s => s.id === id);
        if (!meta) throw new Error('未知科目: ' + id);
        const res = await fetch(meta.file, { cache: 'no-cache' });
        if (!res.ok) throw new Error('无法加载科目题库');
        banks[id] = await res.json();
        return banks[id];
      })().finally(() => { delete inflight[id]; });
    }
    return inflight[id];
  }

  async function loadAllSubjects() {
    await loadIndex();
    if (allLoaded) return;
    await Promise.all(bankIndex.subjects.map(s => loadSubject(s.id)));
    allLoaded = true;
  }

  function allQuestions() {
    const out = [];
    for (const s of (bankIndex?.subjects || [])) {
      const b = banks[s.id];
      if (!b) continue;
      for (const q of b.questions) out.push({ ...q, subject: s.id, subjectName: s.name });
    }
    return out;
  }

  function findQuestion(qid) {
    for (const s of (bankIndex?.subjects || [])) {
      const b = banks[s.id];
      if (!b) continue;
      const q = b.questions.find(x => x.id === qid);
      if (q) return { ...q, subject: s.id, subjectName: s.name };
    }
    return null;
  }

  function matchesTrack(item) {
    if (state.track === 'all') return true;
    const t = item.track || 'common';
    return t === 'common' || t === state.track;
  }

  // ---------- utils ----------
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2200);
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function fmtDate(ts) {
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ---------- 错题掌握机制（规格 §11）----------
  // 错题条目：{ wrong: 错次, streak: 连续答对, mastered: 已掌握, first: 首错时间 }
  // 答错：错次+1、连对清零、取消掌握；答对：连对+1，连续 2 次自动掌握。
  function wrongEntry(qid) {
    return state.wrongEntries[qid] || null;
  }
  function isWrongActive(qid) {
    const e = wrongEntry(qid);
    return !!e && !e.mastered;
  }
  function recordWrongHit(qid) {
    const e = state.wrongEntries[qid] || { wrong: 0, streak: 0, mastered: false, first: Date.now() };
    e.wrong++;
    e.streak = 0;
    e.mastered = false;
    state.wrongEntries[qid] = e;
    if (!state.wrong.includes(qid)) state.wrong.unshift(qid);
  }
  function recordWrongRight(qid) {
    const e = state.wrongEntries[qid];
    if (!e) return;
    e.streak = (e.streak || 0) + 1;
    if (e.streak >= 2) e.mastered = true;
  }

  function recordResult(qid, ok, lastAns) {
    const prev = state.history[qid] || { ok: false, count: 0, wrong: 0 };
    state.history[qid] = {
      ok,
      count: prev.count + 1,
      wrong: prev.wrong + (ok ? 0 : 1),
      lastAns,
      ts: Date.now(),
    };
    if (!ok) {
      recordWrongHit(qid);
    } else {
      recordWrongRight(qid);
    }
    saveState();
  }

  // ---------- 历史记录（规格 §12）----------
  // 同一（范围 + 模式）只保留最新一条；上限 200 条；≤5 题的短记录在历史页隐藏。
  const HISTORY_MAX = 200;
  function scopeKeyOf(r) {
    const s = r.scope ? `${r.scope.kind}:${r.scope.id}` : `s:${r.subject || ''}`;
    return `${s}|${r.mode}`;
  }
  function addHistoryRecord(rec) {
    state.records = Array.isArray(state.records) ? state.records : [];
    const key = scopeKeyOf(rec);
    const kept = state.records.filter(r => scopeKeyOf(r) !== key);
    kept.unshift({ id: 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), ts: Date.now(), ...rec });
    state.records = kept.slice(0, HISTORY_MAX);
    saveState();
  }
  function visibleRecords() {
    return (state.records || []).filter(r => (r.count || 0) > 5);
  }
  // 练习退出时落一条历史（不写进度，只记录本次会话）
  function recordPracticeHistory() {
    const s = session;
    if (!s || s.mode !== 'practice' || s.memorize || s.finished) return;
    const answered = s.questions.filter(q => s.submitted[q.id]);
    if (!answered.length) return;
    let correct = 0;
    answered.forEach(q => {
      if (q.type === 'case') { if (gradeCaseQuestion(q, s.answers[q.id], s.caseChecks).ok) correct++; }
      else if (isCorrect(q, s.answers[q.id]) && !s.viewed[q.id]) correct++;
    });
    addHistoryRecord({
      mode: 'practice',
      subject: s.subject, subjectName: s.subjectName, scope: s.scope, title: s.title, track: state.track,
      correct, answered: answered.length, count: s.questions.length,
      durationSec: Math.round((Date.now() - s.startedAt) / 1000),
      snapshot: s.questions.map(q => ({ qid: q.id, ans: s.answers[q.id] || null, checks: q.type === 'case' ? s.caseChecks : null })),
    });
  }

  function toggleFav(qid) {
    if (state.fav.includes(qid)) {
      state.fav = state.fav.filter(id => id !== qid);
      toast('已取消收藏');
    } else {
      state.fav.unshift(qid);
      toast('已加入收藏夹');
    }
    saveState();
  }

  // ---------- active quiz session ----------
  let session = null;
  let examInterval = null;
  let lastResult = null;

  // ---------- session persistence (refresh / process restart resume) ----------
  const SESSION_KEY = 'nuclear_qbank_session_v1';
  let pendingRestore = null;
  let sessionSaveTimer = null;

  // ---------- 做题记忆：每个范围（科目 / 章）记住上次练到哪 ----------
  // 存题目 id 而非下标，题库更新后题序变化也不会错位。
  function progressKey(scope) {
    return scope.kind === 'subject' ? `s:${scope.id}` : `c:${scope.id}`;
  }

  function rememberProgress(scope, questions, idx) {
    const q = questions[idx];
    if (!q) return;
    state.progress = state.progress || {};
    state.progress[progressKey(scope)] = { qid: q.id, ts: Date.now() };
    saveState();
  }

  // 返回 { idx, done }：上次停在哪一题；全部做完过则 idx 为 -1
  function recallProgress(scope, questions) {
    const rec = state.progress && state.progress[progressKey(scope)];
    if (!rec) return { idx: 0, done: false };
    const i = questions.findIndex(q => q.id === rec.qid);
    if (i >= 0) return { idx: i, done: false };
    // 记住的题已不在列表里：顺延到第一道未做的题
    const firstUndone = questions.findIndex(q => !state.history[q.id]);
    return { idx: firstUndone, done: firstUndone < 0 };
  }

  function clearProgress(scope) {
    if (!state.progress) return;
    delete state.progress[progressKey(scope)];
    saveState();
  }

  function subjectOf(qid) {
    for (const s of (bankIndex?.subjects || [])) {
      if (banks[s.id]?.questions.some(q => q.id === qid)) return s.id;
    }
    return '';
  }

  function saveSessionSoon() {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = setTimeout(flushSession, 250);
  }

  function flushSession() {
    clearTimeout(sessionSaveTimer);
    try {
      if (!session || session.mode === 'review') { localStorage.removeItem(SESSION_KEY); return; }
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        v: 1,
        title: session.title, mode: session.mode, subject: session.subject,
        subjectName: session.subjectName, fromWrong: session.fromWrong,
        scope: session.scope, memorize: session.memorize,
        qrefs: session.questions.map(q => [q.subject || subjectOf(q.id) || session.subject, q.id]),
        idx: session.idx, answers: session.answers, submitted: session.submitted,
        caseRevealed: session.caseRevealed, caseChecks: session.caseChecks,
        flagged: session.flagged, viewed: session.viewed,
        scenarioCollapsed: session.scenarioCollapsed,
        startedAt: session.startedAt, durationSec: session.durationSec, endAt: session.endAt,
        finished: session.finished, backHash: session.backHash,
      }));
    } catch { /* 存储不足时忽略：内存会话仍可用 */ }
  }

  function readSavedSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return (s && s.v === 1 && Array.isArray(s.qrefs) && s.qrefs.length) ? s : null;
    } catch { return null; }
  }

  function clearSavedSession() {
    pendingRestore = null;
    try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  }

  async function restoreSession(snap) {
    const subjects = [...new Set(snap.qrefs.map(r => r[0]).filter(Boolean))];
    await Promise.all(subjects.map(id => loadSubject(id).catch(() => null)));
    const questions = [];
    for (const [sid, qid] of snap.qrefs) {
      const q = banks[sid]?.questions.find(x => x.id === qid);
      if (q) questions.push({ ...q, subject: sid });
    }
    if (!questions.length) { clearSavedSession(); return null; }
    session = {
      title: snap.title || '继续练习', mode: snap.mode || 'practice',
      subject: snap.subject || '', subjectName: snap.subjectName || '',
      fromWrong: !!snap.fromWrong, questions,
      scope: snap.scope || null, memorize: !!snap.memorize,
      idx: Math.min(Math.max(0, snap.idx | 0), questions.length - 1),
      answers: snap.answers || {}, submitted: snap.submitted || {},
      caseRevealed: snap.caseRevealed || {}, caseChecks: snap.caseChecks || {},
      flagged: snap.flagged || {}, viewed: snap.viewed || {},
      scenarioCollapsed: snap.scenarioCollapsed || {},
      startedAt: snap.startedAt || Date.now(), durationSec: snap.durationSec || 0,
      endAt: snap.endAt || 0, finished: !!snap.finished,
      backHash: snap.backHash || '#/',
    };
    pendingRestore = null;
    return session;
  }

  function hasUnfinishedExam() {
    return !!(session && session.mode === 'exam' && !session.finished) ||
      !!(pendingRestore && pendingRestore.mode === 'exam' && !pendingRestore.finished);
  }

  function stopTimer() {
    if (examInterval) {
      clearInterval(examInterval);
      examInterval = null;
    }
    timerEl.hidden = true;
    timerEl.classList.remove('urgent');
  }

  // 幂等：回到答题页时按 endAt 恢复倒计时（修复离开再返回停摆）
  // 到点行为（规格 §10.2）：默认不自动交卷，仅提示并累计超时；开启偏好才自动交卷
  function startExamTimer() {
    if (examInterval || !session || session.mode !== 'exam' || session.finished || !session.durationSec) return;
    let overtimeNotified = false;
    const tick = () => {
      if (!session || session.mode !== 'exam' || session.finished) return stopTimer();
      const left = Math.ceil((session.endAt - Date.now()) / 1000);
      timerEl.hidden = false;
      if (left <= 0) {
        const over = -left;
        timerEl.textContent = `超时 +${fmtTime(over)}`;
        timerEl.classList.add('urgent');
        if (!overtimeNotified) {
          overtimeNotified = true;
          if (state.prefs.examAutoSubmit) {
            toast('考试时间到，系统自动交卷');
            return finishExam();
          }
          toast('考试时间到，已进入超时；可继续作答，交卷后记录超时时长');
        }
        return;
      }
      timerEl.textContent = fmtTime(left);
      timerEl.classList.toggle('urgent', left <= 600);
    };
    tick();
    examInterval = setInterval(tick, 1000);
  }

  function startSession(opts) {
    stopTimer();
    session = {
      title: opts.title,
      mode: opts.mode || 'practice', // practice | exam | review
      subject: opts.subject || '',
      subjectName: opts.subjectName || '',
      fromWrong: !!opts.fromWrong,
      scope: opts.scope || null,          // { kind: 'subject'|'chapter', id } 做题记忆的范围
      memorize: !!opts.memorize,          // 背题模式：直接显示答案
      questions: opts.questions.map(q => q.subject ? q : { ...q, subject: subjectOf(q.id) || opts.subject || '' }),
      idx: opts.startIdx || 0,
      answers: opts.answers || {},     // { [qid]: string | { [subIdx]: string } }
      submitted: opts.submitted || {}, // { [qid]: boolean }
      caseRevealed: {},                // { [qid_subIdx]: boolean }
      caseChecks: {},                  // { [qid_subIdx_kpIdx]: boolean }
      flagged: opts.flagged || {},     // 考试待检查标记 { [qid]: true }
      viewed: opts.viewed || {},       // 空选看答案（不计对错）{ [qid]: true }
      scenarioCollapsed: {},
      startedAt: Date.now(),
      durationSec: opts.durationSec || 0,
      endAt: opts.durationSec ? Date.now() + opts.durationSec * 1000 : 0,
      finished: opts.mode === 'review',
      backHash: opts.backHash || (opts.subject ? `#/subject/${opts.subject}` : '#/'),
    };
    pendingRestore = null;
    if (session.mode === 'exam' && session.durationSec) startExamTimer();
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    saveSessionSoon();
    navigate('#/quiz');
  }

  function isCorrect(q, ans) {
    if (!ans) return false;
    return String(ans).split('').sort().join('') === String(q.answer).split('').sort().join('');
  }

  function gradeCaseQuestion(q, ansMap, checksMap) {
    let totalSubs = q.subs.length;
    let rightSubs = 0;
    q.subs.forEach((sub, si) => {
      if (sub.type === 'short') {
        const kps = sub.key_points || [];
        if (kps.length) {
          const hit = kps.filter((_, ki) => checksMap[`${q.id}_${si}_${ki}`]).length;
          if (hit >= Math.ceil(kps.length * 0.6)) rightSubs++;
        } else if (checksMap[`${q.id}_${si}_self`]) {
          rightSubs++;
        }
      } else {
        if (isCorrect(sub, (ansMap || {})[si])) rightSubs++;
      }
    });
    return { rightSubs, totalSubs, ok: rightSubs >= Math.ceil(totalSubs * 0.6) };
  }

  function finishExam() {
    if (!session || session.finished) return;
    stopTimer();
    session.finished = true;
    clearSavedSession();
    const elapsed = Math.round((Date.now() - session.startedAt) / 1000);
    const overtimeSec = session.endAt ? Math.max(0, Math.round((Date.now() - session.endAt) / 1000)) : 0;
    let score = 0;
    let maxScore = 0;
    let singleOk = 0, singleTot = 0, multiOk = 0, multiTot = 0, caseOk = 0, caseTot = 0;

    session.questions.forEach(q => {
      session.submitted[q.id] = true;
      if (q.type === 'single') {
        singleTot++;
        maxScore += 1;
        const ok = isCorrect(q, session.answers[q.id]);
        if (ok) { score += 1; singleOk++; }
        recordResult(q.id, ok, session.answers[q.id] || '');
      } else if (q.type === 'multi') {
        multiTot++;
        maxScore += 2;
        const ok = isCorrect(q, session.answers[q.id]);
        if (ok) { score += 2; multiOk++; }
        recordResult(q.id, ok, session.answers[q.id] || '');
      } else if (q.type === 'case') {
        caseTot++;
        const ptsPerCase = 25;
        maxScore += ptsPerCase;
        const res = gradeCaseQuestion(q, session.answers[q.id], session.caseChecks);
        const got = res.totalSubs ? Math.round((res.rightSubs / res.totalSubs) * ptsPerCase) : 0;
        score += got;
        if (res.ok) caseOk++;
        recordResult(q.id, res.ok, `${res.rightSubs}/${res.totalSubs}`);
      }
    });

    const passScore = Math.ceil(maxScore * 0.6);
    const pass = score >= passScore;
    lastResult = {
      id: 'ex_' + Date.now(),
      subject: session.subject,
      subjectName: session.subjectName || session.title,
      track: state.track,
      ts: Date.now(),
      score,
      total: maxScore,
      passScore,
      pass,
      durationSec: elapsed,
      overtimeSec,
      singleOk, singleTot, multiOk, multiTot, caseOk, caseTot,
      session,
    };
    addHistoryRecord({
      mode: 'exam',
      subject: session.subject,
      subjectName: lastResult.subjectName,
      scope: session.scope || null,
      title: session.title,
      track: state.track,
      score, total: maxScore, pass,
      correct: singleOk + multiOk + caseOk,
      answered: session.questions.length,
      count: session.questions.length,
      durationSec: elapsed,
      overtimeSec,
      snapshot: session.questions.map(q => ({
        qid: q.id,
        ans: session.answers[q.id] || null,
        checks: q.type === 'case' ? session.caseChecks : null,
      })),
    });
    saveState();
    navigate('#/result');
  }

  // ---------- bottom tab bar (mirrors Android NavigationBar) ----------
  const TABS = [
    {
      to: '#/', label: '题库', match: h => h === '#/' || h === '',
      ic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
    },
    {
      to: '#/collect', label: '错题/收藏', match: h => h.startsWith('#/collect') || h.startsWith('#/wrong') || h.startsWith('#/fav'),
      ic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><line x1="12" y1="10" x2="12" y2="15"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    },
    {
      to: '#/history', label: '历史', match: h => h.startsWith('#/history'),
      ic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    },
    {
      to: '#/search', label: '搜索', match: h => h.startsWith('#/search'),
      ic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>',
    },
    {
      to: '#/settings', label: '设置', match: h => h.startsWith('#/settings'),
      ic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>',
    },
  ];

  function updateTabbar(hash) {
    const show = TABS.some(t => t.match(hash));
    tabbarEl.hidden = !show;
    // 设置入口去重：有底部导航时用 Tab，无导航的详情页用顶栏齿轮
    menuBtn.hidden = show;
    document.body.classList.toggle('with-tabbar', show);
    if (!show) return;
    if (!tabbarEl.childElementCount) {
      tabbarEl.innerHTML = TABS.map(t =>
        `<button class="tab" data-act="go" data-to="${t.to}"><span class="ic">${t.ic}</span><span>${t.label}</span></button>`).join('');
    }
    $$('.tab', tabbarEl).forEach((el, i) => el.classList.toggle('on', TABS[i].match(hash)));
  }

  // ---------- router ----------
  function navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function setHeader(title, showBack, backTarget = null, titleHtml = null) {
    backBtn.hidden = !showBack;
    backBtn.dataset.to = backTarget || '';
    if (titleHtml) {
      titleEl.innerHTML = titleHtml;
      titleEl.classList.add('seg-host');
    } else {
      titleEl.textContent = title;
      titleEl.classList.remove('seg-host');
    }
  }

  async function render() {
    closeModal();
    const hash = location.hash || '#/';
    if (!hash.startsWith('#/quiz')) stopTimer();
    updateTabbar(hash);
    try {
      await loadIndex();
      if (hash === '#/' || hash === '') {
        renderHome();
      } else if (hash.startsWith('#/subject/')) {
        const id = hash.slice('#/subject/'.length);
        const bank = await loadSubject(id);
        renderSubject(bank);
      } else if (hash === '#/quiz') {
        if (!session) {
          const saved = pendingRestore || readSavedSession();
          if (saved && !saved.finished) {
            renderLoading('恢复做题进度…');
            await restoreSession(saved);
          }
          if (!session) return navigate('#/');
          if (session.mode === 'exam' && !session.finished && session.endAt && Date.now() >= session.endAt && state.prefs.examAutoSubmit) {
            toast('离开期间考试时间已到，系统自动交卷');
            return finishExam();
          }
        }
        renderQuiz();
      } else if (hash === '#/result') {
        if (!lastResult) return navigate('#/');
        renderResult();
      } else if (hash === '#/collect' || hash === '#/wrong' || hash === '#/fav') {
        if (hash === '#/wrong') colKind = 'wrong';
        if (hash === '#/fav') colKind = 'fav';
        renderLoading(colKind === 'wrong' ? '错题本' : '收藏夹');
        await loadAllSubjects();
        renderCollection(colKind);
      } else if (hash === '#/search') {
        renderLoading('全库搜索');
        await loadAllSubjects();
        renderSearch();
      } else if (hash === '#/history') {
        renderHistory();
      } else if (hash.startsWith('#/history/')) {
        await loadAllSubjects();
        renderHistoryDetail(hash.slice('#/history/'.length));
      } else if (hash === '#/settings') {
        renderSettings();
      } else {
        navigate('#/');
      }
    } catch (e) {
      appEl.innerHTML = `<div class="card"><h2>加载失败</h2><p class="muted">${esc(e.message)}</p><button class="btn primary" data-act="go" data-to="#/">返回首页</button></div>`;
    }
  }

  // ---------- views ----------
  function renderLoading(title) {
    setHeader(title || '加载中', true, '#/');
    appEl.innerHTML = `
      <div class="card">
        <span class="skel" style="width:40%;height:16px"></span>
        <div style="margin-top:12px"><span class="skel" style="width:100%;height:12px"></span></div>
        <div style="margin-top:8px"><span class="skel" style="width:92%;height:12px"></span></div>
        <div style="margin-top:8px"><span class="skel" style="width:70%;height:12px"></span></div>
      </div>
      <div class="card"><span class="skel" style="width:100%;height:44px"></span></div>
      <div class="card"><span class="skel" style="width:100%;height:44px"></span></div>`;
  }

  function resumeCardHtml() {
    const live = session && !session.finished ? session : null;
    const rs = pendingRestore || live;
    if (!rs) return '';
    const isExam = rs.mode === 'exam';
    const total = rs.qrefs ? rs.qrefs.length : rs.questions.length;
    const answered = Object.keys(rs.answers || {}).length;
    const endAt = rs.endAt || 0;
    const left = isExam && endAt ? Math.max(0, Math.ceil((endAt - Date.now()) / 1000)) : 0;
    return `
      <div class="card resume">
        <h3>${isExam ? '继续未完成的模拟考' : '继续上次练习'}</h3>
        <div class="muted">${esc(rs.title || '')} · 已答 ${answered}/${total}${left ? ` · 剩余 ${fmtTime(left)}` : ''}</div>
        <div class="grid2" style="margin-top:10px">
          <button class="btn primary" data-act="resume-session">继续</button>
          <button class="btn" data-act="discard-session">放弃进度</button>
        </div>
      </div>`;
  }

  function renderHome() {
    setHeader('注册核安全工程师题库', false);
    const totalAll = bankIndex.subjects.reduce((a, s) => a + s.count, 0);
    const trackOpts = [
      ['engineering', '核工程专业组'],
      ['technology', '核技术专业组'],
      ['all', '全部'],
    ];

    // 首屏只用 index 元数据立即渲染；各科统计随按需加载进度就地补齐（骨架屏占位）
    const subjectCards = bankIndex.subjects.map(s => {
      const b = banks[s.id];
      const qs = b ? b.questions.filter(matchesTrack) : null;
      const done = qs ? qs.filter(q => state.history[q.id]).length : 0;
      const right = qs ? qs.filter(q => state.history[q.id]?.ok).length : 0;
      const pct = qs && qs.length ? Math.round((done / qs.length) * 100) : 0;
      const acc = done ? Math.round((right / done) * 100) : 0;
      const types = s.id === 'case'
        ? `${s.count} 个案例`
        : (qs
          ? `${qs.filter(q => q.type === 'single').length} 单选 · ${qs.filter(q => q.type === 'multi').length} 多选`
          : `${s.types?.single || 0} 单选 · ${s.types?.multi || 0} 多选`);
      const statsHtml = qs
        ? `<span>已练 <b>${done}</b> / ${qs.length}</span>
           <span>正确率 <b>${done ? acc + '%' : '-'}</b></span>`
        : `<span class="skel" style="width:110px;height:12px"></span>
           <span class="skel" style="width:80px;height:12px"></span>`;
      const barHtml = qs
        ? `<div class="bar"><i style="width:${pct}%"></i></div>`
        : `<div class="skel" style="display:block;height:6px;margin-top:8px;border-radius:99px"></div>`;
      return `
        <div class="card subject" data-act="go" data-to="#/subject/${s.id}">
          <div class="row">
            <div class="grow">
              <h2>${esc(s.name)}</h2>
              <div class="muted">${types}</div>
            </div>
            <span class="chev">›</span>
          </div>
          <div class="stats">${statsHtml}</div>
          ${barHtml}
        </div>`;
    }).join('');

    const recent = visibleRecords().slice(0, 3);
    const recentHtml = recent.length ? `
      <div class="card">
        <div class="row" style="margin-bottom:6px">
          <h3 class="grow" style="margin:0">最近记录</h3>
          <button class="btn mini" data-act="go" data-to="#/history">全部</button>
        </div>
        ${recent.map(r => {
          const pct = r.answered ? Math.round(r.correct / r.answered * 100) : 0;
          const label = r.mode === 'exam' ? '考试' : '练习';
          return `          <div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)">
            <div class="grow">
              <div><span class="tag${r.mode === 'exam' ? ' official' : ''}">${label}</span>${esc(r.title || r.subjectName || '')}</div>
              <div class="muted">${fmtDate(r.ts)} · ${r.correct}/${r.answered} 题 · 用时 ${fmtTime(r.durationSec)}</div>
            </div>
            <b style="color:${pct >= 90 ? 'var(--ok)' : pct >= 60 ? 'var(--text)' : 'var(--bad)'}">${pct}%</b>
          </div>`;
        }).join('')}
      </div>` : '';

    const noticeHtml = totalAll < 30 ? `
      <div class="card">
        <h3>题库待批量生成</h3>
        <p class="muted" style="margin:4px 0 0">当前内置 ${totalAll} 道 2024 考试大纲样题。在电脑项目目录下运行 <code>python tools/gen_questions.py --engine codex</code> 与 <code>python tools/build_bank.py</code> 即可依据四本教材生成完整题库并自动更新。</p>
      </div>` : '';

    appEl.innerHTML = `
      ${resumeCardHtml()}
      <div class="card track-row">
        <span class="track-label">专业组</span>
        <div class="seg compact">
          ${trackOpts.map(([k, label]) => `<button class="${state.track === k ? 'on' : ''}" data-act="set-track" data-track="${k}">${label.replace('专业组', '')}</button>`).join('')}
        </div>
      </div>

      ${subjectCards}
      ${recentHtml}
      ${noticeHtml}
    `;

    // 按需加载各科：到达后就地刷新首页统计（仅当仍停留在首页）
    bankIndex.subjects.forEach(s => {
      if (banks[s.id] || inflight[s.id]) return;
      loadSubject(s.id).then(() => {
        if ((location.hash || '#/') === '#/') renderHome();
      }).catch(() => { /* 单科失败不影响其余科目 */ });
    });
  }

  function renderSubject(bank) {
    setHeader(bank.name, true, '#/');
    const qs = bank.questions.filter(matchesTrack);
    const ids = new Set(qs.map(q => q.id));
    const wrongCount = state.wrong.filter(id => ids.has(id)).length;
    const favCount = state.fav.filter(id => ids.has(id)).length;
    const undoneCount = qs.filter(q => !state.history[q.id]).length;

    // 按教材的“章”（part）聚合，而不是按小节——每个小节只有几道题，太碎
    const sectionPart = new Map(bank.chapters.map(c => [c.id, c.part || c.section]));
    const groups = [];               // [{ part, firstId, count, done, pages }]
    const byPart = new Map();
    for (const ch of bank.chapters) {
      if (!matchesTrack(ch)) continue;
      const key = sectionPart.get(ch.id);
      const chQs = bank.questions.filter(q => q.chapter === ch.id && matchesTrack(q));
      if (!chQs.length) continue;
      if (!byPart.has(key)) {
        const g = { part: key, firstId: ch.id, ids: [], pages: ch.pages?.length ? [...ch.pages] : null, tracks: new Set() };
        byPart.set(key, g);
        groups.push(g);
      }
      const g = byPart.get(key);
      g.ids.push(...chQs.map(q => q.id));
      if (ch.pages?.length && g.pages) {
        g.pages[0] = Math.min(g.pages[0], ch.pages[0]);
        g.pages[1] = Math.max(g.pages[1], ch.pages[1]);
      }
      g.tracks.add(ch.id.endsWith('official') ? 'official' : (ch.track || 'common'));
    }
    for (const g of groups) {
      g.count = g.ids.length;
      g.done = g.ids.filter(id => state.history[id]).length;
      const rec = state.progress && state.progress[`c:${g.firstId}`];
      g.resumeAt = rec ? g.ids.indexOf(rec.qid) : -1;   // 上次停在哪
    }

    const examDesc = bank.subject === 'case'
      ? '4 个案例 · 180 分钟 · 满分 100 分'
      : '必考 55单+15多 + 选考 25单+5多 · 150 分钟 · 120 分';

    // 科目级的做题记忆
    const subjRecall = recallProgress({ kind: 'subject', id: bank.subject }, qs);

    appEl.innerHTML = `
      <div class="card modes">
        <div class="mode-grid">
          <button class="mode" data-act="start-seq" data-subject="${bank.subject}">
            <span class="ic">▶</span><span class="t">顺序</span>${subjRecall.idx > 0 ? `<em>续 ${subjRecall.idx + 1}</em>` : ''}
          </button>
          <button class="mode" data-act="start-memorize" data-subject="${bank.subject}">
            <span class="ic">📖</span><span class="t">背题</span>
          </button>
          <button class="mode" data-act="start-rand" data-subject="${bank.subject}">
            <span class="ic">⇄</span><span class="t">随机</span>
          </button>
          <button class="mode" data-act="start-exam" data-subject="${bank.subject}">
            <span class="ic">⏱</span><span class="t">考试</span>
          </button>
        </div>
        ${wrongCount || favCount || (qs.length - undoneCount) ? `
        <div class="mode-chips">
          ${wrongCount ? `<button class="chip bad" data-act="start-sub-wrong" data-subject="${bank.subject}">✗ 错题重练 ${wrongCount}</button>` : ''}
          ${favCount ? `<button class="chip warn" data-act="start-sub-fav" data-subject="${bank.subject}">★ 收藏练习 ${favCount}</button>` : ''}
          ${qs.length - undoneCount ? `<button class="chip" data-act="restart-scope" data-subject="${bank.subject}">↺ 重新练习本科</button>` : ''}
        </div>` : ''}
      </div>

      ${groups.length ? `
        <div class="part-title">按章练习（共 ${groups.length} 章）</div>
        <div style="border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow);margin-bottom:8px">
          ${groups.map(g => {
            const pct = g.count ? Math.round((g.done / g.count) * 100) : 0;
            const pageTag = g.pages ? `P${g.pages[0]}-${g.pages[1]}` : '';
            const trackTag = g.tracks.has('official')
              ? '<span class="tag official">官方样题</span>'
              : [...g.tracks].filter(t => t !== 'common').map(t => `<span class="tag ${t}">${TRACK_LABELS[t] || ''}</span>`).join('');
            const resumeHint = g.resumeAt > 0 && g.done < g.count
              ? `<span class="resume-hint">上次第 ${g.resumeAt + 1} 题</span>` : '';
            return `
              <div class="chapter">
                <div class="grow">
                  <div class="t" data-act="start-chapter" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">${esc(g.part)}</div>
                  <div class="muted" style="margin-top:4px">
                    ${trackTag}
                    ${pageTag ? `<span>${pageTag}</span> · ` : ''}已练 ${g.done}/${g.count}
                    ${resumeHint}
                  </div>
                  <div class="progress"><i style="width:${pct}%"></i></div>
                  <div class="chapter-actions">
                    <button class="btn mini" data-act="start-chapter" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">${g.done && g.resumeAt > 0 ? '继续' : '练习'}</button>
                    <button class="btn mini" data-act="start-memorize" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">背题</button>
                    <button class="btn mini" data-act="start-chapter-exam" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">考试</button>
                    ${g.done ? `<button class="btn mini danger" data-act="restart-scope" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">重新练习</button>` : ''}
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>` : '<div class="empty">当前专业组下暂无题目，请先生成题库或切换专业组。</div>'}
    `;
  }

  // 解析收纳（规格 §8.1）：标题行可点，收起时保留一行预览；折叠选择全局记忆；背题不折叠
  function renderExplain(html, opts = {}) {
    const title = opts.title || '解析';
    const collapsed = !session.memorize && !!state.prefs.explainCollapsed;
    return `
      <div class="explain${collapsed ? ' collapsed' : ''}">
        <button class="explain-head" data-act="toggle-explain" aria-expanded="${!collapsed}">
          <span class="et">💡 ${esc(title)}</span>
          <span class="ec">${collapsed ? '展开' : '收起'} <i>${collapsed ? '⌄' : '⌃'}</i></span>
        </button>
        <div class="explain-body">${html}</div>
      </div>`;
  }

  function renderChoiceOptions(q, selected, revealed, subIdx = null, viewed = false) {
    const isMulti = q.type === 'multi';
    const selSet = new Set(String(selected || '').split(''));
    const ansSet = new Set(String(q.answer || '').split(''));
    return `<div class="opts">${q.options.map((opt, i) => {
      const k = LETTERS[i];
      const cls = ['opt'];
      if (isMulti) cls.push('multi');
      if (revealed) {
        if (ansSet.has(k) && selSet.has(k)) cls.push('right');
        else if (ansSet.has(k) && !selSet.has(k)) cls.push(viewed ? 'viewed' : (selSet.size ? 'missed' : 'right'));
        else if (!ansSet.has(k) && selSet.has(k)) cls.push('wrong');
      } else if (selSet.has(k)) {
        cls.push('sel');
      }
      const subAttr = subIdx === null ? '' : ` data-sub="${subIdx}"`;
      return `<button class="${cls.join(' ')}" data-act="pick" data-key="${k}"${subAttr}${revealed ? ' disabled' : ''}><b>${k}</b><span>${esc(opt)}</span></button>`;
    }).join('')}</div>`;
  }

  function renderQuiz() {
    const q = session.questions[session.idx];
    const total = session.questions.length;
    setHeader(session.title, true, session.backHash);
    if (session.mode === 'exam' && !session.finished) startExamTimer();
    if (session.mode !== 'review') saveSessionSoon();
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);

    const isFav = state.fav.includes(q.id);
    const isWrong = state.wrong.includes(q.id);
    const revealed = session.mode === 'review' || (session.mode === 'practice' && !!session.submitted[q.id]) || session.finished;

    let bodyHtml = '';
    if (session.memorize && q.type !== 'case') {
      bodyHtml = renderMemorizeBody(q);
    } else if (q.type === 'case') {
      bodyHtml = renderCaseBody(q, session.memorize ? true : revealed);
    } else {
      const sel = session.answers[q.id] || '';
      const viewed = !!session.viewed[q.id];
      const ok = revealed && !viewed && isCorrect(q, sel);
      const tags = [
        `<span class="tag">${TYPE_LABELS[q.type]}</span>`,
        q.origin === 'official'
          ? '<span class="tag official">官方样题</span>'
          : (q.track ? `<span class="tag ${q.track}">${TRACK_LABELS[q.track]}</span>` : ''),
        q.knowledge_point ? `<span class="muted">${esc(q.knowledge_point)}</span>` : '',
      ].filter(Boolean).join('');
      const verdict = viewed
        ? '<div class="verdict viewed">已看答案（不计对错）· 正确答案：' + esc(q.answer) + '</div>'
        : `<div class="verdict ${ok ? 'ok' : 'bad'}">${sel ? (ok ? '✓ 回答正确' : `✗ 回答错误（你的答案：${esc(sel)}）`) : '未作答'} · 正确答案：${esc(q.answer)}</div>`;

      bodyHtml = `
        <div class="card">
          <div class="q-head">${tags}<span class="num">${session.idx + 1} / ${total}</span></div>
          <div class="stem">${esc(q.stem)}</div>
          ${renderChoiceOptions(q, sel, revealed, null, viewed)}
          ${!revealed && q.type === 'multi' && session.mode === 'practice' ? `
            <button class="btn primary block" style="margin-top:14px" data-act="submit-multi"${sel.length ? '' : ' disabled'}>确认答案</button>` : ''}
          ${revealed ? `
            <div class="feedback">
              ${verdict}
              ${renderExplain(`${esc(q.explanation || '暂无解析')}${state.prefs.showSource && q.source_quote ? `<div class="src">教材原说明：${esc(q.source_quote)}${q.pages?.length ? `（P${q.pages[0]}-${q.pages[1]}）` : ''}</div>` : ''}`)}
              ${isWrong ? `<div style="margin-top:10px"><button class="btn" data-act="remove-wrong" data-id="${esc(q.id)}">移出错题本</button></div>` : ''}
            </div>` : ''}
        </div>`;
    }

    // 底部悬浮栏（规格 §8.2）：上一题 + 主按钮；答题卡 FAB 位于栏上方右下角
    const isLast = session.idx === total - 1;
    const inExam = session.mode === 'exam' && !session.finished;
    const isFlagged = !!session.flagged[q.id];
    const canViewAnswer = session.mode === 'practice' && !session.memorize && !revealed && !(session.answers[q.id] || '').length && !(q.type === 'case');

    let primary;
    if (inExam) {
      primary = isLast
        ? `<button class="btn primary" data-act="confirm-finish">交卷</button>`
        : `<button class="btn primary" data-act="confirm-finish">交卷</button>`;
    } else if (session.memorize) {
      primary = isLast
        ? `<button class="btn primary" data-act="exit-quiz">完成</button>`
        : `<button class="btn primary" data-act="next">下一题</button>`;
    } else if (revealed) {
      primary = isLast
        ? `<button class="btn primary" data-act="restart-or-exit">重新练习</button>`
        : `<button class="btn primary" data-act="next">下一题</button>`;
    } else {
      primary = `<button class="btn primary" data-act="view-answer"${q.type === 'case' ? ' disabled' : ''}>查看答案</button>`;
    }

    const answeredCount = session.questions.filter(x => {
      const a = session.answers[x.id];
      return x.type === 'case' ? (a && Object.keys(a).length > 0) : !!a;
    }).length;

    appEl.innerHTML = `
      ${bodyHtml}
      <button class="fab${isFlagged ? ' flagged' : ''}" data-act="open-sheet" aria-label="答题卡">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
        <span>${answeredCount}/${total}</span>
      </button>
      <div class="bottombar">
        <div class="inner">
          <button class="btn" data-act="prev"${session.idx === 0 ? ' disabled' : ''}>上一题</button>
          ${inExam ? `<button class="btn icon${isFlagged ? ' on' : ''}" data-act="toggle-flag" aria-label="标记待检查" title="标记待检查">⚑</button>` : ''}
          <button class="btn icon${isFav ? ' on' : ''}" data-act="toggle-fav" aria-label="收藏">${isFav ? '★' : '☆'}</button>
          ${primary}
        </div>
      </div>`;
  }

  // 悬浮答题卡（规格 §10.2）：按题型分区 + 图例 + 跳题 + 交卷
  function sheetCell(q, i, isExam) {
    const cls = [];
    if (i === session.idx) cls.push('cur');
    const ans = session.answers[q.id];
    const sub = session.submitted[q.id];
    const answered = q.type === 'case' ? (ans && Object.keys(ans).length > 0) : !!ans;
    if (isExam) {
      if (session.flagged[q.id]) cls.push('flag');
      if (answered) cls.push('done');
    } else if (session.viewed[q.id]) {
      cls.push('viewed');
    } else if (sub || session.mode === 'review') {
      const ok = q.type === 'case'
        ? gradeCaseQuestion(q, ans, session.caseChecks).ok
        : isCorrect(q, ans);
      cls.push(ok ? 'right' : 'wrong');
    }
    return `<button class="${cls.join(' ')}${q.type === 'multi' ? ' multi' : ''}" data-act="jump" data-idx="${i}" title="第 ${i + 1} 题 · ${TYPE_LABELS[q.type] || ''}">${i + 1}</button>`;
  }

  function openSheet() {
    if (!session) return;
    const isExam = session.mode === 'exam' && !session.finished;
    // 按题型分区（单选 / 多选 / 案例），保持原题序编号
    const groups = [];
    const byType = new Map();
    session.questions.forEach((q, i) => {
      const t = q.type === 'case' ? 'case' : q.type;
      if (!byType.has(t)) { byType.set(t, []); groups.push([t, byType.get(t)]); }
      byType.get(t).push(sheetCell(q, i, isExam));
    });
    const groupHtml = groups.length > 1
      ? groups.map(([t, cells]) => `
          <div class="sg-title">${TYPE_LABELS[t] || t}<span>${cells.length} 题</span></div>
          <div class="sheet-grid">${cells.join('')}</div>`).join('')
      : `<div class="sheet-grid">${groups.flatMap(([, c]) => c).join('')}</div>`;
    const counts = { answered: 0, flag: 0 };
    session.questions.forEach(q => {
      const a = session.answers[q.id];
      if (q.type === 'case' ? (a && Object.keys(a).length) : !!a) counts.answered++;
      if (session.flagged[q.id]) counts.flag++;
    });
    modalEl.innerHTML = `
      <div class="sheet">
        <div class="row">
          <h3 class="grow">答题卡<span class="muted" style="font-weight:400;font-size:13px;margin-left:6px">已答 ${counts.answered} / ${session.questions.length}${counts.flag ? ` · 待检查 ${counts.flag}` : ''}</span></h3>
          <button class="btn" data-act="close-modal">关闭</button>
        </div>
        <div class="legend">
          ${isExam
            ? '<span><i class="done"></i>已答</span><span><i class="flag"></i>待检查</span><span><i></i>未答</span><span><i class="multi"></i>多选</span>'
            : '<span><i class="right"></i>答对</span><span><i class="wrong"></i>答错</span><span><i class="viewed"></i>已看答案</span><span><i></i>未答</span><span><i class="multi"></i>多选</span>'}
          <span><i class="cur"></i>当前</span>
        </div>
        ${groupHtml}
        ${isExam ? `<button class="btn primary block" data-act="confirm-finish">交卷并查看成绩</button>` : ''}
      </div>`;
    modalEl.hidden = false;
  }

  // 背题模式：题干 + 正确答案高亮 + 解析，一次性全部展示，不需要作答
  function renderMemorizeBody(q) {
    const ansSet = new Set(String(q.answer || '').split(''));
    const opts = q.options.map((opt, i) => {
      const k = LETTERS[i];
      return `<div class="opt right${q.type === 'multi' ? ' multi' : ''}"><b>${k}</b><span>${esc(opt)}</span></div>`;
    }).join('');
    // 正确选项的原文，便于一眼记住答案
    const answerText = q.options
      .map((opt, i) => (ansSet.has(LETTERS[i]) ? `${LETTERS[i]}. ${opt}` : ''))
      .filter(Boolean)
      .join('　');
    return `
      <div class="card">
        <div class="q-head">
          <span class="tag">背题</span>
          <span class="tag">${TYPE_LABELS[q.type]}</span>
          ${q.origin === 'official' ? '<span class="tag official">官方样题</span>' : (q.track ? `<span class="tag ${q.track}">${TRACK_LABELS[q.track]}</span>` : '')}
          <span class="num">${session.idx + 1} / ${session.questions.length}</span>
        </div>
        <div class="stem">${esc(q.stem)}</div>
        <div class="opts">${opts}</div>
        <div class="feedback">
          <div class="verdict ok">正确答案：${esc(q.answer)}</div>
          <div>${esc(answerText)}</div>
          ${renderExplain(esc(q.explanation || '暂无解析') + (state.prefs.showSource && q.source_quote ? `<div class="src">教材原说明：${esc(q.source_quote)}${q.pages?.length ? `（P${q.pages[0]}-${q.pages[1]}）` : ''}</div>` : ''))}
        </div>
        <div class="grid2" style="margin-top:12px">
          <button class="btn" data-act="memorize-mark" data-ok="0">没记住（入错题本）</button>
          <button class="btn primary" data-act="memorize-mark" data-ok="1">已记住</button>
        </div>
      </div>`;
  }

  function renderCaseBody(q, allRevealed) {
    const collapsed = !!session.scenarioCollapsed[q.id];
    const ansMap = session.answers[q.id] || {};
    const subsHtml = q.subs.map((sub, si) => {
      const subKey = `${q.id}_${si}`;
      const subRevealed = allRevealed || !!session.caseRevealed[subKey];
      if (sub.type === 'short') {
        const draft = state.notes[subKey] || '';
        const kps = sub.key_points || [];
        return `
          <div class="sub">
            <div class="q-head"><span class="tag">第 ${si + 1} 问 · 问答题</span></div>
            <div class="stem">${esc(sub.stem)}</div>
            <textarea placeholder="可在此列出作答要点（自动保存），然后对照参考答案自评…" data-act="note" data-key="${esc(subKey)}">${esc(draft)}</textarea>
            ${!subRevealed ? `<button class="btn primary block" style="margin-top:10px" data-act="reveal-sub" data-sub="${si}">查看参考答案与评分要点</button>` : `
              <div class="feedback">
                <div class="verdict ok">参考答案</div>
                <div class="ref">${esc(sub.reference_answer)}</div>
                ${kps.length ? `
                  <div style="margin-top:10px;font-weight:600">评分要点自检（勾选已答到的要点）：</div>
                  ${kps.map((kp, ki) => {
                    const ck = `${subKey}_${ki}`;
                    return `<label class="kp"><input type="checkbox" data-act="kp-check" data-key="${esc(ck)}"${session.caseChecks[ck] ? ' checked' : ''}><span>${esc(kp)}</span></label>`;
                  }).join('')}` : ''}
                ${sub.explanation ? renderExplain(esc(sub.explanation), { title: '解析' }) : ''}
              </div>`}
          </div>`;
      } else {
        const sel = ansMap[si] || '';
        const ok = subRevealed && isCorrect(sub, sel);
        return `
          <div class="sub">
            <div class="q-head"><span class="tag">第 ${si + 1} 问 · ${TYPE_LABELS[sub.type]}</span></div>
            <div class="stem">${esc(sub.stem)}</div>
            ${renderChoiceOptions(sub, sel, subRevealed, si)}
            ${!subRevealed && sub.type === 'multi' && session.mode === 'practice' ? `
              <button class="btn primary block" style="margin-top:10px" data-act="submit-case-multi" data-sub="${si}"${sel.length ? '' : ' disabled'}>确认本题答案</button>` : ''}
            ${subRevealed ? `
              <div class="feedback">
                <div class="verdict ${ok ? 'ok' : 'bad'}">${sel ? (ok ? '✓ 回答正确' : `✗ 回答错误（你的答案：${esc(sel)}）`) : '未作答'} · 正确答案：${esc(sub.answer)}</div>
                ${sub.explanation ? renderExplain(esc(sub.explanation)) : ''}
              </div>` : ''}
          </div>`;
      }
    }).join('');

    return `
      <div class="card">
        <div class="q-head">
          <span class="tag">案例分析</span>
          ${q.origin === 'official' ? '<span class="tag official">官方样题</span>' : (q.track ? `<span class="tag ${q.track}">${TRACK_LABELS[q.track]}</span>` : '')}
          <span class="num">${session.idx + 1} / ${session.questions.length}</span>
        </div>
        <h2>${esc(q.title || '案例背景')}</h2>
        <div class="scenario${collapsed ? ' collapsed' : ''}">${esc(q.scenario)}</div>
        <button class="btn" style="margin-top:10px" data-act="toggle-scenario">${collapsed ? '展开案例材料' : '收起案例材料'}</button>
        ${subsHtml}
        ${session.mode === 'practice' ? `
          <div class="grid2" style="margin-top:16px">
            <button class="btn" data-act="mark-case" data-ok="0">标为需复习（入错题本）</button>
            <button class="btn primary" data-act="mark-case" data-ok="1">本案例已掌握</button>
          </div>` : ''}
      </div>`;
  }

  function renderResult() {
    setHeader('模拟考成绩', true, lastResult.subject ? `#/subject/${lastResult.subject}` : '#/');
    const r = lastResult;
    const qs = r.session.questions;
    const wrongQs = qs.filter(q => {
      if (q.type === 'case') return !gradeCaseQuestion(q, r.session.answers[q.id], r.session.caseChecks).ok;
      return !isCorrect(q, r.session.answers[q.id]);
    });

    appEl.innerHTML = `
      <div class="card score">
        <div class="muted">${esc(r.subjectName)}</div>
        <div class="big">${r.score}<span style="font-size:20px;color:var(--muted)"> / ${r.total}</span></div>
        <div class="${r.pass ? 'pass' : 'fail'}" style="margin:6px 0 12px">${r.pass ? `✓ 通过（及格线 ${r.passScore} 分）` : `未及格（及格线 ${r.passScore} 分）`}</div>
        <div class="stats" style="justify-content:center">
          <span>用时 <b>${fmtTime(r.durationSec)}</b></span>
          ${r.overtimeSec ? `<span class="verdict overtime" style="padding:0">超时 <b>${fmtTime(r.overtimeSec)}</b></span>` : ''}
          ${r.singleTot ? `<span>单选 <b>${r.singleOk}/${r.singleTot}</b></span>` : ''}
          ${r.multiTot ? `<span>多选 <b>${r.multiOk}/${r.multiTot}</b></span>` : ''}
          ${r.caseTot ? `<span>案例 <b>${r.caseOk}/${r.caseTot}</b></span>` : ''}
        </div>
      </div>

      <div class="grid2" style="margin-bottom:12px">
        <button class="btn primary" data-act="review-all">查看全部解析</button>
        <button class="btn" data-act="review-wrong"${wrongQs.length ? '' : ' disabled'}>仅看错题 (${wrongQs.length})</button>
      </div>

      <div class="card">
        <h3>答题详情</h3>
        <div class="sheet-grid">
          ${qs.map((q, i) => {
            const ok = q.type === 'case'
              ? gradeCaseQuestion(q, r.session.answers[q.id], r.session.caseChecks).ok
              : isCorrect(q, r.session.answers[q.id]);
            return `<button class="${ok ? 'right' : 'wrong'}" data-act="review-at" data-idx="${i}">${i + 1}</button>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  let colFilter = 'all';
  let colKind = 'wrong';
  let wrongFilter = 'all';     // all | pending | mastered
  function renderCollection(kind) {
    const isWrong = kind === 'wrong';
    // 错题本 / 收藏夹 切换直接放进顶栏，不再占用内容区；底部导航已承担返回
    const headerSeg = `
      <div class="topseg">
        <button class="${isWrong ? 'on' : ''}" data-act="col-kind" data-kind="wrong">错题本 ${state.wrong.length}</button>
        <button class="${!isWrong ? 'on' : ''}" data-act="col-kind" data-kind="fav">收藏 ${state.fav.length}</button>
      </div>`;
    setHeader(isWrong ? '错题本' : '收藏夹', false, null, headerSeg);
    const ids = isWrong ? state.wrong : state.fav;
    const items = ids.map(findQuestion).filter(Boolean);
    const filtered = colFilter === 'all' ? items : items.filter(q => q.subject === colFilter);
    const shown = !isWrong || wrongFilter === 'all' ? filtered
      : filtered.filter(q => wrongFilter === 'mastered' ? wrongEntry(q.id)?.mastered : !wrongEntry(q.id)?.mastered);

    const subjectChips = `
      <button class="fchip${colFilter === 'all' ? ' on' : ''}" data-act="col-filter" data-val="all" data-kind="${kind}">全部 ${items.length}</button>
      ${bankIndex.subjects.map(s => {
        const c = items.filter(q => q.subject === s.id).length;
        return `<button class="fchip${colFilter === s.id ? ' on' : ''}" data-act="col-filter" data-val="${s.id}" data-kind="${kind}">${s.name.replace('核安全', '').slice(0, 4)} ${c}</button>`;
      }).join('')}`;
    const masterChips = isWrong ? `
      ${[['all', '全部'], ['pending', '未掌握'], ['mastered', '已掌握']].map(([k, label]) => {
        const n = k === 'all' ? filtered.length : filtered.filter(q => k === 'mastered' ? wrongEntry(q.id)?.mastered : !wrongEntry(q.id)?.mastered).length;
        return `<button class="fchip${wrongFilter === k ? ' on' : ''}" data-act="wrong-filter" data-val="${k}">${label} ${n}</button>`;
      }).join('')}` : '';

    appEl.innerHTML = `
      <div class="filters">
        <div class="fchips scroll">${subjectChips}</div>
        ${isWrong ? `<div class="fchips">${masterChips}</div>` : ''}
        <div class="row" style="margin-top:8px">
          <button class="btn primary grow" data-act="start-col" data-kind="${kind}"${shown.length ? '' : ' disabled'}>开始练习 (${shown.length})</button>
          ${isWrong && filtered.length ? `<button class="btn danger" data-act="clear-wrong">清空</button>` : ''}
        </div>
      </div>
      <div class="card">
        ${shown.length ? shown.map(q => {
          const idx = filtered.indexOf(q);
          const e = wrongEntry(q.id);
          const status = !isWrong ? '' : e?.mastered
            ? `<span class="tag mastered">已掌握</span><span class="muted">复练 ${e.wrong} 次 · 连续答对 ${e.streak || 0} 次</span>`
            : `<span class="tag">未掌握</span><span class="muted">错 ${e?.wrong || 0} 次 · 连续答对 ${e?.streak || 0} 次</span>`;
          return `
          <div class="list-item" data-act="open-col-item" data-kind="${kind}" data-idx="${idx}">
            <div><span class="tag">${TYPE_LABELS[q.type]}</span><span class="muted">${esc(q.subjectName)}</span></div>
            <div style="margin:4px 0">${esc((q.stem || q.title || q.scenario).slice(0, 80))}</div>
            ${isWrong ? `<div class="row" style="margin-top:6px">
              <div class="grow" style="font-size:13px">${status}</div>
              <button class="btn mini" data-act="set-mastered" data-id="${esc(q.id)}" data-ok="${e?.mastered ? '0' : '1'}">${e?.mastered ? '取消掌握' : '标记掌握'}</button>
              <button class="btn mini danger" data-act="remove-wrong-entry" data-id="${esc(q.id)}">移除</button>
            </div>` : ''}
          </div>`;
        }).join('') : `<div class="empty">${isWrong ? (items.length ? '当前筛选下没有错题' : '目前没有错题，继续保持！') : '还没有收藏题目。'}</div>`}
      </div>
    `;
  }

  // ---------- 历史页 / 复盘（规格 §12）----------
  function recordById(id) {
    return (state.records || []).find(r => r.id === id) || null;
  }

  function recordScopeLabel(r) {
    if (r.scope && r.scope.kind === 'chapter') {
      const b = banks[r.subject];
      const ch = b?.chapters.find(c => c.id === r.scope.id);
      if (ch) return (ch.part || ch.section).replace(/ · .*$/, '');
    }
    return r.title || r.subjectName || '';
  }

  function renderHistory() {
    setHeader('历史记录', true, '#/');
    const all = state.records || [];
    const hidden = all.filter(r => (r.count || 0) <= 5).length;
    const items = visibleRecords();
    appEl.innerHTML = `
      <div class="card">
        <div class="row">
          <div class="grow muted">共 ${items.length} 条可显示记录${hidden ? `，另有 ${hidden} 条 ≤5 题的短记录已自动隐藏` : ''}</div>
          ${items.length ? `<button class="btn danger mini" data-act="clear-history">清空历史</button>` : ''}
        </div>
      </div>
      ${items.length ? `<div class="card">
        ${items.map(r => {
          const pct = r.answered ? Math.round(r.correct / r.answered * 100) : 0;
          const tone = pct >= 90 ? 'good' : '';
          return `
            <div class="list-item rec ${tone}" data-act="open-record" data-id="${esc(r.id)}">
              <div class="row">
                <div class="grow">
                  <div><span class="tag${r.mode === 'exam' ? ' official' : ''}">${r.mode === 'exam' ? '考试' : '练习'}</span>${esc(recordScopeLabel(r))}</div>
                  <div class="muted" style="margin-top:2px">${fmtDate(r.ts)} · 答对 ${r.correct}/${r.answered} · 用时 ${fmtTime(r.durationSec)}${r.overtimeSec ? ` · 超时 ${fmtTime(r.overtimeSec)}` : ''}</div>
                </div>
                <b style="color:${pct >= 90 ? 'var(--ok)' : pct >= 60 ? 'var(--text)' : 'var(--bad)'}">${pct}%</b>
              </div>
            </div>`;
        }).join('')}
      </div>` : `<div class="card"><div class="empty">没有可显示的答题记录<br><span class="muted">${hidden ? `少于等于 5 题的记录已自动隐藏（共 ${hidden} 条）` : '去题库里练习或参加模拟考试吧'}</span></div></div>`}
    `;
  }

  // 复盘：用快照重建一个 review 会话（逐题回顾 + 答题卡跳题）
  function openRecordReview(id, onlyWrong) {
    const r = recordById(id);
    if (!r) return navigate('#/history');
    const qs = (r.snapshot || []).map(s => {
      const q = findQuestion(s.qid);
      return q ? { ...q, _ans: s.ans, _checks: s.checks } : null;
    }).filter(Boolean);
    if (!qs.length) return toast('该记录的题目已不在题库中');
    const wrongOnly = qs.filter(q => q.type === 'case'
      ? !gradeCaseQuestion(q, q._ans, q._checks).ok
      : !isCorrect(q, q._ans));
    const list = onlyWrong ? wrongOnly : qs;
    if (!list.length) return toast('该次没有错题');
    const answers = {}, checks = {};
    list.forEach(q => { if (q._ans) answers[q.id] = q._ans; if (q._checks) Object.assign(checks, q._checks); });
    session = {
      title: (onlyWrong ? '错题复盘 · ' : '复盘 · ') + recordScopeLabel(r), mode: 'review',
      subject: r.subject, subjectName: r.subjectName, questions: list, idx: 0,
      answers, submitted: Object.fromEntries(list.map(q => [q.id, true])),
      caseRevealed: {}, caseChecks: checks, flagged: {}, viewed: {}, scenarioCollapsed: {},
      startedAt: Date.now(), durationSec: 0, endAt: 0, finished: true, backHash: '#/history/' + r.id,
    };
    navigate('#/quiz');
  }

  function renderHistoryDetail(id) {
    const r = recordById(id);
    if (!r) return navigate('#/history');
    setHeader('记录复盘', true, '#/history');
    const qs = (r.snapshot || []).map(s => ({ s, q: findQuestion(s.qid) })).filter(x => x.q);
    const wrong = qs.filter(({ q, s }) => q.type === 'case' ? !gradeCaseQuestion(q, s.ans, s.checks).ok : !isCorrect(q, s.ans));
    const pct = r.answered ? Math.round(r.correct / r.answered * 100) : 0;
    appEl.innerHTML = `
      <div class="card score">
        <div class="muted"><span class="tag${r.mode === 'exam' ? ' official' : ''}">${r.mode === 'exam' ? '考试' : '练习'}</span>${esc(recordScopeLabel(r))}</div>
        <div class="big">${pct}<span style="font-size:20px;color:var(--muted)">%</span></div>
        <div class="muted" style="margin-top:4px">答对 ${r.correct} / 已答 ${r.answered}（共 ${r.count} 题）· ${fmtDate(r.ts)}</div>
        <div class="stats" style="justify-content:center;margin-top:6px">
          <span>用时 <b>${fmtTime(r.durationSec)}</b></span>
          ${r.overtimeSec ? `<span style="color:var(--bad)">超时 <b>${fmtTime(r.overtimeSec)}</b></b></span>` : ''}
          <span>错题 <b>${wrong.length}</b></span>
        </div>
      </div>
      <div class="grid2" style="margin-bottom:12px">
        <button class="btn primary" data-act="review-record" data-id="${esc(r.id)}">逐题回顾</button>
        <button class="btn" data-act="review-record-wrong" data-id="${esc(r.id)}"${wrong.length ? '' : ' disabled'}>仅看错题 (${wrong.length})</button>
      </div>
      <div class="card">
        <h3>答题详情</h3>
        <div class="sheet-grid static">
          ${qs.map(({ q, s }, i) => {
            const ok = q.type === 'case' ? gradeCaseQuestion(q, s.ans, s.checks).ok : isCorrect(q, s.ans);
            return `<button class="${ok ? 'right' : 'wrong'}${q.type === 'multi' ? ' multi' : ''}" data-act="review-record-at" data-id="${esc(r.id)}" data-idx="${i}">${i + 1}</button>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  let searchQuery = '';
  function renderSearchResults(qstr) {
    const box = $('#searchResults');
    if (!box) return;
    const trimmed = qstr.trim();
    if (!trimmed) {
      box.innerHTML = '<div class="empty">输入关键词开始检索（如：纵深防御、剂量限值、许可证、INES）</div>';
      return;
    }
    const low = trimmed.toLowerCase();
    const matches = allQuestions().filter(q => {
      const hay = [q.stem, q.title, q.scenario, q.explanation, q.knowledge_point, ...(q.options || [])].join(' ').toLowerCase();
      return hay.includes(low);
    }).slice(0, 60);
    const re = new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const hi = text => esc(text).replace(re, m => `<mark>${m}</mark>`);
    box.innerHTML = matches.length ? matches.map(q => `
      <div class="list-item" data-act="open-single" data-id="${esc(q.id)}">
        <div><span class="tag">${TYPE_LABELS[q.type]}</span><span class="muted">${esc(q.subjectName)}</span></div>
        <div style="margin-top:4px">${hi((q.stem || q.title || q.scenario).slice(0, 100))}</div>
      </div>`).join('') : '<div class="empty">未找到相关题目</div>';
  }

  function renderSearch() {
    setHeader('全库搜索', true, '#/');
    appEl.innerHTML = `
      <div class="card">
        <input id="searchInput" type="search" value="${esc(searchQuery)}" placeholder="输入关键词搜索题干、选项、解析或知识点…">
      </div>
      <div class="card" id="searchResults"></div>
    `;
    renderSearchResults(searchQuery);
    const inp = $('#searchInput');
    if (inp) {
      inp.focus();
      inp.addEventListener('input', e => {
        searchQuery = e.target.value;
        renderSearchResults(searchQuery);
      });
    }
  }

  function renderSettings() {
    setHeader('设置与数据', true, '#/');
    const sizes = [[15, '小'], [16, '标准'], [18, '大'], [20, '特大']];
    const doneCount = Object.keys(state.history).length;
    appEl.innerHTML = `
      <div class="card">
        <div class="setting">
          <div style="margin-bottom:8px">字体大小</div>
          <div class="seg">
            ${sizes.map(([px, label]) => `<button class="${state.prefs.fontSize === px ? 'on' : ''}" data-act="set-font" data-px="${px}">${label}</button>`).join('')}
          </div>
        </div>
        <div class="setting row">
          <div class="grow"><div>单选答对后自动下一题</div><div class="muted">练习模式下生效</div></div>
          <input type="checkbox" style="width:22px;height:22px" data-act="toggle-pref" data-key="autoNext"${state.prefs.autoNext ? ' checked' : ''}>
        </div>
        <div class="setting row">
          <div class="grow"><div>到时自动交卷</div><div class="muted">关闭时考试时间到仅提示，可继续作答，交卷后记录超时时长</div></div>
          <input type="checkbox" style="width:22px;height:22px" data-act="toggle-pref" data-key="examAutoSubmit"${state.prefs.examAutoSubmit ? ' checked' : ''}>
        </div>
        <div class="setting row">
          <div class="grow"><div>解析默认收起</div><div class="muted">答完题只显示一行预览，点击可展开；背题模式始终展开</div></div>
          <input type="checkbox" style="width:22px;height:22px" data-act="toggle-pref" data-key="explainCollapsed"${state.prefs.explainCollapsed ? ' checked' : ''}>
        </div>
        <div class="setting row">
          <div class="grow"><div>解析显示教材原说明</div></div>
          <input type="checkbox" style="width:22px;height:22px" data-act="toggle-pref" data-key="showSource"${state.prefs.showSource ? ' checked' : ''}>
        </div>
      </div>

      <div class="card">
        <h3>学习进度备份</h3>
        <p class="muted">进度保存在本机浏览器中（已记录 ${doneCount} 题，错题 ${state.wrong.length}，收藏 ${state.fav.length}）。更换设备或清理缓存前可导出备份。</p>
        <div class="grid2" style="margin-top:10px">
          <button class="btn primary" data-act="export-data">导出进度 JSON</button>
          <button class="btn" data-act="import-data">导入进度 JSON</button>
        </div>
        <input id="importFile" type="file" accept="application/json,.json" hidden>
        <button class="btn danger block" style="margin-top:12px" data-act="reset-data">清空全部学习记录</button>
      </div>

      <div class="card muted">
        <div>应用版本：v${APP_VERSION} · 题库版本：${esc(bankIndex?.version || '-')}</div>
        <div>构建时间：${esc(bankIndex?.built_at || '-')}</div>
        <div>运行模式：${window.__SINGLE_FILE__ ? '离线单文件版' : 'PWA 离线应用'}</div>
        <div style="margin-top:6px">考试规则（2024 年版大纲）：客观题满分 120 分，72 分及格；单选 1 分，多选 2 分，错选少选均不得分。案例分析满分 100 分。</div>
      </div>
    `;
  }

  // ---------- modal ----------
  let confirmCb = null;
  let cancelCb = null;
  function closeModal() {
    confirmCb = null;
    cancelCb = null;
    modalEl._exam = null;
    modalEl.hidden = true;
    modalEl.innerHTML = '';
  }

  function openConfirm(opts) {
    confirmCb = opts.onOk || null;
    cancelCb = opts.onCancel || null;
    modalEl.innerHTML = `
      <div class="sheet">
        <h3>${esc(opts.title)}</h3>
        <p class="muted">${esc(opts.body)}</p>
        <div class="grid2" style="margin-top:12px">
          <button class="btn" data-act="close-modal">${esc(opts.cancel || '取消')}</button>
          <button class="btn primary" data-act="confirm-ok">${esc(opts.ok || '确定')}</button>
        </div>
      </div>`;
    modalEl.hidden = false;
  }

  // 考试进行中离开答题页：确认 + 进度落地（修复误退丢场）
  function guardLeaveQuiz(target) {
    if (!session || session.mode !== 'exam' || session.finished) return false;
    if (!(location.hash || '').startsWith('#/quiz')) return false;
    openConfirm({
      title: '退出模拟考？',
      body: '进度已自动保存，剩余时间继续计算，可稍后从首页继续本场考试。',
      ok: '退出并保存', cancel: '继续答题',
      onOk: () => { flushSession(); navigate(target); },
    });
    return true;
  }

  // 练习会话退出：落一条历史并清掉续考快照（考试不走这里，交卷时已记录）
  function leaveQuiz(target) {
    if (session && session.mode === 'practice') {
      recordPracticeHistory();
      session = null;
      clearSavedSession();
    }
    navigate(target);
  }

  function confirmFinishModal() {
    if (!session) return;
    const unanswered = session.questions.filter(q => {
      const a = session.answers[q.id];
      return q.type === 'case' ? (!a || !Object.keys(a).length) : !a;
    }).length;
    modalEl.innerHTML = `
      <div class="sheet">
        <h3>确认交卷？</h3>
        <p class="muted">${unanswered ? `还有 ${unanswered} 题未作答，确定现在交卷吗？` : '全部题目已作答，确定交卷并评分吗？'}</p>
        <div class="grid2" style="margin-top:12px">
          <button class="btn" data-act="close-modal">继续答题</button>
          <button class="btn primary" data-act="do-finish">确认交卷</button>
        </div>
      </div>`;
    modalEl.hidden = false;
  }

  // ---------- mock exam builder ----------
  // 按题型分组（单选→多选），组内随机；不足全部时按占比最大余数法分配（规格 §10.1）
  function sampleByType(pool, n) {
    const eligible = pool.filter(q => q.type === 'single' || q.type === 'multi' || q.type === 'judge');
    if (!eligible.length) return [];
    n = Math.min(Math.max(1, n), eligible.length);
    const types = ['single', 'multi', 'judge'];
    const groups = types.map(t => shuffle(eligible.filter(q => q.type === t)));
    if (n === eligible.length) return groups.flat();
    const sizes = groups.map(g => g.length);
    const exact = sizes.map(s => s * n / eligible.length);
    const alloc = exact.map(Math.floor);
    let remain = n - alloc.reduce((a, b) => a + b, 0);
    const byRemain = exact.map((e, i) => [e - alloc[i], i]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    for (const i of byRemain) {
      if (remain <= 0) break;
      if (alloc[i] < sizes[i]) { alloc[i]++; remain--; }
    }
    for (let i = 0; i < alloc.length && remain > 0; i++) {
      if (alloc[i] < sizes[i]) { alloc[i]++; remain--; }
    }
    return groups.flatMap((g, i) => g.slice(0, alloc[i]));
  }

  // 考试时长：每题 90 秒（案例 540 秒），整卷封顶 3600 秒（规格 §3.1）
  const EXAM_CAP_SEC = 3600;
  function examDurationSec(questions, isCase = false) {
    const per = (isCase || (Array.isArray(questions) && questions.some(q => q.type === 'case'))) ? 540 : 90;
    return Math.min((Array.isArray(questions) ? questions.length : questions) * per, EXAM_CAP_SEC);
  }

  // 章级/整科考试：弹题数选择（规格 §7），预设 chips + 自定义，min 5
  function openExamCountDialog(scopeLabel, pool, onStart) {
    const max = pool.filter(q => q.type !== 'case').length;
    if (!max) return toast('该范围没有可考试的客观题');
    const min = max >= 5 ? 5 : 1;
    const presets = [...new Set([10, 20, 50, 100, max].filter(v => v <= max))];
    const defaultN = Math.min(20, max);
    modalEl.innerHTML = `
      <div class="sheet">
        <h3>${esc(scopeLabel)} · 考试</h3>
        <p class="muted">共 ${max} 道客观题可选；按每题 90 秒计时，最多 60 分钟。</p>
        <div class="chips" id="examPresets">
          ${presets.map(v => `<button class="chip${v === defaultN ? ' on' : ''}" data-act="exam-preset" data-n="${v}">${v === max ? `全部（${v} 题）` : `${v} 题`}</button>`).join('')}
        </div>
        <div class="row" style="margin-top:10px">
          <input id="examCustom" type="number" inputmode="numeric" min="${min}" max="${max}" placeholder="自定义 ${min} ~ ${max}" style="flex:1">
          <span class="muted" id="examHint"></span>
        </div>
        <div class="grid2" style="margin-top:14px">
          <button class="btn" data-act="close-modal">取消</button>
          <button class="btn primary" data-act="exam-start" data-min="${min}" data-max="${max}">开始考试</button>
        </div>
      </div>`;
    modalEl.hidden = false;
    modalEl._exam = { pool, onStart, n: defaultN };
    const input = $('#examCustom', modalEl);
    const hint = $('#examHint', modalEl);
    const sync = () => {
      const v = Number(input.value);
      const n = (input.value !== '' && v >= min && v <= max) ? v : modalEl._exam.n;
      hint.textContent = `${n} 题 · ${fmtTime(examDurationSec(n))}`;
    };
    input.addEventListener('input', () => {
      if (input.value !== '') $$('#examPresets .chip', modalEl).forEach(c => c.classList.remove('on'));
      sync();
    });
    sync();
  }

  function buildMockExam(bank, scopeQs) {
    if (bank.subject === 'case') {
      const pool = scopeQs || bank.questions.filter(matchesTrack);
      const picked = shuffle(pool).slice(0, 4);
      return { questions: picked, durationSec: examDurationSec(picked) };
    }
    if (scopeQs) {
      // 章级考试：范围固定，不再按必考/选考配比
      return { questions: sampleByType(scopeQs, scopeQs.length), durationSec: 0 };
    }
    const common = bank.questions.filter(q => (q.track || 'common') === 'common');
    const spec = bank.questions.filter(q => state.track === 'all' ? q.track !== 'common' : q.track === state.track);

    const pick = (arr, type, n) => shuffle(arr.filter(q => q.type === type)).slice(0, n);
    let singles = [...pick(common, 'single', 55), ...pick(spec, 'single', 25)];
    let multis = [...pick(common, 'multi', 15), ...pick(spec, 'multi', 5)];

    // If bank is still small, top up from remaining track-eligible questions without duplicating
    const used = new Set([...singles, ...multis].map(q => q.id));
    const eligible = bank.questions.filter(q => matchesTrack(q) && !used.has(q.id));
    if (singles.length < 80) singles.push(...pick(eligible, 'single', 80 - singles.length));
    if (multis.length < 20) multis.push(...pick(eligible, 'multi', 20 - multis.length));

    const questions = [...singles, ...multis];
    return { questions, durationSec: examDurationSec(questions) };
  }

  // ---------- events ----------
  document.addEventListener('click', async e => {
    if (e.target === modalEl) return closeModal();
    if (e.target === backBtn) {
      const to = backBtn.dataset.to;
      if (guardLeaveQuiz(to || '#/')) return;
      if ((location.hash || '').startsWith('#/quiz')) return leaveQuiz(to || '#/');
      if (to) navigate(to);
      else history.back();
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;

    if (act === 'go') {
      if (guardLeaveQuiz(el.dataset.to)) return;
      if ((location.hash || '').startsWith('#/quiz')) return leaveQuiz(el.dataset.to);
      return navigate(el.dataset.to);
    }
    if (act === 'close-modal') {
      const cb = cancelCb;
      closeModal();
      if (cb) cb();
      return;
    }
    if (act === 'exam-preset') {
      if (!modalEl._exam) return;
      modalEl._exam.n = Number(el.dataset.n);
      $$('#examPresets .chip', modalEl).forEach(c => c.classList.toggle('on', c === el));
      const inp = $('#examCustom', modalEl);
      if (inp) inp.value = '';
      $('#examHint', modalEl).textContent = `${modalEl._exam.n} 题 · ${fmtTime(examDurationSec(modalEl._exam.n))}`;
      return;
    }
    if (act === 'exam-start') {
      const ex = modalEl._exam;
      if (!ex) return;
      const inp = $('#examCustom', modalEl);
      const min = Number(el.dataset.min), max = Number(el.dataset.max);
      let n = ex.n;
      if (inp && inp.value !== '') {
        n = Number(inp.value);
        if (!Number.isInteger(n) || n < min || n > max) {
          inp.focus();
          return toast(`题数须为 ${min} ~ ${max} 的整数`);
        }
      }
      closeModal();
      return ex.onStart(n);
    }
    if (act === 'toggle-flag' && session) {
      const q = session.questions[session.idx];
      if (session.flagged[q.id]) delete session.flagged[q.id]; else session.flagged[q.id] = true;
      saveSessionSoon();
      return renderQuiz();
    }
    if (act === 'toggle-explain') {
      state.prefs.explainCollapsed = !state.prefs.explainCollapsed;
      saveState();
      return renderQuiz();
    }
    if (act === 'view-answer' && session) {
      // 空选看答案：揭示但不计对错、不进错题本（规格 §2.1）
      const q = session.questions[session.idx];
      session.viewed[q.id] = true;
      session.submitted[q.id] = true;
      saveSessionSoon();
      return renderQuiz();
    }
    if (act === 'confirm-ok') {
      const cb = confirmCb;
      closeModal();
      if (cb) cb();
      return;
    }
    if (act === 'resume-session') {
      if (session && !session.finished) { flushSession(); return navigate('#/quiz'); }
      const snap = pendingRestore || readSavedSession();
      if (!snap) return renderHome();
      renderLoading('恢复做题进度…');
      const restored = await restoreSession(snap);
      if (!restored) return renderHome();
      if (session.mode === 'exam' && session.endAt && Date.now() >= session.endAt && state.prefs.examAutoSubmit) {
        toast('离开期间考试时间已到，系统自动交卷');
        return finishExam();
      }
      return navigate('#/quiz');
    }
    if (act === 'discard-session') {
      session = null;
      stopTimer();
      clearSavedSession();
      return renderHome();
    }

    if (act === 'set-track') {
      state.track = el.dataset.track;
      saveState();
      return renderHome();
    }

    if (act === 'start-seq' || act === 'start-rand' || act === 'start-exam' || act === 'start-sub-wrong' || act === 'start-sub-fav' || act === 'start-chapter' || act === 'start-memorize' || act === 'restart-scope' || act === 'start-chapter-exam') {
      if (hasUnfinishedExam()) {
        openConfirm({
          title: '放弃未完成的模拟考？',
          body: '开始新练习将覆盖已保存的模拟考进度，此操作不可恢复。',
          ok: '放弃并开始', cancel: '取消',
          onOk: () => { session = null; stopTimer(); clearSavedSession(); el.click(); },
        });
        return;
      }
      const subj = el.dataset.subject;
      const bank = await loadSubject(subj);
      let qs = bank.questions.filter(matchesTrack);
      let title = bank.name;
      let mode = 'practice';
      let durationSec = 0;
      let fromWrong = false;
      let scope = null;      // 做题记忆范围
      let startIdx = 0;
      let memorize = false;
      const isChapter = act === 'start-chapter' || (act === 'start-memorize' && el.dataset.chapter) || (act === 'restart-scope' && el.dataset.chapter) || act === 'start-chapter-exam';

      if (isChapter) {
        // “章”= 教材的 part（如“第七章 …”），包含若干连续小节；以 part 下第一个小节 id 作为章的标识
        const chId = el.dataset.chapter;
        const chMeta = bank.chapters.find(c => c.id === chId);
        const partName = chMeta ? (chMeta.part || chMeta.section) : '';
        const inScope = q => {
          const c = bank.chapters.find(x => x.id === q.chapter);
          return c && (c.part || c.section) === partName;
        };
        qs = bank.questions.filter(q => inScope(q) && matchesTrack(q));
        title = partName + (act === 'start-memorize' ? ' · 背题' : '');
        scope = { kind: 'chapter', id: chId };

        if (act === 'start-chapter-exam') {
          // 章级考试：该章客观题范围内选题数
          const label = partName;
          if (subj === 'case') {
            const picked = shuffle(qs).slice(0, 4);
            return startSession({ title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name, questions: picked, durationSec: examDurationSec(picked, true) });
          }
          return openExamCountDialog(label, qs, n => {
            const examQs = sampleByType(qs, n);
            startSession({ title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name, questions: examQs, durationSec: examDurationSec(examQs) });
          });
        }
      } else if (act === 'start-seq' || act === 'start-memorize') {
        title = bank.name + (act === 'start-memorize' ? ' · 背题' : ' · 顺序');
        scope = { kind: 'subject', id: subj };
      } else if (act === 'start-rand') {
        qs = shuffle(qs).slice(0, subj === 'case' ? 4 : 20);
        title = bank.name + ' · 随机';
      } else if (act === 'start-exam') {
        const pool = bank.questions.filter(matchesTrack);
        const label = bank.name;
        if (bank.subject === 'case') {
          const picked = shuffle(pool).slice(0, 4);
          return startSession({ title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name, questions: picked, durationSec: examDurationSec(picked, true) });
        }
        return openExamCountDialog(label, pool, n => {
          const examQs = buildMockExam(bank).questions;
          startSession({
            title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name,
            questions: examQs, durationSec: examDurationSec(examQs),
          });
        });
      } else if (act === 'start-sub-wrong') {
        const set = new Set(state.wrong);
        qs = qs.filter(q => set.has(q.id));
        title = bank.name + ' · 错题';
        fromWrong = true;
      } else if (act === 'start-sub-fav') {
        const set = new Set(state.fav);
        qs = qs.filter(q => set.has(q.id));
        title = bank.name + ' · 收藏';
      }

      memorize = act === 'start-memorize';
      if (act === 'restart-scope' && !scope) scope = { kind: 'subject', id: subj };

      if (act === 'restart-scope') {
        // 重新练习：清掉该范围的做题记录，从第一题重新开始
        if (scope) {
          const n = qs.filter(q => state.history[q.id]).length;
          const go = () => {
            clearProgress(scope);
            qs.forEach(q => { delete state.history[q.id]; });
            saveState();
            startSession({ title, mode, subject: subj, subjectName: bank.name, questions: qs, durationSec, fromWrong, scope, memorize, startIdx: 0 });
          };
          if (!n) return go();
          openConfirm({
            title: '重新练习本章？',
            body: `将清除本章 ${n} 道题的做题记录（含正确率统计），从第 1 题重新开始。错题本中的题目保留。`,
            ok: '清除并重练', cancel: '取消',
            onOk: go,
          });
          return;
        }
        startIdx = 0;
      } else if (scope && (act === 'start-seq' || act === 'start-chapter')) {
        // 做题记忆：从上次停下的那一题继续；全部做完过则从头
        const rec = recallProgress(scope, qs);
        startIdx = rec.done ? 0 : rec.idx;
      }

      if (!qs.length) return toast('当前筛选下没有题目');
      startSession({ title, mode, subject: subj, subjectName: bank.name, questions: qs, durationSec, fromWrong, scope, memorize, startIdx });
      return;
    }

    if (act === 'pick' && session) {
      const q = session.questions[session.idx];
      const key = el.dataset.key;
      const subAttr = el.dataset.sub;
      if (subAttr !== undefined) {
        const si = Number(subAttr);
        const sub = q.subs[si];
        const map = (session.answers[q.id] = session.answers[q.id] || {});
        if (sub.type === 'multi') {
          const set = new Set((map[si] || '').split(''));
          if (set.has(key)) set.delete(key); else set.add(key);
          map[si] = Array.from(set).sort().join('');
        } else {
          map[si] = key;
          if (session.mode === 'practice') session.caseRevealed[`${q.id}_${si}`] = true;
        }
        return renderQuiz();
      }

      if (q.type === 'multi') {
        const set = new Set((session.answers[q.id] || '').split(''));
        if (set.has(key)) set.delete(key); else set.add(key);
        session.answers[q.id] = Array.from(set).sort().join('');
        return renderQuiz();
      } else {
        session.answers[q.id] = key;
        if (session.mode === 'practice') {
          session.submitted[q.id] = true;
          const ok = isCorrect(q, key);
          recordResult(q.id, ok, key, session.fromWrong);
          renderQuiz();
          if (ok && state.prefs.autoNext && session.idx < session.questions.length - 1) {
            setTimeout(() => {
              if (session && session.idx < session.questions.length - 1) {
                session.idx++;
                renderQuiz();
                window.scrollTo(0, 0);
              }
            }, 450);
          }
          return;
        }
        return renderQuiz();
      }
    }

    if (act === 'submit-multi' && session) {
      const q = session.questions[session.idx];
      const sel = session.answers[q.id] || '';
      if (!sel) return;
      session.submitted[q.id] = true;
      recordResult(q.id, isCorrect(q, sel), sel, session.fromWrong);
      return renderQuiz();
    }

    if (act === 'submit-case-multi' && session) {
      const q = session.questions[session.idx];
      const si = Number(el.dataset.sub);
      session.caseRevealed[`${q.id}_${si}`] = true;
      return renderQuiz();
    }

    if (act === 'reveal-sub' && session) {
      const q = session.questions[session.idx];
      session.caseRevealed[`${q.id}_${el.dataset.sub}`] = true;
      return renderQuiz();
    }

    if (act === 'toggle-scenario' && session) {
      const q = session.questions[session.idx];
      session.scenarioCollapsed[q.id] = !session.scenarioCollapsed[q.id];
      return renderQuiz();
    }

    if (act === 'mark-case' && session) {
      const q = session.questions[session.idx];
      const ok = el.dataset.ok === '1';
      session.submitted[q.id] = true;
      recordResult(q.id, ok, ok ? '掌握' : '待复习', session.fromWrong);
      toast(ok ? '已标记为掌握' : '已加入错题本');
      if (session.idx < session.questions.length - 1) {
        session.idx++;
        window.scrollTo(0, 0);
      }
      return renderQuiz();
    }

    if (act === 'memorize-mark' && session) {
      const q = session.questions[session.idx];
      const ok = el.dataset.ok === '1';
      recordResult(q.id, ok, ok ? '已记住' : '未记住', session.fromWrong);
      toast(ok ? '已标记为记住' : '已加入错题本');
      if (session.idx < session.questions.length - 1) {
        session.idx++;
        if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
        window.scrollTo(0, 0);
      }
      return renderQuiz();
    }

    if (act === 'remove-wrong') {
      const id = el.dataset.id;
      state.wrong = state.wrong.filter(x => x !== id);
      saveState();
      toast('已移出错题本');
      return renderQuiz();
    }

    if (act === 'prev' && session && session.idx > 0) {
      session.idx--;
      if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
      window.scrollTo(0, 0);
      return renderQuiz();
    }
    if (act === 'next' && session && session.idx < session.questions.length - 1) {
      session.idx++;
      if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
      window.scrollTo(0, 0);
      return renderQuiz();
    }
    if (act === 'open-sheet') return openSheet();
    if (act === 'exit-quiz' && session) {
      const to = session.backHash || '#/';
      session = null;
      clearSavedSession();
      return navigate(to);
    }    if (act === 'restart-or-exit' && session) {
      const s = session;
      openConfirm({
        title: '本套已完成',
        body: '重新练习将清除这一范围的答题记录并从第 1 题重来；也可以先返回。',
        ok: '重新练习', cancel: '返回',
        onOk: () => {
          if (s.scope) { clearProgress(s.scope); s.questions.forEach(q => { delete state.history[q.id]; }); saveState(); }
          startSession({ title: s.title, mode: 'practice', subject: s.subject, subjectName: s.subjectName, questions: s.questions, scope: s.scope, memorize: false, backHash: s.backHash });
        },
        onCancel: () => leaveQuiz(s.backHash || '#/'),
      });
      return;
    }
    if (act === 'jump' && session) {
      session.idx = Number(el.dataset.idx);
      closeModal();
      window.scrollTo(0, 0);
      return renderQuiz();
    }
    if (act === 'toggle-fav' && session) {
      toggleFav(session.questions[session.idx].id);
      return renderQuiz();
    }
    if (act === 'confirm-finish') return confirmFinishModal();
    if (act === 'do-finish') return finishExam();

    if (act === 'review-all' && lastResult) {
      session = { ...lastResult.session, mode: 'review', idx: 0, backHash: '#/result' };
      return navigate('#/quiz');
    }
    if (act === 'review-wrong' && lastResult) {
      const qs = lastResult.session.questions.filter(q => {
        if (q.type === 'case') return !gradeCaseQuestion(q, lastResult.session.answers[q.id], lastResult.session.caseChecks).ok;
        return !isCorrect(q, lastResult.session.answers[q.id]);
      });
      if (!qs.length) return;
      session = { ...lastResult.session, title: lastResult.subjectName + ' · 错题解析', mode: 'review', questions: qs, idx: 0, backHash: '#/result' };
      return navigate('#/quiz');
    }
    if (act === 'review-at' && lastResult) {
      session = { ...lastResult.session, mode: 'review', idx: Number(el.dataset.idx), backHash: '#/result' };
      return navigate('#/quiz');
    }

    if (act === 'open-record') return navigate('#/history/' + el.dataset.id);
    if (act === 'review-record') return openRecordReview(el.dataset.id, false);
    if (act === 'review-record-wrong') return openRecordReview(el.dataset.id, true);
    if (act === 'review-record-at') {
      openRecordReview(el.dataset.id, false);
      if (session) { session.idx = Number(el.dataset.idx); renderQuiz(); }
      return;
    }
    if (act === 'clear-history') {
      if (!confirm('确定清空全部历史记录？此操作不可撤销。')) return;
      state.records = [];
      saveState();
      toast('已清空历史');
      return renderHistory();
    }
    if (act === 'set-mastered') {
      const id = el.dataset.id;
      const e = state.wrongEntries[id];
      if (e) { e.mastered = el.dataset.ok === '1'; if (e.mastered) e.streak = Math.max(2, e.streak || 0); saveState(); }
      return renderCollection('wrong');
    }
    if (act === 'remove-wrong-entry') {
      state.wrong = state.wrong.filter(x => x !== el.dataset.id);
      delete state.wrongEntries[el.dataset.id];
      saveState();
      toast('已移出错题本');
      return renderCollection('wrong');
    }
    if (act === 'col-kind') {
      colKind = el.dataset.kind;
      colFilter = 'all';
      if ((location.hash || '') !== '#/collect') return navigate('#/collect');
      return renderCollection(colKind);
    }
    if (act === 'col-filter') {
      colFilter = el.dataset.val;
      return renderCollection(el.dataset.kind);
    }
    if (act === 'wrong-filter') {
      wrongFilter = el.dataset.val;
      return renderCollection('wrong');
    }
    if (act === 'start-col' || act === 'open-col-item') {
      const kind = el.dataset.kind;
      const ids = kind === 'wrong' ? state.wrong : state.fav;
      let items = ids.map(findQuestion).filter(Boolean);
      if (colFilter !== 'all') items = items.filter(q => q.subject === colFilter);
      if (kind === 'wrong' && wrongFilter !== 'all') {
        items = items.filter(q => wrongFilter === 'mastered' ? wrongEntry(q.id)?.mastered : !wrongEntry(q.id)?.mastered);
      }
      if (!items.length) return;
      startSession({
        title: kind === 'wrong' ? (wrongFilter === 'all' ? '错题本' : wrongFilter === 'mastered' ? '已掌握错题' : '未掌握错题') : '收藏夹',
        mode: 'practice',
        questions: items,
        startIdx: act === 'open-col-item' ? Number(el.dataset.idx) : 0,
        fromWrong: kind === 'wrong',
        backHash: `#/${kind}`,
      });
      return;
    }
    if (act === 'clear-wrong') {
      if (!confirm('确定清空错题本吗？')) return;
      let drop;
      if (colFilter === 'all') drop = new Set(state.wrong);
      else drop = new Set(allQuestions().filter(q => q.subject === colFilter).map(q => q.id));
      state.wrong = state.wrong.filter(id => !drop.has(id));
      drop.forEach(id => delete state.wrongEntries[id]);
      saveState();
      return renderCollection('wrong');
    }
    if (act === 'open-single') {
      const q = findQuestion(el.dataset.id);
      if (!q) return;
      startSession({ title: q.subjectName, mode: 'practice', questions: [q], backHash: '#/search' });
      return;
    }

    if (act === 'set-font') {
      state.prefs.fontSize = Number(el.dataset.px);
      saveState();
      applyPrefs();
      return renderSettings();
    }
    if (act === 'export-data') {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `核安全题库进度_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      return toast('已导出进度文件');
    }
    if (act === 'import-data') {
      const inp = $('#importFile');
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        try {
          const data = JSON.parse(await f.text());
          if (!data || typeof data !== 'object' || !data.history) throw new Error('格式不正确');
          state = { ...defaultState(), ...data, prefs: { ...defaultState().prefs, ...(data.prefs || {}) } };
          saveState();
          applyPrefs();
          toast('进度导入成功');
          renderSettings();
        } catch (err) {
          toast('导入失败：' + err.message);
        }
      };
      inp.click();
      return;
    }
    if (act === 'reset-data') {
      if (!confirm('确定清空所有做题记录、错题本、收藏夹和模拟考成绩？此操作不可撤销。')) return;
      state = defaultState();
      saveState();
      applyPrefs();
      toast('已清空全部记录');
      return renderSettings();
    }
  });

  document.addEventListener('change', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'toggle-pref') {
      state.prefs[el.dataset.key] = el.checked;
      saveState();
    } else if (el.dataset.act === 'kp-check' && session) {
      session.caseChecks[el.dataset.key] = el.checked;
      saveSessionSoon();
    }
  });

  document.addEventListener('input', e => {
    const el = e.target.closest('textarea[data-act="note"]');
    if (!el) return;
    state.notes[el.dataset.key] = el.value;
    saveState();
  });

  document.addEventListener('keydown', e => {
    if (!session || location.hash !== '#/quiz') return;
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowLeft' && session.idx > 0) { session.idx--; renderQuiz(); }
    else if (e.key === 'ArrowRight' && session.idx < session.questions.length - 1) { session.idx++; renderQuiz(); }
  });

  window.addEventListener('hashchange', render);

  // ---------- boot ----------
  applyPrefs();
  pendingRestore = readSavedSession();
  if (pendingRestore && pendingRestore.finished) pendingRestore = null;
  // 刷新/切后台/关页前把会话同步落地，保证续考不丢答案
  window.addEventListener('pagehide', flushSession);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSession();
  });
  if (!window.__SINGLE_FILE__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  render();
})();
