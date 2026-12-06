const STORE_KEY = 'nuclear_qbank_v1';
const APP_VERSION = '1.6.0';
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const TRACK_LABELS = { common: '必考', engineering: '核工程', technology: '核技术' };
const TYPE_LABELS = { single: '单选题', multi: '多选题', case: '案例分析', short: '问答题' };

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const appEl = $('#app');
const titleEl = $('#title');
const backBtn = $('#backBtn');
const timerEl = $('#timer');
const submitTopBtn = $('#submitTopBtn');
const sheetTopBtn = $('#sheetTopBtn');
const menuBtn = $('#menuBtn');
const modalEl = $('#modal');
const toastEl = $('#toast');
const tabbarEl = $('#tabbar');
