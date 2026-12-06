function updateTabbar(hash) {
  const show = TABS.some(t => t.match(hash));
  const isQuiz = hash.startsWith('#/quiz');
  tabbarEl.hidden = !show;
  // 顶栏右侧去重：Tab 页用底栏；答题页为答题卡；其余详情页为设置齿轮
  menuBtn.hidden = show || isQuiz;
  if (sheetTopBtn) {
    sheetTopBtn.hidden = !isQuiz;
    if (!isQuiz) sheetTopBtn.classList.remove('flagged');
  }
  document.body.classList.toggle('with-tabbar', show);
  if (!show) return;
  if (!tabbarEl.childElementCount) {
    tabbarEl.innerHTML = `<div class="tabbar-inner">${TABS.map(t =>
      `<button class="tab" type="button" data-act="go" data-to="${t.to}"><span class="ic">${t.ic}</span><span>${t.label}</span></button>`).join('')}</div>`;
  }
  $$('.tab', tabbarEl).forEach((el, i) => {
    const on = TABS[i].match(hash);
    el.classList.toggle('on', on);
    if (on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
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

// ---------- route transition helpers ----------
let lastRouteHash = '';
function routeDepth(h) {
  if (!h || h === '#/' || h === '#/collect' || h === '#/wrong' || h === '#/fav' || h === '#/history' || h === '#/search' || h === '#/settings') return 0;
  if (h.startsWith('#/subject/') || h.startsWith('#/history/')) return 1;
  if (h === '#/quiz') return 2;
  if (h === '#/result') return 3;
  return 1;
}

function playPageAnim(cls) {
  appEl.classList.remove('page-push', 'page-pop', 'page-fade');
  if (!cls) return;
  void appEl.offsetWidth;
  appEl.classList.add(cls);
}

function scrollTopIfNeeded() {
  if (window.scrollY > 0) window.scrollTo(0, 0);
}

appEl.addEventListener('animationend', e => {
  if (e.target === appEl) appEl.classList.remove('page-push', 'page-pop', 'page-fade');
});

async function render() {
  cancelAutoNext();
  closeModal();
  const hash = location.hash || '#/';
  const prevHash = lastRouteHash;
  lastRouteHash = hash;
  const isRouteChange = !!prevHash && prevHash !== hash;
  const prevDepth = routeDepth(prevHash);
  const nextDepth = routeDepth(hash);
  const pageAnim = !isRouteChange || hash === '#/quiz'
    ? ''
    : (nextDepth > prevDepth ? 'page-push' : nextDepth < prevDepth ? 'page-pop' : 'page-fade');

  if (!hash.startsWith('#/quiz')) stopTimer();
  if (hash !== '#/' && hash !== '') stopResumeTimer();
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
      renderQuiz(isRouteChange ? (nextDepth > prevDepth ? 'next' : 'enter') : '');
    } else if (hash === '#/result') {
      if (!lastResult) return navigate('#/');
      renderResult();
    } else if (hash === '#/collect' || hash === '#/wrong' || hash === '#/fav') {
      if (hash === '#/wrong') colKind = 'wrong';
      if (hash === '#/fav') colKind = 'fav';
      if (!allLoaded) renderLoading(colKind === 'wrong' ? '错题本' : '收藏夹');
      await loadAllSubjects();
      renderCollection(colKind);
    } else if (hash === '#/search') {
      if (!allLoaded) renderLoading('全库搜索');
      await loadAllSubjects();
      renderSearch();
    } else if (hash === '#/history') {
      renderHistory();
    } else if (hash.startsWith('#/history/')) {
      if (!allLoaded) renderLoading('记录复盘');
      await loadAllSubjects();
      renderHistoryDetail(hash.slice('#/history/'.length));
    } else if (hash === '#/settings') {
      renderSettings();
    } else {
      navigate('#/');
      return;
    }
    if (isRouteChange) {
      scrollTopIfNeeded();
      if (pageAnim) playPageAnim(pageAnim);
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
