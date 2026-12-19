// Turns a blood velocity into one column of a spectral Doppler image, the way an echo machine shows
// it: velocity profile across the vessel -> beam-weighted velocity distribution -> speckle -> noise
// floor -> wall filter -> logarithmic grey scale (method after arXiv 2609.20858). Pure and seeded, so
// the same input always gives the same image. The physiology is the velocity alone; filling, speckle
// and noise are presentation and were set by eye.

export interface SpectrumOptions {
  top: number; // velocity at the top edge (cm/s, > 0)
  bot: number; // velocity below the baseline at the bottom edge (cm/s, > 0)
  pw: boolean; // pulsed wave: velocities off the scale wrap around (aliasing)
  gain: number; // dB
  wallFilter: number; // cm/s; slower flow than this is removed
  noise: number; // 0 = clean, 1 = default, 2 = rough
}

export const ENSEMBLE = 7; // velocities that make up one column...
export const ENSEMBLE_S = 0.008; // ...spread over this time (s)
const BEAM = 28; // velocity bins across the profile
const DB_FLOOR = 40;
const DB_RANGE = 45;


function random(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// image row of a velocity; null when it falls off the scale (continuous wave only)
export function velocityRow(v: number, rows: number, o: Pick<SpectrumOptions, "top" | "bot" | "pw">): number | null {
  const y = Math.floor(((o.top - v) * rows) / (o.top + o.bot));
  if (y >= 0 && y < rows) return y;
  return o.pw ? ((y % rows) + rows) % rows : null;
}

/**
 * Grey values (0..255) of one column; row 0 is the top of the scale.
 * @param vel  ENSEMBLE velocities around the column's time (cm/s, up = positive)
 * @param prev the column before it, blended in as the machine's line smoothing
 */
export function spectrumColumn(
  vel: ArrayLike<number>,
  rows: number,
  o: SpectrumOptions,
  seed: number,
  prev: Uint8ClampedArray | null,
): Uint8ClampedArray {
  const bpv = rows / (o.top + o.bot); // rows per cm/s
  const power = new Float32Array(rows);
  const r = random(seed * 7919 + 13);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(2 * Math.PI * r());
  const nz = o.noise;
  const rough = Math.min(1, nz);
  const put = (v: number, w: number) => {
    const y = velocityRow(v, rows, o);
    if (y !== null) power[y] += w;
  };

  // the profile across the vessel (most of the power near the peak) plus slower blood along the beam,
  // of which continuous wave picks up more
  const edge = 1 + 0.011 * nz * gauss();
  const columnGain = 10 ** (0.08 * nz * gauss());
  const core = o.pw ? 0.72 : 0.5;
  let vm = 0;
  for (let k = 0; k < ENSEMBLE; k++) {
    const v = vel[k] * edge;
    vm += Math.abs(v) / ENSEMBLE;
    for (let j = 0; j < BEAM; j++) {
      const x = (j + r()) / BEAM;
      const u = v * (1 - x ** 9) * (0.97 + 0.04 * r());
      const q = (core * x * Math.exp(-((x / 0.65) ** 2))) / (ENSEMBLE * 5.3);
      put(u, q);
      if (nz) {
        // faint mirror signal; off the scale it is dropped, wrapping it only draws stray lines
        const y = velocityRow(-u * (0.9 + 0.2 * r()), rows, { top: o.top, bot: o.bot, pw: false });
        if (y !== null) power[y] += q * 0.0012 * nz;
      }
    }
    const m = Math.max(6, Math.ceil((Math.abs(v) * bpv) / 2));
    for (let j = 0; j < m; j++) {
      const u = r();
      put(v * u, ((1 - core) / (ENSEMBLE * m)) * (0.5 + u));
    }
  }

  // spectral broadening
  const sigma = Math.max(0.8, (0.01 * vm + 0.8) * bpv);
  const half = Math.ceil(sigma * 2.5);
  const kernel: number[] = [];
  let ks = 0;
  for (let i = -half; i <= half; i++) {
    const g = Math.exp(-0.5 * (i / sigma) ** 2);
    kernel.push(g);
    ks += g;
  }

  const out = new Uint8ClampedArray(rows);
  const ref = (0.035 * 300) / rows;
  const gain = 10 ** (o.gain / 10);
  const own = 0.72 + 0.06 * rough; // share of this column against the one before
  const a = 0.5 + 0.4 * rough;
  let le = 1;
  for (let y = 0; y < rows; y++) {
    let p = 0;
    for (let i = -half; i <= half; i++) {
      let q = y + i;
      if (q < 0 || q >= rows) {
        if (!o.pw) continue;
        q = ((q % rows) + rows) % rows;
      }
      p += power[q] * kernel[i + half];
    }
    p /= ks;
    if (o.wallFilter > 0) {
      const v = Math.abs(o.top - (y + 0.5) / bpv);
      p *= 1 - Math.exp(-((v / o.wallFilter) ** 6));
    }
    // speckle: exponentially distributed power, correlated over neighbouring rows
    let e = -a * Math.log(1 - r() * 0.9999) - (1 - a) * Math.log(1 - r() * 0.9999);
    if (nz) {
      e = e * (1 - 0.35 * rough) + le * 0.35 * rough;
      le = e;
    }
    const db = 10 * Math.log10(((p / ref) * columnGain + 1.3e-4 * (1 + 1.6 * nz)) * gain * e + 1e-9);
    const grey = ((db + DB_FLOOR) / DB_RANGE) * 255;
    out[y] = prev ? own * grey + (1 - own) * prev[y] : grey;
  }
  return out;
}
