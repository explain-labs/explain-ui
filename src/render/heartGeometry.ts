// Shapes of the animated heart view: live values in, outlines out. Pure functions, no drawing.
//
// A frontal cut-away seen from the front, so the patient's right is on the left. Everything is in a
// fixed design box (BOX); the renderer scales it to the canvas. The valve rings stay where they are;
// the free walls move with the volume of their chamber and the septum with its own deflection.

export interface Pt {
  x: number;
  y: number;
}
export const BOX = { x: 100, y: 40, w: 870, h: 1030 };

/** How the heart is built. tof: the aorta overrides a subaortic VSD and the RV outflow is narrow.
 *  hlhs: mitral and aortic atresia, a small cavity in a thick LV and a narrow ascending aorta.
 *  tapvc: the pulmonary veins never reach the left atrium — they meet in a confluence behind it and
 *  drain somewhere on the systemic venous side. WHERE is the Darling type, and `pvcCardiac` /
 *  `pvcInfra` carry it: neither is the supracardiac route, up a vertical vein and across the innominate
 *  vein into the superior caval vein; `pvcCardiac` is a short coronary sinus along the atrioventricular
 *  groove into the right atrium; `pvcInfra` is a descending vein down behind the heart, through the
 *  diaphragm, into the inferior caval vein.
 *  paivs: pulmonary atresia with an intact ventricular septum, after chd-diagrams.com 077_1 (tripartite RV)
 *  and 077_3 (small RV, cyanosis): no VSD, a thick-walled blind RV whose narrow infundibulum ends at the
 *  plate of an atretic pulmonary valve, a thin trunk and thin branches fed through the duct. How small
 *  the RV is comes from its live volume, and the mixed (purple) left heart from the live saturations.
 *  Pulmonary atresia with a VSD and major aortopulmonary collaterals (MAPCAs) is the tof anatomy with an
 *  atretic outflow, plus the collaterals (`mapcaR` / `mapcaL`) and, in the collateral-only type, no
 *  central pulmonary arteries at all (`centralPa` false): chd-diagrams.com 079 and 080. */
export type Anatomy = "normal" | "tof" | "hlhs" | "tapvc" | "paivs";
/** Obstruction of the aortic arch, which is a property of the great vessels rather than of the chambers,
 *  so it is tracked beside `Anatomy` and not inside it. coarctation: a shelf of ductal tissue narrows the
 *  isthmus, and narrows further as the duct constricts. interrupted: the arch is simply discontinuous. */
export type Arch = "normal" | "coarctation" | "interrupted";

/** Chamber and vessel sizes are cbrt(volume) / mitral annulus diameter, see `sizeOf`. */
export interface HeartShape {
  lv: number;
  rv: number;
  la: number;
  ra: number;
  ao: number;
  pa: number;
  septum: number; // deflection volume / annulus diameter cubed, + = towards the RV
  mitral: number; // leaflets: 0 = shut, 1 = open
  tricuspid: number;
  aortic: number;
  pulmonary: number;
  ductAo: number; // diameters / annulus diameter, 0 = closed
  ductPa: number;
  fo: number;
  vsd: number;
  anatomy: Anatomy;
  rvot: number; // tof: diameter of the RV outflow / annulus diameter, 0 = atresia
  arch: Arch; // obstruction of the aortic arch at the isthmus
  isthmus: number; // coarctation: lumen of the isthmus / annulus diameter
  pvc: number; // tapvc: the anomalous channel's own lumen / annulus diameter
  pvcLumen: number; // tapvc: its narrowest point, where it crosses the left pulmonary artery
  pvcCardiac: boolean; // tapvc: cardiac type (into the right atrium) rather than supracardiac
  pvcInfra: boolean; // tapvc: infracardiac type (down, below the diaphragm) rather than supracardiac
  tv: number; // tricuspid annulus / mitral annulus diameter, 0 = not known (drawn normal)
  // MAPCAs: lumen / annulus diameter of each collateral to the patient's right (R) and left (L) lung, in two
  // places per side - [lower, upper] - so a patient with one per lung fills the lower ones. 0 = none
  mapcaR: number[];
  mapcaL: number[];
  centralPa: boolean; // false: no central pulmonary arteries (PA-VSD with collaterals only)
}
/** Design px of a width of one mitral annulus; keeps vessels, duct and defects in proportion. */
export const PX_PER_ANNULUS = 122;

// Usual largest size over a beat. It is the same from a 24 wk fetus to an adult (LV 1.55-1.78), so one
// drawing fits every patient, while a dilated or an empty chamber still looks like one.
export const REF: HeartShape = {
  lv: 1.7, rv: 1.88, la: 1.5, ra: 1.42, ao: 1.55, pa: 1.55,
  septum: 0, mitral: 0, tricuspid: 0, aortic: 0, pulmonary: 0,
  ductAo: 0, ductPa: 0, fo: 0, vsd: 0, anatomy: "normal", rvot: 0.73, arch: "normal", isthmus: 0,
  pvc: 0, pvcLumen: 0, pvcCardiac: false, pvcInfra: false, tv: 0,
  mapcaR: [0, 0], mapcaL: [0, 0], centralPa: true,
};
// A tricuspid annulus this size relative to the mitral one is drawn at the full ring: the median of neonates
// with PA-IVS whose valve was big enough for a decompressed, biventricular repair (Manhem 2025, TV z ~0).
// Smaller rings shrink in proportion - the small-RV type is 0.50-0.57 - and larger ones are not enlarged.
const TV_FULL = 0.95;

/** Dimensionless size of a volume (L) in a heart with this mitral annulus (mm). */
export function sizeOf(volL: number, annulusMm: number): number {
  return annulusMm > 0 && volL > 0 ? Math.cbrt(volL * 1e6) / annulusMm : 0;
}
/** Dimensionless septal deflection of a (signed) volume in L. */
export function septumOf(volL: number, annulusMm: number): number {
  return annulusMm > 0 ? (volL * 1e6) / annulusMm ** 3 : 0;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const pt = (x: number, y: number): Pt => ({ x, y });
const lerp = (a: Pt, b: Pt, f: number): Pt => pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);

