// jsdom regression tests for P0 fixes: session resume, timer restart, exit confirm, skeleton home.
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import assert from 'node:assert';

const DIST = 'D:/Idea/RegisterForNuclerSafety/dist/核安全题库.html';
const APP = 'D:/Idea/RegisterForNuclerSafety/app';
const HTML = readFileSync(DIST, 'utf8');
// PWA-mode document: same shell/css/js but WITHOUT inline __BANK__, so fetch path is exercised
const PWA_HTML = readFileSync(`${APP}/index.html`, 'utf8')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>${readFileSync(`${APP}/styles.css`, 'utf8')}</style>`)
  .replace('<script src="app.js"></script>', () => `<script>${readFileSync(`${APP}/app.js`, 'utf8')}</script>`);
const SESSION_KEY = 'nuclear_qbank_session_v1';
const wait = ms => new Promise(r => setTimeout(r, ms));

let passed = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  passed++;
  console.log('PASS ' + name);
}

function boot({ hash = '#/', seed = null, pwa = false, prefs = null } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => {
    if (!/Not implemented/.test(e.message)) console.error('JSDOM ERROR:', e.message);
  });
  const dom = new JSDOM(pwa ? PWA_HTML : HTML, {
    url: 'http://localhost/' + hash,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      if (prefs) window.localStorage.setItem('nuclear_qbank_v1', JSON.stringify({ prefs }));
      if (seed) window.localStorage.setItem(SESSION_KEY, seed);
      if (pwa) {
        window.fetch = async u => {
          const path = new URL(u, 'http://localhost/').pathname.replace(/^\//, '');
          await wait(path.endsWith('index.json') ? 10 : 120); // simulate network latency
          const text = readFileSync(`${APP}/${path}`, 'utf8');
          return { ok: true, json: async () => JSON.parse(text) };
        };
      }
    },
  });
  return dom;
}
const doc = d => d.window.document;
const click = (d, sel) => {
  const el = typeof sel === 'string' ? doc(d).querySelector(sel) : sel;
  assert.ok(el, 'click target exists: ' + sel);
  el.click();
};
const saved = d => JSON.parse(d.window.localStorage.getItem(SESSION_KEY) || 'null');

// T1 boot home renders immediately from index metadata
{
  const d = boot();
  await wait(120);
  ok('T1 home subject cards', doc(d).querySelectorAll('.subject').length === 4);
  ok('T1 no resume card on clean boot', !doc(d).querySelector('.resume'));
  ok('T1 legacy home tiles removed', !doc(d).querySelector('.tiles'));
  ok('T1 gear hidden when tabbar shown', doc(d).getElementById('menuBtn').hidden === true);
  d.window.close();
}

// T2-T4 exam: persist, exit confirm, timer restart on return
let examSeed = null;
{
  const d = boot();
  await wait(120);
  click(d, '.subject');                       // -> subject page
  await wait(80);
  click(d, '[data-act="start-exam"]');        // -> official exam rules confirm
  await wait(60);
  ok('T2 official exam confirm dialog', doc(d).getElementById('modal').textContent.includes('开始考试') &&
    doc(d).getElementById('modal').textContent.includes('全真模拟考'));
  click(d, '[data-act="confirm-ok"]');        // official 100 -> exam quiz
  await wait(80);
  ok('T2 exam timer visible', doc(d).getElementById('timer').hidden === false);
  click(d, '.opt');                           // answer q1
  await wait(350);                            // debounce flush
  examSeed = d.window.localStorage.getItem(SESSION_KEY);
  ok('T2 session persisted (exam)', saved(d)?.mode === 'exam' && Object.keys(saved(d).answers).length === 1);

  click(d, '#backBtn');                       // leave quiz -> guard
  await wait(30);
  ok('T3 exit confirm shown', doc(d).getElementById('modal').hidden === false &&
    doc(d).getElementById('modal').textContent.includes('退出模拟考'));
  click(d, '[data-act="close-modal"]');       // cancel stays
  await wait(30);
  ok('T3 cancel keeps quiz', d.window.location.hash === '#/quiz');
  click(d, '#backBtn');
  await wait(30);
  click(d, '[data-act="confirm-ok"]');        // exit & save
  await wait(80);
  ok('T3 exited to subject', d.window.location.hash.startsWith('#/subject/'));
  ok('T3 timer stopped outside quiz', doc(d).getElementById('timer').hidden === true);

  click(d, '#backBtn');                       // -> home
  await wait(80);
  ok('T4 home resume card', !!doc(d).querySelector('.resume'));
  click(d, '[data-act="resume-session"]');
  await wait(80);
  ok('T4 resumed to quiz', d.window.location.hash === '#/quiz');
  ok('T4 timer restarted (P0-2)', doc(d).getElementById('timer').hidden === false);
  ok('T4 answer kept', !!doc(d).querySelector('.opt.sel'));
  d.window.close();
}

// T5 refresh mid-exam restores answers + timer
{
  const d = boot({ hash: '#/quiz', seed: examSeed });
  await wait(350);
  ok('T5 refresh restores quiz', d.window.location.hash === '#/quiz' && !!doc(d).querySelector('.opt.sel'));
  ok('T5 refresh timer running', doc(d).getElementById('timer').hidden === false);
  ok('T5 idx restored', saved(d)?.idx === JSON.parse(examSeed).idx);
  d.window.close();
}

// T6 expired while away -> default: keep answering in overtime (spec 10.2); pref on: auto-finish
{
  const snap = JSON.parse(examSeed);
  snap.endAt = Date.now() - 5000;
  const d = boot({ hash: '#/quiz', seed: JSON.stringify(snap) });
  await wait(250);
  ok('T6 default keeps quiz on expiry', d.window.location.hash === '#/quiz' && !!doc(d).querySelector('.opt'));
  ok('T6 timer shows overtime', doc(d).getElementById('timer').textContent.includes('超时 +'));
  ok('T6 still resumable (session kept)', d.window.localStorage.getItem(SESSION_KEY) !== null);
  d.window.close();
  // preference on -> auto submit
  const d2 = boot({ hash: '#/quiz', seed: JSON.stringify(snap), prefs: { examAutoSubmit: true } });
  await wait(300);
  ok('T6 pref on auto-finishes to result', !!doc(d2).querySelector('.score'));
  ok('T6 result records overtime', doc(d2).getElementById('app').textContent.includes('超时'));
  d2.window.close();
}

// T7 practice session persists & restores without timer
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-seq"]');
  await wait(80);
  click(d, '.opt');
  await wait(350);
  const seed = d.window.localStorage.getItem(SESSION_KEY);
  ok('T7 practice persisted', saved(d)?.mode === 'practice');
  d.window.close();
  const d2 = boot({ hash: '#/quiz', seed });
  await wait(200);
  ok('T7 practice restored with feedback', !!doc(d2).querySelector('.feedback'));
  ok('T7 practice no timer', doc(d2).getElementById('timer').hidden === true);
  d2.window.close();
}

// T8 starting new practice over unfinished exam requires confirm
{
  const d = boot({ seed: examSeed });
  await wait(150);
  ok('T8 boot home shows resume card', !!doc(d).querySelector('.resume'));
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-seq"]');
  await wait(30);
  ok('T8 overwrite confirm shown', doc(d).getElementById('modal').textContent.includes('放弃未完成的模拟考'));
  click(d, '[data-act="confirm-ok"]');
  await wait(400);
  ok('T8 new practice started', d.window.location.hash === '#/quiz' && saved(d)?.mode === 'practice');
  d.window.close();
}

// T9 discard resume card clears storage
{
  const d = boot({ seed: examSeed });
  await wait(150);
  click(d, '[data-act="discard-session"]');
  await wait(50);
  ok('T9 discard clears card+storage', !doc(d).querySelector('.resume') &&
    d.window.localStorage.getItem(SESSION_KEY) === null);
  d.window.close();
}

// T10 PWA progressive home: skeleton first, stats filled after per-subject loads
{
  const d = boot({ pwa: true });
  await wait(40);
  ok('T10 skeleton visible while banks load', !!doc(d).querySelector('.skel'));
  ok('T10 cards present before banks', doc(d).querySelectorAll('.subject').length === 4);
  await wait(400);
  ok('T10 skeleton replaced by stats', !doc(d).querySelector('.skel') &&
    doc(d).querySelector('.stats').textContent.includes('已练'));
  d.window.close();
}

// T11 settings page shows app + bank version info
{
  const d = boot();
  await wait(120);
  doc(d).querySelectorAll('#tabbar .tab')[4].click(); // settings tab (5 tabs)
  await wait(80);
  const txt = doc(d).getElementById('app').textContent;
  ok('T11 settings app version', txt.includes('应用版本：v1.6.0'));
  ok('T11 settings bank version', txt.includes('题库版本：'));
  ok('T11 settings run mode', txt.includes('离线单文件版'));
  ok('T11 no release notes line', !txt.includes('本版要点'));
  ok('T11 versions on one line', /应用版本：v1\.6\.0 · 题库版本：/.test(txt));
  ok('T11 explain-collapse toggle in settings', !!doc(d).querySelector('[data-act="toggle-pref"][data-key="explainCollapsed"]'));
  ok('T11 auto-submit toggle in settings (default off)', (() => { const c = doc(d).querySelector('[data-act="toggle-pref"][data-key="examAutoSubmit"]'); return !!c && !c.checked; })());
  d.window.close();
}

// T12 bottom tab bar: visibility, active state, collect kind switch, hidden in quiz
{
  const d = boot();
  await wait(120);
  const bar = doc(d).getElementById('tabbar');
  ok('T12 tabbar visible on home', bar.hidden === false && bar.querySelectorAll('.tab').length === 5);
  ok('T12 home tab active', bar.querySelectorAll('.tab')[0].classList.contains('on'));
  bar.querySelectorAll('.tab')[3].click(); // search
  await wait(120);
  ok('T12 search tab active', d.window.location.hash === '#/search' &&
    bar.querySelectorAll('.tab')[3].classList.contains('on'));
  bar.querySelectorAll('.tab')[1].click(); // collect
  await wait(150);
  ok('T12 collect tab active', d.window.location.hash === '#/collect' &&
    bar.querySelectorAll('.tab')[1].classList.contains('on'));
  ok('T12 kind seg present', !!doc(d).querySelector('[data-act="col-kind"][data-kind="fav"]'));
  ok('T12 kind seg lives in topbar (no back button)', !!doc(d).querySelector('#topbar [data-act="col-kind"]') &&
    doc(d).getElementById('backBtn').hidden === true);
  ok('T12 no stacked seg blocks in content', !doc(d).querySelector('#app .seg'));
  click(d, '[data-act="col-kind"][data-kind="fav"]');
  await wait(80);
  ok('T12 switch to fav', d.window.location.hash === '#/collect' &&
    doc(d).querySelector('#topbar [data-act="col-kind"][data-kind="fav"]').classList.contains('on') &&
    !doc(d).querySelector('#topbar [data-act="col-kind"][data-kind="wrong"]').classList.contains('on'));
  // quiz hides tabbar (return home via tab bar; collect page has no back button by design)
  doc(d).querySelectorAll('#tabbar .tab')[0].click();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-seq"]');
  await wait(80);
  ok('T12 tabbar hidden in quiz', doc(d).getElementById('tabbar').hidden === true);
  ok('T12 sheet replaces gear in quiz topbar', doc(d).getElementById('menuBtn').hidden === true &&
    doc(d).getElementById('sheetTopBtn').hidden === false);
  d.window.close();
}

// T13 subject page groups by chapter (part), not by tiny section
{
  const d = boot();
  await wait(120);
  click(d, '.subject');                                   // law
  await wait(80);
  const titles = [...doc(d).querySelectorAll('.chapter .t')].map(e => e.textContent);
  ok('T13 grouped by part (law has 5 parts incl. official)', titles.length === 5);
  ok('T13 part title shown', titles.some(t => t.includes('第三部分')));
  ok('T13 chapter action buttons', doc(d).querySelectorAll('[data-act="start-chapter"]').length >= 5 &&
    doc(d).querySelectorAll('[data-act="start-memorize"][data-chapter]').length >= 5);
  ok('T13 no restart before any progress', !doc(d).querySelector('[data-act="restart-scope"]'));
  d.window.close();
}

// T14做题记忆: answer 2 questions in a chapter, leave, re-enter -> resumes at q3
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  // pick a chapter with >= 3 questions (official sample chapter only has 2)
  const ch = [...doc(d).querySelectorAll('.chapter')].find(c => {
    const m = c.textContent.match(/已练 (\d+)\/(\d+)/);
    return m && Number(m[2]) >= 3;
  });
  const chId = ch.querySelector('[data-act="start-chapter"]').dataset.chapter;
  ch.querySelector('[data-act="start-chapter"]').click();
  await wait(80);
  const num = () => doc(d).querySelector('.q-head .num').textContent.trim();
  ok('T14 chapter starts at 1', num().startsWith('1 /'));
  click(d, '.opt');                                       // answer q1 -> reveals
  await wait(60);
  click(d, '[data-act="next"]');                          // -> q2
  await wait(60);
  click(d, '.opt');                                       // answer q2
  await wait(60);
  click(d, '[data-act="next"]');                          // -> q3
  await wait(400);                                        // flush progress
  ok('T14 now at 3', num().startsWith('3 /'));
  click(d, '#backBtn');                                   // leave
  await wait(100);
  const again = doc(d).querySelector(`[data-act="start-chapter"][data-chapter="${chId}"]`);
  const chCard = [...doc(d).querySelectorAll('.chapter')].find(c => c.querySelector(`[data-chapter="${chId}"]`));
  ok('T14 resume hint text', chCard.textContent.includes('上次第 3 题'));
  ok('T14 restart offered', !!doc(d).querySelector('[data-act="restart-scope"]'));
  again.click();                                          // re-enter
  await wait(100);
  ok('T14 resumes at q3 (not q1)', num().startsWith('3 /'));
  d.window.close();
}

// T15 restart scope clears history and starts at q1 (with confirm)
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  doc(d).querySelector('[data-act="start-chapter"]').click();
  await wait(80);
  click(d, '.opt');
  await wait(400);
  click(d, '#backBtn');
  await wait(100);
  click(d, '[data-act="restart-scope"]');
  await wait(60);
  ok('T15 restart asks confirm', doc(d).getElementById('modal').textContent.includes('重新练习本章'));
  click(d, '[data-act="confirm-ok"]');
  await wait(120);
  ok('T15 restarted at q1', doc(d).querySelector('.q-head .num').textContent.trim().startsWith('1 /'));
  ok('T15 history cleared', Object.keys(JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).history).length === 0);
  d.window.close();
}

// T16 memorize mode shows answers, marks and advances
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-memorize"]');               // subject-level
  await wait(100);
  ok('T16 memorize tag', doc(d).querySelector('.tag').textContent === '背题');
  ok('T16 answer revealed', !!doc(d).querySelector('.opt.right') &&
    doc(d).querySelector('.feedback').textContent.includes('正确答案'));
  ok('T16 no answer buttons', !doc(d).querySelector('[data-act="pick"]'));
  click(d, '[data-act="memorize-mark"][data-ok="0"]');   // not remembered
  await wait(80);
  ok('T16 advanced to q2', doc(d).querySelector('.q-head .num').textContent.trim().startsWith('2 /'));
  ok('T16 added to wrong book', JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).wrong.length === 1);
  d.window.close();
}

// T17 subject-level restart clears whole-bank history
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-seq"]');
  await wait(80);
  click(d, '.opt');
  await wait(400);
  click(d, '#backBtn');
  await wait(100);
  ok('T17 subject restart offered', !!doc(d).querySelector('[data-act="restart-scope"]:not([data-chapter])'));
  click(d, '[data-act="restart-scope"]:not([data-chapter])');
  await wait(60);
  click(d, '[data-act="confirm-ok"]');
  await wait(120);
  ok('T17 subject restarted at q1', doc(d).querySelector('.q-head .num').textContent.trim().startsWith('1 /'));
  ok('T17 subject history cleared', Object.keys(JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).history).length === 0);
  d.window.close();
}

// T18 case memorize reveals reference answers without interaction
{
  const d = boot();
  await wait(120);
  doc(d).querySelectorAll('.subject')[3].click();      // case bank
  await wait(100);
  click(d, '[data-act="start-memorize"]');
  await wait(120);
  ok('T18 case memorize revealed', !!doc(d).querySelector('.feedback') &&
    !doc(d).querySelector('[data-act="reveal-sub"]'));
  d.window.close();
}

// T19 chapter exam: count dialog -> sampled paper with capped duration
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  const ch = [...doc(d).querySelectorAll('.chapter')].find(c => /\/(\d+)/.test(c.textContent) && Number(c.textContent.match(/\/(\d+)/)[1]) >= 10);
  const chName = ch.querySelector('.t').textContent;
  ch.querySelector('[data-act="start-chapter-exam"]').click();
  await wait(60);
  ok('T19 dialog shows chapter name', doc(d).getElementById('modal').textContent.includes(chName));
  click(d, '[data-act="exam-preset"][data-n="10"]');
  await wait(30);
  ok('T19 preset updates hint', doc(d).getElementById('modal').textContent.includes('10 题 · 15:00'));
  click(d, '[data-act="exam-start"]');
  await wait(100);
  ok('T19 paper has 10 questions', doc(d).querySelector('.q-head .num').textContent.trim().endsWith('/ 10'));
  ok('T19 timer = 10 x 90s', doc(d).getElementById('timer').textContent === '15:00');
  // custom count validation
  d.window.close();
}

// T20 custom exam count rejects out-of-range, accepts valid
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  const ch = [...doc(d).querySelectorAll('.chapter')].find(c => /\/(\d+)/.test(c.textContent) && Number(c.textContent.match(/\/(\d+)/)[1]) >= 10);
  ch.querySelector('[data-act="start-chapter-exam"]').click();
  await wait(60);
  const inp = () => doc(d).getElementById('examCustom');
  inp().value = '4'; inp().dispatchEvent(new d.window.Event('input', { bubbles: true }));
  click(d, '[data-act="exam-start"]');
  await wait(60);
  ok('T20 below min rejected (dialog stays)', doc(d).getElementById('modal').hidden === false);
  inp().value = '7'; inp().dispatchEvent(new d.window.Event('input', { bubbles: true }));
  click(d, '[data-act="exam-start"]');
  await wait(100);
  ok('T20 custom 7 accepted', doc(d).querySelector('.q-head .num').textContent.trim().endsWith('/ 7'));
  ok('T20 custom timer 10:30', doc(d).getElementById('timer').textContent === '10:30');
  d.window.close();
}

// T21 FAB answer card + flag + legend
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-exam"]');
  await wait(60);
  click(d, '[data-act="confirm-ok"]');
  await wait(100);
  ok('T21 exam has next button + top submit', !!doc(d).querySelector('.bottombar [data-act="next"]') &&
    doc(d).getElementById('submitTopBtn').hidden === false);
  ok('T21 topbar sheet present with counter & no floating fab', doc(d).getElementById('sheetTopBtn').hidden === false &&
    doc(d).getElementById('sheetTopBtn').textContent.includes('/') && !doc(d).querySelector('.fab'));
  ok('T21 no old 题卡 button', ![...doc(d).querySelectorAll('.bottombar .btn')].some(b => b.textContent.includes('题卡')));
  click(d, '.opt');
  await wait(60);
  ok('T21 topbar sheet counter incremented', doc(d).querySelector('#sheetTopBtn span').textContent === '1/100');
  click(d, '[data-act="toggle-flag"]');
  await wait(60);
  ok('T21 flag toggled (button + topbar sheet)', !!doc(d).querySelector('[data-act="toggle-flag"].on') &&
    doc(d).getElementById('sheetTopBtn').classList.contains('flagged'));
  click(d, '#sheetTopBtn');
  await wait(60);
  const sheet = doc(d).getElementById('modal');
  ok('T21 sheet legend for exam', sheet.textContent.includes('已答') && sheet.textContent.includes('待检查') && sheet.textContent.includes('未答'));
  ok('T21 sheet cells show done + flag', !!sheet.querySelector('.sheet-grid .done') && !!sheet.querySelector('.sheet-grid .flag'));
  d.window.close();
}

// T22 empty answer = view answer (not scored, not in wrong book)
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  doc(d).querySelector('[data-act="start-chapter"]').click();
  await wait(80);
  click(d, '[data-act="view-answer"]');
  await wait(80);
  ok('T22 viewed verdict', doc(d).querySelector('.feedback').textContent.includes('已看答案（不计对错）'));
  ok('T22 answer options orange', !!doc(d).querySelector('.opt.viewed') && !doc(d).querySelector('.opt.right'));
  const st = JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1'));
  ok('T22 no history / wrong entry', Object.keys(st.history).length === 0 && st.wrong.length === 0);
  click(d, '#sheetTopBtn');
  await wait(60);
  ok('T22 sheet shows viewed state', !!doc(d).querySelector('.sheet-grid .viewed'));
  d.window.close();
}

// T23 explanation collapse: default expanded, toggle collapses to one-line preview, persists globally, memorize never collapses
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  doc(d).querySelector('[data-act="start-chapter"]').click();
  await wait(80);
  click(d, '.opt');
  await wait(80);
  ok('T23 explain expanded by default', !!doc(d).querySelector('.explain:not(.collapsed)') &&
    doc(d).querySelector('.explain-head').getAttribute('aria-expanded') === 'true');
  click(d, '.explain-head');
  await wait(60);
  ok('T23 collapsed after click', !!doc(d).querySelector('.explain.collapsed') &&
    doc(d).querySelector('.explain-head').textContent.includes('展开'));
  ok('T23 pref persisted', JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).prefs.explainCollapsed === true);
  click(d, '[data-act="next"]');
  await wait(60);
  click(d, '.opt');
  await wait(60);
  const sm = doc(d).querySelector('[data-act="submit-multi"]');   // multi needs confirm
  if (sm) { sm.disabled = false; sm.click(); await wait(60); }
  ok('T23 next question also collapsed (global memory)', !!doc(d).querySelector('.explain.collapsed'));
  click(d, '#sheetTopBtn');
  await wait(60);
  const sheet = doc(d).getElementById('modal');
  ok('T23 sheet grouped by type', !!sheet.querySelector('.sg-title') && sheet.querySelectorAll('.sg-title').length >= 2);
  ok('T23 multi cells dashed', !!sheet.querySelector('.sheet-grid .multi'));
  click(d, '[data-act="close-modal"]');
  await wait(40);
  d.window.close();
  // memorize mode never collapses even with pref on
  const d2 = boot();
  await wait(120);
  click(d2, '.subject');
  await wait(80);
  click(d2, '[data-act="start-memorize"]');
  await wait(80);
  ok('T23 memorize never collapses', !!doc(d2).querySelector('.explain:not(.collapsed)'));
  d2.window.close();
}

// T24 mastery: wrong -> entry (wrong=1, streak=0); two consecutive right -> mastered; wrong again -> reset
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  doc(d).querySelector('[data-act="start-chapter"]').click();   // law official chapter: 2 questions
  await wait(80);
  // learn the correct answer of q1 by viewing it (not scored), then restart the chapter
  click(d, '[data-act="view-answer"]'); await wait(80);
  const ans = (doc(d).querySelector('.feedback').textContent.match(/正确答案：([A-E])/) || [])[1];
  ok('T24 answer letter parsed', !!ans);
  click(d, '#backBtn'); await wait(100);            // back -> subject page (chapter cards visible)

  const entry = () => {
    const st = JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1'));
    const id = Object.keys(st.wrongEntries)[0];
    return id ? { id, ...st.wrongEntries[id] } : null;
  };
  const answer = key => { click(d, `[data-act="pick"][data-key="${key}"]`); };

  // 1) wrong answer -> entry created, streak 0
  const wrongKey = ans === 'A' ? 'B' : 'A';
  doc(d).querySelector('[data-act="start-chapter"]').click(); await wait(80);
  answer(wrongKey); await wait(100);
  const e1 = entry();
  ok('T24 wrong creates entry (wrong=1, streak=0, not mastered)', e1 && e1.wrong === 1 && e1.streak === 0 && !e1.mastered);
  const qid = e1.id;
  // 2) right once -> streak 1, still not mastered
  click(d, '#backBtn'); await wait(100);
  doc(d).querySelector('[data-act="start-chapter"]').click(); await wait(80);
  answer(ans); await wait(100);
  const e2 = JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).wrongEntries[qid];
  ok('T24 one right -> streak 1, not mastered', e2.streak === 1 && !e2.mastered);
  // 3) right again -> streak 2 -> mastered
  click(d, '#backBtn'); await wait(100);
  doc(d).querySelector('[data-act="start-chapter"]').click(); await wait(80);
  answer(ans); await wait(100);
  const e3 = JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).wrongEntries[qid];
  ok('T24 two consecutive right -> mastered', e3.streak === 2 && e3.mastered === true);
  // 4) wrong again -> reset, un-mastered
  click(d, '#backBtn'); await wait(100);
  doc(d).querySelector('[data-act="start-chapter"]').click(); await wait(80);
  answer(wrongKey); await wait(100);
  const e4 = JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).wrongEntries[qid];
  ok('T24 wrong after mastery -> reset (wrong=2, streak=0, not mastered)', e4.wrong === 2 && e4.streak === 0 && !e4.mastered);
  // wrong book shows status line + filter + actions
  doc(d).querySelectorAll('#tabbar .tab')[1].click(); await wait(150);
  const wtxt = doc(d).getElementById('app').textContent;
  ok('T24 wrong book shows status + actions', wtxt.includes('未掌握') && wtxt.includes('错 2 次') &&
    !!doc(d).querySelector('[data-act="wrong-filter"][data-val="mastered"]') && !!doc(d).querySelector('[data-act="set-mastered"]'));
  click(d, '[data-act="set-mastered"][data-ok="1"]'); await wait(80);
  ok('T24 manual mark mastered', JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).wrongEntries[qid].mastered === true);
  d.window.close();
}

// T25 history: practice exit writes a record; exam writes a record with overtime; detail page + review
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-seq"]');                 // 20+ questions so record is visible (>5)
  await wait(80);
  for (let i = 0; i < 6; i++) {
    click(d, '.opt'); await wait(60);
    const sm = doc(d).querySelector('[data-act="submit-multi"]');
    if (sm) { if (sm.disabled) { click(d, '.opt:nth-of-type(2)'); await wait(60); } sm.click(); await wait(60); }
    const nx = doc(d).querySelector('[data-act="next"]');
    if (nx && !nx.disabled) { nx.click(); await wait(60); }
  }
  click(d, '#backBtn');                               // leave -> record
  await wait(120);
  const recs = JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).records;
  ok('T25 practice exit wrote record', recs.length === 1 && recs[0].mode === 'practice' && recs[0].answered >= 6);
  // history page
  doc(d).querySelectorAll('#tabbar .tab')[2].click();  // 历史 tab (index 2 now)
  await wait(100);
  ok('T25 history page lists record', d.window.location.hash === '#/history' && !!doc(d).querySelector('.list-item.rec'));
  ok('T25 tabbar has 5 tabs', doc(d).querySelectorAll('#tabbar .tab').length === 5);
  click(d, '.list-item.rec');
  await wait(150);
  ok('T25 detail page', d.window.location.hash.startsWith('#/history/') && !!doc(d).querySelector('.score'));
  click(d, '[data-act="review-record"]');
  await wait(100);
  ok('T25 review session', d.window.location.hash === '#/quiz' && !!doc(d).querySelector('.feedback'));
  d.window.close();
}

// T26 same-scope dedupe + short records hidden
{
  const seed = JSON.stringify({ records: [
    { id: 'a', mode: 'practice', subject: 'law', scope: { kind: 'subject', id: 'law' }, count: 3, answered: 3, correct: 1, durationSec: 10, ts: 1 },
    { id: 'b', mode: 'practice', subject: 'law', scope: { kind: 'subject', id: 'law' }, count: 20, answered: 20, correct: 10, durationSec: 100, ts: 2 },
    { id: 'c', mode: 'exam', subject: 'law', scope: null, count: 10, answered: 10, correct: 9, durationSec: 100, ts: 3 },
  ] });
  const d = boot({ hash: '#/history', prefs: { __seed: true } });
  await wait(120);
  // seed via state is loaded at boot, so inject before boot instead:
  d.window.close();
  const vc = new VirtualConsole();
  const dom = new JSDOM(HTML, { url: 'http://localhost/#/history', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.localStorage.setItem('nuclear_qbank_v1', seed); } });
  await wait(200);
  const txt = dom.window.document.getElementById('app').textContent;
  ok('T26 short record hidden with hint', txt.includes('1 条 ≤5 题的短记录已自动隐藏') && !txt.includes('答对 1/3'));
  ok('T26 long records shown', txt.includes('50%') && txt.includes('90%'));
  ok('T26 practice + exam both listed', txt.includes('练习') && txt.includes('考试'));
  dom.window.close();
}

// T27 memorize mode only marks correct options as .right (distractors dimmed)
{
  const d = boot();
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-memorize"]');
  await wait(100);
  const rights = doc(d).querySelectorAll('.opt.right').length;
  const dims = doc(d).querySelectorAll('.opt.dim').length;
  ok('T27 memorize highlights only correct option(s)', rights >= 1 && dims >= 1);
  d.window.close();
}

// T28 theme switcher in settings updates data-theme and persists
{
  const d = boot();
  await wait(120);
  doc(d).querySelectorAll('#tabbar .tab')[4].click();
  await wait(80);
  click(d, '[data-act="set-theme"][data-theme="dark"]');
  await wait(40);
  ok('T28 dark theme applied', doc(d).documentElement.getAttribute('data-theme') === 'dark');
  click(d, '[data-act="set-theme"][data-theme="light"]');
  await wait(40);
  ok('T28 light theme applied', doc(d).documentElement.getAttribute('data-theme') === 'light');
  d.window.close();
}

// T29 case exam (subject & chapter) shows confirmation dialog before entering exam
{
  const d = boot();
  await wait(120);
  doc(d).querySelectorAll('.subject')[3].click();      // case bank
  await wait(100);
  click(d, '[data-act="start-exam"]');
  await wait(60);
  ok('T29 case subject exam confirms first', d.window.location.hash === '#/subject/case' &&
    doc(d).getElementById('modal').hidden === false &&
    doc(d).getElementById('modal').textContent.includes('案例分析模拟考'));
  click(d, '[data-act="close-modal"]');
  await wait(40);
  click(d, '[data-act="start-chapter-exam"]');
  await wait(60);
  ok('T29 case chapter exam confirms first', d.window.location.hash === '#/subject/case' &&
    doc(d).getElementById('modal').hidden === false &&
    doc(d).getElementById('modal').textContent.includes('案例考试'));
  click(d, '[data-act="confirm-ok"]');
  await wait(100);
  ok('T29 case exam starts after confirm', d.window.location.hash === '#/quiz' &&
    doc(d).getElementById('timer').hidden === false);
  d.window.close();
}

// T30 PWA install bar: hidden in single-file, shown in PWA, disappears on dismiss / appinstalled
{
  const d1 = boot(); // single-file
  await wait(100);
  ok('T30 install bar hidden in single-file', !doc(d1).querySelector('.install-bar'));
  d1.window.close();

  const d2 = boot({ pwa: true });
  await wait(120);
  ok('T30 install bar shown in PWA', !!doc(d2).querySelector('.install-bar'));
  click(d2, '[data-act="dismiss-install"]');
  await wait(40);
  ok('T30 dismiss hides home install bar', !doc(d2).querySelector('.install-bar'));
  doc(d2).querySelectorAll('#tabbar .tab')[4].click();
  await wait(80);
  ok('T30 settings still offers install button', !!doc(d2).querySelector('[data-act="install-app"]'));
  d2.window.dispatchEvent(new d2.window.Event('appinstalled'));
  await wait(40);
  ok('T30 appinstalled hides install button', !doc(d2).querySelector('[data-act="install-app"]'));
  d2.window.close();
}

// T30 theme style picker (teal / warm / classic) is orthogonal to dark/light mode & persists
{
  const d = boot();
  await wait(120);
  doc(d).querySelectorAll('#tabbar .tab')[4].click();
  await wait(80);
  ok('T30 default style is teal', doc(d).documentElement.dataset.style === 'teal');
  click(d, '[data-act="set-style"][data-style="warm"]');
  await wait(40);
  click(d, '[data-act="set-theme"][data-theme="dark"]');
  await wait(40);
  ok('T30 warm + dark orthogonal', doc(d).documentElement.dataset.style === 'warm' &&
    doc(d).documentElement.getAttribute('data-theme') === 'dark');
  click(d, '[data-act="set-style"][data-style="classic"]');
  await wait(40);
  ok('T30 classic persisted without resetting dark', doc(d).documentElement.dataset.style === 'classic' &&
    doc(d).documentElement.getAttribute('data-theme') === 'dark' &&
    JSON.parse(d.window.localStorage.getItem('nuclear_qbank_v1')).prefs.style === 'classic');
  d.window.close();
}

// T31 Home resume banner countdown ticks live every second in-place & shows overtime
{
  const snap = JSON.parse(examSeed);
  snap.endAt = Date.now() + 90 * 1000;
  const d = boot({ hash: '#/', seed: JSON.stringify(snap) });
  await wait(150);
  const el1 = doc(d).querySelector('.resume-time');
  const t1 = el1?.textContent;
  await wait(1150);
  const el2 = doc(d).querySelector('.resume-time');
  const t2 = el2?.textContent;
  ok('T31 resume countdown ticks in-place without DOM rebuild', !!el1 && el1 === el2 && t1 !== t2);
  click(d, '[data-act="discard-session"]');
  await wait(60);
  ok('T31 discard stops & removes resume banner', !doc(d).querySelector('.resume-time'));
  d.window.close();
  // expired unfinished exam shows overtime badge on Home
  snap.endAt = Date.now() - 4000;
  const d2 = boot({ hash: '#/', seed: JSON.stringify(snap) });
  await wait(150);
  const ot = doc(d2).querySelector('.resume-time');
  ok('T31 expired resume banner shows overtime', !!ot && ot.textContent.includes('超时 +') && ot.classList.contains('overtime'));
  d2.window.close();
}

console.log(`\nALL ${passed} ASSERTIONS PASSED`);
