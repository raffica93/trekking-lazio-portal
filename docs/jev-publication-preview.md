# Jev: anteprima di classificazione e pubblicazione

La raccolta e le coordinate non cambiano. Dopo la normalizzazione, Jev valuta il tipo di voce e la disciplina separatamente dai destinatari, dal tesseramento e dalla prenotazione. Il piano non usa il campo difficoltà per scrivere la disciplina e non modifica il file di partenza.

```sh
cd backend
node --env-file-if-exists=.env scripts/preview-jev-publication.js --input data/excursions.json --limit 10 --id ID
```

Per confrontare i nuovi eventi con quelli già online, passare `--published` con un file JSON contenente gli ID esatti delle schede pubblicate. Senza quello, il piano non assume lo stato corrente. L’anteprima stampa JSONL senza scrivere. Per eventi esistenti, un risultato negativo o di formazione produce una revisione, non una rimozione; risposte incomplete o incerte non comportano esclusioni.

Il pilot reale su dieci casi ha verificato l’accesso e la separazione fra disciplina e requisiti, ma non basta per calibrare le soglie. Per ora inviamo soltanto titolo, categoria della fonte, luogo e data. Prima di attivare la pubblicazione, testare un campione più ampio con estratti pubblici minimizzati per i casi dubbi e allineare la regola di visibilità tra Supabase e JSON statico. Non attivare il filtro nel workflow produttivo finché la regola non è validata su entrambi.

## Rollout
Il refresh manuale conserva il catalogo esistente e valuta fino a 30 nuove schede per volta. Le non confermate restano nello snapshot grezzo; la cache evita di ripetere una decisione sullo stesso input. Una risposta API fallita interrompe l’import e lascia invariata la copia pubblicata. Il database e la copia statica ricevono la stessa disciplina per le nuove uscite. Sul sito Trekking resta la vista iniziale (include anche gli eventi storici non classificati); le nuove discipline si trovano nei filtri. I requisiti sono conservati nel rapporto, nella cache e per le schede nuove nel JSON statico, non nelle righe Supabase.
