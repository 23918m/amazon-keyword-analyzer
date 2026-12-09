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
    /\b\d+(?:\.\d+)?[ -]?(?:foot|feet|ft|inch(?:es)?|meters?|metres?|amps?|a|joules?|j|watts?|w|volts?|v|outlets?|ports?)\b/gu,
    /\b(?:usb[ -]?(?:type[ -]?)?[ac]|usb|flat plug|right angle|heavy[ -]duty|individual(?:ly)? switch(?:ed|es)?|wall mount(?:ed|able)?|double row|dual row|wide spaced|surge protection|surge protector)\b/gu,
    /\b(?:white|black|pink|gray|grey|blue|red|outdoor|indoor|waterproof|retractable|rotating|wireless|portable|travel|desktop|garage|workshop|appliance|industrial|metal)\b/gu
  ];
  function attributes(query) {
    const text = normalize(query).replace(/[‐‑‒–—]/gu, '-');
    const found = new Map();
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const attr = match[0];
        found.set(phraseKey(attr), attr);
      }
    }
    return [...found.values()];
  }
  function candidates(rows, minClicks) {
    const baseline = totals(rows).cvr;
    if (baseline == null || baseline <= 0) return [];
    const recognized = new Map();
    for (const row of rows) {
      for (const term of attributes(row.query)) recognized.set(phraseKey(term), term);
    }
    // Index recognized phrases by their first token. Count a term once per query,
    // even when it occurs twice or within another recognized attribute.
    const byFirst = new Map();
    for (const [id, term] of recognized) {
      const parts = id.split(' '), first = parts[0];
      if (!byFirst.has(first)) byFirst.set(first, []);
      byFirst.get(first).push({id, term, parts, rows: []});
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
        const stats = totals(c.rows);
        if (stats.clicks >= minClicks && stats.cvr != null && stats.cvr < baseline) {
          result.push({term:c.term, count:c.rows.length, ...stats});
        }
      }
    }
    return result.sort((a,b) => a.cvr-b.cvr || b.clicks-a.clicks);
  }
  return {tokens,key,matches,totals,attributes,candidates};
})();
if (typeof module !== 'undefined') module.exports = NegativeMatching;
