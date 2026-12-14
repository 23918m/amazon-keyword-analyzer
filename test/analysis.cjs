const assert = require('node:assert/strict');
const A = require('../analysis.js');
const library=A.importRows([['产品示例'],[],['关键词（站点原文）','中文释义','优先级','Listing 建议位置','搜索量'],['Cable Clip','理线夹','P1','标题',1200]],'library').rows;
const raw='\uFEFFCustomer Search Term,Impressions,Clicks,Spend,7 Day Total Orders (#),7 Day Total Sales,Currency\r\n"Cable Clip",1000,20,15,2,100,USD\r\n" cable  clip ",200,5,5,0,0,USD\r\n"desk, organizer",400,24,18,0,0,USD';
const parsed=A.importRows(A.delimited(raw),'ads');
assert.equal(parsed.currency,'USD');
const rows=A.build(library,parsed.rows);
assert.equal(rows.length,2);
assert.equal(A.ratio(rows[0].spend,rows[0].sales),20);
assert.equal(rows[0].clicks,25);
assert.equal(rows[0].volume,1200);
assert.equal(A.advice(rows[0],30,20),'达标出单');
assert.equal(A.advice(rows[1],30,20),'复核否定词');
assert.equal(A.listingAdvice(rows[0]),'检查标题覆盖');
assert.equal(A.ratio(1,0),null);
assert.equal(A.total(rows,'spend'),38);
assert.equal(A.total([], 'spend'),null);
assert.equal(A.ratio(A.total(rows,'spend'),A.total(rows,'sales')),38);
assert.deepEqual(A.delimited('a\tb\nc\t"d""e\nf"')[1],['c','d"e\nf']);
assert.throws(()=>A.importRows([['Keyword','Spend'],['hello','abc']],'ads'));
assert.throws(()=>A.importRows([['Keyword','Clicks','Currency'],['a',1,'USD'],['b',1,'CAD']],'ads'));
assert.throws(()=>A.importRows([['关键词']], 'library'));
assert.equal(A.build([],[{query:'a',clicks:1},{query:'A',clicks:null}])[0].clicks,null);
const variants = {name:'4/6位', labels:['4位','6位']};
const mixed = [
  ['产品分组','关键词','点击','Currency'],
  ['4 位','power strip',3,'USD'],
  ['６位','power strip',7,'USD'],
  ['4／6位','outlet strip',2,'USD'],
  ['1500J','power strip',99,'CAD'],
  ['','power strip',77,'GBP']
];
const variantsImport = A.importRows(mixed,'ads',variants);
assert.equal(variantsImport.skipped,2);
assert.equal(variantsImport.currency,'USD');
assert.equal(A.build([],variantsImport.rows)[0].clicks,10);
assert.equal(A.importRows(mixed,'ads',{name:'1500J'}).rows[0].clicks,99);
assert.throws(()=>A.importRows(mixed,'ads',{name:'4000J方孔'}),/4000J方孔/);
assert.equal(A.importRows([['Keyword'],['term']],'library',variants).rows.length,1);
console.log('Passed analysis, import and product filter tests.');

// A summary row has no query and may contain totals for both attribution types.
const report = [
  ['用户搜索词', '中文翻译', '曝光量', '点击', '花费', '直接订单', '广告订单', '直接销售额', '广告销售额'],
  ['', '', 250, 10, 3, 1, 2, 8, 16],
  ['test keyword', '测试译名', 250, 10, 3, 1, 2, 8, 16]
];
const chineseReport=A.importRows(report,'ads');
assert.equal(chineseReport.rows.length,1);
const [imported]=A.build([],chineseReport.rows);
assert.equal(imported.meaning,'测试译名');
assert.equal(imported.orders,2);
assert.equal(imported.sales,16);
assert.equal(A.build([{query:'test keyword',meaning:'自定义翻译'}],chineseReport.rows)[0].meaning,'自定义翻译');

// The footer recomputes rates from total traffic, including rows with zero sales.
const footerRows = A.importRows([
  ['搜索词','展示','点击','广告订单','花费','广告销售额'],
  ['test A',1000,90,9,18,60],
  ['test B',250,10,0,2,0]
],'ads').rows;
assert.deepEqual(A.reportTotals(footerRows), {
  clicks:100, impressions:1250, spend:20, orders:9, sales:60, count:2,
  ctr:8, cvr:9, acos:20/60*100
});
assert.equal(A.reportTotals([{clicks:null,orders:1}]).cvr,null);
assert.equal(A.reportTotals([]).clicks,0);
assert.equal(A.reportTotals([]).acos,null);

// A search term may appear under several targets and match types.
const phraseAds=A.importRows([
  ['Targeting','Match Type','Customer Search Term','Clicks','7 Day Total Orders (#)'],
  ['Power Strip','PHRASE','black strip',10,1],
  ['POWER  STRIP','phrase','Black strip',30,2],
  ['Power Strip','EXACT','black strip',200,90],
  ['black','PHRASE','black strip',20,1],
  ['Power Strip','NEGATIVE_PHRASE','black strip',50,2]
],'ads').rows;
const targets=A.phraseTargets(phraseAds);
assert.equal(targets.length,2);
assert.equal(targets[0].term,'power strip');
assert.equal(targets[0].rows.length,1);
assert.equal(A.reportTotals(targets[0].rows).cvr,7.5);
assert.equal(A.reportTotals(targets[1].rows).clicks,20);
assert.equal(A.phraseTargets(chineseReport.rows).length,0);
const chineseMatch=A.importRows([
  ['投放关键词','匹配类型','客户搜索词','点击','广告订单'],
  ['usb strip','词组匹配','metal usb strip',30,3]
],'ads');
assert.equal(A.phraseTargets(chineseMatch.rows)[0].term,'usb strip');

const matching=require('../negative-matching.js');
const split=matching.searchPhrases([
  {query:'power-strip power strip',clicks:40,orders:2},
  {query:'Power Strip with usb',clicks:10,orders:2},
  {query:'power wall strip',clicks:20,orders:1},
  {query:'power strips',clicks:50,orders:0},
  {query:'B0TEST',clicks:5,orders:1}
]);
const powerStrip=split.find(group=>group.term==='power strip');
assert.equal(powerStrip.rows.length,2);
assert.equal(A.reportTotals(powerStrip.rows).cvr,8);
assert.equal(split.some(group=>group.term==='b0test'),false);
