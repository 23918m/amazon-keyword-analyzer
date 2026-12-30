function sellerProducts() {
  return new Map(productGroups.map(group=>[group.id,{...group,marketplace:'US'}]));
}

// Save every group from this run as one version. Re-merge if another device
// changed the data during the API calls, without spending another API credit.
async function saveSellerResults(env,results,day) {
  const bucket = env.BUCKET;
  const products = sellerProducts();
  const groups = new Map();
  for (const {source,rows} of results) {
    if (!groups.has(source.group)) groups.set(source.group,[]);
    const incoming = groups.get(source.group);
    for (const row of rows) {
      if (source.mode==='asin' && (row.organic || row.paid))
        incoming.push({...row,rankAsin:source.query,rankDate:day});
      else incoming.push(row);
    }
  }
  for (let attempt=0;attempt<3;attempt++) {
    const {state,etag} = await readHead(bucket);
    const records = {...state.records};
    let added=0, updated=0;
    for (const [id,incoming] of groups) {
      if (!incoming.length) continue;
      const name=id+'.library';
      const hash=records[name];
      const original=hash ? await (await bucket.get('cloud/data/'+hash)).json() :
        {rows:products.get(id).terms.map(([query,meaning])=>({query,meaning,category:'候选词'}))};
      const merged=SellerSprite.merge(original.rows,incoming,true);
      if (!merged.added && !merged.updated) continue;
      const value={...original,rows:merged.rows,name:'卖家精灵 · 美国站 · '+day};
      const bytes=new TextEncoder().encode(JSON.stringify(value));
      if (bytes.byteLength>12*1024*1024) problem(413,'合并后词库超过 12 MB，未覆盖原词库。');
      records[name]=await keepBlob(bucket,bytes);
      added+=merged.added;
      updated+=merged.updated;
    }
    if (!added && !updated) return {changed:false,summary:'词库没有新增或变化。'};
    const snap=await takeSnapshot(bucket,records,'卖家精灵自动同步 · '+day);
    if (await bucket.put(mainKey,JSON.stringify(snap),{onlyIf:{etagMatches:etag}}))
      return {changed:true,summary:'新增 '+added+' 个词，更新 '+updated+' 个词。'};
  }
  problem(409,'其他设备正在更新词库，本次未覆盖数据。');
}
