import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGRAM_LABELS } from "./diagramLabels";

// Learners see abbreviations (AAR, PV, RUB …) on the lesson diagram; the legend and the
// hover/tap tooltip explain them from DIAGRAM_LABELS. Every abbreviated compartment the
// lesson scenarios draw needs a full name there, in both languages.
const LESSON_SCENARIOS = ["tof_severe", "term_neonate_72h"];
const DEVICE_PREFIXES = ["ECLS_", "PL"]; // device groups, hidden in lessons

describe("diagram full names", () => {
  for (const scenario of LESSON_SCENARIOS) {
    it(`cover every abbreviation in ${scenario}`, () => {
      const file = path.resolve(__dirname, "../../explain-engine/model_definitions", `${scenario}.json`);
      const comps = JSON.parse(fs.readFileSync(file, "utf8")).diagram_definition.components;
      for (const [name, c] of Object.entries<any>(comps)) {
        if (c.type === "Connector" || c.type === "Device") continue;
        if (DEVICE_PREFIXES.some((p) => name.startsWith(p))) continue;
        const label = String(c.label ?? "").trim();
        if (!label || /\s/.test(label)) continue; // no label, or already words (UPPER BODY)
        const full = DIAGRAM_LABELS[name];
        expect(typeof full === "object" && full.nl && full.en, `${scenario}: ${name} (${label})`).toBeTruthy();
      }
    });
  }
});
