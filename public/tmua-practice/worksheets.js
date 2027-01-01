const index = document.querySelector('[data-practice-index]');
const reader = document.querySelector('[data-practice-reader]');
const root = index || reader;
const zh = root?.dataset.lang === 'zh';
const t = (en, cn) => zh ? cn : en;
async function printable(kind, items) {
  const [{PDFDocument, PDFName}, {practiceAsset}, {loadPdfPages}] = await Promise.all([
    import('/worksheet-engine.js'), import('./pages.js'), import('/published-pdf.js')
  ]);
  const result = await PDFDocument.create();
  const documents = new Map();
  for (const item of items) {
    const asset = await practiceAsset(item.dataset.id || item.value, kind);
    const {doc, first, last} = await loadPdfPages(asset, documents, PDFDocument);
    const indices = Array.from({length:last-first+1}, (_,i)=>first+i-1);
    for (const page of await result.copyPages(doc, indices)) {
      page.node.delete(PDFName.of('Annots'));
      result.addPage(page);
    }
  }
  result.setAuthor('Dr. WANG');
  result.setTitle('TMUA bilingual '+kind);
  return new Blob([await result.save()], {type:'application/pdf'});
}
function message(text) {
  const feedback = root.querySelector('[data-feedback]');
  feedback.textContent = text;
  feedback.hidden = !text;
}

function enableExports(getItems) {
  const buttons = [...root.querySelectorAll('[data-export]')];
  let busy = false;
  const refresh = () => buttons.forEach(button => { button.disabled = busy || !getItems().length; });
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
      message(t('Could not prepare the PDF. Please retry or open the source page.', 'PDF 生成失败，请重试或打开原页。'));
    } finally {
      busy = false;
      refresh();
    }
  }));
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

if (reader) {
  enableExports(() => [reader])();
  const solutions = reader.querySelector('#solutions');
  function openLinkedSolution() {
    if (location.hash === '#solutions' && solutions) solutions.open = true;
  }
  openLinkedSolution();
  window.addEventListener('hashchange', openLinkedSolution);
}
