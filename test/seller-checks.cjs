'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {runInThisContext} = require('node:vm');
const source = fs.readFileSync(require.resolve('../seller-checks.js'),'utf8');
const checks = runInThisContext('(function(){'+source+';return SellerChecks})()');
const products = ['a','b','empty','failed','seedOnly'].map((key,i)=>({
  key,market:'US',name:'Product '+key,asin:'B00000000'+i
}));
const sources = products.flatMap(({key:group,asin})=>[
  {group,mode:'keyword',query:'Power  strip'},
  ...group==='seedOnly' ? [] : [{group,mode:'asin',query:asin}]
]);
const data = {focus:['power STRIP','plug','USB plug','cable'],library:['PLUG','strip','other'],
  saved:[{query:'old keyword',organic:9}]};
const config = {configured:true,sources,last:{day:'2026-01-10',failed:true,rankings:{
  a:[
    {query:'ＰＯＷＥＲ strip',organic:3,organicTime:20,paid:2},
    {query:'power strip',organic:17,organicTime:10,paid:8,paidTime:15},
    {query:'usb plug',paid:5},{query:'cable',abaRank:19,volume:8,organic:0},
    {query:'power strip with plug',organic:1}
  ],
  b:[{query:'power strip',paid:21},{query:'plug',organic:16}],empty:[]
}}};
const groups = checks.build(config,products,()=>data);
assert.equal(groups.length,5);
assert.equal(groups[3].issue,'本次反查未完成');
assert.equal(groups[4].issue,'未设置排名 ASIN');
const all = checks.select(groups,'','');
assert.ok(all.slice(0,12).every(r=>r.tag),'surface focus terms before the rest of the library');
assert.ok(all.every(r=>!['failed','seedOnly'].includes(r.group)));
const exact = (phrase,group='')=>checks.select(groups,group,phrase);
const main = exact('   POWER    STRIP ');
assert.deepEqual(main.map(r=>r.state),['organic','paid','missing']);
assert.equal(main[0].rank.organic,3);
assert.equal(main[0].rank.paid,8);
assert.equal(main[0].tag,'核心词');
assert.equal(main[1].rank.organic,undefined);
assert.deepEqual(exact('plug').map(r=>r.state),['missing','organic','missing']);
assert.equal(exact('strip','a')[0].state,'missing');
assert.equal(exact('cable','a')[0].state,'unranked');
assert.equal(exact('usb plug','a')[0].tag,'重点词');
assert.equal(exact('USB Plug','a')[0].state,'paid');
assert.equal(exact('old keyword','a')[0].state,'missing');
assert.equal(exact('power strip with plug','a')[0].rank.organic,1);
assert.equal(exact('entirely new phrase').length,3);
assert.deepEqual(exact('plug','failed'),[]);
assert.deepEqual(checks.build({configured:false},products,()=>data),[]);
// On the upgrade day only, the host adapter may supply dated ASIN records.
const previous={...config,last:{day:'2026-01-10'}};
const legacy=checks.build(previous,products,(product,asin,day,old)=>{
  assert(old && asin===product.asin && day===previous.last.day);
  return product.key==='a'?data:{saved:[]};
});
assert.equal(checks.select(legacy,'','old keyword').length,1);
assert.equal(checks.select(legacy,'','old keyword')[0].rank.organic,9);
const changed=checks.build(config,[{...products[0],asin:'B999999999'}],()=>data);
assert.deepEqual(checks.select(changed,'','power strip'),[]);
console.log('Passed exact per-ASIN keyword checks, deduplication, missing ranks and failed-source separation.');
