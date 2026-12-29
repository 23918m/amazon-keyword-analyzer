/* All analysis runs in the browser. null represents an unreported value. */
const KeywordAnalysis = (() => {
  const aliases = {
    query: ['customer search term','客户搜索词','顾客搜索词','用户搜索词','买家搜索词','消费者搜索词','搜索词','search term','search query','关键词（站点原文）','关键词','keyword','keywords'],
    target: ['keyword text','投放关键词','广告关键词','关键词文本','关键词原文','targeting','投放','投放目标','keyword','关键词'],
    matchType: ['match type','匹配类型','匹配方式','关键词匹配类型','广告匹配类型'],
    clicks: ['clicks','点击量','点击次数','点击'],
    impressions: ['impressions','展示','展示量','展示次数','曝光量','曝光'],
    spend: ['spend','cost','花费','广告花费','支出'],
    orders: ['orders','广告订单','订单数','订单量','订单'],
    sales: ['sales','广告销售额','销售额'],
    volume: ['搜索量','月搜索量','search volume','monthly search volume','search query volume'],
    abaRank: ['ABA 周排名','ABA weekly rank'],
    organic: ['自然排名'], paid: ['广告排名'], rankAsin: ['排名 ASIN'], rankDate: ['排名提取日期'],
    place: ['Listing 建议位置','listing位置','listing placement','建议位置'],
    category: ['关键词分类','词类','category'], priority: ['优先级','priority'],
    meaning: ['中文释义','中文翻译','释义','translation'], relevance: ['相关性','relevance'],
    product: ['产品分组','产品组','product group'],
    currency: ['currency','currency code','货币','币种']
  };
  const numbers = ['clicks','impressions','spend','orders','sales','volume'];
  const additive = ['clicks','impressions','spend','orders','sales'];
  const normalize = v => String(v ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
  const header = v => normalize(v).replace(/[\s（）()_\-#]/g,'');
  function delimited(text) {
    const source = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const first = source.split('\n').find(line => line.trim()) || '';
    const sep = ['\t',',',';'].sort((a,b) => first.split(b).length-first.split(a).length)[0];
    const out = []; let row = [], cell = '', quoted = false;
    for (let i=0;i<source.length;i++) {
      const c=source[i];
      if(c==='"') {
        if(quoted && source[i+1]==='"') { cell+='"'; i++; }
        else if(quoted || !cell) quoted=!quoted;
        else cell+=c;
      } else if(!quoted && c===sep) {row.push(cell);cell='';}
      else if(!quoted && c==='\n') {row.push(cell);out.push(row);row=[];cell='';}
      else cell+=c;
    }
    if(quoted) throw Error('引号未闭合，请检查文件格式。');
    row.push(cell); out.push(row); return out;
  }
  function parseNumber(v, field, line) {
    if(v==null || /^\s*(?:|[-–—]|N\/A)\s*$/i.test(String(v))) return null;
    const s=String(v).trim().replace(/^(?:USD|GBP|EUR|CAD|CNY|JPY|AUD|[$£€¥￥])\s*/i,'');
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s)) throw Error('第 '+line+' 行的 '+field+' 数值无法读取。小数使用小数点。');
    const n=Number(s.replace(/,/g,''));
    if(!Number.isFinite(n)) throw Error('第 '+line+' 行的数值超出范围。');
    return n;
  }
  function columnMap(row) {
    const names=row.map(header), result={};
    for(const [key, namesForKey] of Object.entries(aliases)) {
      result[key]=namesForKey.map(name=>names.indexOf(header(name))).find(i=>i>=0) ?? -1;
    }
    // Choose a single reporting window for attributed orders and sales.
    for(const days of [7,14,30,1]) {
      const windowNames = names.map(n=>n.startsWith(days+'day') || n.startsWith(days+'天') ? n : '');
      const orders=windowNames.findIndex(n=>/(?:totalorders|^\d+dayorders|总订单|订单量|订单数)/.test(n));
      const sales=windowNames.findIndex(n=>/(?:totalsales|^\d+daysales|总销售额|天销售额)/.test(n));
      if(orders>=0 || sales>=0) {
        if(result.orders<0) result.orders=orders;
        if(result.sales<0) result.sales=sales;
        break;
      }
    }
    if(result.spend<0) result.spend=names.findIndex(n=>/^(spend|cost|花费|广告花费)(usd|eur|gbp|cad|aud|jpy|cny)$/.test(n));
    return result;
  }
  function importRows(matrix, kind, product) {
    const start=matrix.slice(0,30).findIndex(row=>row && columnMap(row).query>=0);
    if(start<0) throw Error('找不到关键词列，请选择含“关键词”或“Customer Search Term”的工作表。');
    const columns=columnMap(matrix[start]);
    if(kind==='ads' && !additive.some(k=>columns[k]>=0)) throw Error('广告报告至少需要点击、展示、花费、订单或销售额中的一列。');
    const labels = new Set([product?.name, ...(product?.labels || [])].map(header));
    const grouped = Boolean(product) && columns.product >= 0;
    let skipped = 0;
    const rows=[], currencies=new Set();
    for(let i=start+1;i<matrix.length;i++) {
      const cells=matrix[i] || [], query=String(cells[columns.query]??'').trim();
      if(!query || /^(总计|合计|grand total|total)$/i.test(query)) continue;
      if (grouped && !labels.has(header(cells[columns.product]))) {
        skipped++;
        continue;
      }
      const rec={query};
      if (kind==='ads' && columns.meaning>=0) rec.meaning=String(cells[columns.meaning]??'').trim();
      if (kind==='ads' && columns.matchType>=0) {
        rec.matchType=String(cells[columns.matchType]??'').trim();
        if (columns.target>=0 && columns.target!==columns.query) {
          rec.target=String(cells[columns.target]??'').trim();
        }
      }
      if (kind==='library' && columns.abaRank>=0) rec.abaRank=parseNumber(cells[columns.abaRank],'ABA 周排名',i+1) || null;
      if (kind==='library' && columns.rankAsin>=0 && cells[columns.rankAsin]) {
        rec.rankAsin=String(cells[columns.rankAsin]).trim().toUpperCase();
        rec.rankDate=String(cells[columns.rankDate]??'').trim();
        if (!/^[A-Z0-9]{10}$/.test(rec.rankAsin)) throw Error('第 '+(i+1)+' 行的排名 ASIN 无效。');
        for (const field of ['organic','paid']) rec[field]=parseNumber(cells[columns[field]],field,i+1) || null;
      }
      const currency=String(cells[columns.currency]??'').trim().toUpperCase();
      if(currency) currencies.add(currency);
      for(const key of kind==='ads' ? additive : ['volume','place','category','meaning','priority','relevance']) {
        const val=cells[columns[key]];
        rec[key]=numbers.includes(key) ? parseNumber(val,key,i+1) : String(val??'').trim();
      }
      rows.push(rec);
    }
    if(currencies.size>1) throw Error('报告含多种币种，请按币种拆分后分别分析。');
    if (!rows.length && skipped) throw Error('文件中找不到「'+product.name+'」的数据，请核对产品分组或切换产品。');
    if(!rows.length) throw Error('所选表只有表头。请填写关键词或选择有数据的工作表。');
    return {rows,skipped,currency:[...currencies][0]||''};
  }
  function build(library,ads) {
    const groups=new Map();
    function entry(row) {
      const key=normalize(row.query);
      if(!groups.has(key)) groups.set(key,{query:row.query});
      return groups.get(key);
    }
    for(const rec of library) {
      const x=entry(rec);
      if (rec.rankAsin) {
        for (const field of ['organic','paid','organicTime','paidTime']) delete x[field];
      }
      for(const k of ['meaning','category','priority','volume','abaRank','organic','paid','rankAsin','rankDate','organicTime','paidTime','place','relevance']) if(rec[k]!=null && rec[k]!=='') x[k]=rec[k];
    }
    for(const rec of ads) {
      const x=entry(rec);
      if (!x.meaning && rec.meaning) x.meaning=rec.meaning;
      for(const k of additive) {
        if(rec[k]==null || x[k]===null) x[k]=null;
        else x[k]=(x[k]??0)+rec[k];
      }
    }
    return [...groups.values()];
  }
  function total(rows,key) {
    return rows.length && rows.every(r=>Number.isFinite(r[key])) ? rows.reduce((n,r)=>n+r[key],0) : null;
  }
  function ratio(a,b) { return Number.isFinite(a)&&b>0 ? a/b*100 : null; }
  function reportTotals(rows) {
    const sums = {};
    for (const field of additive) sums[field] = rows.length ? total(rows,field) : 0;
    return {
      ...sums,
      count:rows.length,
      ctr:ratio(sums.clicks,sums.impressions),
      cvr:ratio(sums.orders,sums.clicks),
      acos:ratio(sums.spend,sums.sales)
    };
  }
  // Keep the targeting dimension until the match type has been selected.
  function phraseTargets(ads) {
    const targets = new Map();
    for (const row of ads) {
      if (!/^(?:phrase(?:match)?|(?:词组|短语)(?:匹配)?)$/.test(header(row.matchType))) continue;
      const term = normalize(row.target);
      if (!term || term==='-' || term==='—') continue;
      if (!targets.has(term)) targets.set(term, []);
      targets.get(term).push(row);
    }
    return Array.from(targets, ([term, rows])=>({term, rows:build([], rows)}));
  }
  function advice(r,target,min) {
    const acos=ratio(r.spend,r.sales);
    if(r.orders===0 && r.clicks>=min && r.spend>0) return '复核否定词';
    if(acos!=null && r.orders>0 && acos<=target) return '达标出单';
    if(acos!=null && acos>target) return '检查花费';
    return '继续观察';
  }
  function listingAdvice(row) {
    if (row.relevance==='低') return '复核相关性';
    if (row.place && row.place!=='待定') return '检查'+row.place+'覆盖';
    if (row.relevance==='高' && row.category==='核心品类') return '核对标题覆盖';
    if (row.relevance==='高' && /属性|功能|场景|用途/.test(row.category || '')) return '核对五点描述';
    if (row.orders>0) return '核对出单词与卖点';
    return '确认与产品的相关性';
  }
  return {delimited,importRows,build,total,ratio,reportTotals,phraseTargets,advice,normalize,listingAdvice};
})();
if(typeof module!=='undefined') module.exports=KeywordAnalysis;
