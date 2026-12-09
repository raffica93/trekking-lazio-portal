'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { QUESTIONS, classify, classifyEvent, planEvent } = require('../jev-publication-plan');
const { preview } = require('../scripts/preview-jev-publication');
const labels = {tipo:'uscita', disciplina:'speleologia', pubblico:'non_indicato', prenotazione:'non_indicata', tesseramento:'non_indicato', requisito_tecnico:'non_indicato'};
function response(overrides = {}, confidence = .99) {
  return { answers: Object.fromEntries(Object.entries(QUESTIONS).map(([name, q]) => {
    const keys = Object.keys(q.criteria);
    const [label, score] = overrides[name] || [labels[name], confidence];
    return [name, {choice:label, probabilities:Object.fromEntries(keys.map(k => [k, k === label ? score : (1-score)/(keys.length-1)]))}];
  })) };
}
test('supports secondary disciplines and does not infer a participation requirement', () => {
  const classification = classify(response());
  assert.equal(classification.route,'uscita');
  assert.equal(classification.disciplina,'speleologia');
  assert.equal(classification.tesseramento,'non_indicato');
  assert.equal(classify(response({prenotazione:['obbligatoria',.98]})).prenotazione,'obbligatoria');
});
test('distinguishes training, cancellation, and uncertain events', () => {
  assert.equal(classify(response({tipo:['formazione_allenamento',.96]})).route,'formazione');
  assert.equal(classify(response({tipo:['annullata',.95]})).route,'escludi');
  assert.equal(classify(response({tipo:['uscita',.59]})).route,'da_verificare');
  const bad = response({tipo:['non_uscita',.99]}); delete bad.answers.tesseramento;
  assert.equal(classify(bad).route,'da_verificare');
});
test('refuses to automatically hide a published event and leaves coordinates alone', () => {
  const event = Object.freeze({id:'anello',title:'Anello',lat:42,lng:12});
  assert.equal(planEvent(event, classify(response({tipo:['non_uscita',.99]})), true).catalogAction, 'rivedi_pubblicato');
  assert.equal(planEvent(event, null, true).catalogAction, 'mantieni');
  assert.equal(planEvent(event, classify(response())).catalogAction, 'candidato_pubblicazione');
  assert.equal(event.lat,42);
});
test('only sends the allowed public fields', async () => {
  await classifyEvent({title:'Grotta',description:'DO NOT SEND',contacts:'DO NOT SEND'}, {
    apiKey:'dummy-secret', fetchImpl:async (_url, init) => {
      assert.doesNotMatch(init.body,/DO NOT SEND|dummy-secret/);
      assert.equal(Object.keys(JSON.parse(init.body).questions).length,6);
      return {ok:true,json:async()=>response()};
    }
  });
});
test('preview caps calls, and leaves publication status unknown by default', async () => {
  let count=0; const lines=[];
  await preview(['--input','input.json','--limit','1'], {
    env:{OPENROUTER_API_KEY:'fake'},
    read:async()=>JSON.stringify({excursions:[{id:'a',title:'A'},{id:'b',title:'B'}]}),
    classify:async()=>{ count++; return classify(response()); },
    emit:l=>lines.push(JSON.parse(l))
  });
  assert.equal(count,1);
  assert.equal(lines[0].catalogAction,'stato_attuale_non_noto');
});
