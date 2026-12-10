'use strict';
const { classify, QUESTIONS } = require('./jev-publication-plan');

const MODEL = 'perplexity/pplx-decider-v1.3:free';
const CATALOG = 'https://openrouter.ai/api/v1/models?output_modalities=decisions';
const DECISIONS = 'https://openrouter.ai/api/alpha/decisions';
class FreeModelDeferred extends Error {}
const norm=s=>(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
function rules(e){
 const s=norm(e.title+' '+e.excerpt), cat=norm(e.category);
 if (/\bannullat[aoie]\b|\b(?:sospes[aoie]|rinviat[aoie])\b/.test(s)) return {route:'hold'};
 if (/\b(?:cors[oi]|stage|addestramento|esercitazion[ei]|allenament[oi]|lezion[ei]|indoor|assemblea|serata|brindisi|premiazione)\b/.test(s)) return {route:'hold'};
 const ds=[['ferrata',/ferrat|\beea\b/],['sci',/\bsci\b|scialpin/],['ciaspole',/ciaspol|racchette da neve/],['bici',/\bmtb\b|cicloescurs/],['speleologia',/speleolog/],['torrentismo',/torrentism|\buscita in forra\b|canyoning/],['alpinismo',/\bsalita alpinistica\b/],['trekking',/\btrekking\b/]].filter(([,re])=>re.test(s+' '+cat)).map(([d])=>d);
 const metric=/\b\d+(?:[,.]\d+)?\s*(?:km|m|mt|ore)\b/.test(s);
 const itinerary=/\bitinerario\b|\bpercorso\b|\banello\b|\btraversata\b|\bpartenza\b|\bsalita\b|\brientro\b/.test(s);
 const outing=/\b(?:escursione|ciaspolata|cicloescursione|uscita)\b/.test(s);
 if(!outing && !(metric&&(itinerary||/^(?:e|ee|eai|eea)(?:\b|$)/.test(cat)))) return {route:'review'};
 const d=ds.length===1?ds[0]:ds.length>1?'mista':(/^(?:e|ee)(?:\b|$)/.test(cat)?'trekking':null);
 return {route:'out',d};
}

function excerptOf(e){
 const desc=[e.description,e.summary].filter(x=>typeof x==='string').join(' ')
   .replace(/<[^>]*>/g,' ').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,' ')
   .replace(/(?<![\p{L}\d])(?:\+39[ .-]?)?(?:\d[ .-]?){8,14}(?![\p{L}\d])/gu,' ')
   .replace(/\s+/g,' ').trim().slice(0,420);
 const metrics=[e.distanceKm>0?e.distanceKm+' km':'',e.elevationM>0?e.elevationM+' m dislivello':''].filter(Boolean).join(', ');
 return [desc,metrics].filter(Boolean).join(' — ');
}

const shorten=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
function evidenceFor(event) {
  return { ...event, excerpt: excerptOf(event) };
}
function ruleFor(event) {
  const clean=evidenceFor(event);
  const removeRiverPhrase = s => shorten(s,750).replace(/\bcorso (?:d[’']acqua|del (?:fiume|torrente))\b/gi,'alveo');
  return rules({...clean,title:removeRiverPhrase(clean.title),excerpt:removeRiverPhrase(clean.excerpt)});
}
const convert=(route,d=null)=>({route,disciplina:d});
function decideWithoutModel(event){
  const r=ruleFor(event);
  if(r.route==='hold') return convert('escludi');
  if(r.route==='out'&&r.d) return convert('uscita',r.d);
  return null;
}
function makeFreeDecider({ apiKey, fetchImpl=globalThis.fetch }={}){
  let checked;
  async function checkPrice(){
    const response=await fetchImpl(CATALOG,{redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw new FreeModelDeferred('Catalogo gratuito non disponibile');
    const p=(await response.json()).data?.find(x=>x.id===MODEL)?.pricing;
    const zero=v=>typeof v==='string'&&v.trim()!==''&&Number(v)===0 || v===0;
    if(!zero(p?.prompt)||!zero(p?.completion)||!['request','web_search','internal_reasoning','input_cache_read','input_cache_write','image'].every(k=>p[k]==null||zero(p[k]))) {
      throw new FreeModelDeferred('Prezzo zero non verificato');
    }
  }
  return async event=>{
    const deterministic=decideWithoutModel(event);
    if(deterministic) return deterministic;
    if(!apiKey?.trim()) throw new FreeModelDeferred('Chiave OpenRouter non configurata');
    await (checked??=checkPrice());
    const r=ruleFor(event);
    const payload={model:MODEL,state:{
      title:shorten(event.title,500),category:shorten(event.category,250),
      location:shorten(event.location,300),date:shorten(event.date,30),
      source_excerpt:excerptOf(event)
    },questions:structuredClone(QUESTIONS)};
  payload.questions.tipo.instructions+=' Decidi il tipo principale IN MODO INDIPENDENTE dalla disciplina. Un itinerario CAI datato con partenza o meta, distanza, dislivello o grado può documentare un’uscita anche se il titolo non dice escursione. Un’uscita pratica di un corso resta formazione. Una serata, un allenamento indoor o un evento annullato non sono uscite pubblicabili. Una giornata senza itinerario né uscita esplicita resta incerta.';
  payload.questions.disciplina.instructions+=' L’età dei partecipanti non è una disciplina. Alpinismo Giovanile è il nome del gruppo e non implica alpinismo. Se una disciplina precisa non è sufficientemente documentata, non indovinare.';
    const response=await fetchImpl(DECISIONS,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
      headers:{Authorization:'Bearer '+apiKey.trim(),'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    });
    if([402,403,404,429].includes(response.status)) throw new FreeModelDeferred('Decider Free non utilizzabile: HTTP '+response.status);
    if(!response.ok) throw new Error('Decider Free HTTP '+response.status);
    const result=classify(await response.json());
    if(!Object.values(result.evidence).every(Boolean)) throw new Error('Risposta Decider Free non valida');
    const confirmed=result.evidence.tipo.label==='uscita'&&result.evidence.tipo.score>=0.90;
    if (r.route==='out'||confirmed) return {...result,route:'uscita',disciplina:r.d??(confirmed?result.disciplina:null)};
    return {...result,route:result.route==='uscita'?'da_verificare':result.route};
  };
}

module.exports={MODEL,FreeModelDeferred,evidenceFor,decideWithoutModel,makeFreeDecider};
