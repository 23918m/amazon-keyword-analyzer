'use strict';
let attributeRows = [];
const attributePercent = n => Number.isFinite(n) ? n.toFixed(2)+'%' : '—';

function attributeEmptyMessage(count) {
  if (count) return '没有符合筛选条件的属性。';
  if (data.ads.length) return '当前报告未识别到内置属性，可输入自定义词组进行分析。';
  return '先导入本产品的广告搜索词报告，再查看属性表现。';
}
function attributeAssessment(stats, baseline) {
  if (stats.cvr == null || baseline == null) return '数据不足';
  if (stats.clicks < prefs.min) return '点击样本少';
  if (stats.cvr === baseline) return '与整体持平';
  return stats.cvr > baseline ? '高于整体' : '低于整体';
}
function prepareAttributes() {
  const rows = reportRows();
  const baseline = NegativeMatching.totals(rows).cvr;
  const custom = stored(groupKey(product,'attributes'), []);
  const covered = new Set();
  attributeRows = NegativeMatching.attributeGroups(rows,custom).map(group => {
    for (const row of group.rows) covered.add(row);
    return {
      ...group, sales:A.total(group.rows,'sales'), impressions:A.total(group.rows,'impressions'),
      assessment:attributeAssessment(group,baseline),
      delta:group.cvr!=null && baseline!=null ? group.cvr-baseline : null
    };
  });
  const categories = [...new Set(attributeRows.map(row=>row.category))];
  options($('filter'),[['','全部属性类型'],...categories.map(name=>[name,name])]);
  $('attributeBasis').textContent = product.name+' · 已匹配 '+covered.size+' / '+rows.length+' 个搜索词 · 产品整体 CVR '+attributePercent(baseline)+' · 转化比较门槛 '+prefs.min+' 次点击';
  const chips=$('customAttributeList');
  chips.replaceChildren();
  for (const term of custom) {
    const button=ruleAction(term+' ×',()=>{
      const key=groupKey(product,'attributes');
      const saved=save(key,stored(key,[]).filter(value=>value!==term));
      setView('attributes');
      message(saved?'已移除自定义属性「'+term+'」。':'已在本次浏览中移除该属性。');
    },'outline');
    button.title='移除自定义属性「'+term+'」';
    button.setAttribute('aria-label',button.title);
    chips.append(button);
  }
  $('customAttribute').value='';
}
function openGroupDetails(group) {
  $('attributeHeading').textContent=product.name+' · '+group.term;
  $('attributeSummary').textContent=group.count+' 个匹配搜索词 · '+fmt(group.clicks)+' 次点击 · '+fmt(group.orders)+' 单 · CVR '+attributePercent(group.cvr)+' · ACOS '+attributePercent(A.ratio(group.spend,group.sales));
  if (view==='phrases') {
    $('attributeSummary').textContent+=' · '+group.assessment+'（产品平均 '+attributePercent(phraseBaseline)+'）';
  }
  const body=$('attributeMatches');
  const rows=[...group.rows].sort((a,b)=>(b.clicks??-1)-(a.clicks??-1));
  body.replaceChildren(...rows.map(row=>{
    const tr=el('tr');
    const values=[row.query,fmt(row.clicks),fmt(row.orders),fmt(row.spend),fmt(row.sales),
      attributePercent(A.ratio(row.orders,row.clicks)),attributePercent(A.ratio(row.spend,row.sales))];
    tr.append(...values.map(text=>el('td',text)));
    return tr;
  }));
  if (!rows.length) {
    const tr=el('tr'), cell=el('td','当前报告中没有匹配的搜索词。','empty');
    cell.colSpan=7;tr.append(cell);body.append(tr);
  }
  const ruleKey=NegativeMatching.key(group.term,'phrase');
  const existing=savedRules().find(rule=>NegativeMatching.key(rule.term,rule.type)===ruleKey);
  const review=$('attributeNegative');
  review.textContent=existing?'查看已保存的词组否定':'复核词组否定';
  review.onclick=()=>{
    $('attributeDialog').close();
    const lowConversion=['低于整体','低转化'].includes(group.assessment);
    openNegative({term:group.term,type:'phrase',reason:lowConversion?'属性转化偏低':'',existing});
  };
  $('attributeDialog').showModal();
}
$('customAttributeForm').onsubmit=event=>{
  event.preventDefault();
  const term=$('customAttribute').value.trim();
  if (!NegativeMatching.tokens(term).length) {message('请输入至少包含一个文字或数字的属性词。');return;}
  const id=NegativeMatching.key(term,'phrase');
  const key=groupKey(product,'attributes'),custom=stored(key,[]);
  const known=attributeRows.find(group=>NegativeMatching.key(group.term,'phrase')===id);
  if (known) {openGroupDetails(known);return;}
  const saved=save(key,[...custom,term]);
  setView('attributes');
  $('query').value=term;
  drawTable();
  message(saved?'已为「'+product.name+'」添加自定义属性。':'已在本次浏览中添加属性，浏览器未能保存。');
};
window.addEventListener('storage',event=>{
  if (event.key!==groupKey(product,'attributes')) return;
  if (view==='attributes') setView('attributes');
  if (view==='negatives') renderNegativeView();
});
