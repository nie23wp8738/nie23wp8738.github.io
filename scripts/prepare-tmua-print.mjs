import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile, readdir, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFile(path.join(root, name));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const lessonDir = 'src/data/tmua-practice-lessons';
const files = await readdir(path.join(root, lessonDir));
const sourceFiles = [
  ...files.filter(name => name.endsWith('.json')).map(name => lessonDir + '/' + name),
  'src/data/tmua-practice-collection.json', 'scripts/tmua-print.css',
  'scripts/typeset-tmua.mjs', 'public/fonts/tmua-print-zh.otf', 'package-lock.json'
].sort();
const collection = JSON.parse(await read('src/data/tmua-practice-collection.json'));
const outputNames = ['public/tmua-practice/page-map.json'];
for (const [i] of collection.papers.entries()) {
  const number = String(i + 1).padStart(2, '0');
  for (const kind of ['questions', 'solutions']) {
    outputNames.push('public/tmua-practice/papers/' + number + '-' + kind + '.pdf');
  }
}
const manifest = path.join(root, 'src/data/tmua-print-edition.json');
const fingerprints = async names => Object.fromEntries(await Promise.all(
  names.map(async name => [name, hash(await read(name))])
));
const sources = await fingerprints(sourceFiles);
const approved = await readFile(manifest, 'utf8').then(JSON.parse).catch(() => null);
const outputMatches = !!approved && outputNames.length === Object.keys(approved.outputs).length &&
  (await Promise.all(outputNames.map(async name =>
    await read(name).then(bytes => hash(bytes) === approved.outputs[name]).catch(() => false)
  ))).every(Boolean);
if (outputMatches && JSON.stringify(approved.sources) === JSON.stringify(sources)) {
  console.log('Verified ' + (outputNames.length - 1) + ' TMUA print files and the question page map.');
} else {
  // The component that detects stale files owns invalidation. Always render a changed edition.
  const child = spawnSync(process.execPath, [path.join(root, 'scripts/typeset-tmua.mjs')], {stdio: 'inherit'});
  if (child.error || child.status !== 0) throw child.error || new Error('Could not typeset the TMUA practice edition.');
  const edition = {sources, outputs: await fingerprints(outputNames)};
  const temp = manifest + '.' + process.pid + '.tmp';
  await writeFile(temp, JSON.stringify(edition, null, 2) + '\n');
  await rename(temp, manifest);
}