/** How far the free walls stand from the core of the chamber, 1 = the reference shape. */
export function stretch(size: number, ref: number): number {
  const r = Number.isFinite(size) && size > 0 ? size / ref : 0;
  return clamp(Math.pow(r, 1.2), 0.3, 1.45);
}

/** A smooth curve (Catmull-Rom) through the points, sampled as a polyline. */
export function spline(p: Pt[], closed: boolean, steps = 10): Pt[] {
  const n = p.length;
  const at = (i: number) => (closed ? p[(i + n) % n] : p[clamp(i, 0, n - 1)]);
  const out: Pt[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const f = (p0: number, p1: number, p2: number, p3: number) =>
        0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3);
      out.push(pt(f(a.x, b.x, c.x, d.x), f(a.y, b.y, c.y, d.y)));
    }
  }
  if (!closed) out.push(p[n - 1]);
  return out;
}

export function area(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    s += p[i].x * q.y - q.x * p[i].y;
  }
  return Math.abs(s) / 2;
}

// ---- valves ---------------------------------------------------------------------------------
export interface Valve {
  a: Pt; // hinges on the annulus
  b: Pt;
  flow: Pt; // unit vector downstream
  leaflets: [Pt[], Pt[]]; // each from its hinge to its free edge
  gap: number; // distance between the free edges
}
const RINGS = {
  tricuspid: { a: pt(415, 648), b: pt(335, 748) },
  mitral: { a: pt(674, 582), b: pt(836, 600) },
  pulmonary: { a: pt(452, 596), b: pt(538, 588) },
  aortic: { a: pt(574, 606), b: pt(656, 580) },
};
export type ValveName = keyof typeof RINGS;
// a point well inside the chamber or vessel the valve opens into
const DOWNSTREAM: Record<ValveName, Pt> = {
  tricuspid: pt(520, 800), mitral: pt(755, 760), pulmonary: pt(520, 480), aortic: pt(580, 480),
};

