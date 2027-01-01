import {storedBook, getPracticePages, importBook, forgetBooks} from './local-books.js';
export {getPracticeBook, getPracticePages} from './local-books.js';
const index = document.querySelector('[data-practice-index]');
const reader = document.querySelector('[data-practice-reader]');
const root = index || reader;
const zh = root?.dataset.lang === 'zh';
const t = (en, cn) => zh ? cn : en;
const available = new Set();
const changed = 'tmua:books-changed';
function printable(kind, items) {
  return getPracticePages(kind, items.map(item => Number(kind === 'questions' ? item.dataset.question : item.dataset.solution)));
}

function message(text) {
  const feedback = root.querySelector('[data-feedback]');
  feedback.textContent = text;
  feedback.hidden = !text;
}

function enableExports(getItems) {
  const buttons = [...root.querySelectorAll('[data-export]')];
  let busy = false;
  const refresh = () => buttons.forEach(button => { button.disabled = busy || !available.has(button.dataset.export) || !getItems().length; });
  buttons.forEach(button => button.addEventListener('click', async () => {
    const items = getItems();
    if (!items.length || busy) return;
    const kind = button.dataset.export;
    busy = true;
    refresh();
    message(t('Preparing PDF…', '正在生成 PDF…'));
    try {
      const url = URL.createObjectURL(await printable(kind, items));
      const link = document.createElement('a');
      link.download = (reader?.dataset.id || 'tmua-practice-worksheet') + '-' + kind + '.pdf';
      link.href = url;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      message(t('PDF ready for download.', 'PDF 已生成，可供下载。'));
    } catch {
      message(t('Could not prepare the PDF. Select the matching local file and retry.', 'PDF 生成失败，请选择对应的本机文件后重试。'));
    } finally {
      busy = false;
      refresh();
    }
  }));
  root.addEventListener(changed, refresh);
  return refresh;
}

if (index) {
  const inputs = [...index.querySelectorAll('input[type=checkbox]')];
  const selected = () => inputs.filter(input => input.checked);
  const refreshExports = enableExports(selected);
  const storageKey = 'tmua-practice-selection-v1';
  try {
    const restored = new Set(JSON.parse(sessionStorage.getItem(storageKey) || '[]'));
    inputs.forEach(input => { input.checked = restored.has(input.value); });
  } catch { /* Private browsing may disable session storage. */ }
  const clear = index.querySelector('[data-clear]');
  function updateSelection() {
    const items = selected();
    clear.disabled = !items.length;
    index.querySelector('[data-count]').textContent = t(items.length + ' selected', '已选 ' + items.length + ' 题');
    refreshExports();
    message('');
    try { sessionStorage.setItem(storageKey, JSON.stringify(items.map(item => item.value))); } catch { /* Selection still works. */ }
  }
  index.addEventListener('change', event => {
    if (event.target.matches('input[type=checkbox]')) updateSelection();
  });
  clear.addEventListener('click', () => {
    inputs.forEach(input => { input.checked = false; });
    updateSelection();
  });
  for (const section of index.querySelectorAll('[data-paper]')) {
    section.querySelector('[data-select-set]').addEventListener('click', () => {
      section.querySelectorAll('[data-row]:not([hidden]) input').forEach(input => { input.checked = true; });
      updateSelection();
    });
  }
  const search = index.querySelector('[data-search]');
  search.addEventListener('input', () => {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let count = 0;
    for (const section of index.querySelectorAll('[data-paper]')) {
      let found = false;
      for (const row of section.querySelectorAll('[data-row]')) {
        const label = row.dataset.searchLabel.toLowerCase();
        const match = terms.every(term => /^q\d+$/.test(term) ? label.split(' ').includes(term) : label.includes(term));
        row.hidden = !match;
        if (match) { count++; found = true; }
      }
      section.hidden = !found;
    }
    index.querySelector('[data-result-count]').textContent = terms.length ? t(count + ' matching entries', '匹配 ' + count + ' 个题位') : '';
  });
  updateSelection();
}

function richText(parent, value, tag = 'p') {
  const element = document.createElement(tag);
  const parts = value.split(/(\$\$[\s\S]+?\$\$|\$(?:\\[\s\S]|[^$\\])+?\$)/g);
  for (const part of parts) {
    if (!part.startsWith('$') || !part.endsWith('$') || part.length < 3) {
      element.append(document.createTextNode(part));
      continue;
    }
    const display = part.startsWith('$$') && part.endsWith('$$');
    const span = document.createElement('span');
    span.dataset.display = display ? 'block' : 'inline';
    span.dataset.localMath = part.slice(display ? 2 : 1, display ? -2 : -1);
    span.textContent = part;
    element.append(span);
  }
  parent.append(element);
}

