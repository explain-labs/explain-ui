<script setup lang="ts">
import { computed, inject, ref } from "vue";
import Diagram from "@/components/host/Diagram.vue";
import HeartView from "@/components/host/HeartView.vue";
import DiagramLegend from "@/components/lesson/DiagramLegend.vue";
import { LessonKey } from "@/composables/useLesson";
import { diagramNames } from "@/lessons/diagramLabels";
import type { CentreTab } from "@/lessons/types";

// The picture in the centre of a lesson: the animated heart or the circulation diagram, with the parts the
// step points at and a legend.
defineProps<{ kind: CentreTab; tabs?: boolean }>(); // tabs: it stands under a tab bar
const { lang, diagramHighlight } = inject(LessonKey)!;

// full names for the abbreviations: a hover/tap tooltip on the diagram, and a list in the legend of those on
// screen (labels that are already words, like UPPER BODY, left out)
const names = computed(() => diagramNames(lang.value));
const shown = ref<{ name: string; label: string }[]>([]);
const abbreviations = computed(() => {
  const seen = new Set<string>();
  const out: { abbr: string; name: string }[] = [];
  for (const c of shown.value) {
    const abbr = c.label.replace(/\s+/g, " ").trim();
    const name = names.value[c.name];
    if (!abbr || !name || abbr.toLowerCase() === name.toLowerCase() || seen.has(abbr)) continue;
    seen.add(abbr);
    out.push({ abbr, name });
  }
  return out.sort((a, b) => a.abbr.localeCompare(b.abbr));
});
const HEART = { LA: "LA", RA: "RA", LV: "LV", RV: "RV", Ao: "AA", PA: "PA", SVC: "SVC", IVC: "IVCI" };
const heartAbbreviations = computed(() => Object.entries(HEART).map(([abbr, key]) => ({ abbr, name: names.value[key] })));
</script>

<template>
  <HeartView
    v-if="kind === 'heart'"
    :height="tabs ? 'calc(100vh - 24rem)' : 'calc(100vh - 21rem)'"
    min-height="360px"
    :lang="lang"
    :highlight="diagramHighlight"
  >
    <DiagramLegend heart :abbreviations="heartAbbreviations" />
  </HeartView>
  <div v-else class="relative">
    <Diagram
      :toolbar="false"
      :height="tabs ? 'calc(100vh - 10rem)' : 'calc(100vh - 7rem)'"
      min-height="420px"
      :highlight="diagramHighlight"
      :names="names"
      @compartments="shown = $event"
    />
    <DiagramLegend :abbreviations="abbreviations" />
  </div>
</template>
