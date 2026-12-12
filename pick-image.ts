/**
 * pick-image: apre il selettore file di macOS e mette i percorsi delle
 * immagini scelte nell'editor. attach-image.ts li trasforma in vere
 * ImageContent al primo Invio, quindi il modello vede i pixel.
 *
 * Perché non un link cliccabile nel footer: il footer di pi è una componente
 * di sole righe di testo (render(width): string[]), non riceve eventi del
 * mouse, e in modalità normale il mouse resta al terminale per lo scroll
 * (docs/tui.md). La scorciatoia da tastiera è la strada affidabile; il footer
 * mostra solo l'indicatore.
 *
 * Scorciatoia: ctrl+shift+i  (⌘⇧I non è raggiungibile: il terminale non
 * distingue cmd in modo portabile)
 * Comando:     /pick  per chi preferisce scriverlo
 *
 * Annullando il dialog non succede nulla: l'editor resta com'era.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const run = promisify(execFile);

// Una sola finestra alla volta: doppio tasto non deve aprire due picker.
let busy = false;

/**
 * Mostra il panel di selezione immagini di macOS e restituisce i percorsi.
 * Vuoto se l'utente annulla (osascript esce con codice 1 e "User canceled").
 */
async function pickImages(): Promise<string[]> {
	const script = `
on run
	set theFiles to choose file with prompt "Scegli immagini" of type {"public.image"} with multiple selections allowed
	set out to ""
	repeat with f in theFiles
		set out to out & (POSIX path of f) & linefeed
	end repeat
	return out
end run
`;
	const { stdout } = await run("/usr/bin/osascript", ["-e", script], {
		timeout: 5 * 60 * 1000,
		maxBuffer: 1024 * 1024,
	});
	return stdout
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
}

/**
 * Un percorso con spazi o caratteri speciali va tra virgolette doppie, o
 * attach-image non lo riconosce. Un apostrofo da solo non basta a rompere
 * il token, quindi non serve quotare; le virgolette doppie sì, e vanno
 * protette con un backslash.
 */
function quote(p: string): string {
	return /[\s"\\()\[\]]/.test(p) ? `"${p.replace(/"/g, '\\"')}"` : p;
}

export default function (pi: ExtensionAPI) {
	async function attach(ctx: Parameters<Parameters<ExtensionAPI["registerCommand"]>[1]["handler"]>[1]) {
		if (process.platform !== "darwin") {
			ctx.ui.notify("pick-image: il selettore immagini è solo per macOS", "warning");
			return;
		}
		if (busy) return;
		busy = true;
		try {
			const paths = await pickImages();
			if (!paths.length) return; // annullato: non tocchiamo l'editor
			const current = ctx.ui.getEditorText();
			const glue = current && !/\s$/.test(current) ? " " : "";
			ctx.ui.setEditorText(current + glue + paths.map(quote).join(" "));
			ctx.ui.notify(
				paths.length === 1 ? `Immagine pronta: ${paths[0].split("/").pop()}` : `${paths.length} immagini pronte`,
				"info",
			);
		} catch (e: any) {
			// -128 / "User canceled" = annullato, non è un errore da mostrare
			const msg = String(e?.stderr || e?.message || e);
			if (!/User canceled|-128/i.test(msg)) ctx.ui.notify(`pick-image: ${msg}`, "error");
		} finally {
			busy = false;
		}
	}

	pi.registerShortcut("ctrl+shift+i", {
		description: "Scegli immagini da allegare alla chat",
		handler: attach,
	});

	pi.registerCommand("pick", {
		description: "Scegli immagini da allegare alla chat",
		handler: async (_args, ctx) => attach(ctx as any),
	});

	// Indicatore nel footer, accanto agli altri stati dell'estensione.
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.setStatus("pick-image", "🖼 ctrl+shift+i");
	});
}
