import type { HeartOutline, MapcaId, Pt } from "./heartGeometry";
import { PX_PER_ANNULUS, spline } from "./heartGeometry";
import type { Read, TintKey } from "./heartTint";

// The moving blood: small streaks on fixed lines through the chambers and vessels. A streak moves by
// the volume that passed, so it speeds up in a narrow vessel, turns back with the flow and stands still
// when the flow stops.

export type StreamId =
  | "svc" | "ivc" | "tricuspid" | "rvot" | "paTrunk" | "paLeft" | "paRight"
  | "pvRightUp" | "pvRightLow" | "pvLeftUp" | "pvLeftLow" | "mitral" | "lvot" | "ascending" | "arch"
  | "rvao" | "coronary" | "descending" | "neck0" | "neck1" | "neck2" | "duct" | "fo" | "vsd"
  | "confluence" | "anomalousVein" | MapcaId;

export interface StreamDef {
  id: StreamId;
  flows: string[]; // resistors whose flow adds up to the stream (+ = along the line)
  share: number; // part of that flow on this line
  from: TintKey; // colour when it flows forward
  to: TintKey; // colour when it flows back
}
const def = (id: StreamId, flows: string[], from: TintKey, to: TintKey, share = 1): StreamDef => ({ id, flows, share, from, to });
const HEAD = ["AA_BR_ART", "AA_RUB"];
export const STREAMS: StreamDef[] = [
  def("svc", ["SVC_RASVC"], "svc", "ra"),
  def("ivc", ["IVCI_RAIVCI"], "ivc", "ra"),
  def("tricuspid", ["RAIVCI_RV", "RASVC_RV"], "ra", "rv"),
  def("rvot", ["RV_PA"], "rv", "pa"),
  def("paTrunk", ["RV_PA"], "pa", "pa"),
  def("paLeft", ["PA_PAAL"], "pa", "pa"),
  def("paRight", ["PA_PAAR"], "pa", "pa"),
  def("pvRightUp", ["PV_LA"], "pv", "la", 0.25),
  def("pvRightLow", ["PV_LA"], "pv", "la", 0.25),
  def("pvLeftUp", ["PV_LA"], "pv", "la", 0.25),
  def("pvLeftLow", ["PV_LA"], "pv", "la", 0.25),
  def("mitral", ["LA_LV"], "la", "lv"),
  def("lvot", ["LV_AA"], "lv", "ao"),
  def("rvao", ["RV_AA"], "rv", "ao"), // overriding aorta
  def("ascending", ["LV_AA", "RV_AA"], "ao", "ao"),
  def("coronary", ["AA_COR"], "ao", "ao"), // hlhs: all that flows, backwards, in the thin ascending aorta
  def("arch", ["AA_AAR"], "ao", "ao"),
  def("neck0", HEAD, "ao", "ao", 0.45),
  def("neck1", HEAD, "ao", "ao", 0.25),
  def("neck2", HEAD, "ao", "ao", 0.3),
  // The duct's aortic end is the DESCENDING aorta, not the ascending one, so its blood is AD's. That is
  // the same thing in a patient with an open arch (AD = AA there), and a different thing in exactly the
  // patients this matters for: below an obstructed arch the descending aorta carries duct blood, so
  // colouring this end from AA painted ascending-aortic blood - 94 % here against AD's 79 % - inside a
  // duct that has none of it.
  def("duct", ["AAR_DA"], "ad", "pa"),
  def("descending", ["AAR_AD"], "ao", "ad"),
  def("fo", ["LA_RAIVCI", "LA_RASVC"], "la", "ra"),
  def("vsd", ["VSD"], "lv", "rv"),
  // tapvc: the anomalous route, all of it carrying the whole pulmonary venous return. PV_LA is the same
  // resistor as in a normal heart - the lesion is that it has been re-pointed at a systemic vein - so
  // these three lines and the four pulmonary veins move together, as they must. They run from pulmonary
  // venous blood towards the caval blood they join, which is the colour change the lesion is about: the
  // only place in the drawing where oxygenated blood is on the venous side.
  def("confluence", ["PV_LA"], "pv", "pv"),
  def("anomalousVein", ["PV_LA"], "pv", "svc"),
  // MAPCAs: each collateral's own resistor, aorta -> lung forward, in descending-aortic blood. Read by the
  // names scripts/_make_pavsd.mjs gives them (one per lung: MAPCA_R / MAPCA_L; two: ..1 lower, ..2 upper),
  // because the watched paths are fixed: a collateral named otherwise is simulated but not drawn.
  def("mapcaR0", ["MAPCA_R_RES", "MAPCA_R1_RES"], "ad", "ad"),
  def("mapcaR1", ["MAPCA_R2_RES"], "ad", "ad"),
  def("mapcaL0", ["MAPCA_L_RES", "MAPCA_L1_RES"], "ad", "ad"),
  def("mapcaL1", ["MAPCA_L2_RES"], "ad", "ad"),
];
/** All the collateral streams: their flows add up to what the lungs get from the collaterals. */
export const MAPCA_STREAMS: MapcaId[] = ["mapcaR0", "mapcaR1", "mapcaL0", "mapcaL1"];
export const FLOW_PATHS = [...new Set(STREAMS.flatMap((s) => s.flows))].map((m) => `${m}.flow`);

