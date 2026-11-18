import { beforeEach, describe, expect, it } from "vitest";
import { Notice, type App, type TFile } from "obsidian";
import FellowshipCompanionPlugin from "../src/main";
import { emptyModelCall, mergeCall } from "../src/core/call";
import { extractCall } from "../src/core/extract";
import { renderFellowshipNote } from "../src/core/note";
import { sectionBody } from "../src/core/sections";
import { ObsidianVault } from "../src/obsidian-vault";
import { DEFAULT_SETTINGS } from "../src/settings";
import { US_FELLOWSHIP } from "./fakes";

/**
 * main.ts run against a stand-in for the Obsidian app: an in-memory file map behind the vault
 * calls main.ts and ObsidianVault make. Ollama is "not running" (version() rejects), so every
 * command takes its deterministic path. The commands under test are the plugin's own methods,
 * so a fix taken out of main.ts fails here.
 */
function harness(files: Record<string, string>) {
	const store = new Map<string, string>(Object.entries(files));
	const fileAt = (path: string) => {
		if (!store.has(path)) return null;
		const name = path.split("/").pop() ?? path;
		const dot = name.lastIndexOf(".");
		return { path, basename: dot > 0 ? name.slice(0, dot) : name, extension: dot > 0 ? name.slice(dot + 1) : "", parent: null, stat: { mtime: Date.parse("2026-11-01T12:00:00Z") } };
	};
	const all = () => Array.from(store.keys()).map((p) => fileAt(p)!);
	const app = {
		vault: {
			configDir: ".obsidian",
			getFileByPath: fileAt,
			getFolderByPath: () => ({}),
			createFolder: async () => {},
			getMarkdownFiles: () => all().filter((f) => f.extension === "md"),
			getFiles: all,
			read: async (f: { path: string }) => store.get(f.path) ?? "",
			cachedRead: async (f: { path: string }) => store.get(f.path) ?? "",
			create: async (path: string, content: string) => {
				if (store.has(path)) throw new Error("File already exists.");
				store.set(path, content);
			},
			modify: async (f: { path: string }, content: string) => {
				store.set(f.path, content);
			},
			process: async (f: { path: string }, fn: (c: string) => string) => {
				const out = fn(store.get(f.path) ?? "");
				store.set(f.path, out);
				return out;
			},
		},
		workspace: { openLinkText: async () => {}, getActiveFile: () => null },
		metadataCache: { getFileCache: () => null },
	};
	const plugin = new (FellowshipCompanionPlugin as unknown as new () => FellowshipCompanionPlugin)();
	plugin.app = app as unknown as App;
	plugin.settings = { ...DEFAULT_SETTINGS };
	plugin.vault = new ObsidianVault(plugin.app);
	plugin.client = {
		version: async () => {
			throw new Error("Cannot reach Ollama");
		},
	} as unknown as FellowshipCompanionPlugin["client"];
	const file = (path: string) => fileAt(path) as unknown as TFile;
	return { plugin, store, file };
}

const NOTE = "Fellowships/Meridian Science Foundation - Meridian Graduate Research Fellowship 2027.md";
const PROFILE = "citizenship: United States\ndegree: BS Physics (undergraduate)\nyear: senior\ngpa: 3.8\nfield: physics\n";

function fellowshipNote(): string {
	const fields = mergeCall(extractCall(US_FELLOWSHIP, "2026-11-07"), emptyModelCall());
	return renderFellowshipNote({ ...fields, url: "", callText: US_FELLOWSHIP, today: "2026-11-07" });
}

beforeEach(() => {
	Notice.messages = [];
});

