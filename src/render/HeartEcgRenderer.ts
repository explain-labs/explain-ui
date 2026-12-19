import type { AnimFrame, ChannelsPayload, ChartFrame, RendererAdapter } from "./types";
import { phaseOf, type Phase } from "./heartReadouts";

// The ECG strip under the heart: a sweep with the phase of the left ventricle as a coloured band, and
// a marker at the moment the picture above shows.

export const ECG_PATHS = ["Heart.ecg_signal", "LA_LV.zeta", "LV_AA.zeta", "RAIVCI_RV.zeta", "RV_PA.zeta"];
export const PHASE_COLOUR: Record<Phase, string> = {
  filling: "#3b6fb5",
  contraction: "#c9a227",
  ejection: "#c8436b",
  relaxation: "#7d7f88",
};
const WINDOW_S = 4;
const GAP_S = 0.12; // blank ahead of the marker
const BAND = 6;
const CAPACITY = 1000; // samples, more than the window at 5 ms

export class HeartEcgRenderer implements RendererAdapter {
  private el: HTMLElement;
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private ro: ResizeObserver;
  private slot = ECG_PATHS.map(() => -1);
  private samples: { t: number; v: number; phase: Phase }[] = [];
  private phase: Phase = "filling";
  /** The phases follow the LV, or the RV where that is the only pump (hlhs). */
  rvOnly = false;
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
    this.slot = ECG_PATHS.map((p) => slots.indexOf(p));
  }
  onFrame(chart: ChartFrame | null, _anim: AnimFrame | null) {
    if (!chart?.count || this.slot.some((s) => s < 0)) return;
    for (let r = 0; r < chart.count; r++) {
      const b = r * chart.stride;
      const t = chart.rows[b];
      const last = this.samples[this.samples.length - 1];
      if (last && (t <= last.t || t - last.t > 0.25)) this.samples = []; // a jump in time
      this.phase = phaseOf(chart.rows[b + this.slot[this.rvOnly ? 3 : 1]], chart.rows[b + this.slot[this.rvOnly ? 4 : 2]], this.phase);
      this.samples.push({ t, v: chart.rows[b + this.slot[0]], phase: this.phase });
    }
    if (this.samples.length > CAPACITY) this.samples.splice(0, this.samples.length - CAPACITY);
    this.paint();
  }
  reset() {
    this.samples = [];
    this.paint();
  }
  dispose() {
    this.ro.disconnect();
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
  private paint() {
    const { ctx, w, h, samples } = this;
    if (!w || !h) return; // hidden
    const dpr = globalThis.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const head = samples[samples.length - 1];
    if (!head) return;
    const x = (t: number) => ((t % WINDOW_S) / WINDOW_S) * w;
    const seen = samples.filter((s) => s.t > head.t - WINDOW_S + GAP_S);
    let hi = 0.2;
    let lo = -0.1;
    for (const s of seen) {
      hi = Math.max(hi, s.v);
      lo = Math.min(lo, s.v);
    }
    const bottom = h - BAND - 4;
    const y = (v: number) => bottom - 2 - ((v - lo) / (hi - lo)) * (bottom - 4);
    for (let i = 1; i < seen.length; i++) {
      const [a, b] = [x(seen[i - 1].t), x(seen[i].t)];
      if (b < a) continue; // back to the left edge
      ctx.fillStyle = PHASE_COLOUR[seen[i].phase];
      ctx.fillRect(a, h - BAND, b - a + 0.5, BAND);
    }
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let before = Infinity;
    for (const s of seen) {
      const px = x(s.t);
      if (px < before) ctx.moveTo(px, y(s.v));
      else ctx.lineTo(px, y(s.v));
      before = px;
    }
    ctx.stroke();
    const hx = x(head.t);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(hx - 0.75, 0, 1.5, h);
  }
}
