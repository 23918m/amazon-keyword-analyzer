const assert = require('node:assert/strict');
const A = require('../analysis.js');
const S = require('../sellersprite.js');

const product = {name:'4/6位',labels:['4位','6位']};
const report = [
  ['卖家精灵 · 关键词反查'],
  [],
  ['产品分组','关键词','关键词翻译','月搜索量','ABA 周排名','自然排名','点击量','月购买量','广告订单'],
  ['４ 位',' Power strip ','电源板','12,345','#345',2,500,200,15],
  ['6位','USB strip','USB 插排',0,'—',1,77,6,3],
  ['1500J','surge protector','浪涌保护器','无效值',20],
  ['','other','',2000,2],
  ['4位','合计','',99999]
];
const parsed = S.parse(report,product);
assert.deepEqual(parsed,{
  rows:[
    {query:'Power strip',meaning:'电源板',volume:12345,abaRank:345},
    {query:'USB strip',meaning:'USB 插排',volume:0,abaRank:null}
  ],skipped:2
});
assert.throws(()=>S.parse(report,{name:'4000J方孔'}),/4000J方孔/);
assert.throws(()=>S.parse(report,{name:'1500J'}),/第 6 行的月搜索量/);
assert.throws(()=>S.parse([['关键词','自然排名','广告订单'],['test',2,1]]),/月搜索量/);
assert.throws(()=>S.parse([['关键词','月搜索量']]),/没有可导入/);
assert.throws(()=>S.parse([['关键词','ABA周排名'],['a','1,2']]),/第 2 行/);
assert.throws(()=>S.parse([['关键词','月搜索量'],['a',-1]]),/第 2 行/);

const english = S.parse(A.delimited('Keyword,Translation,ABA Weekly Rank,Monthly Searches,Search Volume,Clicks\r\n"desk, strip",插线板,"1,234",1.2K,111,14'),product);
assert.deepEqual(english.rows,[{query:'desk, strip',meaning:'插线板',volume:1200,abaRank:1234}]);
assert.deepEqual(S.parse([['流量词','月搜索量','ABA月排名'],['test','1.5万',123]]).rows,
  [{query:'test',meaning:'',volume:15000,abaRank:null}]);
assert.deepEqual(S.parse([['Search Term','ABA Rank'],['usb',42]]).rows,
  [{query:'usb',meaning:'',volume:null,abaRank:42}]);
assert.deepEqual(S.parse([['关键词','关键词中文翻译','月搜索量','周搜索量排名'],['usb','--','1.001K',0],['plug','插头',null,4]]).rows,
  [{query:'usb',meaning:'',volume:1001,abaRank:null},{query:'plug',meaning:'插头',volume:null,abaRank:4}]);

const original = Object.freeze([
  Object.freeze({query:'POWER  STRIP',meaning:'插线板',priority:'P1',category:'核心品类',place:'标题',volume:11}),
  Object.freeze({query:'other',volume:77}),
  Object.freeze({query:'USB strip',abaRank:8,volume:88})
]);
const result = S.merge(original,[
  ...parsed.rows,
  {query:'power strip',volume:null,abaRank:333,clicks:123,orders:20},
  {query:'socket',volume:90,sales:999},
  {query:'ＳＯＣＫＥＴ',volume:88,meaning:'插座',abaRank:2,orders:42}
]);
assert.deepEqual(result,{added:1,updated:2,rows:[
  {...original[0],volume:12345,abaRank:333},
  original[1],
  {...original[2],volume:0,meaning:'USB 插排'},
  {query:'socket',volume:88,meaning:'插座',abaRank:2}
]});
assert.deepEqual(S.merge(result.rows,[{query:'power strip',volume:12345,meaning:'新翻译'},{query:'socket',volume:null}]),
  {rows:result.rows,added:0,updated:0});
const duplicates = [{query:'cord',meaning:'自定义',volume:120},{query:'CORD',priority:'P2'}];
const merged = S.merge(duplicates,[{query:'cord',meaning:'电线',volume:99}]);
assert.deepEqual(merged,{added:0,updated:1,rows:[duplicates[0],{...duplicates[1],volume:99}]});
const joined = A.build(result.rows,[{query:'socket',orders:4,clicks:10}]);
assert.equal(joined[3].orders,4);
assert.equal(joined[3].clicks,10);
assert.ok(joined.slice(0,3).every(row=>!Object.hasOwn(row,'orders')));
console.log('Passed SellerSprite export parsing and Listing merge tests.');