/** Flow on a stream (L/s); 0 for what the model does not have. */
export const flowOf = (s: StreamDef, read: Read) => s.share * s.flows.reduce((q, m) => q + (read(`${m}.flow`) || 0), 0);

// half the true distance: at full speed the eye can't follow the jet through a valve
const SLOWDOWN = 0.5;
/** How far (design px) a volume (L) moves the blood in a lumen of this width (design px). */
export function travel(volL: number, annulusMm: number, width: number): number {
  if (!(annulusMm > 0) || !(width > 0)) return 0;
  const d = width / PX_PER_ANNULUS; // lumen in annulus diameters
  return (SLOWDOWN * PX_PER_ANNULUS * ((volL * 1e6) / annulusMm ** 3)) / ((Math.PI / 4) * d * d);
}

export interface Line {
  line: Pt[];
  width: number; // at the start
  width2: number; // at the end
}
/** The line of every stream in this outline; a shunt that is closed has none. */
export function streamLines(o: HeartOutline): Partial<Record<StreamId, Line>> {
  const l = (line: Pt[], width: number, width2 = width): Line => ({ line, width, width2 });
  const subclavian = o.arteriesNeck[2] ?? o.arteriesNeckDistal[0] ?? null;
  const p = (...xy: number[]): Pt[] => spline(Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })), false, 8);
  const a = o.aorta.line;
  const cut = (line: Pt[], f0: number, f1: number) => line.slice(Math.round(f0 * (line.length - 1)), Math.round(f1 * (line.length - 1)) + 1);
  const out: Partial<Record<StreamId, Line>> = {
    svc: l([...o.svc.line, { x: 300, y: 590 }], o.svc.width),
    ivc: l([...o.ivc.line, { x: 300, y: 620 }], o.ivc.width),
    tricuspid: l(p(290, 610, 375, 698, 460, 775, 560, 850), 90),
    rvot: l(p(560, 830, 530, 720, 497, 592), 78),
    paTrunk: l(cut(o.paMain.line, 0, 0.56), o.paMain.width),
    paLeft: l(cut(o.paMain.line, 0.5, 1), o.paMain.width),
    paRight: l(o.paRight.line, o.paRight.width),
    pvRightUp: l(o.pulmVeins[0].line, 40),
    pvRightLow: l(o.pulmVeins[1].line, 40),
    pvLeftUp: l(o.pulmVeins[2].line, 40),
    pvLeftLow: l(o.pulmVeins[3].line, 40),
    mitral: l(p(735, 490, 755, 591, 765, 690, 775, 800), 100),
    lvot: l(p(745, 790, 690, 700, 617, 595), 78),
    ascending: l(cut(a, 0, 0.6), o.aorta.width),
    arch: l(cut(a, 0.55, 0.95), o.aorta.width),
    descending: l(o.aortaDown.line, o.aortaDown.width),
    neck0: l(o.arteriesNeck[0].line, o.arteriesNeck[0].width),
    neck1: l(o.arteriesNeck[1].line, o.arteriesNeck[1].width),
    // the left subclavian: off the arch normally, off the DUCT-FED segment in an interrupted type II
    ...(subclavian ? { neck2: l(subclavian.line, subclavian.width) } : {}),
  };
  if (o.paTrunk) {
    out.paTrunk = l(o.paTrunk.line, o.paTrunk.width, o.paTrunk.width2);
    out.paLeft = l(o.paMain.line, o.paMain.width);
    const r = o.paTrunk.width;
    out.rvot = l(p(540, 850, 505, 740, 500, 650, 496, 596), 78, r);
  }
  if (o.override) {
    const { a: ra, b: rb } = o.valves.aortic;
    const ring = { x: (ra.x + rb.x) / 2, y: (ra.y + rb.y) / 2 };
    out.lvot = l(p(750, 790, 700, 700, ring.x + 18, ring.y - 6), 60);
    out.rvao = l(p(520, 850, 570, 740, ring.x - 18, ring.y + 6), 60);
  }
  if (o.atresia.pulmonary) delete out.rvot, delete out.paTrunk;
  if (o.aortaRoot) {
    for (const k of ["mitral", "lvot", "ascending"] as const) delete out[k];
    out.arch = l(cut(a, 0, 0.92), o.aorta.width);
    out.coronary = l([...o.aortaRoot.line].reverse(), o.aortaRoot.width);
  }
  if (o.duct) out.duct = l(o.duct.line, o.duct.width, o.duct.width2);
  if (!o.centralPa) delete out.paTrunk, delete out.paLeft, delete out.paRight;
  for (const m of o.mapcas) out[m.id] = l(m.tube.line, m.tube.width);
  if (o.confluence) out.confluence = l(o.confluence.line, o.confluence.width);
  if (o.anomalousVein) out.anomalousVein = l(o.anomalousVein.line, o.anomalousVein.width);
  for (const k of ["fo", "vsd"] as const) {
    const h = o[k];
    if (!h) continue;
    const reach = 45;
    let c = h.center;
    if (k === "vsd" && o.override) {
      // over the crest of the septum, below the aortic valve
      const { crestL, crestR } = o.override;
      const { a: ra, b: rb } = o.valves.aortic;
      c = { x: 0.3 * (ra.x + rb.x) + 0.2 * (crestL.x + crestR.x), y: 0.3 * (ra.y + rb.y) + 0.2 * (crestL.y + crestR.y) };
    }
    const at = (d: number): Pt => ({ x: c.x + h.flow.x * d, y: c.y + h.flow.y * d });
    out[k] = l([at(-h.depth / 2 - reach), at(0), at(h.depth / 2 + reach)], h.width);
  }
  return out;
}

