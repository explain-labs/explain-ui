import { describe, expect, it } from "vitest";
import { REF, area, coneWidth, hiddenRuns, outline, valve, wavy, type ValveName } from "./heartGeometry";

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
  it("draws pulmonary atresia with an intact septum as a blind, thick RV under a thin trunk", () => {
    const normal = outline(REF);
    const o = outline({ ...REF, anatomy: "paivs", vsd: 0 });
    expect(o.atresia.pulmonary).toBe(true);
    expect(o.valvePlate).toBe(true);
    expect(o.vsd).toBeNull();
    expect(o.override).toBeNull();
    expect(o.rvWall).toBeGreaterThan(normal.rvWall);
    expect(o.paTrunk).not.toBeNull();
    expect(o.paTrunk!.width).toBeLessThan(o.paTrunk!.width2); // hypoplastic at the valve plate, wider at the branches
    expect(o.paMain.width).toBeLessThan(normal.paMain.width); // thin branches
    // the RV outflow still reaches the (shut) pulmonary ring: membranous atresia, not a muscular one
    const ring = o.valves.pulmonary;
    expect(Math.hypot(ring.a.x - ring.b.x, ring.a.y - ring.b.y)).toBeLessThan(40);
    // a small tricuspid valve (the small-RV type, TV/MV 0.55) draws a small ring; a normal one is never enlarged
    const width = (tv: number) => { const t = outline({ ...REF, anatomy: "paivs", tv }).valves.tricuspid; return Math.hypot(t.a.x - t.b.x, t.a.y - t.b.y); };
    expect(width(0.55) / width(0.95)).toBeCloseTo(0.55 / 0.95, 2);
    expect(width(1.23)).toBeCloseTo(width(0.95), 6);
    expect(width(0)).toBeCloseTo(width(0.95), 6); // unknown: drawn normal
    // tof_pa, by contrast, has no plate: its outflow is a muscular channel under the trunk
    expect(outline({ ...REF, anatomy: "tof", rvot: 0, vsd: 0.4 }).valvePlate).toBe(false);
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
  it("draws hlhs with a small still cavity in a thick LV, an RV at the apex and a narrow blind aorta", () => {
    const o = (lv: number, rv = REF.rv) => outline({ ...REF, anatomy: "hlhs", lv, rv });
    const h = o(1.7);
    expect(area(h.lv)).toBeLessThan(0.25 * area(outline(REF).lv));
    expect(area(h.lvMuscle!)).toBeGreaterThan(3 * area(h.lv));
    expect(o(1.2).lv).toEqual(h.lv);
    expect(o(1.7, 1.4).lv).toEqual(h.lv);
    const low = (p: { y: number }[]) => Math.max(...p.map((q) => q.y));
    for (const rv of [1.4, 1.9, 2.3]) expect(low(o(1.7, rv).rv)).toBeGreaterThan(low(o(1.7, rv).lvMuscle!));
    const root = h.aortaRoot!;
    for (const f of [0, 0.4, 0.7]) expect(coneWidth(root, f)).toBeLessThan(0.6 * h.aorta.width);
    expect(coneWidth(root, 1)).toBeCloseTo(h.aorta.width); // runs into the arch without a step
    expect(root.line).toContainEqual(h.aorta.line[0]);
  });
  it("leaves the LV muscle and the aortic root to hlhs", () => {
    for (const anatomy of ["normal", "tof"] as const) {
      const o = outline({ ...REF, anatomy });
      expect([o.lvMuscle, o.aortaRoot]).toEqual([null, null]);
    }
  });
  it("puts the TAPVC narrowing ACROSS the anomalous vein, wherever that vein runs", () => {
    // The waist used to be written down as a coordinate, and drifted off the vessel the first time the
    // vein's course was edited: it ended up drawn beside the vein instead of across it. It is now taken
    // from the vein's own line, and this is the guard on that.
    const o = outline({ ...REF, anatomy: "tapvc", pvc: 0.66, pvcLumen: 0.23 });
    const w = o.pvStenosis!;
    const v = o.anomalousVein!;
    expect(w).toBeTruthy();
    // its centre is a point OF the line, not merely near it
    expect(v.line).toContainEqual(w.center);
    // and `along` is the line's own unit tangent there, so the wedges bite in square to the flow
    expect(Math.hypot(w.along.x, w.along.y)).toBeCloseTo(1);
    const i = v.line.indexOf(w.center);
    const [a, b] = [v.line[i - 1], v.line[i + 1]];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    expect(w.along.x).toBeCloseTo((b.x - a.x) / d);
    expect(w.along.y).toBeCloseTo((b.y - a.y) / d);
    // it sits on the ascending limb, below the left pulmonary artery that pinches it there
    expect(w.center.y).toBeGreaterThan(355);
    expect(w.center.y).toBeLessThan(440);
    // and it leaves a lumen, narrower than the vein but never shut
    expect(w.lumen).toBeGreaterThan(0);
    expect(w.lumen).toBeLessThan(0.6 * v.width);
    // a vein with no narrowing has no waist at all
    expect(outline({ ...REF, anatomy: "tapvc", pvc: 0.66, pvcLumen: 0.66 }).pvStenosis).toBeNull();
    expect(outline({ ...REF, anatomy: "normal", pvc: 0.66, pvcLumen: 0.23 }).pvStenosis).toBeNull();
  });
});

describe("collaterals of PA-VSD", () => {
  it("draws a tortuous vessel that leaves its parent straight", () => {
    const t = wavy([{ x: 0, y: 0 }, { x: 400, y: 0 }], 20);
    expect(t.line[0].y).toBe(0);
    expect(Math.abs(t.line[1].y)).toBeLessThan(Math.abs(t.line[3].y));
    expect(Math.max(...t.line.map((p) => Math.abs(p.y)))).toBeGreaterThan(3);
  });
  it("finds the stretches a vessel hides behind the heart", () => {
    const t = { line: Array.from({ length: 21 }, (_, i) => ({ x: i * 10, y: 0 })), width: 10 };
    const square = [{ x: 50, y: -20 }, { x: 150, y: -20 }, { x: 150, y: 20 }, { x: 50, y: 20 }];
    const runs = hiddenRuns(t, [square], []);
    expect(runs.length).toBe(1);
    expect(runs[0].line[0].x).toBe(50);
    expect(runs[0].line.at(-1)!.x).toBeGreaterThanOrEqual(140);
  });
  it("thins the central arteries when collaterals feed the lungs too, and drops them when they are absent", () => {
    const tofPa = outline({ ...REF, anatomy: "tof", rvot: 0 });
    const dual = outline({ ...REF, anatomy: "tof", rvot: 0, mapcaR: [0.14, 0], mapcaL: [0.14, 0] });
    expect(dual.paMain.width).toBeLessThan(tofPa.paMain.width);
    expect(dual.mapcas.map((m) => m.id)).toEqual(["mapcaR0", "mapcaL0"]);
    expect(outline({ ...REF, mapcaR: [0.16, 0.16], mapcaL: [0, 0], centralPa: false }).centralPa).toBe(false);
  });
});
