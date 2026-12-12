# pi-agent-extensions

Tre estensioni per [pi](https://github.com/earendil-works/pi), pensate per macOS.

| File | Cosa fa |
|---|---|
| `attach-image.ts` | Un percorso immagine incollato nell'editor diventa un vero attachment `ImageContent`: il modello vede i pixel invece di provare a `read` il file. Rileva il formato dalla firma del file, ridimensiona se troppo grande. |
| `pick-image.ts` | Selettore file macOS su `ctrl+shift+i` (o `/pick`): mette i percorsi nell'editor, che `attach-image` trasforma in immagini. |
| `custom-footer.ts` | Footer con contesto in formato `10K/262K` invece di percentuale, e etichette `Cache` / `CacheHit` / `W`. |

## Installazione

### Opzione A — auto-discovery (semplice)

```bash
mkdir -p ~/.pi/agent/extensions
cp attach-image.ts pick-image.ts custom-footer.ts ~/.pi/agent/extensions/
```

pi carica automaticamente ogni `*.ts` in `~/.pi/agent/extensions/`, per tutte le cartelle. `/reload` li ricarica a caldo.

### Opzione B — come pacchetto pi (riproducibile)

```bash
pi install git:github.com/donateoa/pi-agent-extensions
```

Pinnabile a un ref: `pi install git:github.com/donateoa/pi-agent-extensions@v0.1.0`.

### Verifica

- Nel footer compare `🖼 ctrl+shift+i`.
- `ctrl+shift+i` apre il pannello di scelta immagini.
- Con un modello che accetta input immagine (`ctx.model.input` include `image`), incollare un percorso `.png` allega l'immagine. Con modelli testuali (es. `deepseek-flash`) arriva un warning: è voluto.

## Note tecniche

- Dipendenze: nessuna npm. Solo moduli node (`fs`, `os`, `path`, `child_process`) e gli import host-provided (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `@earendil-works/pi-tui`), che pi mappa sulle proprie copie.
- Non caricare le stesse estensioni sia da qui sia tramite `"extensions": [...]` in `settings.json`: verrebbero registrate due volte.
- `custom-footer.ts` sostituisce il footer built-in e può richiedere ritocchi se cambia l'API del footer in versioni future di pi.
