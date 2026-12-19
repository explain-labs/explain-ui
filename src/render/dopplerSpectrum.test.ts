import { describe, expect, it } from "vitest";
import { ENSEMBLE, spectrumColumn, velocityRow, type SpectrumOptions } from "./dopplerSpectrum";

const ROWS = 300;
const opts = (o: Partial<SpectrumOptions> = {}): SpectrumOptions => ({ top: 250, bot: 50, pw: false, gain: 0, wallFilter: 6, noise: 1, ...o });
const steady = (v: number) => new Float32Array(ENSEMBLE).fill(v);

// mean grey per row over many columns, so speckle averages out
function average(v: number, o: SpectrumOptions, n = 200) {
  const sum = new Float64Array(ROWS);
  for (let i = 0; i < n; i++) spectrumColumn(steady(v), ROWS, o, i, null).forEach((g, y) => (sum[y] += g / n));
  return sum;
}
// the outermost velocity above the baseline that is clearly brighter than the background
function envelope(v: number, o: SpectrumOptions) {
  const g = average(v, o);
  const y = g.findIndex((x) => x > 110);
  return o.top - (y * (o.top + o.bot)) / ROWS;
}

describe("spectrumColumn", () => {
  it("puts the edge of the spectrum at the model velocity", () => {
    for (const v of [80, 150, 220]) expect(Math.abs(envelope(v, opts()) - v)).toBeLessThan(0.05 * v + 3);
  });

  it("gives the same image for the same seed and another for a new one", () => {
    const a = spectrumColumn(steady(120), ROWS, opts(), 5, null);
    expect(spectrumColumn(steady(120), ROWS, opts(), 5, null)).toEqual(a);
    expect(spectrumColumn(steady(120), ROWS, opts(), 6, null)).not.toEqual(a);
  });

  it("wraps a velocity above the scale in pulsed wave and cuts it off in continuous wave", () => {
    const o = { top: 100, bot: 100 };
    const row = (v: number) => Math.floor(((100 - v) * ROWS) / 200);
    // 160 cm/s on a +-100 scale shows up at -40
    expect(velocityRow(160, ROWS, { ...o, pw: true })).toBe(row(-40));
    expect(velocityRow(160, ROWS, { ...o, pw: false })).toBeNull();
    const pw = average(160, opts({ ...o, pw: true }));
    const cw = average(160, opts({ ...o, pw: false }));
    const near = (g: Float64Array, v: number) => g.slice(row(v) - 5, row(v) + 5).reduce((s, x) => s + x, 0) / 10;
    expect(near(pw, -45)).toBeGreaterThan(near(cw, -45) + 60);
  });

  it("removes slow flow with the wall filter and brightens with gain", () => {
    const at = (g: Float64Array, v: number) => g[Math.floor(((250 - v) * ROWS) / 300)];
    expect(at(average(100, opts({ wallFilter: 30 })), 8)).toBeLessThan(at(average(100, opts({ wallFilter: 0 })), 8) - 40);
    expect(at(average(100, opts({ gain: 8 })), 60)).toBeGreaterThan(at(average(100, opts({ gain: -8 })), 60));
  });
});
