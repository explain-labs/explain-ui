<script lang="ts">
import type { SiteId as ChosenSite } from "./dopplerSites";
// the site the user chose, kept outside the component: the page rebuilds its tabs for every patient
let chosen: ChosenSite | null = null;
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useExplain } from "@/composables/useExplain";
import { useRealtimeBus } from "@/composables/useRealtimeBus";
import { DopplerRenderer, type DopplerView } from "@/render/DopplerRenderer";
import {
  CW_MAX_SPAN,
  ECG,
  MIN_SPAN,
  PW_MAX_SPAN,
  SITES,
  SLOW_PATHS,
  clampBase,
  clampSpan,
  extendTrace,
  fitsPw,
  measure,
  results,
  siteDef,
  siteScale,
  velocityPath,
  type CaliperTool,
  type Point,
  type SiteId,
} from "./dopplerSites";

// Echo Doppler screen (center pane) on the engine's read-only Doppler probe. The engine gives the
// velocity (fast stream) and the measurements of each beat (1 Hz slow stream); the spectrum is drawn
// here. Nothing on this screen changes the patient.

const { watch: watchProps, watchSlow, slowValues, modelState, modelReady, isRunning, refreshState } = useExplain();
const { addRenderer, removeRenderer } = useRealtimeBus();

const el = ref<HTMLDivElement | null>(null);
let renderer: DopplerRenderer | null = null;
let ro: ResizeObserver | null = null;

// ---- settings -------------------------------------------------------------------------------
const NOISE_KEY = "explain.doppler.noise";
function storedNoise() {
  try {
    const v = parseFloat(localStorage.getItem(NOISE_KEY) ?? "");
    return v >= 0 && v <= 2 ? v : 1;
  } catch {
    return 1;
  }
}
const site = ref<SiteId>("pda");
const pw = ref(false);
const span = ref(360); // cm/s over the whole height
const base = ref(0.83); // share of the height above the baseline
const sweep = ref(100);
const gain = ref(0);
const wallFilter = ref(6);
const noise = ref(storedNoise());
const invert = ref(false);
const curve = ref(false);
const frozen = ref(false);
const SWEEPS = [50, 100, 150];

const def = computed(() => siteDef(site.value));
const sign = computed(() => (def.value.sign * (invert.value ? -1 : 1)) as 1 | -1);
const view = computed<DopplerView>(() => ({
  top: span.value * base.value,
  bot: span.value * (1 - base.value),
  pw: pw.value,
  gain: gain.value,
  wallFilter: wallFilter.value,
  noise: noise.value,
  sign: sign.value,
  sweep: sweep.value,
  curve: curve.value,
}));
watch(view, (v) => renderer?.setView(v));
watch(noise, (v) => {
  try {
    localStorage.setItem(NOISE_KEY, String(v));
  } catch {
    /* private mode: not remembered */
  }
});

// ---- engine read-outs -----------------------------------------------------------------------
const probe = computed<any>(() => (modelState.value as any)?.models?.Doppler ?? null);
const weight = computed(() => Number((modelState.value as any)?.weight) || null);
const previous = shallowRef<unknown>(null); // the last slow payload of the patient before this one
const live = computed<Record<string, unknown>>(() => {
  const arr = slowValues.value as any[];
  return Array.isArray(arr) && arr.length && arr !== previous.value ? arr[arr.length - 1] : {};
});
const held = shallowRef<Record<string, unknown> | null>(null); // the read-outs of a frozen picture
const latest = computed(() => held.value ?? live.value);
// the slow stream, or the last full state before it has started
function read(path: string): number {
  const v = latest.value[path] ?? path.split(".").slice(1).reduce((o: any, k) => o?.[k], probe.value);
  return v === undefined || v === null ? NaN : Number(v);
}
const beat = (key: string) => read(`Doppler.beat.${key}`);
const available = (id: SiteId) => read(`Doppler.available.${id}`) === 1;
// The page rebuilds this component as soon as a new model is ready, when the app still holds the state
// and read-outs of the patient before it. Nothing is shown until a state has come in since.
const settled = ref(false);
const shownResults = computed(() => (settled.value && available(site.value) ? results(site.value, beat, weight.value) : []));

const message = computed(() => {
  if (!modelReady.value || !settled.value) return "Loading the patient";
  if (!probe.value) return "This patient was saved before the Doppler probe existed. Load the scenario again to use it.";
  if (probe.value.is_enabled === false) return "The Doppler probe is switched off in the model editor.";
  if (!available(site.value)) return def.value.absent;
  if (!isRunning.value && !hasTrace.value) return "Start the model to record a trace";
  return "";
});
const hasTrace = ref(false);

