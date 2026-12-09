'use strict';
const matchLabels = {exact:'精准否定', phrase:'词组否定'};
const phraseReasons = ['属性不相关', '属性转化偏低'];
const exactReasons = ['搜索意图不相关', '搜索词转化偏低'];
let ruleSource = '';
let editingGroup;
let draftTerms = {exact:'', phrase:''};
let previousType = 'exact';

function savedRules(group = product) {
  return stored(groupKey(group, 'negatives'), []);
}
function persistRules(group, rules) {
  return save(groupKey(group, 'negatives'), rules);
}
function reportRows() {
  return items.filter(row => Object.hasOwn(row, 'spend'));
}
function ruleAction(label, handler, className = 'textbtn') {
  const button = el('button', label, className);
  button.type = 'button';
  button.onclick = handler;
  return button;
}
function exportNegatives() {
  const rows = savedRules().map(rule => [product.name, rule.term, matchLabels[rule.type], rule.reason]);
  csvFile(product.name.replaceAll('/','-')+'-否词库.csv', [
    ['产品分组', '否定关键词', '匹配类型', '否定原因'], ...rows
  ]);
}
function removeRule(rule) {
  const group = product;
  const id = NegativeMatching.key(rule.term, rule.type);
  const rules = savedRules(group).filter(entry => NegativeMatching.key(entry.term, entry.type) !== id);
  const persisted = persistRules(group, rules);
  renderNegativeView();
  message('已从「'+group.name+'」移除 '+rule.term+'。'+(persisted?'':'仅在本次浏览生效。'));
  $('message').append(ruleAction('撤销', () => {
    const current = savedRules(group);
    if (!current.some(entry => NegativeMatching.key(entry.term, entry.type) === id)) {
      const saved = persistRules(group, [...current, rule]);
      message(saved?'已恢复该否词。':'该否词已在本次浏览中恢复。');
    } else message('该否词已在库中。');
    renderNegativeView();
  }));
}
function renderNegativeView() {
  const rules = savedRules();
  $('export').disabled = !rules.length;
  const list = $('negativeList');
  list.replaceChildren();
  for (const rule of rules) {
    const row = el('tr'), actions = el('td');
    actions.append(ruleAction('查看匹配', () => openNegative({existing:rule})),
      ruleAction('移除', () => removeRule(rule)));
    row.append(el('td',rule.term), el('td',matchLabels[rule.type]), el('td',rule.reason), actions);
    list.append(row);
  }
  if (!rules.length) {
    const cell=el('td','本产品还没有保存否词。','empty');
    cell.colSpan=4;
    const row=el('tr'); row.append(cell); list.append(row);
  }
  const rows=reportRows(), stats=NegativeMatching.totals(rows);
  $('candidateBasis').textContent='按本产品报告汇总：属性点击量达到 '+prefs.min+' 次，且属性 CVR 低于产品整体 CVR（'+pct(stats.cvr)+'）。';
  const candidates=NegativeMatching.candidates(rows,prefs.min,stored(groupKey(product,'attributes'),[]));
  const area=$('candidateList');
  area.replaceChildren();
  if (!candidates.length) {
    area.append(el('p',rows.length?'当前报告没有达到条件的已识别属性。':'导入含点击量和订单数的搜索词报告后可复核低转化属性。','empty'));
    return;
  }
  const existing = new Set(rules.map(r => NegativeMatching.key(r.term,r.type)));
  for (const item of candidates) {
    const row=el('div',null,'candidate-row');
    const saved=existing.has(NegativeMatching.key(item.term,'phrase'));
    const button=ruleAction(saved?'已存词组否定':'复核属性',()=>openNegative({term:item.term,type:'phrase',reason:phraseReasons[1]}),'outline');
    button.disabled=saved;
    row.append(el('strong',item.term),el('span',item.count+' 个搜索词 · '+fmt(item.clicks)+' 次点击 · '+fmt(item.orders)+' 单 · CVR '+pct(item.cvr)),button);
    area.append(row);
  }
}
function openNegative({source='', term='', type='exact', reason='', existing=null}={}) {
  editingGroup=product;
  ruleSource=source;
  if (existing) ({type,term,reason}=existing);
  previousType=type;
  draftTerms={exact:source,phrase:''};
  draftTerms[type]=term || (type==='exact'?source:'');
  $('negativeHeading').textContent=(existing?'查看匹配':'添加否词')+' · '+product.name;
  $('negativeOrigin').textContent=source?'原搜索词：'+source:'';
  $('negativeOrigin').hidden=!source;
  $('negativeType').value=type;
  $('negativeType').disabled=Boolean(existing);
  $('negativeTerm').readOnly=Boolean(existing);
  $('negativeReason').disabled=Boolean(existing);
  $('saveNegative').hidden=Boolean(existing);
  $('negativeError').textContent='';
  $('impactDetails').open=false;
  updateNegativeFields(reason);
  $('negativeDialog').showModal();
  if (!existing) $('negativeTerm').focus();
}
function updateNegativeFields(reason) {
  const type=$('negativeType').value, phrase=type==='phrase';
  $('negativeTermLabel').textContent=phrase?'要否定的属性词或连续词组':'要否定的完整搜索词';
  $('negativeTerm').placeholder=phrase?'例如 outdoor 或 flat plug':'输入完整的顾客搜索词';
  $('negativeTerm').value=draftTerms[type];
  const reasons=phrase?phraseReasons:exactReasons;
  options($('negativeReason'),reasons.map(label=>[label,label]));
  if (reasons.includes(reason)) $('negativeReason').value=reason;
  const choices=$('attributeChoices');
  choices.replaceChildren();
  if (phrase && ruleSource) {
    for (const term of NegativeMatching.attributes(ruleSource)) {
      choices.append(ruleAction(term,()=>{
        $('negativeTerm').value=term;
        updateImpact();
      },'outline'));
    }
  }
  updateImpact();
}
function updateImpact() {
  const term=$('negativeTerm').value.trim(), type=$('negativeType').value;
  const rows=reportRows();
  const valid=NegativeMatching.tokens(term).length>0;
  const matched=valid ? rows.filter(row=>NegativeMatching.matches(row.query,term,type)) : [];
  const stats=NegativeMatching.totals(matched);
  $('impactSummary').textContent=!valid?'输入否词后查看匹配范围。':!rows.length?'尚未导入该产品的广告搜索词报告。':
    '匹配 '+matched.length+' 个搜索词 · '+fmt(stats.clicks)+' 次点击 · '+fmt(stats.orders)+' 单 · 花费 '+fmt(stats.spend)+(data.currency?' '+data.currency:'')+' · CVR '+pct(stats.cvr);
  const converted=matched.filter(row=>row.orders>0).length;
  $('impactOrders').textContent=converted?'其中 '+converted+' 个搜索词已有订单，保存前请核对。':'';
  $('impactOrders').hidden=!converted;
  $('impactDetails').hidden=!matched.length;
  // Populate the full list only if the user expands it.
  const showMatches=()=>{
    $('impactList').replaceChildren();
    if ($('impactDetails').open) {
      const fragment=document.createDocumentFragment();
      for (const row of matched) fragment.append(el('li',row.query+' · '+fmt(row.clicks)+' 次点击 / '+fmt(row.orders)+' 单'));
      $('impactList').append(fragment);
    }
  };
  $('impactDetails').ontoggle=showMatches;
  showMatches();
  const duplicate=savedRules(editingGroup).some(r=>NegativeMatching.key(r.term,r.type)===NegativeMatching.key(term,type));
  $('negativeError').textContent=duplicate && !$('saveNegative').hidden?'本产品已有相同匹配类型的否词。':'';
  $('saveNegative').disabled=!valid || duplicate;
}
$('newNegative').onclick=()=>openNegative();
$('negativeType').onchange=()=>{
  draftTerms[previousType]=$('negativeTerm').value;
  previousType=$('negativeType').value;
  updateNegativeFields();
};
$('negativeTerm').oninput=updateImpact;
$('negativeForm').onsubmit=event=>{
  event.preventDefault();
  if (editingGroup!==product || $('saveNegative').hidden) return;
  updateImpact();
  if ($('saveNegative').disabled) return;
  const rule={type:$('negativeType').value,term:$('negativeTerm').value.trim(),reason:$('negativeReason').value};
  const persisted=persistRules(product,[...savedRules(),rule]);
  $('negativeDialog').close();
  setView('negatives');
  message(matchLabels[rule.type]+'「'+rule.term+'」已加入 '+product.name+' 的否词库。'+(persisted?'':'仅在本次浏览生效，请导出保存。'));
};
window.addEventListener('storage',event=>{
  if (event.key===groupKey(product,'negatives')) {
    if (view==='negatives') renderNegativeView();
    if (view==='ads') drawTable();
    if ($('negativeDialog').open) updateImpact();
  }
});
