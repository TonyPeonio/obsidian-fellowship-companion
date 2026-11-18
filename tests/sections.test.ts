import { describe, expect, it } from "vitest";
import { setLetterDate } from "../src/core/note";
import { mergeScreening, parseProfile, renderScreening, screeningOwnLine } from "../src/core/eligibility";
import { matchMaterials, materialsOwnLine, materialsProgress, renderMaterialsSection } from "../src/core/materials";
import { appendToSection, findSections, listItems, mergeSection, mergeSectionLines, sectionBody, splitLines, upsertSection } from "../src/core/sections";

describe("sections", () => {
	const note = ["# Funder — Name", "", "## Timeline", "", "- 2026-11-07 — added", "", "## Eligibility screen", "", "_Screened 2026-11-07._", "", "# My own heading", "", "Text I wrote.", "", "## Later", "", "more", ""].join("\n");

	it("ends a section at a top-level heading, so replacing it keeps what follows", () => {
		expect(sectionBody(note, "Eligibility screen")).toBe("_Screened 2026-11-07._");
		const out = upsertSection(note, "Eligibility screen", "_Screened 2026-11-08._");
		expect(out).toBe(note.replace("2026-11-07._", "2026-11-08._"));
		const sections = findSections(splitLines(note));
		expect(sections.map((s) => s.heading)).toEqual(["Timeline", "Eligibility screen", "Later"]);
		expect(sectionBody(note, "Later")).toBe("more");
	});

	it("does not take a # line inside a code fence for a heading", () => {
		const fenced = "## Call\n\n```text\n# Apply now\n## Eligibility\nmust be enrolled\n```\n\n## Eligibility\n\n- one\n";
		expect(sectionBody(fenced, "Call")).toContain("# Apply now\n## Eligibility\nmust be enrolled");
		expect(sectionBody(fenced, "Eligibility")).toBe("- one");
	});

	it("replaces a section without touching blank lines anywhere else", () => {
		const before = "intro\n\n\n\nspaced on purpose\n\n";
		const after = "## Notes\n\n```\na\n\n\n\nb\n```\n";
		const content = `${before}## Materials\n\n- CV\n\n\n${after}`;
		const out = upsertSection(content, "Materials", "- CV — missing");
		expect(out).toBe(`${before}## Materials\n\n- CV — missing\n\n${after}`);
		// Running it again changes nothing.
		expect(upsertSection(out, "Materials", "- CV — missing")).toBe(out);
	});

	it("appends a timeline line above a top-level heading that follows the Timeline", () => {
		const content = "## Timeline\n\n- 2026-11-07 — added\n\n# Scratch\n\nmine\n";
		expect(appendToSection(content, "Timeline", "- 2026-11-08 — preparing")).toBe("## Timeline\n\n- 2026-11-07 — added\n- 2026-11-08 — preparing\n\n# Scratch\n\nmine\n");
	});
});

