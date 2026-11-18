import { describe, expect, it } from "vitest";
import { groundedCriteria } from "../src/core/eligibility";

describe("grounding criteria in a call that is not written in Latin letters", () => {
	it("keeps a criterion that is in the call, word for word", () => {
		const call = "Стипендия для аспирантов.\n\nТребования\n- Заявитель должен быть гражданином Российской Федерации.\n- Возраст до 35 лет.\n";
		const listed = ["Заявитель должен быть гражданином Российской Федерации.", "Заявитель должен иметь учёную степень."];
		expect(groundedCriteria(listed, call)).toEqual({ kept: [listed[0]], dropped: 1 });
	});
	it("still ignores case, punctuation and accents-as-written in Latin text", () => {
		const call = "Les candidats doivent être inscrits dans une université française.";
		expect(groundedCriteria(["les candidats doivent ÊTRE inscrits, dans une université française"], call).dropped).toBe(0);
	});
});
