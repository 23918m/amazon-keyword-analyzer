import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error('Supply the frontend directory and Worker output path.');
const names = ['index.html','style.css','app.js','cloud.js','analysis.js','products.js','negative-matching.js','negative-ui.js','attribute-ui.js','phrase-ui.js','vendor/read-excel-file.min.js','vendor/read-excel-file.LICENSE'];
const assets = {};
for (const name of names) assets['/'+name] = await readFile(path.join(source,name),'utf8');
assets['/index.html'] = assets['/index.html'].replace('<head>', '<head><meta name="private-ad-reports" content="4000j-switches">');
const cloud = await readFile(new URL('./cloud.mjs',import.meta.url),'utf8');
const handler = await readFile(new URL('./worker.mjs',import.meta.url),'utf8');
await mkdir(path.dirname(target),{recursive:true});
await writeFile(target,'const staticAssets = '+JSON.stringify(assets)+';\n'+cloud+'\n'+handler);
