import { MAPCA_STREAMS, STREAMS, type StreamId } from "./heartStreams";
import type { Anatomy } from "./heartGeometry";
import { saturation, type Read, type TintKey } from "./heartTint";

// The numbers of the heart view. Pressures and outputs are the engine's own monitor read-outs, so they
// equal the monitor beside the picture. What the monitor does not have (end-diastolic pressure, shunt
// flow in each direction) is measured here from every sample of the fast stream.

// ---- saturations ----------------------------------------------------------------------------
// the engine keeps so2 up to date in these compartments only
const FRESH: Partial<Record<TintKey, string[]>> = { ao: ["AA"], pa: ["PA"], svc: ["SVC"], ivc: ["IVCI"], ra: ["RAIVCI", "RASVC"] };
export const SO2_PATHS = Object.values(FRESH).flatMap((m) => m!.map((k) => `${k}.so2`));
// the others follow from their O2 content, set against a compartment where both are known
const AGAINST: Partial<Record<TintKey, TintKey>> = { lv: "ao", la: "ao", pv: "ao", rv: "pa" };

/** O2 saturation of a part in %, NaN when unknown. */
export function so2Of(key: TintKey, read: Read): number {
  const ref = AGAINST[key];
  if (ref) return Math.min(100, (so2Of(ref, read) * saturation(key, read)) / saturation(ref, read));
  const v = FRESH[key]!.map((m) => read(`${m}.so2`)).filter((s) => s >= 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}

// ---- pressures and outputs of the engine's monitor ------------------------------------------
const mm = (k: string) => `Monitor.minmax.${k}`;
const LVO = "Monitor.flows.lvo";
const RVO = "Monitor.flows.rvo";
export const MONITOR_PATHS = [
  ...["lv_pres_max", "rv_pres_max", "cvp_pres_mean", "la_pres_mean"].map(mm),
  ...["abp_pre", "pap"].flatMap((k) => ["max", "min", "mean"].map((s) => mm(`${k}_pres_${s}`))),
  LVO,
  RVO,
];
/** Blood flow through the ECMO circuit (L/min), 0 when it does not run. */
export const ECMO_FLOW = "Ecls.flow_avg";
/** The monitor holds zeros until its first beat after loading: those are unknown, not zero. */
export const measured = (read: Read, meter: BeatMeter): Read => (p) => {
  const v = read(p);
  return v === 0 && p.startsWith("Monitor.") && Number.isNaN(meter.edp.lv) ? NaN : v;
};
const n0 = (v: number) => (Number.isFinite(v) ? String(Math.round(v)) : "–");
export interface Label {
  name: string;
  pressure: string;
  saturation: string;
}
export type Labels = Partial<Record<TintKey, Label>>;
export function labelsOf(read: Read, edp: { lv: number; rv: number }, anatomy: Anatomy = "normal"): Labels {
  const sat = (k: TintKey) => `${n0(so2Of(k, read))}%`;
  const artery = (k: string) => `${n0(read(mm(`${k}_pres_max`)))}/${n0(read(mm(`${k}_pres_min`)))} (${n0(read(mm(`${k}_pres_mean`)))})`;
  const chamber = (k: "lv" | "rv") => `${n0(read(mm(`${k}_pres_max`)))}/${n0(edp[k])}`;
  const all: Labels = {
    lv: { name: "LV", pressure: chamber("lv"), saturation: sat("lv") },
    rv: { name: "RV", pressure: chamber("rv"), saturation: sat("rv") },
    la: { name: "LA", pressure: `(${n0(read(mm("la_pres_mean")))})`, saturation: sat("la") },
    ra: { name: "RA", pressure: `(${n0(read(mm("cvp_pres_mean")))})`, saturation: sat("ra") },
    ao: { name: "Ao", pressure: artery("abp_pre"), saturation: sat("ao") },
    pa: { name: "PA", pressure: artery("pap"), saturation: sat("pa") },
    svc: { name: "SVC", pressure: "", saturation: sat("svc") },
    ivc: { name: "IVC", pressure: "", saturation: sat("ivc") },
  };
  if (anatomy === "hlhs") delete all.lv; // closed off: its numbers mean nothing
  // tapvc: the pulmonary venous confluence gets its own saturation, because it is the one number that
  // makes the lesion readable - fully oxygenated blood sitting on the venous side, on its way into the
  // caval vein instead of into the left atrium. Read it beside SVC, which is the mixture it makes, and
  // beside LA, which no longer has anything to do with the lungs.
  if (anatomy === "tapvc") all.pv = { name: "PV", pressure: "", saturation: sat("pv") };
  return all;
}

// ---- measured beat by beat ------------------------------------------------------------------
const WINDOW_S = 5; // whole beats covering at least this long: more than a breath
interface Beat {
  s: number;
  forward: number[]; // L, per stream
  back: number[];
}
export interface MeanFlow {
  net: number; // L/s
  forward: number;
  back: number; // >= 0
}
/** Collects whole beats from the samples of the fast stream. */
export class BeatMeter {
  edp = { lv: NaN, rv: NaN };
  private beats: Beat[] = [];
  private now: Beat | null = null; // null until the first complete beat starts
  private lastNcc = NaN;

  /** One sample: time since the last (s), beat counter, ventricular pressures, volume per stream (L). */
  add(dt: number, ncc: number, lvPres: number, rvPres: number, volume: number[]) {
    if (ncc < this.lastNcc) {
      // the counter restarts with the QRS: the ventricles are full
      this.edp = { lv: lvPres, rv: rvPres };
      if (this.now) this.beats.push(this.now);
      while (this.beats.length > 1 && this.seconds() - this.beats[0].s >= WINDOW_S) this.beats.shift();
      this.now = { s: 0, forward: volume.map(() => 0), back: volume.map(() => 0) };
    }
    this.lastNcc = ncc;
    if (!this.now) return;
    this.now.s += dt;
    volume.forEach((v, i) => (this.now![v > 0 ? "forward" : "back"][i] += Math.abs(v)));
  }
  private seconds() {
    return this.beats.reduce((s, b) => s + b.s, 0);
  }
  /** Mean flow of a stream over the last beats, null before the first whole beat. */
  flow(id: StreamId): MeanFlow | null {
    const s = this.seconds();
    if (!(s > 0)) return null;
    const i = STREAMS.findIndex((d) => d.id === id);
    const sum = (k: "forward" | "back") => this.beats.reduce((a, b) => a + b[k][i], 0) / s;
    const [forward, back] = [sum("forward"), sum("back")];
    return { net: forward - back, forward, back };
  }
}

// ---- flow list ------------------------------------------------------------------------------
export interface FlowItem {
  label: string;
  value: string;
  note?: string;
}
/** Outputs and open shunts. Babies in mL/kg/min, patients over 20 kg in L/min. */
export function flowList(read: Read, meter: BeatMeter | null, weightKg: number, anatomy: Anatomy = "normal"): FlowItem[] {
  const big = !(weightKg > 0 && weightKg <= 20);
  const unit = big ? "L/min" : "mL/kg/min";
  const num = (perMin: number) =>
    Number.isFinite(perMin) ? (big ? perMin.toFixed(1) : String(Math.round((perMin * 1000) / weightKg))) : "–";
  const beat = (id: StreamId) => `${num((meter?.flow(id)?.net ?? NaN) * 60)} ${unit}`;
  const items: FlowItem[] =
    anatomy === "tof"
      ? // three ways out of two ventricles
        [
          { label: "LV to aorta", value: beat("lvot") },
          { label: "RV to aorta", value: beat("rvao") },
          { label: "RV to PA", value: beat("rvot") },
        ]
      : anatomy === "paivs"
        ? // the blind RV ejects nothing forward: all it moves goes back through the tricuspid valve
          [
            { label: "LV output", value: `${num(read(LVO))} ${unit}` },
            { label: "Tricuspid regurgitation", value: `${num((meter?.flow("tricuspid")?.back ?? NaN) * 60)} ${unit}` },
          ]
        : [
            ...(anatomy === "hlhs" ? [] : [{ label: "LV output", value: `${num(read(LVO))} ${unit}` }]),
            { label: "RV output", value: `${num(read(RVO))} ${unit}` },
          ];
  const outputs = items.length;
  const open: [string, StreamId, boolean][] = [
    ["Duct", "duct", read("Pda.diameter_ao") > 0 && read("Pda.diameter_pa") > 0],
    ["Foramen ovale", "fo", read("Shunts.diameter_fo") > 0],
    ["VSD", "vsd", read("Shunts.diameter_vsd") > 0],
  ];
  for (const [label, id, isOpen] of open) {
    if (!isOpen) continue;
    const f = meter?.flow(id);
    if (!f) {
      items.push({ label, value: "–" });
      continue;
    }
    const item: FlowItem = { label, value: `${num(Math.abs(f.net) * 60)} ${unit} ${f.net >= 0 ? "L→R" : "R→L"}` };
    // both directions matter once the smaller one is more than a trace
    const [less, more] = [Math.min(f.forward, f.back), Math.max(f.forward, f.back)];
    if (less > 0.05 * more) item.note = `${num(f.forward * 60)} L→R, ${num(f.back * 60)} R→L`;
    items.push(item);
  }
  // MAPCAs: what the collaterals take from the aorta to the lungs, all of them together
  const mapcas = MAPCA_STREAMS.map((id) => meter?.flow(id)).filter((f): f is NonNullable<typeof f> => !!f);
  const mapcaNet = mapcas.reduce((q, f) => q + f.net, 0);
  if (mapcas.some((f) => f.forward + f.back > 0)) items.push({ label: "Collaterals (MAPCAs)", value: `${num(mapcaNet * 60)} ${unit}` });
  const ecmo = read(ECMO_FLOW);
  // VA-ECMO also feeds the body, past the heart: Qp:Qs of the heart would mislead
  if (ecmo > 0) items.push({ label: "ECMO", value: `${num(ecmo)} ${unit}` });
  else if (items.length > outputs && meter) {
    const net = (id: StreamId) => meter.flow(id)?.net ?? NaN;
    // what goes into the aorta minus what leaves through the duct and the collaterals; the caval veins would
    // miss the coronary flow. Without central pulmonary arteries their streams read nothing, which is 0 here
    const pa = (id: StreamId) => meter.flow(id)?.net ?? 0;
    const ratio = (pa("paLeft") + pa("paRight") + mapcaNet) / (net("ascending") - net("duct") - mapcaNet);
    if (Number.isFinite(ratio) && ratio > 0) items.push({ label: "Qp:Qs", value: ratio.toFixed(1) });
  }
  return items;
}

// ---- phase of the cycle ---------------------------------------------------------------------
export type Phase = "filling" | "contraction" | "ejection" | "relaxation";
export const PHASE_NAME: Record<Phase, string> = {
  filling: "Filling",
  contraction: "Isovolumic contraction",
  ejection: "Ejection",
  relaxation: "Isovolumic relaxation",
};
const OPEN = 0.05; // leaflet position from which the engine itself reports a velocity
/** Phase of the left ventricle from its two valves; between them the last open valve decides. */
export function phaseOf(mitral: number, aortic: number, before: Phase): Phase {
  if (aortic > OPEN && aortic >= mitral) return "ejection";
  if (mitral > OPEN) return "filling";
  return before === "filling" || before === "contraction" ? "contraction" : "relaxation";
}
