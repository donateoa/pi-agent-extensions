/**
 * Custom footer:
 * - context usage shown as "10K/262K" instead of "6.4%/262K"
 * - "R" -> "Cache", "CH" -> "CacheHit"
 * - "W" kept as-is (cache write)
 *
 * Replicates the built-in FooterComponent with these tweaks.
 */
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
interface UsageTotals { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number }
function createUsageTotals(): UsageTotals { return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }; }
function addUsageToTotals(totals: UsageTotals, usage: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { total: number } }) {
	totals.input += usage.input; totals.output += usage.output;
	totals.cacheRead += usage.cacheRead; totals.cacheWrite += usage.cacheWrite;
	totals.cost += usage.cost.total;
}

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

function formatCwdForFooter(cwd: string, home: string): string {
	if (!home) return cwd;
	const resolvedCwd = resolve(cwd);
	const resolvedHome = resolve(home);
	const rel = relative(resolvedHome, resolvedCwd);
	const isInsideHome =
		rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
	if (!isInsideHome) return cwd;
	return rel === "" ? "~" : `~${sep}${rel}`;
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.setFooter((tui, theme, footerData) => {
			// senza requestRender il footer resta fermo finché non succede altro
			const unsub = footerData.onBranchChange(() => tui.requestRender());
			return {
				dispose: unsub,
				invalidate() {},
				render(width: number): string[] {
					const session = ctx.sessionManager;
					const model = ctx.model;

					const usageTotals = createUsageTotals();
					let latestCacheHitRate: number | undefined;
					for (const entry of session.getEntries()) {
						if (entry.type === "message" && entry.message.role === "assistant") {
							const msg = entry.message as AssistantMessage;
							addUsageToTotals(usageTotals, msg.usage);
							const promptTokens = msg.usage.input + msg.usage.cacheRead + msg.usage.cacheWrite;
							if (promptTokens > 0) {
								latestCacheHitRate = (msg.usage.cacheRead / promptTokens) * 100;
							}
						} else if (entry.type === "message" && entry.message.role === "toolResult" && (entry.message as any).usage) {
							addUsageToTotals(usageTotals, (entry.message as any).usage);
						} else if ((entry.type === "branch_summary" || entry.type === "compaction") && (entry as any).usage) {
							addUsageToTotals(usageTotals, (entry as any).usage);
						}
					}

					let pwd = formatCwdForFooter(session.getCwd(), process.env.HOME || "");
					const branch = footerData.getGitBranch();
					if (branch) pwd = `${pwd} (${branch})`;
					const sessionName = (session as any).getSessionName?.();
					if (sessionName) pwd = `${pwd} • ${sessionName}`;

					const statsParts: string[] = [];
					if (usageTotals.input) statsParts.push(`↑${formatTokens(usageTotals.input)}`);
					if (usageTotals.output) statsParts.push(`↓${formatTokens(usageTotals.output)}`);
					if (usageTotals.cacheRead) statsParts.push(`Cache${formatTokens(usageTotals.cacheRead)}`);
					if (usageTotals.cacheWrite) statsParts.push(`W${formatTokens(usageTotals.cacheWrite)}`);
					if ((usageTotals.cacheRead > 0 || usageTotals.cacheWrite > 0) && latestCacheHitRate !== undefined) {
						statsParts.push(`CH${latestCacheHitRate.toFixed(1)}%`);
					}
					if (usageTotals.cost) statsParts.push(`$${usageTotals.cost.toFixed(3)}`);

					// Context usage: tokens/window instead of percent
					const contextWindow = model?.contextWindow ?? 0;
					let contextTokens: number | null | undefined;
					const entries = session.getBranch();
					const lastAssistant = [...entries].reverse().find(
						(e: any) => e.type === "message" && e.message.role === "assistant",
					) as any;
					if (lastAssistant) {
						const u = lastAssistant.message.usage;
						const t = u.input + u.cacheRead + u.cacheWrite;
						if (t > 0) contextTokens = t;
					}
					const contextWindowStr = formatTokens(contextWindow);
					// sessione vuota: 0, non "?" — la finestra di contesto la conosciamo comunque
					const contextDisplay = `${formatTokens(contextTokens ?? 0)}/${contextWindowStr}`;
					const percentValue = contextTokens != null && contextWindow ? (contextTokens / contextWindow) * 100 : 0;
					const contextPercentStr =
						percentValue > 90
							? theme.fg("error", contextDisplay)
							: percentValue > 70
								? theme.fg("warning", contextDisplay)
								: contextDisplay;
					statsParts.push(contextPercentStr);

					// velocità dell'ultima risposta: output tokens / durata (durationMs è misurata da pi)
					const lastMsg = lastAssistant?.message as AssistantMessage | undefined;
					if (lastMsg?.durationMs && lastMsg.durationMs > 0 && lastMsg.usage?.output > 0) {
						const tps = lastMsg.usage.output / (lastMsg.durationMs / 1000);
						statsParts.push(`${tps.toFixed(1)} tok/s`);
					}

					let statsLeft = statsParts.join(" ");
					let statsLeftWidth = visibleWidth(statsLeft);
					if (statsLeftWidth > width) {
						statsLeft = truncateToWidth(statsLeft, width, "...");
						statsLeftWidth = visibleWidth(statsLeft);
					}
					// gli status delle estensioni (ctx.ui.setStatus) accanto al modello,
					// non a sinistra dove verrebbero tagliati su terminali stretti
					// con un modello virtuale (es. `bottega/auto`) `model.id` è solo la selezione:
					// il modello che ha davvero risposto sta nell'ultimo messaggio dell'assistente.
					const fisico = (lastAssistant?.message as AssistantMessage | undefined)?.model;
					// solo l'ultimo pezzo dell'id: `auto → inkling-2-mini` invece del percorso intero
					const breve = (id: string) => id.split("/").pop() || id;
					const modelName =
						model && fisico && fisico !== model.id
							? `${model.id} → ${breve(fisico)}`
							: fisico
								? breve(fisico)
								: model?.id || "no-model";
					const statuses = [...footerData.getExtensionStatuses().values()].filter(Boolean);
					const statusStr = statuses.length ? `  ${statuses.join(" ")}` : "";
					const right = theme.fg("dim", modelName) + (statusStr ? theme.fg("accent", statusStr) : "");
					const rightWidth = visibleWidth(right);
					const pad = " ".repeat(Math.max(1, width - statsLeftWidth - rightWidth));
					// se anche a destra non ci sta, meglio tagliare lì che sforare la riga
					return [truncateToWidth(theme.fg("dim", statsLeft) + pad + right, width)];
				},
			};
		});
	});
}
