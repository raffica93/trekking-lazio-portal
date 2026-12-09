'use strict';
const { DECISIONS_URL, MODEL } = require('./jev-event-review');

const QUESTIONS = {
  "tipo": {
    "type": "choice",
    "instructions": "Usa solo le informazioni esplicite nei dati. Non assumere requisiti non dichiarati.",
    "criteria": {
      "uscita": "Uscita organizzata sul territorio, incluse discipline diverse dal trekking o attività miste con uscita esplicita.",
      "formazione_allenamento": "Corso, lezione, esercitazione o allenamento, anche all'aperto, quando è l'oggetto principale.",
      "non_uscita": "Assemblea, cena senza uscita, presentazione del programma, avviso o intestazione.",
      "annullata": "Uscita esplicitamente annullata.",
      "incerto": "Dati insufficienti o contraddittori."
    }
  },
  "disciplina": {
    "type": "choice",
    "instructions": "Usa solo le informazioni esplicite nei dati. Non assumere requisiti non dichiarati.",
    "criteria": {
      "trekking": "Escursionismo a piedi non più specifico.",
      "ferrata": "Via ferrata.",
      "alpinismo": "Alpinismo non sciistico, salite alpinistiche.",
      "arrampicata": "Arrampicata o falesia.",
      "bici": "Cicloescursionismo o MTB.",
      "ciaspole": "Ciaspolata o racchette da neve.",
      "sci": "Sci o scialpinismo.",
      "speleologia": "Grotta o speleologia.",
      "torrentismo": "Canyoning, torrentismo o discesa in forra.",
      "mista": "Due o più discipline esplicite senza prevalenza.",
      "altro": "Altra disciplina outdoor esplicitamente identificabile.",
      "non_indicata": "Nessuna disciplina identificata con sufficiente evidenza."
    }
  },
  "pubblico": {
    "type": "choice",
    "instructions": "Usa solo le informazioni esplicite nei dati. Non assumere requisiti non dichiarati.",
    "criteria": {
      "seniores": "Il testo indica il gruppo o pubblico seniores, non necessariamente riservato.",
      "giovani": "Il testo indica bambini, ragazzi, giovani o alpinismo giovanile, non necessariamente riservato.",
      "non_indicato": "Il testo non specifica il gruppo destinatario."
    }
  },
  "prenotazione": {
    "type": "choice",
    "instructions": "Usa solo le informazioni esplicite nei dati. Non assumere requisiti non dichiarati.",
    "criteria": {
      "obbligatoria": "La fonte dice esplicitamente che è obbligatorio prenotare o iscriversi all'evento.",
      "non_richiesta": "La fonte dice esplicitamente che non serve prenotare.",
      "non_indicata": "Non specificata, o si parla solo di iscrizioni aperte senza indicarne l'obbligo."
    }
  },
  "tesseramento": {
    "type": "choice",
    "instructions": "Usa solo le informazioni esplicite nei dati. Non assumere requisiti non dichiarati.",
    "criteria": {
      "solo_soci": "La fonte indica esplicitamente che è riservato ai soci CAI.",
      "aperto_non_soci": "La fonte dice esplicitamente che sono ammessi i non soci.",
      "non_indicato": "La fonte non dice se occorre la tessera; non dedurre dalla disciplina o dal nome CAI."
    }
  },
  "requisito_tecnico": {
    "type": "choice",
    "instructions": "Usa solo le informazioni esplicite nei dati. Non assumere requisiti non dichiarati.",
    "criteria": {
      "esplicito": "La fonte richiede esplicitamente un corso precedente, un brevetto, una qualifica, un'esperienza o un'attrezzatura specifica.",
      "non_indicato": "Nessun requisito tecnico esplicito, non dedurre dalla disciplina."
    }
  }
};

const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
function answer(payload, name) {
  const criteria = QUESTIONS[name].criteria;
  const entry = payload?.answers?.[name];
  if (!entry || !Object.hasOwn(criteria, entry.choice)) return null;
  const values = Object.keys(criteria).map(key => entry.probabilities?.[key]);
  if (values.some(v => !Number.isFinite(v) || v < 0 || v > 1)
      || Math.abs(values.reduce((a, b) => a + b, 0) - 1) > 0.02) return null;
  const score = entry.probabilities[entry.choice];
  return score === Math.max(...values) ? { label: entry.choice, score } : null;
}

function classify(payload) {
  const evidence = Object.fromEntries(Object.keys(QUESTIONS).map(name => [name, answer(payload, name)]));
  const { tipo, disciplina } = evidence;
  const supported = name => evidence[name]?.score >= 0.9 ? evidence[name].label : null;
  let route = 'da_verificare';
  if (Object.values(evidence).every(Boolean)) {
    if (tipo.score >= 0.95 && ['non_uscita', 'annullata'].includes(tipo.label)) route = 'escludi';
    if (tipo.score >= 0.95 && tipo.label === 'formazione_allenamento') route = 'formazione';
    if (tipo.score >= 0.90 && tipo.label === 'uscita' && disciplina.score >= 0.8
        && disciplina.label !== 'non_indicata') route = 'uscita';
  }
  return {
    route,
    disciplina: disciplina?.score >= 0.8 && disciplina.label !== 'non_indicata' ? disciplina.label : null,
    pubblico: supported('pubblico'),
    prenotazione: supported('prenotazione'),
    tesseramento: supported('tesseramento'),
    requisitoTecnico: supported('requisito_tecnico'),
    evidence
  };
}

async function classifyEvent(event, { apiKey, fetchImpl = globalThis.fetch } = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('OPENROUTER_API_KEY non configurata');
  const state = {
    title: text(event.title, 500),
    category: text(event.category, 250),
    location: text(event.location, 300),
    date: text(event.date, 30)
  };
  if (!state.title) return classify(null);
  const response = await fetchImpl(DECISIONS_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, state, questions: QUESTIONS }),
    signal: AbortSignal.timeout(25_000)
  });
  if (!response.ok) throw new Error('OpenRouter HTTP ' + response.status);
  return classify(await response.json());
}

// This stage produces only a plan, and never mutates the source, Supabase or site data.
function planEvent(event, classification, alreadyPublished = false) {
  const route = classification?.route ?? 'da_verificare';
  const review = alreadyPublished && ['escludi', 'formazione'].includes(route);
  const catalogAction = alreadyPublished
    ? (review ? 'rivedi_pubblicato' : 'mantieni')
    : (route === 'uscita' ? 'candidato_pubblicazione' : 'non_pubblicare');
  return {
    id: event.id, title: event.title, route, catalogAction,
    disciplina: classification?.disciplina ?? null,
    pubblico: classification?.pubblico ?? null,
    prenotazione: classification?.prenotazione ?? null,
    tesseramento: classification?.tesseramento ?? null,
    requisitoTecnico: classification?.requisitoTecnico ?? null,
    evidence: classification?.evidence ?? null
  };
}
module.exports = { QUESTIONS, classify, classifyEvent, planEvent };
