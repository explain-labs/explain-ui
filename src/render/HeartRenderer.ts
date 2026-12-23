import type { AnimFrame, ChannelsPayload, ChartFrame, RendererAdapter } from "./types";
import { drawHeart, type HeartText, type HeartTint, type Motions, type Rgb } from "./heartDraw";
import type { Highlight } from "./heartMarks";
import { BeatMeter } from "./heartReadouts";
import { FAST_PATHS, SAMPLED, shapeOf, shuntsOf, type Build, type Shunts } from "./heartSignals";
import { TINT_KEYS, saturation, type Read } from "./heartTint";
import { outline } from "./heartGeometry";
import { STREAMS, flowOf, streamLines, travel } from "./heartStreams";
import { SAT_HI, SAT_LO, rgbFromSat } from "./diagramConstants";

// The animated heart on the RealtimeBus. Movement comes from the newest row of the fast chart stream,
// colours and shunt sizes from the 1 Hz slow stream (eased), and a paused model from its state snapshot. Never
// Vue-reactive. The shapes are in heartGeometry.ts, the painting in heartDraw.ts.

const EASE = 0.06; // share of the colour difference covered per frame
const MAX_STEP = 26; // design px a streak may jump per frame
const MAX_DT = 0.1; // s; a larger step in model time is a fast-forward or another model

export class HeartRenderer implements RendererAdapter {
  private el: HTMLElement;
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private ro: ResizeObserver;
  private slot: number[] = FAST_PATHS.map(() => -1);
  private values = new Map<string, number>();
  private shunts: Shunts = { ductAo: 0, ductPa: 0, fo: 0, vsd: 0, rvot: 0, isthmus: 0, pvc: 0, pvcLumen: 0, tv: 0, mapcaR: [0, 0], mapcaL: [0, 0] };
  private build: Build = { anatomy: "normal", pulmonaryAtresia: false, arch: "normal", pvcCardiac: false, pvcInfra: false, centralPa: true };
  private motions: Motions = {};
  private lastT = NaN;
  private text: HeartText | null = null;
  private highlight: Highlight | null = null;
  /** End-diastolic pressures and mean flows of the last beats. */
  meter = new BeatMeter();
  private annulus = 0; // mm; 0 = no patient yet
  private tint: HeartTint | null = null;
  private target: HeartTint | null = null;
  private raf = 0;
  private w = 0;
  private h = 0;

