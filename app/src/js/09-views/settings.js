function renderSettings() {
  setHeader('设置与数据', true, '#/');
  const sizes = [[15, '小'], [16, '标准'], [18, '大'], [20, '特大']];
  const themes = [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']];
  const styles = [
    ['teal', '青绿护眼', '#4f9d9b', '#eaf5f4'],
    ['warm', '暖白茶金', '#2e2e2e', '#a67c46'],
    ['classic', '经典墨绿', '#0f5c4d', '#e3f2ee'],
  ];
  const curTheme = state.prefs.theme || 'auto';
  const curStyle = state.prefs.style || 'teal';
  const doneCount = Object.keys(state.history).length;
  appEl.innerHTML = `
    <div class="card">
      ${canShowInstall() ? `
      <div class="setting row">
        <div class="grow"><div class="setting-title">安装到桌面</div></div>
        <button class="btn primary mini" type="button" data-act="install-app">安装</button>
      </div>` : ''}
      <div class="setting">
        <div class="setting-title" style="margin-bottom:8px">主题风格</div>
        <div class="style-grid" role="radiogroup" aria-label="主题风格">
          ${styles.map(([val, label, c1, c2]) => `
            <button type="button" class="style-opt${curStyle === val ? ' on' : ''}" role="radio" aria-checked="${curStyle === val}" data-act="set-style" data-style="${val}">
              <span class="swatches" aria-hidden="true"><i style="background:${c1}"></i><i style="background:${c2}"></i></span>
              <span class="st-name">${label}</span>
            </button>`).join('')}
        </div>
      </div>
      <div class="setting">
        <div class="setting-title" style="margin-bottom:8px">外观主题</div>
        <div class="seg">
          ${themes.map(([val, label]) => `<button type="button" class="${curTheme === val ? 'on' : ''}" aria-pressed="${curTheme === val}" data-act="set-theme" data-theme="${val}">${label}</button>`).join('')}
        </div>
      </div>
      <div class="setting">
        <div class="setting-title" style="margin-bottom:8px">题目字号</div>
        <div class="seg">
          ${sizes.map(([px, label]) => `<button type="button" class="${state.prefs.fontSize === px ? 'on' : ''}" aria-pressed="${state.prefs.fontSize === px}" data-act="set-font" data-px="${px}">${label}</button>`).join('')}
        </div>
      </div>
      <div class="setting row">
        <div class="grow"><div class="setting-title">单选答对后自动下一题</div><div class="muted">练习模式下生效</div></div>
        <input type="checkbox" class="switch" role="switch" aria-label="单选答对后自动下一题" data-act="toggle-pref" data-key="autoNext"${state.prefs.autoNext ? ' checked' : ''}>
      </div>
      <div class="setting row">
        <div class="grow"><div class="setting-title">到时自动交卷</div><div class="muted">关闭时考试时间到仅提示，可继续作答，交卷后记录超时时长</div></div>
        <input type="checkbox" class="switch" role="switch" aria-label="到时自动交卷" data-act="toggle-pref" data-key="examAutoSubmit"${state.prefs.examAutoSubmit ? ' checked' : ''}>
      </div>
      <div class="setting row">
        <div class="grow"><div class="setting-title">解析默认收起</div><div class="muted">答完题只显示一行预览，点击可展开；背题模式始终展开</div></div>
        <input type="checkbox" class="switch" role="switch" aria-label="解析默认收起" data-act="toggle-pref" data-key="explainCollapsed"${state.prefs.explainCollapsed ? ' checked' : ''}>
      </div>
      <div class="setting row">
        <div class="grow"><div class="setting-title">解析显示教材原说明</div></div>
        <input type="checkbox" class="switch" role="switch" aria-label="解析显示教材原说明" data-act="toggle-pref" data-key="showSource"${state.prefs.showSource ? ' checked' : ''}>
      </div>
    </div>

    <div class="card">
      <h3>学习进度备份</h3>
      <p class="muted" style="margin:4px 0 0">进度保存在本机浏览器中（已记录 ${doneCount} 题，错题 ${state.wrong.length}，收藏 ${state.fav.length}）。更换设备或清理缓存前可导出备份。</p>
      <div class="grid2" style="margin-top:12px">
        <button class="btn primary" type="button" data-act="export-data">导出进度 JSON</button>
        <button class="btn" type="button" data-act="import-data">导入进度 JSON</button>
      </div>
      <input id="importFile" type="file" accept="application/json,.json" hidden>
      <button class="btn danger block" type="button" style="margin-top:10px" data-act="reset-data">清空全部学习记录</button>
    </div>

    <div class="card muted">
      <div>应用版本：v${APP_VERSION} · 题库版本：${esc(bankIndex?.version || '-')}</div>
      <div>构建时间：${esc(bankIndex?.built_at || '-')}</div>
      <div>运行模式：${window.__SINGLE_FILE__ ? '离线单文件版' : 'PWA 离线应用'}</div>
      <div style="margin-top:6px">考试规则（2024 年版大纲）：客观题满分 120 分，72 分及格；单选 1 分，多选 2 分，错选少选均不得分。案例分析满分 100 分。</div>
    </div>
  `;
}
