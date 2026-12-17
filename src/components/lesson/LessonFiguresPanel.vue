<script setup lang="ts">
import { imageUrl } from "@/lessons/index";
import { t, UI, type Lang } from "@/lessons/i18n";
import type { Lesson } from "@/lessons/types";

// The lesson's Anatomy tab: reference drawings with their numbered legend, and
// at the bottom the credit their licence asks for, once per source. Images are
// shown unchanged (CC BY-NC-ND); a click opens the full-size file in a new tab.
const props = defineProps<{ lesson: Lesson; lang: Lang }>();

const figures = (props.lesson.figures ?? []).map((f) => ({ ...f, url: imageUrl(props.lesson.id, f.file) }));
// one citation per source, at the bottom (figures from the same source share their credit text)
const credits = [...new Map(figures.filter((f) => f.credit).map((f) => [JSON.stringify(f.credit!.text), f.credit!])).values()];
</script>

<template>
  <div class="flex flex-col gap-6 pr-1">
    <figure v-for="f in figures" :key="f.file" class="flex flex-col gap-2">
      <h3 class="text-base font-semibold leading-tight">{{ t(f.title, lang) }}</h3>
      <a v-if="f.url" :href="f.url" target="_blank" rel="noopener" :title="t(UI.enlarge, lang)">
        <img :src="f.url" :alt="t(f.title, lang)" class="w-full rounded bg-white" />
      </a>
      <ol v-if="f.legend?.length" class="text-sm leading-snug flex flex-col gap-0.5">
        <li v-for="l in f.legend" :key="l.nr" class="flex gap-2">
          <span class="w-4 text-right font-semibold opacity-70">{{ l.nr }}</span>
          <span>{{ t(l.text, lang) }}</span>
        </li>
      </ol>
    </figure>
    <!-- the source's own citation text, verbatim, then its links -->
    <p v-for="(c, i) in credits" :key="i" class="text-xs opacity-60 leading-snug border-t border-surface-700 pt-3">
      {{ t(c.text, lang) }}
      <span class="whitespace-nowrap">
        <a v-if="c.url" :href="c.url" target="_blank" rel="noopener" class="underline">{{
          c.url.replace(/^https?:\/\//, "")
        }}</a>
        <template v-if="c.url && c.licenceUrl"> · </template>
        <a v-if="c.licenceUrl" :href="c.licenceUrl" target="_blank" rel="noopener" class="underline">{{
          c.licence ?? c.licenceUrl
        }}</a>
      </span>
    </p>
  </div>
</template>
