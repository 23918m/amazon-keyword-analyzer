/* SellerSprite research metrics belong in the Listing library, never in ad totals. */
const SellerSprite = (() => {
  const A = typeof module==='undefined' ? KeywordAnalysis : require('./analysis.js');
  const header = value => A.normalize(value).replace(/[\s()_#.-]/g,'');
  const aliases = {
    query:['关键词','流量词','搜索词','关键词（站点原文）','keyword','keywords','search term','search query','traffic keyword'],
    meaning:['关键词中文翻译','关键词翻译','流量词翻译','搜索词翻译','中文翻译','中文释义','翻译','keyword translation','translation','translated keyword'],
    volume:['月搜索量','近30天搜索量','月搜索量（近30天）','monthly searches','monthly search volume','search volume (monthly)','search volume (30 days)','搜索量','search volume'],
    abaRank:['ABA周排名','ABA周搜索排名','ABA周搜索量排名','ABA周搜索频率排名','周搜索量排名','ABA weekly rank',
      'weekly ABA rank','ABA rank (weekly)','ABA weekly ranking','weekly search volume rank','weekly search frequency rank',
      'ABA排名','ABA rank','ABA search frequency rank','search frequency rank'],
    product:['产品分组','产品组','product group']
  };

  function columns(row) {
    const names = row.map(header);
    const result = {};
    for (const [field,labels] of Object.entries(aliases)) {
      result[field] = labels.map(label=>names.indexOf(header(label))).find(i=>i>=0) ?? -1;
    }
    return result;
  }

  const missing = /^(?:|[-–—]+|#?n\/a)$/i;
  function metric(value,label,line) {
    const text = A.normalize(value);
    if (missing.test(text)) return null;
    const match = /^#?\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)\s*([km万]?)$/.exec(text);
    if (match) {
      const unit = {k:'e3',m:'e6',万:'e4'}[match[2]] || '';
      const n = Number(match[1].replace(/,/g,'') + unit);
      if (Number.isSafeInteger(n)) return n;
    }
    throw Error('第 '+line+' 行的'+label+'无法读取，请检查数值。');
  }

  function parse(matrix,product) {
    const headers = matrix.slice(0,30).map(row=>columns(row || []));
    const start = headers.findIndex(c=>c.query>=0 && (c.volume>=0 || c.abaRank>=0));
    if (start<0) throw Error('请选择含「关键词」和「月搜索量」或「ABA 周排名」的卖家精灵工作表。');
    const c = headers[start];
    const labels = new Set([product?.name,...(product?.labels || [])].map(header));
    const rows = [];
    let skipped = 0;
    for (let i=start+1;i<matrix.length;i++) {
      const row = matrix[i] || [], query = String(row[c.query] ?? '').trim();
      if (!query || /^(总计|合计|grand total|total)$/i.test(query)) continue;
      if (product && c.product>=0 && !labels.has(header(row[c.product]))) {
        skipped++;
        continue;
      }
      const meaning = String(row[c.meaning] ?? '').trim();
      rows.push({
        query, meaning:missing.test(meaning) ? '' : meaning,
        volume:metric(row[c.volume],'月搜索量',i+1),
        abaRank:metric(row[c.abaRank],'ABA 周排名',i+1) || null
      });
    }
    if (!rows.length && skipped) throw Error('文件中找不到「'+product.name+'」的数据，请核对产品分组。');
    if (!rows.length) throw Error('没有可导入的卖家精灵关键词。');
    return {rows,skipped};
  }

  function merge(existingRows,incomingRows,fromApi=false) {
    // One update per term. Repeated estimates are observations, not additive counts.
    const updates = new Map();
    for (const row of incomingRows) {
      const key = A.normalize(row.query);
      if (!key) continue;
      if (!updates.has(key)) updates.set(key,{query:row.query.trim(),patch:{}});
      const {patch} = updates.get(key);
      if (row.meaning?.trim()) patch.meaning = row.meaning.trim();
      // Position, ASIN and collection time form a single snapshot. Do not carry
      // the previous product's paid rank forward when only organic is available.
      if (row.rankAsin && row.rankDate) {
        Object.assign(patch,{rankAsin:row.rankAsin,rankDate:row.rankDate});
        for (const field of ['organic','paid','organicTime','paidTime'])
          patch[field]=row[field] ?? null;
      }
      for (const field of ['volume','abaRank']) {
        if (Number.isFinite(row[field])) patch[field] = row[field];
      }
    }
    // Preserve duplicate source rows. The last non-empty value wins in KeywordAnalysis.build.
    existingRows.forEach((row,index)=>{
      const update = updates.get(A.normalize(row.query));
      if (!update) return;
      update.index = index;
      if (row.meaning?.trim() && !row.sellerTranslation) delete update.patch.meaning;
      if (row.rankAsin) update.ranks=row;
      for (const field of ['volume','abaRank']) {
        if (row[field]!=null) update[field] = row[field];
      }
    });
    const rows = existingRows.slice();
    let added = 0, updated = 0;
    for (const {query,index,patch,volume,abaRank,ranks} of updates.values()) {
      if (patch.meaning && fromApi) patch.sellerTranslation=true;
      const changedRank = patch.rankAsin && ['rankAsin','rankDate','organic','paid','organicTime','paidTime']
        .some(field=>patch[field]!==ranks?.[field]);
      if (index==null) {
        rows.push({query,...patch});
        added++;
      } else if (changedRank || (patch.meaning && patch.meaning!==rows[index].meaning) || (patch.volume!=null && patch.volume!==volume) || (patch.abaRank!=null && patch.abaRank!==abaRank)) {
        rows[index] = {...rows[index],...patch};
        updated++;
      }
    }
    return {rows,added,updated};
  }
  return {parse,merge};
})();
if (typeof module!=='undefined') module.exports=SellerSprite;