describe("Screen eligibility writes only its own section", () => {
	it("keeps a top-level heading and the text under it that follow the screen", async () => {
		const drafts = "# Essay drafts\n\nOpening paragraph I wrote on the train.\n";
		const { plugin, store, file } = harness({ [NOTE]: fellowshipNote(), "Profile.md": PROFILE });
		await plugin.screenEligibility(file(NOTE));
		expect(store.get(NOTE)).toContain("## Eligibility screen");
		// The screen is the last section; the user adds a top-level heading and text below it.
		store.set(NOTE, store.get(NOTE)!.replace(/\s*$/, "\n\n") + drafts);
		await plugin.screenEligibility(file(NOTE));
		const after = store.get(NOTE)!;
		expect(after).toContain("# Essay drafts");
		expect(after).toContain("Opening paragraph I wrote on the train.");
		expect(after.match(/_Screened /g)).toHaveLength(1);
		// The dated lines went to the Timeline, not under the user's heading.
		expect(after.slice(after.indexOf("# Essay drafts"))).not.toContain("eligibility screened");
		expect(after.match(/eligibility screened/g)).toHaveLength(2);
	});
});

describe("Check materials writes only its own section", () => {
	it("leaves blank lines in the rest of the note as they were", async () => {
		const code = "```python\ndef stipend():\n    return 38000\n\n\ndef years():\n    return 3\n```\n";
		const poem = "First line of my notes.\n\n\n\nA line I set apart on purpose.\n";
		const { plugin, store, file } = harness({ [NOTE]: fellowshipNote() + code + "\n" + poem });
		await plugin.checkMaterials(file(NOTE));
		const after = store.get(NOTE)!;
		expect(after).toContain("- CV — missing");
		expect(after).toContain(code);
		expect(after).toContain(poem);
	});
});

