# pi-agent-extensions

Estensioni per [pi](https://github.com/earendil-works/pi), pensate per macOS.

| File | Cosa fa |
|---|---|
| `attach-image.ts` | Un percorso immagine incollato nell'editor diventa un vero attachment `ImageContent`: il modello vede i pixel invece di provare a `read` il file. Rileva il formato dalla firma del file, ridimensiona se troppo grande. |
| `pick-image.ts` | Selettore file macOS su `ctrl+shift+i` (o `/pick`): mette i percorsi nell'editor, che `attach-image` trasforma in immagini. |
| `custom-footer.ts` | Footer con contesto in formato `10K/262K` invece di percentuale, e etichette `Cache` / `CacheHit` / `W`. |
| `advisor.ts` | Registra il modello virtuale `bottega/auto`: alias fisso del modello `standard`, con il thinking deciso dalla configurazione. |
| `consulente.ts` | Tool `advisor` (seconda opinione dal modello `complesso`, senza tools) + guardia che blocca il primo `edit`/`write` finché non c'è stato un consulto + flusso obbligatorio nel system prompt + revisione finale. |

## Advisor e consulente

Sono due estensioni che lavorano insieme, entrambe governate da un solo file:

```
~/.pi/agent/bottega-advisor.json
```

```json
{
  "standard": "unsloth-qwen4/unsloth/Qwen4-35B-A3B-GGUF",
  "complesso": "deepseek/deepseek-flash",
  "thinkingStandard": "",
  "thinkingComplesso": "xhigh"
}
```

- `standard` — il modello che lavora. È quello che `bottega/auto` mette in `/model`.
- `complesso` — il consulente, che risponde senza tools quando l'esecutore lo interpella.
- `thinkingStandard` / `thinkingComplesso` — thinking fisso di ciascuno (`""` = quello scelto in `/model`).

Si legge a ogni sessione pi (startup, `/new`, `/resume`, `/fork`, `/reload`): una modifica vale dalla sessione successiva, non dai turni di quella in corso. Il file si può scrivere a mano: valori mancanti o scritti male ripiegano sui default senza impedire l'apertura della chat.

### Il flusso

Quando il modello selezionato è `bottega/auto`:

1. prima del primo `edit`/`write` il tool `advisor` è **obbligatorio** (la guardia blocca altrimenti) — gli si manda la domanda più le righe di contesto, e il consulente risponde;
2. se ci si blocca su un errore, si richiama `advisor` con errore e tentativi fatti;
3. prima di chiudere, `advisor` come revisione finale: `agent_before_settle` rifiuta la fine della run se la sessione ha scritto file senza riconsultare.

Con un modello diverso da `bottega/auto` il flusso non esiste: guardia spenta, sezione di prompt rimossa, tool rimosso dalla lista attiva.

Variabili d'ambiente:

| Variabile | Effetto |
|---|---|
| `BOTTEGA_CONSULENTE_GUARDIA=0` | spegne la guardia su `edit`/`write` |
| `PI_CODING_AGENT_DIR` | cambia la directory di pi (e quindi dove si cerca `bottega-advisor.json`) |

## Installazione

### Opzione A — auto-discovery (semplice)

```bash
mkdir -p ~/.pi/agent/extensions
cp attach-image.ts pick-image.ts custom-footer.ts advisor.ts consulente.ts advisor-config.ts ~/.pi/agent/extensions/
```

pi carica automaticamente ogni `*.ts` in `~/.pi/agent/extensions/`, per tutte le cartelle. `/reload` li ricarica a caldo.

> `advisor-config.ts` è un modulo di supporto, non un'estensione: non esporta una factory. Se pi lo trova direttamente in `~/.pi/agent/extensions/` prova a caricarlo e falla con `Extension does not export a valid factory function`. Con l'Opzione A va messo in una sottocartella (es. `extensions/lib/`) e gli import vanno aggiornati a `./lib/advisor-config.ts`; con l'Opzione B il `package.json` lo esclude già.

### Opzione B — come pacchetto pi (riproducibile)

```bash
pi install git:github.com/donateoa/pi-agent-extensions
```

Pinnabile a un ref: `pi install git:github.com/donateoa/pi-agent-extensions@v0.2.0`.

### Verifica

- Nel footer compare `🖼 ctrl+shift+i`.
- `ctrl+shift+i` apre il pannello di scelta immagini.
- Con un modello che accetta input immagine (`ctx.model.input` include `image`), incollare un percorso `.png` allega l'immagine. Con modelli testuali (es. `deepseek-flash`) arriva un warning: è voluto.
- `/model` elenca `Auto (bottega)` quando `advisor.ts` è caricata.
- Su `bottega/auto`, il tool `advisor` compare nella lista dei tool attivi; un `write` senza consulto viene bloccato.

## Note tecniche

- Dipendenze: nessuna npm. Solo moduli node (`fs`, `os`, `path`, `child_process`) e gli import host-provided (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `@earendil-works/pi-tui`, `typebox`), che pi mappa sulle proprie copie.
- Non caricare le stesse estensioni sia da qui sia tramite `"extensions": [...]` in `settings.json`: verrebbero registrate due volte.
- `custom-footer.ts` sostituisce il footer built-in e può richiedere ritocchi se cambia l'API del footer in versioni future di pi.
- `consulente.ts` tiene la trascrizione del consulente in append e la taglia a blocchi (mai a metà coppia domanda/parere) per non invalidare la cache del prompt.
