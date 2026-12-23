import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as ModelIndex from "@explain/ModelIndex";
import { FAST_PATHS, SLOW_PATHS, buildOf, heartViewSupport, shapeOf, shuntsOf } from "./heartSignals";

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
      expect(why).toBe("");
      const anatomy = file.startsWith("tof") || file.startsWith("pavsd") ? "tof" : file === "hlhs.json" ? "hlhs" : file.startsWith("tapvc") ? "tapvc" : file.startsWith("paivs") ? "paivs" : "normal";
      const arch = file === "iaa.json" ? "interrupted" : file === "coarctation.json" ? "coarctation" : "normal";
      expect(buildOf(models)).toEqual({
        anatomy,
        pulmonaryAtresia: file === "tof_pa.json" || file.startsWith("paivs") || file.startsWith("pavsd"),
        arch,
        // the Darling type comes from the channel's declared outlet, so only the cardiac patient is true
        pvcCardiac: file === "tapvc_cardiac.json",
        pvcInfra: file.startsWith("tapvc_infracardiac"),
        // only the collateral-only PA-VSD has no central pulmonary arteries
        centralPa: file !== "pavsd_mapca.json",
      });
      for (const p of [...FAST_PATHS, ...SLOW_PATHS]) {
        const [m, ...rest] = p.split(".");
        if (anatomy === "hlhs" && m === "IVS") continue; // no septum between two working ventricles
        if (m === "Coarctation" && !models[m]) continue; // only the arch-obstruction patients carry a shelf
        if (m === "Tapvc" && !models[m]) continue; // only the TAPVC patients carry an anomalous channel
        if (m.startsWith("MAPCA") && !models[m]) continue; // only the PA-VSD patients carry collaterals, by these names
        expect(models[m], p).toBeDefined();
        // a file does not store every read-out: what it lacks must exist on a fresh model of that type
        const Type = Object.values(ModelIndex as Record<string, any>).find((c) => c.model_type === models[m].model_type);
        const value = (o: any) => rest.reduce((v: any, k) => v?.[k], o);
        expect(value(models[m]) ?? value(new Type({ models: {} }, m)), p).toBeTypeOf("number");
      }
    });
  }
  it("narrows the isthmus of the coarctation and leaves the normal arch alone", () => {
    const lumen = (n: string) => {
      const models = modelsOf(`${n}.json`);
      const read = (p: string) => p.split(".").reduce((o: any, k) => o?.[k], models) as number;
      return shapeOf(read, 12.2, shuntsOf(read, 12.2), buildOf(models)).isthmus * 12.2;
    };
    expect(lumen("coarctation")).toBeGreaterThan(0);
    expect(lumen("term_neonate_72h")).toBe(0);
    expect(buildOf(modelsOf("iaa.json")).arch).toBe("interrupted");
    expect(buildOf(modelsOf("coarctation.json")).arch).toBe("coarctation");
    expect(buildOf(modelsOf("term_neonate_72h.json")).arch).toBe("normal");
  });
  it("shows the outflow tract narrower with every grade of Fallot", () => {
    const rvot = ["tof_pink", "tof", "tof_severe", "tof_pa"].map((n) => {
      const models = modelsOf(`${n}.json`);
      const read = (p: string) => p.split(".").reduce((o: any, k) => o?.[k], models) as number;
      return shapeOf(read, 12.2, shuntsOf(read, 12.2), buildOf(models)).rvot * 12.2;
    });
    [5.02, 3.51, 1.67, 0].forEach((d, i) => expect(rvot[i]).toBeCloseTo(d, 1));
  });
  it("finds the collaterals of PA-VSD in their places, and none in other patients", () => {
    const places = (n: string) => {
      const models = modelsOf(`${n}.json`);
      const read = (p: string) => p.split(".").reduce((o: any, k) => o?.[k], models) as number;
      const s = shuntsOf(read, 12.2);
      return [...s.mapcaR, ...s.mapcaL].map((d) => +(d * 12.2).toFixed(2));
    };
    expect(places("pavsd_mapca_duct")).toEqual([1.5, 0, 1.5, 0]); // one per lung, the lower places
    expect(places("pavsd_mapca")).toEqual([1.7, 1.7, 1.7, 1.7]); // two per lung
    expect(places("tof_pa")).toEqual([0, 0, 0, 0]);
  });
});