// Each leaflet in long-axis section, shut and open, from its hinge to its free edge. In ring widths:
// [along the ring from its own hinge, downstream]. The AV valves have a long leaflet (a: anterior) and a
// short one, which meet off centre with their edges turned down; the cusps of the arterial valves sag
// towards the ventricle and meet with their edges up, and lie against the wall of the artery when open.
type Shape = [number, number][];
interface Leaflet {
  shut: Shape;
  open: Shape;
}
const ANTERIOR: Leaflet = {
  shut: [[0, 0], [0.24, 0.12], [0.48, 0.18], [0.583, 0.27], [0.602, 0.39]],
  open: [[0, 0], [0.03, 0.2], [0.07, 0.38], [0.09, 0.55], [0.085, 0.72]],
};
const POSTERIOR: Leaflet = {
  shut: [[0, 0], [0.13, 0.09], [0.29, 0.17], [0.375, 0.26], [0.392, 0.39]],
  open: [[0, 0], [0.025, 0.14], [0.05, 0.28], [0.062, 0.41], [0.06, 0.54]],
};
const CUSP: Leaflet = {
  shut: [[0, 0], [0.13, -0.09], [0.33, -0.05], [0.46, 0.1], [0.497, 0.3]],
  open: [[0, 0], [0.035, 0.15], [0.055, 0.32], [0.06, 0.5], [0.05, 0.68]],
};
const LEAFLETS: Record<ValveName, [Leaflet, Leaflet]> = {
  mitral: [ANTERIOR, POSTERIOR], tricuspid: [ANTERIOR, POSTERIOR], aortic: [CUSP, CUSP], pulmonary: [CUSP, CUSP],
};
const lengthOf = (p: Pt[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);

export function valve(name: ValveName, zeta: number, { a, b }: { a: Pt; b: Pt } = RINGS[name]): Valve {
  const z = clamp(Number.isFinite(zeta) ? zeta : 0, 0, 1);
  const ring = pt(b.x - a.x, b.y - a.y);
  const w = Math.hypot(ring.x, ring.y);
  let flow = pt(-ring.y / w, ring.x / w);
  const mid = lerp(a, b, 0.5);
  const d = DOWNSTREAM[name];
  if ((d.x - mid.x) * flow.x + (d.y - mid.y) * flow.y < 0) flow = pt(-flow.x, -flow.y);
  const leaflet = (l: Leaflet, hinge: Pt, s: 1 | -1): Pt[] => {
    const at = (f: number) =>
      spline(l.shut.map(([u, v], i) => {
        const x = (u + (l.open[i][0] - u) * f) * s;
        const y = (v + (l.open[i][1] - v) * f) * w;
        return pt(hinge.x + ring.x * x + flow.x * y, hinge.y + ring.y * x + flow.y * y);
      }), false, 6);
    const line = at(z);
    // a leaflet does not stretch: keep the length it has when shut
    const k = lengthOf(at(0)) / lengthOf(line);
    return line.map((p) => lerp(hinge, p, k));
  };
  const [la, lb] = LEAFLETS[name];
  const leaflets: [Pt[], Pt[]] = [leaflet(la, a, 1), leaflet(lb, b, -1)];
  const [ta, tb] = leaflets.map((l) => l[l.length - 1]);
  return { a, b, flow, leaflets, gap: Math.hypot(ta.x - tb.x, ta.y - tb.y) };
}

/** A papillary muscle with the chordae that run from its tip to a leaflet. Simplified: in a real heart
 *  each muscle holds both leaflets, but in one plane those chordae only cross. */
export interface Papillary {
  base: Pt; // on the wall of the ventricle
  tip: Pt;
  width: number;
  chordae: Pt[][];
}
function papillary(base: Pt, v: Valve, leaflet: 0 | 1, size: number): Papillary {
  const ring = lerp(v.a, v.b, 0.5);
  const tip = lerp(base, ring, clamp(size / Math.hypot(ring.x - base.x, ring.y - base.y), 0, 0.36));
  const l = v.leaflets[leaflet];
  // to the free edge and to the belly
  const chordae = [1, 0.9, 0.78, 0.62].map((f, i) => {
    const end = l[Math.round(f * (l.length - 1))];
    const bow = 0.035 * i * (leaflet ? 1 : -1);
    const m = lerp(tip, end, 0.55);
    return spline([tip, pt(m.x - (end.y - tip.y) * bow, m.y + (end.x - tip.x) * bow), end], false, 6);
  });
  return { base, tip, width: size * 0.42, chordae };
}

// ---- chambers -------------------------------------------------------------------------------
// a free-wall point moves towards or away from its core as the chamber empties or fills
const wallPoint = (core: Pt, ref: Pt, g: number) => lerp(core, ref, g);

/** The collaterals, one stream each: R/L is the patient's lung (the picture is a frontal view, so R is
 *  drawn on the left), 0 the lower place and 1 the upper one. */
export type MapcaId = "mapcaR0" | "mapcaR1" | "mapcaL0" | "mapcaL1";
export interface HeartOutline {
  lv: Pt[];
  rv: Pt[];
  la: Pt[];
  ra: Pt[];
  lvMuscle: Pt[] | null; // hlhs: the outside of the LV; its lower side lies behind the RV
  lvWall: number; // wall thickness
  rvWall: number;
  septumMid: Pt; // LV side of the septum, half way
  valves: Record<ValveName, Valve>;
  papillaries: { lv: Papillary[]; rv: Papillary[] };
  aorta: Tube;
  arteriesNeck: Tube[]; // branches off the ascending aorta/arch, carrying left ventricular blood
  arteriesNeckDistal: Tube[]; // interrupted type II: branches off the DUCT-FED segment, carrying duct blood
  aortaDown: Tube;
  aortaRoot: Cone | null; // hlhs: the narrow ascending aorta, blind at its start; `aorta` then starts at the arch
  aortaDistal: Tube | null; // interrupted arch: the descending aorta, a separate vessel fed only by the duct
  coarctation: Waist | null; // the shelf at the isthmus
  paMain: Tube; // trunk and left branch in one; tof: the left branch only
  paTrunk: Cone | null; // tof: the trunk, narrow at the valve
  paRight: Tube;
  paFork: Tube; // the first part of the right branch, in front of the aorta: opens into the trunk
  svc: Tube;
  ivc: Tube;
  pulmVeins: Tube[];
  // tapvc: the anomalous route. The confluence runs BEHIND the left atrium, so it is drawn before it
  // and the atrium covers its middle — which is what the lesion looks like on a cut-away, and what the
  // Basel figure shows with a dotted hidden contour.
  pvcCardiac: boolean; // tapvc: which Darling type, so the renderer knows what the channel empties into
  pvcInfra: boolean;
  confluence: Tube | null;
  // The vertical vein and the innominate vein are ONE tube, not two butted together: drawn as separate
  // vessels each gets a wall all round and the corner between them reads as plumbing. Its far end runs
  // INTO the caval vein and it shares that layer, so the two merge with no seam - the same trick the
  // duct uses where it meets the aorta.
  anomalousVein: Tube | null;
  pvStenosis: Waist | null; // the pinch where the vertical vein crosses the left pulmonary artery
  // cardiac type: the mouth of the coronary sinus, in the wall of the right atrium between the fossa
  // ovalis above it and the tricuspid annulus below. The atrium is cut open in this view, so its ostia
  // are things you can see into - which is the only way this short a channel reads at all.
  pvcOstium: Hole | null;
  duct: Cone | null; // aortic end first
  fo: Hole | null;
  vsd: Hole | null;
  override: Override | null; // tof
  atresia: { pulmonary: boolean; left: boolean }; // valves that never formed: no leaflets, no opening
  valvePlate: boolean; // paivs: the atretic pulmonary valve is a plate at the blind end of the trunk (membranous atresia)
  centralPa: boolean; // false: no pulmonary trunk and no branches are drawn (PA-VSD with collaterals only)
  mapcas: { id: MapcaId; tube: Tube }[]; // the collaterals, off the descending aorta, behind the heart
}
/** A narrowing of a vessel: where it sits, which way the vessel runs there, the vessel's own width and
 *  the lumen left open. Used for the coarctation shelf and for the pinched vertical vein of TAPVC —
 *  different lesions, the same drawing, because both are a waist in a tube. */
export interface Waist {
  center: Pt;
  along: Pt; // unit tangent of the arch at that point
  vessel: number; // full width of the vessel there
  lumen: number; // what the narrowing leaves open
}
/** @deprecated the old name of `Waist`, kept so existing imports still read. */
export type Coarctation = Waist;
/** tof: the opening under the overriding aorta, between the aortic ring and the crest of the septum. */
export interface Override {
  crestL: Pt;
  crestR: Pt;
  wall: number; // thickness of the septum
  low: Pt; // a point further down inside the septum
}
/** A vessel that narrows or widens from `width` to `width2`: evenly, or mostly at the end (`flare` > 1). */
export type Cone = Tube & { width2: number; flare?: number; blind?: boolean };
/** Width of a cone at fraction f of its line; one that flares is at full width just before its end. */
export const coneWidth = (t: Cone, f: number) => t.width + (t.width2 - t.width) * (t.flare ? Math.min(1, f / 0.95) ** t.flare : f);
/** A gap in a septum. */
export interface Hole {
  center: Pt;
  flow: Pt; // unit vector left to right
  width: number;
  depth: number; // thickness of the septum
}
export interface Tube {
  line: Pt[];
  width: number;
}
const tube = (pts: Pt[], width: number): Tube => ({ line: spline(pts, false, 12), width });
/** A tortuous vessel: the smooth course through `pts`, rippled sideways by `amp` design px every `wave` px.
 *  The ripple grows from nothing over the first `wave` px, so the vessel leaves its parent straight. */
export function wavy(pts: Pt[], width: number, amp = 5, wave = 95): Tube {
  const l = spline(pts, false, 16);
  let s = 0;
  const line = l.map((q, i) => {
    if (i) s += Math.hypot(q.x - l[i - 1].x, q.y - l[i - 1].y);
    const a = l[Math.max(0, i - 1)];
    const b = l[Math.min(l.length - 1, i + 1)];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const off = amp * Math.min(1, s / wave) * Math.sin((2 * Math.PI * s) / wave);
    return pt(q.x - ((b.y - a.y) / d) * off, q.y + ((b.x - a.x) / d) * off);
  });
  return { line, width };
}
/** Is the point inside the closed outline (even-odd)? */
export function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
/** Is the point within a tube? */
export function onTube(p: Pt, t: Tube): boolean {
  const r2 = (t.width / 2) ** 2;
  return t.line.some((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 <= r2);
}
/** The stretches of `t` that lie under any of the given outlines or tubes, as tubes of their own: what a
 *  vessel running behind them hides, and so what the renderer traces as a dashed course. */
export function hiddenRuns(t: Tube, polys: Pt[][], tubes: Tube[]): Tube[] {
  const runs: Tube[] = [];
  let run: Pt[] = [];
  for (const q of t.line) {
    if (polys.some((p) => inside(q, p)) || tubes.some((u) => onTube(q, u))) run.push(q);
    else if (run.length) (run.length > 2 && runs.push({ line: run, width: t.width }), (run = []));
  }
  if (run.length > 2) runs.push({ line: run, width: t.width });
  return runs;
}

/**
 * A place on a vessel's own line: the point nearest `to`, stepped `back` design px along the line
 * towards its start, with the unit tangent there. A narrowing has to be positioned this way rather
 * than from a written-down coordinate - give it a fixed point and the first time the vessel's course
 * is edited the waist is left sitting beside the vessel instead of across it.
 */
function placeOn(t: Tube, to: Pt, back = 0): { center: Pt; along: Pt } {
  const l = t.line;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < l.length; i++) {
    const d = (l[i].x - to.x) ** 2 + (l[i].y - to.y) ** 2;
    if (d < bestD) [bestD, best] = [d, i];
  }
  let i = best;
  for (let left = back; i > 0 && left > 0; i--) left -= Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y);
  const [a, b] = [l[Math.max(0, i - 1)], l[Math.min(l.length - 1, i + 1)]];
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { center: l[i], along: pt((b.x - a.x) / d, (b.y - a.y) / d) };
}

