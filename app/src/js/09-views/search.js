let searchQuery = '';
const HOT_KEYWORDS = ['纵深防御', '剂量限值', '许可证', 'INES', '核安全文化', '辐射防护'];
function hiSafe(text, rawQuery) {
  const src = String(text ?? '');
  if (!rawQuery) return esc(src);
  const re = new RegExp(`(${rawQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return src.split(re).map((part, i) => (i % 2 === 1 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

function renderSearchResults(qstr) {
  const box = $('#searchResults');
  const clearBtn = $('#searchClearBtn');
  if (clearBtn) clearBtn.hidden = !qstr;
  if (!box) return;
  const trimmed = qstr.trim();
  if (!trimmed) {
    box.innerHTML = `
      <div class="empty">
        <div class="empty-ic">${IC.search}</div>
        <div>输入关键词检索题干、选项、解析或知识点</div>
        <div class="hot-chips">
          ${HOT_KEYWORDS.map(w => `<button class="fchip" type="button" data-act="quick-search" data-q="${esc(w)}">${esc(w)}</button>`).join('')}
        </div>
      </div>`;
    return;
  }
  const low = trimmed.toLowerCase();
  const allMatches = allQuestions().filter(q => {
    const hay = [q.stem, q.title, q.scenario, q.explanation, q.knowledge_point, ...(q.options || [])].join(' ').toLowerCase();
    return hay.includes(low);
  });
  const matches = allMatches.slice(0, 60);
  const countBar = allMatches.length
    ? `<div class="muted" style="margin-bottom:8px">找到 <b>${allMatches.length}</b> 道相关题目${allMatches.length > 60 ? '（仅展示前 60 条）' : ''}</div>`
    : '';
  box.innerHTML = matches.length ? countBar + matches.map(q => `
    <div class="list-item" role="button" tabindex="0" data-act="open-single" data-id="${esc(q.id)}">
      <div><span class="tag">${TYPE_LABELS[q.type]}</span><span class="muted">${esc(q.subjectName)}</span></div>
      <div style="margin-top:4px">${hiSafe((q.stem || q.title || q.scenario).slice(0, 100), trimmed)}</div>
    </div>`).join('') : `<div class="empty"><div class="empty-ic">${IC.inbox}</div><div>未找到与「${esc(trimmed)}」相关的题目</div></div>`;
}

let searchTimer = null;
function renderSearch() {
  setHeader('全库搜索', true, '#/');
  appEl.innerHTML = `
    <div class="card">
      <div class="search-wrap">
        <span class="search-ic">${IC.search}</span>
        <input id="searchInput" type="search" value="${esc(searchQuery)}" placeholder="搜索题干、选项、解析或知识点…" aria-label="搜索题库">
        <button id="searchClearBtn" class="search-clear" type="button" data-act="clear-search" aria-label="清空搜索"${searchQuery ? '' : ' hidden'}>${IC.close}</button>
      </div>
    </div>
    <div class="card" id="searchResults"></div>
  `;
  renderSearchResults(searchQuery);
  const inp = $('#searchInput');
  if (inp) {
    inp.focus();
    inp.addEventListener('input', e => {
      searchQuery = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderSearchResults(searchQuery), 90);
    });
  }
}
