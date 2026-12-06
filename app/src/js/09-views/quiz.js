// 解析收纳（规格 §8.1）：教辅页签头可点，答案区常驻，解析正文收起时保留一行预览；背题不折叠
function renderExplain(html, opts = {}) {
  const title = opts.title || '解析';
  const tabLabel = opts.tabLabel || (title === '解析' ? '答案解析' : title);
  const verdictHtml = opts.verdictHtml || '';
  const collapsed = !session.memorize && !!state.prefs.explainCollapsed;
  return `
    <div class="explain${collapsed ? ' collapsed' : ''}">
      <button class="explain-head" type="button" data-act="toggle-explain" aria-expanded="${!collapsed}">
        <span class="et">${IC.bulb}${esc(tabLabel)}</span>
        <span class="ec">${collapsed ? '展开' : '收起'} <i>${collapsed ? '⌄' : '⌃'}</i></span>
      </button>
      ${verdictHtml}
      <div class="explain-body">
        <div class="book-badge-row"><span class="book-badge">【${esc(title)}】</span></div>
        <div class="explain-text">${html}</div>
      </div>
    </div>`;
}

function renderChoiceOptions(q, selected, revealed, subIdx = null, viewed = false) {
  const isMulti = q.type === 'multi';
  const selSet = new Set(String(selected || '').split(''));
  const ansSet = new Set(String(q.answer || '').split(''));
  return `<div class="opts">${q.options.map((opt, i) => {
    const k = LETTERS[i];
    const cls = ['opt'];
    let mark = '';
    if (isMulti) cls.push('multi');
    if (revealed) {
      if (ansSet.has(k) && selSet.has(k)) { cls.push('right'); mark = '<span class="opt-mark" aria-label="正确">✓</span>'; }
      else if (ansSet.has(k) && !selSet.has(k)) {
        if (viewed) { cls.push('viewed'); mark = '<span class="opt-mark">答案</span>'; }
        else if (isMulti && selSet.size) { cls.push('missed'); mark = '<span class="opt-mark">漏选</span>'; }
        else { cls.push('right'); mark = '<span class="opt-mark">✓</span>'; }
      } else if (!ansSet.has(k) && selSet.has(k)) { cls.push('wrong'); mark = '<span class="opt-mark" aria-label="错误">✗</span>'; }
    } else if (selSet.has(k)) {
      cls.push('sel');
    }
    const subAttr = subIdx === null ? '' : ` data-sub="${subIdx}"`;
    return `<button class="${cls.join(' ')}" type="button" data-act="pick" data-key="${k}"${subAttr}${revealed ? ' disabled' : ''}><b>${k}</b><span class="opt-txt">${esc(opt)}</span>${mark}</button>`;
  }).join('')}</div>`;
}

