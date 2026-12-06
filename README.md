# 注册核安全工程师刷题题库（2024 年版教材）

依据《全国注册核安全工程师执业资格考试辅导教材（2024 年版）》四册教材及附录《考试大纲（2024 年版）》构建的**本地自动化出题流水线**与**全离线刷题应用（PWA + 单文件离线 HTML）**。

- **在线体验（推荐，支持安装到桌面离线使用）**：https://glowingdrawer.github.io/PWA-QuestionBank-NuclearSafety/
- **离线单文件版**：直接将 [`dist/核安全题库.html`](dist/核安全题库.html) 发送至手机或电脑，用浏览器打开即可永久离线刷题，无需联网、无需服务器。

---

## 当前题库规模

按 2024 年版教材四册与考试大纲构建，共收录 **1,325 题 / 案例**（含 2024 大纲官方样题，自动区分 `必考` / `核工程` / `核技术` 专业组）：

| 科目 | 总题量 | 单选题 | 多选题 | 案例题 | 考试满分 / 及格 / 时长 |
| --- | ---: | ---: | ---: | ---: | --- |
| 核安全相关法律法规 | 386 | 267 | 119 | — | 120 分 / 72 分 / 150 分钟 |
| 核安全综合知识 | 369 | 259 | 110 | — | 120 分 / 72 分 / 150 分钟 |
| 核安全专业实务 | 485 | 337 | 148 | — | 120 分 / 72 分 / 150 分钟 |
| 核安全案例分析 | 85 | — | — | 85 | 100 分 / 60 分 / 180 分钟 |
| **合计** | **1,325** | **863** | **377** | **85** | 依据 2024 年版考试大纲 |

---

## 核心功能亮点

- **全真模拟考（严格遵循 2024 大纲规则）**
  - 客观题三科整科模拟考按官方配比自动组卷：**必考 70 题（单选 55 + 多选 15）+ 所选专业组 30 题（单选 25 + 多选 5）**，共 100 题、满分 120 分、限时 150 分钟；单选 1 分，多选 2 分且**错选、少选均不得分**。
  - 案例分析整科抽取 4 个案例（180 分钟 / 100 分），问答题内置参考答案与**评分要点自检**；章节级考试支持自定义题数与二次确认。
  - 答题卡按官方 4 大板块分区，支持标记待检查、中断自动续考、超时继续作答（可在设置页切换「到时自动交卷」）。
- **多种刷题与记忆模式**
  - 支持**顺序练习**（自动记住科目与章节进度，下次一键续做）、**背题模式**（仅高亮正确答案并直出教辅解析）、**随机抽题**、**按章练习**与**单题直接看答案**（不计入错题）。
- **错题掌握与复盘体系**
  - 错题自动入本，**连续答对 2 次自动标为「已掌握」**，答错自动重置；支持按科目 / 掌握状态筛选与手动管理。
  - 历史页保留练习与考试逐题快照，支持成绩详情查看、全卷回顾与仅看错题复盘。
  - 全库搜索内置热门考点快捷词（纵深防御、剂量限值、许可证、INES 等）与安全高亮。
- **护眼阅读体验与多端适配**
  - 莫兰迪青绿护眼视觉体系 + 教辅书风答案解析页签（`💡 答案解析` / `【答案】` / `【解析】`），支持原地折叠/展开与教材原说明展示。
  - 支持**跟随系统 / 浅色 / 深色**三态主题切换、**4 档 `rem` 实时字号缩放**（小 / 标准 / 大 / 特大）、移动端左右滑动切题、零 `backdrop-filter` 60/120fps 方向转场与 JSON 进度导入导出。

### 桌面端快捷键（答题页）

| 快捷键 | 功能 | 快捷键 | 功能 |
| --- | --- | --- | --- |
| `←` / `→` | 上一题 / 下一题 | `A`–`E` 或 `1`–`5` | 选择对应选项 |
| `Enter` | 确认多选 / 进入下一题 | `G` | 打开答题卡 |
| `S` | 收藏 / 取消收藏 | `F` | 标记待检查（模拟考） |
| `Esc` | 关闭当前弹窗 / 答题卡 | — | — |

---

## 快速使用方式

### 方式 A：PWA 离线应用（推荐，全屏原生体验）
1. 手机或电脑浏览器打开：https://glowingdrawer.github.io/PWA-QuestionBank-NuclearSafety/
2. 点击首页「安装到桌面」横幅（或 iOS Safari 点底部分享 →「添加到主屏幕」），加载完成后**断网也可离线刷题**。

### 方式 B：单文件离线版（免部署、最省事）
1. 将 [`dist/核安全题库.html`](dist/核安全题库.html) 通过微信、QQ、AirDrop 或数据线传到手机。
2. 用系统浏览器（Safari / Chrome / Edge）打开即可永久离线使用；刷题进度保存在本机浏览器 `localStorage` 中，可在「设置」页随时导出 JSON 备份。

### 方式 C：本地 / 局域网预览
```powershell
.venv\Scripts\python.exe tools\serve.py 8080
```
手机连接同一 Wi-Fi 后，打开终端输出的 `http://<局域网IP>:8080/` 即可预览。

