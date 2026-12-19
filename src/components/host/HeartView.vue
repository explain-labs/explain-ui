<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import ToggleButton from "primevue/togglebutton";
import { useExplain } from "@/composables/useExplain";
import { useRealtimeBus } from "@/composables/useRealtimeBus";
import { useLayoutStore } from "@/stores/layout";
import { ECG_PATHS, HeartEcgRenderer, PHASE_COLOUR } from "@/render/HeartEcgRenderer";
import { HeartRenderer } from "@/render/HeartRenderer";
import { flowList, labelsOf, measured, PHASE_NAME, type FlowItem } from "@/render/heartReadouts";
import { FAST_PATHS, SLOW_PATHS, annulusOf, buildOf, heartViewSupport, scalingOf } from "@/render/heartSignals";
import type { Highlight } from "@/render/heartMarks";
import { heartText, type HeartLang } from "@/render/heartNames";
import type { Read } from "@/render/heartTint";

// The animated heart (Heart tab, lessons). Read-only: nothing here changes the patient.
const props = withDefaults(defineProps<{ height?: string; minHeight?: string; lang?: HeartLang; highlight?: Highlight }>(), {
  minHeight: "360px",
  lang: "en",
});
const tr = (text: string) => heartText(text, props.lang);

const { watch: watchProps, watchSlow, slowValues, modelState, modelReady, isRunning, refreshState } = useExplain();
const { addRenderer, removeRenderer } = useRealtimeBus();

const el = ref<HTMLDivElement | null>(null);
const ecgEl = ref<HTMLDivElement | null>(null);
let renderer: HeartRenderer | null = null;
let ecg: HeartEcgRenderer | null = null;
let ro: ResizeObserver | null = null;

const models = computed<any>(() => (modelState.value as any)?.models ?? null);
// After a build the app still holds the state and read-outs of the patient before it: nothing is drawn
// until a state has come in since.
const settled = ref(false);
const message = computed(() => {
  if (!modelReady.value || !settled.value) return "Loading the patient";
  return heartViewSupport(models.value);
});

const build = computed(() => buildOf(models.value));
// 375px: the bars and buttons above, and the ECG, legend and flows below, so all stay in sight; in
// Fallot the flows take a second row
const height = computed(() => props.height ?? `min(58vh, calc(100vh - ${build.value.anatomy === "tof" ? 430 : 375}px))`);

// ---- read-outs ------------------------------------------------------------------------------
const show = useLayoutStore().heartReadouts;
const GROUPS = [
  { key: "pressures", label: "Pressures", hint: "mmHg. Ventricles: systolic/end-diastolic. Arteries: systolic/diastolic (mean). Atria: (mean)" },
  { key: "saturations", label: "Saturations", hint: "O2 saturation, %" },
  { key: "flows", label: "Flows", hint: "Outputs of the last beat; shunts averaged over the last 5 seconds" },
  { key: "ecg", label: "ECG", hint: "ECG with the phase of the left ventricle, in HLHS of the right" },
] as const;
const flows = shallowRef<FlowItem[]>([]);
let lastRead: Read | null = null;
function updateReadouts(read: Read | null = lastRead) {
  lastRead = read;
  if (!renderer || !read) return;
  const values = measured(read, renderer.meter);
  renderer.setText({ labels: labelsOf(values, renderer.meter.edp, build.value.anatomy), pressures: show.pressures, saturations: show.saturations });
  flows.value = flowList(values, renderer.meter, Number((modelState.value as any)?.weight), build.value.anatomy);
}
watch(show, () => updateReadouts());
watch(() => props.highlight, (h) => renderer?.setHighlight(h ?? null));

let annulus = 0; // of the patient as loaded, without later scaling
let previous: unknown = null; // the last slow payload of the patient before this one
let visible = false;
let watching = false;

const fromState: Read = (path) => {
  const [m, ...rest] = path.split(".");
  const v = rest.reduce((o: any, k) => o?.[k], models.value?.[m]);
  return typeof v === "number" ? v : NaN;
};