// The probe is only watched once the tab has been opened, and again after every build (which resets
// the watchlists).
let visible = false;
let watching = false;
function watchProbe() {
  if (!visible || watching || !settled.value || !probe.value) return;
  watching = true;
  watchProps([ECG, ...SITES.map((s) => velocityPath(s.id))]);
  watchSlow(SLOW_PATHS);
}
function newPatient() {
  // a read-out of the old patient may still arrive; `previous` keeps the last one off the screen
  previous.value = slowValues.value;
  settled.value = false;
  watching = false;
  hasTrace.value = false;
}
// for a host that keeps this component across a build
watch(modelReady, (ready) => {
  newPatient();
  if (ready) return;
  setFrozen(false);
  renderer?.reset();
});
watch(modelState, () => {
  if (settled.value || !modelReady.value) return;
  settled.value = true;
  if (probe.value) openSite();
  watchProbe();
});

// ---- site and scale -------------------------------------------------------------------------
let unscaled = true; // still on the usual scale of the site: fit once its first beat is measured
// the last beat and everything recorded: some sites change from beat to beat with breathing
function extremes(): [hi: number, lo: number] {
  const rec = renderer?.range(channelOf(site.value));
  return [
    Math.max(beat(`${site.value}_vmax`) || 0, rec?.[0] ?? 0),
    Math.min(beat(`${site.value}_vmin`) || 0, rec?.[1] ?? 0),
  ];
}
function autoScale() {
  const [hi, lo] = extremes();
  const s = siteScale(def.value, hi, lo, pw.value, invert.value);
  span.value = s.span;
  base.value = s.base;
  unscaled = !(hi > 0.02 || lo < -0.02);
}
const channelOf = (id: SiteId) => 1 + SITES.findIndex((s) => s.id === id); // 0 is the ECG
function pickSite(id: SiteId) {
  site.value = id;
  pw.value = def.value.pw && fitsPw(...extremes());
  clearCalipers();
  autoScale();
  renderer?.setChannel(channelOf(id));
}
watch(live, (n) => {
  renderer?.setHeartRate(Number(n["Doppler.heart_rate"]) || 0);
  if (renderer?.hasData()) hasTrace.value = true;
  if (unscaled && !frozen.value) autoScale();
});
// a new patient: the site the user chose, else the duct, else the first one with flow
function openSite() {
  const order = chosen ? [chosen, ...SITES.map((s) => s.id)] : SITES.map((s) => s.id);
  pickSite(order.find(available) ?? "pda");
}
function chooseSite(id: SiteId) {
  chosen = id;
  pickSite(id);
}
function setMode(v: boolean) {
  pw.value = v;
  span.value = clampSpan(span.value, v);
}
function toggleInvert() {
  invert.value = !invert.value;
  base.value = clampBase(1 - base.value);
  clearCalipers();
}
function setSweep(v: number) {
  sweep.value = v;
}
function reset() {
  gain.value = 0;
  wallFilter.value = 6;
  noise.value = 1;
  sweep.value = 100;
  curve.value = false;
  invert.value = false;
  pickSite(site.value);
}

// ---- freeze and calipers --------------------------------------------------------------------
interface Caliper {
  kind: CaliperTool;
  points: Point[];
}
const TOOLS: { id: CaliperTool; label: string; hint: string }[] = [
  { id: "velocity", label: "Velocity", hint: "Click on the trace for velocity and gradient" },
  { id: "time", label: "Time", hint: "Drag from one moment to another" },
  { id: "trace", label: "Trace VTI", hint: "Drag along the edge of one beat, from start to end. Go back to correct" },
];
const MAX_CALIPERS = 4;
const tool = ref<CaliperTool | null>(null);
const calipers = ref<Caliper[]>([]);
const cursor = ref<Point | null>(null);
let dragging = false;

function setFrozen(on: boolean) {
  frozen.value = on;
  held.value = on ? { ...live.value } : null;
  if (!on) {
    tool.value = null;
    clearCalipers();
  }
  renderer?.setFrozen(on);
}
function clearCalipers() {
  calipers.value = [];
  dragging = false;
  renderer?.setCalipers([]);
}
function pickTool(id: CaliperTool) {
  if (!frozen.value) setFrozen(true);
  tool.value = tool.value === id ? null : id;
}
const measured = computed(() => calipers.value.map((c) => measure(c.kind, c.points)));
const hint = computed(() => TOOLS.find((t) => t.id === tool.value)?.hint ?? "");

