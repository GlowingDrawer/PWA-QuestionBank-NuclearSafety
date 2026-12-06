// ---------- events ----------
document.addEventListener('click', async e => {
  if (e.target === modalEl) return closeModal();
  if (e.target.closest && e.target.closest('#backBtn')) {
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
    const flagged = !!session.flagged[q.id];
    saveSessionSoon();
    el.classList.toggle('on', flagged);
    el.setAttribute('aria-pressed', String(flagged));
    el.innerHTML = `${IC.flag}<span>${flagged ? '已标' : '标旗'}</span>`;
    if (sheetTopBtn) sheetTopBtn.classList.toggle('flagged', flagged);
    return;
  }
  if (act === 'toggle-explain') {
    state.prefs.explainCollapsed = !state.prefs.explainCollapsed;
    saveState();
    const collapsed = !!state.prefs.explainCollapsed;
    $$('.explain', appEl).forEach(box => {
      box.classList.toggle('collapsed', collapsed);
      const head = $('.explain-head', box);
      if (head) head.setAttribute('aria-expanded', String(!collapsed));
      const ec = $('.explain-head .ec', box);
      if (ec) ec.innerHTML = `${collapsed ? '展开' : '收起'} <i>${collapsed ? '⌄' : '⌃'}</i>`;
    });
    return;
  }
  if (act === 'view-answer' && session) {
    // 空选看答案：揭示但不计对错、不进错题本（规格 §2.1）
    const q = session.questions[session.idx];
    session.viewed[q.id] = true;
    session.submitted[q.id] = true;
    saveSessionSoon();
    return renderQuiz('', true);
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
    stopResumeTimer();
    stopTimer();
    clearSavedSession();
    return renderHome();
  }

  if (act === 'set-track') {
    state.track = el.dataset.track;
    saveState();
    return renderHome();
  }
  if (act === 'install-app') {
    if (deferredInstallPrompt) {
      const ev = deferredInstallPrompt;
      deferredInstallPrompt = null;
      ev.prompt();
      const choice = await ev.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') {
        pwaInstalled = true;
        toast('已安装到桌面');
        refreshInstallUI();
      }
      return;
    }
    return openInstallGuide();
  }
  if (act === 'dismiss-install') {
    state.prefs.installDismissed = true;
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
          if (!picked.length) return toast('该章暂无可考试的案例');
          const dur = examDurationSec(picked, true);
          openConfirm({
            title: `${label} · 案例考试`,
            body: `从本章抽取 ${picked.length} 个案例，限时 ${fmtTime(dur)}（按每案例 9 分钟计，上限 60 分钟）。每案例含选择与问答题，支持要点自检评分。`,
            ok: '开始考试', cancel: '取消',
            onOk: () => startSession({
              title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name,
              questions: picked, durationSec: dur,
            }),
          });
          return;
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
      const label = bank.name;
      if (bank.subject === 'case') {
        const built = buildMockExam(bank);
        if (!built.questions.length) return toast('当前专业组下没有可考试的案例');
        const trackName = state.track === 'all' ? '全部' : TRACK_LABELS[state.track];
        openConfirm({
          title: '案例分析模拟考 · 官方规则',
          body: `按 2024 年版考试大纲组卷：从${trackName}专业组抽取 ${built.questions.length} 个案例，满分 ${OFFICIAL_CASE.full} 分、${OFFICIAL_CASE.pass} 分及格，限时 ${OFFICIAL_CASE.minutes} 分钟。每案例含选择与问答题，支持要点自检评分。`,
          ok: '开始考试', cancel: '取消',
          onOk: () => startSession({
            title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name,
            questions: built.questions, durationSec: built.durationSec,
          }),
        });
        return;
      }
      // 整科考试严格按官方规则组卷（100 题 / 120 分 / 150 分钟），不选题数
      const built = buildMockExam(bank);
      if (!built.questions.length) return toast('当前专业组下没有可考试的题目');
      openConfirm({
        title: '全真模拟考 · 官方规则',
        body: `按 2024 年版考试大纲组卷：必考 70 题（单选 55 + 多选 15）+ ${state.track === 'all' ? '全部' : TRACK_LABELS[state.track]}专业组 30 题（单选 25 + 多选 5），共 100 题、满分 120 分、72 分及格，限时 150 分钟。单选 1 分，多选 2 分，错选少选均不得分。`,
        ok: '开始考试', cancel: '取消',
        onOk: () => startSession({
          title: label + ' · 模拟考', mode: 'exam', subject: subj, subjectName: bank.name,
          questions: built.questions, durationSec: built.durationSec, examParts: built.parts,
        }),
      });
      return;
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
        const isCh = scope.kind === 'chapter';
        openConfirm({
          title: isCh ? '重新练习本章？' : '重新练习本科？',
          body: `将清除${isCh ? '本章' : '本科'} ${n} 道题的做题记录（含正确率统计），从第 1 题重新开始。错题本中的题目保留。`,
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
        const val = Array.from(set).sort().join('');
        if (val) map[si] = val; else delete map[si];
        if (!Object.keys(map).length) delete session.answers[q.id];
      } else {
        map[si] = key;
        if (session.mode === 'practice') session.caseRevealed[`${q.id}_${si}`] = true;
      }
      return renderQuiz();
    }

    if (q.type === 'multi') {
      const set = new Set((session.answers[q.id] || '').split(''));
      if (set.has(key)) set.delete(key); else set.add(key);
      const val = Array.from(set).sort().join('');
      if (val) session.answers[q.id] = val; else delete session.answers[q.id];
      return renderQuiz();
    } else {
      session.answers[q.id] = key;
      if (session.mode === 'practice') {
        session.submitted[q.id] = true;
        const ok = isCorrect(q, key);
        recordResult(q.id, ok, key, session.fromWrong);
        renderQuiz('', true);
        if (ok && state.prefs.autoNext && session.idx < session.questions.length - 1) {
          cancelAutoNext();
          const curSession = session;
          const curIdx = session.idx;
          autoNextTimer = setTimeout(() => {
            autoNextTimer = null;
            if (session === curSession && session.idx === curIdx && location.hash === '#/quiz' && modalEl.hidden && session.idx < session.questions.length - 1) {
              session.idx++;
              scrollTopIfNeeded();
              renderQuiz('next');
            }
          }, 420);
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
    return renderQuiz('', true);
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
    session.caseMarked = session.caseMarked || {};
    session.caseMarked[q.id] = ok;
    recordResult(q.id, ok, ok ? '掌握' : '待复习', session.fromWrong);
    toast(ok ? '已标记为掌握' : '已加入错题本');
    if (session.idx < session.questions.length - 1) {
      session.idx++;
      scrollTopIfNeeded();
      return renderQuiz('next');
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
      scrollTopIfNeeded();
      return renderQuiz('next');
    }
    return renderQuiz();
  }

  if (act === 'remove-wrong') {
    const id = el.dataset.id;
    state.wrong = state.wrong.filter(x => x !== id);
    delete state.wrongEntries[id];
    saveState();
    toast('已移出错题本');
    return renderQuiz();
  }

  if (act === 'prev' && session && session.idx > 0) {
    cancelAutoNext();
    session.idx--;
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    scrollTopIfNeeded();
    return renderQuiz('prev');
  }
  if (act === 'next' && session && session.idx < session.questions.length - 1) {
    cancelAutoNext();
    session.idx++;
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    scrollTopIfNeeded();
    return renderQuiz('next');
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
    cancelAutoNext();
    const nextIdx = Number(el.dataset.idx);
    const dir = nextIdx > session.idx ? 'next' : nextIdx < session.idx ? 'prev' : '';
    session.idx = nextIdx;
    closeModal();
    scrollTopIfNeeded();
    return renderQuiz(dir);
  }
  if (act === 'toggle-fav' && session) {
    const qid = session.questions[session.idx].id;
    toggleFav(qid);
    const isFav = state.fav.includes(qid);
    el.classList.toggle('on', isFav);
    el.setAttribute('aria-pressed', String(isFav));
    el.setAttribute('aria-label', isFav ? '取消收藏' : '收藏');
    el.setAttribute('title', isFav ? '取消收藏' : '收藏');
    el.innerHTML = `${isFav ? IC.starFill : IC.star}<span>${isFav ? '已藏' : '收藏'}</span>`;
    return;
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
    return openRecordReview(el.dataset.id, false, Number(el.dataset.idx));
  }
  if (act === 'clear-history') {
    openConfirm({
      title: '清空全部历史记录？',
      body: '将删除所有练习与模拟考历史复盘记录，此操作不可撤销。',
      ok: '确认清空', cancel: '取消', danger: true,
      onOk: () => {
        state.records = [];
        saveState();
        toast('已清空历史');
        renderHistory();
      },
    });
    return;
  }
  if (act === 'set-mastered') {
    const id = el.dataset.id;
    const e = (state.wrongEntries[id] = state.wrongEntries[id] || { wrong: 1, streak: 0, mastered: false, first: Date.now() });
    e.mastered = el.dataset.ok === '1';
    e.streak = e.mastered ? Math.max(2, e.streak || 0) : 0;
    saveState();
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
    if (hasUnfinishedExam()) {
      openConfirm({
        title: '放弃未完成的模拟考？',
        body: '开始新练习将覆盖已保存的模拟考进度，此操作不可恢复。',
        ok: '放弃并开始', cancel: '取消',
        onOk: () => { session = null; stopTimer(); clearSavedSession(); el.click(); },
      });
      return;
    }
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
    const scopeName = colFilter === 'all' ? '全部错题' : '当前科目错题';
    openConfirm({
      title: `清空${scopeName}？`,
      body: `将移除${scopeName}及掌握进度，此操作不可撤销。`,
      ok: '确认清空', cancel: '取消', danger: true,
      onOk: () => {
        let drop;
        if (colFilter === 'all') drop = new Set(state.wrong);
        else drop = new Set(allQuestions().filter(q => q.subject === colFilter).map(q => q.id));
        state.wrong = state.wrong.filter(id => !drop.has(id));
        drop.forEach(id => delete state.wrongEntries[id]);
        saveState();
        toast(`已清空${scopeName}`);
        renderCollection('wrong');
      },
    });
    return;
  }
  if (act === 'clear-search') {
    searchQuery = '';
    const inp = $('#searchInput');
    if (inp) { inp.value = ''; inp.focus(); }
    return renderSearchResults('');
  }
  if (act === 'quick-search') {
    searchQuery = el.dataset.q || '';
    const inp = $('#searchInput');
    if (inp) inp.value = searchQuery;
    return renderSearchResults(searchQuery);
  }
  if (act === 'open-single') {
    if (hasUnfinishedExam()) {
      openConfirm({
        title: '放弃未完成的模拟考？',
        body: '开始新练习将覆盖已保存的模拟考进度，此操作不可恢复。',
        ok: '放弃并开始', cancel: '取消',
        onOk: () => { session = null; stopTimer(); clearSavedSession(); el.click(); },
      });
      return;
    }
    const q = findQuestion(el.dataset.id);
    if (!q) return;
    startSession({ title: q.subjectName, mode: 'practice', questions: [q], backHash: '#/search' });
    return;
  }

  if (act === 'set-style') {
    state.prefs.style = el.dataset.style || 'teal';
    saveState();
    applyPrefs();
    $$('.style-opt', appEl).forEach(btn => {
      const on = btn.dataset.style === state.prefs.style;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', String(on));
    });
    return;
  }
  if (act === 'set-theme') {
    state.prefs.theme = el.dataset.theme;
    saveState();
    applyPrefs();
    return renderSettings();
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
    inp.value = '';
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || typeof data !== 'object' || !data.history || typeof data.history !== 'object') throw new Error('格式不正确');
        state = normalizeState(data);
        session = null;
        stopResumeTimer();
        stopTimer();
        clearSavedSession();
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
    openConfirm({
      title: '清空全部学习记录？',
      body: '将清空所有做题记录、错题本、收藏夹、历史复盘与进度设置，此操作不可撤销。建议先导出 JSON 备份。',
      ok: '全部清空', cancel: '取消', danger: true,
      onOk: () => {
        state = defaultState();
        session = null;
        stopResumeTimer();
        stopTimer();
        clearSavedSession();
        saveState();
        applyPrefs();
        toast('已清空全部记录');
        renderSettings();
      },
    });
    return;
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
    if (sheetTopBtn && !sheetTopBtn.hidden) {
      const sp = $('span', sheetTopBtn);
      if (sp) sp.textContent = `${session.questions.filter(x => isQuestionAnswered(x)).length}/${session.questions.length}`;
    }
  }
});

document.addEventListener('input', e => {
  const el = e.target.closest('textarea[data-act="note"]');
  if (!el) return;
  state.notes[el.dataset.key] = el.value;
  saveState();
  if (session && sheetTopBtn && !sheetTopBtn.hidden) {
    const sp = $('span', sheetTopBtn);
    if (sp) sp.textContent = `${session.questions.filter(x => isQuestionAnswered(x)).length}/${session.questions.length}`;
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !modalEl.hidden) {
    e.preventDefault();
    return closeModal();
  }
  if ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.matches('[role="button"][data-act]')) {
    e.preventDefault();
    return document.activeElement.click();
  }
  if (e.key.toLowerCase() === 'g' && session && location.hash === '#/quiz' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    if (!modalEl.hidden && $('.sheet-grid', modalEl)) return closeModal();
    if (modalEl.hidden) return openSheet();
  }
  if (!session || location.hash !== '#/quiz' || !modalEl.hidden) return;
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  const key = e.key;
  if (key === 'ArrowLeft' && session.idx > 0) {
    cancelAutoNext();
    session.idx--;
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    scrollTopIfNeeded();
    return renderQuiz('prev');
  }
  if (key === 'ArrowRight' && session.idx < session.questions.length - 1) {
    cancelAutoNext();
    session.idx++;
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    scrollTopIfNeeded();
    return renderQuiz('next');
  }
  const low = key.toLowerCase();
  if (low === 's') { e.preventDefault(); const b = $('[data-act="toggle-fav"]', appEl); if (b) b.click(); return; }
  if (low === 'f' && session.mode === 'exam' && !session.finished) {
    e.preventDefault();
    const b = $('[data-act="toggle-flag"]', appEl);
    if (b) b.click();
    return;
  }
  if (key === 'Enter') {
    const subBtn = $('[data-act="submit-multi"]:not([disabled])');
    if (subBtn) { e.preventDefault(); return subBtn.click(); }
    const nextBtn = $('[data-act="next"]:not([disabled])');
    if (nextBtn) { e.preventDefault(); return nextBtn.click(); }
  }
  const letterIdx = 'abcde'.indexOf(low);
  const numIdx = '12345'.indexOf(key);
  const pickIdx = letterIdx >= 0 ? letterIdx : numIdx;
  if (pickIdx >= 0) {
    const optBtn = $(`[data-act="pick"][data-key="${LETTERS[pickIdx]}"]:not([disabled])`);
    if (optBtn) { e.preventDefault(); optBtn.click(); }
  }
});

// 移动端答题页左右滑动切题（避开输入框与水平滚动条）
let touchStart = null;
appEl.addEventListener('touchstart', e => {
  if (!session || location.hash !== '#/quiz' || !modalEl.hidden || e.touches.length !== 1) return;
  if (e.target.closest('textarea, input, .fchips')) return;
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
appEl.addEventListener('touchend', e => {
  if (!touchStart || !session || location.hash !== '#/quiz' || !modalEl.hidden) return;
  const dx = e.changedTouches[0].clientX - touchStart.x;
  const dy = e.changedTouches[0].clientY - touchStart.y;
  const dt = Date.now() - touchStart.t;
  touchStart = null;
  if (dt > 600 || Math.abs(dx) < 68 || Math.abs(dy) > 42 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
  if (dx < 0 && session.idx < session.questions.length - 1) {
    cancelAutoNext();
    session.idx++;
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    scrollTopIfNeeded();
    renderQuiz('next');
  } else if (dx > 0 && session.idx > 0) {
    cancelAutoNext();
    session.idx--;
    if (session.scope) rememberProgress(session.scope, session.questions, session.idx);
    scrollTopIfNeeded();
    renderQuiz('prev');
  }
}, { passive: true });

window.addEventListener('hashchange', render);