function renderQuiz(animDir = '', justRevealed = false) {
  const q = session.questions[session.idx];
  const total = session.questions.length;
  setHeader(session.title, true, session.backHash);
  if (session.mode === 'exam' && !session.finished) startExamTimer();
  if (session.mode !== 'review') saveSessionSoon();
  if (session.scope) rememberProgress(session.scope, session.questions, session.idx);

  const isFav = state.fav.includes(q.id);
  const isWrong = state.wrong.includes(q.id);
  const inExam = session.mode === 'exam' && !session.finished;
  if (submitTopBtn) submitTopBtn.hidden = !inExam;
  const revealed = session.mode === 'review' || (session.mode === 'practice' && !!session.submitted[q.id]) || session.finished;
  const progressPct = total ? Math.round(((session.idx + 1) / total) * 100) : 0;
  const progressTrack = `<div class="q-progress-track" aria-hidden="true"><i style="width:${progressPct}%"></i></div>`;

  let bodyHtml = '';
  if (session.memorize && q.type !== 'case') {
    bodyHtml = renderMemorizeBody(q, progressTrack);
  } else if (q.type === 'case') {
    bodyHtml = renderCaseBody(q, session.memorize ? true : revealed, progressTrack);
  } else {
    const sel = session.answers[q.id] || '';
    const viewed = !!session.viewed[q.id];
    const ok = revealed && !viewed && isCorrect(q, sel);
    const tags = [
      `<span class="q-type-title">${TYPE_LABELS[q.type]}</span>`,
      q.origin === 'official'
        ? '<span class="tag official">官方样题</span>'
        : (q.track ? `<span class="tag ${q.track}">${TRACK_LABELS[q.track]}</span>` : ''),
      q.knowledge_point ? `<span class="muted">${esc(q.knowledge_point)}</span>` : '',
    ].filter(Boolean).join('');
    const verdict = viewed
      ? `<div class="verdict viewed"><span class="book-badge warn">【答案】</span><span>已看答案（不计对错）· 正确答案：${esc(q.answer)}</span></div>`
      : `<div class="verdict ${ok ? 'ok' : 'bad'}"><span class="book-badge">【答案】</span><span>${sel ? (ok ? '✓ 回答正确' : `✗ 回答错误（你的答案：${esc(sel)}）`) : '未作答'} · 正确答案：${esc(q.answer)}</span></div>`;

    bodyHtml = `
      <div class="card quiz-card">
        ${progressTrack}
        <div class="q-head">${tags}<span class="num"><b>${session.idx + 1}</b> / ${total}</span></div>
        <div class="stem">${esc(q.stem)}</div>
        ${renderChoiceOptions(q, sel, revealed, null, viewed)}
        ${!revealed && q.type === 'multi' && session.mode === 'practice' ? `
          <button class="btn primary block" type="button" style="margin-top:14px" data-act="submit-multi"${sel.length ? '' : ' disabled'}>确认答案</button>` : ''}
        ${revealed ? `
          <div class="feedback${justRevealed ? ' anim-in' : ''}">
            ${renderExplain(`${esc(q.explanation || '暂无解析')}${state.prefs.showSource && q.source_quote ? `<div class="src">教材原说明：${esc(q.source_quote)}${q.pages?.length ? `（P${q.pages[0]}-${q.pages[1]}）` : ''}</div>` : ''}`, { verdictHtml: verdict })}
            ${isWrong ? `<div style="margin-top:12px"><button class="btn mini soft" type="button" data-act="remove-wrong" data-id="${esc(q.id)}">移出错题本</button></div>` : ''}
          </div>` : ''}
      </div>`;
  }

  // 底部悬浮栏（规格 §8.2）：上一题 + 辅助操作 + 主按钮；答题卡 FAB 位于栏上方右下角
  const isLast = session.idx === total - 1;
  const isFlagged = !!session.flagged[q.id];

  let primary;
  if (inExam) {
    primary = isLast
      ? `<button class="btn primary" type="button" data-act="confirm-finish">交卷</button>`
      : `<button class="btn primary" type="button" data-act="next">下一题</button>`;
  } else if (session.memorize) {
    primary = isLast
      ? `<button class="btn primary" type="button" data-act="exit-quiz">完成</button>`
      : `<button class="btn primary" type="button" data-act="next">下一题</button>`;
  } else if (revealed) {
    primary = isLast
      ? `<button class="btn primary" type="button" data-act="restart-or-exit">重新练习</button>`
      : `<button class="btn primary" type="button" data-act="next">下一题</button>`;
  } else {
    primary = `<button class="btn primary" type="button" data-act="view-answer"${q.type === 'case' ? ' disabled' : ''}>查看答案</button>`;
  }

  const answeredCount = session.questions.filter(x => {
    const a = session.answers[x.id];
    return x.type === 'case' ? (a && Object.keys(a).length > 0) : !!a;
  }).length;

  appEl.innerHTML = `
    ${bodyHtml}
    <div class="kbd-hints" aria-hidden="true">
      <span><kbd>←</kbd><kbd>→</kbd>切题</span>
      <span><kbd>A</kbd>-<kbd>E</kbd>选答案</span>
      <span><kbd>Enter</kbd>确认/下一题</span>
      <span><kbd>G</kbd>答题卡</span>
      <span><kbd>S</kbd>收藏</span>
      ${inExam ? '<span><kbd>F</kbd>标旗</span>' : ''}
    </div>
    <button class="fab${isFlagged ? ' flagged' : ''}" type="button" data-act="open-sheet" aria-label="答题卡">
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
      <span>${answeredCount}/${total}</span>
    </button>
    <div class="bottombar">
      <div class="inner">
        <div class="bar-tools">
          ${inExam ? `<button class="bar-tool flag-btn${isFlagged ? ' on' : ''}" type="button" data-act="toggle-flag" aria-label="标记待检查" aria-pressed="${isFlagged}" title="标记待检查">${IC.flag}<span>${isFlagged ? '已标' : '标旗'}</span></button>` : ''}
          <button class="bar-tool${isFav ? ' on' : ''}" type="button" data-act="toggle-fav" aria-label="${isFav ? '取消收藏' : '收藏'}" aria-pressed="${isFav}" title="${isFav ? '取消收藏' : '收藏'}">${isFav ? IC.starFill : IC.star}<span>${isFav ? '已藏' : '收藏'}</span></button>
        </div>
        <div class="bar-actions">
          <button class="btn pill-outline" type="button" data-act="prev"${session.idx === 0 ? ' disabled' : ''}>上一题</button>
          ${primary}
        </div>
      </div>
    </div>`;
  if (animDir) {
    const card = $('.quiz-card', appEl);
    if (card) card.classList.add('anim-' + animDir);
  }
}

