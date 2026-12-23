// The sites of the engine's Doppler probe as an echo lab shows them, and the arithmetic of the scale,
// the results and the calipers. No Vue, no canvas, so it can be tested on its own.

export type SiteId = "pda" | "fo" | "vsd" | "mv" | "tv" | "av" | "pv" | "dao" | "lpa";

export interface SiteDef {
  id: SiteId;
  label: string;
  title: string;
  sign: 1 | -1; // which way the engine's positive direction is drawn: 1 = above the baseline
  up: string; // what flow above the baseline means (before Invert)
  down: string;
  pw: boolean; // usual mode
  top: number; // scale before the first beat is measured (cm/s)
  bot: number;
  absent: string; // shown when the probe has no flow here
  note?: string;
}

export const SITES: SiteDef[] = [
  { id: "pda", label: "Duct", title: "Ductus arteriosus", sign: 1, up: "left to right", down: "right to left", pw: false, top: 300, bot: 60, absent: "The duct is closed in this patient" },
  { id: "fo", label: "FO", title: "Foramen ovale", sign: 1, up: "left to right", down: "right to left", pw: true, top: 120, bot: 80, absent: "The foramen ovale is closed in this patient" },
  { id: "vsd", label: "VSD", title: "Ventricular septal defect", sign: 1, up: "left to right", down: "right to left", pw: false, top: 250, bot: 200, absent: "This patient has no ventricular septal defect" },
  { id: "mv", label: "Mitral", title: "Mitral inflow", sign: 1, up: "into the ventricle", down: "regurgitation", pw: true, top: 110, bot: 40, absent: "No flow through the mitral valve in this patient" },
  { id: "tv", label: "Tricuspid", title: "Tricuspid inflow", sign: 1, up: "into the ventricle", down: "regurgitation", pw: true, top: 110, bot: 40, absent: "No flow through the tricuspid valve in this patient" },
  { id: "av", label: "Aortic", title: "Aortic outflow", sign: -1, up: "regurgitation", down: "into the aorta", pw: true, top: 50, bot: 200, absent: "No flow through the aortic valve in this patient" },
  { id: "pv", label: "Pulmonary", title: "Pulmonary outflow", sign: -1, up: "regurgitation", down: "into the pulmonary artery", pw: true, top: 50, bot: 120, absent: "No flow through the pulmonary valve in this patient" },
  { id: "dao", label: "Desc. aorta", title: "Descending aorta at the isthmus", sign: -1, up: "backward", down: "forward", pw: true, top: 50, bot: 180, absent: "No flow in the descending aorta" },
  { id: "lpa", label: "LPA", title: "Left pulmonary artery", sign: -1, up: "backward", down: "forward", pw: true, top: 50, bot: 160, absent: "No flow in the left pulmonary artery", note: "Vessel diameter assumed: the height of this trace is indicative" },
];
export const siteDef = (id: SiteId) => SITES.find((s) => s.id === id)!;

export const ECG = "Heart.ecg_signal";
export const velocityPath = (id: SiteId) => `Doppler.velocity.${id}`;

// the pulsed-wave limit: the whole scale (both directions) can't exceed this, about a 5 MHz neonatal
// probe at 3 cm depth: c * PRF / (2 f) with PRF = c / (2 * depth) = 1540 * 25667 / 10e6 m/s
export const PW_MAX_SPAN = 400; // cm/s
export const CW_MAX_SPAN = 1000;
export const MIN_SPAN = 30;

export interface Scale {
  span: number; // the whole height in cm/s
  base: number; // share of the height above the baseline, 0..1
}

export const clampSpan = (span: number, pw: boolean) =>
  Math.min(pw ? PW_MAX_SPAN : CW_MAX_SPAN, Math.max(MIN_SPAN, Math.round(span / 10) * 10));
export const clampBase = (base: number) => Math.min(0.95, Math.max(0.05, base));

