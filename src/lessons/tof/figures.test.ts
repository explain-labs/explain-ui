import { describe, expect, it } from "vitest";
import tofLesson from "./lesson";
import { imageUrl } from "@/lessons/index";

// The Anatomy tab's drawings: every file is bundled, every legend line is in both languages,
// and each carries the source's citation (CC BY-NC-ND requires attribution).
describe("the ToF lesson figures", () => {
  it("are bundled, bilingual and credited", () => {
    expect(tofLesson.figures?.length).toBeGreaterThan(0);
    for (const f of tofLesson.figures ?? []) {
      expect(imageUrl(tofLesson.id, f.file), f.file).toBeDefined();
      for (const l of f.legend ?? []) {
        expect(typeof l.text === "object" && l.text.nl && l.text.en, `${f.file} ${l.nr}`).toBeTruthy();
      }
      expect(f.credit?.text).toMatch(/chd-diagrams\.com.*New Media Center of the University of Basel/);
    }
  });
});
