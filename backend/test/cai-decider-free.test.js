'use strict';
const t=require('node:test');
const a=require('node:assert/strict');
const {MODEL,FreeModelDeferred,decideWithoutModel,makeFreeDecider}=require('../cai-decider-free');
const {QUESTIONS}=require('../jev-publication-plan');
const {prepare,reviewHash}=require('../scripts/prepare-jev-publication');
const walking={id:'known',title:'Cammino lungo il corso del torrente Nozza',date:'2027-01-28',category:'E',distanceKm:8,description:'Escursione ad anello lungo il corso del torrente Nozza',link:'https://example.com/known',lat:42,lng:12};
const unknown={...walking,id:'unclear',title:'Escursione in ambiente innevato',category:'Ambiente Innevato',distanceKm:null,description:'Meta da Thures'};
const undecided={...walking,id:'review',title:'Grotta Cola',category:'Speleologia',distanceKm:null,description:'Il gruppo accompagna i soci in grotta'};
const training={...walking,id:'course',title:'Uscita pratica – Grotta',description:'Sessione pratica del corso di speleologia'};
const zero=()=>Response.json({data:[{id:MODEL,pricing:{prompt:'0',completion:'0',request:'0'}}]});
const response=(kind='uscita',discipline='non_indicata')=>Response.json({answers:Object.fromEntries(Object.entries(QUESTIONS).map(([name,q])=>{
  const labels=Object.keys(q.criteria);
  const label=name==='tipo'?kind:name==='disciplina'?discipline:labels.at(-1);
  return [name,{choice:label,probabilities:Object.fromEntries(labels.map(k=>[k,k===label?1:0]))}];
}))});
const prepStarter={previous:{excursions:[]},rows:new Map(),classifyLocal:decideWithoutModel,allowUnknownDiscipline:true};
t('local decisions do not need a secret or network; course and cancellation stay out',async()=>{
 const decide=makeFreeDecider({fetchImpl:()=>a.fail('unexpected fetch')});
 a.equal((await decide(walking)).disciplina,'trekking');
 a.equal((await decide(training)).route,'escludi');
 a.equal((await decide({...walking,description:'Escursione annullata; strada impraticabile'})).route,'escludi');
});
t('only pinned zero-price model, no fallback and two calls share one verification',async()=>{
 let price=0, calls=0;
 const decide=makeFreeDecider({apiKey:'test-only',fetchImpl:async(url,params)=>{
  if(url.includes('/models?')){price++;a.equal(params.headers,undefined);return zero();}
  calls++;
  a.equal(url,'https://openrouter.ai/api/alpha/decisions');
  a.equal(params.redirect,'error');
  const body=JSON.parse(params.body);a.equal(body.model,MODEL);a.equal(body.models,undefined);a.equal(body.plugins,undefined);
  a.ok(!body.state.source_excerpt.includes('private@example.com'));
  return response();
 }});
 a.equal((await decide({...unknown,description:'Contatto private@example.com'})).route,'uscita');
 a.equal((await decide(unknown)).disciplina,null);
 a.equal(price,1);a.equal(calls,2);
});
t('missing positive zero-price evidence refuses inference',async()=>{
 let calls=0;
 const decide=makeFreeDecider({apiKey:'test-only',fetchImpl:async()=>{
  calls++;return Response.json({data:[{id:MODEL,pricing:{prompt:'0',completion:'0',request:'0.01'}}]});
 }});
 await a.rejects(decide(unknown),FreeModelDeferred);
 a.equal(calls,1);
});
t('quota exhaustion queues only uncertain rows and never caches the quota error',async()=>{
 let calls=0;
 const decide=makeFreeDecider({apiKey:'test-only',fetchImpl:async(url)=>{
  if(url.includes('/models?'))return zero();
  calls++;return new Response(null,{status:429});
 }});
 const res=await prepare({...prepStarter,raw:{excursions:[unknown,undecided,walking,training]},classify:decide});
 a.equal(calls,1);
 a.deepEqual(res.publicSnapshot.excursions.map(e=>e.id),['known']);
 a.deepEqual(res.importSnapshot.excursions,res.publicSnapshot.excursions);
 a.equal(res.cache.unclear,undefined);a.equal(res.cache.review,undefined);
 a.equal(res.report.filter(x=>x.route==='in_attesa').length,2);
});
t('only confirmed unknown disciplines publish, with identical snapshots and preserved coordinates',async()=>{
 const classify=makeFreeDecider({apiKey:'test-only',fetchImpl:async(url)=>url.includes('/models?')?zero():response()});
 const res=await prepare({...prepStarter,raw:{excursions:[unknown,training]},classify});
 const item=res.publicSnapshot.excursions[0];
 a.equal(item.activityType,'jev:daclassificare');a.deepEqual([item.lat,item.lng],[42,12]);
 a.deepEqual(res.importSnapshot.excursions,res.publicSnapshot.excursions);
 a.notEqual(reviewHash(unknown),reviewHash({...unknown,description:'Nuovo contesto'}));
 const repeat=await prepare({...prepStarter,raw:{excursions:[unknown,training]},cache:res.cache,classify:()=>a.fail('unexpected request')});
 a.equal(repeat.calls,0);a.deepEqual(res.publicSnapshot,repeat.publicSnapshot);
});
t('a malformed response fails before any publication snapshots',async()=>{
 const classify=makeFreeDecider({apiKey:'test-only',fetchImpl:async(url)=>url.includes('/models?')?zero():Response.json({answers:{}})});
 await a.rejects(prepare({...prepStarter,raw:{excursions:[unknown]},classify}),/interrotti/);
});
