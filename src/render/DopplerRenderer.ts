import type { AnimFrame, ChannelsPayload, ChartFrame, RendererAdapter } from "./types";
import { ENSEMBLE, ENSEMBLE_S, spectrumColumn, type SpectrumOptions } from "./dopplerSpectrum";

// Spectral Doppler display: a grey-scale sweep with ECG, baseline, velocity scale and time ticks. It
// keeps the last seconds of every site's velocity, so another site, scale, gain or filter redraws the
// picture at once, also while frozen. Frozen, the sweep is laid out in time order (oldest left), so a
// caliper never crosses the erase gap. Driven by the RealtimeBus, never Vue-reactive.

export interface DopplerView extends SpectrumOptions {
  sign: 1 | -1; // engine velocity -> drawn velocity (site orientation times invert)
  sweep: number; // mm/s
  curve: boolean; // draw the model's own velocity over the spectrum
}
export interface DrawnCaliper {
  points: { t: number; v: number }[];
  kind: "velocity" | "time" | "trace";
}

const SCREEN_MM = 210; // the width of the trace on the machine; the window is this over the sweep speed
const TOP = 58; // ECG strip above the spectrum (CSS px)
const FOOT = 20;
const SCALE_W = 52;
const GAP = 10; // erase gap ahead of the sweep head
const CAPACITY = 2000; // samples kept: 10 s at the 5 ms of the fast channel
const JUMP_S = 0.25; // a step in model time larger than this is a fast-forward or another model
const FONT = "system-ui, sans-serif";

export class DopplerRenderer implements RendererAdapter {
  private el: HTMLElement;
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private image = document.createElement("canvas");
  private ictx = this.image.getContext("2d")!;
  private pixels: ImageData | null = null;
  private ro: ResizeObserver;

  private paths: string[]; // [0] = ECG, the rest the velocity of each site
  private slot: number[];
  private times = new Float64Array(CAPACITY);
  private data: Float32Array[];
  private count = 0; // samples ever stored; the ring holds the last CAPACITY

  private view: DopplerView;
  private channel = 1; // which path is on the screen
  private frozen = false;
  private calipers: DrawnCaliper[] = [];
  private bpm = 0;

  private w = 0; // canvas size (CSS px)
  private h = 0;
  private cols = 0; // trace width
  private rows = 0; // spectrum height
  private next = 0; // the next absolute column number (column n is at n / cols windows)
  private grey: (Uint8ClampedArray | null)[] = [];
  private colT = new Float64Array(0); // model time of each drawn column, NaN = empty
  private ecgPeak = 0;
  private raf = 0;

