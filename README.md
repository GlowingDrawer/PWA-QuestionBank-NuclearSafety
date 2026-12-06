# 注册核安全工程师刷题题库（2024 年版教材）

依据《全国注册核安全工程师执业资格考试辅导教材（2024 年版）》四册教材及附录《考试大纲（2024 年版）》构建的本地自动化出题流水线与**移动端离线刷题应用（PWA + 单文件离线版）**。

## 目录结构

- `TextBooks/`：四册 2024 年版教材 PDF
- `corpus/`：按教材目录切分的 388 个学习单元（自动标注 `必考` / `核工程` / `核技术` 专业组范围）
- `pipeline/`：出题提示词、JSON Schema 与 2024 考试大纲官方样题
- `questions/raw/`：每个教材单元生成的原始题目 JSON（断点续跑，已完成的单元自动跳过）
- `tools/`：
  - `extract_text.py`：提取 PDF 文本层
  - `build_chunks.py`：按目录切分教材章节并标注专业组
  - `gen_questions.py`：调用本机 **Codex CLI**（或 DeepSeek API）逐章并发出题与校验
  - `build_bank.py`：打包前端模块化源码（`app/src/` → `app/app.js`、`app/styles.css`）、合并去重题库，生成 PWA 数据（`app/data/`）及单文件离线版（`dist/核安全题库.html`）；仅改前端时可加 `--frontend-only` 快速构建
  - `publish.py`：把 `app/` 运行时文件（自动跳过 `app/src/` 源码目录）同步到 `gh-pages` 分支并推送，上线 GitHub Pages
  - `serve.py`：局域网静态服务器，方便手机同 Wi-Fi 打开测试
  - `uitest/`：jsdom DOM 级回归测试（续考/计时恢复/退出确认/骨架屏），运行 `node tools/uitest/test.mjs`（首次需在 `tools/uitest` 下 `pnpm add jsdom`）
- `app/`：移动端离线 PWA 应用（`app/src/js/` 与 `app/src/css/` 为模块化源码，构建输出为 `app/app.js` 与 `app/styles.css`；支持添加到主屏幕、断网使用、深浅色主题、错题本、收藏夹、全真模拟考、进度导入导出）
- `dist/核安全题库.html`：单文件离线版，直接发到手机即可用浏览器打开刷题，无需联网、无需服务器
- `docs/exam_spec.md`：2024 年版考试大纲科目、分值、题型与必考/选考范围整理

## 1. 批量出题（驱动本机 Codex CLI）

查看计划题量（不消耗额度）：

```powershell
.venv\Scripts\python.exe tools\gen_questions.py --plan
```

按默认密度（`--density 700`）四科预计生成：法律法规 ~608 题、综合知识 ~652 题、专业实务 ~970 题、案例分析 ~105 个案例。
如果希望控制在**每科 300–500 题**，可把 `--density` 调到 `1100`（实务调到 `1400`），或者只出自己报考专业组的章节：

```powershell
# 示例 1：只出「核工程专业组」（必考 + 核工程），每科约 350–500 题
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --track common --track engineering --density 1100 --workers 3

# 示例 2：只出「核技术专业组」（必考 + 核技术）
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --track common --track technology --density 1000 --workers 3

# 示例 3：分科执行（支持随时 Ctrl+C 中断，再次运行自动断点续跑）
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --subject law --density 1100 --workers 3
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --subject general --density 1100 --workers 3
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --subject practice --density 1400 --workers 3
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --subject case --workers 3
```

> **改用百炼 Token Plan / DeepSeek API**：使用环境变量 `QWen_API_KEY` 可直接运行 `--engine qwen --model qwen4-max`（默认模型）；若用官方 DeepSeek API，设置 `$env:DEEPSEEK_API_KEY="你的key"` 后改为 `--engine deepseek` 即可。

## 2. 打包更新题库软件

每次新出完一批题，运行一次构建脚本即可自动合并去重、更新 PWA 缓存版本号和单文件离线版：

```powershell
.venv\Scripts\python.exe tools\build_bank.py
```

### 发布到 GitHub Pages

线上站点为**分支模式**，直接读取 `gh-pages` 分支根目录（内容即 `app/`）。改完 `app/` 后运行：

```powershell
.venv\Scripts\python.exe tools\publish.py
```

脚本会把 `app/` 原样同步到 `gh-pages` 分支并推送，约 1 分钟后生效。提交 `main` 不会触发部署（已移除 Actions 部署工作流，避免与分支部署互相覆盖）。

## 3. 手机端使用方式

### 方式 A：单文件离线版（最省事）
将 `dist\核安全题库.html` 通过微信、QQ、AirDrop 或数据线传到手机，用手机自带浏览器（Safari / Chrome / Edge）打开即可**永久离线刷题**，做题进度保存在本机浏览器中（可在设置页随时导出 JSON 备份）。

### 方式 B：离线 PWA 应用（桌面图标 + 全屏体验）
- **在线访问（推荐）**：手机浏览器打开 https://glowingdrawer.github.io/PWA-QuestionBank-NuclearSafety/ ，加载完成后点击「添加到主屏幕」，之后完全断网也可像原生 App 一样全屏刷题。
- **局域网预览**：运行 `.venv\Scripts\python.exe tools\serve.py`，手机连接同一 Wi-Fi 打开终端显示的 `http://<局域网IP>:8080/`。

## 4. 考试规则速查（2024 年版大纲）

- **客观题三科**（法律法规、综合知识、专业实务）：满分 120 分，2.5 小时，60%（72 分）及格。
  - 必考 70 题（单选 55 + 多选 15）+ 所选专业组 30 题（单选 25 + 多选 5）。
  - 单选 1 分/题；多选 2 分/题，**错选、少选均不得分**（App 模拟考严格按此评分）。
- **案例分析**：满分 100 分，3 小时，所选专业组 4 个案例，包含单选、多选与问答题（App 支持要点自检评分）。
