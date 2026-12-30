// Shared by the two private sites. The site adapter supplies authorization, product
// lookup and versioned writes. Only the owner can start a run or replace its key.
const sellerRunPath = 'private/sellersprite-run.json';
function sellerDay() {
  return new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
}

function checkSellerSources(sources,products) {
  if (!Array.isArray(sources) || sources.length>10) problem(400,'一次最多设置 10 项查询。');
  const seen = new Set();
  return sources.map(item=>{
    const {group,mode,query} = item || {};
    const product = products.get(group);
    if (!product) problem(400,'产品信息已变更，请重新选择产品。');
    let term = validateSellerQuery({mode,query,marketplace:product.marketplace});
    if (mode==='asin') {
      term = term.toUpperCase();
      if (product.asin && term!==product.asin) problem(400,'ASIN 与产品信息不一致。');
    }
    const id = JSON.stringify([group,mode]);
    if (seen.has(id)) problem(400,'每个产品只支持一个核心词和一个 ASIN。');
    seen.add(id);
    return {group,mode,query:term};
  });
}

async function sellerStatus(env) {
  let config;
  try { config=await readSellerConfig(env); }
  catch(error) {
    if (error.revision) return {configured:false,damaged:true,revision:error.revision,sources:[],last:null};
    throw error;
  }
  const {key,sources,revision} = config;
  const run = await env.BUCKET.get(sellerRunPath);
  const state = run && await run.json();
  const last = state?.revision===revision && !state.running ?
    {day:state.day,message:state.message,failed:state.failed,rankings:state.rankings} : null;
  // Product matching is opt-in and restricted to the owner's other private site.
  const peer=env.SELLERSPRITE_PEER_ORIGIN;
  const peerOrigin=/^https:\/\/[a-z0-9.-]+\.chatgpt\.site$/.test(peer) ? peer : null;
  return {configured:!!key && sources.length>0, sources,revision,last,peerOrigin};
}

async function configureSeller(env,input) {
  const {key,sources,revision} = input;
  if (Array.isArray(sources) && !sources.length && key==='') {
    await saveSellerConfig(env,{key,sources,revision});
    return sellerStatus(env);
  }
  const previous = await readSellerConfig(env);
  if (revision!==previous.revision) problem(409,'卖家精灵配置已更新，请刷新后重试。');
  if (!Array.isArray(sources) || !sources.length) problem(400,'请至少选择一项查询。');
  const checked = checkSellerSources(sources,await sellerProducts(env));
  const secret = validateSellerKey(key || previous.key);
  await saveSellerConfig(env,{key:secret,sources:checked,revision});
  return sellerStatus(env);
}

async function collectSellerData(env,config,day) {
  const products = await sellerProducts(env);
  const results = [], errors = [], requests = new Map();
  // Coalesce identical queries between groups, while keeping their saves separate.
  // At most two in flight. Nothing is sent except the market and seed/ASIN.
  const sources = config.sources;
  let exhausted = false;
  for (let i=0;i<sources.length && !exhausted;i+=2) {
    if ((await env.BUCKET.get(sellerConfigPath))?.etag!==config.revision)
      problem(409,'配置已更新，本轮同步停止。');
    const batch = await Promise.all(sources.slice(i,i+2).map(async source=>{
      const {group,mode,query} = source;
      const product = products.get(group);
      const title = (product?.name || '原产品') + (mode==='asin' ? '反查' : '挖词');
      try {
        checkSellerSources([source],products);
        const marketplace = product.marketplace;
        const id = JSON.stringify([marketplace,mode,query.toLowerCase()]);
        if (!requests.has(id)) requests.set(id,fetchSellerKeywords(config.key,{mode,query,marketplace}));
        return {source,rows:await requests.get(id)};
      } catch (error) {
        if (error.status===429) exhausted=true;
        errors.push(title+' · '+(error.status ? error.message : '数据读取失败。'));
        return null;
      }
    }));
    results.push(...batch.filter(Boolean));
  }
  if ((await env.BUCKET.get(sellerConfigPath))?.etag!==config.revision)
    problem(409,'配置已更新，本轮同步停止。');
  const saved = results.length ? await saveSellerResults(env,results,day) : {changed:false,summary:''};
  const missed = sources.length-results.length;
  const message = [results.length+'/'+sources.length+' 项查询成功，调用 '+requests.size+' 次。',saved.summary,
    missed ? missed+' 项未完成。'+errors[0] : ''].filter(Boolean).join(' ');
  // Keep this run's reverse lookups separate from the cumulative library. A
  // successful empty list is different from a failed or skipped ASIN request.
  // The configuration revision already binds each group to a single ASIN.
  const rankings = Object.fromEntries(results.filter(({source})=>source.mode==='asin')
    .map(({source,rows})=>[source.group,rows.filter(row=>row.query.length<=200)
      .map(({query,organic,paid,organicTime,paidTime})=>({query,organic,paid,organicTime,paidTime}))]));
  return {changed:saved.changed,message,failed:missed>0,rankings};
}

