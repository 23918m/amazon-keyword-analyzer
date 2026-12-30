'use strict';
const A=KeywordAnalysis;
const $=id=>document.getElementById(id);
const prefix='keyword-analysis-products-v2';
const transient=new Map();
function readLocal(key, fallback) {
  if (transient.has(key)) return transient.get(key);
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function saveLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    transient.delete(key);
    return true;
  } catch {
    transient.set(key, value);
    return false;
  }
}
const cloud=new CloudWorkspace(prefix,readLocal,saveLocal);
function stored(key,fallback){
  const name=cloud.name(key);
  if(name && cloud.ready)return cloud.values.get(name)??fallback;
  return readLocal(key,fallback);
}
function save(key,value){
  const persisted=saveLocal(key,value);
  const name=cloud.name(key);
  if(name)cloud.write(name,value,{optimistic:true}).catch(err=>{cloud.status(err.message+' 本机更改待同步。');});
  return persisted;
}
const groups=[...productGroups];
const oldData=stored('keyword-analysis-dataset-v1',null);
if (oldData && !oldData.demo && Array.isArray(oldData.library) && Array.isArray(oldData.ads)) {
  groups.push({id:'legacy', name:'旧版未分组', terms:[]});
}
const lastGroup=stored(prefix+'.selected', null);
const hostedProductId = document.querySelector('meta[name="private-ad-reports"]')?.content;
const requestedGroup = new URLSearchParams(location.search).get('product');
let product=groups.find(g=>g.id===requestedGroup) || groups.find(g=>g.id===lastGroup) || groups.find(g=>g.id===hostedProductId) || groups[0];
function groupKey(group, type) { return prefix+'.'+group.id+'.'+type; }
const oldPrefs=stored('keyword-analysis-settings-v1',{target:30,min:20});
function loadAdReport(group) {
  const fallback = group.id === 'legacy' ? {rows:oldData?.ads || [], name:oldData?.adsName, currency:oldData?.currency} : {rows:[]};
  return stored(groupKey(group,'ads'),fallback);
}
function loadGroup(group) {
  const legacy=group.id==='legacy' ? oldData || {} : {};
  const seeds=group.terms.map(([query,meaning])=>({query,meaning,category:'候选词'}));
  const library=stored(groupKey(group,'library'),{
    rows:legacy.library || seeds, name:legacy.libraryName || (group.id==='legacy'?'':'英文候选词（待验证）')
  });
  const ads=loadAdReport(group);
  return {library:library.rows,libraryName:library.name,ads:ads.rows,adsName:ads.name,currency:ads.currency};
}
let data=loadGroup(product);
let prefs=stored(groupKey(product,'settings'),oldPrefs);
let view=data.ads.length?'ads':'listing',page=0,items=[],visible=[];
const diagnoses=['达标出单','检查花费','复核否定词','继续观察'];
const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
const pct=n=>Number.isFinite(n)?n.toFixed(1)+'%':'—';
const classify=x=>A.advice(x,prefs.target,prefs.min);
function el(tag,txt,cls){const node=document.createElement(tag);if(txt!=null)node.textContent=txt;if(cls)node.className=cls;return node;}
function options(node,entries){node.replaceChildren(...entries.map(([value,label])=>new Option(label,value)));}
function message(s){$('message').textContent=s;}

function productConversionCard(name, rows) {
  const clicks = A.total(rows,'clicks');
  const orders = A.total(rows,'orders');
  const cvr = A.ratio(orders,clicks);
  const card = el('article',null,'metric conversion-metric');
  card.append(el('small','本产品广告平均转化率（CVR）'), el('strong',cvr==null?'—':cvr.toFixed(2)+'%'));
  const figures = rows.length ? fmt(orders)+' 单 ÷ '+fmt(clicks)+' 次点击' : '暂无广告报告';
  card.append(el('p',name+' · '+figures,'caption'));
  return card;
}

