function resumeCardHtml() {
  const live = session && !session.finished ? session : null;
  const rs = pendingRestore || live;
  if (!rs) return '';
  const isExam = rs.mode === 'exam';
  const total = rs.qrefs ? rs.qrefs.length : rs.questions.length;
  const answered = Object.values(rs.answers || {}).filter(v => v && (typeof v === 'string' ? v.length > 0 : Object.values(v).some(Boolean))).length;
  const endAt = rs.endAt || 0;
  const left = isExam && endAt ? Math.ceil((endAt - Date.now()) / 1000) : 0;
  const timeBadge = isExam && endAt
    ? `<span class="resume-time${left <= 600 ? ' overtime' : ''}">${left <= 0 ? `超时 +${fmtTime(-left)}` : fmtTime(left)}</span>`
    : '';
  const pct = total ? Math.round((answered / total) * 100) : 0;
  return `
    <div class="card resume">
      <div class="resume-row">
        <div class="grow">
          <div class="resume-title">
            <span class="resume-dot" aria-hidden="true"></span>
            <span>${isExam ? '继续模拟考' : '继续上次练习'}</span>
            ${timeBadge}
          </div>
          <div class="resume-meta">${esc(rs.title || '')} · 已答 ${answered}/${total}</div>
        </div>
        <div class="resume-acts">
          <button class="btn primary mini" type="button" data-act="resume-session">继续</button>
          <button class="btn mini resume-drop" type="button" data-act="discard-session" aria-label="放弃进度" title="放弃进度">${IC.close}</button>
        </div>
      </div>
      <div class="resume-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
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
  let allBanksReady = true;
  let sumTotal = 0, sumDone = 0, sumRight = 0;
  const subjectCards = bankIndex.subjects.map(s => {
    const b = banks[s.id];
    const qs = b ? b.questions.filter(matchesTrack) : null;
    if (!qs) allBanksReady = false;
    const done = qs ? qs.filter(q => state.history[q.id]).length : 0;
    const right = qs ? qs.filter(q => state.history[q.id]?.ok).length : 0;
    if (qs) { sumTotal += qs.length; sumDone += done; sumRight += right; }
    const pct = qs && qs.length ? Math.round((done / qs.length) * 100) : 0;
    const acc = done ? Math.round((right / done) * 100) : 0;
    const types = s.id === 'case'
      ? `${qs ? qs.length : s.count} 个案例`
      : (qs
        ? `${qs.filter(q => q.type === 'single').length} 单选 · ${qs.filter(q => q.type === 'multi').length} 多选`
        : `${s.types?.single || 0} 单选 · ${s.types?.multi || 0} 多选`);
    const statsHtml = qs
      ? `<span class="done-wrap"><span class="done-box">${done}</span><span class="done-sub">已练 / ${qs.length} 题</span></span>
         <span class="acc-wrap">正确率 <b>${done ? acc + '%' : '-'}</b></span>`
      : `<span class="skel" style="width:110px;height:20px"></span>
         <span class="skel" style="width:80px;height:14px"></span>`;
    const barHtml = qs
      ? `<div class="bar"><i style="width:${pct}%"></i></div>`
      : `<div class="skel" style="display:block;height:6px;margin-top:10px;border-radius:99px"></div>`;
    return `
      <div class="card subject" role="button" tabindex="0" data-act="go" data-to="#/subject/${s.id}">
        <div class="row">
          <span class="subj-ic ${esc(s.id)}">${IC[s.id] || IC.law}</span>
          <div class="grow">
            <h2>${esc(s.name)}</h2>
            <div class="muted">${types}</div>
          </div>
          ${qs ? `<span class="pct-pill">${pct}%</span>` : ''}
          <span class="chev">${IC.chev}</span>
        </div>
        <div class="stats">${statsHtml}</div>
        ${barHtml}
      </div>`;
  }).join('');

  const activeWrong = state.wrong.filter(id => !state.wrongEntries[id]?.mastered).length;
  const overallAcc = sumDone ? Math.round((sumRight / sumDone) * 100) : 0;
  const overviewHtml = `
    <div class="card overview-bar">
      <div class="ov-item">
        <span class="ov-val">${allBanksReady ? `${sumDone}<span class="muted" style="font-weight:500">/${sumTotal}</span>` : '<span class="skel" style="width:64px;height:20px"></span>'}</span>
        <span class="ov-lbl">总刷题进度</span>
      </div>
      <div class="ov-item">
        <span class="ov-val ${sumDone ? (overallAcc >= 80 ? 'ok' : overallAcc < 60 ? 'bad' : '') : ''}">${allBanksReady ? (sumDone ? `${overallAcc}%` : '-') : '<span class="skel" style="width:46px;height:20px"></span>'}</span>
        <span class="ov-lbl">综合正确率</span>
      </div>
      <div class="ov-item">
        <span class="ov-val ${activeWrong ? 'bad' : ''}">${activeWrong}</span>
        <span class="ov-lbl">待攻克错题</span>
      </div>
    </div>`;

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
        return `<div class="row recent-row" role="button" tabindex="0" data-act="open-record" data-id="${esc(r.id)}">
          <div class="grow">
            <div><span class="tag${r.mode === 'exam' ? ' official' : ''}">${label}</span>${esc(r.title || r.subjectName || '')}</div>
            <div class="muted">${fmtDate(r.ts)} · ${r.correct}/${r.answered} 题 · 用时 ${fmtTime(r.durationSec)}</div>
          </div>
          <b style="font-variant-numeric:tabular-nums;color:${pct >= 90 ? 'var(--ok)' : pct >= 60 ? 'var(--text)' : 'var(--bad)'}">${pct}%</b>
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
    ${installCardHtml()}
    <div class="card track-row">
      <span class="track-label">专业组</span>
      <div class="seg compact">
        ${trackOpts.map(([k, label]) => `<button type="button" class="${state.track === k ? 'on' : ''}" aria-pressed="${state.track === k}" data-act="set-track" data-track="${k}">${label.replace('专业组', '')}</button>`).join('')}
      </div>
    </div>

    ${overviewHtml}
    ${subjectCards}
    ${recentHtml}
    ${noticeHtml}
  `;

  // 首页续考横幅 1 秒原地倒计时（不重绘整个首页 DOM）
  const liveSess = session && !session.finished ? session : null;
  const rs = pendingRestore || liveSess;
  if (rs && rs.mode === 'exam' && rs.endAt) startResumeTimer(rs.endAt);
  else stopResumeTimer();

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
      <div class="exam-spec-bar"><span class="spec-badge" aria-hidden="true">!</span><span>2024 大纲：${examDesc}</span></div>
      <div class="mode-grid">
        <button class="mode" type="button" data-act="start-seq" data-subject="${bank.subject}">
          <span class="ic">${IC.play}</span><span class="t">顺序</span>${subjRecall.idx > 0 ? `<em>续 ${subjRecall.idx + 1}</em>` : ''}
        </button>
        <button class="mode" type="button" data-act="start-memorize" data-subject="${bank.subject}">
          <span class="ic">${IC.book}</span><span class="t">背题</span>
        </button>
        <button class="mode" type="button" data-act="start-rand" data-subject="${bank.subject}">
          <span class="ic">${IC.shuffle}</span><span class="t">随机</span>
        </button>
        <button class="mode" type="button" data-act="start-exam" data-subject="${bank.subject}">
          <span class="ic">${IC.clock}</span><span class="t">考试</span>
        </button>
      </div>
      ${wrongCount || favCount || (qs.length - undoneCount) ? `
      <div class="mode-chips">
        ${wrongCount ? `<button class="chip bad" type="button" data-act="start-sub-wrong" data-subject="${bank.subject}">✗ 错题重练 ${wrongCount}</button>` : ''}
        ${favCount ? `<button class="chip warn" type="button" data-act="start-sub-fav" data-subject="${bank.subject}">★ 收藏练习 ${favCount}</button>` : ''}
        ${qs.length - undoneCount ? `<button class="chip bad" type="button" data-act="restart-scope" data-subject="${bank.subject}">↺ 重新练习本科</button>` : ''}
      </div>` : ''}
    </div>

    ${groups.length ? `
      <div class="part-title"><span><i class="part-dot" aria-hidden="true"></i>按章练习</span><span>共 ${groups.length} 章 · ${qs.length} 题</span></div>
      <div class="chapter-group">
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
                <div class="row" style="align-items:flex-start">
                  <div class="t grow" role="button" tabindex="0" data-act="start-chapter" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">${esc(g.part)}</div>
                  <span class="muted" style="font-variant-numeric:tabular-nums;flex:none">${pct}%</span>
                </div>
                <div class="muted" style="margin-top:4px">
                  ${trackTag}
                  ${pageTag ? `<span>${pageTag}</span> · ` : ''}已练 ${g.done}/${g.count}
                  ${resumeHint}
                </div>
                <div class="progress"><i style="width:${pct}%"></i></div>
                <div class="chapter-actions">
                  <button class="btn mini soft" type="button" data-act="start-chapter" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">${g.done && g.resumeAt > 0 ? '继续' : '练习'}</button>
                  <button class="btn mini" type="button" data-act="start-memorize" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">背题</button>
                  <button class="btn mini" type="button" data-act="start-chapter-exam" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">考试</button>
                  ${g.done ? `<button class="btn mini danger" type="button" data-act="restart-scope" data-subject="${bank.subject}" data-chapter="${esc(g.firstId)}">重新练习</button>` : ''}
                </div>
              </div>
            </div>`;
        }).join('')}
      </div>` : `<div class="card"><div class="empty"><div class="empty-ic">${IC.inbox}</div><div>当前专业组下暂无题目，请先生成题库或切换专业组。</div></div></div>`}
  `;
}
