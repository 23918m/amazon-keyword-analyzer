// Read-only service endpoint, additionally gated by private Site dispatch.
// Never run sync, initialize a dataset, or return application storage verbatim.
async function rankFeed(request,env) {
  const token=env.RANK_FEED_SECRET;
  if (!token || token.length<32 || request.headers.get('X-Rank-Reader')!==token)
    return json({error:'禁止访问。'},403);
  if (request.method!=='GET') return json({error:'仅支持读取。'},405);
  try {
    const {sources,last}=await sellerStatus(env);
    const products=await readRankProducts(env.BUCKET,sources);
    const output=[];
    for (const {key,market,asin,name,history,library,focus} of products) {
      const matching=sources.filter(item=>item.group===key);
      const paired=matching.some(s=>s.mode==='asin' && s.query===asin);
      const seed=matching.find(s=>s.mode==='keyword')?.query || '';
      const response=paired && last?.rankings?.[key];
      const failed=paired && last?.failed && !Array.isArray(response);
      // An empty successful response is authoritative for this batch. Keep
      // older records clearly dated when a more recent request was unsuccessful.
      const recent=history.reduce((day,r)=>r.day>day ? r.day : day,'');
      const reverse=Array.isArray(response) && last.day>=recent;
      const day=reverse ? last.day : recent;
      const data=reverse ? response : history.filter(r=>r.day===day);
      const rows=data.map(({query,organic,paid,organicTime,paidTime})=>({query,organic,paid,organicTime,paidTime}));
      const words=values=>[...new Set(values.filter(v=>typeof v==='string' && v.trim() && v.length<=200))];
      output.push({market,asin,name,seed,focus:words(focus),library:words(library),day,rows,
        kind:reverse?'reverse':day?'history':'none',failed:!!failed});
    }
    return json({version:1,products:output});
  } catch {
    return json({error:'暂时无法读取已保存的排名。'},503);
  }
}

async function readRankProducts(bucket,sources) {
  const head=await bucket.get(mainKey);
  const records=head ? (await head.json()).records : {};
  const products=[];
  for (const group of productGroups) {
    const key=group.id;
    const hash=records[key+'.library'];
    const object=hash && await bucket.get('cloud/data/'+hash);
    const rows=object ? (await object.json()).rows : [];
    const selected=sources.find(s=>s.group===key && s.mode==='asin')?.query;
    const asins=selected ? [selected] : [...new Set(rows.map(r=>r.rankAsin).filter(v=>/^[A-Z0-9]{10}$/.test(v)))];
    for (const asin of asins) {
      const history=rows.filter(r=>r.rankAsin===asin && /^\d{4}-\d{2}-\d{2}$/.test(r.rankDate))
        .map(r=>({...r,day:r.rankDate}));
      const library=rows.length ? rows.map(r=>r.query) : group.terms.map(([q])=>q);
      products.push({key,name:group.name,market:'US',asin,history,library,focus:[]});
    }
  }
  return products;
}
