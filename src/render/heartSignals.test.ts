import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as ModelIndex from "@explain/ModelIndex";
import { FAST_PATHS, SLOW_PATHS, heartViewSupport } from "./heartSignals";

// every model of a scenario by name, including the ones nested in composites
const dir = path.resolve("explain-engine/model_definitions");
function modelsOf(file: string): Record<string, any> {
  const out: Record<string, any> = {};
  const walk = (ms: Record<string, any>) => {
    for (const [k, m] of Object.entries(ms)) {
      out[k] = m;
      if (m.components && !Array.isArray(m.components)) walk(m.components);
    }
  };
  walk(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")).model_definition.models);
  return out;
}

describe("heart view signals in the shipped scenarios", () => {
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json")) {
    it(file, () => {
      const models = modelsOf(file);
      const why = heartViewSupport(models);
      if (/^(tof|hlhs)/.test(file)) return expect(why).not.toBe("");
      expect(why).toBe("");
      for (const p of [...FAST_PATHS, ...SLOW_PATHS]) {
        const [m, ...rest] = p.split(".");
        expect(models[m], p).toBeDefined();
        // a file does not store every read-out: what it lacks must exist on a fresh model of that type
        const Type = Object.values(ModelIndex as Record<string, any>).find((c) => c.model_type === models[m].model_type);
        const value = (o: any) => rest.reduce((v: any, k) => v?.[k], o);
        expect(value(models[m]) ?? value(new Type({ models: {} }, m)), p).toBeTypeOf("number");
      }
    });
  }
});