---

## 项目与模块化架构

前端采用**零 Node 构建依赖**的模块化设计：源码拆分于 `app/src/`，由 Python 构建脚本合并为单一 IIFE 产出的 `app/app.js` 与 `app/styles.css`，同时兼容 PWA 与 `file://` 单文件离线打开。

```text
RegisterForNuclerSafety/
├── app/                         # PWA 离线应用
│   ├── index.html               # 应用壳层与无障碍/双主题元信息
│   ├── manifest.webmanifest     # PWA 安装清单
│   ├── sw.js                    # Service Worker 离线缓存（构建自动更新版本号）
│   ├── app.js / styles.css      # 由 tools/build_bank.py 自动打包的运行时产物
│   ├── data/                    # 分科题库 JSON（index / law / general / practice / case）
│   ├── icons/                   # SVG 与多尺寸 PNG 桌面图标
│   └── src/                     # 前端模块化源码（发布 gh-pages 时自动跳过）
│       ├── css/                 # 10 个样式模块（tokens / base / layout / components / views / motion）
│       └── js/                  # 16 个逻辑模块（config / icons / state / bank / session / exam / modal / router / 09-views/* / events / boot）
├── dist/
│   └── 核安全题库.html           # 2.6 MB 单文件全离线版
├── tools/
│   ├── extract_text.py          # 提取教材 PDF 文本层
│   ├── build_chunks.py          # 按教材目录切分 388 个单元并标注专业组
│   ├── gen_questions.py         # 调用 Codex CLI / 百炼 / DeepSeek 并发出题与校验
│   ├── build_bank.py            # 前端打包 + 题库合并去重 + SW 缓存更新 + 单文件生成
│   ├── publish.py               # 仅将 app/ 运行时文件同步至 gh-pages 并推送
│   ├── serve.py                 # 局域网静态预览服务器
│   └── uitest/test.mjs          # jsdom DOM 级自动化回归测试（29 组用例）
├── pipeline/                    # 出题提示词、JSON Schema 与 2024 官方样题
├── corpus/                      # 切分后的 388 个教材学习单元
├── questions/raw/               # 各单元原始生成题目 JSON（支持断点续跑）
├── docs/exam_spec.md            # 2024 年版考试大纲科目、分值、题型与范围整理
└── TextBooks/                   # 四册 2024 年版教材 PDF（本地使用）
```

---

## 开发、构建与发布流程

### 1. 修改前端并快速构建（无需 Node）
编辑 `app/src/css/` 或 `app/src/js/` 中的对应模块后，执行快速前端打包（秒级更新 `app/app.js`、`app/styles.css`、`app/sw.js` 与 `dist/核安全题库.html`）：

```powershell
.venv\Scripts\python.exe tools\build_bank.py --frontend-only
```

### 2. 批量出题与全量构建题库
查看计划题量（不消耗额度）：

```powershell
.venv\Scripts\python.exe tools\gen_questions.py --plan
```

按专业组或分科调用本机 Codex CLI 出题（支持 Ctrl+C 中断与断点续跑）：

```powershell
# 核工程专业组（必考 + 核工程）
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --track common --track engineering --density 1100 --workers 3

# 核技术专业组（必考 + 核技术）
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --track common --track technology --density 1000 --workers 3

# 单科生成示例
.venv\Scripts\python.exe tools\gen_questions.py --engine codex --subject law --density 1100 --workers 3
```

> **使用百炼 / DeepSeek API**：配置环境变量 `QWen_API_KEY` 可使用 `--engine qwen --model qwen4-max`；配置 `DEEPSEEK_API_KEY` 可使用 `--engine deepseek`。

出题完成后执行全量构建（前端打包 + 题库合并去重 + 单文件离线版）：

```powershell
.venv\Scripts\python.exe tools\build_bank.py
```

### 3. 运行 DOM 回归测试（可选，需本机 Node）
```powershell
cd tools\uitest; pnpm add jsdom   # 首次安装
node tools\uitest\test.mjs
```

### 4. 发布到 GitHub Pages
线上站点采用分支模式读取 `gh-pages` 根目录（提交 `main` 不会自动触发部署）。发布最新版本运行：

```powershell
.venv\Scripts\python.exe tools\publish.py
```

脚本会自动跳过 `app/src/`，仅将 7 个运行时条目同步至 `gh-pages` 并推送，约 1 分钟内上线生效。

---

## 2024 年版考试规则速查

详细范围整理见 [`docs/exam_spec.md`](docs/exam_spec.md)。

- **客观题三科**（法律法规、综合知识、专业实务）：满分 120 分，150 分钟，72 分（60%）及格；必考 70 题（55 单选 + 15 多选）+ 所选专业组 30 题（25 单选 + 5 多选）；单选 1 分，多选 2 分，错选、少选均不得分。
- **案例分析**：满分 100 分，180 分钟，60 分及格；所选专业组 4 个案例，涵盖单选、多选与问答题。
