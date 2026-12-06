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
    theme: 'auto',             // auto | light | dark
    style: 'teal',             // teal | warm | classic（正交于明暗模式）
    autoNext: false,
    showSource: true,
    explainCollapsed: false,   // 解析默认收起（全局记忆，规格 §8.1）
    examAutoSubmit: false,     // 到时自动交卷（规格 §10.2：默认关）
    installDismissed: false,   // 首页安装横幅是否已关闭
  },
});

function normalizeState(parsed) {
  const base = defaultState();
  if (!parsed || typeof parsed !== 'object') return base;
  return {
    ...base,
    ...parsed,
    prefs: { ...base.prefs, ...(parsed.prefs && typeof parsed.prefs === 'object' ? parsed.prefs : {}) },
    history: parsed.history && typeof parsed.history === 'object' ? parsed.history : {},
    wrong: Array.isArray(parsed.wrong) ? parsed.wrong : [],
    wrongEntries: parsed.wrongEntries && typeof parsed.wrongEntries === 'object' ? parsed.wrongEntries : {},
    fav: Array.isArray(parsed.fav) ? parsed.fav : [],
    notes: parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {},
    exams: Array.isArray(parsed.exams) ? parsed.exams : [],
    records: Array.isArray(parsed.records) ? parsed.records : [],
    progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

let state = loadState();
let stateSaveTimer = null;
function flushState() {
  clearTimeout(stateSaveTimer);
  stateSaveTimer = null;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    toast('本地存储空间不足，进度未能保存');
  }
}
function saveState() {
  clearTimeout(stateSaveTimer);
  stateSaveTimer = setTimeout(flushState, 16);
}

function applyPrefs() {
  document.documentElement.style.fontSize = (state.prefs.fontSize || 16) + 'px';
  const th = state.prefs.theme || 'auto';
  if (th === 'light' || th === 'dark') {
    document.documentElement.setAttribute('data-theme', th);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const st = state.prefs.style || 'teal';
  if (st === 'warm' || st === 'classic') {
    document.documentElement.dataset.style = st;
  } else {
    document.documentElement.dataset.style = 'teal';
  }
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
function caseChecksFor(q, allChecks) {
  if (!allChecks || q.type !== 'case') return null;
  const prefix = q.id + '_';
  const out = {};
  for (const [k, v] of Object.entries(allChecks)) {
    if (k.startsWith(prefix) && v) out[k] = true;
  }
  return Object.keys(out).length ? out : null;
}

function recordPracticeHistory() {
  const s = session;
  if (!s || s.mode !== 'practice' || s.memorize || s.finished) return;
  const answered = s.questions.filter(q => s.submitted[q.id]);
  if (!answered.length) return;
  let correct = 0;
  answered.forEach(q => {
    if (q.type === 'case') {
      const marked = s.caseMarked && s.caseMarked[q.id];
      if (marked !== undefined) { if (marked) correct++; }
      else if (gradeCaseQuestion(q, s.answers[q.id], s.caseChecks).ok) correct++;
    } else if (isCorrect(q, s.answers[q.id]) && !s.viewed[q.id]) {
      correct++;
    }
  });
  addHistoryRecord({
    mode: 'practice',
    subject: s.subject, subjectName: s.subjectName, scope: s.scope, title: s.title, track: state.track,
    correct, answered: answered.length, count: s.questions.length,
    durationSec: Math.round((Date.now() - s.startedAt) / 1000),
    snapshot: s.questions.map(q => ({ qid: q.id, ans: s.answers[q.id] || null, checks: caseChecksFor(q, s.caseChecks) })),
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

// ---------- 做题记忆：每个范围（科目 / 章）记住上次练到哪 ----------
// 存题目 id 而非下标，题库更新后题序变化也不会错位。
function progressKey(scope) {
  return scope.kind === 'subject' ? `s:${scope.id}` : `c:${scope.id}`;
}

function rememberProgress(scope, questions, idx) {
  const q = questions[idx];
  if (!q) return;
  state.progress = state.progress || {};
  const key = progressKey(scope);
  if (state.progress[key]?.qid === q.id) return;
  state.progress[key] = { qid: q.id, ts: Date.now() };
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
