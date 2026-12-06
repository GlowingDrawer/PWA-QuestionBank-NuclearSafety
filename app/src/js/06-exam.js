// ---------- mock exam builder ----------
// 按题型分组（单选→多选），组内随机；不足全部时按占比最大余数法分配（规格 §10.1）
function sampleByType(pool, n) {
  const eligible = pool.filter(q => q.type === 'single' || q.type === 'multi' || q.type === 'judge');
  if (!eligible.length) return [];
  n = Math.min(Math.max(1, n), eligible.length);
  const types = ['single', 'multi', 'judge'];
  const groups = types.map(t => shuffle(eligible.filter(q => q.type === t)));
  if (n === eligible.length) return groups.flat();
  const sizes = groups.map(g => g.length);
  const exact = sizes.map(s => s * n / eligible.length);
  const alloc = exact.map(Math.floor);
  let remain = n - alloc.reduce((a, b) => a + b, 0);
  const byRemain = exact.map((e, i) => [e - alloc[i], i]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  for (const i of byRemain) {
    if (remain <= 0) break;
    if (alloc[i] < sizes[i]) { alloc[i]++; remain--; }
  }
  for (let i = 0; i < alloc.length && remain > 0; i++) {
    if (alloc[i] < sizes[i]) { alloc[i]++; remain--; }
  }
  return groups.flatMap((g, i) => g.slice(0, alloc[i]));
}

// 考试时长：每题 90 秒（案例 540 秒），整卷封顶 3600 秒（规格 §3.1）
const EXAM_CAP_SEC = 3600;
function examDurationSec(questions, isCase = false) {
  const per = (isCase || (Array.isArray(questions) && questions.some(q => q.type === 'case'))) ? 540 : 90;
  return Math.min((Array.isArray(questions) ? questions.length : questions) * per, EXAM_CAP_SEC);
}

// 章级/整科考试：弹题数选择（规格 §7），预设 chips + 自定义，min 5
function openExamCountDialog(scopeLabel, pool, onStart) {
  const max = pool.filter(q => q.type !== 'case').length;
  if (!max) return toast('该范围没有可考试的客观题');
  const min = max >= 5 ? 5 : 1;
  const presets = [...new Set([10, 20, 50, 100, max].filter(v => v <= max))];
  const defaultN = Math.min(20, max);
  modalEl.innerHTML = `
    <div class="sheet">
      <h3>${esc(scopeLabel)} · 考试</h3>
      <p class="muted">共 ${max} 道客观题可选；按每题 90 秒计时，最多 60 分钟。</p>
      <div class="chips" id="examPresets">
        ${presets.map(v => `<button class="chip${v === defaultN ? ' on' : ''}" data-act="exam-preset" data-n="${v}">${v === max ? `全部（${v} 题）` : `${v} 题`}</button>`).join('')}
      </div>
      <div class="row" style="margin-top:10px">
        <input id="examCustom" type="number" inputmode="numeric" min="${min}" max="${max}" placeholder="自定义 ${min} ~ ${max}" style="flex:1">
        <span class="muted" id="examHint"></span>
      </div>
      <div class="grid2" style="margin-top:14px">
        <button class="btn" data-act="close-modal">取消</button>
        <button class="btn primary" data-act="exam-start" data-min="${min}" data-max="${max}">开始考试</button>
      </div>
    </div>`;
  modalEl.hidden = false;
  document.body.classList.add('modal-open');
  modalEl._exam = { pool, onStart, n: defaultN };
  const input = $('#examCustom', modalEl);
  const hint = $('#examHint', modalEl);
  const sync = () => {
    const v = Number(input.value);
    const n = (input.value !== '' && v >= min && v <= max) ? v : modalEl._exam.n;
    hint.textContent = `${n} 题 · ${fmtTime(examDurationSec(n))}`;
  };
  input.addEventListener('input', () => {
    if (input.value !== '') $$('#examPresets .chip', modalEl).forEach(c => c.classList.remove('on'));
    sync();
  });
  sync();
}

// 官方考试规则（2024 年版大纲）：客观题三科满分 120 分、150 分钟、72 分及格
//   必考 70 题（单选 55 + 多选 15）+ 所选专业组 30 题（单选 25 + 多选 5）
//   单选 1 分 / 多选 2 分，错选少选均不得分
//   案例分析：满分 100 分、180 分钟、所选专业组 4 个案例
const OFFICIAL_EXAM = Object.freeze({ singleCommon: 55, multiCommon: 15, singleTrack: 25, multiTrack: 5, minutes: 150, full: 120, pass: 72 });
const OFFICIAL_CASE = Object.freeze({ cases: 4, minutes: 180, full: 100, pass: 60 });

function buildMockExam(bank, scopeQs) {
  if (bank.subject === 'case') {
    const pool = scopeQs || bank.questions.filter(matchesTrack);
    const picked = shuffle(pool).slice(0, OFFICIAL_CASE.cases);
    return { questions: picked, durationSec: OFFICIAL_CASE.minutes * 60 };
  }
  if (scopeQs) {
    // 章级考试：范围固定，按题型分组抽取
    return { questions: sampleByType(scopeQs, scopeQs.length), durationSec: 0 };
  }
  const common = bank.questions.filter(q => (q.track || 'common') === 'common');
  const spec = bank.questions.filter(q => state.track === 'all' ? q.track !== 'common' : q.track === state.track);
  const O = OFFICIAL_EXAM;
  const pick = (arr, type, n) => shuffle(arr.filter(q => q.type === type)).slice(0, n);
  // 严格按官方配比抽题，四个板块各自独立、互不重复
  const parts = [
    { key: 'commonSingle', label: '必考 · 单选', type: 'single', want: O.singleCommon, qs: pick(common, 'single', O.singleCommon), per: 1 },
    { key: 'trackSingle', label: '专业组 · 单选', type: 'single', want: O.singleTrack, qs: pick(spec, 'single', O.singleTrack), per: 1 },
    { key: 'commonMulti', label: '必考 · 多选', type: 'multi', want: O.multiCommon, qs: pick(common, 'multi', O.multiCommon), per: 2 },
    { key: 'trackMulti', label: '专业组 · 多选', type: 'multi', want: O.multiTrack, qs: pick(spec, 'multi', O.multiTrack), per: 2 },
  ];
  // 题库某板块不足时，用本科剩余同题型题目补齐，保证无重复且尽量达到 100 题
  const used = new Set(parts.flatMap(p => p.qs.map(q => q.id)));
  parts.forEach(p => {
    if (p.qs.length < p.want) {
      const rest = bank.questions.filter(q => matchesTrack(q) && q.type === p.type && !used.has(q.id));
      const extra = shuffle(rest).slice(0, p.want - p.qs.length);
      extra.forEach(q => used.add(q.id));
      p.qs.push(...extra);
    }
  });
  const questions = parts.flatMap(p => p.qs);
  return { questions, durationSec: O.minutes * 60, parts };
}
