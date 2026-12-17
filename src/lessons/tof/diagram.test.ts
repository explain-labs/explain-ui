import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import tofLesson from "./lesson";
import { imageUrl } from "@/lessons/index";

// The ToF lesson points at diagram components by name; the scenario's diagram (built by the engine's
// _make_tof.mjs teaching simplification) must still have every one of them.
describe("the ToF lesson diagram", () => {
  const file = path.resolve(__dirname, "../../../explain-engine/model_definitions", `${tofLesson.scenario}.json`);
  const components = JSON.parse(fs.readFileSync(file, "utf8")).diagram_definition.components;

  it("has every name the lesson highlights", () => {
    for (const step of tofLesson.steps)
      for (const name of step.diagramHighlight ?? []) expect(components[name], `${step.id}: ${name}`).toBeDefined();
  });
  it("connects only components that exist", () => {
    for (const [name, c] of Object.entries<any>(components)) {
      if (c.type !== "Connector") continue;
      expect(components[c.dbcFrom], `${name} from ${c.dbcFrom}`).toBeDefined();
      expect(components[c.dbcTo], `${name} to ${c.dbcTo}`).toBeDefined();
    }
  });
});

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