/** A scale that holds velocities from lo to hi (cm/s, as drawn) with some room; pulsed wave may still alias. */
export function fitScale(hi: number, lo: number, pw: boolean): Scale {
  const up = Math.max(0, hi) * 1.3;
  const down = Math.max(0, -lo) * 1.3;
  const span = clampSpan(Math.max((up + down) / 0.9, Math.max(up, down) / 0.82), pw);
  const total = Math.max(1, up + down);
  return { span, base: Math.min(0.85, Math.max(0.15, up / total)) };
}

/** Can pulsed wave show this range (m/s) without aliasing? If not, a site opens in continuous wave. */
export const fitsPw = (hi: number, lo: number) => (Math.max(0, hi) + Math.max(0, -lo)) * 100 < 0.9 * PW_MAX_SPAN;

/** The fit for a site's highest and lowest velocity (m/s, engine sign), or its usual scale without flow yet. */
export function siteScale(site: SiteDef, hi: number, lo: number, pw: boolean, invert: boolean): Scale {
  const sign = (site.sign * (invert ? -1 : 1)) as 1 | -1;
  const a = hi * 100 * sign;
  const b = lo * 100 * sign;
  if (Math.max(Math.abs(a), Math.abs(b)) > 2) {
    return fitScale(Math.max(a, b), Math.min(a, b), pw);
  }
  const [top, bot] = invert ? [site.bot, site.top] : [site.top, site.bot];
  return { span: clampSpan(top + bot, pw), base: top / (top + bot) };
}

// ---- automatic results ----------------------------------------------------------------------
export interface Result {
  label: string;
  value: string;
  unit: string;
}
const FIELDS: Record<SiteId, string[]> = {
  pda: ["vmax", "vmin", "ved", "pg_max", "pg_mean", "ped", "rl"],
  fo: ["vmax", "vmin", "pg_max", "rl"],
  vsd: ["vmax", "vmin", "pg_max", "rl"],
  mv: ["vmax", "vmin", "e", "a", "ea", "vti"],
  tv: ["vmax", "vmin", "e", "a", "ea", "vti"],
  av: ["vmax", "vmin", "pg_max", "pg_mean", "vti", "at", "et", "at_et", "sv", "co"],
  pv: ["vmax", "vmin", "pg_max", "pg_mean", "vti", "at", "et", "at_et", "sv", "co"],
  dao: ["vmax", "vmin", "ved", "ri", "pi"],
  lpa: ["vmax", "vmin", "ved", "ri", "pi"],
};
export const SLOW_PATHS: string[] = [
  "Doppler.heart_rate",
  "Doppler.beat.ivrt_l",
  "Doppler.beat.ivrt_r",
  ...SITES.flatMap((s) => [`Doppler.available.${s.id}`, ...FIELDS[s.id].map((f) => `Doppler.beat.${s.id}_${f}`)]),
];

const NONE = "–";
const SLOW_FLOW = 0.02; // m/s, the engine's reverse_threshold: slower counts as no flow

