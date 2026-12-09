# Registro CAI nazionale

Il portale parte dalla directory ufficiale [Sezioni e sottosezioni del CAI](https://www.cai.it/sezioni-territoriali/sezioni-e-sottosezioni/) e mantiene un registro riproducibile in `backend/data/cai-sections.json`, copiato in `frontend/public/cai-sections.json`.

## Copertura censita

L'ultimo aggiornamento del registro contiene 837 record: 525 sezioni, 309 sottosezioni e 3 enti nazionali distribuiti su 20 regioni. La directory ufficiale viene usata come fonte dell'identità della sezione; il sito e il calendario pubblici vengono verificati separatamente.

Gli stati hanno questo significato:

- `calendar-found`: è stato trovato almeno un URL pubblico candidato a calendario;
- `website-only`: il sito è raggiungibile ma non pubblica un link calendario riconoscibile;
- `unreachable`: il sito non ha risposto entro il limite di rete;
- `missing-website`: la directory non pubblica un sito;
- `social-only`: è disponibile soltanto un profilo social.

La presenza nel registro non significa che esista un programma leggibile o che siano stati estratti eventi. PDF scansionati, calendari annuali senza date strutturate e siti irraggiungibili restano visibili come fonte da verificare, senza generare eventi inventati.

## Aggiornamento

Da `backend/`:

```bash
node scripts/discover-cai-sections.js --directory-only
node scripts/discover-cai-sections.js --websites-only
node scripts/discover-cai-sections.js --sanitize-only
```

La scoperta usa cache con TTL di 24 ore, un massimo di due richieste concorrenti per dominio e un massimo di otto URL calendario per sezione. Sono esclusi asset tecnici, plugin e temi WordPress, social network e documenti amministrativi. Per aggiornare la cache si può aggiungere `--refresh`.

## Scraping degli eventi

`node scripts/scrape.js --all --concurrency 8` avvia un worker isolato per ogni fonte abilitata. Gli adattatori deterministici condividono i parser per JSON-LD Event, ICS, WordPress Events API, tabelle HTML e PDF testuali; la configurazione della fonte decide solo URL, pattern e limiti. I parser deterministici leggono le coordinate pubblicate dalla fonte, senza usare quelle della sede CAI come destinazione. Le fonti marcate `extractor: gemini` usano l’estrazione Gemini se la chiave è disponibile.

Il filtro temporale usa il primo giorno del mese corrente nel fuso `Europe/Rome`. Non esiste un limite superiore: gli eventi futuri rimangono disponibili e quelli del mese precedente spariscono automaticamente.

## Aggiornamento manuale

Il workflow GitHub Actions `Refresh excursion data` è manuale (`workflow_dispatch`) e accetta una fonte o una regione. Non è presente un cron giornaliero: il catalogo cambia solo quando viene lanciata un'azione di aggiornamento o viene eseguito lo script localmente.

## Prova manuale: categorie e voci da escludere

Jev chiede a OpenRouter due giudizi: pertinenza al portale e categoria. La CLI
produce esclusivamente un rapporto JSON Lines, senza cambiare cache, eventi, DB
o sito. Non è invocata dai workflow. Le soglie iniziali sono conservative e
vanno verificate su un campione di uscite vere, voci spurie e casi ambigui.

Configura `OPENROUTER_API_KEY` nell'ambiente locale (non nel repository) e,
da `backend/`, indica un limite esplicito, massimo 50 chiamate:

```bash
npm run --silent review:events -- --limit 10
npm run --silent review:events -- --input /percorso/campione.json --limit 10
```

Per esaminare voci specifiche, aggiungi uno o più `--id ID`. Una risposta
incompleta o una chiamata fallita non raccomanda mai l'esclusione. Il rapporto
non è una decisione di pubblicazione: l'eventuale applicazione dovrà aggiornare
in modo coerente sia il database sia la copia statica. La CLI invia soltanto
titolo, categoria, luogo e data, non le descrizioni o i recapiti delle schede.
