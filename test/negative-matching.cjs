const assert = require('node:assert/strict');
const N = require('../negative-matching.js');
assert.ok(N.matches(' OUTdoor  power strip ', 'outdoor power strip', 'exact'));
assert.ok(!N.matches('outdoor power strip 6 outlet', 'outdoor power strip', 'exact'));
assert.ok(N.matches('black flat-plug power strip', 'flat plug', 'phrase'));
assert.ok(!N.matches('flat black plug', 'flat plug', 'phrase'));
assert.ok(!N.matches('plug flat', 'flat plug', 'phrase'));
assert.ok(!N.matches('powered strip', 'red', 'phrase'));
assert.ok(!N.matches('15 amp power strip', '5 amp', 'phrase'));
assert.ok(N.matches('白色户外插线板', '户外', 'phrase'));
assert.ok(!N.matches('4 outlet', '!!!', 'phrase'));
assert.equal(N.key('flat-plug','phrase'),N.key('FLAT plug','phrase'));
assert.notEqual(N.key('flat plug','phrase'),N.key('flat plug','exact'));
const rows=[
  {query:'outdoor power strip', clicks:20, orders:1, spend:8},
  {query:'white outdoor outdoor power strip', clicks:30, orders:1, spend:12},
  {query:'indoor power strip', clicks:50, orders:18, spend:25}
];
assert.equal(N.totals(rows).cvr,20);
const candidates=N.candidates(rows,40);
assert.deepEqual(candidates,[{term:'outdoor',count:2,clicks:50,orders:2,spend:20,cvr:4}]);
assert.equal(N.candidates(rows,51).length,0);
assert.equal(N.candidates([...rows,{query:'portable',orders:null,clicks:0}],10).length,0);
assert.equal(N.totals([]).cvr,null);
assert.equal(N.totals([{orders:1,clicks:0}]).cvr,null);
console.log('Passed negative matching and attribute conversion checks.');
