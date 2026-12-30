// Authentication and daily deduplication are enforced by the private site.
function connectSellerSprite({products,seed,checkData,syncCloud,notify,journal=false}) {
  const get = id=>document.getElementById(id);
  const dialog=get('sellerDialog'), form=get('sellerForm'), key=get('sellerKey');
  const connect=get('openSeller'), save=get('sellerSave'), disconnect=get('sellerDisconnect');
  const status=get('sellerStatus'), groups=get('sellerGroups');
  const checks=SellerChecks.attach({products,checkData});
  const seeds=['4 outlet power strip','1500 joule surge protector','4000 joule surge protector',
    '15 amp power strip','power strip with individual switches'];
  const supported=new Set(['US','JP','UK','DE','FR','IT','ES','CA','IN']);
  let config, controls=[], started=false, working=false, checkedDay='';
  const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());

  async function request(name,body) {
    const options={cache:'no-store',credentials:'same-origin',redirect:'error'};
    if (body) Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await fetch('/sellersprite/'+name,options);
    const data=await response.json().catch(()=>null);
    if (!response.ok || !data) throw Error(data?.error || '卖家精灵连接失败，请刷新网站后重试。');
    return data;
  }
  function show(text,failed=false) {
    status.textContent=text;
    status.classList.toggle('ss-error',failed);
    connect.textContent=working?'卖家精灵 · 同步中':failed?'卖家精灵 · 待检查':config?.configured?'卖家精灵 · 已连接':'卖家精灵';
    connect.title=text;
    connect.disabled=working;
    get('openSellerChecks').disabled=working || !config;
    if (!working && config) checks.refresh(config);
    save.disabled=working || !config;
    disconnect.disabled=working;
    disconnect.hidden=!config?.configured && !config?.damaged;
  }
  function fail(error) {
    working=false;
    show(error instanceof TypeError?'暂时无法连接私有网站，请检查网络后重试。':error.message,true);
    if (!dialog.open) notify(status.textContent,'x');
  }
  function selected() {
    const sources=[];
    for (const {group,box,term,asin} of controls) {
      if (!box.checked) continue;
      if (asin.value.trim()) sources.push({group,mode:'asin',query:asin.value.trim().toUpperCase()});
      if (term.value.trim()) sources.push({group,mode:'keyword',query:term.value.trim()});
    }
    return sources;
  }
  function updateCost() {
    for (const {box,term,asin} of controls) {
      term.disabled=asin.disabled=!box.checked;
      term.required=box.checked && !asin.value.trim();
    }
    const count=selected().length;
    get('sellerCost').textContent='每轮最多调用 '+count+' 次 API，消耗卖家精灵额度。'+
      (count>10?'请将查询数减少至 10 项以内。':'');
    save.disabled=working || count===0 || count>10;
  }
  function fill() {
    groups.replaceChildren();
    controls=[];
    if (config.damaged) {
      show('连接配置已失效，请先断开再重新连接。',true);
      save.disabled=true;
      return;
    }
    const list=products().filter(p=>supported.has(p.market) && (!journal || p.asin));
    for (const product of list) {
      const group=product.key;
      const stored=config.sources.filter(item=>item.group===group);
      const line=document.createElement('div');
      line.className='ss-line';
      const label=document.createElement('label');
      const box=document.createElement('input');
      box.type='checkbox';
      box.checked=config.configured ? stored.length>0 : controls.length<5;
      const name=product.name || product.asin;
      label.append(box,document.createTextNode(name));
      const term=document.createElement('input');
      term.maxLength=200;
      term.setAttribute('aria-label',name+' 核心词');
      term.placeholder='核心词，留空不挖词';
      term.value=stored.find(item=>item.mode==='keyword')?.query ??
        (stored.length?'':seed(product) || seeds[Number(product.id?.split('-').at(-1))-1] || '');
      const asin=document.createElement('input');
      asin.setAttribute('aria-label',name+' ASIN');
      asin.placeholder='排名 ASIN';
      asin.maxLength=10;
      asin.pattern='[A-Za-z0-9]{10}';
      asin.title='填写 10 位 ASIN 以获取自然和广告排名';
      asin.readOnly=journal;
      asin.value=journal?product.asin:stored.find(item=>item.mode==='asin')?.query || '';
      if (journal) label.append(document.createTextNode(' · '+product.market));
      line.append(label,term,asin);
      groups.append(line);
      controls.push({group,box,term,asin});
    }
    get('sellerMatch').hidden=!config.peerOrigin;
    if (!controls.length) groups.textContent='请先在「产品管理」为商品填写支持的站点和 ASIN。';
    key.required=!config.configured;
    key.placeholder=config.configured?'留空沿用已保存的密钥':'粘贴开放平台 API 密钥';
    save.textContent=config.configured?'保存并重新同步':'连接并自动导入';
    const last=config.last;
    show(last ? last.day+' · '+last.message : config.configured?'已保存连接。':'首次连接会立即导入，以后每天首次打开时更新一次（北京时间）。',last?.failed);
    updateCost();
  }

  async function sync() {
    working=true;
    show('正在获取卖家精灵数据并保存到私有云…');
    let result=await request('sync',{}), waited=false;
    while (result.busy) {
      waited=true;
      await new Promise(resolve=>setTimeout(resolve,3000));
      result=await request('sync',{});
    }
    if (result.changed || waited) await syncCloud();
    working=false;
    config.last=result;
    show(result.message,result.failed);
    if (result.failed || result.changed) notify(result.message,result.failed?'x':'check');
  }
  async function start() {
    if (working || (started && checkedDay===day()) || dialog.open) return;
    checkedDay=day();
    started=true;
    try {
      config=await request('status');
      if (config.damaged) { show('卖家精灵配置失效，请断开后重新连接。',true); return; }
      const params=new URLSearchParams(location.search);
      if (params.get('connect')==='sellersprite' && !config.configured) {
        connect.click();
        return;
      }
      if (config.configured && config.last?.day!==day()) await sync();
      else show(config.last?.message || '连接卖家精灵，自动同步关键词和排名。',config.last?.failed);
      if (params.get('connect')==='checks' && !get('sellerChecks').open) get('openSellerChecks').click();
    } catch(error) { fail(error); }
  }

  // No keys or reports cross origins. Only accept the specific window opened
  // by the user, and fill blank ASINs for unambiguous product matches.
  let peerWindow;
  get('sellerMatch').onclick=()=>{
    if (!config?.peerOrigin) return;
    peerWindow=window.open(config.peerOrigin+'/?share=product-asins','_blank');
    status.textContent=peerWindow?'正在等待「位次」的产品信息。如未能匹配，可直接填写 ASIN。':'请允许打开「位次」或直接填写 ASIN。';
  };
  window.addEventListener('message',event=>{
    if (!dialog.open || !peerWindow || event.source!==peerWindow || event.origin!==config?.peerOrigin) return;
    if (event.data?.type==='rank-journal.ready') {
      peerWindow.postMessage({type:'studio.match-products'},config.peerOrigin);
      return;
    }
    if (event.data?.type!=='rank-journal.products' || !Array.isArray(event.data.items)) return;
    const aliases={'four-six':['4位6','4/6位','4位6位'],'1500j':['1500j'],
      '4000j-square':['4000j方孔','方孔4000j'],'4000j-switches':['4000j独立开关'],'double-row-15a':['双排15a']};
    let count=0;
    for (const {group,asin} of controls) {
      if (asin.value.trim()) continue;
      const matches=event.data.items.filter(item=>aliases[group]?.includes(item.name) && /^[A-Z0-9]{10}$/.test(item.asin));
      if (matches.length===1) {asin.value=matches[0].asin; count++;}
    }
    peerWindow=null;
    updateCost();
    status.textContent='已填入 '+count+' 个匹配的 ASIN。已有内容未修改，请核对后连接。';
  });
  connect.onclick=async()=>{
    if (working) return;
    form.reset();
    groups.replaceChildren();
    get('sellerCost').textContent='';
    dialog.showModal();
    config=null;
    show('正在读取设置…');
    try {
      if (!started) throw Error('请先完成私有云同步，再连接卖家精灵。');
      config=await request('status');
      fill();
    } catch(error) { fail(error); }
  };
  dialog.addEventListener('close',()=>{peerWindow=null;key.value='';});
  get('sellerClose').onclick=()=>dialog.close();
  groups.addEventListener('input',updateCost);
  form.onsubmit=async event=>{
    event.preventDefault();
    if (working || !config || config.damaged) return;
    const sources=selected();
    if (!sources.length || sources.length>10) return;
    working=true;
    show('正在加密保存配置…');
    try {
      const task=request('configure',{revision:config.revision,key:key.value.trim(),sources});
      key.value='';
      config=await task;
      dialog.close();
      await sync();
    } catch(error) { fail(error); }
  };
  disconnect.onclick=async()=>{
    if (!config || working || !confirm('断开后将删除保存的 API 密钥并停止自动更新，已导入的数据会保留。')) return;
    working=true;
    show('正在断开连接…');
    try {
      config=await request('configure',{key:'',sources:[],revision:config.revision});
      working=false;
      dialog.close();
      show('已断开卖家精灵。');
      notify('自动更新已停止，已导入的数据已保留。');
    } catch(error) { fail(error); }
  };
  document.addEventListener('visibilitychange',()=>{
    if (started && !document.hidden && checkedDay!==day()) start();
  });
  return {start};
}
