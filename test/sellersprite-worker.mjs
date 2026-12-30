import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';

const calls = [];
let respond;
async function mockFetch(url,init) {
  calls.push({url,...init});
  return respond();
}

// Load the adapter with the same problem() helper as the Worker, but no network.
const source = await Promise.all(['cloud','sellersprite'].map(name=>readFile(new URL('../hosting/'+name+'.mjs',import.meta.url),'utf8')));
const loadAdapter = new Function('fetch','crypto',source.join('\n')+'\nreturn {validateSellerKey,validateSellerQuery,fetchSellerKeywords};');
const {validateSellerKey,validateSellerQuery,fetchSellerKeywords} = loadAdapter(mockFetch,webcrypto);
const search = {mode:'keyword',query:' power strip '};
const key = 'test-only.key';
assert.equal(validateSellerKey('  '+key+' '),key);
assert.equal(validateSellerQuery(search),'power strip');
for (const badKey of [undefined,1,' ','bad key','a'.repeat(513)]) {
  await assert.rejects(fetchSellerKeywords(badKey,search),{status:400});
}
for (const bad of [{mode:'visits'},{marketplace:'XX'},{mode:'asin',query:'notanASIN!'},{query:' '},{query:1},{query:'a\nb'},{query:'x'.repeat(201)}]) {
  await assert.rejects(fetchSellerKeywords(key,{...search,...bad}),{status:400});
}
assert.equal(calls.length,0);

const item = {keyword:'power strip',keywordCn:'插排',searches:0,searchRank:68,clicks:75,purchases:15,
  rankPosition:{page:3,index:17,position:52,updatedTime:1753349221000},
  adPosition:{page:3,index:20,position:73,updatedTime:1752120219000}};
respond = ()=>Response.json({code:'OK',message:key,data:{total:3010,items:[item]}});
const rows = await fetchSellerKeywords(key,{...search,size:999,page:2,other:'private'});
assert.deepEqual(rows,[{query:'power strip',meaning:'插排',volume:0}]);
assert.equal(calls.length,1);
assert.equal(calls[0].url,'https://api.sellersprite.com/v1/keyword/miner');
assert.equal(calls[0].method,'POST');
assert.equal(calls[0].redirect,'manual');
assert.ok(calls[0].signal instanceof AbortSignal);
assert.equal(calls[0].headers['secret-key'],key);
assert.ok(calls[0].headers['x-request-id']);
assert.deepEqual(JSON.parse(calls[0].body),{keyword:'power strip',marketplace:'US',page:1,size:50});

const lookup = {mode:'asin',query:'b07z82895w',marketplace:'JP'};
const data = {marketplace:'JP',asin:'B07Z82895W',total:101,items:[{...item,searches:null,searchesRank:123}]};
respond = ()=>Response.json({code:'OK',data});
const asin = await fetchSellerKeywords(key,lookup);
assert.deepEqual(asin,[{query:'power strip',meaning:'插排',volume:null,abaRank:123,
  organic:52,organicTime:1753349221000,paid:73,paidTime:1752120219000}]);
assert.equal(calls.length,2);
assert.equal(calls[1].url,'https://api.sellersprite.com/v1/traffic/keyword');
assert.notEqual(calls[0].headers['x-request-id'],calls[1].headers['x-request-id']);
assert.deepEqual(JSON.parse(calls[1].body),{asin:'B07Z82895W',marketplace:'JP',page:1,size:100});
for (const mismatch of [{asin:'B07Z82895X'},{marketplace:'US'}]) {
  for (const mismatchData of [{...data,...mismatch},{...data,items:[{...item,...mismatch}]}]) {
    respond = ()=>Response.json({code:'OK',data:mismatchData});
    await assert.rejects(fetchSellerKeywords(key,lookup),{status:502});
  }
}
respond = ()=>Response.json({code:'OK',data:{items:[{keyword:'test',rankPosition:{position:0,updatedTime:9},adPosition:{position:2,updatedTime:-1}}]}});
assert.deepEqual(await fetchSellerKeywords(key,lookup),[{query:'test',meaning:'',volume:null,paid:2}]);

respond = ()=>Response.json({code:'OK',data:{total:0,items:[]}});
for (const marketplace of ['US','JP','UK','DE','FR','IT','ES','CA','IN']) {
  assert.deepEqual(await fetchSellerKeywords(key,{...search,marketplace}),[]);
  assert.equal(JSON.parse(calls.at(-1).body).marketplace,marketplace);
}
respond = ()=>Response.json({code:'OK',data:{total:1,items:[{...item,supplement:'Y'}]}});
assert.equal((await fetchSellerKeywords(key,search))[0].volume,null);

const failsSafely = status=>assert.rejects(fetchSellerKeywords(key,search),error=>error.status===status && !error.message.includes(key));
for (const [code,status] of [['ERROR_VISIT_MAX',429],['ERROR_SECRET_KEY_OVERDUE',502],['ERROR_PARAM',400],['OK',502]]) {
  respond = ()=>Response.json({code,message:key});
  await failsSafely(status);
}
respond = ()=>Response.json({code:'OK',data:{items:Array(51).fill(item)}});
await failsSafely(502);
respond = ()=>Response.redirect('https://elsewhere.example',307);
await failsSafely(502);
respond = ()=>{throw Error(key);};
await failsSafely(502);
console.log('Passed SellerSprite API adapter tests with mocked upstream requests.');