// Watch only once the view has been opened, and again after every build (which clears the watchlists).
function watchHeart() {
  if (!visible || watching || !settled.value || message.value) return;
  watching = true;
  watchProps([...new Set([...FAST_PATHS, ...ECG_PATHS])].filter((p) => models.value[p.split(".")[0]])); // hlhs has no septum model
  watchSlow(SLOW_PATHS);
}
function newPatient() {
  previous = slowValues.value;
  settled.value = false;
  watching = false;
  renderer?.reset();
  ecg?.reset();
  lastRead = null;
  flows.value = [];
}
watch(modelReady, newPatient);
watch(modelState, () => {
  if (!modelReady.value || !renderer) return;
  const first = !settled.value;
  settled.value = true;
  if (message.value) return;
  if (first) annulus = annulusOf(models.value) / scalingOf(fromState);
  renderer.setAnnulus(annulus * scalingOf(fromState));
  renderer.setBuild(build.value);
  if (ecg) ecg.rvOnly = build.value.anatomy === "hlhs";
  renderer.setSlow(fromState, first);
  if (first || !isRunning.value) {
    renderer.setState(fromState);
    updateReadouts(fromState);
  }
  watchHeart();
});
watch(slowValues, (arr: any) => {
  const row = Array.isArray(arr) && arr !== previous ? arr[arr.length - 1] : null;
  if (!row || !settled.value || message.value || !(SLOW_PATHS[0] in row)) return;
  const read: Read = (p) => (typeof row[p] === "number" ? row[p] : NaN);
  renderer?.setAnnulus(annulus * scalingOf(read));
  renderer?.setSlow(read);
  updateReadouts(read);
});

onMounted(() => {
  renderer = new HeartRenderer(el.value!);
  renderer.setHighlight(props.highlight ?? null);
  ecg = new HeartEcgRenderer(ecgEl.value!);
  addRenderer(renderer);
  addRenderer(ecg);
  // zero width while the view is hidden
  ro = new ResizeObserver(() => {
    visible = visible || (el.value?.clientWidth ?? 0) > 0;
    watchHeart();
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
  if (ecg) {
    removeRenderer(ecg);
    ecg.dispose();
  }
  renderer = null;
  ecg = null;
});
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex items-center gap-1.5 flex-wrap" role="group" :aria-label="tr('Read-outs')">
      <ToggleButton
        v-for="g in GROUPS"
        :key="g.key"
        v-model="show[g.key]"
        v-tooltip.top="tr(g.hint)"
        :on-label="tr(g.label)"
        :off-label="tr(g.label)"
        :disabled="!!message"
        size="small"
      />
    </div>
    <div class="relative w-full" :style="{ height, minHeight: props.minHeight }">
      <div ref="el" class="absolute inset-0" role="img" :aria-label="tr('Animated heart')"></div>
      <p v-if="message" class="absolute inset-0 flex items-center justify-center text-sm opacity-70">{{ tr(message) }}</p>
      <slot />
    </div>
    <div v-show="show.ecg && !message">
      <div ref="ecgEl" class="w-full h-12" role="img" :aria-label="tr('ECG with the phase of the heart')"></div>
      <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs list-none p-0 mt-1 mb-0" :aria-label="tr('Phases of the heart cycle')">
        <li v-for="(name, phase) in PHASE_NAME" :key="phase" class="flex items-center gap-1.5">
          <span class="inline-block w-2.5 h-2.5" :style="{ background: PHASE_COLOUR[phase] }" aria-hidden="true"></span>
          <span class="opacity-70">{{ tr(name) }}</span>
        </li>
      </ul>
    </div>
    <dl v-if="show.flows && flows.length" class="flex flex-wrap gap-x-5 gap-y-1 text-sm m-0">
      <div v-for="f in flows" :key="f.label">
        <dt class="text-xs opacity-70">{{ tr(f.label) }}</dt>
        <dd class="m-0 font-semibold tabular-nums">{{ f.value }}</dd>
        <dd v-if="f.note" class="m-0 text-xs opacity-70 tabular-nums">{{ f.note }}</dd>
      </div>
    </dl>
  </div>
</template>
