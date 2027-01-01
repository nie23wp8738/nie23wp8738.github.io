// Render only Dr. WANG's authored practice sets. An entry can span several PDF pages.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import katex from 'katex';
import {chromium} from 'playwright';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run = promisify(execFile);

const root = fileURLToPath(new URL('../',import.meta.url));
const edition = path.join(root,'src/data/tmua-practice-lessons');
const output = path.join(root,'public/tmua-practice');
const catalogue = JSON.parse(await fs.readFile(path.join(root,'src/data/tmua-practice-collection.json'),'utf8'));
const cjkFont = pathToFileURL(path.join(root,'public/fonts/tmua-print-zh.otf')).href;
const template = (await fs.readFile(new URL('./tmua-print.css',import.meta.url),'utf8')).replace('__CJK_FONT__',cjkFont);
const require = createRequire(import.meta.url);
const css = pathToFileURL(require.resolve('katex/dist/katex.min.css')).href;
const chrome = [process.env.CHROME_BIN,chromium.executablePath(),'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
const sourceFiles = await fs.readdir(edition);
const input = new Map();
const signature = createHash('sha256').update(JSON.stringify(catalogue)).update(await fs.readFile(path.join(root,'public/fonts/tmua-print-zh.otf'))).update(template).update(await fs.readFile(fileURLToPath(import.meta.url))).update(katex.version);
for(const name of sourceFiles.sort()){
  const content = await fs.readFile(path.join(edition,name),'utf8');
  signature.update(name).update(content); input.set(name,JSON.parse(content));
}
const setId = i => String(i+1).padStart(2,'0');
const dest = (n,kind)=>path.join(output,'papers',n+'-'+kind+'.pdf');
const stamp = path.join(root,'.astro/tmua-print.sha256');
const hash = signature.digest('hex');
const kinds = ['questions','solutions'];
const targets = catalogue.papers.flatMap((p,i)=>kinds.map(kind=>dest(setId(i),kind)));
if((await fs.readFile(stamp,'utf8').catch(()=>''))===hash && targets.every(f=>existsSync(f)) && existsSync(path.join(output,'page-map.json'))){
  console.log('Verified cached TMUA edition.');process.exit(0);
}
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
await fs.mkdir(path.dirname(stamp),{recursive:true});
const scratch = await fs.mkdtemp(path.join(os.tmpdir(),'tmua-print-'));
const file = path.join(scratch,'question.html');
const browser = await chromium.launch({executablePath:chrome,args:['--no-sandbox','--allow-file-access-from-files','--disable-dev-shm-usage']});
try{
  const page = await browser.newPage();
  const pages = {};
  for(const [i,paper] of catalogue.papers.entries()){
    const data = input.get((i+1)+'.json');
    if(!data || Object.keys(data).length!==paper.questions.length) throw Error('Incomplete set '+paper.id);
    for(const kind of kinds){
      const articles=paper.questions.map(q=>{
        const id=(i+1)+'.'+q.n, entry=data[id];
        if(!entry)throw Error('Missing '+id);
        return article(paper,q,id,entry,kind);
      });
      const html='<!doctype html><html lang="en"><meta charset="utf-8"><title>Dr. WANG · '+escape(paper.label)+' · '+kind+'</title><link href="'+css+'" rel="stylesheet"><style>'+template+'</style><body>'+articles.join('')+'</body></html>';
      await fs.writeFile(file,html);
      await page.goto(pathToFileURL(file).href+'?set='+i+'-'+kind,{waitUntil:'load'});
      await page.evaluate(()=>document.fonts.ready);
      const pathPDF=dest(setId(i),kind);
      await page.pdf({path:pathPDF,preferCSSPageSize:true,printBackground:true});
      const {stdout}=await run('pdftotext',['-layout',pathPDF,'-'],{maxBuffer:6*1024*1024});
      const texts=stdout.split('\f');
      if(!texts.at(-1).trim())texts.pop();
      const starts=[];
      for(const [j,text] of texts.entries()) {
        const heading=text.match(/^\s*(\d+\.\d+)\s*·/m);
        if(heading) starts.push({id:heading[1],page:j+1});
        if(!text.trim())throw Error('Empty printable page in '+paper.id);
      }
      if(starts.length!==paper.questions.length||starts[0].page!==1)throw Error('Wrong number of printed entries in '+paper.id);
      for(const [j,q] of paper.questions.entries()){
        if(starts[j].id!==(i+1)+'.'+q.n)throw Error('Printed question order differs from '+q.id);
        (pages[q.id]??={set:setId(i)})[kind]=[starts[j].page,(starts[j+1]?.page??texts.length+1)-1];
      }
    }
    console.log('Printed '+paper.label+' ('+paper.questions.length+' paired entries).');
  }
  await fs.writeFile(path.join(output,'page-map.json'),JSON.stringify(pages));
  await fs.writeFile(stamp,hash);
}finally{
  await browser.close();
  await fs.rm(scratch,{recursive:true,force:true});
}
