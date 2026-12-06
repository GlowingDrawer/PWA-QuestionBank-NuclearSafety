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
      ${shown.length ? shown.map((q, idx) => {
        const e = wrongEntry(q.id);
        const status = !isWrong ? '' : e?.mastered
          ? `<span class="tag mastered">已掌握</span><span class="muted">复练 ${e.wrong} 次 · 连续答对 ${e.streak || 0} 次</span>`
          : `<span class="tag pending">未掌握</span><span class="muted">错 ${e?.wrong || 0} 次 · 连续答对 ${e?.streak || 0} 次</span>`;
        return `
        <div class="list-item" role="button" tabindex="0" data-act="open-col-item" data-kind="${kind}" data-idx="${idx}">
          <div><span class="tag">${TYPE_LABELS[q.type]}</span><span class="muted">${esc(q.subjectName)}</span></div>
          <div style="margin:4px 0">${esc((q.stem || q.title || q.scenario).slice(0, 80))}</div>
          ${isWrong ? `<div class="row" style="margin-top:6px">
            <div class="grow" style="font-size:13px">${status}</div>
            <button class="btn mini" type="button" data-act="set-mastered" data-id="${esc(q.id)}" data-ok="${e?.mastered ? '0' : '1'}">${e?.mastered ? '取消掌握' : '标记掌握'}</button>
            <button class="btn mini danger" type="button" data-act="remove-wrong-entry" data-id="${esc(q.id)}">移除</button>
          </div>` : ''}
        </div>`;
      }).join('') : `<div class="empty"><div class="empty-ic">${IC.inbox}</div><div>${isWrong ? (items.length ? '当前筛选下没有错题' : '目前没有错题，继续保持！') : '还没有收藏题目。'}</div></div>`}
    </div>
  `;
}