  constructor(el: HTMLElement) {
    this.el = el;
    this.canvas.style.cssText = "display:block;width:100%;height:100%";
    el.appendChild(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
  }

  onRegistry(payload: ChannelsPayload) {
    const slots = payload?.chart?.slots ?? [];
    this.slot = FAST_PATHS.map((p) => slots.indexOf(p));
  }

  onFrame(chart: ChartFrame | null, _anim: AnimFrame | null) {
    if (!chart || !chart.count || this.slot[0] < 0 || !this.annulus) return;
    this.moveStreams(chart);
    const base = (chart.count - 1) * chart.stride;
    FAST_PATHS.forEach((p, i) => {
      if (this.slot[i] >= 0) this.values.set(p, chart.rows[base + this.slot[i]]);
    });
    this.schedule();
  }

  // every sample counts: a streak moves by the volume that passed since the last frame
  private moveStreams({ rows, stride, count }: ChartFrame) {
    const volume = new Array<number>(STREAMS.length).fill(0);
    const [ncc, lvp, rvp] = SAMPLED.map((p) => this.slot[FAST_PATHS.indexOf(p)]);
    for (let r = 0; r < count; r++) {
      const b = r * stride;
      const dt = rows[b] - this.lastT;
      this.lastT = rows[b];
      if (dt <= 0 || dt >= MAX_DT) this.meter = new BeatMeter();
      if (!(dt > 0 && dt < MAX_DT)) continue;
      const read: Read = (p) => {
        const i = this.slot[FAST_PATHS.indexOf(p)];
        return i >= 0 ? rows[b + i] : 0;
      };
      const moved = STREAMS.map((s) => flowOf(s, read) * dt);
      moved.forEach((v, i) => (volume[i] += v));
      this.meter.add(dt, rows[b + ncc], rows[b + lvp], rows[b + rvp], moved);
    }
    const lines = streamLines(outline(this.shape()));
    STREAMS.forEach((s, i) => {
      const l = lines[s.id];
      if (!l) {
        delete this.motions[s.id];
        return;
      }
      const m = (this.motions[s.id] ??= { offset: 0, step: 0, speed: 0, forward: 1 });
      const d = travel(volume[i], this.annulus, (l.width + l.width2) / 2);
      m.step = Math.max(-MAX_STEP, Math.min(MAX_STEP, d));
      m.offset += m.step;
      // The colour of a bidirectional duct follows the blood actually moved, not merely the sign of this
      // frame's flow. Easing at a fixed rate makes a trickle recolour the vessel as fast as a jet, and in
      // an interrupted arch that is badly misleading: its duct reverses for 43 % of the beat's DURATION
      // but only 5 % of its VOLUME, so a sign-driven colour paints it aortic for nearly half of every
      // beat. Weighting the ease by the size of the step keeps the duct the colour of the blood that
      // actually goes through it.
      if (m.step) m.forward += ((m.step > 0 ? 1 : 0) - m.forward) * 0.2 * Math.min(1, Math.abs(m.step) / (0.25 * MAX_STEP));
      m.speed += (Math.abs(m.step) - m.speed) * 0.2;
    });
  }
  private shape() {
    return shapeOf((p) => this.values.get(p) ?? NaN, this.annulus, this.shunts, this.build);
  }

  /** The yardstick of the drawing (mm), see annulusOf. */
  setAnnulus(mm: number) {
    this.annulus = mm;
    this.schedule();
  }
  setBuild(build: Build) {
    this.build = build;
    this.schedule();
  }
  /** Movement from a state snapshot, for a model that is not running. */
  setState(read: Read) {
    for (const p of FAST_PATHS) this.values.set(p, read(p));
    this.schedule();
  }
  /** Colours and shunt sizes; `now` skips the easing (another patient). Set the annulus first. */
  setSlow(read: Read, now = false) {
    this.shunts = shuntsOf(read, this.annulus);
    this.target = Object.fromEntries(
      TINT_KEYS.map((k) => [k, rgbFromSat(saturation(k, read), SAT_LO, SAT_HI)]),
    ) as unknown as HeartTint;
    if (now || !this.tint) this.tint = { ...this.target };
    this.schedule();
  }
  /** The numbers in the picture, null for none. */
  setText(text: HeartText | null) {
    this.text = text;
    this.schedule();
  }
  /** What a lesson points at; kept when the patient changes. */
  setHighlight(highlight: Highlight | null) {
    this.highlight = highlight?.names.length ? highlight : null;
    this.schedule();
  }
  /** Forget the patient. */
  reset() {
    this.values.clear();
    this.annulus = 0;
    this.tint = this.target = null;
    this.motions = {};
    this.lastT = NaN;
    this.text = null;
    this.meter = new BeatMeter();
    this.schedule();
  }

  dispose() {
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
    this.canvas.remove();
  }

  private resize() {
    const dpr = globalThis.devicePixelRatio || 1;
    this.w = this.el.clientWidth;
    this.h = this.el.clientHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.paint();
  }
  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }
  private paint() {
    if (!this.w || !this.h) return; // hidden
    const dpr = globalThis.devicePixelRatio || 1;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.w, this.h);
    if (!this.annulus || !this.tint || !this.target || !this.values.size) return;
    let moving = false;
    for (const k of TINT_KEYS) {
      const [from, to] = [this.tint[k], this.target[k]];
      const next = from.map((v, i) => v + (to[i] - v) * EASE) as Rgb;
      if (next.some((v, i) => Math.abs(v - to[i]) > 1)) moving = true;
      this.tint[k] = next;
    }
    drawHeart(this.ctx, this.w, this.h, this.shape(), this.tint, this.motions, this.text, this.highlight);
    if (moving) this.schedule();
  }
}
