'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {DateTime}=require('luxon');
const {createClient}=require('@supabase/supabase-js');
const {SOURCES}=require('../sources');
const {scrapeSource}=require('../pipeline');
const {prepare}=require('./prepare-jev-publication');
const {toPlaceRow,existingPlaces}=require('./import-supabase');
const {decideWithoutModel,makeFreeDecider}=require('../cai-decider-free');

const ID='cai-ivrea-9212008';
const prefix=ID+'-';
const cachePath='data/jev-reviewed.json';
const sitePath='../frontend/public/excursions.json';
const rawPath='data/excursions.json';
const normalize=s=>(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const dedupKey=e=>e.date+'|'+normalize(e.title);
const load=async path=>JSON.parse(await fs.readFile(path,'utf8'));
const save=(path,data)=>fs.writeFile(path,JSON.stringify(data,null,2)+'\n');
function appendUnique(items,newItems) {
  const ids=new Set(items.map(x=>x.id));
  return [...items,...newItems.filter(x=>!ids.has(x.id)&&ids.add(x.id))];
}
async function run(){
 const source=SOURCES.find(s=>s.id===ID);
 assert(source,'CAI Ivrea source not configured');
 const now=DateTime.now().setZone('Europe/Rome');
 const cutoff=now.toISODate();
 const [site,cache,raw]=await Promise.all([load(sitePath),load(cachePath).catch(e=>{if(e.code==='ENOENT')return {};throw e;}),load(rawPath)]);
 assert(Array.isArray(site.excursions)&&Array.isArray(raw.excursions));
 const out=await scrapeSource(source,{deterministic:true,now,apiKey:null});
 assert(['ok','partial','no-upcoming'].includes(out.status),'Official iCal unavailable; leave site untouched');
 const fresh=out.excursions.filter(e=>(e.dateEnd||e.date)>=cutoff);
 assert(fresh.every(e=>e.id.startsWith(prefix)&&e.sourceId===ID),'Pilot returned a non-Ivrea row');
 const supabase=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const rows=await existingPlaces(supabase,fresh.map(e=>e.id));
 const {data:known,error:knownError}=await supabase.from('places').select('source_id,title,date').eq('cai_section_id',ID).gte('date',cutoff).limit(1000);
 if(knownError)throw knownError;
 const keys=new Set([...known,...site.excursions.filter(e=>e.id.startsWith(prefix))].map(dedupKey));
 const scoped=fresh.filter(e=>rows.has(e.id)||!keys.has(dedupKey(e)));
 const sliced=await prepare({raw:{excursions:scoped},previous:site,rows,cache,classifyLocal:decideWithoutModel,allowUnknownDiscipline:true,
  classify:makeFreeDecider({apiKey:process.env.OPENROUTER_API_KEY}),limit:20});
 const insert=sliced.importSnapshot.excursions.filter(e=>!rows.has(e.id));
 assert(insert.every(e=>e.id.startsWith(prefix)&&e.sourceId===ID));
 const results=insert.map(e=>toPlaceRow({...e,caiSectionId:ID,organizerRegion:source.region},'published'));
 if(results.length){
  const {error}=await supabase.from('places').insert(results);
  if(error)throw error;
  const after=await existingPlaces(supabase,results.map(x=>x.source_id));
  for(const entry of results){
   const row=after.get(entry.source_id);
   assert(row?.status==='published'&&row.activity_type===entry.activity_type,'Database verification failed');
  }
 }
 // Keep every previous event exactly as it was, including other sections' rows.
 const toAdd=sliced.publicSnapshot.excursions.filter(e=>!rows.has(e.id)||rows.get(e.id).activity_type?.startsWith('jev:'));
 const combined=appendUnique(site.excursions,toAdd);
 assert(combined.slice(site.excursions.length).every(e=>e.id.startsWith(prefix)));
 const freshRaw=new Map(fresh.map(e=>[e.id,e]));
 const rawIds=new Set(raw.excursions.map(e=>e.id));
 const rawList=[...raw.excursions.map(e=>freshRaw.get(e.id)??e),...fresh.filter(e=>!rawIds.has(e.id))];
 await Promise.all([
   save(sitePath,{...site,excursions:combined}),
   save(rawPath,{...raw,excursions:rawList}),
   save(cachePath,{...cache,...sliced.cache}),
   save(process.env.RUNNER_TEMP+'/ivrea-review.json',sliced.report)
 ]);
 console.log('IVREA_PILOT '+JSON.stringify({asOf:cutoff,fetched:out.excursions.length,upcoming:fresh.length,duplicates: fresh.length-scoped.length,
  inserted:insert.length,publicAdded:combined.length-site.excursions.length,previousRetained:site.excursions.length,
  reviews:sliced.report.filter(r=>['in_attesa','da_verificare'].includes(r.route)).length,modelAttempts:sliced.calls,
  newEvents:insert.map(({id,title,date,activityType})=>({id,title,date,activityType}))}));
}
run().catch(e=>{console.error('Pilot interrupted:',e.message);process.exitCode=1;});