const SEPTUM_SHIFT = 55; // design px per unit of `septum`

/** The ring at the start of a vessel: square to it and as wide as its lumen, so valve and vessel fit. */
function ringOf(t: Tube): { a: Pt; b: Pt } {
  const [p, q] = t.line;
  const d = Math.hypot(q.x - p.x, q.y - p.y);
  const r = t.width / 2 + 1;
  const [x, y] = [((q.y - p.y) / d) * r, (-(q.x - p.x) / d) * r];
  return { a: pt(p.x + x, p.y + y), b: pt(p.x - x, p.y - y) };
}

// The tricuspid ring at the patient's annulus: shrunk about its centre when the valve is small (the
// hypoplastic RV of PA-IVS), so the RV inflow - and with it the RV cavity, which hangs off the ring - looks it
function tricuspidRing(tv: number): { a: Pt; b: Pt } {
  const { a, b } = RINGS.tricuspid;
  const f = tv > 0 ? clamp(tv / TV_FULL, 0.45, 1) : 1;
  const mid = lerp(a, b, 0.5);
  return { a: lerp(mid, a, f), b: lerp(mid, b, f) };
}

// hlhs: the RV is the only pump and makes the lower border and the apex; the LV is a thick muscle on its
// left shoulder. Its upper side is the floor of the left atrium, where the mitral valve never formed; the small
// cavity below it neither fills nor empties
function hlhsShapes(gr: number) {
  const reach = Math.pow(gr, 0.6);
  const rvApex = wallPoint(pt(650, 800), pt(842, 938), reach);
  return {
    lv: spline([pt(668, 640), pt(728, 612), pt(786, 598), pt(822, 610), pt(831, 662), pt(828, 712), pt(802, 728), pt(752, 700), pt(706, 668)], true, 13),
    muscle: spline(
      [
        pt(585, 612), pt(645, 602), pt(700, 576), pt(775, 554), pt(848, 540), pt(896, 562), pt(922, 660), pt(928 - (842 - rvApex.x) * 0.45, 780 - (938 - rvApex.y) * 0.4),
        pt(rvApex.x + 62, rvApex.y - 74), pt(rvApex.x + 22, rvApex.y - 14), pt(rvApex.x - 60, rvApex.y - 60), pt(640, 750),
      ],
      true,
    ),
    rvApex,
    inflow: pt(625, 985),
    septal: pt(622, 716),
    septalLow: pt(738, 832),
  };
}

// The collaterals' courses, after chd-diagrams.com 079 and 080_2: off the descending aorta, behind the
// heart, out to each hilum. The lower pair runs just below where the pulmonary branches go and is the one a
// patient with a single collateral per lung has; the upper pair takes the branches' own level, which is
// empty when there are no central pulmonary arteries. The patient's right lung is the picture's left.
const MAPCA_COURSE: Record<MapcaId, Pt[]> = {
  mapcaR0: [pt(742, 470), pt(600, 458), pt(450, 442), pt(300, 434), pt(110, 436)],
  mapcaR1: [pt(744, 420), pt(610, 398), pt(430, 378), pt(260, 372), pt(110, 380)],
  mapcaL0: [pt(746, 445), pt(800, 418), pt(880, 398), pt(965, 388)],
  mapcaL1: [pt(748, 400), pt(800, 362), pt(880, 336), pt(965, 322)],
};
function mapcaTubes(s: HeartShape, px: (d: number, max: number) => number): { id: MapcaId; tube: Tube }[] {
  const out: { id: MapcaId; tube: Tube }[] = [];
  for (const [side, lumens] of [["R", s.mapcaR], ["L", s.mapcaL]] as const)
    (lumens ?? []).slice(0, 2).forEach((d, i) => {
      if (!(d > 0)) return;
      const id = `mapca${side}${i}` as MapcaId;
      out.push({ id, tube: wavy(MAPCA_COURSE[id], clamp(px(d, 40), 12, 40)) });
    });
  return out;
}

