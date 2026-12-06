// ---------- bank loading ----------
let bankIndex = null;
const banks = {};
const inflight = {};
let allLoaded = false;

async function loadIndex() {
  if (bankIndex) return bankIndex;
  if (window.__BANK__) {
    bankIndex = window.__BANK__.index;
    Object.assign(banks, window.__BANK__.banks);
    allLoaded = true;
    return bankIndex;
  }
  const res = await fetch('data/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('无法加载题库索引');
  bankIndex = await res.json();
  return bankIndex;
}

async function loadSubject(id) {
  if (banks[id]) return banks[id];
  if (!inflight[id]) {
    inflight[id] = (async () => {
      await loadIndex();
      const meta = bankIndex.subjects.find(s => s.id === id);
      if (!meta) throw new Error('未知科目: ' + id);
      const res = await fetch(meta.file, { cache: 'no-cache' });
      if (!res.ok) throw new Error('无法加载科目题库');
      banks[id] = await res.json();
      return banks[id];
    })().finally(() => { delete inflight[id]; });
  }
  return inflight[id];
}

async function loadAllSubjects() {
  await loadIndex();
  if (allLoaded) return;
  await Promise.all(bankIndex.subjects.map(s => loadSubject(s.id)));
  allLoaded = true;
}

function allQuestions() {
  const out = [];
  for (const s of (bankIndex?.subjects || [])) {
    const b = banks[s.id];
    if (!b) continue;
    for (const q of b.questions) out.push({ ...q, subject: s.id, subjectName: s.name });
  }
  return out;
}

function findQuestion(qid) {
  for (const s of (bankIndex?.subjects || [])) {
    const b = banks[s.id];
    if (!b) continue;
    const q = b.questions.find(x => x.id === qid);
    if (q) return { ...q, subject: s.id, subjectName: s.name };
  }
  return null;
}

function matchesTrack(item) {
  if (state.track === 'all') return true;
  const t = item.track || 'common';
  return t === 'common' || t === state.track;
}

function subjectOf(qid) {
  for (const s of (bankIndex?.subjects || [])) {
    if (banks[s.id]?.questions.some(q => q.id === qid)) return s.id;
  }
  return '';
}