const at = (e: PointerEvent) => renderer?.pointAt(e.offsetX, e.offsetY) ?? null;
function down(e: PointerEvent) {
  const p = at(e);
  if (!p || !tool.value || !frozen.value || e.button !== 0) return;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  // the oldest goes when the list is full, so a measurement never silently fails
  calipers.value = [...calipers.value.slice(1 - MAX_CALIPERS), { kind: tool.value, points: [p] }];
  dragging = true;
  renderer?.setCalipers(calipers.value);
}
function move(e: PointerEvent) {
  const p = at(e);
  cursor.value = p;
  if (!dragging || !p) return;
  const list = [...calipers.value];
  const c = list[list.length - 1];
  const points = c.kind === "velocity" ? [p] : c.kind === "time" ? [c.points[0], p] : extendTrace(c.points, p);
  list[list.length - 1] = { kind: c.kind, points };
  calipers.value = list;
  renderer?.setCalipers(list);
}
function up() {
  if (!dragging) return;
  dragging = false;
  // a click without a drag measures nothing with the time and trace tools
  calipers.value = calipers.value.filter((c) => measure(c.kind, c.points).length > 0);
  renderer?.setCalipers(calipers.value);
}
const cursorText = computed(() => {
  const c = cursor.value;
  return c ? `${Math.round(c.v)} cm/s, ${(4 * (c.v / 100) ** 2).toFixed(1)} mmHg` : "";
});

// ---- lifecycle ------------------------------------------------------------------------------
onMounted(() => {
  renderer = new DopplerRenderer(el.value!, [ECG, ...SITES.map((s) => velocityPath(s.id))], view.value);
  addRenderer(renderer);
  // the tab panel exists before it is opened: zero width until then
  ro = new ResizeObserver(() => {
    visible = visible || (el.value?.clientWidth ?? 0) > 0;
    watchProbe();
  });
  ro.observe(el.value!);
  newPatient();
  if (modelReady.value) refreshState();
});
onBeforeUnmount(() => {
  ro?.disconnect();
  if (renderer) {
    removeRenderer(renderer);
    renderer.dispose();
  }
  renderer = null;
});
</script>

<template>
  <div class="echo" data-tour="doppler.screen">
    <div class="row" role="group" aria-label="Site">
      <button
        v-for="s in SITES"
        :key="s.id"
        type="button"
        :class="{ absent: settled && probe && !available(s.id) }"
        :aria-pressed="site === s.id"
        :title="probe && !available(s.id) ? s.absent : s.title"
        @click="chooseSite(s.id)"
      >
        {{ s.label }}
      </button>
    </div>

    <div class="head">
      <span class="name">{{ def.title }}</span>
      <span class="dim">{{ pw ? "PW" : "CW" }}. Up: {{ invert ? def.down : def.up }}, down: {{ invert ? def.up : def.down }}</span>
      <span class="cursor">{{ cursorText }}</span>
    </div>

    <div class="stage">
      <div
        ref="el"
        class="screen"
        :class="{ aim: tool }"
        role="img"
        :aria-label="`Spectral Doppler trace, ${def.title}`"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
        @pointerleave="cursor = null"
      ></div>
      <p v-if="message" class="message" role="status">{{ message }}</p>
    </div>

    <dl class="results" aria-label="Measurements of the last beat">
      <div v-for="r in shownResults" :key="r.label">
        <dt>{{ r.label }}</dt>
        <dd>{{ r.value }} <small>{{ r.unit }}</small></dd>
      </div>
    </dl>
    <p v-if="def.note && shownResults.length" class="dim note">{{ def.note }}</p>

    <div v-if="frozen" class="calipers">
      <div class="row" role="group" aria-label="Calipers">
        <button v-for="t in TOOLS" :key="t.id" type="button" :aria-pressed="tool === t.id" @click="pickTool(t.id)">
          {{ t.label }}
        </button>
        <button type="button" :disabled="!calipers.length" @click="clearCalipers">Clear</button>
        <span class="dim">{{ hint }}</span>
      </div>
      <ol v-if="calipers.length">
        <li v-for="(m, i) in measured" :key="i">
          <span v-for="r in m" :key="r.label">{{ r.label }} <b>{{ r.value }} {{ r.unit }}</b></span>
        </li>
      </ol>
    </div>

    <div class="controls">
      <button type="button" class="freeze" :aria-pressed="frozen" :disabled="!frozen && !hasTrace" @click="setFrozen(!frozen)">
        {{ frozen ? "Unfreeze" : "Freeze" }}
      </button>
      <div class="group" role="group" aria-label="Doppler mode">
        <button type="button" :aria-pressed="pw" title="Pulsed wave: one spot, aliases above the scale" @click="setMode(true)">PW</button>
        <button type="button" :aria-pressed="!pw" title="Continuous wave: the whole beam, no aliasing" @click="setMode(false)">CW</button>
      </div>
      <div class="group" role="group" aria-label="Sweep speed in mm/s">
        <button v-for="s in SWEEPS" :key="s" type="button" :aria-pressed="sweep === s" :title="`${s} mm/s`" @click="setSweep(s)">{{ s }}</button>
      </div>
      <button type="button" :aria-pressed="invert" @click="toggleInvert">Invert</button>
      <button type="button" title="Fit the scale to the recorded beats" @click="autoScale">Auto scale</button>
      <button type="button" :aria-pressed="curve" title="Draw the velocity of the model over the spectrum" @click="curve = !curve">Model curve</button>
      <button type="button" @click="reset">Reset</button>
    </div>
    <div class="controls sliders">
      <label>Scale <output>{{ span }} cm/s</output>
        <input v-model.number="span" type="range" :min="MIN_SPAN" :max="pw ? PW_MAX_SPAN : CW_MAX_SPAN" step="10" @input="unscaled = false" />
      </label>
      <label>Baseline
        <input v-model.number="base" type="range" min="0.05" max="0.95" step="0.01" @input="unscaled = false" />
      </label>
      <label>Gain <output>{{ gain }} dB</output>
        <input v-model.number="gain" type="range" min="-15" max="15" step="1" />
      </label>
      <label>Wall filter <output>{{ wallFilter }} cm/s</output>
        <input v-model.number="wallFilter" type="range" min="0" max="30" step="1" />
      </label>
      <label>Noise <output>{{ noise.toFixed(1) }}</output>
        <input v-model.number="noise" type="range" min="0" max="2" step="0.1" />
      </label>
    </div>
  </div>