function showMetrics(){
  const terms=items.filter(r=>Object.hasOwn(r,'spend'));
  const spend=A.total(terms,'spend'),sales=A.total(terms,'sales');
  const money=data.currency || '报告币种';
  const values=[['关键词总数',fmt(items.length),'个'],['广告花费',fmt(spend),money],['广告销售额',fmt(sales),money],['整体 ACOS',pct(A.ratio(spend,sales)),'']];
  $('metrics').replaceChildren(...values.map(([label,val,unit])=>{const box=el('article',null,'metric'),num=el('strong',val);num.append(el('i',unit));box.append(el('small',label),num);return box;}));
  $('metrics').append(productConversionCard(product.name,data.ads));
  $('source').textContent=product.name+'　·　'+[['libraryName','词库'],['adsName','广告']].filter(([k])=>data[k]).map(([k,t])=>t+' / '+data[k]).join('　·　');
  $('criteria').textContent='目标 ACOS '+prefs.target+'%';
  const top=terms.filter(r=>r.spend>0).sort((a,b)=>b.spend-a.spend).slice(0,5);
  $('bars').replaceChildren(...top.map(r=>{const row=el('div',null,'barrow'),track=el('div',null,'track'),bar=el('i');bar.style.width=(r.spend/top[0].spend*100)+'%';track.append(bar);row.append(el('span',r.query),track,el('span',fmt(r.spend),'num'));return row;}));
  if(!top.length)$('bars').append(el('p','导入含花费的广告搜索词报告后显示分布。','empty'));
  $('actions').replaceChildren(...diagnoses.map(s=>{const b=el('button',s,'diagnosis');b.append(el('b',terms.filter(x=>classify(x)===s).length));b.onclick=()=>{setView('ads');$('query').value='';$('filter').value=s;drawTable();$('tbody').closest('section').scrollIntoView({block:'start'});};return b;}));
}
const adsCols=[['query','搜索词'],['impressions','展示'],['clicks','点击'],['spend','花费'],['orders','订单'],['sales','销售额'],['ctr','CTR'],['cvr','CVR'],['acos','ACOS'],['action','投放诊断']];
const libCols=[['query','关键词'],['meaning','中文释义'],['category','词类'],['priority','优先级'],['volume','搜索量'],['organic','自然排名'],['paid','广告排名'],['rankAsin','排名 ASIN'],['rankDate','排名提取日期'],['abaRank','ABA 周排名'],['place','Listing 建议位置'],['orders','广告订单'],['listingAction','优化建议']];
const attributeCols = [
  ['term','属性词'], ['category','属性类型'], ['count','搜索词数'], ['impressions','展示'], ['clicks','点击'],
  ['spend','花费'], ['orders','订单'], ['sales','销售额'], ['cvr','CVR'], ['acos','ACOS'], ['delta','CVR差值（百分点）'], ['assessment','转化表现']
];
const phraseCols = [
  ['term','关键词 / 词组'], ['assessment','转化表现'], ['cvr','CVR'], ['delta','差值（百分点）'],
  ['clicks','点击'], ['orders','订单'], ['count','搜索词数'], ['spend','花费'], ['sales','销售额'],
  ['acos','ACOS'], ['impressions','展示']
];
const viewColumns = {ads:adsCols, listing:libCols, attributes:attributeCols, phrases:phraseCols};
function groupedView(name) { return name==='attributes' || name==='phrases'; }
const tableHeaders = {...viewColumns, ads:[...adsCols, ['negativeCount','否词']]};
const numericColumns = new Set(['impressions','clicks','spend','orders','sales','ctr','cvr','acos','volume','abaRank','organic','paid','negativeCount','count','delta']);
const sortState = {
  phrases: {key:'clicks', direction:'descending'},
  attributes: {key:'clicks', direction:'descending'},
  ads: {key:'spend', direction:'descending'},
  listing: {key:'priority', direction:'ascending'}
};
const textOrder = new Intl.Collator('zh-CN', {numeric:true, sensitivity:'base'});

