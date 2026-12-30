import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import A from '../analysis.js';

async function buildWorker() {
  const temp = await mkdtemp(join(tmpdir(),'keyword-sync-'));
  try {
    const output = join(temp,'worker.mjs');
    execFileSync(process.execPath,['hosting/build.mjs','.',output],{cwd:fileURLToPath(new URL('..',import.meta.url))});
    return (await import(pathToFileURL(output))).default;
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
}

// Conditional writes must check the current version atomically, as in R2.
const objects = new Map();
let version = 0;
const bucket = {
  async get(key) {
    const entry = objects.get(key);
    if (!entry) return null;
    const {bytes,etag} = entry;
    return Object.assign(new Response(bytes),{etag,httpEtag:'"'+etag+'"'});
  },
  async put(key,value,{onlyIf={}}={}) {
    const bytes = await new Response(value).arrayBuffer();
    const previous = objects.get(key);
    if (onlyIf.etagDoesNotMatch==='*' && previous) return null;
    if (onlyIf.etagMatches!=null && previous?.etag!==onlyIf.etagMatches) return null;
    const etag = (++version).toString(16).padStart(32,'0');
    objects.set(key,{bytes,etag});
    return {etag};
  }
};
await bucket.put('cloud/head.json',JSON.stringify({records:{},id:'original'}));
const worker = await buildWorker();
const origin = 'https://studio.example';
const env = {BUCKET:bucket,REPORT_OWNER_EMAIL:'owner@example.com',SELLERSPRITE_ENCRYPTION_KEY:'ab'.repeat(32)};
const key = 'private-sync-key.test';
const sources = [{group:'four-six',mode:'keyword',query:'power strip'}];
const config = {key,sources,revision:null};
function checkSecrets(text) {
  assert.ok(!text.includes(key) && !text.includes(env.SELLERSPRITE_ENCRYPTION_KEY),'Credential leaked');
}
async function request(path,body,headers={},expected=200) {
  const response = await worker.fetch(new Request(origin+path,{
    method:body?'POST':'GET',body:JSON.stringify(body),
    headers:{'oai-authenticated-user-email':env.REPORT_OWNER_EMAIL,Origin:origin,'Content-Type':'application/json',...headers}
  }),env);
  const text = await response.text();
  checkSecrets(text);
  assert.equal(response.status,expected,path+' '+text);
  return expected===200 ? JSON.parse(text) : null;
}
const status = '/sellersprite/status', configure = '/sellersprite/configure', sync = '/sellersprite/sync';
const calls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url,init)=>{
  calls.push({url,init});
  const items = [{keyword:'4 outlet power strip',searches:401},{keyword:'compact power strip',searches:76}];
  return Response.json({code:'OK',message:key,data:{total:items.length,items}});
};
try {
  for (const [path,body] of [[status,undefined],[configure,config],[sync,{}]]) {
    await request(path,body,{'oai-authenticated-user-email':'other@example.com'},403);
    if (body) await request(path,body,{Origin:'https://other.example'},403);
  }
  const before = await request(status);
  assert.equal(before.configured,false);
  assert.equal(before.revision,null);
  await request(configure,config);
  const saved = await request(status);
  assert.equal(saved.configured,true);
  assert.deepEqual(saved.sources,sources);
  assert.ok(saved.revision);
  await request(configure,{...config,sources:[]},{},409); // stale tab
  assert.equal(calls.length,0);

  await Promise.all([request(sync,{}),request(sync,{})]);
  await request(sync,{}); // same day
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'https://api.sellersprite.com/v1/keyword/miner');
  assert.equal(new Headers(calls[0].init.headers).get('secret-key'),key);
  assert.equal(JSON.parse(calls[0].init.body).keyword,'power strip');

  const head = await request('/cloud/state');
  assert.deepEqual(Object.keys(head.records),['four-six.library']);
  const backup = await request('/cloud/download/'+head.id);
  const library = await request('/cloud/data/'+head.records['four-six.library']);
  assert.deepEqual(backup.records['four-six.library'],library);
  assert.equal(library.rows.length,5);
  const lookup = term=>library.rows.find(row=>row.query===term);
  assert.equal(lookup('4 outlet power strip').volume,401);
  assert.equal(lookup('6 outlet power strip').meaning,'6 位插线板');
  assert.equal(lookup('compact power strip').volume,76);
  for (const {bytes} of objects.values()) checkSecrets(new TextDecoder().decode(bytes));
  const asin='B000000001', rank={group:'four-six',mode:'asin',query:asin};
  const settings=await request(configure,{key:'',revision:saved.revision,sources:[rank,...sources,
    {...sources[0],group:'1500j'}]});
  const marketData={keyword:'Compact power strip',keywordCn:'便携插排',searches:89,
    searchesRank:315,rankPosition:{position:51,updatedTime:1735603200000},adPosition:{position:8},
    clicks:1234,purchases:91};
  globalThis.fetch=async(url,init)=>{
    calls.push({url,init});
    if (url.endsWith('/traffic/keyword')) return Response.json({code:'OK',data:{marketplace:'US',asin,items:[marketData]}});
    return Response.json({code:'OK',data:{items:[{keyword:'power strip',searches:0}]}});
  };
  const firstRun=await request(sync,{});
  assert(firstRun.changed);
  const expected={'four-six':[{query:'Compact power strip',organic:51,paid:8,organicTime:1735603200000}]};
  assert.deepEqual(firstRun.rankings,expected);
  assert.deepEqual((await request(status)).last.rankings,expected);
  assert.deepEqual((await request(sync,{})).rankings,expected);
  assert.equal(calls.length,3); // one repeated seed across two products
  const path='/internal/keyword-ranks', auth={'X-Rank-Reader':'test'.repeat(12)};
  await request(path,undefined,auth,403); // disabled by default
  env.RANK_FEED_SECRET=auth['X-Rank-Reader'];
  await request(path,undefined,{},403);
  await request(path,{},auth,405);
  const revisionBefore=version;
  const feed=await request(path,undefined,auth);
  assert.equal(feed.products.length,1);
  assert.equal(feed.products[0].asin,asin);
  assert.deepEqual(feed.products[0].rows,expected['four-six']);
  assert.equal(feed.products[0].kind,'reverse');
  assert.equal(feed.products[0].seed,'power strip');
  assert(!/orders|clicks|sales|secret|meaning|volume|revision|testtest/.test(JSON.stringify(feed)));
  assert.equal(calls.length,3);
  assert.equal(version,revisionBefore);
  const after=await request('/cloud/state');
  const result=await request('/cloud/data/'+after.records['four-six.library']);
  const compact=A.build(result.rows,[]).find(r=>r.query==='compact power strip');
  assert.equal(compact.rankAsin,asin);
  assert.equal(compact.abaRank,315);
  assert.equal(compact.organic,51);
  assert.equal(compact.paid,8);
  assert.equal(compact.organicTime,1735603200000);
  assert.equal(compact.meaning,'便携插排');
  assert.equal(compact.volume,89);
  assert.equal(compact.clicks,undefined);
  assert.equal(compact.orders,undefined);
  assert.equal(result.rows.find(r=>r.query==='power strip').volume,0);
  const second=await request('/cloud/data/'+after.records['1500j.library']);
  assert(!second.rows.some(r=>r.rankAsin));
  await request(configure,{key:'',sources:[],revision:settings.revision});
  const disconnected=await request(status);
  assert(!disconnected.configured);
  assert.equal(disconnected.last,null);
  await request(sync,{});
  assert.equal(calls.length,3);
  console.log('Passed SellerSprite automatic sync, ranking, backup and concurrent tab tests.');
} finally {
  globalThis.fetch = originalFetch;
}
