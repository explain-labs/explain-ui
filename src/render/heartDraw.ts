import { BOX, outline, spline, type HeartShape, type Hole, type Papillary, type Pt, type Tube, type Valve } from "./heartGeometry";
import type { Labels } from "./heartReadouts";
import { STREAMS, streamLines, streaks, type StreamId } from "./heartStreams";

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
}
const vessel = (t: Tube, c: Rgb): Part => ({
  path: path(t.line, false),
  wall: VESSEL_WALL,
  wallColor: css(mix(c, WHITE, 0.45)),
  fill: css(c),
  width: t.width,
});

function layer(ctx: CanvasRenderingContext2D, parts: Part[]) {
  const stroke = (p: Part, extra: number, color: string | CanvasGradient) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = p.width + 2 * extra;
    ctx.stroke(p.path);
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
};
function labels(ctx: CanvasRenderingContext2D, t: HeartText, k: number) {
  const size = Math.max(23, 12 / k); // at least 12 px on the screen
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [key, l] of Object.entries(t.labels) as [keyof Labels, NonNullable<Labels[keyof Labels]>][]) {
    const lines = [l.name, t.pressures ? l.pressure : "", t.saturations ? l.saturation : ""].filter(Boolean);
    if (lines.length < 2) continue;
    const at = LABEL_AT[key];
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

/** A hole in a septum, seen as a valve ring without leaflets. */
function hole(h: Hole) {
  const half = h.width / 2;
  const side = (s: number): Pt => ({ x: h.center.x - h.flow.y * s, y: h.center.y + h.flow.x * s });
  return { a: side(-half), b: side(half), flow: h.flow };
}
/** The outline of a vessel that narrows evenly from `width` to `width2`. */
function cone(t: Tube & { width2: number }): Pt[] {
  const last = t.line.length - 1;
  const side = (s: 1 | -1) =>
    t.line.map((p, i) => {
      const [a, b] = [t.line[Math.max(0, i - 1)], t.line[Math.min(last, i + 1)]];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const half = (s * (t.width + ((t.width2 - t.width) * i) / last)) / 2;
      return { x: p.x - ((b.y - a.y) / d) * half, y: p.y + ((b.x - a.x) / d) * half };
    });
  return [...side(1), ...side(-1).reverse()];
}

export function drawHeart(ctx: CanvasRenderingContext2D, w: number, h: number, shape: HeartShape, tint: HeartTint, motions: Motions = {}, text: HeartText | null = null) {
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

  const lines = streamLines(o);
  const flow = (...ids: StreamId[]) => {
    for (const id of ids) {
      const l = lines[id];
      const m = motions[id];
      const d = STREAMS.find((s) => s.id === id)!;
      if (!l || !m) continue;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.min(6.5, Math.max(3, Math.min(l.width, l.width2) * 0.3));
      ctx.strokeStyle = css(mix(tint[m.step < 0 ? d.to : d.from], WHITE, 0.55));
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
  const ductTint = mix(tint.pa, tint.ao, motions.duct?.forward ?? 1);

  layer(ctx, [vessel(o.aortaDown, tint.ao)]);
  flow("descending");
  layer(ctx, [
    ...o.pulmVeins.map((t) => vessel(t, tint.pv)),
    chamber(o.la, tint.la, ATRIUM_WALL, MUSCLE_ATRIUM),
  ]);
  flow("pvRightUp", "pvRightLow", "pvLeftUp", "pvLeftLow");
  layer(ctx, [vessel(o.paRight, tint.pa)]);
  flow("paRight");
  layer(ctx, [
    ...(o.duct ? [{ ...chamber(cone(o.duct), ductTint, VESSEL_WALL, css(mix(ductTint, WHITE, 0.45))), fill: css(ductTint) }] : []),
    ...o.arteriesNeck.map((t) => vessel(t, tint.ao)),
    vessel(o.aorta, tint.ao),
  ]);
  flow("ascending", "arch", "neck0", "neck1", "neck2");
  layer(ctx, [
    vessel(o.svc, tint.svc),
    vessel(o.ivc, tint.ivc),
    chamber(o.ra, tint.ra, ATRIUM_WALL, MUSCLE_ATRIUM),
  ]);
  flow("svc", "ivc");
  if (o.fo) {
    port(ctx, hole(o.fo), o.fo.depth / 2 + 4, o.fo.depth / 2 + 4, blood(ctx, o.la, tint.la), tint.ra);
    flow("fo");
  }
  layer(ctx, [
    chamber(o.rv, tint.rv, o.rvWall, MUSCLE),
    chamber(o.lv, tint.lv, o.lvWall, MUSCLE),
  ]);
  // the thick LV wall reaches over the thin RV cavity: paint that cavity again
  ctx.fillStyle = blood(ctx, o.rv, tint.rv);
  ctx.fill(path(o.rv, true));

  const v = o.valves;
  port(ctx, v.aortic, 6, o.lvWall + 16, blood(ctx, o.lv, tint.lv), tint.ao, 0);
  port(ctx, v.mitral, o.lvWall + 16, 6, blood(ctx, o.la, tint.la), tint.lv);
  port(ctx, v.tricuspid, o.rvWall + ATRIUM_WALL, 6, blood(ctx, o.ra, tint.ra), tint.rv);
  if (o.vsd) {
    port(ctx, hole(o.vsd), o.vsd.depth / 2 + 8, o.vsd.depth / 2 + 8, blood(ctx, o.lv, tint.lv), tint.rv);
    flow("vsd");
  }
  papillaries(ctx, o.papillaries.lv, o.lv);
  papillaries(ctx, o.papillaries.rv, o.rv);
  flow("tricuspid", "mitral", "lvot", "rvot");
  layer(ctx, [vessel(o.paFork, tint.pa), vessel(o.paMain, tint.pa)]);
  port(ctx, v.pulmonary, 6, 14, blood(ctx, o.rv, tint.rv), tint.pa, 0);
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
  leaflets(ctx, v.mitral, 9);
  leaflets(ctx, v.tricuspid, 8);
  leaflets(ctx, v.aortic, 6.5);
  leaflets(ctx, v.pulmonary, 6.5);
  if (text) labels(ctx, text, k);
  ctx.restore();
}