function nextDirection(key) {
  const current = sortState[view];
  if (current.key === key) return current.direction === 'ascending' ? 'descending' : 'ascending';
  return numericColumns.has(key) ? 'descending' : 'ascending';
}
function changeSort(key, direction) {
  sortState[view] = {key, direction};
  $('sort').value = key;
  page = 0;
  drawTable();
}
function buildTableHeader() {
  const tr = el('tr');
  for (const [key, label] of tableHeaders[view]) {
    const th = el('th');
    th.scope = 'col';
    const button = el('button', label, 'sort-header');
    button.type = 'button';
    button.dataset.column = key;
    button.onclick = () => changeSort(key, nextDirection(key));
    const icon = el('span', null, 'sort-icon');
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    th.append(button);
    tr.append(th);
  }
  $('thead').replaceChildren(tr);
}
function updateSortIndicators() {
  const current = sortState[view];
  for (const button of $('thead').querySelectorAll('button')) {
    const key = button.dataset.column;
    const th = button.parentElement;
    const active = key === current.key;
    if (active) th.setAttribute('aria-sort', current.direction);
    else th.removeAttribute('aria-sort');
    button.lastChild.textContent = active ? (current.direction === 'ascending' ? '↑' : '↓') : '↕';
    const field = key === 'negativeCount' ? '匹配的否词数量' : button.firstChild.textContent;
    const action = '按' + field + (nextDirection(key) === 'ascending' ? '升序' : '降序') + '排列';
    button.title = action;
    button.setAttribute('aria-label', action);
  }
}
function value(r,k){
  if(k==='action')return classify(r);
  if(k==='listingAction')return A.listingAdvice(r);
  if(k==='acos')return A.ratio(r.spend,r.sales);
  if(k==='ctr')return A.ratio(r.clicks,r.impressions);
  if(k==='cvr')return A.ratio(r.orders,r.clicks);
  return r[k]??null;
}
function cellValue(r,k){
  const val=value(r,k);
  if(groupedView(view) && ['cvr','acos'].includes(k))return attributePercent(val);
  if(view==='phrases' && k==='delta' && val!=null)return (val>0?'+':'')+val.toFixed(2);
  if(['ctr','cvr','acos'].includes(k))return pct(val);
  return typeof val==='number'?fmt(val):val||'—';
}
const rangeMetrics = {cvr:'CVR', acos:'ACOS', clicks:'点击次数'};
const rangeInputs = Array.from($('metricFilters').querySelectorAll('input'));
const rangeDrafts = new Map();
const asinFilters = new Map();
function filterContext() { return product.id + '/' + view; }

