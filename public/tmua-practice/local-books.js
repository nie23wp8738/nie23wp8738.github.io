const kinds = ['questions', 'solutions', 'notes'];
let database;
const memory = new Map();

async function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('tmua-practice-local-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('books');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return database;
}

async function access(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', mode);
    const request = operation(tx.objectStore('books'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage unavailable'));
  });
}

export async function storedBook(kind) {
  if (!kinds.includes(kind)) throw new TypeError('Unknown file type');
  if (memory.has(kind)) return memory.get(kind);
  try { return await access('readonly', store => store.get(kind)); } catch { return null; }
}

export async function getPracticeBook(kind) {
  const book = await storedBook(kind);
  if (!(book?.file instanceof Blob)) throw new Error('Select the local TMUA ' + kind + ' PDF in the practice collection.');
  return book.file;
}

async function sha256(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function textList(values) {
  return Array.isArray(values) && values.length > 0 && values.every(s => typeof s === 'string' && s.trim());
}
function validGuide(guide) {
  return guide && textList([guide.summary, guide.summaryZh, guide.answer, guide.answerZh]) &&
    Array.isArray(guide.methods) && guide.methods.length > 0 && guide.methods.every(method =>
      method && textList([method.title, method.titleZh]) && textList(method.steps) && textList(method.stepsZh) &&
      Array.isArray(method.topics) && method.topics.every(topic => topic && textList([topic.en, topic.zh])));
}

export async function importBook(kind, file) {
  let record;
  if (kind === 'notes') {
    if (file.size > 8 * 1024 * 1024) throw new Error('notes');
    let notes;
    try { notes = JSON.parse(await file.text()); } catch { throw new Error('notes'); }
    if (!notes || typeof notes !== 'object' || Array.isArray(notes) || !Object.keys(notes).length ||
        !Object.entries(notes).every(([key, value]) => /^\d+\.\d+$/.test(key) && validGuide(value))) throw new Error('notes');
    record = {name:file.name, notes};
  } else {
    if (!['questions', 'solutions'].includes(kind)) throw new Error('kind');
    const response = await fetch('/tmua-practice/books.json');
    if (!response.ok) throw new Error('manifest');
    const accepted = await response.json();
    const digest = await sha256(file);
    if (!accepted[kind]?.includes(digest)) throw new Error('edition');
    record = {name:file.name, hash:digest, file};
  }
  try {
    await access('readwrite', store => store.put(record, kind));
    memory.delete(kind);
  } catch {
    record.temporary = true;
    memory.set(kind, record);
  }
  return record;
}

export async function forgetBooks() {
  memory.clear();
  try { await access('readwrite', store => store.clear()); } catch (error) {
    if (await Promise.all(kinds.map(storedBook)).then(items => items.some(Boolean))) throw error;
  }
}

export async function getPracticePages(kind, oneBasedPages) {
  if (!['questions', 'solutions'].includes(kind) || !Array.isArray(oneBasedPages) || !oneBasedPages.length) throw new TypeError('Invalid worksheet');
  const file = await getPracticeBook(kind);
  const {PDFDocument, PDFName} = await import('/worksheet-engine.js');
  const original = await PDFDocument.load(await file.arrayBuffer());
  const indices = oneBasedPages.map(page => page - 1);
  if (indices.some(i => !Number.isInteger(i) || i < 0 || i >= original.getPageCount())) throw new Error('Invalid source page');
  const result = await PDFDocument.create();
  for (const page of await result.copyPages(original, indices)) {
    page.node.delete(PDFName.of('Annots'));
    result.addPage(page);
  }
  result.setTitle('TMUA practice ' + kind);
  result.setAuthor('Dr. WANG');
  return new Blob([await result.save()], {type:'application/pdf'});
}
