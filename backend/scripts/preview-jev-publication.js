'use strict';
const { readFile } = require('node:fs/promises');
const { parseArgs } = require('node:util');
const { classifyEvent, planEvent } = require('../jev-publication-plan');

async function preview(argv, { env = process.env, read = readFile, emit = console.log, classify = classifyEvent } = {}) {
  const { values } = parseArgs({ args: argv, options: {
    input: {type:'string'}, limit: {type:'string'}, id: {type:'string', multiple:true}, published: {type:'string'}
  } });
  if (!/^\d+$/.test(values.limit || '') || Number(values.limit) < 1 || Number(values.limit) > 50 || !values.input) {
    throw new Error('Uso: --input <snapshot> --limit <1–50> [--id <id> ...] [--published <JSON array di ID>]');
  }
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY non configurata');
  const published = values.published ? JSON.parse(await read(values.published, 'utf8')) : null;
  if (published !== null && (!Array.isArray(published) || published.some(x => typeof x !== 'string'))) {
    throw new Error('--published richiede un array JSON di ID');
  }
  const current = new Set(published || []);
  const snapshot = JSON.parse(await read(values.input, 'utf8'));
  if (!Array.isArray(snapshot.excursions)) throw new Error('Il file deve contenere un array excursions');
  const selectedIds = new Set(values.id || []);
  let count = 0;
  let failed = false;
  const visited = new Set();
  for (const event of snapshot.excursions) {
    if (count >= Number(values.limit)) break;
    if (typeof event?.id !== 'string' || !event.id || visited.has(event.id)
        || (selectedIds.size && !selectedIds.has(event.id))) continue;
    visited.add(event.id);
    count++;
    let result, failure;
    try { result = await classify(event, {apiKey}); }
    catch (err) {
      failure = /^OpenRouter HTTP (\d{3})$/.exec(err?.message || '')?.[1] || 'request_failed';
      failed = true;
    }
    const plan = planEvent(event, result, current.has(event.id));
    if (published === null) plan.catalogAction = 'stato_attuale_non_noto';
    emit(JSON.stringify({...plan, ...(failure ? {failure} : {})}));
    if (['401','402','403','429'].includes(failure)) break;
  }
  if (!count) throw new Error('Nessuna scheda corrispondente');
  if (failed) throw new Error('Anteprima incompleta: uno o più errori OpenRouter');
}
if (require.main === module) preview(process.argv.slice(2)).catch(err => {
  console.error(err.message); process.exitCode = 1;
});
module.exports = { preview };
