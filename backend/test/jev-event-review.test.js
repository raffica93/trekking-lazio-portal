const test = require('node:test');
const assert = require('node:assert/strict');
const { DECISIONS_URL, MODEL, QUESTIONS, interpret, reviewEvent } = require('../jev-event-review');
const { runReview } = require('../scripts/review-events');

const makeAnswer = (criteria, winner, probability) => ({
  type: 'choice',
  choice: winner,
  probabilities: Object.fromEntries(Object.keys(criteria).map((key, _, options) => [
    key, key === winner ? probability : (1 - probability) / (options.length - 1)
  ]))
});
const makePayload = (winner, probability, category, categoryProbability = 0.96) => ({ answers: {
  pertinenza: makeAnswer(QUESTIONS.pertinenza.criteria, winner, probability),
  categoria: makeAnswer(QUESTIONS.categoria.criteria, category, categoryProbability)
}});

test('rejects only a high-probability non-event and reviews uncertain results', () => {
  assert.equal(interpret(makePayload('escludi', 0.96, 'non_uscita')).recommendation, 'escludi');
  assert.equal(interpret(makePayload('escludi', 0.94, 'non_uscita')).recommendation, 'rivedi');
  assert.equal(interpret(makePayload('includi', 0.92, 'escursione')).recommendation, 'includi');
  assert.equal(interpret(makePayload('includi', 0.92, 'incerta')).recommendation, 'rivedi');
  assert.equal(interpret(makePayload('includi', 0.92, 'escursione', 0.51)).recommendation, 'rivedi');
  const malformed = makePayload('escludi', 0.99, 'non_uscita');
  delete malformed.answers.pertinenza.probabilities.rivedi;
  assert.equal(interpret(malformed).recommendation, 'rivedi');
});

test('sends two typed questions, no description or secrets in the body', async () => {
  const result = await reviewEvent({ title: 'Riunione organizzativa', description: 'private contact', location: 'sede' }, {
    apiKey: 'fixture-key',
    fetchImpl: async (url, opts) => {
      assert.equal(url, DECISIONS_URL);
      assert.equal(opts.headers.Authorization, 'Bearer fixture-key');
      const body = JSON.parse(opts.body);
      assert.equal(body.model, MODEL);
      assert.deepEqual(Object.keys(body.questions), ['pertinenza', 'categoria']);
      assert.deepEqual(Object.keys(body.state), ['title', 'category', 'location', 'date']);
      assert.doesNotMatch(opts.body, /fixture-key|private contact/);
      return { ok: true, json: async () => makePayload('escludi', 0.98, 'non_uscita') };
    }
  });
  assert.equal(result.recommendation, 'escludi');
});

test('manual report bounds requests and stops on quota or auth failures', async () => {
  const encoded = JSON.stringify({ excursions: [{ id: 'a', title: 'Monte Viglio' }, { id: 'b', title: 'Assemblea' }] });
  const emitted = [];
  let calls = 0;
  const opts = {
    env: { OPENROUTER_API_KEY: 'fixture-key' },
    readFile: async () => encoded,
    emit: (line) => emitted.push(JSON.parse(line)),
    review: async () => { calls++; throw new Error('OpenRouter HTTP 429'); }
  };
  await assert.rejects(runReview([], opts), /--limit/);
  assert.equal(calls, 0);
  await assert.rejects(runReview(['--limit', '2'], opts), /429/);
  assert.equal(calls, 1);
  assert.equal(emitted[0].recommendation, 'rivedi');
  assert.equal(emitted[0].reason, 'openrouter_http_429');
});
