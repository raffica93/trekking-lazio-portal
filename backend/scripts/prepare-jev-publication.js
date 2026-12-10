'use strict';

const { readFile, writeFile } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');
const { MODEL, FreeModelDeferred, evidenceFor, decideWithoutModel, makeFreeDecider } = require('../cai-decider-free');
const { existingPlaces } = require('./import-supabase');

const POLICY = 'cai-decider-publication-v2';
const MAX_CALLS = 30;
const routes = new Set(['uscita','formazione','escludi','da_verificare']);
function reviewHash(event) {
  return createHash('sha256').update(JSON.stringify([
    POLICY, MODEL, event.title, event.category, event.location, event.date, evidenceFor(event).excerpt
  ])).digest('hex');
}
function activityForCatalog(discipline) {
  return discipline ? 'jev:' + discipline : undefined;
}
function safeReview(review) {
  if (!routes.has(review?.route)) throw new Error('Risposta Jev non valida');
  const { route, disciplina, pubblico, prenotazione, tesseramento, requisitoTecnico } = review;
  return { route, disciplina, pubblico, prenotazione, tesseramento, requisitoTecnico };
}
function canImport(event) {
  if (typeof event.id !== 'string' || !event.id.trim() || !event.title?.trim?.()
      || !/^\d{4}-\d{2}-\d{2}$/.test(event.date || '')) return false;
  try {
    const link = new URL(event.link);
    return ['https:','http:'].includes(link.protocol) && !link.username && !link.password;
  } catch { return false; }
}
async function prepare({ raw, previous, rows, cache = {}, classify, classifyLocal = () => null, allowUnknownDiscipline = false, limit = MAX_CALLS }) {
  if (!Array.isArray(raw?.excursions) || !Array.isArray(previous?.excursions)
      || !Number.isInteger(limit) || limit < 1 || limit > MAX_CALLS) throw new Error('Input Jev non valido');
  const fallback = new Map(previous.excursions.map(e => [e.id, e]));
  const next = Object.create(null);
  const output = [];
  const visible = [];
  const report = [];
  const visited = new Set();
  let calls = 0;
  let error = false;
  let deferred = false;
  for (const event of raw.excursions) {
    if (!canImport(event) || visited.has(event.id)) continue;
    visited.add(event.id);
    const row = rows.get(event.id);
    const previousEvent = fallback.get(event.id);
    if (row || previousEvent) {
      // A stale fallback copy cannot re-publish an editorial draft.
      if (row && row.status !== 'published') continue;
      const activityType = row?.activity_type ?? previousEvent?.activityType ?? event.activityType;
      const reviewed = previousEvent?.jevReview;
      const preserved = { ...event, activityType, ...(reviewed ? { jevReview: reviewed } : {}) };
      // Fallback-only legacy items stay visible without inserting them into Supabase.
      if (row) output.push(preserved);
      visible.push(preserved);
      continue;
    }
    const hash = reviewHash(event);
    const known = Object.hasOwn(cache, event.id) && cache[event.id]?.hash === hash ? cache[event.id] : null;
    let review = known?.review;
    if (!routes.has(review?.route)) {
      const local = classifyLocal(event);
      if (local) {
        review = safeReview(local);
      } else {
        if (error || deferred || calls >= limit) {
          report.push({id:event.id, route:'in_attesa'});
          continue;
        }
        calls++;
        try { review = safeReview(await classify(event)); }
        catch (err) {
          if (err instanceof FreeModelDeferred) {
            deferred = true;
            report.push({id:event.id, route:'in_attesa', motivo:err.message});
          } else {
            error = true;
            report.push({id:event.id, route:'errore_jev'});
          }
          continue;
        }
      }
    }
    next[event.id] = { hash, review };
    report.push({ id:event.id, ...review });
    if (review.route === 'uscita' && (review.disciplina || allowUnknownDiscipline)) {
      const confirmed = { ...event, activityType: activityForCatalog(review.disciplina ?? 'daclassificare'), jevReview: review };
      output.push(confirmed);
      visible.push(confirmed);
    }
  }
  // On provider errors, stop before DB import or publishing any partial snapshot.
  if (error) throw new Error('Jev non disponibile: import e pubblicazione interrotti');
  return { importSnapshot: {...raw, excursions:output}, publicSnapshot:{...raw,excursions:visible}, cache:next, report, calls };
}
async function main() {
  const [rawPath, priorPath, outDir, cachePath] = process.argv.slice(2);
  if (!rawPath || !priorPath || !outDir || !cachePath) throw new Error('Attesi snapshot grezzo, precedente, directory output e cache');
  const read = async file => JSON.parse(await readFile(file,'utf8'));
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    {auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
  const [raw, previous, cache] = await Promise.all([
    read(rawPath),read(priorPath),read(cachePath).catch(e => { if (e.code === 'ENOENT') return {}; throw e; })
  ]);
  if (!Array.isArray(raw.excursions)) throw new Error('Snapshot non valido');
  const ids = [...new Set(raw.excursions.filter(canImport).map(e => e.id))];
  const rows = await existingPlaces(supabase, ids);
  const result = await prepare({raw,previous,rows,cache,classify:makeFreeDecider({apiKey}),classifyLocal:decideWithoutModel,allowUnknownDiscipline:true});
  const save = (name,value) => writeFile(outDir+'/'+name,JSON.stringify(value,null,2)+'\n');
  await Promise.all([
    save('import.json',result.importSnapshot),save('public.json',result.publicSnapshot),
    save('review.json',result.report),save('cache.json',result.cache)
  ]);
  console.log('Richieste di classificazione Decider Free: '+result.calls+'; schede nel JSON pubblico: '+result.publicSnapshot.excursions.length);
}
if (require.main === module) main().catch(err => {
  console.error(err.message); process.exitCode = 1;
});
module.exports = { prepare, reviewHash };
