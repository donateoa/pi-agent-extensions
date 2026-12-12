/**
 * La configurazione delle due estensioni dell'advisor: un file solo, letto da entrambe.
 *
 * `~/.pi/agent/bottega-advisor.json`, scritto dalle impostazioni di bottega. Tiene:
 * `standard` — il modello che lavora, quello che `bottega/auto` mette in `/model`;
 * `complesso` — il consulente, che risponde senza tools quando l'esecutore lo interpella;
 * `thinkingStandard`/`thinkingComplesso` — il thinking fisso di ciascuno (`""` = quello della chat).
 *
 * Si legge a ogni sessione pi (startup, `/new`, `/resume`, `/fork`, `/reload`): una modifica vale
 * quindi dalla sessione successiva, non dai turni di quella in corso.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const NOME_FILE = "bottega-advisor.json";

export const DEFAULT: Scelte = {
	standard: "unsloth-qwen4/unsloth/Qwen4-35B-A3B-GGUF",
	complesso: "deepseek/deepseek-flash",
	thinkingStandard: "",
	thinkingComplesso: "",
};

export type LivelloThinking = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface Scelte {
	standard: string;
	complesso: string;
	/** "" = il thinking scelto in `/model`; altrimenti il livello fisso di quello slot. */
	thinkingStandard: LivelloThinking | "";
	thinkingComplesso: LivelloThinking | "";
}

export const LIVELLI: readonly string[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** La directory di pi, come la vede l'app (stessa regola di lib/modelli.js). */
export function agentDir(): string {
	return process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent");
}

/** "provider/id" → coppia; lo split è sul primo "/" perché gli id possono contenerne altri. */
export function dividi(scelto: unknown): { provider: string; id: string } | null {
	const s = typeof scelto === "string" ? scelto.trim() : "";
	const i = s.indexOf("/");
	if (i <= 0 || i === s.length - 1 || /\s/.test(s)) return null;
	return { provider: s.slice(0, i), id: s.slice(i + 1) };
}

/**
 * Le scelte di questa sessione. Un file rotto o una chiave scritta male non devono impedire
 * l'apertura della chat: per quella chiave vale il default.
 */
export function leggiScelte(): Scelte {
	let salvato: Record<string, unknown> = {};
	try {
		const v = JSON.parse(fs.readFileSync(path.join(agentDir(), NOME_FILE), "utf8"));
		if (v && typeof v === "object" && !Array.isArray(v)) salvato = v as Record<string, unknown>;
	} catch {
		salvato = {};
	}
	const out: Scelte = { ...DEFAULT };
	for (const chiave of ["standard", "complesso"] as const) {
		const scelto = dividi(salvato[chiave]);
		if (scelto) out[chiave] = `${scelto.provider}/${scelto.id}`;
	}
	// un livello scritto male vale "": meglio il thinking della chat che un valore che pi rifiuta
	for (const chiave of ["thinkingStandard", "thinkingComplesso"] as const) {
		const livello = salvato[chiave];
		out[chiave] = typeof livello === "string" && LIVELLI.includes(livello.trim()) ? (livello.trim() as LivelloThinking) : "";
	}
	return out;
}
