import { defineStore } from "pinia";
import { reactive, ref } from "vue";

// Active tab of each MainPage column. Lives in a store (not local refs) so the
// interactive manual (useTour) can switch tabs before spotlighting something
// inside them, and can wait for the learner to switch one themselves.
export type LayoutColumn = "control" | "viz" | "monitor";

export const useLayoutStore = defineStore("layout", () => {
  // The app opens on the first tab of each strip: the nudges a user reaches for, beside the beating
  // heart. Every tour switches to the tab it needs, so none of them depends on what opens here.
  const controlTab = ref("tasks"); // tasks | editor | ecls | resuscitation | pregnancy | scaler | events
  const vizTab = ref("heart"); // heart | diagram | doppler | sle6000 | chart | loop | chat | builder | docs
  const monitorTab = ref("monitoring"); // monitoring | monitor

  // read-outs shown on the Heart tab; kept here because the page rebuilds its tabs for every patient
  const heartReadouts = reactive({ pressures: true, saturations: true, flows: true, ecg: true });

  const tabs = { control: controlTab, viz: vizTab, monitor: monitorTab };
  function setTab(column: LayoutColumn, value: string) {
    tabs[column].value = value;
  }
  function getTab(column: LayoutColumn): string {
    return tabs[column].value;
  }

  return { controlTab, vizTab, monitorTab, heartReadouts, setTab, getTab };
});