function renderNotes(notes) {
  const guide = notes?.[reader.dataset.guideKey];
  const summary = reader.querySelector('[data-local-summary]');
  const answer = reader.querySelector('[data-local-guide]');
  summary.replaceChildren();
  answer.replaceChildren();
  summary.hidden = answer.hidden = !guide;
  if (!guide) return;
  richText(summary, t(guide.summary, guide.summaryZh));
  richText(answer, t('Answer', '答案'), 'h2');
  richText(answer, t(guide.answer, guide.answerZh));
  for (const method of guide.methods) {
    richText(answer, t(method.title, method.titleZh), 'h3');
    richText(answer, method.topics.map(topic => t(topic.en, topic.zh)).join(zh ? '、' : ', '));
    const list = document.createElement('ol');
    t(method.steps, method.stepsZh).forEach(step => richText(list, step, 'li'));
    answer.append(list);
  }
  document.dispatchEvent(new Event('tmua:format-notes'));
}

if (reader) {
  enableExports(() => [reader]);
  const solutions = reader.querySelector('#solutions');
  const state = new Map();
  async function renderPreview(kind) {
    const target = reader.querySelector(kind === 'questions' ? '[data-question-preview]' : '[data-solution-preview]');
    const record = await storedBook(kind);
    if (state.get(kind)?.hash === record?.hash) return;
    const previous = state.get(kind);
    if (previous?.url) URL.revokeObjectURL(previous.url);
    target.replaceChildren();
    state.delete(kind);
    if (!record || (kind === 'solutions' && !solutions.open)) return;
    const current = {hash: record.hash};
    state.set(kind, current);
    try {
      const pdf = await printable(kind, [reader]);
      if (state.get(kind) !== current) return;
      const frame = document.createElement('iframe');
      current.url = URL.createObjectURL(pdf);
      frame.src = current.url;
      frame.title = kind === 'questions' ? t('English practice question','英文练习题') : t('English worked solution','英文解答');
      target.append(frame);
    } catch {
      if (state.get(kind) === current) { state.delete(kind); message(t('Could not open this page. Try the single-page download.', '未能打开此页，请尝试下载单页 PDF。')); }
    }
  }
  reader.addEventListener(changed, async () => {
    renderPreview('questions');
    renderPreview('solutions');
    renderNotes((await storedBook('notes'))?.notes);
  });
  solutions.addEventListener('toggle', () => { if (solutions.open) renderPreview('solutions'); });
  function openLinkedSolution() { if (location.hash === '#solutions') { solutions.open = true; solutions.scrollIntoView(); } }
  openLinkedSolution();
  window.addEventListener('hashchange', openLinkedSolution);
  window.addEventListener('pagehide', event => { if (!event.persisted) for (const item of state.values()) if (item.url) URL.revokeObjectURL(item.url); });
}

if (root) {
  const inputs = [...root.querySelectorAll('[data-local-file]')];
  const forget = root.querySelector('[data-forget]');
  function fileStatus(kind) { return root.querySelector('[data-file-status="' + kind + '"]'); }
  async function refreshFiles() {
    const records = await Promise.all(inputs.map(input => storedBook(input.dataset.localFile)));
    available.clear();
    inputs.forEach((input, i) => {
      const kind = input.dataset.localFile;
      const record = records[i];
      if (record) available.add(kind);
      fileStatus(kind).textContent = record ? (record.temporary ? t('This tab only: ', '仅本页可用：') : t('Ready: ', '就绪：')) + record.name : t('No file selected', '尚未选择文件');
    });
    forget.hidden = !available.size;
    root.dispatchEvent(new Event(changed));
  }
  for (const input of inputs) input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const kind = input.dataset.localFile;
    input.disabled = true;
    fileStatus(kind).textContent = t('Checking file…', '正在核对文件…');
    try { await importBook(kind, file); await refreshFiles(); }
    catch (error) {
      const messages = {
        edition:t('File rejected. Select the matching book and edition.', '文件版本或类别不符，请选择配套题册或解答册。'),
        notes:t('File rejected. Choose the bilingual notes JSON for this collection.', '文件格式不符，请选择本套练习的双语题解 JSON。')
      };
      const prior = (await storedBook(kind))?.name;
      fileStatus(kind).textContent = (messages[error.message] || t('Could not verify this file. Please retry.', '未能核对文件，请重试。')) + (prior ? t(' Still using ', ' 当前仍使用 ') + prior : '');
    } finally { input.disabled = false; input.value = ''; }
  });
  forget.addEventListener('click', async () => {
    try { await forgetBooks(); await refreshFiles(); message(''); }
    catch { message(t('Could not remove the stored files. Please retry.', '未能移除已存资料，请重试。')); }
  });
  refreshFiles();
  window.addEventListener('pageshow', event => { if (event.persisted) refreshFiles(); });
}
