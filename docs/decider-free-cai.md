# Classificazione dei nuovi eventi CAI

Le schede chiare usano le regole locali. Solo i casi dubbi vanno a `perplexity/pplx-decider-v1.3:free`, con controllo del prezzo prima della prima chiamata. Il modello non è configurabile verso altri ID. Non c'è fallback a pagamento. Se la variante gratuita è assente, non gratuita o a quota esaurita, le schede che richiedono il modello restano in attesa; le schede già pubblicate non vengono riclassificate. Il report è nell'artefatto del workflow. Un'uscita confermata senza disciplina compare in Tutte e Da classificare, non in Trekking. Coordinate e geolocalizzazione non cambiano.

La variante gratuita riguarda solo la classificazione degli eventi, non l'estrazione PDF/Gemini. Lo smoke test di Ivrea usa solo l'iCal ufficiale e la chiave OpenRouter già configurata; non usa Gemini né scrive nel database o nel sito. Prima di un refresh nazionale verificare un giro mirato e controllare il numero di schede in attesa.
