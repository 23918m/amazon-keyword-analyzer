// https://open.sellersprite.com/api/6 and /api/14. One request per source per run.
function validateSellerKey(key) {
  const trimmed = typeof key==='string' ? key.trim() : '';
  if (!trimmed) problem(400,'请先配置卖家精灵 API 密钥。');
  if (!/^[\x21-\x7e]{1,512}$/.test(trimmed)) problem(400,'卖家精灵 API 密钥格式无效，请检查密钥内容。');
  return trimmed;
}

function validateSellerQuery(input) {
  const {mode,query,marketplace='US'} = input || {};
  if (!['US','JP','UK','DE','FR','IT','ES','CA','IN'].includes(marketplace)) problem(400,'请选择卖家精灵支持的站点。');
  if (mode!=='keyword' && mode!=='asin') problem(400,'请选择关键词挖掘或 ASIN 反查。');
  const term = typeof query==='string' ? query.trim() : '';
  if (mode==='asin' && !/^[a-zA-Z0-9]{10}$/.test(term)) problem(400,'请填写 10 位字母或数字组成的 ASIN。');
  if (!term || term.length>200 || /[\x00-\x1f\x7f]/.test(term)) problem(400,'请输入 1 至 200 个字符的单行关键词。');
  return term;
}

async function fetchSellerKeywords(key,input) {
  const secret = validateSellerKey(key);
  const term = validateSellerQuery(input);
  const {mode,marketplace='US'} = input;
  const endpoint = mode==='asin' ? 'traffic/keyword' : 'keyword/miner';
  const params = {marketplace,page:1,size:mode==='asin' ? 100 : 50,[mode]:mode==='asin' ? term.toUpperCase() : term};
  const signal = AbortSignal.timeout(20000);
  let response, result;
  try {
    response = await fetch('https://api.sellersprite.com/v1/'+endpoint,{
      method:'POST', redirect:'manual', signal,
      headers:{'secret-key':secret,'Content-Type':'application/json;charset=utf-8','x-request-id':crypto.randomUUID()},
      body:JSON.stringify(params)
    });
    if (response.ok) result = await response.json();
  } catch {
    if (signal.aborted) problem(504,'卖家精灵查询超时，请稍后重试。');
    problem(502,'无法读取卖家精灵返回的数据，请稍后重试。');
  }
  // Never propagate upstream messages or errors. They may contain sensitive details.
  if (response.status===401 || response.status===403 ||
      ['ERROR_SECRET_KEY','ERROR_SECRET_KEY_INVALID','ERROR_SECRET_KEY_OVERDUE'].includes(result?.code)) {
    problem(502,'卖家精灵鉴权失败，请检查 API 密钥、有效期和接口权限。');
  }
  if (response.status===429 || result?.code==='ERROR_VISIT_MAX') {
    problem(429,'卖家精灵请求次数已达上限，请检查套餐额度或稍后重试。');
  }
  if (result?.code==='ERROR_PARAM') problem(400,'卖家精灵未接受查询条件，请检查关键词或 ASIN。');
  if (result?.code!=='OK') problem(502,'卖家精灵查询失败，请检查接口权限或稍后重试。');
  const items = result.data?.items;
  if (!Array.isArray(items) || items.length>params.size ||
      items.some(item=>typeof item?.keyword!=='string' || !item.keyword.trim())) {
    problem(502,'卖家精灵返回的数据格式异常，请稍后重试。');
  }
  for (const record of [result.data,...items]) {
    if ((record.marketplace!=null && record.marketplace!==marketplace) ||
        (mode==='asin' && record.asin!=null && String(record.asin).toUpperCase()!==params.asin)) {
      problem(502,'卖家精灵返回的站点或 ASIN 与查询条件不符。');
    }
  }
  const positive = n=>Number.isSafeInteger(n) && n>0;
  return items.map(item=>{
    const row = {
      query:item.keyword.trim(),
      meaning:typeof item.keywordCn==='string' ? item.keywordCn.trim() : '',
      volume:Number.isSafeInteger(item.searches) && item.searches>=0 && item.supplement!=='Y' ? item.searches : null
    };
    // Only /traffic/keyword documents a weekly ABA rank. /keyword/miner uses a different searchRank.
    if (mode==='asin') {
      if (positive(item.searchesRank)) row.abaRank=item.searchesRank;
      for (const [field,rank] of [['organic',item.rankPosition],['paid',item.adPosition]]) {
        if (!positive(rank?.position)) continue;
        row[field]=rank.position;
        if (positive(rank.updatedTime)) row[field+'Time']=rank.updatedTime;
      }
    }
    return row;
  });
}
