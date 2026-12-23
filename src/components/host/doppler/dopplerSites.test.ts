import { describe, expect, it } from "vitest";
import { SITES, SLOW_PATHS, PW_MAX_SPAN, extendTrace, fitScale, fitsPw, measure, results, siteDef, siteScale, type Point } from "./dopplerSites";

const reader = (o: Record<string, number>) => (k: string) => o[k] ?? NaN;
const get = (r: { label: string; value: string }[], label: string) => r.find((x) => x.label === label)?.value;

describe("scale", () => {
  it("holds the whole signal in continuous wave", () => {
    for (const [hi, lo] of [[300, 220], [120, -36], [-7, -59], [10, -170]]) {
      const s = fitScale(hi, lo, false);
      expect(s.span * s.base).toBeGreaterThan(Math.max(0, hi));
      expect(s.span * (1 - s.base)).toBeGreaterThan(Math.max(0, -lo));
    }
  });
  it("can't exceed the pulsed-wave limit", () => {
    expect(fitScale(300, 0, true).span).toBe(PW_MAX_SPAN);
    expect(fitsPw(3.7, 0)).toBe(false);
    expect(fitsPw(2.9, 0)).toBe(true);
    expect(fitsPw(1.73, -0.34)).toBe(true);
  });
  it("draws aortic outflow below the baseline, and above it when inverted", () => {
    expect(siteScale(siteDef("av"), 1.7, -0.3, true, false).base).toBeLessThan(0.3);
    expect(siteScale(siteDef("av"), 1.7, -0.3, true, true).base).toBeGreaterThan(0.7);
  });
  it("falls back to the site's usual scale before a beat is measured", () => {
    const s = siteScale(siteDef("pda"), 0, 0, false, false);
    expect(s.span * s.base).toBeCloseTo(300);
  });
});

describe("results", () => {
  it("names the direction of a duct", () => {
    const fetal = results("pda", reader({ pda_vmax: -0.07, pda_vmin: -0.59, pda_ved: -0.21, pda_pg_max: 1.4, pda_pg_mean: 1, pda_ped: 2.85, pda_rl: 100 }), 1.5);
    expect(get(fetal, "Peak left to right")).toBeUndefined();
    expect(get(fetal, "Peak right to left")).toBe("0.59");
    expect(fetal.find((r) => r.label === "End-diastolic")?.unit).toBe("m/s R-L");
  });
  it("says that E and A are fused instead of showing 0", () => {
    expect(get(results("tv", reader({ tv_vmax: 0.6, tv_ea: 0, tv_vti: 3, ivrt_r: 78 }), 3.5), "E/A")).toBe("fused");
  });
  it("shows a dash for what could not be measured, and output per kg", () => {
    const r = results("av", reader({ av_vmax: 1.7, av_pg_max: 11, av_pg_mean: 5, av_vti: 11, av_at: 0, av_et: 0, av_at_et: 0, av_sv: 6, av_co: 700 }), 3.5);
    expect(get(r, "Acceleration time")).toBe("–");
    expect(get(r, "Output")).toBe("200");
  });
  it("shows nothing before the first read-out arrives", () => {
    for (const s of SITES) expect(results(s.id, () => NaN, 3)).toEqual([]);
  });
  it("only asks for watch paths of two or three parts, each once", () => {
    expect(new Set(SLOW_PATHS).size).toBe(SLOW_PATHS.length);
    for (const p of SLOW_PATHS) expect(p.split(".").length).toBeLessThanOrEqual(3);
  });
});

describe("calipers", () => {
  it("reads velocity and gradient", () => {
    const r = measure("velocity", [{ t: 1, v: -300 }]);
    expect(get(r, "Velocity")).toBe("3.00");
    expect(get(r, "Gradient")).toBe("36.0");
  });
  it("reads time in either direction", () => {
    expect(get(measure("time", [{ t: 1.5, v: 0 }, { t: 1, v: 9 }]), "Time")).toBe("500");
  });
  it("integrates a traced half sine", () => {
    const pts: Point[] = Array.from({ length: 101 }, (_, i) => ({ t: 2 + (i / 100) * 0.2, v: 100 * Math.sin((Math.PI * i) / 100) }));
    const r = measure("trace", pts);
    expect(Number(get(r, "VTI"))).toBeCloseTo((2 / Math.PI) * 100 * 0.2, 1);
    expect(get(r, "Mean gradient")).toBe("2.0");
    expect(get(r, "Duration")).toBe("200");
  });
  it("erases when the trace is taken back", () => {
    let pts: Point[] = [{ t: 0, v: 0 }];
    for (const t of [1, 2, 3]) pts = extendTrace(pts, { t, v: 10 });
    pts = extendTrace(pts, { t: 1.5, v: 5 });
    expect(pts.map((p) => p.t)).toEqual([0, 1, 1.5]);
    expect(extendTrace(pts, { t: -1, v: 5 }).map((p) => p.t)).toEqual([0]);
  });
});
