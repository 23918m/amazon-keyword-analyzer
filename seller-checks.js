// Match the owner's keywords against the latest ASIN response in memory.
// This module never initiates a sync, makes a request or edits the library.
const SellerChecks = (() => {
  const normalize = value => typeof value==='string'
    ? value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase() : '';
  const positive = n => Number.isSafeInteger(n) && n>0;
  const labels = {organic:'有自然排名',paid:'仅有广告排名',unranked:'返回词无排名',missing:'本次未查到'};

  function indexRanks(rows) {
    const map = new Map();
    for (const row of rows) {
      const key=normalize(row.query);
      if (!key) continue;
      const item=map.get(key) || {query:row.query};
      for (const field of ['organic','paid']) {
        if (!positive(row[field])) continue;
        const time=field+'Time';
        const stamp=positive(row[time]) && row[time]<=8640000000000000 ? row[time] : 0;
        if (!item[field] || stamp>(item[time] || 0)) {
          item[field]=row[field];
          if (stamp) item[time]=stamp;
        }
      }
      map.set(key,item);
    }
    return map;
  }

  function match(group,query,tag='') {
    const rank=group.index.get(normalize(query));
    const state=!rank ? 'missing' : rank.organic ? 'organic' : rank.paid ? 'paid' : 'unranked';
    return {group:group.key,product:group.name,location:group.location,query,tag,state,rank};
  }

  function build(config,products,checkData) {
    const last=config?.last;
    if (!config?.configured || !last) return [];
    const groups=[];
    for (const product of products) {
      const key=product.key;
      const sources=config.sources.filter(s=>s.group===key);
      if (!sources.length) continue;
      const asin=sources.find(s=>s.mode==='asin')?.query;
      const seed=sources.find(s=>s.mode==='keyword')?.query;
      const group={key,name:product.name || asin || key,location:[product.market,asin].filter(Boolean).join(' · '),items:[]};
      groups.push(group);
      if (!asin) {group.issue='未设置排名 ASIN';continue;}
      if (product.asin && product.asin!==asin) {group.issue='ASIN 已变更';continue;}
      // Older daily runs have no snapshot. Only use dated SellerSprite records
      // for this same product, never a previous day, another ASIN or a manual rank.
      group.legacy=last.rankings===undefined && !last.failed;
      const data=checkData(product,asin,last.day,group.legacy);
      const rows=group.legacy ? data.saved : last.rankings?.[key];
      if (!Array.isArray(rows) || (group.legacy && !rows.length)) {
        group.issue=group.legacy?'暂无当日排名记录':'本次反查未完成';
        continue;
      }
      group.index=indexRanks(rows);
      group.byTerm=new Map();
      function add(query,tag) {
        const id=normalize(query);
        if (!id || group.byTerm.has(id)) return;
        const item=match(group,query.trim(),tag);
        group.items.push(item);
        group.byTerm.set(id,item);
      }
      add(seed,'核心词');
      for (const query of data.focus || []) add(query,'重点词');
      for (const query of data.library || []) add(query,'');
      for (const row of group.index.values()) add(row.query,'');
    }
    return groups;
  }

  // Type an entire phrase to check it in every selected ASIN's cached results,
  // even when the phrase hasn't been added to a product library.
  function select(groups,key,phrase) {
    const chosen=groups.filter(g=>g.index && (!key || g.key===key));
    const term=normalize(phrase);
    if (term) return chosen.map(g=>g.byTerm.get(term) || match(g,phrase.trim()));
    const items=chosen.flatMap(g=>g.items);
    return items.filter(item=>item.tag).concat(items.filter(item=>!item.tag));
  }

  function attach({products,checkData}) {
    const get=id=>document.getElementById(id);
    const button=get('openSellerChecks'), dialog=get('sellerChecks');
    const group=get('checkGroup'), term=get('checkTerm'), output=get('checkRows');
    const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
    const size=40;
    let groups=[], config, page=0, filter='';
    const node=(tag,text,cls)=>{
      const el=document.createElement(tag);
      if (cls) el.className=cls;
      if (text!=null) el.textContent=text;
      return el;
    };
    const option=(text,value)=>{
      const el=node('option',text);
      el.value=value;
      return el;
    };
    const position=(rank,field)=>{
      const cell=node('div',rank?.[field] || '—','sc-rank');
      cell.setAttribute('aria-label',(field==='organic'?'自然排名':'广告排名')+(rank?.[field] || '未返回'));
      const stamp=rank?.[field+'Time'];
      if (stamp) cell.append(node('small',time.format(stamp)));
      return cell;
    };
    function render() {
      const last=config?.last;
      const available=groups.filter(g=>g.index);
      const issues=groups.filter(g=>g.issue).map(g=>g.name+'（'+g.issue+'）');
      const note=config?.damaged?'连接配置已失效，请到卖家精灵设置中重新连接。':
        !config?.configured?'请先连接卖家精灵并设置排名 ASIN。':
        !last?'等待首次同步完成。':!groups.length?'请检查同步设置中的产品和 ASIN。':
        [last.day+' 同步',available.length+' 个 ASIN 可核对',
          available.some(g=>g.legacy)?'本次使用当日已保存的排名记录':'',
          issues.length?'未核对 '+issues.join('、'):''].filter(Boolean).join(' · ');
      get('checkStatus').textContent=note;
      get('checkReport').hidden=!available.length;
      if (!available.length) { output.replaceChildren(); return; }

      const matches=select(groups,group.value,term.value);
      const counts={organic:0,paid:0,unranked:0,missing:0};
      for (const item of matches) counts[item.state]++;
      for (const [code,count] of Object.entries(counts)) {
        const chip=get('check-'+code);
        chip.setAttribute('aria-pressed',String(code===filter));
        chip.replaceChildren(node('span',labels[code]),node('strong',count));
      }
      const shown=filter ? matches.filter(x=>x.state===filter) : matches;
      const start=page*size;
      output.replaceChildren();
      for (const item of shown.slice(start,start+size)) {
        const line=node('div',null,'sc-line');
        const keyword=node('div',item.query,'sc-keyword');
        if (item.tag) keyword.append(node('span',item.tag));
        keyword.append(node('small',item.product+' · '+item.location));
        line.append(keyword,node('span',labels[item.state],'sc-state sc-'+item.state),
          position(item.rank,'organic'),position(item.rank,'paid'));
        output.append(line);
      }
      if (!shown.length) output.append(node('p',filter?'无此类结果，再点一次上方分类可查看全部。':'暂时没有关键词，可输入完整关键词核对。','sc-empty'));
      output.scrollTop=0;
      get('checkCount').textContent=shown.length?'显示 '+(start+1)+'–'+Math.min(start+size,shown.length)+' / '+shown.length+' 条':'共 0 条';
      get('checkPrev').disabled=!page;
      get('checkNext').disabled=start+size>=shown.length;
    }
    function reset() { page=0; filter=''; render(); }
    for (const code of Object.keys(labels)) get('check-'+code).onclick=()=>{
      filter=filter===code?'':code;
      page=0;
      render();
    };
    get('checkPrev').onclick=()=>{if (page) {page--;render();}};
    get('checkNext').onclick=()=>{page++;render();};
    group.onchange=term.oninput=reset;
    get('checkClose').onclick=()=>dialog.close();
    get('checkSettings').onclick=()=>{dialog.close();get('openSeller').click();};
    function refresh(next) {
      config=next;
      groups=build(config,products(),checkData);
      const rows=groups.flatMap(g=>g.items);
      button.title=rows.length?'已核对 '+rows.length+' 条，其中 '+rows.filter(r=>r.state==='organic').length+' 条有自然排名':'使用已同步的 ASIN 反查结果核对关键词';
      if (dialog.open) show();
    }
    function show() {
      const active=group.value;
      const available=groups.filter(g=>g.index);
      group.replaceChildren(option('全部产品',''),...available.map(g=>option(g.name+' · '+g.location,g.key)));
      group.value=available.some(g=>g.key===active)?active:'';
      reset();
    }
    button.hidden=false;
    button.disabled=true;
    button.onclick=()=>{
      // Re-read locally edited focus lists without contacting SellerSprite.
      refresh(config);
      term.value='';
      show();
      dialog.showModal();
    };
    return {refresh};
  }

  return {build,select,attach};
})();
