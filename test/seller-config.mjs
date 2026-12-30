import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Load the two Worker fragments in their production scope without exporting secrets in the build.
const source = await Promise.all(['cloud','seller-config'].map(name=>readFile(new URL('../hosting/'+name+'.mjs',import.meta.url),'utf8')));
const moduleText = source.join('\n')+'\nexport {readSellerConfig,saveSellerConfig};';
const {readSellerConfig:read,saveSellerConfig:save} = await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'));

const path = 'private/sellersprite.json';
let stored,etag=null,seq=0;
const bucket = {
  async get(name) {
    assert.equal(name,path);
    const data = stored;
    return etag && {etag,json:async()=>JSON.parse(data)};
  },
  async put(name,body,{onlyIf}) {
    assert.equal(name,path);
    if (etag ? onlyIf.etagMatches!==etag : onlyIf.etagDoesNotMatch!=='*') return null;
    stored = body;
    etag = 'v'+(++seq);
    return {etag};
  }
};
const env = {BUCKET:bucket,SELLERSPRITE_ENCRYPTION_KEY:'ab12'.repeat(16)};
const configured = {...env,SELLERSPRITE_SECRET_KEY:'  server.key  '};
const setup = {key:'private.test.key',sources:[{mode:'keyword',query:'中文插座'}],revision:null};
const off = {key:'',sources:[]};
const wrong = {...env,SELLERSPRITE_ENCRYPTION_KEY:'fc'.repeat(32)};
assert.deepEqual(await read(env),{...off,revision:null});
assert.deepEqual(await read(configured),{key:'server.key',sources:[],revision:null});
for (const invalid of [undefined,'1'.repeat(63),'xx'.repeat(32)]) {
  await assert.rejects(save({...env,SELLERSPRITE_ENCRYPTION_KEY:invalid},setup),{status:503});
}
assert.equal(stored,undefined);
await save(env,setup);
assert.doesNotMatch(stored,/private\.test\.key|中文插座|ab12ab12ab12/);
assert.deepEqual(await read(env),{...setup,revision:etag});
assert.deepEqual(await read(configured),{...setup,key:'server.key',revision:etag});
const previous = etag,first = JSON.parse(stored);
assert.equal(atob(first.iv).length,12);
await assert.rejects(save(env,setup),{status:409});
await save(env,{...setup,revision:previous});
assert.notEqual(JSON.parse(stored).iv,first.iv);
assert.notEqual(JSON.parse(stored).data,first.data);
await assert.rejects(save(env,{...off,revision:previous}),{status:409});
await assert.rejects(save(env,{...off,revision:'*'}),{status:409});
await assert.rejects(read(wrong),{status:503,revision:etag});

// Corrupt data must not expose its contents in errors or prevent disconnection.
stored = JSON.stringify({...first,data:JSON.parse(stored).data});
await assert.rejects(read(env),{status:503,revision:etag});
stored = 'private.test.key';
await assert.rejects(read(env),error=>error.status===503 && error.revision===etag && !error.message.includes(stored));
await save({BUCKET:bucket},{...off,revision:etag});
assert.ok(JSON.parse(stored).disconnected);
assert.deepEqual(await read(env),{...off,revision:etag});
await save(configured,{...setup,key:'server.key',revision:etag});
assert.equal((await read(configured)).key,'server.key');
assert.equal((await read(env)).key,'');
console.log('Passed SellerSprite private configuration, conflict and disconnect tests.');
