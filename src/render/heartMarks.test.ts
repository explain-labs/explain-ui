import { describe, expect, it } from "vitest";
import { REF, outline } from "./heartGeometry";
import { markOf } from "./heartMarks";
import { HEART_NL } from "./heartNames";
import { PHASE_NAME, flowList, BeatMeter } from "./heartReadouts";
import { heartViewSupport } from "./heartSignals";
import { listLessons } from "@/lessons/index";

const normal = outline(REF);
const tof = outline({ ...REF, anatomy: "tof", rvot: 0.29, vsd: 0.65 });
const hlhs = outline({ ...REF, anatomy: "hlhs" });

describe("lesson pointers in the heart", () => {
  it("point at what is there and skip what is not", () => {
    for (const o of [normal, tof, hlhs])
      for (const n of ["LA", "RA", "LV", "RV", "DA", "FO", "RV_PA"]) expect(markOf(n, o), n).not.toBeNull();
    expect([markOf("VSD", tof), markOf("RV_AA", tof)]).not.toContain(null);
    expect([markOf("VSD", normal), markOf("RV_AA", normal), markOf("VSD", hlhs), markOf("LUNG", normal)]).toEqual([null, null, null, null]);
    expect(markOf("VSD", outline({ ...REF, vsd: 0.3 }))).not.toBeNull();
  });
  it("keep their captions apart", () => {
    const marks = ["LA", "RA", "LV", "RV", "DA", "FO", "VSD", "RV_AA", "RV_PA"].map((n) => markOf(n, tof)!);
    for (const side of ["left", "right"]) {
      const ys = marks.filter((m) => m.side === side).map((m) => m.y).sort((a, b) => a - b);
      ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeGreaterThanOrEqual(70));
    }
  });
  it("know every name a lesson with the heart points at", () => {
    const lessons = listLessons().filter((l) => l.layout?.centre?.includes("heart"));
    expect(lessons.map((l) => l.id).sort()).toEqual(["neonatal-shock", "tof"]);
    for (const l of lessons)
      for (const s of l.steps) for (const n of s.diagramHighlight ?? []) expect(markOf(n, tof), `${l.id} ${s.id}: ${n}`).not.toBeNull();
  });
});

describe("Dutch texts of the heart view", () => {
  it("cover the phases, the flows and the messages", () => {
    const open = (p: string) => (/diameter|flows/.test(p) ? 2 : NaN);
    const flows = (["normal", "tof", "hlhs"] as const).flatMap((a) => flowList(open, new BeatMeter(), 3.5, a).map((i) => i.label));
    for (const text of [...Object.values(PHASE_NAME), ...flows, heartViewSupport({})]) expect(HEART_NL[text], text).toBeDefined();
  });
});