// 背题模式：题干 + 仅高亮正确答案 + 解析，一次性全部展示，不需要作答
function renderMemorizeBody(q, progressTrack = '') {
  const ansSet = new Set(String(q.answer || '').split(''));
  const opts = q.options.map((opt, i) => {
    const k = LETTERS[i];
    const hit = ansSet.has(k);
    return `<div class="opt${hit ? ' right' : ' dim'}${q.type === 'multi' ? ' multi' : ''}"><b>${k}</b><span class="opt-txt">${esc(opt)}</span>${hit ? '<span class="opt-mark">✓</span>' : ''}</div>`;
  }).join('');
  // 正确选项的原文，便于一眼记住答案
  const answerText = q.options
    .map((opt, i) => (ansSet.has(LETTERS[i]) ? `${LETTERS[i]}. ${opt}` : ''))
    .filter(Boolean)
    .join('　');
  return `
    <div class="card quiz-card">
      ${progressTrack}
      <div class="q-head">
        <span class="tag">背题</span>
        <span class="q-type-title">${TYPE_LABELS[q.type]}</span>
        ${q.origin === 'official' ? '<span class="tag official">官方样题</span>' : (q.track ? `<span class="tag ${q.track}">${TRACK_LABELS[q.track]}</span>` : '')}
        <span class="num"><b>${session.idx + 1}</b> / ${session.questions.length}</span>
      </div>
      <div class="stem">${esc(q.stem)}</div>
      <div class="opts">${opts}</div>
      <div class="feedback">
        ${renderExplain(esc(q.explanation || '暂无解析') + (state.prefs.showSource && q.source_quote ? `<div class="src">教材原说明：${esc(q.source_quote)}${q.pages?.length ? `（P${q.pages[0]}-${q.pages[1]}）` : ''}</div>` : ''), {
          verdictHtml: `<div class="verdict ok"><span class="book-badge">【答案】</span><span>正确答案：${esc(q.answer)}</span></div><div style="margin-bottom:6px;color:var(--text-2)">${esc(answerText)}</div>`,
        })}
      </div>
      <div class="grid2" style="margin-top:12px">
        <button class="btn" type="button" data-act="memorize-mark" data-ok="0">没记住（入错题本）</button>
        <button class="btn primary" type="button" data-act="memorize-mark" data-ok="1">已记住</button>
      </div>
    </div>`;
}

function renderCaseBody(q, allRevealed, progressTrack = '') {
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
              ${sub.explanation
                ? renderExplain(esc(sub.explanation), { verdictHtml: `<div class="verdict ${ok ? 'ok' : 'bad'}"><span class="book-badge">【答案】</span><span>${sel ? (ok ? '✓ 回答正确' : `✗ 回答错误（你的答案：${esc(sel)}）`) : '未作答'} · 正确答案：${esc(sub.answer)}</span></div>` })
                : `<div class="verdict ${ok ? 'ok' : 'bad'}"><span class="book-badge">【答案】</span><span>${sel ? (ok ? '✓ 回答正确' : `✗ 回答错误（你的答案：${esc(sel)}）`) : '未作答'} · 正确答案：${esc(sub.answer)}</span></div>`}
            </div>` : ''}
        </div>`;
    }
  }).join('');

  return `
    <div class="card quiz-card">
      ${progressTrack}
      <div class="q-head">
        <span class="q-type-title">案例分析</span>
        ${q.origin === 'official' ? '<span class="tag official">官方样题</span>' : (q.track ? `<span class="tag ${q.track}">${TRACK_LABELS[q.track]}</span>` : '')}
        <span class="num"><b>${session.idx + 1}</b> / ${session.questions.length}</span>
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