export function outline(s: HeartShape): HeartOutline {
  const tof = s.anatomy === "tof";
  const hlhs = s.anatomy === "hlhs";
  const tapvc = s.anatomy === "tapvc";
  const paivs = s.anatomy === "paivs";
  const cardiac = tapvc && s.pvcCardiac;
  const infra = tapvc && !cardiac && s.pvcInfra;
  // holes, duct and outflow tract at their live size; the smallest stay just visible
  const px = (d: number, max: number) => (d > 0 ? clamp(d * PX_PER_ANNULUS, 5, max) : 0);
  const gl = stretch(s.lv, REF.lv);
  const gr = stretch(s.rv, REF.rv);
  const gla = stretch(s.la, REF.la);
  const gra = stretch(s.ra, REF.ra);
  // the same muscle around a smaller cavity is thicker; an RV that pumps at systemic pressure is as thick as an LV
  const lvWall = clamp(32 * Math.pow(gl, -0.75), 20, 62);
  // paivs: the blind RV contracts against an atretic valve at suprasystemic pressure, so it is as thick as tof's
  const thickRv = tof || hlhs || paivs;
  const rvWall = clamp((thickRv ? 28 : 15) * Math.pow(gr, -0.75), 10, thickRv ? 46 : 30);

  // the trunk rises into the arch and divides there, below the duct
  const wPa = 76 * clamp(s.pa > 0 ? s.pa / REF.pa : 1, 0.6, 1.5);
  const paLine = [pt(495, 594), pt(503, 526), pt(543, 442), pt(604, 366), pt(700, 342), pt(810, 330), pt(945, 315)];
  const whole = tube(paLine, wPa * 0.92);
  const rvot = px(s.rvot, 70);
  const paAtresia = tof && !rvot;
  const trunkEnd = 38; // the bifurcation, as an index on the line
  // paivs: the trunk is hypoplastic but present right down to the valve plate (Basel 077_1, label 2), and
  // the branches are thin too: they have only ever carried what the duct sends them
  // PA-VSD with collaterals: the central arteries that are there are small, part of the lungs being fed elsewhere
  const collaterals = [...(s.mapcaR ?? []), ...(s.mapcaL ?? [])].some((d) => d > 0);
  const branches = paivs || collaterals ? 0.6 : 0.74;
  const paTrunk: Cone | null = tof
    ? { line: whole.line.slice(0, trunkEnd + 1), width: paAtresia ? 12 : Math.max(22, rvot * 1.1), width2: wPa * 0.74 }
    : paivs
      ? { line: whole.line.slice(0, trunkEnd + 1), width: 26, width2: wPa * branches }
      : null;
  const paMain: Tube = paTrunk ? { line: whole.line.slice(trunkEnd - 2), width: wPa * branches } : whole;
  const v = {
    tricuspid: valve("tricuspid", s.tricuspid, tricuspidRing(s.tv)),
    mitral: valve("mitral", hlhs ? 0 : s.mitral),
    pulmonary: valve("pulmonary", s.pulmonary, ringOf(paTrunk ?? paMain)),
    aortic: valve("aortic", hlhs ? 0 : s.aortic, tof ? { a: pt(553, 618), b: pt(650, 584) } : undefined),
  };

  // septum: n points from the LV to the RV; flat at zero deflection, and it thickens into the LV
  const n = pt(-0.87, 0.49);
  const shift = clamp(Number.isFinite(s.septum) ? s.septum * SEPTUM_SHIFT : 0, -60, 60);
  const top = RINGS.aortic.a;
  const apex = wallPoint(pt(735, 770), pt(788, 898), Math.pow(gl, 0.5)); // the long axis shortens less
  const into = 9 * (1 - gl);
  const sept = (f: number, k: number) => {
    const p = lerp(top, apex, f);
    return pt(p.x + n.x * (shift * k - into), p.y + n.y * (shift * k - into));
  };
  const vsd = px(s.vsd, 100);
  // tof: the septum ends in a crest, as far below the aortic ring as the defect is wide
  const s1 = tof ? sept(clamp(0.1 + vsd / 360, 0.1, 0.45), 0.85) : sept(0.33, 0.85);
  const septumMid = sept(0.62, 1);
  const septumTop = tof ? lerp(v.aortic.a, v.aortic.b, 0.5) : top;

  const core = pt(700, 730);
  const single = hlhs ? hlhsShapes(gr) : null;
  const lv = single
    ? single.lv
    : spline(
        [
          septumTop,
          v.aortic.b,
          v.mitral.a,
          v.mitral.b,
          wallPoint(pt(745, 675), pt(893, 690), gl),
          wallPoint(core, pt(880, 800), gl),
          apex,
          septumMid,
          s1,
        ],
        true,
      );

  // RV: its septal side follows the LV's, one septum further
  const gap = lvWall * 1.12;
  const over = (p: Pt) => pt(p.x + n.x * gap, p.y + n.y * gap);
  const rvApex = single ? single.rvApex : wallPoint(pt(630, 810), pt(728, 938), Math.pow(gr, 0.6));
  const rcore = pt(545, 770);
  const inflow = wallPoint(rcore, single ? single.inflow : pt(580, 958), gr);
  // tof: a muscular channel under the pulmonary valve, and the outlet septum between it and the aorta
  const c = paAtresia ? 9 : rvot / 2;
  const channel = [pt(497 - c, paAtresia ? 628 : 640), pt(503 + c, paAtresia ? 632 : 644)];
  const septal = single ? single.septal : over(s1);
  const septalLow = single ? single.septalLow : over(septumMid);
  const rv = spline(
    [
      v.tricuspid.a,
      ...(paAtresia ? channel : tof ? [channel[0], v.pulmonary.a, v.pulmonary.b, channel[1]] : [v.pulmonary.a, v.pulmonary.b]),
      ...(tof ? [pt(v.aortic.a.x - 6, v.aortic.a.y + 34), v.aortic.a] : []),
      septal,
      septalLow,
      rvApex,
      inflow,
      wallPoint(rcore, pt(440, 912), gr),
      wallPoint(rcore, pt(345, 830), gr),
      v.tricuspid.b,
    ],
    true,
  );

  const lcore = pt(690, 510);
  const la = spline(
    [
      v.mitral.a,
      pt(560, 588),
      pt(440, 566),
      pt(440, 490),
      wallPoint(lcore, pt(570, 418), gla),
      wallPoint(lcore, pt(730, 396), gla),
      wallPoint(lcore, pt(862, 432), gla),
      wallPoint(lcore, pt(892, 528), gla),
      v.mitral.b,
    ],
    true,
  );

  const racore = pt(300, 600);
  const ra = spline(
    [
      v.tricuspid.a,
      pt(410, 560),
      pt(400, 488),
      wallPoint(racore, pt(325, 440), gra),
      wallPoint(racore, pt(205, 480), gra),
      wallPoint(racore, pt(158, 600), gra),
      wallPoint(racore, pt(188, 720), gra),
      wallPoint(racore, pt(262, 772), gra),
      v.tricuspid.b,
    ],
    true,
  );

  const [fo, dAo, dPa] = [px(s.fo, 64), px(s.ductAo, 70), px(s.ductPa, 70)];
  const vsdAt = sept(0.36, 0.9);

  const wAo = 82 * clamp(s.ao > 0 ? s.ao / REF.ao : 1, 0.6, 1.5);
  const aortaLine = spline(
    [tof ? pt(602, 604) : pt(617, 600), pt(tof ? 582 : 592, 530), pt(528, 440), pt(490, 340), pt(525, 240), pt(620, 196), pt(712, 238), pt(746, 330), pt(746, 400)],
    false,
    12,
  );
  const rootEnd = 46; // hlhs: just before the first neck vessel, where the narrow aorta runs into the arch
  // The isthmus: the arch just BEYOND the last neck vessel (the left subclavian). That is where a
  // coarctation shelf sits and where a type I arch is interrupted - compare the Basel drawings
  // "Aortic coarctation with biscuspid aortic valve" and "Interrupted aortic arch Type I"
  // (chd-diagrams.com 047 and 049_1), which both place it on the descending limb past the last branch.
  const lastNeck = pt(688, 222); // left subclavian
  const midNeck = pt(618, 200); // left common carotid
  const nearest = (q: Pt) => {
    let at = 0;
    const d2 = (p: Pt) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    for (let i = 1; i < aortaLine.length; i++) if (d2(aortaLine[i]) < d2(aortaLine[at])) at = i;
    return at;
  };
  const neckAt = nearest(lastNeck);
  const isthmusAt = Math.min(aortaLine.length - 2, neckAt + 7);
  // An interrupted arch of Basel's TYPE II (= Celoria-Patton type B, the one this scenario models, with a
  // VSD and the 22q11 association) breaks BETWEEN the left common carotid and the left subclavian - not
  // beyond the last branch, which is type I. Two things follow, and both are in their figure
  // "Interrupted aortic arch Type II with ventricular septal defect (VSD)" (chd-diagrams.com 050_2):
  // the left subclavian hangs off the DUCT-FED segment and so carries duct blood, and the break itself
  // sits high on the arch in clear space. That second point is what makes the lesion legible at all here:
  // paMain is drawn last, over everything, from y=315 down, so a break on the descending limb (y~300) is
  // covered by it - which is exactly why the type I drawing read as a continuous aorta.
  // The break has to be WIDER THAN THE VESSEL to read as one: both ends are stroked with a round cap of
  // radius wAo/2, so the visible gap is the distance between the two ends MINUS wAo. Placed naively -
  // ending just past the carotid and resuming just before the subclavian - that distance is 45 px against
  // a 53 px aorta, i.e. the caps overlap and the arch looks continuous. So the arch stops immediately
  // after the carotid and resumes just past the apex, which puts ~86 px between the ends and leaves a
  // visible gap of about a third of the vessel's width.
  const carotidAt = nearest(midNeck);
  const archEndsAt = Math.min(aortaLine.length - 2, carotidAt + 1);
  const archResumesAt = Math.min(aortaLine.length - 2, Math.max(archEndsAt + 1, neckAt + 3));
  // the subclavian springs a little way ALONG the duct-fed segment, not from its very tip: rooted at the
  // tip, the two round-capped strokes diverge from one point and leave a dark notch in the outer corner
  const distalRoot = aortaLine[Math.min(aortaLine.length - 1, archResumesAt + 3)];
  const tA = aortaLine[Math.max(0, isthmusAt - 1)];
  const tB = aortaLine[Math.min(aortaLine.length - 1, isthmusAt + 1)];
  const tLen = Math.hypot(tB.x - tA.x, tB.y - tA.y) || 1;
  const archTangent = pt((tB.x - tA.x) / tLen, (tB.y - tA.y) / tLen);
  // an interrupted arch is drawn as two vessels with a gap between them, so the aorta stops short
  const interrupted = s.arch === "interrupted";
  const archObstructed = s.arch !== "normal";
  // where the duct opens into the aorta when the arch is obstructed: the isthmus itself
  // in an interrupted arch that mouth has to be past the break, on the descending side
  const ductMouth = aortaLine[Math.min(aortaLine.length - 1, interrupted ? isthmusAt + 5 : isthmusAt)];
  // the duct joins the duct-fed segment well below the break, so it never covers it
  // From the isthmus the duct has to reach the pulmonary trunk WITHOUT running the length of the
  // descending aorta, which is 82 px wide and drawn over it, or of the pulmonary trunk, which is drawn
  // after it. So it leaves the arch towards the midline first, into the open corridor under the arch
  // where the duct of a normal heart is drawn, and only then turns down to the trunk.
  const PA_MOUTH = pt(637, 358);
  // An interrupted arch gives the duct somewhere to go: the space the missing arch leaves is empty, and
  // the duct genuinely occupies it. So it takes the SAME shape as a normal heart's duct - down from the
  // aorta's underside to the pulmonary trunk, through the open space under the arch - only rooted on the
  // duct-fed segment instead of on the arch. That keeps most of it clear of paMain (drawn last, from
  // y=315 down) and, more importantly, keeps it continuous with the two vessels it joins.
  const ductLine = interrupted
    ? [pt(716, 243), pt(672, 300), pt(637, 358)]
    : [ductMouth, pt(ductMouth.x - 62, ductMouth.y + 20), lerp(pt(ductMouth.x - 62, ductMouth.y + 20), PA_MOUTH, 0.55), PA_MOUTH];
  // ---- TAPVC: the anomalous pulmonary venous route ------------------------------------------------
  // Supracardiac type I via the innominate vein, drawn after chd-diagrams.com figure 030_2 ("Total
  // anomalous pulmonary venous connection (TAPVC); supracardiac type via inomminate veins"): the four
  // pulmonary veins meet in a confluence behind the left atrium, a vertical vein ascends on the
  // patient's LEFT — the right of a frontal picture — and the innominate vein crosses the top of the
  // picture to the right superior caval vein, where the oxygenated blood meets the caval return.
  //
  // Two deviations from that figure, both deliberate. It draws no atrial communication (the septum is
  // continuous), which no live patient could have, so ours keeps the foramen — it is the only thing
  // filling the left heart. And it omits the whole arterial side, which gives it an empty upper half;
  // ours cannot, so the vertical vein has to cross the left pulmonary artery. That is not a compromise:
  // the crossing between the left pulmonary artery and the left main bronchus is exactly where this type
  // obstructs (Xiang 2022, Rudolph ch. 13), so the pinch is drawn at the crossing point.
  const wPvc = tapvc ? clamp(px(s.pvc, 72), 22, 72) : 0;
  // Where a narrowing goes. Supracardiac: where the left pulmonary artery crosses the ascending limb,
  // then stepped BACK down the vein clear of the artery - the artery is drawn over the vein, which is
  // right, since the vein is caught between the artery in front and the left main bronchus behind and
  // that vice is what pinches it, so a narrowing on the crossing itself is hidden by the very artery
  // that causes it. Cardiac: nowhere in particular, because this type does not obstruct (0 of 13 in
  // Xiang 2022); the anchor is the middle of the sinus, for the case where someone narrows it live.
  // Infracardiac: at the oesophageal hiatus, where the vein passes through the diaphragm - Rudolph's
  // usual site for this type when the vein itself narrows, rather than the liver beyond it. In these
  // scenarios the vein is wide and the liver is the obstruction, so this is only for a live narrowing.
  const PVC_CROSS = cardiac ? pt(438, 576) : infra ? pt(384, 830) : pt(912, 319);
  const PVC_BACK = cardiac || infra ? 0 : 74;
  // The four veins CONVERGE on the two ends of the confluence instead of running in level with it: a
  // confluence at the height of the veins reads as one long pipe laid across the picture, which is what
  // the first attempt drew. Coming in steeply from above and below makes them meet something.
  // The right-sided pair (the picture's left, since this is a frontal view) passes behind the caval
  // vein and the right atrium to reach a confluence that sits behind the LEFT atrium - which is what
  // the Basel figures draw, and why those veins are interrupted where the cava crosses them. They come
  // in BELOW the supracardiac ascending limb rather than at the height of the confluence: level with
  // it they ran straight into the vessel they drain into and disappeared under it.
  const pvcLeft = cardiac ? pt(472, 502) : pt(430, 485);
  const pvcVeins = [
    tube([pt(120, 346), pt(252, 382), pt(pvcLeft.x - 8, pvcLeft.y - 24)], 36),
    tube([pt(120, 600), pt(262, 580), pt(pvcLeft.x - 8, pvcLeft.y + 18)], 36),
    tube([pt(955, 532), pt(902, 520), pt(866, 500)], 36),
    tube([pt(955, 632), pt(902, 596), pt(866, 522)], 36),
  ];
  const pvc = !tapvc
    ? null
    : {
        // Behind the left atrium, where it belongs: the middle of it is therefore hidden, and the
        // renderer traces that hidden span as a dashed line across the atrium - the convention the
        // Basel figure uses for the same stretch. Lifting it clear of the atrium instead would cost the
        // vertical vein its length, and the vertical vein's long climb past the left pulmonary artery
        // is both the anatomy and the site of the obstruction.
        confluence: tube(
          cardiac
            ? [pvcLeft, pt(560, 472), pt(690, 460), pt(800, 466), pt(858, 486)]
            : [pvcLeft, pt(560, 460), pt(690, 454), pt(800, 462), pt(858, 486)],
          wPvc * 0.62,
        ),
        // One vessel from the left end of the confluence to the inside of the caval vein, not a
        // vertical vein and an innominate vein butted together: drawn as two, each got a wall all
        // round and the corner between them read as plumbing. Splined through enough points to keep
        // every bend round.
        //
        // It is drawn at the BACK, so the left atrium, the pulmonary artery, the aorta and its
        // branches all pass in front of it and interrupt it. That is what lets it take a short route
        // close in: hidden stretches read as depth, where a vessel threading the outer margin to stay
        // clear of the arch read as a frame around the picture. (The left brachiocephalic vein really
        // crosses in FRONT of the arch branches; behind them is a deliberate choice for legibility.)
        // Its far end runs well down inside the caval vein, which is drawn later and closes over it.
        //
        // The CARDIAC type takes the other road, and it is short: off the left end of the confluence,
        // down the atrioventricular groove behind the left atrium, and into the right atrium between
        // the fossa ovalis above it and the tricuspid annulus below - which is where the coronary
        // sinus really opens, and the gap the path is threaded through. Its mouth ends inside the
        // right atrium, drawn later, so the atrium closes over it exactly as the cava does for the
        // supracardiac route. Twelve millimetres against forty: that length, not the lumen, is why
        // this type does not obstruct.
        //
        // The INFRACARDIAC type goes the other way again, after chd-diagrams.com figure 030_5 ("TAPVC;
        // infradiaphragmatic type"): one descending vein off the confluence, straight down behind the
        // right atrium and the right ventricle, out below the heart beside the inferior caval vein, and
        // into it from the side - a little higher than the figure, so the caval label stays clear of the
        // junction. The figure ends it there, in the cava, with the colours blending - it
        // shows no liver - and so does this: the portal vein, the liver and the ductus venosus are
        // the circulation diagram's to show, not the heart's. Being longest, this route is the one
        // that obstructs most (7 of 8 in Xiang 2022), but in the model the vein is wide and what
        // obstructs is the liver beyond the frame.
        vein: cardiac
          ? tube([pvcLeft, pt(468, 540), pt(448, 578), pt(410, 596), pt(372, 586)], wPvc * 0.86)
          : infra
            ? tube([pvcLeft, pt(424, 560), pt(404, 680), pt(390, 790), pt(378, 860), pt(358, 908), pt(318, 932), pt(270, 940)], wPvc * 0.86)
            : tube(
              [
                pt(856, 486), pt(896, 456), pt(912, 408), pt(916, 340), pt(910, 262),
                pt(892, 200), pt(840, 166), pt(720, 150), pt(540, 148), pt(400, 156),
                pt(318, 184), pt(272, 226), pt(268, 258),
              ],
              wPvc,
            ),
        waist: null as Waist | null, // set below, from the vein's own line
        // Where the sinus opens into the right atrium. Nothing of this route lies in open space - it
        // runs behind the left atrium and then inside the right one, which is the anatomy and is why
        // the first attempt read as a smudge between two chambers. Drawing the mouth as an opening in
        // the atrial wall, the way the foramen is drawn, is what makes it legible: an ostium you can
        // see into, immediately above the tricuspid annulus and below the fossa.
        // The mouth, drawn FACE ON as a disc rather than as the side view of a tube - which is what
        // the Basel figure does, and the only thing that reads here. This route has no open space
        // anywhere along it: it runs behind the left atrium and then inside the right one, through a
        // region already holding a 9 mm foramen, both atrioventricular valves and the groove between
        // them, so a vessel threaded through it comes out as a smudge between two chambers. An opening
        // you look into needs no room. It sits inside the opened right atrium, clear of the fossa
        // above and the tricuspid annulus below.
        ostium: cardiac ? { center: pt(366, 582), flow: pt(-1, 0), width: clamp(wPvc * 0.82, 20, 66), depth: 0 } : null,
      };
  // The narrowing is placed on the vein AFTER it is built, from its own line, so it stays across the
  // vessel wherever that line is next moved.
  if (pvc && s.pvcLumen > 0 && s.pvcLumen < s.pvc * 0.96) {
    pvc.waist = {
      ...placeOn(pvc.vein, PVC_CROSS, PVC_BACK),
      vessel: wPvc,
      lumen: clamp(px(s.pvcLumen, wPvc * 0.92), 4, wPvc * 0.92),
    };
  }

  const aortaWhole = hlhs ? aortaLine.slice(rootEnd - 2) : aortaLine;
  const aortaMain = interrupted ? aortaLine.slice(0, archEndsAt) : aortaWhole;
  return {
    lv, rv, la, ra, lvMuscle: single?.muscle ?? null, lvWall, rvWall, septumMid,
    valves: v,
    // both on the free wall in the LV; in the RV one on the free wall and a small one on the septum
    papillaries: {
      lv: hlhs ? [] : [papillary(lv[48], v.mitral, 1, 74), papillary(lv[57], v.mitral, 0, 66)],
      rv: [papillary(inflow, v.tricuspid, 1, 70), papillary(septalLow, v.tricuspid, 0, 44)],
    },
    aorta: { line: aortaMain, width: wAo },
    aortaDistal: interrupted ? { line: aortaLine.slice(archResumesAt), width: wAo } : null,
    aortaRoot: hlhs ? { line: aortaLine.slice(0, rootEnd + 1), width: wAo * 0.5, width2: wAo, flare: 8, blind: true } : null,
    atresia: { pulmonary: paAtresia || paivs, left: hlhs },
    valvePlate: paivs,
    centralPa: s.centralPa !== false,
    mapcas: mapcaTubes(s, px),
    override: tof ? { crestL: s1, crestR: over(s1), wall: gap, low: lerp(sept(0.55, 1), over(sept(0.55, 1)), 0.5) } : null,
    arteriesNeck: [
      tube([pt(540, 232), pt(512, 150), pt(470, 60)], wAo * 0.42), // brachiocephalic
      tube([pt(618, 200), pt(612, 130), pt(618, 55)], wAo * 0.32), // left common carotid
      // the left subclavian, unless the arch is interrupted before it (type II), when it is fed by the duct
      ...(interrupted ? [] : [tube([pt(688, 222), pt(712, 145), pt(765, 75)], wAo * 0.34)]),
    ],
    // the left subclavian, re-rooted onto the duct-fed segment so it springs from it rather than floating
    arteriesNeckDistal: interrupted
      ? [tube([distalRoot, pt(distalRoot.x + 26, distalRoot.y - 87), pt(distalRoot.x + 70, distalRoot.y - 157)], wAo * 0.34)]
      : [],
    aortaDown: tube([pt(746, 390), pt(740, 700), pt(690, 940), pt(672, 1062)], wAo),
    paMain,
    paTrunk,
    paRight: tube([pt(625, 362), pt(480, 364), pt(300, 374), pt(120, 392)], wPa * 0.74),
    paFork: tube([pt(625, 362), pt(590, 362), pt(550, 362.5)], wPa * 0.74),
    svc: tube([pt(262, 140), pt(268, 320), pt(285, 540)], 78),
    ivc: tube([pt(262, 1060), pt(262, 900), pt(280, 660)], 86),
    pulmVeins: tapvc ? pvcVeins : [
      tube([pt(120, 490), pt(300, 488), pt(520, 500)], 40),
      tube([pt(120, 560), pt(300, 552), pt(520, 530)], 40),
      tube([pt(955, 430), pt(880, 445), pt(760, 480)], 40),
      tube([pt(955, 505), pt(880, 510), pt(760, 520)], 40),
    ],
    pvcCardiac: cardiac,
    pvcInfra: infra,
    confluence: pvc?.confluence ?? null,
    anomalousVein: pvc?.vein ?? null,
    pvStenosis: pvc?.waist ?? null,
    pvcOstium: pvc?.ostium ?? null,
    // The duct meets the aorta AT the isthmus - just distal to the last neck vessel - which is the same
    // spot the coarctation shelf sits, because the shelf is ductal tissue that has migrated into the
    // aortic wall. In an interrupted arch it must also join the far side of the break, or it would be
    // feeding the blind stump instead of the lower body. The normal heart keeps its own drawn position.
    duct: dAo && dPa ? { ...tube(archObstructed ? ductLine : [pt(657, 212), pt(650, 285), pt(637, 358)], dAo), width2: dPa } : null,
    // The coarctation sits where the duct meets the aorta - juxtaductal, which is the point of the lesion -
    // so it is placed at the point of the arch nearest the duct's aortic end rather than at a fixed index.
    coarctation:
      s.arch === "coarctation"
        ? { center: aortaLine[isthmusAt], along: archTangent, vessel: wAo, lumen: clamp(px(s.isthmus, wAo * 0.92), 3, wAo * 0.92) }
        : null,
    fo: fo ? { center: pt(422, 527), flow: pt(-1, 0), width: fo, depth: 34 } : null,
    vsd: vsd && !hlhs ? { center: pt(vsdAt.x + (n.x * gap) / 2, vsdAt.y + (n.y * gap) / 2), flow: n, width: vsd, depth: gap } : null,
  };
}
