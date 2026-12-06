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
function openRecordReview(id, onlyWrong, startIdx = 0) {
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
    subject: r.subject, subjectName: r.subjectName, questions: list,
    idx: Math.min(Math.max(0, startIdx | 0), list.length - 1),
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
        ${r.overtimeSec ? `<span style="color:var(--bad)">超时 <b>${fmtTime(r.overtimeSec)}</b></span>` : ''}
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
