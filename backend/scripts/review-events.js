const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { MODEL, reviewEvent } = require('../jev-event-review');

const DEFAULT_INPUT = path.join(__dirname, '../data/excursions.json');

async function runReview(argv, { env = process.env, readFile = fs.readFile, review = reviewEvent, emit = console.log } = {}) {
  const { values } = parseArgs({ args: argv, options: {
    input: { type: 'string' },
    limit: { type: 'string' },
    id: { type: 'string', multiple: true },
    help: { type: 'boolean' }
  } });
  if (values.help) {
    emit('npm run review:events -- [--input percorso] [--id ID ...] --limit N (1–50, sola lettura)');
    return;
  }
  const limit = Number(values.limit);
  if (!/^\d+$/.test(values.limit || '') || limit < 1 || limit > 50) {
    throw new Error('Indica --limit da 1 a 50 per limitare le chiamate');
  }
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new Error('OPENROUTER_API_KEY non configurata');

  const payload = JSON.parse(await readFile(values.input || DEFAULT_INPUT, 'utf8'));
  if (!Array.isArray(payload.excursions)) throw new Error('Atteso un array excursions nel JSON');
  const ids = new Set(values.id || []);
  const events = payload.excursions.filter((event) => event && (!ids.size || ids.has(event.id))).slice(0, limit);
  if (!events.length) throw new Error('Nessuna voce corrispondente');
  for (const event of events) {
    let result;
    try {
      result = await review(event, { apiKey: key });
    } catch (error) {
      // Do not surface arbitrary provider error content, headers, or credentials.
      const status = /^OpenRouter HTTP (\d{3})$/.exec(error?.message || '')?.[1];
      result = { recommendation: 'rivedi', category: null, reason: status ? `openrouter_http_${status}` : 'chiamata_fallita' };
      if (['401', '402', '403', '429'].includes(status)) {
        emit(JSON.stringify({ id: event.id, title: event.title, model: MODEL, ...result }));
        throw new Error(`Prova interrotta: OpenRouter HTTP ${status}`);
      }
    }
    emit(JSON.stringify({ id: event.id, title: event.title, model: MODEL, ...result }));
  }
}

if (require.main === module) {
  runReview(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { runReview };
