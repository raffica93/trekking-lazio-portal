const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions';
const MODEL = 'typesafe/jev-1.14';
const CATEGORIES = {
  escursione: 'Camminata, trekking o uscita escursionistica effettiva.',
  ferrata: 'Uscita con itinerario di via ferrata.',
  alpinismo: 'Uscita di alpinismo o arrampicata in ambiente naturale.',
  neve: 'Ciaspolata, sci escursionismo o uscita in ambiente innevato.',
  bici: 'Cicloescursione, MTB o altra uscita in bici.',
  altra_uscita: 'Altra attività effettiva sul territorio o in ambiente naturale.',
  non_uscita: 'Riunione, avviso, serata o altra voce che non descrive un’uscita.',
  incerta: 'Le informazioni non bastano per stabilire il tipo di attività.'
};

const QUESTIONS = {
  pertinenza: {
    type: 'choice',
    instructions: 'Classifica la voce di calendario usando solo i dati forniti. Valuta se descrive un’attività effettiva sul territorio ancora in programma; non inventare un itinerario.',
    criteria: {
      includi: 'Uscita CAI organizzata sul territorio: escursione, ferrata, ciaspolata, MTB o altra attività con percorso. Una componente conviviale non esclude un’uscita esplicita.',
      escludi: 'Non è un’uscita: assemblea, riunione organizzativa, apertura sede, sola lezione in sede, presentazione, pranzo senza cammino, tesseramento, intestazione o avviso. Anche un’uscita dichiarata annullata rientra qui.',
      rivedi: 'Titolo generico, voce mista o informazioni insufficienti per decidere.'
    }
  },
  categoria: {
    type: 'choice',
    instructions: 'Indica la categoria dell’attività descritta, senza dedurla dal solo nome di una montagna.',
    criteria: CATEGORIES
  }
};

const textField = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const owns = (object, key) => Object.hasOwn(object, key);

function choice(answer, options) {
  if (answer?.type !== 'choice' || !owns(options, answer.choice)) return null;
  const probabilities = Object.keys(options).map((key) => answer.probabilities?.[key]);
  if (probabilities.some((p) => !Number.isFinite(p) || p < 0 || p > 1)) return null;
  if (Math.abs(probabilities.reduce((sum, p) => sum + p, 0) - 1) > 0.02) return null;
  const probability = answer.probabilities[answer.choice];
  if (probability < Math.max(...probabilities)) return null;
  return { label: answer.choice, probability };
}

function interpret(payload) {
  const relevant = choice(payload?.answers?.pertinenza, QUESTIONS.pertinenza.criteria);
  const category = choice(payload?.answers?.categoria, CATEGORIES);
  if (!relevant || !category) {
    return { recommendation: 'rivedi', category: null, reason: 'risposta_incompleta' };
  }

  const categoryLabel = category.probability >= 0.8 ? category.label : null;
  let recommendation = 'rivedi';
  if (relevant.label === 'escludi' && relevant.probability >= 0.95) recommendation = 'escludi';
  if (relevant.label === 'includi' && relevant.probability >= 0.9 && categoryLabel
      && !['non_uscita', 'incerta'].includes(categoryLabel)) recommendation = 'includi';

  return { recommendation, category: categoryLabel, relevance: relevant, categoryScore: category.probability };
}

async function reviewEvent(event, { apiKey, fetchImpl = globalThis.fetch } = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('OPENROUTER_API_KEY non configurata');
  const state = {
    title: textField(event.title, 500),
    category: textField(event.category, 250),
    location: textField(event.location, 300),
    date: textField(event.date, 30)
  };
  if (!state.title) return { recommendation: 'rivedi', category: null, reason: 'titolo_mancante' };

  const response = await fetchImpl(DECISIONS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, state, questions: QUESTIONS }),
    signal: AbortSignal.timeout(25_000)
  });
  if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`);
  return interpret(await response.json());
}

module.exports = { DECISIONS_URL, MODEL, QUESTIONS, interpret, reviewEvent };