function restoreMetricFilters() {
  const supported = view==='ads' || groupedView(view);
  $('metricFilters').hidden = !supported;
  if (!supported) return;
  const draft = rangeDrafts.get(filterContext()) || {};
  for (const input of rangeInputs) input.value = draft[input.id] ?? '';
}
function readMetricRanges() {
  const ranges = [];
  const errors = [];
  if (!$('metricFilters').hidden) {
    for (const [metric,label] of Object.entries(rangeMetrics)) {
      const lower = $(metric+'Min'), upper = $(metric+'Max');
      const min = lower.valueAsNumber, max = upper.valueAsNumber;
      const reversed = min > max;
      for (const input of [lower,upper]) {
        const invalid = !input.validity.valid || reversed;
        input.setAttribute('aria-invalid',String(invalid));
      }
      if (!lower.validity.valid || !upper.validity.valid) {
        errors.push(metric==='clicks' ? '点击次数请输入非负整数。' : label+' 请输入非负数。');
      } else if (reversed) errors.push(label+' 的最低值不能高于最高值。');
      else if (Number.isFinite(min) || Number.isFinite(max)) ranges.push({metric,min:Number.isFinite(min)?min:0,max:Number.isFinite(max)?max:Infinity});
    }
    $('metricFilterError').textContent = errors.join(' ');
    $('clearMetricFilters').disabled = !ranges.length && !errors.length;
  }
  return {ranges,valid:errors.length===0};
}
function withinRange(row, {metric,min,max}) {
  const amount = value(row,metric);
  if (!Number.isFinite(amount)) return false;
  // Avoid excluding an exact boundary such as 7/50 * 100 = 14.000000000000002.
  const tolerance = metric==='clicks' ? 0 : Math.abs(amount)*Number.EPSILON*2;
  return amount+tolerance >= min && amount-tolerance <= max;
}
function setView(v){
  if (view!==v && (groupedView(v) || groupedView(view))) $('query').value='';
  view=v;page=0;
  restoreMetricFilters();
  $('asinFilter').hidden = v!=='ads' && v!=='listing';
  $('asinFilter').value = asinFilters.get(filterContext()) || 'all';
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===v)));
  const inNegatives = v === 'negatives';
  const inAttributes = v === 'attributes';
  $('attributeTools').hidden = !inAttributes;
  $('phraseTools').hidden = v!=='phrases';
  $('filter').hidden=false;
  $('query').placeholder = inAttributes ? '搜索属性词或属性类型' : '搜索关键词或中文释义';
  if (v==='phrases') $('query').placeholder='搜索关键词或词组';
  $('query').setAttribute('aria-label',$('query').placeholder);
  $('performanceView').hidden = inNegatives;
  $('negativeView').hidden = !inNegatives;
  if (inNegatives) {
    renderNegativeView();
    return;
  }
  if (inAttributes) {
    prepareAttributes();
  } else if (v==='phrases') {
    preparePhrases();
  } else {
    options($('filter'),[['',v==='ads'?'全部诊断':'全部位置'],...(v==='ads'?diagnoses:[...new Set(items.map(x=>x.place).filter(Boolean))]).map(x=>[x,x])]);
    if (v==='ads') $('filter').append(new Option('已匹配否词','matchedNegative'),new Option('尚未匹配否词','noNegative'));
  }
  options($('sort'),tableHeaders[v].map(([key,label])=>[key,'按'+(key==='negativeCount'?'否词数量':label)+'排序']));
  $('sort').value=sortState[v].key;
  buildTableHeader();
  drawTable();
}
function renderFilteredTotals(valid) {
  const footer = $('filteredTotals');
  footer.replaceChildren();
  if (!valid || (view !== 'ads' && !groupedView(view))) return;

  const rows = groupedView(view) ? [...new Set(visible.flatMap(group=>group.rows))] : visible;
  const totals = A.reportTotals(rows);
  if (groupedView(view)) {
    const baseline = A.ratio(A.total(data.ads,'orders'),A.total(data.ads,'clicks'));
    totals.delta = totals.cvr!=null && baseline!=null ? totals.cvr-baseline : null;
    if (view==='phrases') totals.count=new Set(rows.map(row=>A.normalize(row.query))).size;
  }
  const tr = el('tr');
  const label = el('th','筛选结果合计');
  label.scope = 'row';
  let summary=totals.count+' 个搜索词';
  if (view==='attributes') summary=visible.length+' 个属性 · 搜索词去重';
  if (view==='phrases') summary=visible.length+' 组 · '+totals.count+' 个搜索词';
  label.append(el('small',summary));
  tr.append(label);
  for (const [field] of tableHeaders[view].slice(1)) {
    const metric = totals[field];
    let display = fmt(metric);
    if (['ctr','cvr','acos'].includes(field) && Number.isFinite(metric)) display = metric.toFixed(2)+'%';
    tr.append(el('td',display));
  }
  footer.append(tr);
}
function drawTable(){
  const cols=viewColumns[view],filter=$('filter').value,q=A.normalize($('query').value);
  let eligible;
  if(view==='attributes') eligible=attributeRows;
  else if(view==='phrases') eligible=phraseCandidates(q);
  else eligible=items.filter(r=>view==='listing'||Object.hasOwn(r,'spend'));
  const splitTerms=view==='phrases' && $('phraseSource').value==='search';
  const phraseQuery=splitTerms ? NegativeMatching.tokens(q).join(' ') : q;
  const rules=view==='ads'?stored(groupKey(product,'negatives'),[]):[];
  const matchCache = new Map();
  function matchingRules(row) {
    if (!matchCache.has(row)) {
      matchCache.set(row,rules.filter(rule=>NegativeMatching.matches(row.query,rule.term,rule.type)));
    }
    return matchCache.get(row);
  }
  const asinMode = $('asinFilter').value;
  const {ranges,valid} = readMetricRanges();
  visible=eligible.filter(row=>{
    if (!valid || !ranges.every(range=>withinRange(row,range))) return false;
    if (view==='attributes') return (!filter || row.category===filter) && A.normalize(row.term+' '+row.category).includes(q);
    if (view==='phrases') {
      if (filter && row.length!==Number(filter)) return false;
      if (!q || !splitTerms) return row.term.includes(q);
      return Boolean(phraseQuery) && (' '+row.term+' ').includes(' '+phraseQuery+' ');
    }
    if (asinMode !== 'all') {
      const isAsin = A.normalize(row.query).startsWith('b0');
      if (isAsin !== (asinMode === 'only')) return false;
    }
    if (q && !A.normalize(row.query+' '+(row.meaning||'')).includes(q)) return false;
    if (!filter) return true;
    if (view==='listing') return row.place===filter;
    if (filter==='matchedNegative') return matchingRules(row).length>0;
    if (filter==='noNegative') return matchingRules(row).length===0;
    return classify(row)===filter;
  });
  if (view==='phrases') visible=filterPerformance(visible);
  const {key,direction} = sortState[view];
  const factor = direction === 'ascending' ? 1 : -1;
  const sortValues = new Map(visible.map(row=>[row,key === 'negativeCount' ? matchingRules(row).length : value(row,key)]));
  visible.sort((a,b)=>{
    const left = sortValues.get(a), right = sortValues.get(b);
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    const order = numericColumns.has(key) ? left-right : textOrder.compare(left,right);
    return order * factor;
  });
  const last=Math.max(0,Math.ceil(visible.length/20)-1);page=Math.min(last,page);
  updateSortIndicators();
  renderFilteredTotals(valid);
  $('tbody').replaceChildren(...visible.slice(page*20,page*20+20).map(r=>{const row=el('tr');cols.forEach(([k])=>{const cell=el('td');if ((k==='organic' || k==='paid') && r[k+'Time']>0) {
        cell.title='卖家精灵采集时间（北京时间）'+new Date(r[k+'Time']).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
      }
      if(k==='term' && groupedView(view)){
        const button=el('button',r.term,'textbtn');button.type='button';
        button.title='查看匹配的搜索词';button.onclick=()=>openGroupDetails(r);cell.append(button);
      }else if (view==='phrases' && k==='assessment'){
        const tag=el('span',r.assessment,'phrase-tag');
        tag.dataset.performance=r.assessment;
        cell.append(tag);
      }else if(k==='action')cell.append(el('span',cellValue(r,k),'tag'));else cell.textContent=cellValue(r,k);row.append(cell);});
    if (view === 'ads') {
      const cell=el('td'), button=el('button','添加否词','textbtn');
      button.onclick=()=>openNegative({source:r.query,type:'exact'});
      for (const rule of matchingRules(r)) {
        const badge=el('button',(rule.type==='phrase'?'词组':'精准')+' · '+rule.term,'rule-badge');
        badge.type='button';
        badge.onclick=()=>openNegative({existing:rule});
        cell.append(badge);
      }
      cell.append(button);row.append(cell);
    }
    return row;}));
  if(!visible.length){
    const row=el('tr');
    const emptyText = view==='phrases' ? phraseEmptyMessage() : view==='attributes' ? attributeEmptyMessage(eligible.length) :
      (eligible.length?'没有符合条件的关键词。':(view==='ads'?'导入该产品的广告报告后可查看广告表现。':'导入该产品的词库后可查看关键词。'));
    const cell=el('td',valid ? emptyText : '请修正上方的指标范围。','empty');
    cell.colSpan=tableHeaders[view].length;row.append(cell);$('tbody').append(row);
  }
  const unit=view==='phrases'?' 组':view==='attributes'?' 个属性':' 个词';
  $('count').textContent=visible.length+unit+' · 第 '+(page+1)+' / '+(last+1)+' 页';$('prev').disabled=page===0;$('next').disabled=page===last;$('export').disabled=!visible.length;
}
function refresh(){items=A.build(data.library,data.ads);showMetrics();setView(view);}
function csvFile(name,rows){
  function quote(v){let s=String(v??'');if(typeof v==='string' && (/^[\s]*[=+@-]/.test(s) || /^[\t\r]/.test(s)))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=el('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('export').onclick=()=>{
  if (view === 'negatives') { exportNegatives(); return; }
  const cols=viewColumns[view];
  const rows=visible.map(row=>[product.name,...cols.map(([key])=>{
    const val=value(row,key);
    if (key==='delta' && val!=null) return Number(val.toFixed(2));
    return val!=null && ['ctr','acos','cvr'].includes(key)?(groupedView(view)?attributePercent(val):pct(val)):val;
  })]);
  const filename=product.name.replaceAll('/','-');
  const title={ads:'广告表现',listing:'Listing词库',attributes:'属性分析',phrases:'词组转化-'+$('phraseSource').selectedOptions[0].text}[view];
  const headers=['产品分组',...cols.map(c=>c[1])];
  if(view==='phrases'){
    headers.push('产品广告平均 CVR','分析方式');
    for(const row of rows)row.push(attributePercent(phraseBaseline),$('phraseSource').selectedOptions[0].text);
  }
  csvFile(filename+'-'+title+'.csv',[headers,...rows]);
};
$('template').onclick=()=>csvFile('导入模板-'+$('kind').value+'.csv',[$('kind').value==='sellersprite'?['关键词','关键词翻译','月搜索量','ABA 周排名']:$('kind').value==='ads'?['Customer Search Term','Impressions','Clicks','Spend','7 Day Total Orders (#)','7 Day Total Sales','Currency','Targeting','Match Type']:['关键词（站点原文）','中文释义','关键词分类','优先级','搜索量','Listing 建议位置']]);
function updateImportType() {
  const seller=$('kind').value==='sellersprite';
  $('importNote').hidden=seller;
  $('sellerFileNote').hidden=!seller;
  $('paste').placeholder=seller?'关键词　关键词翻译　月搜索量　ABA 周排名':'关键词　点击量　花费　订单数　销售额';
  $('applyImport').textContent=seller?'合并到词库':'导入并分析';
}
$('kind').onchange=updateImportType;
$('openImport').onclick=()=>{updateImportType();$('importHeading').textContent='导入数据 · '+product.name;$('importError').textContent='';$('importDialog').showModal();};
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('settings').onclick=()=>{$('settingsHeading').textContent='分析设置 · '+product.name;$('target').value=prefs.target;$('minClicks').value=prefs.min;$('settingsDialog').showModal();};
$('settingsForm').onsubmit=e=>{e.preventDefault();prefs={target:Number($('target').value),min:Number($('minClicks').value)};const saved=save(groupKey(product,'settings'),prefs);$('settingsDialog').close();refresh();message(saved?'已更新分析设置。':'设置已更新，本次浏览有效。');};
let explicitView=false;
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{explicitView=true;setView(b.dataset.view);});
$('sort').addEventListener('input',()=>{
  const key=$('sort').value;
  changeSort(key,numericColumns.has(key)?'descending':'ascending');
});
$('metricFilters').addEventListener('input',()=>{
  rangeDrafts.set(filterContext(),Object.fromEntries(rangeInputs.map(input=>[input.id,input.value])));
  page=0;
  drawTable();
});
$('clearMetricFilters').onclick=()=>{
  rangeDrafts.delete(filterContext());
  restoreMetricFilters();
  page=0;
  drawTable();
};
$('asinFilter').addEventListener('change',()=>{
  asinFilters.set(filterContext(),$('asinFilter').value);
  page=0;
  drawTable();
});
for(const id of ['query','filter'])$(id).addEventListener('input',()=>{page=0;drawTable();});
$('prev').onclick=()=>{page--;drawTable();};$('next').onclick=()=>{page++;drawTable();};
let fileVersion=0;
$('file').onchange=async()=>{
  const version=++fileVersion,f=$('file').files[0];$('sheetLabel').hidden=true;$('sheet').replaceChildren();$('importError').textContent='';$('applyImport').disabled=false;
  if(!f)return;
  $('paste').value='';
  if(!/\.xlsx$/i.test(f.name))return;
  $('applyImport').disabled=true;
  try{
    const sheets=await readXlsxFile(f,{getSheets:true});
    if(version!==fileVersion)return;
    options($('sheet'),sheets.map(s=>[s.name,s.name]));
    if($('kind').value!=='sellersprite' && sheets.some(s=>s.name==='关键词库')){$('sheet').value='关键词库';$('kind').value='library';}
    $('sheetLabel').hidden=false;
  }catch{if(version===fileVersion)$('importError').textContent='无法读取 Excel 工作簿。请检查文件或改用 CSV。';}
  finally{if(version===fileVersion)$('applyImport').disabled=false;}
};
$('paste').oninput=()=>{if($('paste').value){fileVersion++;$('file').value='';$('sheetLabel').hidden=true;$('applyImport').disabled=false;}};
$('importForm').onsubmit=async e=>{
  e.preventDefault();const f=$('file').files[0],kind=$('kind').value,group=product;
  const version=++fileVersion;
  $('importError').textContent='';$('applyImport').disabled=true;
  try{
    if(!f&&!$('paste').value.trim())throw Error('请选择文件或粘贴数据。');
    let matrix;
    if(f&&/\.xlsx$/i.test(f.name))matrix=await readXlsxFile(f,{sheet:$('sheet').value||1});
    else matrix=A.delimited(f?await f.text():$('paste').value);
    if (version!==fileVersion || group!==product || kind!==$('kind').value) return;
    const seller=kind==='sellersprite';
    const destination=seller?'library':kind;
    const parsed=seller?SellerSprite.parse(matrix,group):A.importRows(matrix,kind,group);
    const merged=seller?SellerSprite.merge(data.library,parsed.rows):null;
    const record={rows:merged?.rows??parsed.rows,name:(seller?'卖家精灵 · ':'')+(f?.name||'粘贴数据'),currency:parsed.currency};
    const toWebsite=cloud.enabled;
    if(toWebsite)await cloud.write(group.id+'.'+destination,record);
    const persisted=saveLocal(groupKey(group,destination),record);
    if (version!==fileVersion || group!==product) return;
    data=loadGroup(group);
    view=kind==='ads'?'ads':'listing';$('query').value='';refresh();$('importDialog').close();
    $('importForm').reset();$('sheetLabel').hidden=true;
    const skipped=parsed.skipped?'，跳过其他或未标记分组的 '+parsed.skipped+' 行':'';
    const summary=merged?' 新增 '+merged.added+' 个词，更新 '+merged.updated+' 个词':' 已导入 '+parsed.rows.length+' 行';
    message(group.name+summary+skipped+'。'+(toWebsite?'已保存到此私有网站。':(persisted?'已保存到此浏览器。':'浏览器未能保存，本次浏览仍可分析和导出。')));
  }catch(err){if(version===fileVersion)$('importError').textContent=err.message||'导入失败，请检查文件。';}
  finally{if(version===fileVersion)$('applyImport').disabled=false;}
};
function selectProduct(next) {
  if (requestedGroup) {
    const url=new URL(location.href);
    url.searchParams.set('product', next.id);
    history.replaceState(null,'',url);
  }
  explicitView=false;
  product=next;
  save(prefix+'.selected', next.id);
  data=loadGroup(next);
  prefs=stored(groupKey(next,'settings'),oldPrefs);
  if (view !== 'negatives' && !groupedView(view)) view=data.ads.length?'ads':'listing';
  fileVersion++;
  $('applyImport').disabled=false;
  $('importForm').reset();
  $('sheetLabel').hidden=true;
  $('query').value='';
  message('');
  document.querySelectorAll('[data-product]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.product===next.id));
  });
  refresh();
  if(cloud.enabled)$('originalFile').hidden=product.id!==hostedProductId;
}
function addProductButton(group) {
  const button=el('button',group.name,'product-button');
  button.dataset.product=group.id;
  button.setAttribute('aria-pressed',String(group.id===product.id));
  button.onclick=()=>selectProduct(group);
  $('products').append(button);
}
for(const group of groups)addProductButton(group);
refresh();
const sellerSync=cloud.enabled ? connectSellerSprite({
  products:()=>productGroups.map(g=>({...g,key:g.id,market:'US'})),
  seed:group=>group.terms[0][0],
  checkData:(group,asin,day,legacy)=>{
    const rows=loadGroup(group).library;
    return {
      library:rows.map(row=>row.query),
      saved:legacy ? rows.filter(row=>row.rankDate===day && row.rankAsin===asin) : []
    };
  },
  syncCloud:async()=>{
    const remote=await cloud.request('state');
    for (const group of productGroups) {
      const name=group.id+'.library', hash=remote.records[name], base=cloud.versions[name];
      if (!hash || hash===base || cloud.chains.has(name)) continue;
      const record=await cloud.request('data/'+hash);
      if (cloud.versions[name]!==base || cloud.chains.has(name)) continue;
      cloud.versions[name]=hash;
      cloud.values.set(name,record);
      if(saveLocal(groupKey(group,'library'),record)) cloud.mark(name,hash);
    }
    data=loadGroup(product);
    refresh();
  },
  notify:message
}) : null;
if(cloud.enabled)startCloud();
else $('openSeller').onclick=()=>{ $('kind').value='sellersprite'; $('openImport').click(); };