export interface Streak {
  x: number;
  y: number;
  dx: number; // tail
  dy: number;
  fade: number; // 0..1, towards the ends of the line
}
// fixed pseudo-random numbers, so a streak keeps its place across the vessel
const rnd = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** The streaks of one line after its blood has moved `offset`; `step` is the last movement. */
export function streaks(l: Line, offset: number, step: number): Streak[] {
  const at: number[] = [0];
  for (let i = 1; i < l.line.length; i++) at.push(at[i - 1] + Math.hypot(l.line[i].x - l.line[i - 1].x, l.line[i].y - l.line[i - 1].y));
  const len = at[at.length - 1];
  if (!(len > 0)) return [];
  const n = Math.max(3, Math.round((len * Math.max(l.width, l.width2)) / 1500));
  const longest = Math.min(Math.abs(step) * 1.3, 30);
  const out: Streak[] = [];
  for (let i = 0; i < n; i++) {
    const raw = ((i + 0.8 * rnd(i, 1)) / n) * len + offset;
    const s = ((raw % len) + len) % len;
    // the tail stays inside the cut end of the vessel
    const tail = step < 0 ? -Math.min(longest, len - s) : Math.min(longest, s);
    let k = 1;
    while (k < at.length - 1 && at[k] < s) k++;
    const [a, b] = [l.line[k - 1], l.line[k]];
    const seg = at[k] - at[k - 1] || 1;
    const f = (s - at[k - 1]) / seg;
    const [tx, ty] = [(b.x - a.x) / seg, (b.y - a.y) / seg];
    const half = Math.max(0, (l.width + (l.width2 - l.width) * (s / len)) / 2 - 6);
    const side = (2 * rnd(i, 2) - 1) * half;
    out.push({
      x: a.x + (b.x - a.x) * f - ty * side,
      y: a.y + (b.y - a.y) * f + tx * side,
      dx: -tx * tail,
      dy: -ty * tail,
      fade: Math.min(1, Math.min(s, len - s) / (0.14 * len)),
    });
  }
  return out;
}
