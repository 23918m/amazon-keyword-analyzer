'use strict';

let phraseRows = [];
let phraseBaseline = null;
let phrasePerformance = '';
const phraseSources = new Map();
const performanceLabels = ['全部','高转化','低转化','持平','样本不足','数据不足'];

function phraseStats(group) {
  const stats = A.reportTotals(group.rows);
  const delta = stats.cvr==null || phraseBaseline==null ? null : stats.cvr-phraseBaseline;
  let assessment;
  if (delta==null) assessment='数据不足';
  else if (stats.clicks<prefs.min) assessment='样本不足';
  else if (delta===0) assessment='持平';
  else assessment=delta>0 ? '高转化' : '低转化';
  return {...group, ...stats, delta, assessment};
}

function preparePhrases() {
  const targets = A.phraseTargets(data.ads);
  const source = phraseSources.get(product.id) || (targets.length ? 'target' : 'search');
  const byTarget = source==='target';
  $('phraseSource').value=source;
  phrasePerformance='';
  phraseBaseline=A.reportTotals(data.ads).cvr;
  $('phraseBaseline').textContent=product.name+' · 广告平均 CVR '+attributePercent(phraseBaseline);
  $('phraseThreshold').textContent='点击满 '+fmt(prefs.min)+' 次后比较转化率';
  $('phraseNote').textContent=byTarget
    ? '仅统计匹配类型为 PHRASE 的投放关键词。点击关键词查看对应的顾客搜索词。'
    : '按 1–4 个连续的词分组，可搜索更长的完整词组。排除 B0 开头的 ASIN，底部按搜索词去重。';
  const groups = byTarget ? targets : NegativeMatching.searchPhrases(reportRows());
  phraseRows=groups.map(phraseStats);
  $('filter').hidden=byTarget;
  options($('filter'),[['','全部长度'],['1','单个关键词'],['2','2 词词组'],['3','3 词词组'],['4','4 词词组']]);
  tableHeaders.phrases[0][1]=byTarget ? '投放关键词' : '关键词 / 词组';
}

function phraseEmptyMessage() {
  if (!data.ads.length) return '请先导入本产品的广告搜索词报告。';
  if (phraseRows.length) return '没有符合筛选条件的关键词或词组。';
  if ($('phraseSource').value==='search') return '未找到可拆分的搜索词，B0 开头的 ASIN 已排除。';
  if (!data.ads.some(row=>row.target && row.matchType)) {
    return '请导入含「用户搜索词」「投放关键词」「匹配类型」的广告报告，或切换到「搜索词拆分」分析当前数据。';
  }
  return '这份广告报告中没有匹配类型为 PHRASE 的投放关键词。';
}

function phraseCandidates(query) {
  if ($('phraseSource').value==='target') return phraseRows;
  const parts=NegativeMatching.tokens(query);
  if (parts.length<=4) return phraseRows;
  const rows=reportRows().filter(row=>!A.normalize(row.query).startsWith('b0') && NegativeMatching.matches(row.query,query,'phrase'));
  return rows.length ? [phraseStats({term:parts.join(' '),length:parts.length,rows})] : [];
}

function filterPerformance(rows) {
  const counts=new Map();
  for (const row of rows) counts.set(row.assessment,(counts.get(row.assessment)||0)+1);
  for (const button of $('phraseStats').children) {
    const label=button.dataset.performance;
    button.setAttribute('aria-pressed',String(phrasePerformance===label));
    button.lastChild.textContent=fmt(label ? counts.get(label)||0 : rows.length);
  }
  return phrasePerformance ? rows.filter(row=>row.assessment===phrasePerformance) : rows;
}

for (const label of performanceLabels) {
  const button=el('button',label);
  button.type='button';
  button.dataset.performance=label==='全部' ? '' : label;
  button.append(el('b'));
  button.onclick=()=>{
    phrasePerformance=button.dataset.performance;
    page=0;
    drawTable();
  };
  $('phraseStats').append(button);
}

$('phraseSource').onchange=()=>{
  phraseSources.set(product.id,$('phraseSource').value);
  $('query').value='';
  setView('phrases');
};

if (location.hash==='#phrases') {
  explicitView=true;
  setView('phrases');
}
