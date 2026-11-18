import { describe, expect, it } from "vitest";
import { setLetterDate } from "../src/core/note";
import { appendToSection, findSections, sectionBody, splitLines, upsertSection } from "../src/core/sections";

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

describe("letters table with a column the user added", () => {
	const table = "## Letters\n\n| Recommender | Asked on | Received on | Notes |\n|---|---|---|---|\n| Prof. Carr |  |  | wants the draft \\| CV first |\n";
	it("keeps the extra cells when a date is filled in", () => {
		expect(setLetterDate(table, "Prof. Carr", "askedOn", "2026-11-07")).toContain("| Prof. Carr | 2026-11-07 |  | wants the draft \\| CV first |");
	});
});