</template>

<style scoped>
.echo {
  background: #000;
  color: #e6e6e6;
  border-radius: 6px;
  padding: 10px 12px 12px;
  font-size: 13px;
  user-select: none;
}
.row, .controls, .group, .head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
button {
  color: #e6e6e6;
  background: #222627;
  border: 1px solid #464d4f;
  border-radius: 4px;
  min-height: 30px;
  padding: 0 10px;
  cursor: pointer;
}
button[aria-pressed="true"] {
  background: #e6e6e6;
  color: #000;
}
button.absent:not([aria-pressed="true"]) {
  color: #7d8688;
  border-style: dashed;
}
button:disabled {
  opacity: 0.4;
  cursor: default;
}
button:focus-visible, input:focus-visible {
  outline: 2px solid #6ee787;
  outline-offset: 1px;
}
.head {
  gap: 4px 14px;
  margin: 10px 0 4px;
  align-items: baseline;
}
.name {
  font-size: 15px;
  font-weight: 600;
}
.cursor {
  margin-left: auto;
  min-height: 20px;
  font-variant-numeric: tabular-nums;
}
.dim {
  color: #a9b1b3;
}
.stage {
  position: relative;
}
.screen {
  height: clamp(320px, 46vh, 520px);
  touch-action: none;
}
.screen.aim {
  cursor: crosshair;
}
.message {
  position: absolute;
  inset: 58px 52px 20px 0;
  display: grid;
  place-items: center;
  text-align: center;
  padding: 0 12%;
  font-size: 15px;
  color: #cfd5d6;
  pointer-events: none;
}
.results {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 6px 14px;
  margin: 10px 0 8px;
  min-height: 42px;
}
.results dt {
  color: #a9b1b3;
  font-size: 12px;
}
.results dd {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.results small {
  font-size: 11px;
  font-weight: 400;
  color: #a9b1b3;
}
.note {
  margin: 0 0 8px;
  font-size: 12px;
}
.calipers {
  border-top: 1px solid #333a3c;
  padding: 8px 0;
}
.calipers ol {
  margin: 6px 0 0;
  padding-left: 20px;
  list-style: decimal;
  color: #ffd84d;
}
.calipers li span {
  margin-right: 14px;
  color: #cfd5d6;
}
.calipers b {
  color: #ffd84d;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.controls {
  gap: 6px 12px;
  border-top: 1px solid #333a3c;
  padding-top: 10px;
}
.freeze {
  min-width: 84px;
  font-weight: 600;
}
.sliders {
  border-top: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
}
.sliders label {
  color: #a9b1b3;
  font-size: 12px;
}
.sliders output {
  color: #e6e6e6;
  float: right;
}
.sliders input {
  display: block;
  width: 100%;
  height: 24px;
  accent-color: #e6e6e6;
}
</style>
