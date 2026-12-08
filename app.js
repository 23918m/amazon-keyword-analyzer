'use strict';
const A=KeywordAnalysis;
const $=id=>document.getElementById(id);
const names=['desk cable organizer','adhesive cable clips','cord holder for desk','cable management clips','cord keeper','under desk cable clips','cable organizer for office','silicone cable clips','cable tray','cord organizer for nightstand','magnetic cable holder','wire clips for desk'];
const meanings=['桌面理线器','背胶理线夹','桌面线缆固定夹','理线夹','线缆固定夹','桌下理线夹','办公理线器','硅胶理线夹','走线托盘','床头柜理线器','磁吸理线器','桌面线夹'];
const adSample=[[8100,216,164,24,624],[5800,154,109,15,330],[4320,121,88,8,176],[3900,94,72,5,110],[2800,56,39,0,0],[2100,48,30,6,132],[1600,40,25,4,88],[1820,38,24,1,22],[1100,31,21,0,0],[900,20,14,2,44],[700,12,9,0,0],[520,9,6,1,22]];
const demo={
  library:names.map((query,i)=>({query,meaning:meanings[i],category:['核心品类','属性／功能','场景／用途'][i%3],priority:i<4?'P1':'P2',place:i<2?'标题':'五点描述',volume:[12400,9400,7600,5600,4100,3800,2500,2200,2150,1300,810,660][i]})),
  ads:names.map((query,i)=>{const [impressions,clicks,spend,orders,sales]=adSample[i];return {query,impressions,clicks,spend,orders,sales};}),
  currency:'USD',demo:true
};
const key='keyword-analysis-dataset-v1';
function stored(id,fallback){try{return JSON.parse(localStorage.getItem(id))??fallback;}catch{return fallback;}}
let data=stored(key,demo);
if(!Array.isArray(data.library)||!Array.isArray(data.ads))data=demo;
let prefs=stored('keyword-analysis-settings-v1',{target:30,min:20});
let view='ads',page=0,items=[],visible=[];
const diagnoses=['达标出单','检查花费','复核否定词','继续观察'];
const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
const pct=n=>Number.isFinite(n)?n.toFixed(1)+'%':'—';
const classify=x=>A.advice(x,prefs.target,prefs.min);
function el(tag,txt,cls){const node=document.createElement(tag);if(txt!=null)node.textContent=txt;if(cls)node.className=cls;return node;}
function options(node,entries){node.replaceChildren(...entries.map(([value,label])=>new Option(label,value)));}
function message(s){$('message').textContent=s;}
function save(id,val){try{localStorage.setItem(id,JSON.stringify(val));return true;}catch{return false;}}
function showMetrics(){
  const terms=items.filter(r=>Object.hasOwn(r,'spend'));
  const spend=A.total(terms,'spend'),sales=A.total(terms,'sales');
  const money=data.currency || '报告币种';
  const values=[['关键词总数',fmt(items.length),'个'],['广告花费',fmt(spend),money],['广告销售额',fmt(sales),money],['整体 ACOS',pct(A.ratio(spend,sales)),'']];
  $('metrics').replaceChildren(...values.map(([label,val,unit])=>{const box=el('article',null,'metric'),num=el('strong',val);num.append(el('i',unit));box.append(el('small',label),num);return box;}));
  $('source').textContent=data.demo?'演示数据 · 美国站桌面理线夹 · USD':[['libraryName','词库'],['adsName','广告']].filter(([k])=>data[k]).map(([k,t])=>t+' / '+data[k]).join('　·　');
  $('criteria').textContent='目标 ACOS '+prefs.target+'%';
  const top=terms.filter(r=>r.spend>0).sort((a,b)=>b.spend-a.spend).slice(0,5);
  $('bars').replaceChildren(...top.map(r=>{const row=el('div',null,'barrow'),track=el('div',null,'track'),bar=el('i');bar.style.width=(r.spend/top[0].spend*100)+'%';track.append(bar);row.append(el('span',r.query),track,el('span',fmt(r.spend),'num'));return row;}));
  if(!top.length)$('bars').append(el('p','导入含花费的广告搜索词报告后显示分布。','empty'));
  $('actions').replaceChildren(...diagnoses.map(s=>{const b=el('button',s,'diagnosis');b.append(el('b',terms.filter(x=>classify(x)===s).length));b.onclick=()=>{setView('ads');$('query').value='';$('filter').value=s;drawTable();$('tbody').closest('section').scrollIntoView({block:'start'});};return b;}));
}
const adsCols=[['query','搜索词'],['impressions','展示'],['clicks','点击'],['spend','花费'],['orders','订单'],['sales','销售额'],['ctr','CTR'],['cvr','CVR'],['acos','ACOS'],['action','投放诊断']];
const libCols=[['query','关键词'],['meaning','中文释义'],['category','词类'],['priority','优先级'],['volume','搜索量'],['place','Listing 建议位置'],['orders','广告订单'],['listingAction','优化建议']];
function value(r,k){
  if(k==='action')return classify(r);
  if(k==='listingAction')return A.listingAdvice(r);
  if(k==='acos')return A.ratio(r.spend,r.sales);
  if(k==='ctr')return A.ratio(r.clicks,r.impressions);
  if(k==='cvr')return A.ratio(r.orders,r.clicks);
  return r[k]??null;
}
function cellValue(r,k){const val=value(r,k);if(['ctr','cvr','acos'].includes(k))return pct(val);return typeof val==='number'?fmt(val):val||'—';}
function setView(v){
  view=v;page=0;
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===v)));
  options($('filter'),[['',v==='ads'?'全部诊断':'全部位置'],...(v==='ads'?diagnoses:[...new Set(items.map(x=>x.place).filter(Boolean))]).map(x=>[x,x])]);
  options($('sort'),v==='ads'?[['spend','按花费排序'],['orders','按订单排序'],['acos','按 ACOS 排序'],['clicks','按点击排序']]:[['priority','按优先级排序'],['volume','按搜索量排序'],['orders','按订单排序']]);
  drawTable();
}
function drawTable(){
  const cols=view==='ads'?adsCols:libCols,sort=$('sort').value,filter=$('filter').value,q=A.normalize($('query').value);
  const eligible=items.filter(r=>view==='listing'||Object.hasOwn(r,'spend'));
  visible=eligible.filter(r=>(!filter || (view==='ads'?classify(r):r.place)===filter) && (!q || A.normalize(r.query+' '+(r.meaning||'')).includes(q)));
  visible.sort((a,b)=>{const av=value(a,sort),bv=value(b,sort);
    if(av==null || bv==null)return av==null ? (bv==null?0:1) : -1;
    return typeof av==='string'?av.localeCompare(bv):bv-av;
  });
  const last=Math.max(0,Math.ceil(visible.length/20)-1);page=Math.min(last,page);
  const tr=el('tr');cols.forEach(([,label])=>tr.append(el('th',label)));$('thead').replaceChildren(tr);
  $('tbody').replaceChildren(...visible.slice(page*20,page*20+20).map(r=>{const row=el('tr');cols.forEach(([k])=>{const cell=el('td');if(k==='action')cell.append(el('span',cellValue(r,k),'tag'));else cell.textContent=cellValue(r,k);row.append(cell);});return row;}));
  if(!visible.length){const row=el('tr'),cell=el('td',eligible.length?'没有符合条件的关键词。':'导入广告报告后可查看广告表现。','empty');cell.colSpan=cols.length;row.append(cell);$('tbody').append(row);}
  $('count').textContent=visible.length+' 个词 · 第 '+(page+1)+' / '+(last+1)+' 页';$('prev').disabled=page===0;$('next').disabled=page===last;$('export').disabled=!visible.length;
}
function refresh(){items=A.build(data.library,data.ads);showMetrics();setView(view);}
function csvFile(name,rows){
  function quote(v){let s=String(v??'');if(/^[\s]*[=+@-]/.test(s) || /^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=el('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('export').onclick=()=>{const cols=view==='ads'?adsCols:libCols;csvFile('关键词分析-'+view+'.csv',[cols.map(c=>c[1]),...visible.map(r=>cols.map(([k])=>['ctr','acos','cvr'].includes(k)?(value(r,k)==null?'':pct(value(r,k))):value(r,k)))]);};
$('template').onclick=()=>csvFile('导入模板-'+$('kind').value+'.csv',[$('kind').value==='ads'?['Customer Search Term','Impressions','Clicks','Spend','7 Day Total Orders (#)','7 Day Total Sales','Currency']:['关键词（站点原文）','中文释义','关键词分类','优先级','搜索量','Listing 建议位置']]);
$('openImport').onclick=()=>{$('importError').textContent='';$('importDialog').showModal();};
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('settings').onclick=()=>{$('target').value=prefs.target;$('minClicks').value=prefs.min;$('settingsDialog').showModal();};
$('settingsForm').onsubmit=e=>{e.preventDefault();prefs={target:Number($('target').value),min:Number($('minClicks').value)};const saved=save('keyword-analysis-settings-v1',prefs);$('settingsDialog').close();refresh();message(saved?'已更新分析设置。':'设置已更新，本次浏览有效。');};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));
for(const id of ['query','filter','sort'])$(id).addEventListener('input',()=>{page=0;drawTable();});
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
    if(sheets.some(s=>s.name==='关键词库')){$('sheet').value='关键词库';$('kind').value='library';}
    $('sheetLabel').hidden=false;
  }catch{$('importError').textContent='无法读取 Excel 工作簿。请检查文件或改用 CSV。';}
  finally{if(version===fileVersion)$('applyImport').disabled=false;}
};
$('paste').oninput=()=>{if($('paste').value){fileVersion++;$('file').value='';$('sheetLabel').hidden=true;$('applyImport').disabled=false;}};
$('importForm').onsubmit=async e=>{
  e.preventDefault();const f=$('file').files[0],kind=$('kind').value;
  $('importError').textContent='';$('applyImport').disabled=true;
  try{
    if(!f&&!$('paste').value.trim())throw Error('请选择文件或粘贴数据。');
    let matrix;
    if(f&&/\.xlsx$/i.test(f.name))matrix=await readXlsxFile(f,{sheet:$('sheet').value||1});
    else matrix=A.delimited(f?await f.text():$('paste').value);
    const parsed=A.importRows(matrix,kind);
    const next=data.demo?{library:[],ads:[],demo:false}:{...data};
    next[kind]=parsed.rows;next[kind+'Name']=f?.name||'粘贴数据';
    if(kind==='ads')next.currency=parsed.currency;
    data=next;const persisted=save(key,data);
    view=kind==='ads'?'ads':'listing';$('query').value='';refresh();$('importDialog').close();
    $('importForm').reset();$('sheetLabel').hidden=true;message('已导入 '+parsed.rows.length+' 行。'+(persisted?'已保存到此浏览器。':'浏览器存储空间不足，本次浏览仍可分析和导出。'));
  }catch(err){$('importError').textContent=err.message||'导入失败，请检查文件。';}
  finally{$('applyImport').disabled=false;}
};
refresh();
