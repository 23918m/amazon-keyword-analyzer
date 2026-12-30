import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error('Supply the frontend directory and Worker output path.');
const names = ['index.html','style.css','app.js','cloud.js','analysis.js','products.js','negative-matching.js','negative-ui.js','attribute-ui.js','phrase-ui.js','sellersprite.js','seller-checks.js','sellersprite-ui.js','vendor/read-excel-file.min.js','vendor/read-excel-file.LICENSE'];
const assets = {};
for (const name of names) assets['/'+name] = await readFile(path.join(source,name),'utf8');
assets['/index.html'] = assets['/index.html'].replace('<head>', '<head><meta name="private-ad-reports" content="4000j-switches">');
// Run the same merge logic on the server as in the browser. Shadow any CommonJS globals.
const shared = [
  'const {KeywordAnalysis,productGroups,SellerSprite} = ((module,require)=>{',
  assets['/analysis.js'],assets['/products.js'],assets['/sellersprite.js'],
  'return {KeywordAnalysis,productGroups,SellerSprite};})();'
];
const modules = ['cloud','sellersprite','seller-config','seller-library','sync','worker'];
const server = await Promise.all(modules.map(name=>readFile(new URL('./'+name+'.mjs',import.meta.url),'utf8')));
await mkdir(path.dirname(target),{recursive:true});
await writeFile(target,['const staticAssets = '+JSON.stringify(assets)+';',...shared,...server].join('\n'));
