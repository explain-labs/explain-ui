import { describe, expect, it } from "vitest";
import { BeatMeter, flowList, labelsOf, measured, phaseOf, so2Of, type Phase } from "./heartReadouts";
import { STREAMS } from "./heartStreams";

const from = (o: Record<string, number>) => (p: string) => o[p] ?? NaN;
const duct = STREAMS.findIndex((s) => s.id === "duct");
// beats of 0.5 s at 5 ms: duct 10 mL/s forward for 0.3 s, then 5 mL/s back for 0.2 s
function fill(beats: number) {
  const m = new BeatMeter();
  for (let i = 0; i < beats * 100 + 1; i++) {
    const n = i % 100;
    const v = STREAMS.map(() => 0);
    v[duct] = (n < 60 ? 0.01 : -0.005) * 0.005;
    m.add(0.005, n * 10, n ? 60 : 6, n ? 30 : 4, v);
  }
  return m;
}

describe("heart read-outs", () => {
  it("measures both directions of a shunt over whole beats", () => {
    const f = fill(14).flow("duct")!;
    expect(f.forward).toBeCloseTo(0.006, 6);
    expect(f.back).toBeCloseTo(0.002, 6);
    expect(f.net).toBeCloseTo(0.004, 6);
  });
  it("reads the end-diastolic pressure at the start of the beat", () => {
    expect(fill(3).edp).toEqual({ lv: 6, rv: 4 });
  });
  it("has no flow before a whole beat", () => {
    expect(new BeatMeter().flow("duct")).toBeNull();
    expect(fill(1).flow("duct")).toBeNull();
  });
  it("lists open shunts only, with both directions when bidirectional", () => {
    const read = from({ "Monitor.flows.lvo": 0.7, "Monitor.flows.rvo": 0.6, "Pda.diameter_ao": 3, "Pda.diameter_pa": 2, "Shunts.diameter_fo": 0 });
    const items = flowList(read, fill(14), 3.5);
    expect(items[0]).toEqual({ label: "LV output", value: "200 mL/kg/min" });
    expect(items[2]).toEqual({ label: "Duct", value: "69 mL/kg/min L→R", note: "103 L→R, 34 R→L" });
    expect(items.some((i) => /ovale|VSD/.test(i.label))).toBe(false);
    expect(flowList(read, null, 70)[0].value).toBe("0.7 L/min");
  });
  it("lists every way out of the heart in Fallot, and no LV in HLHS", () => {
    const m = new BeatMeter();
    const q: Record<string, number> = { lvot: 0.6, rvao: 0.4, ascending: 1, rvot: 0.2, duct: 0.4, paLeft: 0.3, paRight: 0.3 }; // L/min
    const v = STREAMS.map((s) => ((q[s.id] ?? 0) / 60) * 0.005);
    for (let i = 0; i < 301; i++) m.add(0.005, i % 100, 60, 60, v);
    const read = from({ "Pda.diameter_ao": 2, "Pda.diameter_pa": 2, "Monitor.flows.rvo": 1.2 });
    const tof = flowList(read, m, 4, "tof");
    expect(tof.map((i) => i.label)).toEqual(["LV to aorta", "RV to aorta", "RV to PA", "Duct", "Qp:Qs"]);
    expect(tof.slice(0, 3).map((i) => i.value)).toEqual(["150 mL/kg/min", "100 mL/kg/min", "50 mL/kg/min"]);
    expect(tof.at(-1)!.value).toBe("1.0"); // 0.6 / (1 - 0.4)
    const onEcmo = flowList((p) => (p === "Ecls.flow_avg" ? 0.4 : read(p)), m, 4, "tof");
    expect(onEcmo.at(-1)).toEqual({ label: "ECMO", value: "100 mL/kg/min" }); // in the place of Qp:Qs
    expect(onEcmo.some((i) => i.label === "Qp:Qs")).toBe(false);
    expect(flowList(read, m, 4, "hlhs")[0].label).toBe("RV output");
    expect(labelsOf(() => NaN, { lv: 5, rv: 5 }, "hlhs").lv).toBeUndefined();
  });
  it("shows the blind RV of pulmonary atresia by what it regurgitates, not by an output", () => {
    const m = new BeatMeter();
    const tri = STREAMS.findIndex((s) => s.id === "tricuspid");
    // 0.5 s beats: 1.2 L/min into the RV for 0.3 s, then the same volume back for 0.2 s (net zero)
    for (let i = 0; i < 301; i++) {
      const v = STREAMS.map(() => 0);
      v[tri] = ((i % 100 < 60 ? 1.2 : -1.8) / 60) * 0.005;
      m.add(0.005, i % 100, 60, 60, v);
    }
    const items = flowList(from({ "Monitor.flows.lvo": 1.1 }), m, 3.5, "paivs");
    expect(items.map((i) => i.label).slice(0, 2)).toEqual(["LV output", "Tricuspid regurgitation"]);
    expect(items[1].value).toBe("206 mL/kg/min"); // 1.8 L/min for 0.2 of every 0.5 s = 0.72 L/min
    expect(items.some((i) => i.label === "RV output")).toBe(false);
  });
  it("takes a stale saturation from the O2 content", () => {
    const hb = Object.fromEntries(["AA", "LV"].map((k) => [`${k}.solutes.hemoglobin`, 10]));
    expect(so2Of("lv", from({ ...hb, "AA.so2": 97, "AA.to2": 9.6, "LV.to2": 9.6, "LV.so2": 12 }))).toBeCloseTo(97);
  });
  it("leaves a dash for what is unknown", () => {
    expect(labelsOf(() => NaN, { lv: NaN, rv: NaN }).lv).toEqual({ name: "LV", pressure: "–/–", saturation: "–%" });
  });
  it("takes the monitor's zeros for unknown until the first beat", () => {
    const read = from({ "Monitor.flows.lvo": 0, "Shunts.diameter_fo": 0 });
    expect(measured(read, new BeatMeter())("Monitor.flows.lvo")).toBeNaN();
    expect(measured(read, new BeatMeter())("Shunts.diameter_fo")).toBe(0);
    expect(measured(read, fill(3))("Monitor.flows.lvo")).toBe(0); // a real zero, as in asystole
  });
  it("walks through the phases in order", () => {
    let p: Phase = "filling";
    const seen = [[1, 0], [0, 0], [0, 1], [0, 0], [0.5, 0]].map(([m, a]) => (p = phaseOf(m, a, p)));
    expect(seen).toEqual(["filling", "contraction", "ejection", "relaxation", "filling"]);
  });
});
