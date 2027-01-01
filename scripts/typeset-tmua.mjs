// Render only Dr. WANG's authored practice sets. An entry can span several PDF pages.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import katex from 'katex';
import {chromium} from 'playwright';
import {PDFDocument} from 'pdf-lib';

const root = fileURLToPath(new URL('../',import.meta.url));
const edition = path.join(root,'src/data/tmua-practice-lessons');
const output = path.join(root,'public/tmua-practice');
const catalogue = JSON.parse(await fs.readFile(path.join(root,'src/data/tmua-practice-collection.json'),'utf8'));
const cjkFont = pathToFileURL(path.join(root,'public/fonts/tmua-print-zh.otf')).href;
const printCSS = await fs.readFile(new URL('./tmua-print.css',import.meta.url),'utf8');
const template = printCSS.replace('__CJK_FONT__',cjkFont);
const require = createRequire(import.meta.url);
const css = pathToFileURL(require.resolve('katex/dist/katex.min.css')).href;
const chrome = [process.env.CHROME_BIN,chromium.executablePath(),'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
const sourceFiles = await fs.readdir(edition);
const input = new Map();
for(const name of sourceFiles.sort()){
  const content = await fs.readFile(path.join(edition,name),'utf8');
  input.set(name,JSON.parse(content));
}
const setId = i => String(i+1).padStart(2,'0');
const dest = (n,kind)=>path.join(output,'papers',n+'-'+kind+'.pdf');
const kinds = ['questions','solutions'];
const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function rich(text){
  if(typeof text!=='string'||!text.trim())throw Error('Empty lesson text');
  return text.split(/(\$[^$]+\$)/g).map(s=>s.startsWith('$')&&s.endsWith('$')&&s.length>1
    ? katex.renderToString(s.slice(1,-1),{output:'html',strict:'error',throwOnError:true,trust:false}) : escape(s).replaceAll('\n','<br>')).join('');
}
function article(paper,q,id,n,kind){
  const questions = kind==='questions';
  let content;
  if(questions){
    content='<div lang="en">'+rich(n.summary)+'</div><div lang="zh-CN" class="zh">'+rich(n.summaryZh)+'</div>';
  }else{
    content='<div class="result">'+rich(n.answer)+'<br>'+rich(n.answerZh)+'</div>'+n.methods.map((m,i)=>{
      if(!m.steps?.length||m.steps.length!==m.stepsZh?.length||!m.topics?.length)throw Error('Incomplete method '+id);
      return '<h3>'+(i+1)+'. '+escape(m.title)+' · '+escape(m.titleZh)+'</h3><p class="topics">'+m.topics.map(t=>escape(t.en)+' / '+escape(t.zh)).join(' · ')+'</p><ol>'+m.steps.map((s,j)=>'<li><div>'+rich(s)+'</div><div class="zh">'+rich(m.stepsZh[j])+'</div></li>').join('')+'</ol>';
    }).join('');
  }
  return '<article><header>Dr. WANG · '+escape(paper.label)+' · '+(questions?'Questions / 题目':'Solutions / 解析')+'</header><h2>'+id+' · '+escape(q.title)+'</h2>'+content+'</article>';
}
await fs.mkdir(path.join(output,'papers'),{recursive:true});
const scratch = await fs.mkdtemp(path.join(os.tmpdir(),'tmua-print-'));
const file = path.join(scratch,'question.html');
const browser = await chromium.launch({executablePath:chrome,args:['--no-sandbox','--allow-file-access-from-files','--disable-dev-shm-usage']});
try{
  const page = await browser.newPage();
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><link href="'+escape(css)+'" rel="stylesheet"><style>'+template+'</style></head><body></body></html>';
  await fs.writeFile(file,html);
  await page.goto(pathToFileURL(file).href,{waitUntil:'load'});
  await page.emulateMedia({media:'print'});
  const pages = {};
  for(const [i,paper] of catalogue.papers.entries()){
    const data = input.get((i+1)+'.json');
    if(!data || Object.keys(data).length!==paper.questions.length) throw Error('Incomplete set '+paper.id);
    for(const kind of kinds){
      const combined = await PDFDocument.create();
      combined.setTitle('Dr. WANG · '+paper.label+' · '+kind);
      combined.setAuthor('Dr. WANG');
      for(const q of paper.questions){
        const id=(i+1)+'.'+q.n, entry=data[id];
        if(!entry)throw Error('Missing '+id);
        await page.evaluate(async markup=>{
          document.body.innerHTML = markup;
          // Force layout so newly used CJK and KaTeX fonts load before printing.
          document.body.getBoundingClientRect();
          await document.fonts.ready;
        },article(paper,q,id,entry,kind));
        const bytes = await page.pdf({preferCSSPageSize:true,printBackground:true});
        const single = await PDFDocument.load(bytes);
        const first = combined.getPageCount()+1;
        const printed = await combined.copyPages(single,single.getPageIndices());
        if(!printed.length)throw Error('No printed pages for '+id+' '+kind);
        for(const sheet of printed)combined.addPage(sheet);
        (pages[q.id]??={set:setId(i)})[kind]=[first,combined.getPageCount()];
      }
      await fs.writeFile(dest(setId(i),kind),await combined.save());
    }
    console.log('Printed '+paper.label+' ('+paper.questions.length+' paired entries).');
  }
  await fs.writeFile(path.join(output,'page-map.json'),JSON.stringify(pages));
}finally{
  await browser.close();
  await fs.rm(scratch,{recursive:true,force:true});
}
