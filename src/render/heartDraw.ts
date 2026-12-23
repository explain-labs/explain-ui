import { BOX, coneWidth, hiddenRuns, outline, spline, type Coarctation, type Cone, type HeartOutline, type HeartShape, type Hole, type Override, type Papillary, type Pt, type Tube, type Valve } from "./heartGeometry";
import type { Labels } from "./heartReadouts";
import { markOf, type Highlight } from "./heartMarks";
import { STREAMS, streamLines, streaks, type StreamId } from "./heartStreams";
import type { TintKey } from "./heartTint";

// Paints one moment of the heart view on a 2D canvas. Back to front; each layer is painted in three
// passes (edge, wall, blood) so parts that belong together run into each other without a seam.

export type Rgb = [number, number, number];
export interface HeartTint {
  lv: Rgb;
  rv: Rgb;
  la: Rgb;
  ra: Rgb;
  ao: Rgb;
  pa: Rgb;
  svc: Rgb;
  ivc: Rgb;
  pv: Rgb;
  ad: Rgb; // the descending aorta, below an arch obstruction not the same blood as `ao`
}

const EDGE = "#140d10";
const MUSCLE = "#a56a66";
const MUSCLE_ATRIUM = "#b57f7a";
const LEAFLET = "#f4e6d4";
const LEAFLET_ROOT = "#d9b3a4"; // at the hinge, towards the muscle
const LEAFLET_EDGE = "rgb(40 18 22 / 0.75)";
const CHORDA = "rgb(244 230 212 / 0.6)";
const LINE = 3; // edge thickness (design px)
const VESSEL_WALL = 7;
const ATRIUM_WALL = 13;

