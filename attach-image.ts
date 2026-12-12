/**
 * attach-image: convert image file paths in the input text into real image
 * attachments so the model can see them (no "vision" flag, no breaking changes).
 *
 * Why: dragging an image file into the pi text box inserts its filesystem
 * path. Without this extension the agent would try to `read` the file (which
 * does not put pixels in the model context) and fail. This extension
 * intercepts the `input` event, finds image paths in the text, attaches them
 * as ImageContent, and replaces the raw path with an inline placeholder so
 * the transcript stays clean.
 *
 * Supported images: any format pi's multimodal layer accepts (jpeg, png,
 * gif, webp, bmp), detected by file signature — not by extension. If pi
 * cannot use the file as-is (e.g. animated PNG), pi's convertToPng is
 * applied. Oversized files are downscaled via pi's resizeImage.
 *
 * Non-breaking: returns "continue" (untouched) when no image path is found;
 * a failed file read only removes that path with a warning notification.
 *
 * Load with: pi -e ~/.pi/agent/extensions/attach-image.ts
 */
import { readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { homedir } from "node:os";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	convertToPng,
	detectSupportedImageMimeTypeFromFile,
	formatDimensionNote,
	resizeImage,
} from "@earendil-works/pi-coding-agent";

// Extensions we look for in the text. The file itself is always re-validated
// by pi's signature sniffing (detectSupportedImageMimeTypeFromFile), so this
// list only gates candidate extraction, not what actually gets attached.
const IMAGE_EXT = /\.(?:jpe?g|png|gif|webp|bmp)$/i;
const MAX_BYTES = 4.5 * 1024 * 1024; // leave headroom under a 5MB provider cap

export default function (pi: ExtensionAPI) {
	pi.on("input", async (event, ctx) => {
		if (event.source === "extension") return { action: "continue" };
		const text = event.text.trim();
		if (!text) return { action: "continue" };
		const cwd = ctx.cwd ?? process.cwd();

		// If the active model cannot accept image input, attaching would just
		// get dropped (or rejected) by the provider. Leave the text untouched
		// and tell the user, instead of silently swallowing the image.
		const modelSupportsImages = ctx.model?.input?.includes("image") === true;
		if (!modelSupportsImages) {
		const mentionsImage = /\.(?:jpe?g|png|gif|webp|bmp)(?:\s|,|\)|\]|;|'|"|$)/i.test(text);
			if (mentionsImage) {
				ctx.ui.notify(
					`attach-image: model ${ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "(unknown)"} does not accept image input (switch with /model). Path left in text.`,
					"warning",
				);
			}
			return { action: "continue" };
		}
		// Candidate paths: quoted strings, absolute/relative paths, or bare
		// filenames with an image extension (the drag-and-drop case).
		// Unquoted runs may contain spaces (e.g. "screenshot (1).png"):
		// we re-test the whole run and each individual token.
		const candidates: string[] = [];
		const expandHome = (p: string) =>
			p === "~" ? homedir() : p.startsWith("~/") ? join(homedir(), p.slice(2)) : p;
		const quoted = [...text.matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] ?? m[2] ?? "");
		for (const q of quoted) {
			const e = expandHome(q.trim());
			if (e) candidates.push(e);
		}
		for (const m of text.matchAll(/\S+(?:\s+\S+)*/g)) {
			const run = m[0];
			// Whole run first (space-in-filename), then each token
			// (covers bare filenames amid other words).
			for (const piece of [run, ...run.split(/\s+/)]) {
				const clean = piece.replace(/^[(\[,;:]+|[)\],;:]+$/g, "");
				if (!clean || clean.startsWith("-")) continue;
				const lastWord = clean.split(/\s+/).pop() ?? "";
				const expanded = expandHome(clean);
				if (isAbsolute(expanded) || /^\.\.?\//.test(expanded)) candidates.push(expanded);
				else if (IMAGE_EXT.test(lastWord)) candidates.push(expanded);
			}
		}

		let outText = event.text;
		const images: ImageContent[] = [...(event.images ?? [])];
		let attached = 0;

		for (const path of new Set(candidates)) {
			const resolved = isAbsolute(path) ? path : join(cwd, path);
			let isFile = false;
			try {
				isFile = statSync(resolved).isFile();
			} catch {
				continue; // not a real file on disk — leave the text alone
			}
			if (!isFile) continue;

			const placeholder = (suffix: string) => `[image: ${basename(resolved)}${suffix}]`;
			try {
				const bytes = readFileSync(resolved);
				let mimeType = await detectSupportedImageMimeTypeFromFile(resolved);
				let data: Buffer = bytes;

				if (mimeType === null) {
					// File exists but pi's multimodal layer rejects it as-is
					// (e.g. animated PNG). Try converting; otherwise skip.
					const guessed = mimeFromExtension(resolved);
					if (!guessed) continue;
					const converted = await convertToPng(bytes.toString("base64"), guessed).catch(() => null);
					if (!converted) continue;
					data = Buffer.from(converted.data, "base64");
					mimeType = "image/png";
				}

				let dimNote: string | undefined;
				if (data.length > MAX_BYTES) {
					const resized = await resizeImage(new Uint8Array(data), mimeType, {
						maxWidth: 1568,
						maxHeight: 1568,
						maxBytes: MAX_BYTES,
					});
					if (!resized) {
						ctx.ui.notify(`attach-image: ${basename(resolved)} is too large to attach`, "warning");
						outText = outText.split(path).join(placeholder(" (too large)"));
						continue;
					}
					data = Buffer.from(resized.data, "base64");
					mimeType = resized.mimeType;
					dimNote = formatDimensionNote(resized);
				}

				images.push({ type: "image", data: data.toString("base64"), mimeType });
				attached++;
				outText = outText.split(path).join(placeholder(dimNote ? ` (${dimNote})` : ""));
			} catch {
				ctx.ui.notify(`attach-image: could not read ${basename(resolved)}`, "warning");
				outText = outText.split(path).join(placeholder(" (unreadable)"));
			}
		}

		if (attached === 0) return { action: "continue" };
		return { action: "transform", text: outText, images };
	});
}

function mimeFromExtension(p: string): string | undefined {
	const ext = p.toLowerCase().match(IMAGE_EXT)?.[1]?.toLowerCase();
	switch (ext) {
		case "jpg":
		case "jpeg": return "image/jpeg";
		case "png": return "image/png";
		case "gif": return "image/gif";
		case "webp": return "image/webp";
		case "bmp": return "image/bmp";
		default: return undefined;
	}
}