/** The measurements of the last beat that fit the site. `beat` reads `<site>_<field>` or `ivrt_*`. */
export function results(id: SiteId, beat: (key: string) => number, weight: number | null): Result[] {
  const f = (field: string) => beat(`${id}_${field}`);
  const out: Result[] = [];
  const add = (label: string, v: number, unit: string, digits: number) =>
    out.push({ label, value: Number.isFinite(v) ? v.toFixed(digits) : NONE, unit });
  // a 0 the engine uses for "could not be measured"
  const ifAny = (label: string, v: number, unit: string, digits: number) => add(label, v > 0 ? v : NaN, unit, digits);

  const addGradient = (label: string, v: number) => add(label, v, "mmHg", v < 10 ? 1 : 0);

  if (!Number.isFinite(f("vmax"))) return out;
  if (id === "pda" || id === "fo" || id === "vsd") {
    if (f("vmax") > SLOW_FLOW) add("Peak left to right", f("vmax"), "m/s", 2);
    if (f("vmin") < -SLOW_FLOW) add("Peak right to left", -f("vmin"), "m/s", 2);
    addGradient("Peak gradient", f("pg_max"));
    if (id === "pda") {
      addGradient("Mean gradient", f("pg_mean"));
      const ed = f("ved");
      add("End-diastolic", Math.abs(ed), ed < -SLOW_FLOW ? "m/s R-L" : "m/s", 2);
      ifAny("Peak / end-diastolic", f("ped"), "", 1);
    }
    add("Right to left", f("rl"), "% of beat", 0);
  } else if (id === "mv" || id === "tv") {
    const fused = !(f("ea") > 0);
    if (fused) {
      add("Peak", f("vmax"), "m/s", 2);
      out.push({ label: "E/A", value: "fused", unit: "" });
    } else {
      add("E", f("e"), "m/s", 2);
      add("A", f("a"), "m/s", 2);
      add("E/A", f("ea"), "", 2);
    }
    add("VTI", f("vti"), "cm", 1);
    ifAny("IVRT", beat(id === "mv" ? "ivrt_l" : "ivrt_r"), "ms", 0);
  } else if (id === "av" || id === "pv") {
    add("Peak velocity", f("vmax"), "m/s", 2);
    addGradient("Peak gradient", f("pg_max"));
    addGradient("Mean gradient", f("pg_mean"));
    add("VTI", f("vti"), "cm", 1);
    ifAny("Acceleration time", f("at"), "ms", 0);
    ifAny("Ejection time", f("et"), "ms", 0);
    ifAny("AT/ET", f("at_et"), "", 2);
    add("Stroke volume", f("sv"), "mL", 1);
    if (weight && weight > 0) add("Output", f("co") / weight, "mL/kg/min", 0);
  } else {
    add("Peak velocity", f("vmax"), "m/s", 2);
    add("End-diastolic", f("ved"), "m/s", 2);
    add("RI", f("ri"), "", 2);
    ifAny("PI", f("pi"), "", 1);
  }
  return out;
}

// ---- calipers -------------------------------------------------------------------------------
export interface Point {
  t: number; // s
  v: number; // cm/s as read off the scale
}
export type CaliperTool = "velocity" | "time" | "trace";

const gradient = (v: number) => 4 * (v / 100) ** 2;

/** What a finished (or growing) caliper measures. */
export function measure(tool: CaliperTool, pts: Point[]): Result[] {
  if (!pts.length) return [];
  if (tool === "velocity") {
    const v = pts[0].v;
    return [
      { label: "Velocity", value: (Math.abs(v) / 100).toFixed(2), unit: "m/s" },
      { label: "Gradient", value: gradient(v).toFixed(1), unit: "mmHg" },
    ];
  }
  if (pts.length < 2) return [];
  if (tool === "time") {
    const dt = Math.abs(pts[pts.length - 1].t - pts[0].t);
    const out = [{ label: "Time", value: (dt * 1000).toFixed(0), unit: "ms" }];
    if (dt > 0.2) out.push({ label: "As a heart rate", value: (60 / dt).toFixed(0), unit: "bpm" });
    return out;
  }
  // trapezoids under the traced curve
  let vti = 0;
  let sq = 0;
  let dur = 0;
  let peak = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i - 1].t;
    const a = Math.abs(pts[i - 1].v);
    const b = Math.abs(pts[i].v);
    vti += ((a + b) / 2) * dt;
    sq += ((gradient(a) + gradient(b)) / 2) * dt;
    dur += dt;
  }
  for (const p of pts) peak = Math.max(peak, Math.abs(p.v));
  if (!(dur > 0)) return [];
  return [
    { label: "VTI", value: vti.toFixed(1), unit: "cm" },
    { label: "Peak velocity", value: (peak / 100).toFixed(2), unit: "m/s" },
    { label: "Mean gradient", value: (sq / dur).toFixed(1), unit: "mmHg" },
    { label: "Duration", value: (dur * 1000).toFixed(0), unit: "ms" },
  ];
}

/** Add a point to a traced curve: moving back over it erases, so time always runs one way. */
export function extendTrace(pts: Point[], p: Point): Point[] {
  const kept = pts.filter((q, i) => i === 0 || q.t < p.t);
  return p.t > kept[0].t ? [...kept, p] : kept.slice(0, 1);
}
