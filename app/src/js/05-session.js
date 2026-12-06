// ---------- active quiz session ----------
let session = null;
let examInterval = null;
let resumeInterval = null;
let lastResult = null;
let autoNextTimer = null;

function stopResumeTimer() {
  if (resumeInterval) {
    clearInterval(resumeInterval);
    resumeInterval = null;
  }
}

function startResumeTimer(endAt) {
  stopResumeTimer();
  if (!endAt) return;
  const tick = () => {
    const h = location.hash || '#/';
    if (h !== '#/' && h !== '') return stopResumeTimer();
    const el = $('.resume-time', appEl);
    if (!el) return stopResumeTimer();
    const left = Math.ceil((endAt - Date.now()) / 1000);
    if (left <= 0) {
      el.textContent = `超时 +${fmtTime(-left)}`;
      el.classList.add('overtime');
    } else {
      el.textContent = fmtTime(left);
      el.classList.toggle('overtime', left <= 600);
    }
  };
  tick();
  resumeInterval = setInterval(tick, 1000);
}

function cancelAutoNext() {
  if (autoNextTimer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = null;
  }
}

function isQuestionAnswered(q, s = session) {
  if (!s || !q) return false;
  const a = s.answers && s.answers[q.id];
  if (q.type === 'case') {
    if (a && Object.values(a).some(v => !!v)) return true;
    const prefix = q.id + '_';
    if (s.caseChecks && Object.keys(s.caseChecks).some(k => k.startsWith(prefix) && s.caseChecks[k])) return true;
    if (q.subs && q.subs.some((sub, si) => sub.type === 'short' && (state.notes[`${q.id}_${si}`] || '').trim())) return true;
    return false;
  }
  return !!a;
}

// ---------- session persistence (refresh / process restart resume) ----------
const SESSION_KEY = 'nuclear_qbank_session_v1';
let pendingRestore = null;
let sessionSaveTimer = null;

function saveSessionSoon() {
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(flushSession, 250);
}

function flushSession() {
  clearTimeout(sessionSaveTimer);
  try {
    if (!session || session.mode === 'review' || session.finished) { localStorage.removeItem(SESSION_KEY); return; }
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      v: 1,
      title: session.title, mode: session.mode, subject: session.subject,
      subjectName: session.subjectName, fromWrong: session.fromWrong,
      scope: session.scope, memorize: session.memorize,
      qrefs: session.questions.map(q => [q.subject || subjectOf(q.id) || session.subject, q.id]),
      idx: session.idx, answers: session.answers, submitted: session.submitted,
      caseRevealed: session.caseRevealed, caseChecks: session.caseChecks,
      caseMarked: session.caseMarked || {},
      flagged: session.flagged, viewed: session.viewed,
      scenarioCollapsed: session.scenarioCollapsed,
      startedAt: session.startedAt, durationSec: session.durationSec, endAt: session.endAt,
      examParts: session.examParts ? session.examParts.map(p => ({ key: p.key, label: p.label, per: p.per, count: p.qs.length })) : null,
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
  let restoredParts = null;
  if (Array.isArray(snap.examParts) && snap.examParts.length) {
    let off = 0;
    const built = snap.examParts.map(p => {
      const slice = questions.slice(off, off + (p.count || 0));
      off += (p.count || 0);
      return { key: p.key, label: p.label, per: p.per, qs: slice };
    });
    if (off === questions.length) restoredParts = built;
  }
  session = {
    title: snap.title || '继续练习', mode: snap.mode || 'practice',
    subject: snap.subject || '', subjectName: snap.subjectName || '',
    fromWrong: !!snap.fromWrong, questions,
    scope: snap.scope || null, memorize: !!snap.memorize,
    idx: Math.min(Math.max(0, snap.idx | 0), questions.length - 1),
    answers: snap.answers || {}, submitted: snap.submitted || {},
    caseRevealed: snap.caseRevealed || {}, caseChecks: snap.caseChecks || {},
    caseMarked: snap.caseMarked || {},
    flagged: snap.flagged || {}, viewed: snap.viewed || {},
    scenarioCollapsed: snap.scenarioCollapsed || {},
    startedAt: snap.startedAt || Date.now(), durationSec: snap.durationSec || 0,
    examParts: restoredParts,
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
  if (submitTopBtn) submitTopBtn.hidden = true;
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
  cancelAutoNext();
  stopResumeTimer();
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
    caseMarked: {},                  // 练习模式下手动标为掌握/复习 { [qid]: boolean }
    flagged: opts.flagged || {},     // 考试待检查标记 { [qid]: true }
    viewed: opts.viewed || {},       // 空选看答案（不计对错）{ [qid]: true }
    scenarioCollapsed: {},
    startedAt: Date.now(),
    durationSec: opts.durationSec || 0,
    examParts: opts.examParts || null,   // 官方组卷板块（整科考试）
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
  const subs = Array.isArray(q.subs) ? q.subs : [];
  const totalSubs = subs.length;
  if (!totalSubs) return { rightSubs: 0, totalSubs: 0, ok: false };
  let rightSubs = 0;
  subs.forEach((sub, si) => {
    if (sub.type === 'short') {
      const kps = sub.key_points || [];
      if (kps.length) {
        const hit = kps.filter((_, ki) => checksMap && checksMap[`${q.id}_${si}_${ki}`]).length;
        if (hit >= Math.ceil(kps.length * 0.6)) rightSubs++;
      } else if (checksMap && checksMap[`${q.id}_${si}_self`]) {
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
  stopResumeTimer();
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
      checks: caseChecksFor(q, session.caseChecks),
    })),
  });
  saveState();
  navigate('#/result');
}
