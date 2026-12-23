import { describe, expect, it } from "vitest";
import { REF, outline } from "./heartGeometry";
import { STREAMS, flowOf, streaks, streamLines, travel } from "./heartStreams";

const open = { ...REF, ductAo: 0.4, ductPa: 0.3, fo: 0.2, vsd: 0.3 };
describe("heart streams", () => {
  it("gives every stream a line, and a closed shunt none", () => {
    const all = streamLines(outline(open));
    for (const s of STREAMS) {
      // rvao/coronary belong to tof and hlhs; the anomalous pulmonary venous route only to tapvc, the collaterals to PA-VSD
      if (["rvao", "coronary", "confluence", "anomalousVein"].includes(s.id) || s.id.startsWith("mapca")) expect(all[s.id], s.id).toBeUndefined();
      else expect(all[s.id]!.line.length, s.id).toBeGreaterThan(2);
    }
    const shut = streamLines(outline(REF));
    expect([shut.duct, shut.fo, shut.vsd]).toEqual([undefined, undefined, undefined]);
  });
  it("follows the ways out of the heart that each malformation leaves open", () => {
    const tof = streamLines(outline({ ...open, anatomy: "tof" }));
    expect(tof.rvao && tof.lvot && tof.rvot && tof.paTrunk).toBeTruthy();
    const pa = streamLines(outline({ ...open, anatomy: "tof", rvot: 0 }));
    expect([pa.rvot, pa.paTrunk]).toEqual([undefined, undefined]);
    // tapvc: the pulmonary veins drain the other way, into a confluence and one long vein to the cava
    const tapvc = streamLines(outline({ ...open, anatomy: "tapvc", pvc: 0.66, pvcLumen: 0.23 }));
    expect(tapvc.confluence && tapvc.anomalousVein).toBeTruthy();
    expect(tapvc.pvLeftUp && tapvc.pvRightLow).toBeTruthy();
    expect(pa.rvao && pa.paLeft).toBeTruthy();
    // PA-VSD with collaterals: one line per collateral drawn, and none in the absent central arteries
    const dual = streamLines(outline({ ...open, anatomy: "tof", rvot: 0, mapcaR: [0.14, 0], mapcaL: [0.14, 0] }));
    expect(dual.mapcaR0 && dual.mapcaL0 && dual.paLeft && dual.paRight).toBeTruthy();
    expect([dual.mapcaR1, dual.mapcaL1]).toEqual([undefined, undefined]);
    const only = streamLines(outline({ ...open, anatomy: "tof", rvot: 0, ductAo: 0, ductPa: 0, mapcaR: [0.16, 0.16], mapcaL: [0.16, 0.16], centralPa: false }));
    expect(only.mapcaR0 && only.mapcaR1 && only.mapcaL0 && only.mapcaL1).toBeTruthy();
    expect([only.paLeft, only.paRight, only.duct]).toEqual([undefined, undefined, undefined]);
    // they leave the descending aorta and run out to the hilum on the side of their lung (R = picture left)
    expect(only.mapcaR0!.line.at(-1)!.x).toBeLessThan(200);
    expect(only.mapcaL0!.line.at(-1)!.x).toBeGreaterThan(900);
    const hlhs = streamLines(outline({ ...open, anatomy: "hlhs", vsd: 0 }));
    expect([hlhs.mitral, hlhs.lvot, hlhs.ascending]).toEqual([undefined, undefined, undefined]);
    expect(hlhs.coronary!.line[0].y).toBeLessThan(hlhs.coronary!.line.at(-1)!.y); // down towards the valve
  });
  it("runs the shunt lines from left to right", () => {
    const l = streamLines(outline(open));
    for (const id of ["fo", "vsd"] as const) expect(l[id]!.line[0].x, id).toBeGreaterThan(l[id]!.line.at(-1)!.x);
    expect(l.duct!.line[0].y).toBeLessThan(l.duct!.line.at(-1)!.y); // aorta on top
  });
  it("moves further in a narrow lumen and back with a reversed flow", () => {
    expect(travel(1e-4, 12, 40)).toBeCloseTo(4 * travel(1e-4, 12, 80));
    expect(travel(-1e-4, 12, 40)).toBeLessThan(0);
  });
  it("adds up the resistors of a stream", () => {
    const fo = STREAMS.find((s) => s.id === "fo")!;
    expect(flowOf(fo, (p) => (p === "LA_RAIVCI.flow" ? 0.002 : p === "LA_RASVC.flow" ? 0.001 : NaN))).toBeCloseTo(0.003);
  });
  it("keeps the tail of a streak inside the vessel", () => {
    const l = { line: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }], width: 40, width2: 40 };
    for (const step of [20, -20]) for (let o = 0; o < 100; o += 7) for (const s of streaks(l, o, step)) {
      expect(s.x + s.dx).toBeGreaterThanOrEqual(-1e-9);
      expect(s.x + s.dx).toBeLessThanOrEqual(100 + 1e-9);
    }
  });
  it("keeps the streaks on the line however far they moved", () => {
    const l = streamLines(outline(open)).arch!;
    for (const offset of [0, -12345, 98765]) for (const s of streaks(l, offset, 5)) expect(Number.isFinite(s.x + s.y + s.dx) && s.fade >= 0).toBe(true);
  });
});
