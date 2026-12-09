const test = require('node:test');
const assert = require('node:assert/strict');
const { prepare, reviewHash } = require('../scripts/prepare-jev-publication');
const event = id => ({id, title:id, date:'2027-01-03', link:'https://example.com/', lat:41, lng:12});
const snapshot = ids => ({excursions: ids.map(event)});
test('DB and fallback share decisions for new events; preserve old data and locations', async () => {
  const result = await prepare({raw:snapshot(['old','legacy','draft','grotta','assemblea','dubbio']),previous:snapshot(['legacy','draft']),
    rows:new Map([['old',{status:'published',activity_type:'trekking'}],['draft',{status:'draft'}]]),
    classify:async e => ({route:{grotta:'uscita',assemblea:'escludi',dubbio:'da_verificare'}[e.id],disciplina:'speleologia'})});
  assert.deepEqual(result.importSnapshot.excursions.map(e=>e.id),['old','grotta']);
  assert.deepEqual(result.publicSnapshot.excursions.map(e=>e.id),['old','legacy','grotta']);
  const cave = result.publicSnapshot.excursions[2];
  assert.equal(cave.activityType,'jev:speleologia');
  assert.equal(cave.lat,41);
});
test('provider error aborts before any publish', async () => {
  await assert.rejects(prepare({raw:snapshot(['a']),previous:snapshot([]),rows:new Map(),
    classify:async()=>{throw new Error('quota');}}), /interrotti/);
});
test('unchanged decisions are reused and unreviewed new items never leak', async () => {
  const result = await prepare({raw:snapshot(['a','b','c']),previous:snapshot([]),rows:new Map(),
    cache:{a:{hash:reviewHash(event('a')),review:{route:'escludi'}}},limit:1,
    classify:async()=>({route:'uscita',disciplina:'bici'})});
  assert.equal(result.calls,1);
  assert.deepEqual(result.publicSnapshot.excursions.map(x=>x.id),['b']);
  assert.equal(result.report.find(x=>x.id==='c').route,'in_attesa');
});
