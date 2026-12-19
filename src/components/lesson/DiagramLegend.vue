<script setup lang="ts">
import { ref, watch } from "vue";
import { t, useLessonLang } from "@/lessons/i18n";
import { satRampCss } from "@/render/diagramConstants";

// Small collapsible key to the visual encoding of the diagram or the heart, overlaid on the
// picture's bottom-left corner. The colour bar samples the renderer's own
// saturation ramp, so it shows the same gamma curve (mixed blood stays blue).
const lang = useLessonLang();
// the diagram's abbreviations with their full names (only those on screen);
// hovering or tapping a disc shows the same name in a tooltip
const props = defineProps<{ abbreviations?: { abbr: string; name: string }[]; heart?: boolean }>();
const ramp = satRampCss();

// the heart fills its corner, so there the legend starts closed
const STORAGE_KEY = props.heart ? "explain.lesson.legend.heart" : "explain.lesson.legend";
function initialOpen(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? stored !== "closed" : !props.heart;
  } catch {
    return !props.heart;
  }
}
const open = ref(initialOpen());
// the abbreviation list starts closed: it is long, and the legend overlays the diagram
const ABBR_KEY = "explain.lesson.legend.abbr";
const abbrOpen = ref(readFlag(ABBR_KEY));
watch(abbrOpen, (v) => writeFlag(ABBR_KEY, v));
function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "open";
  } catch {
    return false;
  }
}
function writeFlag(key: string, v: boolean) {
  try {
    localStorage.setItem(key, v ? "open" : "closed");
  } catch {
    /* ignore */
  }
}
watch(open, (v) => {
  try {
    localStorage.setItem(STORAGE_KEY, v ? "open" : "closed");
  } catch {
    /* ignore */
  }
});

const L = {
  title: { nl: "Legenda", en: "Legend" },
  colour: { nl: "Zuurstofsaturatie", en: "Oxygen saturation" },
  low: { nl: "laag", en: "low" },
  high: { nl: "hoog", en: "high" },
  size: { nl: "Grootte = bloedvolume", en: "Size = blood volume" },
  dots: { nl: "Stipjes = stroomrichting en -hoeveelheid", en: "Dots = direction and amount of flow" },
  noDots: { nl: "Geen stipjes = geen stroming", en: "No dots = no flow" },
  sizeHeart: { nl: "Grootte van een holte = bloedvolume", en: "Size of a chamber = blood volume" },
  streaks: { nl: "Streepjes = stroomrichting; sneller = meer stroming", en: "Streaks = direction of flow; faster = more flow" },
  lines: { nl: "Lijnen = vaten, kleppen, shunts", en: "Lines = vessels, valves, shunts" },
  abbr: { nl: "Afkortingen", en: "Abbreviations" },
  abbrHint: { nl: "Of wijs een bolletje aan (tik op een tablet).", en: "Or point at a disc (tap on a tablet)." },
};
</script>

<template>
  <div
    class="absolute left-2 bottom-2 z-10 rounded border border-surface-700 bg-surface-900/85 backdrop-blur-sm text-xs shadow"
  >
    <button
      type="button"
      class="flex w-full items-center gap-1.5 px-2 py-1 opacity-80 hover:opacity-100"
      :aria-expanded="open"
      @click="open = !open"
    >
      <i class="pi pi-info-circle"></i>
      <span class="font-medium">{{ t(L.title, lang) }}</span>
      <i class="pi ml-auto text-[0.6rem]" :class="open ? 'pi-chevron-down' : 'pi-chevron-up'"></i>
    </button>
    <div v-if="open" class="flex flex-col gap-1.5 px-2 pb-2 w-56">
      <div class="flex flex-col gap-0.5">
        <span class="opacity-80">{{ t(L.colour, lang) }}</span>
        <div class="h-2.5 rounded-sm" :style="{ background: ramp }"></div>
        <div class="flex justify-between opacity-60 text-[10px]">
          <span>{{ t(L.low, lang) }}</span><span>{{ t(L.high, lang) }}</span>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <span class="flex items-end gap-0.5 w-6 justify-center">
          <span class="inline-block size-1.5 rounded-full bg-surface-300"></span>
          <span class="inline-block size-3 rounded-full bg-surface-300"></span>
        </span>
        <span class="opacity-80">{{ t(heart ? L.sizeHeart : L.size, lang) }}</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="flex items-center gap-0.5 w-6 justify-center">
          <span class="inline-block size-1 rounded-full bg-surface-200"></span>
          <span class="inline-block size-1 rounded-full bg-surface-200"></span>
          <i class="pi pi-angle-right text-[0.6rem] opacity-70"></i>
        </span>
        <span class="opacity-80">{{ t(heart ? L.streaks : L.dots, lang) }}</span>
      </div>
      <div v-if="!heart" class="flex items-center gap-2">
        <span class="w-6 flex justify-center"><span class="block h-0.5 w-5 bg-surface-500"></span></span>
        <span class="opacity-80">{{ t(L.lines, lang) }}</span>
      </div>
      <span v-if="!heart" class="opacity-50 text-[10px] pl-8">{{ t(L.noDots, lang) }}</span>
      <template v-if="abbreviations?.length">
        <button
          type="button"
          class="flex items-center gap-1.5 border-t border-surface-700 pt-1.5 opacity-80 hover:opacity-100"
          :aria-expanded="abbrOpen"
          @click="abbrOpen = !abbrOpen"
        >
          <span class="font-medium">{{ t(L.abbr, lang) }}</span>
          <i class="pi ml-auto text-[0.6rem]" :class="abbrOpen ? 'pi-chevron-down' : 'pi-chevron-up'"></i>
        </button>
        <template v-if="abbrOpen">
          <dl class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 max-h-56 overflow-y-auto pr-1">
            <template v-for="a in abbreviations" :key="a.abbr">
              <dt class="font-semibold opacity-90">{{ a.abbr }}</dt>
              <dd class="opacity-80">{{ a.name }}</dd>
            </template>
          </dl>
          <span v-if="!heart" class="opacity-50 text-[10px]">{{ t(L.abbrHint, lang) }}</span>
        </template>
      </template>
    </div>
  </div>
</template>
