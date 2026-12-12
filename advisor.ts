/**
 * Advisor: il modello virtuale `bottega/auto`.
 *
 * Non c'è più un classificatore. `auto` è un alias fisso del modello `standard` — serve solo a
 * tenere una voce sola in `/model`, con il thinking che le impostazioni le danno, invece di
 * scegliere a mano fra due modelli configurati.
 *
 * Il modello `complesso` non lavora più sul turno: lo consulta il tool `advisor` di
 * ext/consulente.ts, che gli manda le righe di contesto scelte dall'esecutore e riporta il
 * parere. Così il modello che lavora resta sempre lo stesso — una cache sola, calda — e il
 * cambio di modello non capita mai a metà lavoro.
 */
import type { ExtensionAPI, ExtensionContext, ModelRoute, ModelRouteRequest } from "@earendil-works/pi-coding-agent";
import { DEFAULT, dividi, leggiScelte, type LivelloThinking, type Scelte } from "./advisor-config.ts";

export default function (pi: ExtensionAPI) {
	// Le scelte della sessione. Lette subito (così `/model` può già offrire `bottega/auto`) e
	// rilette a ogni `session_start`: una modifica vale dalla sessione pi successiva.
	let scelte: Scelte = leggiScelte();

	/**
	 * Il modello fisico dello slot `standard`, col thinking fisso dello slot se ne è stato scelto
	 * uno (`""` = quello della chat). Se non è nel catalogo si ripiega sul consulente: meglio un
	 * modello che lavora di un errore all'apertura della chat.
	 */
	function modello(ctx: ExtensionContext, thinkingLevel: LivelloThinking) {
		const scelto = dividi(scelte.standard) ?? dividi(DEFAULT.standard)!;
		const altro = dividi(scelte.complesso) ?? dividi(DEFAULT.complesso)!;
		const trovato = ctx.modelRegistry.find(scelto.provider, scelto.id) ?? ctx.modelRegistry.find(altro.provider, altro.id) ?? null;
		if (!trovato) return null;
		return { model: trovato, thinkingLevel: scelte.thinkingStandard || thinkingLevel };
	}

	// Limiti dichiarati del modello virtuale: sono quelli del modello `standard` (lo slot che
	// `auto` mette in `/model`), non quelli del consulente. Servono a mostrare i numeri — la
	// finestra di contesto del footer — soprattutto prima della prima risposta; il default è
	// l'ultimo ripiego, se lo standard non è nel catalogo.
	const LIMITI_DEFAULT = { contextWindow: 1_000_000, maxTokens: 262_144 };
	let limiti = { ...LIMITI_DEFAULT };

	function registra(limitiDaDichiarare: { contextWindow: number; maxTokens: number }) {
		pi.registerVirtualModel({
			provider: "bottega",
			id: "auto",
			name: "Auto (bottega)",
			thinkingLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
			contextWindow: limitiDaDichiarare.contextWindow,
			maxTokens: limitiDaDichiarare.maxTokens,
			// Ogni richiesta va allo stesso modello fisico: nessuna decisione da prendere, quindi
			// nessuna latenza prima del primo token e nessuna cache da ricostruire.
			async route(request: ModelRouteRequest, ctx: ExtensionContext): Promise<ModelRoute> {
				const scelto = modello(ctx, request.thinkingLevel);
				if (!scelto) throw new Error(`Il modello standard dell'advisor non è nel catalogo (${scelte.standard})`);
				return { model: scelto.model, thinkingLevel: scelto.thinkingLevel };
			},
		});
		// copia, non alias: la guardia di idempotenza non deve dipendere da mutazioni esterne
		limiti = { ...limitiDaDichiarare };
	}

	registra(LIMITI_DEFAULT);

	// Una sessione nuova (o riaperta, o dopo /reload) riparte dal file così com'è adesso: è il
	// momento in cui la modifica fatta nelle impostazioni comincia a valere. Se lo standard è nel
	// catalogo, ri-registra `auto` con la sua finestra reale: pi rinfresca il modello selezionato
	// quando cambia la voce del catalogo, così il footer mostra i limiti del modello che lavora
	// anche prima della prima risposta.
	pi.on("session_start", (_event, ctx) => {
		scelte = leggiScelte();
		const scelto = dividi(scelte.standard) ?? dividi(DEFAULT.standard)!;
		const altro = dividi(scelte.complesso) ?? dividi(DEFAULT.complesso)!;
		const trovato = ctx.modelRegistry.find(scelto.provider, scelto.id) ?? ctx.modelRegistry.find(altro.provider, altro.id) ?? null;
		// il modello virtuale stesso non è un limite reale: se la configurazione puntasse ad
		// `bottega/auto` si ri-dichiarerebbe sé stesso; e un contextWindow non positivo non dice niente
		if (!trovato || !(trovato.contextWindow > 0) || (trovato.provider === "bottega" && trovato.id === "auto")) return;
		const nuovi = {
			contextWindow: trovato.contextWindow,
			// maxTokens assente o zero: meglio uno plausibile (mai più grande della finestra) che il default alto
			maxTokens: trovato.maxTokens > 0 ? trovato.maxTokens : Math.min(LIMITI_DEFAULT.maxTokens, trovato.contextWindow),
		};
		// senza la guardia ogni sessione ri-registrerebbe anche dove i limiti non cambiano
		if (nuovi.contextWindow !== limiti.contextWindow || nuovi.maxTokens !== limiti.maxTokens) {
			// un errore qui non deve bloccare l'apertura della sessione: restano i limiti già registrati
			try {
				registra(nuovi);
			} catch {
				// niente da loggare: la sessione parte comunque con i limiti di prima
			}
		}
	});
}