  constructor(el: HTMLElement, paths: string[], view: DopplerView) {
    this.el = el;
    this.paths = paths;
    this.slot = paths.map(() => -1);
    this.data = paths.map(() => new Float32Array(CAPACITY));
    this.view = view;
    this.canvas.style.cssText = "display:block;width:100%;height:100%";
    el.appendChild(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
  }

  onRegistry(payload: ChannelsPayload) {
    const slots = payload?.chart?.slots ?? [];
    this.slot = this.paths.map((p) => slots.indexOf(p));
  }

  onFrame(chart: ChartFrame | null, _anim: AnimFrame | null) {
    if (!chart || this.frozen || this.slot[this.channel] < 0) return;
    const { rows, stride, count } = chart;
    for (let r = 0; r < count; r++) {
      const base = r * stride;
      const t = rows[base];
      if (this.count) {
        const dt = t - this.lastT();
        if (dt <= 0 || dt > JUMP_S) this.reset();
      }
      const i = this.count % CAPACITY;
      this.times[i] = t;
      for (let k = 0; k < this.paths.length; k++) this.data[k][i] = this.slot[k] < 0 ? 0 : rows[base + this.slot[k]];
      this.ecgPeak = Math.max(this.ecgPeak, Math.abs(this.data[0][i]));
      this.count++;
    }
    if (this.cols && !this.raf) this.advance();
  }

  /** Show another path (index into the constructor's list). */
  setChannel(index: number) {
    this.channel = index;
    this.redraw();
  }
  setView(view: DopplerView) {
    this.view = view;
    this.redraw();
  }
  setFrozen(on: boolean) {
    if (on === this.frozen) return;
    this.frozen = on;
    if (!on) this.reset(); // the trace starts again; what happened meanwhile wasn't recorded
    this.redraw();
  }
  setCalipers(list: DrawnCaliper[]) {
    this.calipers = list;
    this.paint();
  }
  setHeartRate(bpm: number) {
    this.bpm = bpm;
  }
  hasData() {
    return this.count > 1;
  }
  /** Highest and lowest recorded velocity of a path (m/s), null before anything is recorded. */
  range(index: number): [hi: number, lo: number] | null {
    const n = Math.min(this.count, CAPACITY);
    if (n < 2) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = 0; i < n; i++) {
      const v = this.data[index][i];
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
    return [hi, lo];
  }
  /** Forget everything recorded (another patient, a jump in time). */
  reset() {
    this.count = 0;
    this.ecgPeak = 0;
    this.next = 0;
    this.grey.fill(null);
    this.colT.fill(NaN);
    if (this.pixels) {
      this.pixels.data.fill(0);
      this.ictx.putImageData(this.pixels, 0, 0);
    }
    this.paint();
  }

  /** Time and velocity under a canvas position; null outside the recorded spectrum. */
  pointAt(x: number, y: number): { t: number; v: number } | null {
    const i = Math.floor(x);
    if (i < 0 || i >= this.cols || y < TOP || y > TOP + this.rows || Number.isNaN(this.colT[i])) return null;
    return { t: this.colT[i], v: this.view.top - ((y - TOP) / this.rows) * (this.view.top + this.view.bot) };
  }

  dispose() {
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
    this.canvas.remove();
  }

  // ---- samples ------------------------------------------------------------------------------
  private lastT() {
    return this.times[(this.count - 1) % CAPACITY];
  }
  private firstT() {
    return this.times[Math.max(0, this.count - CAPACITY) % CAPACITY];
  }
  // linear interpolation of a path at time t, held at the ends
  private sample(k: number, t: number) {
    let lo = Math.max(0, this.count - CAPACITY);
    let hi = this.count - 1;
    const d = this.data[k];
    if (t <= this.times[lo % CAPACITY]) return d[lo % CAPACITY];
    if (t >= this.times[hi % CAPACITY]) return d[hi % CAPACITY];
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.times[m % CAPACITY] <= t) lo = m;
      else hi = m;
    }
    const a = lo % CAPACITY;
    const b = hi % CAPACITY;
    const f = (t - this.times[a]) / (this.times[b] - this.times[a]);
    return d[a] + (d[b] - d[a]) * f;
  }
  private drawn(t: number) {
    return this.sample(this.channel, t) * 100 * this.view.sign; // cm/s, up = positive
  }

  // ---- the picture --------------------------------------------------------------------------
  private windowS() {
    return SCREEN_MM / this.view.sweep;
  }
  // column n of the absolute time axis goes to pixel column x
  private column(n: number, x: number) {
    const t = (n / this.cols) * this.windowS();
    const vel = new Float32Array(ENSEMBLE);
    for (let k = 0; k < ENSEMBLE; k++) vel[k] = this.drawn(t + (k / (ENSEMBLE - 1) - 0.5) * ENSEMBLE_S);
    const g = spectrumColumn(vel, this.rows, this.view, n, this.grey[(x - 1 + this.cols) % this.cols]);
    this.grey[x] = g;
    this.colT[x] = t;
    const px = this.pixels!.data;
    for (let y = 0; y < this.rows; y++) {
      const i = (y * this.cols + x) * 4;
      px[i] = px[i + 1] = g[y];
      px[i + 2] = g[y] * 0.97;
      px[i + 3] = 255;
    }
  }
  // the columns whose whole ensemble has been recorded
  private lastColumn() {
    return Math.floor(((this.lastT() - ENSEMBLE_S / 2) / this.windowS()) * this.cols);
  }
  private firstColumn(last: number) {
    const start = Math.ceil(((this.firstT() + ENSEMBLE_S / 2) / this.windowS()) * this.cols);
    return Math.max(start, last - this.cols + 1);
  }

  private advance() {
    const last = this.lastColumn();
    const from = Math.max(this.next, this.firstColumn(last));
    for (let n = from; n <= last; n++) {
      const x = n % this.cols;
      this.column(n, x);
      this.ictx.putImageData(this.pixels!, 0, 0, x, 0, 1, this.rows);
    }
    this.next = Math.max(this.next, last + 1);
    this.paint();
  }

  // rebuild the whole picture from the recording, at most once per animation frame
  private redraw() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (!this.cols || !this.pixels) return;
      this.grey.fill(null);
      this.colT.fill(NaN);
      this.pixels.data.fill(0);
      if (this.count > 1) {
        const last = this.lastColumn();
        for (let n = this.firstColumn(last); n <= last; n++) {
          this.column(n, this.frozen ? n - last + this.cols - 1 : n % this.cols);
        }
        this.next = last + 1;
      }
      this.ictx.putImageData(this.pixels, 0, 0);
      this.paint();
    });
  }

  private yOf(v: number) {
    return TOP + ((this.view.top - v) * this.rows) / (this.view.top + this.view.bot);
  }
  private xOf(t: number) {
    // only used frozen, where the columns run in time order up to the last one
    const last = this.lastColumn();
    return (t / this.windowS()) * this.cols - last + this.cols - 1;
  }
  // is there a break in the trace just before column x?
  private breakBefore(x: number) {
    return x === 0 || Number.isNaN(this.colT[x - 1]) || this.colT[x] < this.colT[x - 1];
  }

  private paint() {
    if (!this.cols) return;
    const c = this.ctx;
    const { top, bot } = this.view;
    const W = this.cols;
    const bottom = TOP + this.rows;
    c.fillStyle = "#000";
    c.fillRect(0, 0, this.w, this.h);
    c.drawImage(this.image, 0, TOP);
    const head = this.frozen || !this.next ? -1 : this.next % W;
    if (head >= 0) {
      c.fillStyle = "#000";
      c.fillRect(head, TOP, GAP, this.rows);
    }
    const blank = (x: number) => Number.isNaN(this.colT[x]) || (head >= 0 && x >= head && x < head + GAP);
    const trace = (color: string, y: (t: number) => number | null) => {
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.beginPath();
      let pen = false;
      for (let x = 0; x < W; x++) {
        const v = blank(x) ? null : y(this.colT[x]);
        if (v === null) {
          pen = false;
          continue;
        }
        if (pen && !this.breakBefore(x)) c.lineTo(x, v);
        else c.moveTo(x, v);
        pen = true;
      }
      c.stroke();
    };

    // baseline and velocity scale
    c.strokeStyle = "#c98a3c";
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(0, this.yOf(0));
    c.lineTo(W, this.yOf(0));
    c.stroke();
    c.fillStyle = "#ddd";
    c.font = `13px ${FONT}`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    const span = top + bot;
    const step = [5, 10, 20, 50, 100, 200].find((s) => span / s <= 9) ?? 200;
    for (let v = Math.ceil(-bot / step) * step; v <= top; v += step) {
      const y = this.yOf(v);
      if (y < TOP + 7 || y > bottom - 5) continue;
      c.fillRect(W + 2, y - 0.5, 5, 1.2);
      c.fillText(v === 0 ? "cm/s" : String(v), W + 11, y);
    }

    if (this.count > 1) {
      if (this.view.curve) {
        trace("#ff5d8f", (t) => {
          const y = this.yOf(this.drawn(t));
          return y < TOP || y > bottom ? null : y;
        });
      }
      const k = 36 / Math.max(0.1, this.ecgPeak);
      trace("#6ee787", (t) => 44 - this.sample(0, t) * k);
    }

    // time: a small tick every 0.2 s, a long one every second
    c.fillStyle = "#bbb";
    const win = this.windowS();
    for (let i = 0; i * 0.2 < win; i++) c.fillRect(((i * 0.2) / win) * W, bottom + 2, 1.2, i % 5 ? 4 : 9);
    const foot = `${this.view.sweep} mm/s${this.bpm > 0 ? `   ${this.bpm.toFixed(0)} bpm` : ""}`;
    c.textAlign = "right";
    const fw = c.measureText(foot).width + 10;
    c.fillStyle = "#000";
    c.fillRect(W - fw, bottom + 1, fw, FOOT);
    c.fillStyle = "#bbb";
    c.fillText(foot, W, this.h - 8);

    if (this.frozen) this.paintCalipers(bottom);
  }

  private paintCalipers(bottom: number) {
    const c = this.ctx;
    c.save();
    c.beginPath();
    c.rect(0, TOP, this.cols, this.rows);
    c.clip();
    c.font = `600 13px ${FONT}`;
    c.lineWidth = 1.4;
    this.calipers.forEach((cal, i) => {
      const p = cal.points.map((q) => [this.xOf(q.t), this.yOf(q.v)] as const);
      if (!p.length) return;
      c.strokeStyle = c.fillStyle = "#ffd84d";
      const cross = ([x, y]: readonly [number, number]) => {
        c.beginPath();
        c.moveTo(x - 6, y);
        c.lineTo(x + 6, y);
        c.moveTo(x, y - 6);
        c.lineTo(x, y + 6);
        c.stroke();
      };
      const first = p[0];
      const last = p[p.length - 1];
      if (cal.kind === "velocity") {
        cross(first);
      } else if (cal.kind === "time") {
        c.setLineDash([4, 4]);
        for (const [x] of [first, last]) {
          c.beginPath();
          c.moveTo(x, TOP);
          c.lineTo(x, bottom);
          c.stroke();
        }
        c.setLineDash([]);
      } else {
        c.beginPath();
        c.moveTo(first[0], this.yOf(0));
        for (const [x, y] of p) c.lineTo(x, y);
        c.lineTo(last[0], this.yOf(0));
        c.stroke();
        c.globalAlpha = 0.18;
        c.fill();
        c.globalAlpha = 1;
      }
      c.textAlign = last[0] > this.cols - 24 ? "right" : "left";
      c.fillText(String(i + 1), last[0] + (last[0] > this.cols - 24 ? -9 : 9), Math.max(TOP + 10, last[1] - 10));
    });
    c.restore();
  }

  private resize() {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.cols = w > SCALE_W + 60 ? Math.floor(w - SCALE_W) : 0; // 0 in a hidden tab: record, don't draw
    this.rows = Math.max(40, h - TOP - FOOT);
    this.grey = new Array(this.cols).fill(null);
    this.colT = new Float64Array(this.cols).fill(NaN);
    if (!this.cols) return;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.image.width = this.cols;
    this.image.height = this.rows;
    this.pixels = this.ictx.createImageData(this.cols, this.rows);
    this.paint();
    this.redraw();
  }
}