describe("a rewritten section keeps the lines the user typed in it", () => {
	const own = materialsOwnLine(["CV", "Transcript", "Budget"]);
	const gen = ["- CV — [[M/CV]]", "- Transcript — missing: nothing in `M` matches \"transcript\""];

	it("recognises every line the materials check and a fresh note write, and nothing else", () => {
		const names = ["CV", "Essay — 2 pages", "Writing sample", "2 letters of recommendation"];
		const matches = matchMaterials(names, [{ path: "M/CV.md", basename: "CV", extension: "md", folder: "M" }, { path: "M/cv old.pdf", basename: "cv old", extension: "pdf", folder: "M" }]);
		// Recognised by shape alone: none of these names is in the list `own` was built with, except CV.
		for (const letters of [{ received: 0, total: 0 }, { received: 1, total: 2 }]) expect(renderMaterialsSection(matches, "M", letters).split("\n").map(own)).toEqual(names);
		expect(own(renderMaterialsSection([], "M", { received: 0, total: 0 }))).toBeDefined();
		expect(own("_No required materials found. Add them under `materials:` in the properties and run Check materials._")).toBeDefined();
		expect(own("- Budget")).toBe("Budget");
		expect(own("- [x] CV — [[M/CV]]")).toBe("CV");
		for (const mine of ["- Portfolio", "    - CV — [[M/CV]]", "- CV — [[M/CV]] but the old one", "- CV — missing the new paper", "- CV — missing: nothing in `M` matches \"cv\" or \"resume\" (asked Jane for it)", "- 2 letters — 1 of 2 received, Carr's is late","- CV — ask Jane", "Budget", "* Budget", "_No required materials, I think_"]) expect(own(mine), mine).toBeUndefined();
	});

	it("recognises every line the eligibility screen writes, and nothing else", () => {
		const profile = parseProfile("citizenship: United States\ngpa: 3.8\n");
		const criteria = ["Applicants must be U.S. citizens.", 'Applicants must show "exceptional" promise.', "Something no rule covers at all."];
		const model = new Map([[2, { verdict: "check" as const, reason: 'the profile does not say "exceptional".' }]]);
		for (const m of [null, model, new Map()]) {
			const section = renderScreening(mergeScreening(criteria, profile, m), { today: "2026-11-18", profilePath: "People/Profile.md", model: m ? "qwen3.5:9b" : null, dropped: m ? 1 : 0 });
			for (const line of section.split("\n").filter((l) => l !== "")) expect(screeningOwnLine(line), line).toBeDefined();
		}
		for (const line of renderScreening([], { today: "2026-11-18", profilePath: "Profile.md", model: null, dropped: 2 }).split("\n").filter((l) => l !== "")) expect(screeningOwnLine(line), line).toBeDefined();
		expect(screeningOwnLine('- **check** — "Applicants must be U.S. citizens." — profile citizenship is "United States" _(rule)_')).toBe("Applicants must be U.S. citizens.");
		for (const mine of ['- **check** — "Applicants must be U.S. citizens." — fine _(rule)_ and the office confirmed it', "- **check** — my own line", "_Screened by me last week._", "    - a note"]) expect(screeningOwnLine(mine), mine).toBeUndefined();
	});

	it("keeps typed lines below the generated line they followed", () => {
		const old = ["", "- CV", "    - add the preprint", "", "- Transcript", "My own paragraph.", ""];
		const out = mergeSectionLines(old, gen, own);
		expect(out).toEqual(["- CV — [[M/CV]]", "    - add the preprint", "", "- Transcript — missing: nothing in `M` matches \"transcript\"", "My own paragraph."]);
		expect(mergeSectionLines(["", ...out, ""], gen, own)).toEqual(out);
	});

	it("keeps lines typed above the list at the top, and lines of an item that is no longer listed at the end", () => {
		const old = ["", "Sent the first batch on Monday.", "", "- CV — [[M/CV]]", "- Budget — missing: nothing in `M` matches \"budget\"", "  the template is on the funder's site", "- Transcript", ""];
		const out = mergeSectionLines(old, gen, own);
		expect(out).toEqual(["Sent the first batch on Monday.", "", "- CV — [[M/CV]]", "- Transcript — missing: nothing in `M` matches \"transcript\"", "", "  the template is on the funder's site"]);
		expect(mergeSectionLines(["", ...out, ""], gen, own)).toEqual(out);
	});

	it("writes only the generated lines when the section holds nothing else", () => {
		expect(mergeSectionLines(["", "- [ ] CV — missing: nothing in `M` matches \"cv\" or \"resume\"", "- Transcript — [[M/T.pdf]]", "", ""], gen, own)).toEqual(gen);
		const note = "intro\n\n## Materials\n\n- CV\n- Transcript\n\n## Letters\n\nrow\n";
		expect(mergeSection(note, "Materials", gen.join("\n"), own)).toBe(upsertSection(note, "Materials", gen.join("\n")));
		expect(mergeSection("intro\n", "Materials", gen.join("\n"), own)).toBe(upsertSection("intro\n", "Materials", gen.join("\n")));
	});

	it("does not count a note typed under a material as a material", () => {
		expect(materialsProgress("- CV — [[M/CV]]\n    - add the preprint\n- Transcript — missing: nothing in `M` matches \"transcript\"")).toEqual({ ready: 1, total: 2 });
		expect(listItems("- CV\n    - a note\n1. Budget", true)).toEqual(["CV", "Budget"]);
		expect(listItems("- CV\n    - a note")).toEqual(["CV", "a note"]);
	});
});

describe("letters table with a column the user added", () => {
	const table = "## Letters\n\n| Recommender | Asked on | Received on | Notes |\n|---|---|---|---|\n| Prof. Carr |  |  | wants the draft \\| CV first |\n";
	it("keeps the extra cells when a date is filled in", () => {
		expect(setLetterDate(table, "Prof. Carr", "askedOn", "2026-11-07")).toContain("| Prof. Carr | 2026-11-07 |  | wants the draft \\| CV first |");
	});
});