describe("Lines the user typed inside a section a command rewrites", () => {
	const materials = (s: string) => sectionBody(s, "Materials")!;
	const screen = (s: string) => sectionBody(s, "Eligibility screen")!;

	it("Check materials keeps them, under the item they were typed below, and a third run changes nothing", async () => {
		const { plugin, store, file } = harness({ [NOTE]: fellowshipNote() });
		await plugin.checkMaterials(file(NOTE));
		const first = store.get(NOTE)!;
		const cv = first.split("\n").find((l) => l.startsWith("- CV — "))!;
		const sub = "    - add the October preprint before sending";
		const para = "Ask the registrar about the sealed copy.";
		const own = "- Portfolio link (optional, they said)";
		store.set(NOTE, first.replace(cv, `${cv}\n${sub}`).replace("\n\n## Letters", `\n${own}\n\n${para}\n\n## Letters`));
		expect(materials(store.get(NOTE)!)).toContain(para);
		await plugin.checkMaterials(file(NOTE));
		const second = store.get(NOTE)!;
		expect(materials(second)).toContain(`${cv}\n${sub}\n`);
		expect(materials(second)).toContain(own);
		expect(materials(second)).toContain(para);
		expect(second.match(/^- CV — /gm)).toHaveLength(1);
		await plugin.checkMaterials(file(NOTE));
		expect(materials(store.get(NOTE)!)).toBe(materials(second));
	});

	it("Check materials writes the same section again when nothing was typed in it", async () => {
		const { plugin, store, file } = harness({ [NOTE]: fellowshipNote() });
		await plugin.checkMaterials(file(NOTE));
		const first = store.get(NOTE)!;
		await plugin.checkMaterials(file(NOTE));
		const second = store.get(NOTE)!;
		expect(materials(second)).toBe(materials(first));
		// Only the second Timeline line is new.
		expect(second.replace(/\n- \d{4}-\d{2}-\d{2} — materials checked: 0 of 5 ready(?=\n\n## Notes)/, "")).toBe(first);
	});

	it("Check materials with no materials property keeps a bullet the user wrote out and does not multiply it", async () => {
		const note = fellowshipNote()
			.replace(/\nmaterials:\n(?: {2}- .*\n)+/, "\nmaterials: []\n")
			.replace(/## Materials\n\n[\s\S]*?\n\n## Letters/, "## Materials\n\n- CV\n    - two pages at most\n- Portfolio — the link is on my site\n\n## Letters");
		const { plugin, store, file } = harness({ [NOTE]: note });
		await plugin.checkMaterials(file(NOTE));
		const first = materials(store.get(NOTE)!);
		expect(first).toContain("    - two pages at most");
		expect(first).toContain("- Portfolio — the link is on my site");
		expect(first.match(/^- CV — missing/gm)).toHaveLength(1);
		expect(first).not.toContain("- two pages at most — missing");
		await plugin.checkMaterials(file(NOTE));
		await plugin.checkMaterials(file(NOTE));
		expect(materials(store.get(NOTE)!)).toBe(first);
	});

	it("Screen eligibility keeps them, and a third run changes nothing", async () => {
		const { plugin, store, file } = harness({ [NOTE]: fellowshipNote(), "Profile.md": PROFILE });
		await plugin.screenEligibility(file(NOTE));
		const first = store.get(NOTE)!;
		const verdict = screen(first).split("\n").find((l) => l.startsWith("- **"))!;
		const sub = "    - emailed the office on 9 Nov: permanent residents count";
		const para = "I think the GPA line means the last two years only.";
		store.set(NOTE, first.replace(verdict, `${verdict}\n${sub}`).replace(/\s*$/, `\n\n${para}\n`));
		expect(screen(store.get(NOTE)!)).toContain(para);
		await plugin.screenEligibility(file(NOTE));
		const second = store.get(NOTE)!;
		expect(screen(second)).toContain(`${verdict}\n${sub}\n`);
		expect(screen(second)).toContain(para);
		expect(second.match(/_Screened /g)).toHaveLength(1);
		expect(second.split("\n").filter((l) => l === verdict)).toHaveLength(1);
		await plugin.screenEligibility(file(NOTE));
		expect(screen(store.get(NOTE)!)).toBe(screen(second));
	});
});

describe("Draft letter requests", () => {
	it("keeps a column the user added to the Letters table", async () => {
		const table = "| Recommender | Asked on | Received on | My notes |\n|---|---|---|---|\n| Prof. Carr |  |  | prefers three weeks of notice |\n| Dr. Okafor | 2026-10-01 |  | ask after the conference |";
		const note = fellowshipNote().replace(/\| Recommender \| Asked on \| Received on \|\n\|---\|---\|---\|\n(?:\|  \|  \|  \|\n)+/, table + "\n");
		expect(note).toContain("prefers three weeks of notice");
		const { plugin, store, file } = harness({ [NOTE]: note });
		await plugin.draftLetterRequests(file(NOTE));
		const after = store.get(NOTE)!;
		expect(store.has("Fellowships/Letters/Prof. Carr - Meridian Graduate Research Fellowship 2027.md")).toBe(true);
		expect(after).toContain("| Prof. Carr | " + new Date().getFullYear());
		expect(after).toContain("prefers three weeks of notice");
		expect(after).toContain("| Dr. Okafor | 2026-10-01 |  | ask after the conference |");
	});
});

describe("Open the board", () => {
	const mine = "# Board\n\nMy own planning board for this term.\n\n- [ ] email the department\n";

	it("does not replace a Board.md it did not write", async () => {
		const { plugin, store } = harness({ [NOTE]: fellowshipNote(), "Fellowships/Board.md": mine });
		await plugin.openBoard();
		expect(store.get("Fellowships/Board.md")).toBe(mine);
		expect(Notice.messages.join("\n")).toMatch(/Fellowships\/Board\.md .*not .*written by Fellowship Companion/);
	});

	it("still refreshes a board it wrote, and writes one when there is none", async () => {
		const { plugin, store } = harness({ [NOTE]: fellowshipNote() });
		await plugin.openBoard();
		const first = store.get("Fellowships/Board.md")!;
		expect(first).toContain("source: board");
		store.set("Fellowships/Board.md", first + "\nstale line\n");
		await plugin.openBoard();
		expect(store.get("Fellowships/Board.md")).not.toContain("stale line");
	});

	it("never writes the calendar export over a note when the calendar path is not an .ics file", async () => {
		const { plugin, store } = harness({ [NOTE]: fellowshipNote(), "Profile.md": PROFILE });
		plugin.settings.exportIcs = true;
		plugin.settings.icsPath = "Profile.md";
		await plugin.openBoard();
		expect(store.get("Profile.md")).toBe(PROFILE);
		expect(store.get("Profile.md.ics")).toContain("BEGIN:VCALENDAR");
		expect(Notice.messages.join("\n")).toContain("Profile.md.ics");
	});
});
