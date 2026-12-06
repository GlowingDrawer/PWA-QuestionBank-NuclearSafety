// ---------- PWA install prompt ----------
let deferredInstallPrompt = null;
let pwaInstalled = false;

function isStandalone() {
  return pwaInstalled ||
    !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
}

function canShowInstall() {
  return !window.__SINGLE_FILE__ && location.protocol.startsWith('http') && !isStandalone();
}

function installCardHtml() {
  if (!canShowInstall() || state.prefs.installDismissed) return '';
  return `
    <div class="card install-bar">
      <span class="install-ic" aria-hidden="true">${IC.download}</span>
      <span class="install-txt grow">安装到桌面</span>
      <button class="btn primary mini" type="button" data-act="install-app">安装</button>
      <button class="btn mini resume-drop" type="button" data-act="dismiss-install" aria-label="关闭">${IC.close}</button>
    </div>`;
}

function openInstallGuide() {
  const ua = navigator.userAgent || '';
  const isInApp = /MicroMessenger|QQ\//i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const step = isInApp
    ? '点右上角「···」→ 在浏览器中打开 → 添加到主屏幕'
    : isIOS
      ? '点底部「分享」图标 →「添加到主屏幕」→「添加」'
      : '点浏览器菜单 →「添加到主屏幕」或「安装应用」';
  modalEl.innerHTML = `
    <div class="sheet">
      <h3>安装到桌面</h3>
      <p class="muted" style="margin:8px 0 0">${step}</p>
      <div style="margin-top:14px">
        <button class="btn primary block" type="button" data-act="close-modal">知道了</button>
      </div>
    </div>`;
  modalEl.hidden = false;
  document.body.classList.add('modal-open');
}

function refreshInstallUI() {
  const h = location.hash || '#/';
  if (h === '#/' || h === '') renderHome();
  else if (h === '#/settings') renderSettings();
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
  // 整科考试按官方板块分区；其余按题型分区。保持原题序编号
  const groups = [];
  if (session.examParts) {
    let i = 0;
    session.examParts.forEach(p => {
      if (!p.qs.length) return;
      groups.push([p.label, p.qs.map(() => sheetCell(session.questions[i++], i - 1, isExam)), p.per]);
    });
  } else {
    const byType = new Map();
    session.questions.forEach((q, i) => {
      const t = q.type === 'case' ? 'case' : q.type;
      if (!byType.has(t)) { byType.set(t, []); groups.push([t, byType.get(t), null]); }
      byType.get(t).push(sheetCell(q, i, isExam));
    });
  }
  const groupHtml = groups.map(([t, cells, per]) => `
        <div class="sg-title">${TYPE_LABELS[t] || t}<span>${cells.length} 题${per ? ` · 每题 ${per} 分` : ''}</span></div>
        <div class="sheet-grid">${cells.join('')}</div>`).join('');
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
      ${isExam ? `<button class="btn primary block" type="button" data-act="confirm-finish">交卷并查看成绩</button>` : ''}
    </div>`;
  modalEl.hidden = false;
  document.body.classList.add('modal-open');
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
  document.body.classList.remove('modal-open');
}

function openConfirm(opts) {
  confirmCb = opts.onOk || null;
  cancelCb = opts.onCancel || null;
  modalEl.innerHTML = `
    <div class="sheet">
      <h3>${esc(opts.title)}</h3>
      <p class="muted" style="margin:6px 0 0">${esc(opts.body)}</p>
      <div class="grid2" style="margin-top:14px">
        <button class="btn" type="button" data-act="close-modal">${esc(opts.cancel || '取消')}</button>
        <button class="btn ${opts.danger ? 'danger-solid' : 'primary'}" type="button" data-act="confirm-ok">${esc(opts.ok || '确定')}</button>
      </div>
    </div>`;
  modalEl.hidden = false;
  document.body.classList.add('modal-open');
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
      <p class="muted" style="margin:6px 0 0">${unanswered ? `还有 ${unanswered} 题未作答，确定现在交卷吗？` : '全部题目已作答，确定交卷并评分吗？'}</p>
      <div class="grid2" style="margin-top:14px">
        <button class="btn" type="button" data-act="close-modal">继续答题</button>
        <button class="btn primary" type="button" data-act="do-finish">确认交卷</button>
      </div>
    </div>`;
  modalEl.hidden = false;
  document.body.classList.add('modal-open');
}
