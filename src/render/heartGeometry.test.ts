import { describe, expect, it } from "vitest";
import { REF, area, outline, valve, type ValveName } from "./heartGeometry";

describe("heart geometry", () => {
  it("makes a chamber larger when it fills", () => {
    for (const [k, c] of [["lv", "lv"], ["rv", "rv"], ["la", "la"], ["ra", "ra"]] as const) {
      const areas = [0.7, 0.85, 1, 1.15].map((f) => area(outline({ ...REF, [k]: REF[k] * f })[c]));
      expect([...areas].sort((a, b) => a - b), k).toEqual(areas);
      expect(areas[0], k).toBeLessThan(areas[3] * 0.8);
    }
  });
  it("thickens the ventricular wall as the cavity empties", () => {
    expect(outline({ ...REF, lv: 1.2 }).lvWall).toBeGreaterThan(outline(REF).lvWall);
  });
  it("shuts the leaflets at 0 and opens them at 1", () => {
    for (const n of ["mitral", "tricuspid", "aortic", "pulmonary"] as ValveName[]) {
      const ring = valve(n, 0);
      const width = Math.hypot(ring.a.x - ring.b.x, ring.a.y - ring.b.y);
      expect(ring.gap, n).toBeLessThan(0.01 * width);
      expect(valve(n, 1).gap, n).toBeGreaterThan(0.7 * width);
    }
  });
  it("shapes the leaflets like the real ones", () => {
    const len = (l: { x: number; y: number }[]) => l.reduce((s, p, i) => (i ? s + Math.hypot(p.x - l[i - 1].x, p.y - l[i - 1].y) : 0), 0);
    const along = (v: ReturnType<typeof valve>, p: { x: number; y: number }) => (p.x - v.a.x) * v.flow.x + (p.y - v.a.y) * v.flow.y;
    for (const n of ["mitral", "tricuspid"] as ValveName[]) {
      const [a, b] = valve(n, 0).leaflets;
      expect(len(a), n).toBeGreaterThan(1.2 * len(b)); // the anterior leaflet is the longer one
    }
    for (const n of ["aortic", "pulmonary"] as ValveName[]) {
      const v = valve(n, 0);
      const d = v.leaflets[0].map((p) => along(v, p));
      expect(Math.min(...d), n).toBeLessThan(0); // the belly sags to the ventricle
      expect(d[d.length - 1], n).toBeGreaterThan(0); // the edges point into the artery
    }
    for (const n of ["mitral", "aortic"] as ValveName[])
      for (const z of [0.3, 0.6, 1]) expect(len(valve(n, z).leaflets[0]), n).toBeCloseTo(len(valve(n, 0).leaflets[0]), 0);
  });
  it("keeps the pulmonary valve square to its artery and as wide, at any size", () => {
    for (const pa of [1.2, REF.pa, 1.9]) {
      const o = outline({ ...REF, pa });
      const { a, b, flow } = o.valves.pulmonary;
      const [p, q] = o.paMain.line;
      expect(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - o.paMain.width)).toBeLessThan(3);
      expect(((q.x - p.x) * flow.x + (q.y - p.y) * flow.y) / Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(1, 3);
    }
  });
  it("moves the septum to the right ventricle for a positive deflection", () => {
    const x = (septum: number) => outline({ ...REF, septum }).septumMid.x;
    expect(x(0.5)).toBeLessThan(x(0)); // the RV is on the left of the picture
    expect(x(-0.5)).toBeGreaterThan(x(0));
  });
  it("shows the duct and the defects at their size, and nothing when closed", () => {
    const shut = outline(REF);
    expect([shut.duct, shut.fo, shut.vsd]).toEqual([null, null, null]);
    const open = outline({ ...REF, ductAo: 0.4, ductPa: 0.2, fo: 0.12, vsd: 0.3 });
    expect(open.duct!.width).toBeCloseTo(2 * open.duct!.width2);
    expect(open.vsd!.width).toBeGreaterThan(open.fo!.width);
  });
  it("puts the duct between the underside of the arch, just past its top, and the bifurcation", () => {
    const o = outline({ ...REF, ductAo: 0.4, ductPa: 0.3 });
    const [ao, pa] = [o.duct!.line[0], o.duct!.line.at(-1)!];
    const xs = o.aorta.line.map((p) => p.x);
    const along = (ao.x - Math.min(...xs)) / (Math.max(...xs) - Math.min(...xs));
    expect(along).toBeGreaterThan(0.5);
    expect(along).toBeLessThan(0.75);
    const off = (t: { line: { x: number; y: number }[] }, p: { x: number; y: number }) =>
      Math.min(...t.line.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
    expect(off(o.aorta, ao)).toBeLessThan(o.aorta.width / 2);
    expect(off(o.paMain, pa)).toBeLessThan(o.paMain.width / 2);
    expect(Math.abs(ao.x - pa.x)).toBeLessThan(0.25 * (pa.y - ao.y)); // nearly vertical
  });
  it("draws something finite without any values", () => {
    const o = outline({ ...REF, lv: NaN, rv: 0, la: -1, ra: NaN, ao: NaN, pa: NaN, septum: NaN, mitral: NaN });
    for (const p of [...o.lv, ...o.rv, ...o.la, ...o.ra, ...o.aorta.line]) expect(Number.isFinite(p.x + p.y)).toBe(true);
  });
  it("opens both ventricles into the overriding aorta, with the crest a defect's width below it", () => {
    const o = outline({ ...REF, anatomy: "tof", rvot: 0.29, vsd: 0.65 });
    const { a, b } = o.valves.aortic;
    expect(a.x).toBeLessThan(o.override!.crestL.x); // reaches over the RV side of the septum
    expect(b.x).toBeGreaterThan(o.override!.crestR.x);
    const crest = (vsd: number) => outline({ ...REF, anatomy: "tof", rvot: 0.29, vsd }).override!.crestL.y;
    expect(crest(0.65)).toBeGreaterThan(crest(0.3));
    expect(o.paTrunk!.width).toBeLessThan(o.paTrunk!.width2);
    expect(o.rvWall).toBeGreaterThan(outline(REF).rvWall * 1.5);
    expect(outline({ ...REF, anatomy: "tof", rvot: 0, vsd: 0.65 }).atresia.pulmonary).toBe(true);
  });
  it("keeps the rudimentary LV of hlhs small and still", () => {
    const o = (lv: number) => outline({ ...REF, anatomy: "hlhs", lv });
    expect(area(o(1.7).lv)).toBeLessThan(0.2 * area(outline(REF).lv));
    expect(o(1.2).lv).toEqual(o(1.7).lv);
    expect(o(1.7).aortaRoot!.width).toBeLessThan(0.4 * o(1.7).aorta.width);
  });
});