async function startCloud(){
  $('reportStorage').hidden=false;
  $('privateImportNote').hidden=false;
  $('originalFile').hidden=product.id!==hostedProductId;
  const sections=document.querySelectorAll('main, header');
  for(const section of sections)section.inert=true;
  try{
    await cloud.initialize(groups,oldData,readLocal('keyword-analysis-settings-v1',null));
    if(!groups.some(g=>g.id==='legacy') && [...cloud.values.keys()].some(k=>k.startsWith('legacy.'))){
      const legacy={id:'legacy',name:'旧版未分组',terms:[]};
      groups.push(legacy);addProductButton(legacy);
      if((requestedGroup||lastGroup)==='legacy'){
        product=legacy;
        for(const button of $('products').children)button.setAttribute('aria-pressed',String(button.dataset.product===legacy.id));
        $('originalFile').hidden=true;
      }
    }
    data=loadGroup(product);prefs=stored(groupKey(product,'settings'),oldPrefs);
    if(!explicitView && !['negatives','attributes'].includes(view))view=data.ads.length?'ads':'listing';
    refresh();
    sellerSync.start();
  }catch(err){cloud.status('云端同步未完成。请确认登录账号并刷新重试。 '+err.message);}
  finally{for(const section of sections)section.inert=false;}
}
let historyCursor=null, historyBase=null;
async function loadBackups(append=false){
  const dialogState=await cloud.request('state');
  const list=await cloud.request('history'+(append?'?cursor='+encodeURIComponent(historyCursor):''));
  if(!append){$('backupVersions').replaceChildren();historyBase=dialogState.id;}
  for(const snap of list.items){
    const label=new Date(snap.time).toLocaleString('zh-CN')+' · '+snap.label;
    $('backupVersions').append(new Option(label,snap.id));
  }
  historyCursor=list.cursor;
  $('olderBackups').hidden=!historyCursor;
  $('backupVersions').onchange();
}
$('backupVersions').onchange=()=>{
  const id=$('backupVersions').value;
  $('downloadBackup').hidden=!id;
  if(id)$('downloadBackup').href='/cloud/download/'+encodeURIComponent(id);
  $('restoreBackup').disabled=!id || id===historyBase;
};
async function backupAction(action){
  const buttons=['makeBackup','restoreBackup','olderBackups'];
  for(const id of buttons)$(id).disabled=true;
  try{await action();}catch(err){$('backupStatus').textContent=err.message;}
  finally{for(const id of buttons)$(id).disabled=false;$('backupVersions').onchange();}
}
$('openBackups').onclick=()=>{
  $('backupDialog').showModal();$('backupStatus').textContent='';
  $('backupVersions').replaceChildren();$('downloadBackup').hidden=true;
  backupAction(()=>loadBackups());
};
$('olderBackups').onclick=()=>backupAction(()=>loadBackups(true));
$('makeBackup').onclick=()=>backupAction(async()=>{
  await Promise.all([...cloud.chains.values()]);
  if(!cloud.ready || cloud.unsaved.size)throw Error('请先完成云端同步。');
  const snap=await cloud.request('checkpoint',{});
  await loadBackups();$('backupVersions').value=snap.id;$('backupStatus').textContent='已创建完整备份。';
});
$('restoreBackup').onclick=()=>backupAction(async()=>{
  if(!confirm('将用所选备份恢复全部产品。当前数据仍会保留为历史版本。继续恢复？'))return;
  if(!cloud.ready || cloud.unsaved.size || cloud.chains.size)throw Error('请先完成云端同步。');
  await cloud.request('restore',{id:$('backupVersions').value,base:historyBase});
  location.reload();
});
