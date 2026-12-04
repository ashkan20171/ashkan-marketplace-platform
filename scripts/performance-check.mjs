import {existsSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';

const dist='dist/assets';
if(!existsSync(dist)) throw new Error('dist/assets not found. Run npm run build first.');
const files=readdirSync(dist).map(name=>({name,size:statSync(join(dist,name)).size}));
const js=files.filter(x=>x.name.endsWith('.js')).sort((a,b)=>b.size-a.size);
const css=files.filter(x=>x.name.endsWith('.css')).sort((a,b)=>b.size-a.size);
const largestJs=js[0]?.size||0;
const largestCss=css[0]?.size||0;
const totalJs=js.reduce((n,x)=>n+x.size,0);
const totalCss=css.reduce((n,x)=>n+x.size,0);
const kb=n=>Math.round(n/1024);
console.log(`Performance budget: largest JS ${kb(largestJs)} KB, largest CSS ${kb(largestCss)} KB, total JS ${kb(totalJs)} KB, total CSS ${kb(totalCss)} KB`);
const failures=[];
if(largestJs>500*1024) failures.push('largest JS asset exceeds 500 KB');
if(largestCss>250*1024) failures.push('largest CSS asset exceeds 250 KB');
if(totalJs>900*1024) failures.push('total JS assets exceed 900 KB');
if(totalCss>350*1024) failures.push('total CSS assets exceed 350 KB');
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log('Performance budget passed.');
