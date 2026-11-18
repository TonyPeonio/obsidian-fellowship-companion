/**
 * `## Heading` sections of a note body, read and rewritten without touching anything else.
 * Fenced code blocks are opaque: a `## ` line inside one (the pasted call lives in a fence)
 * is not a heading.
 */

export interface Section {
	heading: string;
	/** Index of the heading line in the split lines. */
	start: number;
	/** Index one past the last line of the section. */
	end: number;
}

export function splitLines(content: string): string[] {
	return content.split(/\r?\n/);
}

/** Top-level (`## `) sections of `lines`, fence-aware. */
export function findSections(lines: string[]): Section[] {
	const out: Section[] = [];
	let fence: string | null = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const f = /^(\s*)(`{3,}|~{3,})/.exec(line);
		if (f) {
			if (!fence) fence = f[2];
			else if (f[2][0] === fence[0] && f[2].length >= fence.length) fence = null;
			continue;
		}
		if (fence) continue;
		// A top-level `# ` heading is not part of the `## ` section above it: it ends that section.
		if (/^# \S/.test(line)) {
			if (out.length && out[out.length - 1].end === lines.length) out[out.length - 1].end = i;
			continue;
		}
		const h = /^## (.+?)\s*$/.exec(line);
		if (!h) continue;
		if (out.length && out[out.length - 1].end === lines.length) out[out.length - 1].end = i;
		out.push({ heading: h[1], start: i, end: lines.length });
	}
	return out;
}

/** The body text of `## heading` (without the heading line), or null when absent. */
export function sectionBody(content: string, heading: string): string | null {
	const lines = splitLines(content);
	const s = findSections(lines).find((x) => x.heading.toLowerCase() === heading.toLowerCase());
	return s ? lines.slice(s.start + 1, s.end).join("\n").trim() : null;
}

/** Replaces the body of `## heading`, or appends the section when the note has none. */
export function upsertSection(content: string, heading: string, body: string): string {
	const lines = splitLines(content);
	const sections = findSections(lines);
	const idx = sections.findIndex((x) => x.heading.toLowerCase() === heading.toLowerCase());
	const block = [`## ${heading}`, "", body.trim(), ""];
	if (idx < 0) {
		const trimmed = content.replace(/\s+$/, "");
		return `${trimmed}\n\n${block.join("\n")}`;
	}
	const s = sections[idx];
	// Only the lines of this section are replaced; the text before and after it is kept as it is,
	// blank lines included (they may be inside the user's own code blocks).
	const after = lines.slice(s.end);
	const before = lines.slice(0, s.start);
	return [...before, ...block, ...after].join("\n");
}

/**
 * Tells a line the plugin wrote from a line the user typed: the key of the item the line reports
 * on (a material, a criterion) when it has the exact shape of a generated line, undefined otherwise.
 */
export type OwnLine = (line: string) => string | undefined;

const TOP = "\u0000top";

function isBlank(line: string): boolean {
	return line.trim() === "";
}

/**
 * The new body of a section the plugin rewrites: the `generated` lines, plus every line of
 * `oldBody` that `own` does not recognise as generated. Such a line was typed by the user and is
 * never dropped: it stays below the generated line it followed (matched by key), lines typed above
 * the first generated line stay at the top, and lines whose item is no longer listed go to the
 * end. Old generated lines are replaced. Merging the result again gives the same lines.
 */
export function mergeSectionLines(oldBody: string[], generated: string[], own: OwnLine): string[] {
	const groups = new Map<string, { lines: string[]; gap: boolean }>();
	let anchor = TOP;
	for (const line of oldBody) {
		const key = isBlank(line) ? undefined : own(line);
		if (key !== undefined) {
			anchor = key;
			continue;
		}
		let g = groups.get(anchor);
		if (!g) groups.set(anchor, (g = { lines: [], gap: false }));
		g.lines.push(line);
	}
	for (const [key, g] of groups) {
		// A blank line the user left after their text is put back once; blank lines alone are not text.
		g.gap = g.lines.length > 0 && isBlank(g.lines[g.lines.length - 1]);
		while (g.lines.length && isBlank(g.lines[g.lines.length - 1])) g.lines.pop();
		if (key === TOP) while (g.lines.length && isBlank(g.lines[0])) g.lines.shift();
		if (g.lines.length === 0) groups.delete(key);
	}
	const out: string[] = [];
	const top = groups.get(TOP);
	if (top) {
		out.push(...top.lines, "");
		groups.delete(TOP);
	}
	generated.forEach((line, i) => {
		out.push(line);
		const key = isBlank(line) ? undefined : own(line);
		const g = key === undefined ? undefined : groups.get(key);
		if (!g || key === undefined) return;
		out.push(...g.lines);
		if (g.gap && i + 1 < generated.length && !isBlank(generated[i + 1])) out.push("");
		groups.delete(key);
	});
	for (const g of groups.values()) {
		while (g.lines.length && isBlank(g.lines[0])) g.lines.shift();
		out.push("", ...g.lines);
	}
	return out;
}

/**
 * Like `upsertSection`, for a section the plugin rewrites on every run: the generated lines are
 * replaced by `body`, and lines the user typed inside the section are kept (see `mergeSectionLines`).
 */
export function mergeSection(content: string, heading: string, body: string, own: OwnLine): string {
	const lines = splitLines(content);
	const s = findSections(lines).find((x) => x.heading.toLowerCase() === heading.toLowerCase());
	if (!s) return upsertSection(content, heading, body);
	const merged = mergeSectionLines(lines.slice(s.start + 1, s.end), body.trim().split("\n"), own);
	return [...lines.slice(0, s.start), `## ${heading}`, "", ...merged, "", ...lines.slice(s.end)].join("\n");
}

/** Appends `line` to the end of `## heading`'s list (creating the section at the end when missing). */
export function appendToSection(content: string, heading: string, line: string): string {
	const lines = splitLines(content);
	const s = findSections(lines).find((x) => x.heading.toLowerCase() === heading.toLowerCase());
	if (!s) return upsertSection(content, heading, line);
	let insertAt = s.end;
	while (insertAt > s.start + 1 && lines[insertAt - 1].trim() === "") insertAt--;
	const needsBlank = insertAt === s.start + 1;
	lines.splice(insertAt, 0, ...(needsBlank ? ["", line] : [line]));
	return lines.join("\n");
}

/**
 * `- item` / `* item` / `1. item` lines of a section body, with the marker removed. With
 * `topLevelOnly`, indented items (notes under an item) are left out.
 */
export function listItems(body: string | null, topLevelOnly = false): string[] {
	if (!body) return [];
	const out: string[] = [];
	for (const raw of body.split(/\r?\n/)) {
		const m = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/.exec(raw);
		if (m && !(topLevelOnly && m[1] !== "")) out.push(m[2]);
	}
	return out;
}
