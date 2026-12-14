// Preview literal matches in imported reports. Ad serving may include close variants.
const NegativeMatching = (() => {
  const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
  const tokens = value => normalize(value).match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|\d+(?:\.\d+)+|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}])+/gu) || [];
  const phraseKey = value => tokens(value).join(' ');
  function key(term, type) {
    return type + ':' + (type === 'exact' ? normalize(term) : phraseKey(term));
  }
  function matches(query, term, type) {
    if (!term || !query) return false;
    if (type === 'exact') return normalize(query) === normalize(term);
    const phrase = phraseKey(term);
    return Boolean(phrase) && (' ' + phraseKey(query) + ' ').includes(' ' + phrase + ' ');
  }
  function totals(rows) {
    function sum(field) {
      if (!rows.length || rows.some(row => !Number.isFinite(row[field]))) return null;
      return rows.reduce((total, row) => total + row[field], 0);
    }
    const clicks = sum('clicks'), orders = sum('orders');
    return {clicks, orders, spend: sum('spend'), cvr: clicks > 0 && orders !== null ? orders * 100 / clicks : null};
  }
  // Recognize common power-strip attributes without inferring whether a product has them.
  const patterns = [
    ['电气规格', /\b\d+(?:\.\d+)?[ -]?(?:amps?|a|joules?|j|watts?|w|volts?|v)\b/gu],
    ['尺寸与线长', /\b\d+(?:\.\d+)?[ -]?(?:foot|feet|ft|inch(?:es)?|meters?|metres?)\b/gu],
    ['插位与接口', /\b(?:\d+[ -]?(?:outlets?|ports?)|usb[ -]?(?:type[ -]?)?[ac]|usb|square outlets?|double row|dual row|wide spaced|flat plug|right angle)\b/gu],
    ['功能与结构', /\b(?:heavy[ -]duty|individual(?:ly)? switch(?:ed|es)?|switched|wall mount(?:ed|able)?|surge protection|surge protectors?|waterproof|retractable|rotating|wireless|portable)\b/gu],
    ['材质与颜色', /\b(?:metal|aluminum|aluminium|steel|plastic|white|black|pink|gray|grey|blue|red)\b/gu],
    ['使用场景', /\b(?:outdoor|indoor|travel|desktop|garage|workshop|appliance|industrial)\b/gu]
  ];
  function recognize(query, found) {
    const text = normalize(query).replace(/[‐‑‒–—]/gu, '-');
    for (const [category, pattern] of patterns) {
      for (const match of text.matchAll(pattern)) {
        const term = match[0], id = phraseKey(term);
        if (!found.has(id)) found.set(id, {term, category});
      }
    }
  }
  function attributes(query) {
    const found = new Map();
    recognize(query, found);
    return [...found.values()].map(attribute => attribute.term);
  }
  function searchPhrases(rows) {
    const groups = new Map();
    for (const row of rows) {
      if (normalize(row.query).startsWith('b0')) continue;
      const parts = tokens(row.query);
      const seen = new Set();
      for (let start=0; start<parts.length; start++) {
        for (let length=1; length<=4 && start+length<=parts.length; length++) {
          const term = parts.slice(start,start+length).join(' ');
          if (seen.has(term)) continue;
          seen.add(term);
          if (!groups.has(term)) groups.set(term,{term,length,rows:[]});
          groups.get(term).rows.push(row);
        }
      }
    }
    return [...groups.values()];
  }
  function attributeGroups(rows, customTerms = []) {
    const recognized = new Map();
    for (const row of rows) recognize(row.query, recognized);
    for (const term of customTerms) {
      const id = phraseKey(term);
      if (id && !recognized.has(id)) recognized.set(id, {term, category:'自定义'});
    }
    // Index recognized phrases by their first token. Count a term once per query,
    // even when it occurs twice or within another recognized attribute.
    const byFirst = new Map();
    for (const [id, attribute] of recognized) {
      const parts = id.split(' '), first = parts[0];
      if (!byFirst.has(first)) byFirst.set(first, []);
      byFirst.get(first).push({id, ...attribute, parts, rows: []});
    }
    for (const row of rows) {
      const parts = tokens(row.query), seen = new Set();
      parts.forEach((word, index) => {
        for (const candidate of byFirst.get(word) || []) {
          if (!seen.has(candidate.id) && candidate.parts.every((part, i) => parts[index+i] === part)) {
            seen.add(candidate.id);
            candidate.rows.push(row);
          }
        }
      });
    }
    const result = [];
    for (const bucket of byFirst.values()) {
      for (const c of bucket) {
        result.push({term:c.term, category:c.category, count:c.rows.length, rows:c.rows, ...totals(c.rows)});
      }
    }
    return result;
  }
  function candidates(rows, minClicks, customTerms = []) {
    const baseline = totals(rows).cvr;
    if (baseline == null || baseline <= 0) return [];
    return attributeGroups(rows, customTerms)
      .filter(group => group.clicks >= minClicks && group.cvr != null && group.cvr < baseline)
      .map(({term,count,clicks,orders,spend,cvr}) => ({term,count,clicks,orders,spend,cvr}))
      .sort((a,b) => a.cvr-b.cvr || b.clicks-a.clicks);
  }
  return {tokens,key,matches,totals,attributes,attributeGroups,searchPhrases,candidates};
})();
if (typeof module !== 'undefined') module.exports = NegativeMatching;
