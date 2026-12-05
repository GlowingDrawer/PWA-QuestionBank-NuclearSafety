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

function boot({ hash = '#/', seed = null, pwa = false } = {}) {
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
  click(d, '[data-act="start-exam"]');        // -> exam quiz
  await wait(80);
  ok('T2 exam timer visible', doc(d).getElementById('timer').hidden === false);
  click(d, '.opt');                           // answer q1
  await wait(350);                            // debounce flush
  examSeed = d.window.localStorage.getItem(SESSION_KEY);
  ok('T2 session persisted (exam)', saved(d)?.mode === 'exam' && Object.keys(saved(d).answers).length === 1);

  click(d, '#menuBtn');                       // leave quiz -> guard
  await wait(30);
  ok('T3 exit confirm shown', doc(d).getElementById('modal').hidden === false &&
    doc(d).getElementById('modal').textContent.includes('退出模拟考'));
  click(d, '[data-act="close-modal"]');       // cancel stays
  await wait(30);
  ok('T3 cancel keeps quiz', d.window.location.hash === '#/quiz');
  click(d, '#menuBtn');
  await wait(30);
  click(d, '[data-act="confirm-ok"]');        // exit & save
  await wait(80);
  ok('T3 exited to settings', d.window.location.hash === '#/settings');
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

// T6 expired while away -> auto finish on resume
{
  const snap = JSON.parse(examSeed);
  snap.endAt = Date.now() - 5000;
  const d = boot({ hash: '#/quiz', seed: JSON.stringify(snap) });
  await wait(250);
  ok('T6 expired auto-finish to result', !!doc(d).querySelector('.score'));
  ok('T6 session cleared after finish', d.window.localStorage.getItem(SESSION_KEY) === null);
  d.window.close();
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
  doc(d).querySelectorAll('#tabbar .tab')[3].click(); // settings tab
  await wait(80);
  const txt = doc(d).getElementById('app').textContent;
  ok('T11 settings app version', txt.includes('应用版本：v1.2.0'));
  ok('T11 settings bank version', txt.includes('题库版本：'));
  ok('T11 settings run mode', txt.includes('离线单文件版'));
  ok('T11 no release notes line', !txt.includes('本版要点'));
  ok('T11 versions on one line', /应用版本：v1\.2\.0 · 题库版本：/.test(txt));
  d.window.close();
}

// T12 bottom tab bar: visibility, active state, collect kind switch, hidden in quiz
{
  const d = boot();
  await wait(120);
  const bar = doc(d).getElementById('tabbar');
  ok('T12 tabbar visible on home', bar.hidden === false && bar.querySelectorAll('.tab').length === 4);
  ok('T12 home tab active', bar.querySelectorAll('.tab')[0].classList.contains('on'));
  bar.querySelectorAll('.tab')[2].click(); // search
  await wait(120);
  ok('T12 search tab active', d.window.location.hash === '#/search' &&
    bar.querySelectorAll('.tab')[2].classList.contains('on'));
  bar.querySelectorAll('.tab')[1].click(); // collect
  await wait(150);
  ok('T12 collect tab active', d.window.location.hash === '#/collect' &&
    bar.querySelectorAll('.tab')[1].classList.contains('on'));
  ok('T12 kind seg present', !!doc(d).querySelector('[data-act="col-kind"][data-kind="fav"]'));
  click(d, '[data-act="col-kind"][data-kind="fav"]');
  await wait(80);
  ok('T12 switch to fav', doc(d).getElementById('title').textContent === '收藏夹');
  // quiz hides tabbar
  click(d, '#backBtn');
  await wait(120);
  click(d, '.subject');
  await wait(80);
  click(d, '[data-act="start-seq"]');
  await wait(80);
  ok('T12 tabbar hidden in quiz', doc(d).getElementById('tabbar').hidden === true);
  ok('T12 gear visible in quiz', doc(d).getElementById('menuBtn').hidden === false);
  d.window.close();
}

console.log(`\nALL ${passed} ASSERTIONS PASSED`);