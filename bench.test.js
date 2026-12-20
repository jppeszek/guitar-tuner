// Slower: simulated playing in many situations. Run with: node --test
const test = require('node:test'), assert = require('node:assert');
const { score, SCENARIOS } = require('./bench.js');
for (const [name, sc] of Object.entries(SCENARIOS)) test('string recognition: ' + name, () => {
  const s = score(sc), info = JSON.stringify(s);
  assert.ok(s.found >= 0.97, info); assert.ok(s.wrong <= 0.04, info); assert.equal(s.ghosts, 0, info); assert.ok(s.err95 < (name.startsWith('bass') ? 3.5 : 2), info); // a cent is a smaller step on low notes
});