async function syncSeller(env) {
  const config = await readSellerConfig(env);
  if (!config.key || !config.sources.length) return {changed:false,message:'尚未连接卖家精灵。'};
  const {revision} = config;
  const day = sellerDay();
  const previous = await env.BUCKET.get(sellerRunPath);
  const last = previous && await previous.json();
  const busy = {busy:true,changed:false,message:'另一页面正在同步卖家精灵…'};
  if (last?.revision===revision) {
    if (last.running && Date.now()-last.started<180000) return busy;
    if (!last.running && last.day===day)
      return {day,changed:false,message:last.message,failed:last.failed,rankings:last.rankings};
  }
  // Conditional writes protect against two tabs or devices starting the same day's job.
  const onlyIf = previous ? {etagMatches:previous.etag} : {etagDoesNotMatch:'*'};
  const claim = {revision,day,running:true,started:Date.now(),id:crypto.randomUUID()};
  const lock = await env.BUCKET.put(sellerRunPath,JSON.stringify(claim),{onlyIf});
  if (!lock) return busy;
  let result;
  try {
    result = await collectSellerData(env,config,day);
  } catch (error) {
    result = {changed:false,failed:true,message:error.status ? error.message : '同步未完成，原有数据已保留。请检查云端存储。'};
  }
  const done = {revision,day,message:result.message,failed:result.failed,rankings:result.rankings};
  await env.BUCKET.put(sellerRunPath,JSON.stringify(done),{onlyIf:{etagMatches:lock.etag}});
  return {day,...result};
}

async function handleSellerSprite(request,env,path) {
  try {
    if (!ownsSite(request,env)) problem(403,'请使用网站所有者账号登录。');
    if (!env.BUCKET) problem(503,'私有云存储尚未连接。');
    if (request.method==='GET' && path==='/sellersprite/status') return json(await sellerStatus(env));
    if (request.method!=='POST') problem(405,'请求方式不支持。');
    if (request.headers.get('Origin')!==new URL(request.url).origin) problem(403,'请在原网站操作。');
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')
      problem(415,'请使用 JSON 提交。');
    if (Number(request.headers.get('Content-Length'))>16384) problem(413,'请求内容过大。');
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength>16384) problem(413,'请求内容过大。');
    let input;
    try { input=JSON.parse(new TextDecoder().decode(bytes)); } catch { problem(400,'配置格式无效。'); }
    if (!input || typeof input!=='object' || Array.isArray(input)) problem(400,'配置格式无效。');
    if (path==='/sellersprite/configure') return json(await configureSeller(env,input));
    if (path==='/sellersprite/sync') return json(await syncSeller(env));
    problem(404,'找不到操作。');
  } catch (error) {
    return json({error:error.status ? error.message : '卖家精灵同步服务暂时不可用。'},error.status || 503);
  }
}