const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(v)).join(" ")})`;
const mix = (a: Rgb, b: Rgb, f: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * f) as Rgb;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

function path(p: Pt[], closed: boolean): Path2D {
  const out = new Path2D();
  p.forEach((q, i) => (i ? out.lineTo(q.x, q.y) : out.moveTo(q.x, q.y)));
  if (closed) out.closePath();
  return out;
}

interface Part {
  path: Path2D;
  wall: number;
  wallColor: string;
  fill: string | CanvasGradient;
  width: number; // 0 = a closed chamber, else the lumen of a vessel
  sides?: Path2D; // where the wall is, when not all around
  cap?: CanvasLineCap; // "round" for a vessel that ENDS, rather than running off the edge of the drawing
}
const vessel = (t: Tube, c: Rgb): Part => ({
  path: path(t.line, false),
  wall: VESSEL_WALL,
  wallColor: css(mix(c, WHITE, 0.45)),
  fill: css(c),
  width: t.width,
});

/**
 * The mouth of a vessel seen FACE ON, in the wall of a chamber that is cut open: a filled disc in the
 * arriving blood's colour, ringed by the chamber's own wall and darkening towards the middle so it
 * reads as a hole you look into rather than a spot of paint. Used for the coronary sinus ostium of
 * cardiac-type TAPVC, which the Basel figure draws the same way and for the same reason - that route
 * is too short, and runs through too crowded a part of the drawing, for a side view of a tube to read.
 */
function ostium(ctx: CanvasRenderingContext2D, h: Hole, tone: Rgb, chamber: Rgb) {
  const r = h.width / 2;
  const g = ctx.createRadialGradient(h.center.x - r * 0.25, h.center.y - r * 0.25, r * 0.1, h.center.x, h.center.y, r);
  g.addColorStop(0, css(mix(tone, BLACK, 0.45)));
  g.addColorStop(0.55, css(tone));
  g.addColorStop(1, css(mix(tone, WHITE, 0.2)));
  const disc = new Path2D();
  disc.ellipse(h.center.x, h.center.y, r, r * 0.82, 0, 0, Math.PI * 2);
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 2 * LINE;
  ctx.stroke(disc);
  ctx.strokeStyle = css(mix(chamber, WHITE, 0.45));
  ctx.lineWidth = VESSEL_WALL;
  ctx.stroke(disc);
  ctx.fillStyle = g;
  ctx.fill(disc);
}

/**
 * Where the anomalous vein of TAPVC empties into the caval vein. Its end runs down inside the cava,
 * which is drawn over it - so without this the vein simply disappears behind the cava and reads as
 * passing BEHIND it rather than joining it. Here the last stretch is painted again on top, with the
 * pulmonary venous colour fading into the caval one and no wall of its own, so the two bloods mix at
 * the mouth. That blend is the only place the Basel figure lets its red and blue meet, and it is what
 * makes the junction look like a junction.
 */
function confluxion(ctx: CanvasRenderingContext2D, t: Tube, from: Rgb, to: Rgb) {
  const tail = t.line.slice(-26);
  if (tail.length < 2) return;
  const [a, b] = [tail[0], tail[tail.length - 1]];
  const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  g.addColorStop(0, css(from));
  g.addColorStop(0.55, css(mix(from, to, 0.5)));
  g.addColorStop(1, css(to));
  ctx.save();
  ctx.strokeStyle = g;
  ctx.lineWidth = t.width * 0.84;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(path(tail, false));
  ctx.restore();
}

/**
 * A vessel that runs BEHIND the part drawn over it, traced as two dashed lines along its edges. The
 * pulmonary venous confluence of TAPVC passes behind the left atrium, so painting it before the atrium
 * hides exactly the stretch that makes the lesion legible - the one place where all four pulmonary
 * veins are shown meeting. The Basel figure solves it with a dotted hidden contour and so does this:
 * the course stays readable without pretending the vessel is in front of a chamber it is behind.
 */
function hiddenCourse(ctx: CanvasRenderingContext2D, t: Tube, tone: Rgb, k: number) {
  const half = t.width / 2;
  ctx.save();
  ctx.setLineDash([Math.max(9, 7 / k), Math.max(9, 7 / k)]);
  ctx.lineWidth = Math.max(2.5, 1.6 / k);
  ctx.strokeStyle = css(mix(tone, WHITE, 0.35));
  ctx.globalAlpha = 0.85;
  for (const side of [1, -1] as const) {
    const p = new Path2D();
    t.line.forEach((q, i) => {
      const a = t.line[Math.max(0, i - 1)];
      const b = t.line[Math.min(t.line.length - 1, i + 1)];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const [nx, ny] = [(-(b.y - a.y) / d) * half * side, ((b.x - a.x) / d) * half * side];
      if (i) p.lineTo(q.x + nx, q.y + ny);
      else p.moveTo(q.x + nx, q.y + ny);
    });
    ctx.stroke(p);
  }
  ctx.restore();
}

/**
 * The coarctation shelf: ductal tissue in the aortic wall, drawn as two wedges biting into the lumen
 * from either side and leaving a narrow channel. The channel is the model's own current lumen, so the
 * drawing tightens as the duct constricts, which is the whole point of the lesion.
 */
/**
 * The coarctation shelf. It is drawn in the DUCT's own wall colour, at the point where the duct opens
 * into the aorta, because that is what it is: ductal tissue that has migrated into the aortic wall. So
 * it constricts with the duct, and the aorta narrows with it - which is the whole mechanism of the
 * lesion, and why closing the duct is what turns a well-looking baby into a shocked one.
 */
function shelf(ctx: CanvasRenderingContext2D, c: Coarctation, tone: Rgb) {
  const { center: m, along: t, vessel: w, lumen } = c;
  const n = { x: -t.y, y: t.x }; // across the vessel
  const half = w / 2 + VESSEL_WALL / 2;
  const open = Math.min(Math.max(2, lumen) / 2, half - 2);
  const len = Math.max(12, w * 0.5); // how far along the vessel the narrowing reaches
  const wall = css(mix(tone, WHITE, 0.45));
  const at = (along: number, across: number): Pt => ({ x: m.x + t.x * along + n.x * across, y: m.y + t.y * along + n.y * across });
  for (const side of [1, -1] as const) {
    // a quadratic whose midpoint sits at the lumen: B(0.5) = (P0 + 2C + P2) / 4, so the control point
    // goes to 2*open - half and the curve passes smoothly through the waist
    const ctrl = (2 * open - half) * side;
    const p = new Path2D();
    const a = at(-len, half * side);
    p.moveTo(a.x, a.y);
    const c1 = at(0, ctrl);
    const b = at(len, half * side);
    p.quadraticCurveTo(c1.x, c1.y, b.x, b.y);
    p.closePath();
    ctx.fillStyle = wall;
    ctx.fill(p);
  }
}

function layer(ctx: CanvasRenderingContext2D, parts: Part[]) {
  const stroke = (p: Part, extra: number, color: string | CanvasGradient) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = p.width + 2 * extra;
    ctx.lineCap = p.cap ?? "butt";
    ctx.stroke(p.sides ?? p.path);
    ctx.lineCap = "butt";
  };
  for (const p of parts) stroke(p, p.wall + LINE, EDGE);
  for (const p of parts) stroke(p, p.wall, p.wallColor);
  for (const p of parts) {
    if (p.width) stroke(p, 0, p.fill);
    else {
      ctx.fillStyle = p.fill;
      ctx.fill(p.path);
    }
  }
}

/** Blood in a chamber: a little lighter in the middle, darker at the wall. */
function blood(ctx: CanvasRenderingContext2D, p: Pt[], c: Rgb): CanvasGradient {
  let x = 0;
  let y = 0;
  for (const q of p) {
    x += q.x / p.length;
    y += q.y / p.length;
  }
  const r = Math.max(...p.map((q) => Math.hypot(q.x - x, q.y - y)));
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(mix(c, WHITE, 0.1)));
  g.addColorStop(1, css(mix(c, BLACK, 0.13)));
  return g;
}

/** How the blood of a stream moves: total distance, the last step, and its smoothed speed (design px). */
export interface Motion {
  offset: number;
  step: number;
  speed: number;
  forward: number; // 1 = runs along its line, 0 = back; eased, for the colour of the duct
}
export type Motions = Partial<Record<StreamId, Motion>>;

/** Opens the wall at a valve ring or a defect: the blood of one side fades into that of the other. */
function port(ctx: CanvasRenderingContext2D, v: Pick<Valve, "a" | "b" | "flow">, up: number, down: number, from: string | CanvasGradient, to: Rgb, shade = 0.06) {
  const clear = (c: Rgb, alpha: number) => `rgb(${c.map((x) => Math.round(x)).join(" ")} / ${alpha})`;
  const m = { x: (v.a.x + v.b.x) / 2, y: (v.a.y + v.b.y) / 2 };
  const at = (p: Pt, d: number): Pt => ({ x: p.x + v.flow.x * d, y: p.y + v.flow.y * d });
  const [g0, g1] = [at(m, -up), at(m, down)];
  const g = ctx.createLinearGradient(g0.x, g0.y, g1.x, g1.y);
  const edge = mix(to, BLACK, shade);
  g.addColorStop(0, clear(edge, 0));
  g.addColorStop(1, clear(edge, 1));
  const quad = path([at(v.a, -up), at(v.b, -up), at(v.b, down), at(v.a, down)], true);
  for (const fill of [from, g]) {
    ctx.fillStyle = fill;
    ctx.fill(quad);
  }
}

/** A leaflet: a membrane that is firm at its hinge, thin in its belly and a little thicker at its edge. */
function leaflets(ctx: CanvasRenderingContext2D, v: Valve, thick: number) {
  for (const l of v.leaflets) {
    const n = l.length - 1;
    const sides: [Pt[], Pt[]] = [[], []];
    l.forEach((p, i) => {
      const f = i / n;
      const [a, b] = [l[Math.max(0, i - 1)], l[Math.min(n, i + 1)]];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const h = (thick / 2) * (0.5 + 0.5 * (1 - f) ** 2 + 0.22 * Math.max(0, f - 0.7) / 0.3);
      sides[0].push({ x: p.x - ((b.y - a.y) / d) * h, y: p.y + ((b.x - a.x) / d) * h });
      sides[1].push({ x: p.x + ((b.y - a.y) / d) * h, y: p.y - ((b.x - a.x) / d) * h });
    });
    const shape = path([...sides[0], ...sides[1].reverse()], true);
    ctx.lineJoin = "round";
    ctx.strokeStyle = LEAFLET_EDGE;
    ctx.lineWidth = 2.4;
    ctx.stroke(shape);
    const g = ctx.createLinearGradient(l[0].x, l[0].y, l[n].x, l[n].y);
    g.addColorStop(0, LEAFLET_ROOT);
    g.addColorStop(0.45, LEAFLET);
    ctx.fillStyle = g;
    ctx.fill(shape);
  }
}

/** Papillary muscles: cones that grow out of the wall of their cavity. */
function papillaries(ctx: CanvasRenderingContext2D, list: Papillary[], cavity: Pt[]) {
  ctx.save();
  ctx.clip(path(cavity, true));
  for (const { base, tip, width } of list) {
    const d = Math.hypot(tip.x - base.x, tip.y - base.y) || 1;
    const u = { x: (tip.x - base.x) / d, y: (tip.y - base.y) / d };
    const at = (along: number, side: number): Pt => ({ x: base.x + u.x * along - u.y * side, y: base.y + u.y * along + u.x * side });
    const cone = spline([at(-40, -width * 1.1), at(0, -width * 0.72), at(d * 0.4, -width * 0.42), at(d * 0.85, -width * 0.26), at(d, 0), at(d * 0.85, width * 0.26), at(d * 0.4, width * 0.42), at(0, width * 0.72), at(-40, width * 1.1)], false, 8);
    ctx.fillStyle = MUSCLE;
    ctx.fill(path(cone, true));
  }
  ctx.restore();
}
function chordae(ctx: CanvasRenderingContext2D, list: Papillary[]) {
  ctx.strokeStyle = CHORDA;
  ctx.lineWidth = 1.6;
  for (const p of list) for (const c of p.chordae) ctx.stroke(path(c, false));
}

export interface HeartText {
  labels: Labels;
  pressures: boolean;
  saturations: boolean;
}
// where each label is centred; the arteries' stand beside the vessel
const LABEL_AT: Record<keyof Labels, Pt> = {
  ra: { x: 262, y: 590 }, rv: { x: 520, y: 800 }, la: { x: 790, y: 478 }, lv: { x: 772, y: 752 },
  ao: { x: 880, y: 112 }, pa: { x: 885, y: 222 }, svc: { x: 264, y: 190 }, ivc: { x: 262, y: 985 }, pv: { x: 0, y: 0 },
  ad: { x: 0, y: 0 }, // a tint source, not a labelled chamber
};
// tapvc: the vertical vein and the innominate vein take the strip down the right and across the top,
// which is where the aortic and pulmonary labels normally stand, so those two move inboard and the
// confluence gets the place beside the right pulmonary veins.
const LABEL_AT_TAPVC: Partial<Record<keyof Labels, Pt>> = {
  pv: { x: 362, y: 170 },
};
// the cardiac type has no vessel up there at all: its label goes on the confluence's visible right end
const LABEL_AT_TAPVC_CARDIAC: Partial<Record<keyof Labels, Pt>> = {
  pv: { x: 906, y: 452 },
};
function labels(ctx: CanvasRenderingContext2D, t: HeartText, k: number, tapvc: boolean, cardiac: boolean) {
  // (the infracardiac type passes `cardiac` too: like it, it has nothing at the top of the picture)
  const size = Math.max(23, 12 / k); // at least 12 px on the screen
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [key, l] of Object.entries(t.labels) as [keyof Labels, NonNullable<Labels[keyof Labels]>][]) {
    const lines = [l.name, t.pressures ? l.pressure : "", t.saturations ? l.saturation : ""].filter(Boolean);
    if (lines.length < 2) continue;
    const at = (tapvc ? (cardiac ? LABEL_AT_TAPVC_CARDIAC[key] : LABEL_AT_TAPVC[key]) : undefined) ?? LABEL_AT[key];
    lines.forEach((line, i) => {
      const y = at.y + (i - (lines.length - 1) / 2) * size * 1.2;
      ctx.font = `${i ? 600 : 400} ${i ? size : size * 0.85}px system-ui, sans-serif`;
      ctx.strokeStyle = "rgb(10 8 12 / 0.8)";
      ctx.lineWidth = size * 0.22;
      ctx.strokeText(line, at.x, y);
      ctx.fillStyle = i ? "#ffffff" : "#d5dae3";
      ctx.fillText(line, at.x, y);
    });
  }
}

const MARK = "#fbbf24"; // as in the circulation diagram
/** Lesson pointers: a ring around the part and a line to its caption in the margin (`from`..`to` is the
 *  visible width in design px). */
function marks(ctx: CanvasRenderingContext2D, h: Highlight, o: HeartOutline, k: number, from: number, to: number) {
  const size = Math.max(25, 13 / k);
  const pulse = 0.7 + 0.3 * Math.sin(performance.now() / 350);
  const todo = h.names.flatMap((n) => {
    const m = markOf(n, o);
    return m ? [{ ...m, caption: h.labels[n] ?? "" }] : [];
  });
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  for (const { ring, side, y, caption } of todo) {
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = MARK;
    ctx.lineWidth = 5;
    ctx.stroke(path(ring, true));
    ctx.globalAlpha = 1;
    if (!caption) continue;
    const left = side === "left";
    const lines = caption.split(" ");
    const wide = Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 0.7;
    const tall = lines.length * size * 1.15 + size * 0.4;
    const x = left ? from + 4 : to - wide - 4;
    const edge = { x: left ? x + wide : x, y };
    const near = ring.reduce((a, b) => (Math.hypot(b.x - edge.x, b.y - edge.y) < Math.hypot(a.x - edge.x, a.y - edge.y) ? b : a));
    for (const [color, width] of [["rgb(10 8 12 / 0.7)", 6], [MARK, 2.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(path([edge, near], false));
    }
    ctx.fillStyle = "rgb(16 14 20 / 0.88)";
    ctx.fillRect(x, y - tall / 2, wide, tall);
    ctx.fillStyle = MARK;
    ctx.textAlign = left ? "left" : "right";
    lines.forEach((l, i) => ctx.fillText(l, left ? x + size * 0.35 : x + wide - size * 0.35, y + (i - (lines.length - 1) / 2) * size * 1.15));
  }
}

/** tof: opens the septum under the overriding aorta: the blood of the RV runs into that of the LV. */
function overridden(ctx: CanvasRenderingContext2D, o: Override, ring: Valve, rv: CanvasGradient, lv: CanvasGradient) {
  const mid = (p: Pt, q: Pt, f: number): Pt => ({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f });
  // a little into both cavities, so no wall is left standing
  const top = mid(o.crestL, o.crestR, 0.5);
  const d = Math.hypot(o.low.x - top.x, o.low.y - top.y) || 1;
  const down = (p: Pt): Pt => ({ x: p.x + ((o.low.x - top.x) / d) * (o.wall / 2), y: p.y + ((o.low.y - top.y) / d) * (o.wall / 2) });
  const [r1, l1] = [down(mid(o.crestL, o.crestR, 1.35)), down(mid(o.crestR, o.crestL, 1.35))];
  const up = (p: Pt): Pt => ({ x: p.x + ring.flow.x * 6, y: p.y + ring.flow.y * 6 });
  const [r0, l0] = [up(ring.a), up(ring.b)];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    // each slice runs on to the far side, so the colours build up without seams
    ctx.globalAlpha = i ? 1 / (n + 1 - i) : 1;
    ctx.fillStyle = i ? lv : rv;
    ctx.fill(path([mid(r0, l0, i / (n + 1)), l0, l1, mid(r1, l1, i / (n + 1))], true));
  }
  ctx.globalAlpha = 1;
  // the crest of the septum, rounded
  ctx.strokeStyle = MUSCLE;
  ctx.lineWidth = o.wall;
  ctx.lineCap = "round";
  ctx.stroke(path([mid(top, o.low, o.wall / 2 / d), o.low], false));
  ctx.lineCap = "butt";
}

/** A valve that never formed: a closed membrane across its ring. */
function membrane(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, wide: number) {
  for (const [color, w] of [[LEAFLET_EDGE, wide + 2.4], [LEAFLET_ROOT, wide]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.stroke(path([a, b], false));
  }
  ctx.lineCap = "butt";
}

/** What is left of the septum above and below a wide defect: two flaps that taper towards the gap. */
function remnants(ctx: CanvasRenderingContext2D, h: Hole) {
  const { x, y } = h.center;
  for (const s of [-1, 1]) {
    const at = (dx: number, dy: number): Pt => ({ x: x + dx, y: y + s * (h.width / 2 + dy) });
    const flap = path(spline([at(0, 46), at(-17, 36), at(-13, 16), at(-7, 2), at(0, -3), at(7, 2), at(13, 16), at(17, 36)], true), true);
    ctx.fillStyle = MUSCLE_ATRIUM;
    ctx.fill(flap);
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = LINE;
    ctx.stroke(flap);
  }
}

/** A hole in a septum, seen as a valve ring without leaflets. */
function hole(h: Hole) {
  const half = h.width / 2;
  const side = (s: number): Pt => ({ x: h.center.x - h.flow.y * s, y: h.center.y + h.flow.x * s });
  return { a: side(-half), b: side(half), flow: h.flow };
}
/** The two walls of a cone, both from its start. */
function coneSides(t: Cone): [Pt[], Pt[]] {
  const last = t.line.length - 1;
  const side = (s: 1 | -1) =>
    t.line.map((p, i) => {
      const [a, b] = [t.line[Math.max(0, i - 1)], t.line[Math.min(last, i + 1)]];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const half = (s * coneWidth(t, i / last)) / 2;
      return { x: p.x - ((b.y - a.y) / d) * half, y: p.y + ((b.x - a.x) / d) * half };
    });
  return [side(1), side(-1)];
}
function cone(t: Cone): Pt[] {
  const [a, b] = coneSides(t);
  if (!t.blind) return [...a, ...b.reverse()];
  // a round end, from the one wall to the other
  const [c, p] = [t.line[0], a[0]];
  const end = Array.from({ length: 11 }, (_, i): Pt => {
    const [cos, sin] = [Math.cos(((i + 1) * Math.PI) / 12), Math.sin(((i + 1) * Math.PI) / 12)];
    return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.y - c.y) * cos + (p.x - c.x) * sin };
  });
  return [...a, ...b.reverse(), ...end.reverse()];
}

export function drawHeart(ctx: CanvasRenderingContext2D, w: number, h: number, shape: HeartShape, tint: HeartTint, motions: Motions = {}, text: HeartText | null = null, highlight: Highlight | null = null) {
  const k = Math.min(w / BOX.w, h / BOX.h);
  ctx.save();
  ctx.translate((w - BOX.w * k) / 2 - BOX.x * k, (h - BOX.h * k) / 2 - BOX.y * k);
  ctx.scale(k, k);
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";

  const o = outline(shape);
  const chamber = (p: Pt[], c: Rgb, wall: number, wallColor: string): Part => ({
    path: path(p, true), wall, wallColor, fill: blood(ctx, p, c), width: 0,
  });

  const tapered = (t: Cone, c: Rgb): Part => ({ ...chamber(cone(t), c, VESSEL_WALL, css(mix(c, WHITE, 0.45))), fill: css(c) });
  // open at the valve, unless that never formed
  const trunk = (t: Cone): Part => {
    const part = tapered(t, tint.pa);
    if (o.atresia.pulmonary) return part;
    const sides = new Path2D();
    for (const s of coneSides(t)) sides.addPath(path(s, false));
    return { ...part, sides };
  };
  // hlhs: the blood in the rudimentary LV stands still and is not oxygenated
  const lvTint: Rgb = o.atresia.left ? [112, 108, 116] : tint.lv;

  const lines = streamLines(o);
  const flow = (...ids: StreamId[]) => {
    for (const id of ids) {
      const l = lines[id];
      const m = motions[id];
      const d = STREAMS.find((s) => s.id === id)!;
      if (!l || !m) continue;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.min(6.5, Math.max(3, Math.min(l.width, l.width2) * 0.3));
      // In an interrupted type II arch the left subclavian hangs off the duct-fed segment, so the blood
      // moving in it is the descending aorta's, not the ascending aorta's. The model lumps the upper body
      // and supplies this stream from the upper-body resistors either way, so only the COLOUR has to
      // follow the vessel it is drawn in.
      const ductFedArm = id === "neck2" && o.arteriesNeckDistal.length > 0;
      const key = (k: TintKey): TintKey => (ductFedArm && k === "ao" ? "ad" : k);
      ctx.strokeStyle = css(mix(tint[key(m.step < 0 ? d.to : d.from)], WHITE, 0.55));
      const alpha = 0.3 + 0.6 * Math.min(1, m.speed / 4);
      for (const s of streaks(l, m.offset, m.step)) {
        ctx.globalAlpha = alpha * s.fade;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + s.dx + 0.01, s.y + s.dy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.lineCap = "butt";
    }
  };
  // the duct carries the blood of the side it comes from
  // between the pulmonary artery and the DESCENDING aorta - the same as tint.ao when the arch is open,
  // and duct blood rather than ascending-aortic blood when it is not
  const ductTint = mix(tint.pa, tint.ad, motions.duct?.forward ?? 1);

  // MAPCAs share the descending aorta's layer, so they spring from it without a seam, and lie at the very
  // back: they run behind the heart to the lungs, and whatever covers them is traced dashed at the end
  layer(ctx, [vessel(o.aortaDown, tint.ad), ...o.mapcas.map((m) => vessel(m.tube, tint.ad))]);
  flow("descending", ...o.mapcas.map((m) => m.id));
  // tapvc: the confluence shares the veins' layer so they merge into one vessel, and both are drawn
  // BEFORE the left atrium, which then covers the middle of the confluence - that is what a connection
  // running behind the atrium looks like on a cut-away, and what the Basel figure draws as a hidden
  // dotted contour.
  // tapvc: the veins, the confluence and the vein that leaves it are ONE layer at the very back, so
  // they merge into a single continuous vessel with no joints, and everything drawn after - the left
  // atrium, the pulmonary artery, the aorta and its branches, and last the caval vein - passes in front
  // of them. The atrium covering the junction is the point: drawn over it the channel looked as though
  // it drained INTO the left atrium, which is the one thing this lesion never does.
  if (o.confluence && o.anomalousVein) {
    layer(ctx, [
      ...o.pulmVeins.map((t) => vessel(t, tint.pv)),
      vessel(o.confluence, tint.pv),
      vessel(o.anomalousVein, tint.pv),
    ]);
    if (o.pvStenosis) shelf(ctx, o.pvStenosis, tint.pv);
    flow("pvRightUp", "pvRightLow", "pvLeftUp", "pvLeftLow", "confluence", "anomalousVein");
  }
  layer(ctx, [
    ...(o.confluence ? [] : o.pulmVeins.map((t) => vessel(t, tint.pv))),
    chamber(o.la, tint.la, ATRIUM_WALL, MUSCLE_ATRIUM),
  ]);
  if (!o.confluence) flow("pvRightUp", "pvRightLow", "pvLeftUp", "pvLeftLow");
  if (o.centralPa) {
    layer(ctx, [vessel(o.paRight, tint.pa)]);
    flow("paRight");
  }
  const aorta = () => {
    layer(ctx, [
      // The duct shares the aorta's layer, in every patient including an interrupted arch. layer() draws
      // every edge, then every wall, then every fill, so parts in ONE layer merge: there is no seam where
      // the duct meets the aorta. Drawn in a layer of its own it gets a wall right round and reads as a
      // detached tube instead of as a vessel continuous with the two it joins - which is how tof_pa, the
      // scenario this is modelled on, gets its look. Its pulmonary end is blended into the trunk below.
      ...(o.duct ? [tapered(o.duct, ductTint)] : []),
      ...o.arteriesNeck.map((t) => vessel(t, tint.ao)),
      ...(o.aortaRoot ? [tapered(o.aortaRoot, tint.ao)] : []),
      // a blind end is rounded, not cut off square: with the default butt cap an interrupted arch ends in
      // a flat edge and reads as a box rather than as a vessel that stops
      { ...vessel(o.aorta, tint.ao), ...(o.aortaDistal ? { cap: "round" as CanvasLineCap } : {}) },
      // an interrupted arch: the descending aorta is a separate vessel, fed only by the duct - and in
      // type II the left subclavian comes off it, so that arm is perfused with duct blood too. Both are
      // tinted from AD rather than AA, which is the whole point of the drawing: you can see where the
      // blood changes.
      ...(o.aortaDistal ? [{ ...vessel(o.aortaDistal, tint.ad), cap: "round" as CanvasLineCap }] : []),
      ...o.arteriesNeckDistal.map((t) => vessel(t, tint.ad)),
    ]);
    flow("ascending", "coronary", "arch", "neck0", "neck1", "neck2");
    if (o.coarctation) shelf(ctx, o.coarctation, ductTint);
  };
  if (!o.aortaRoot) aorta();
  // tapvc: the vertical vein climbs ACROSS the left pulmonary artery, so it is drawn after it, and the
  // innominate vein crosses in front of the arch branches, which is where the left brachiocephalic vein
  // really runs. Both carry pulmonary venous blood on the venous side of the circulation - the colour
  // the rest of this drawing never has there.
  // The caval vein is drawn over the end of the anomalous one, which runs well down inside it: that is
  // the junction, and the only place in the Basel figure where the colours mix. Drawn the other way
  // round it was a square butt end laid against a tube.
  layer(ctx, [
    vessel(o.svc, tint.svc),
    vessel(o.ivc, tint.ivc),
    chamber(o.ra, tint.ra, ATRIUM_WALL, MUSCLE_ATRIUM),
  ]);
  // the blend fades into whatever the channel empties into: the caval vein for the supracardiac route,
  // the right atrium itself for the cardiac one
  // the blend fades into whatever the channel empties into; the cardiac route reaches the atrium
  // through an ostium in its wall, which is drawn first so the blend sits in its mouth
  // the cardiac route's mouth, inside the opened right atrium, seen face on
  if (o.pvcOstium) ostium(ctx, o.pvcOstium, tint.pv, tint.ra);
  // the infracardiac route ends in the INFERIOR cava, so its blend fades into that vein's colour
  if (o.anomalousVein && !o.pvcCardiac) confluxion(ctx, o.anomalousVein, tint.pv, o.pvcInfra ? tint.ivc : tint.svc);
  flow("svc", "ivc");
  // last, so they trace over whatever covered them. The cardiac route is traced too: all of it runs
  // behind the left atrium and then inside the right one, so without the dashes there is nothing to
  // see between the confluence and the ostium.
  if (o.confluence) hiddenCourse(ctx, o.confluence, tint.pv, k);
  if (o.anomalousVein && o.pvcCardiac) hiddenCourse(ctx, o.anomalousVein, tint.pv, k);
  // the collaterals where the atria, the aorta and the caval vein cover them
  const covers = [o.aorta, o.svc, ...(o.centralPa ? [o.paRight, o.paMain] : [])];
  for (const m of o.mapcas) for (const run of hiddenRuns(m.tube, [o.la, o.ra], covers)) hiddenCourse(ctx, run, tint.ad, k);
  if (o.fo) {
    port(ctx, hole(o.fo), o.fo.depth / 2 + 4, o.fo.depth / 2 + 4, blood(ctx, o.la, tint.la), tint.ra);
    if (o.atresia.left) remnants(ctx, o.fo);
    flow("fo");
  }
  if (o.lvMuscle) {
    // the edge of the RV, painted over it, is the line between the two muscles
    layer(ctx, [{ ...chamber(o.lvMuscle, lvTint, 1, MUSCLE), fill: MUSCLE }]);
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 2 * LINE;
    ctx.stroke(path(o.lv, true));
    ctx.fillStyle = blood(ctx, o.lv, lvTint);
    ctx.fill(path(o.lv, true));
  }
  layer(ctx, [chamber(o.rv, tint.rv, o.rvWall, MUSCLE), ...(o.lvMuscle ? [] : [chamber(o.lv, lvTint, o.lvWall, MUSCLE)])]);
  // the thick LV wall reaches over the thin RV cavity: paint that cavity again
  ctx.fillStyle = blood(ctx, o.rv, tint.rv);
  ctx.fill(path(o.rv, true));

  const v = o.valves;
  if (o.override) overridden(ctx, o.override, v.aortic, blood(ctx, o.rv, tint.rv), blood(ctx, o.lv, tint.lv));
  if (!o.atresia.left) {
    port(ctx, v.aortic, 6, o.lvWall + 16, o.override ? css(mix(tint.rv, tint.lv, 0.5)) : blood(ctx, o.lv, tint.lv), tint.ao, 0);
    port(ctx, v.mitral, o.lvWall + 16, 6, blood(ctx, o.la, tint.la), tint.lv);
  }
  port(ctx, v.tricuspid, o.rvWall + ATRIUM_WALL, 6, blood(ctx, o.ra, tint.ra), tint.rv);
  if (o.vsd && !o.override) {
    port(ctx, hole(o.vsd), o.vsd.depth / 2 + 8, o.vsd.depth / 2 + 8, blood(ctx, o.lv, tint.lv), tint.rv);
  }
  flow("vsd");
  papillaries(ctx, o.papillaries.lv, o.lv);
  papillaries(ctx, o.papillaries.rv, o.rv);
  flow("tricuspid", "mitral", "lvot", "rvot");
  // the blind root lies on the ventricles, behind the pulmonary trunk
  if (o.aortaRoot) aorta();
  if (o.centralPa) layer(ctx, [vessel(o.paFork, tint.pa), ...(o.paTrunk ? [trunk(o.paTrunk)] : []), vessel(o.paMain, tint.pa)]);
  if (!o.atresia.pulmonary) port(ctx, v.pulmonary, 6, 14, blood(ctx, o.rv, tint.rv), tint.pa, 0);
  if (o.duct) {
    // open the wall of the pulmonary artery where the duct comes in
    const all = cone(o.duct);
    const half = all.length / 2;
    const from = Math.round(half * 0.55);
    const g = ctx.createLinearGradient(o.duct.line[from].x, o.duct.line[from].y, o.duct.line[half - 1].x, o.duct.line[half - 1].y);
    g.addColorStop(0, css(ductTint));
    g.addColorStop(0.45, css(ductTint));
    g.addColorStop(1, css(tint.pa));
    ctx.fillStyle = g;
    ctx.fill(path(all.slice(from, all.length - from), true));
  }
  flow("paTrunk", "paLeft", "duct");

  chordae(ctx, [...o.papillaries.lv, ...o.papillaries.rv]);
  if (!o.atresia.left) leaflets(ctx, v.mitral, 9);
  leaflets(ctx, v.tricuspid, 8);
  if (o.atresia.left) {
    // the dimple of the aortic valve that never formed
    const { x, y } = o.aortaRoot!.line[0];
    membrane(ctx, { x: x - 7, y: y + 6 }, { x: x + 9, y: y + 1 }, 7);
  } else leaflets(ctx, v.aortic, 6.5);
  if (!o.atresia.pulmonary) leaflets(ctx, v.pulmonary, o.override ? 5 : 6.5);
  else if (o.valvePlate && o.paTrunk) {
    // paivs: the imperforate valve, a plate across the blind end of the trunk where the RV outflow ends
    const [a, b] = coneSides(o.paTrunk);
    membrane(ctx, a[0], b[0], 7);
  }
  if (highlight) {
    const margin = (w / k - BOX.w) / 2;
    marks(ctx, highlight, o, k, BOX.x - margin, BOX.x + BOX.w + margin);
  }
  if (text) labels(ctx, text, k, !!o.confluence, o.pvcCardiac || o.pvcInfra);
  ctx.restore();
}
