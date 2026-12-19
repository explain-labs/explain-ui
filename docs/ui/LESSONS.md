# Lessons

A lesson is a guided, step-by-step page at **`/lesson/<id>`**, built for the [nicupicu.nl](https://nicupicu.nl) modules on congenital heart lesions. Each step shows text (and optionally an image) beside the live model. The model is shown as a diagram without an edit toolbar, a trimmed bedside monitor and a chosen set of numerics. There are also intervention controls, such as opening and closing the ductus arteriosus or foramen ovale. Lesson text is bilingual (NL/EN) with a toggle in the header.

Lessons are **files in this repo**, bundled with the app. The working example is `src/lessons/tof/` (severe tetralogy of Fallot on the `tof_severe` scenario: 72 h, 3.5 kg, duct open on PGE1). It was offline from 2026-10-20 until `tof_severe` was rebuilt on 2026-10-30; `OFFLINE` in `src/lessons/index.ts` lists lessons whose scenario is archived.

## What lives here

| File | Role |
|---|---|
| `src/lessons/<id>/lesson.ts` | The lesson definition: `export default defineLesson({...})` |
| `src/lessons/<id>/steps/<step>.<nl\|en>.md` | Step text, one markdown file per step per language. A line `[[action:<id>]]` (or `[[action:a,b]]`) puts those action buttons at that point in the text; actions without a marker stay in the row under it. A line `[[reveal]]` hides the rest of the text behind a **Continue** button (put it after a question, so learners think before they read on); opened points are remembered per step until a page reload |
| `src/lessons/actionMarkers.ts` | `splitActionMarkers`: cuts step markdown at those marker lines (tested in `actionMarkers.test.ts`) |
| `src/components/lesson/LessonActionButton.vue` | One action button, with its progress fill (timed actions, moving controls) |
| `src/lessons/<id>/img/*` | Images, used as a step `image` or from markdown as `![alt](img/file.svg)` |
| `src/lessons/types.ts` | Schema: `Lesson`, `LessonStep`, `LessonAction`, `LessonNumeric`, `Op` |
| `src/lessons/interventions.ts` | Intervention registry (`INTERVENTIONS`): the controls lessons can offer. Kinds: `toggle`, `slider`, `button`, `updown` (a −/+ pair without a value; each press applies its `down`/`up` ops), and `relslider` (a slider centred on "now": it shows only the change, ÷span to ×span on a log scale, sets the ModelScaler `group` to base × change, and re-centres on every rebuild and lesson action button; `invert` for a quantity that is the inverse of its lever) |
| `src/lessons/index.ts` | Registry: `getLesson`, `hasLesson`, `listLessons`, `loadStepMarkdown`, `imageUrl` (Vite globs) |
| `src/lessons/i18n.ts` | `Lang`, `L10n`, `t()`, `useLessonLang()` (persisted in localStorage), UI strings |
| `src/composables/useLesson.ts` | Runtime: load, step navigation, `applyOps`, control state |
| `src/pages/LessonPage.vue` | The page layout |
| `src/components/lesson/LessonStepPanel.vue` | Step title, markdown, image, action buttons, prev/next |
| `src/components/lesson/LessonControls.vue` | Renders the lesson's interventions |
| `src/components/lesson/LessonFiguresPanel.vue` | The **Anatomy** tab: the lesson's `figures`, each with its numbered legend; the credits at the bottom, once per source |
| `src/utils/markdown.ts` | Shared markdown-it setup (`html:false`, external links in a new tab, lesson image paths) |

## Adding a lesson

1. Create `src/lessons/<id>/lesson.ts`. The `id` must equal the folder name. For a nicupicu lesson it must also equal the lesson account id.
2. Write `steps/<step-id>.nl.md` and `.en.md` for each step. A missing language falls back to the other.
3. Open `/lesson/<id>` in `npm run dev`. It is picked up automatically: the non-lesson MainPage header gets a **Lessons** menu, and a lesson account with this id lands on the page.

```ts
import { defineLesson } from "@/lessons/types";

export default defineLesson({
  id: "tof",
  title: { nl: "Tetralogie van Fallot", en: "Tetralogy of Fallot" },
  scenario: "tof_severe",                 // file stem in model_definitions/
  controls: ["ductus", "foramen_ovale", "rvot"],  // ids from interventions.ts
  monitorLanes: ["ecg", "spo2_pre", "spo2_post", "abp"],
  numerics: [{ key: "vitals", title: "Vitals", parameters: [
    { label: "SpO₂ pre", props: ["Monitor.sao2_pre"], unit: "%" },
  ]}],
  steps: [
    { id: "duct-dependent", title: { nl: "…", en: "…" },
      highlight: ["Monitor.sao2_pre"],     // numeric cards to ring
      controls: ["ductus"],                // interventions to spotlight
      actions: [{ id: "close", label: { nl: "Sluit de ductus", en: "Close the duct" },
                  ops: [{ kind: "control", id: "ductus", state: "off" }] }] },
  ],
});
```

### `Lesson`

| Field | Meaning |
|---|---|
| `id`, `title`, `subtitle?` | Identity and header text (`L10n`: a string, or `{ nl, en }`) |
| `scenario` | Bundled scenario to start from. A lesson account's `stateId` (curated cloud state) overrides it; the account's `scenario` field does **not** |
| `lang?` | Language the page opens in when the reader has not chosen one (default `nl`; paper companions `en`) |
| `autoRun?` | Start the realtime loop once the model is built (default `true`) |
| `runOnAction?` | Start the loop when an op is applied while paused (default `true`) |
| `controls` | Intervention ids, in display order. A control whose `requires` models are missing from the scenario is hidden |
| `interventions?` | The lesson's own interventions (same shapes as `interventions.ts`), looked up before the shared registry, e.g. a bolus sized for this lesson's patient. A slider may set `invert` (display = factor / raw) |
| `controlsToolbar?` | `{ fastForward?: minutes, restart?: boolean }`: a button bar at the top of the Interventions tab. Restart = the `reenter` op with `withStart`: the current step's `onEnter` (a fresh patient), then its `restartWith` action (the shock button), labelled "Restart the case (with the shock)"; without `restartWith` it is a plain "Start this case again". Hidden on steps without `onEnter` |
| `ventilatorStopsBreathing?` | While the ventilator runs with a tube (`Ventilator.is_enabled`, `interface` "ett") the lesson switches spontaneous breathing off (a sedated, intubated child) and back on when that ends, however the ventilator was started. Non-invasive CPAP keeps the child breathing. Used by `neonatal-shock` |
| `numerics` | Groups of numeric cards: `{ key, title, collapsed?, parameters: [{ label, props, unit?, factor?, rounding?, weight_based? }] }`. These are the same display rules as `configuration.monitors` (see [Numerics](./Numerics.md)) |
| `monitorLanes?` | Bedside-monitor lanes (`ecg`, `spo2_pre`, `spo2_post`, `abp`, `resp`, `co2`). Default is the first four |
| `monitorRanges?` | Fixed y-scales per lane instead of autoscaling, `{ abp: { range: [20, 100], grid: [40, 60, 80] } }`: faint reference lines with labels at the `grid` values. With autoscaling a narrow pulse pressure looked as tall as a normal one |
| `figures?` | Reference drawings on an **Anatomy** tab beside Lesson / Interventions (shown only when set): `[{ file, title, legend?: [{ nr, text }], credit?: { text, url?, licence?, licenceUrl? } }]`. `file` is in `img/`; a click opens it full size. Put the source's own citation text in `credit.text`, word for word; figures with the same `credit.text` share one citation at the bottom of the tab. Third-party drawings stay unchanged when their licence says so: the ToF drawings come from [chd-diagrams.com](http://www.chd-diagrams.com) (New Media Center, University of Basel) under CC BY-NC-ND 4.0, so they are the site's own PNGs, with the logo kept, used non-commercially, no cropping or relabelling |
| `layout?` | Page layout beyond the default; see [Layout](#layout) |
| `steps` | The step sequence |

### `LessonStep`

| Field | Meaning |
|---|---|
| `id` | Also the markdown file stem |
| `title` | Step title (and the tooltip on the header step dot) |
| `image?` | `{ file, caption? }`: a file in `img/`, shown under the text |
| `actions?` | Buttons: `{ id, label, icon?, severity?, ops, duration? }`. With `duration` (model seconds, e.g. a bleed over 120 s) the button fills as a progress bar from the click until that much model time has passed; fast-forward jumps it, pause freezes it, a rebuild clears it |
| `highlight?` | Numeric paths (a card's first `props` entry) to ring amber on this step |
| `diagramHighlight?` | Diagram component/connector names (e.g. `DA`, `FO`, `VSD`, `RV_AA`) to point at with a pulsing amber outline and caption. Names missing from the scenario are skipped |
| `diagramLabels?` | Caption per highlighted name, overriding the shared names in `src/lessons/diagramLabels.ts`. `""` highlights without a caption |
| `monitorHighlight?` | Monitor lanes (`LaneId`) to frame in amber |
| `source?` | Folder the step's markdown/images come from (default: the lesson's own). The shared intro uses `"_shared"` |
| `controls?` | Intervention ids to spotlight. All controls stay usable on every step |
| `restartWith?` | Id of the step action the Interventions toolbar's restart runs after the fresh patient (the case's shock button) |
| `onEnter?` | Ops applied when the learner arrives on the step (and on the first load if the page opens on it) |
| `centreTab?` | Switch the centre column to this tab (`"diagram"` / `"heart"` / `"sle6000"`) on arrival. It is ignored if the lesson's `layout.centre` doesn't list it |
| `draft?` | Shown only in dev builds, with a "draft" tag |

### Layout

By default the centre column is the diagram and the left column has the Lesson and Interventions tabs. The Interventions tab is hidden when `controls` is empty. `layout` adds to this:

| Field | Effect |
|---|---|
| `centre?: ("diagram" \| "heart" \| "sle6000")[]` | What the centre column shows; default `["diagram"]`. With more than one entry it becomes tabs, in this order, and the first is shown on load. `"heart"` is the animated heart (`HeartView.vue`) in the lesson's language; `diagramHighlight` then points at the parts that `src/render/heartMarks.ts` knows. `"sle6000"` is the SLE6000 replica (`Sle6000Screen.vue`). It needs a scenario whose `Ventilator` is `model_type: "Sle6000"`, and its waveform layout is the one remembered per browser, shared with the simulator |
| `tasks?: { categories?, ids? }` | Adds a **Patient** tab on the left with the Common tasks panel (`CommonTasksPanel.vue`). The panel is narrowed to these `TaskCategory`s and/or task ids from `src/services/commonTasks.ts`, with its sections open. Task labels are English only |

The SLE6000 lesson (`src/lessons/sle6000/`) uses both. The Fallot and shock lessons show the heart (it does not draw the ECMO circuit).

### Ops

Actions, `onEnter` and button interventions are lists of ops, applied in order:

| Op | Effect |
|---|---|
| `{ kind: "set", path, value, it?, at? }` | `setProp(path, value, it=1, at=0)`: numbers tween over `it` s of model time, booleans/strings swap |
| `{ kind: "call", fn, args?, at? }` | `call(fn, args, at)`, e.g. `fn: "Drugs.set_infusion", args: ["pge1", 0.05]` |
| `{ kind: "scale", group, factor }` | `scale(group, factor)` for each group: an absolute ModelScaler factor (1 = baseline). This is the lever of Common tasks' scale tasks, e.g. `["left_lung_elastances", "right_lung_elastances"]` for lung compliance (elastance ×2 = compliance ÷2). With `relative: true` the factor multiplies the group's current one (read back from the model), e.g. "increase contractility ×2" on top of a shock |
| `{ kind: "control", id, state }` | Drive an intervention: `"on"`/`"off"` for toggles, a raw number for sliders |
| `{ kind: "calculate", seconds }` | Fast-forward model time synchronously. The op list waits until the worker reports the calculation done (3 min timeout); meanwhile, and during a `loadScenario`, the step header shows "Computing…", the clicked button a spinner, and all action buttons are disabled |
| `{ kind: "run" }` / `{ kind: "pause" }` | Start/stop the realtime loop |
| `{ kind: "restart" }` | Rebuild the starting state and return to step 1 |
| `{ kind: "reenter", withStart? }` | Re-apply the current step's `onEnter` (a fresh patient for the case on screen); with `withStart`, then run the step's `restartWith` action |
| `{ kind: "loadScenario", scenario, fresh? }` | Load another bundled scenario; the rest of the op list waits for the rebuild. `fresh: true` rebuilds even when that scenario is already loaded (a clean patient per case, as in `neonatal-shock`) |
| `{ kind: "experiment", id }` | Run a paper companion's experiment (see below) |

## Paper companions (`kind: "paper"`, `/paper/<id>`)

A paper companion is a lesson that explains a published paper and lets the reader **run its
validation experiments**. It is served at **`/paper/<id>`** and is **public** (no login): the engine
runs in the browser from static scenario files and the page uses no account-scoped API. There is no
companion at the moment (the cardiovascular paper's, `p1`, was removed on 2026-10-27).

What a companion adds to a lesson:

| Field | Meaning |
|---|---|
| `kind: "paper"` | Registers the lesson as a companion. `/lesson/<id>` redirects to `/paper/<id>`; MainPage lists it under "Paper companions" |
| `experiments` | The paper's experiments file, imported from the engine: `import experiments from "@explain/papers/<id>/experiments.json"` |
| `references` | `{ id, text, url? }[]`, shown collapsible under the step text and cited as `[n]` in the markdown (a companion can build it from `experiments.references`) |
| `layout.reading` | A wider text column |
| step `experiment` | An experiment id: the step shows a `ComparisonTable` (literature · paper · this run) with a **Run** button |
| step `chart` | `{ paths, title?, yMin?, yMax?, fill?, windowS? }`: a fixed-series `LessonChart` under the monitor (e.g. the ductal velocity with a Doppler-like fill) |

Two new ops: `{ kind: "loadScenario", scenario }` switches scenario mid-lesson (the op list waits for
the rebuild), and `{ kind: "experiment", id }` runs an experiment. A run (`useLesson.runExperiment`)
**reloads the experiment's scenario** for a clean baseline, applies its `set`/`scale`/`call` ops,
settles offline with `calculate` (the page waits for a state request queued behind it, which the
worker answers only when the calculation is done), then registers the sampled paths on the slow
watchlist, starts the loop and averages `window_s` one-second rows while the reader watches the model
run. The measures are evaluated with the engine's `papers/evaluate.js` (`evaluate`, `samplePaths`,
`fmt`, `withinTolerance`; typed in `src/types/explain-papers.d.ts`). Results live in `runs` keyed by
experiment id and survive step navigation; `restart` abandons a running experiment.


`src/lessons/_shared/intro.ts` exports `introSteps()`: three "how to read Explain" steps. Their markdown is in `_shared/steps/`. A lesson prepends them with `steps: [...introSteps(), …]`.

| Step | Covers | Points at |
|---|---|---|
| `read-heart` | Colour = O₂ content (mixed blood still looks blue), chambers and valves move with the beat, streaks = flow | LA, RA, LV, RV |
| `read-shunts` | What a shunt is and its direction | DA, FO, VSD |
| `read-monitor` | ECG, pre- vs post-ductal SpO₂ (AA vs AD), post-ductal ABP, and the flow-card sign convention | SpO₂ pre/post lanes and the DA/FO flow cards |

These steps describe the heart, so use them in a lesson whose centre shows it.

`LessonPicture.vue` shows the heart or the diagram and overlays `DiagramLegend.vue` on it (on the heart it starts closed, because the heart fills that corner). It is collapsible, remembers its state per browser, and its colour bar samples the renderer's own ramp. Under an **Abbreviations** toggle (closed by default, also remembered) it lists the abbreviations on screen (AA, AAR, PV, RUB …) with their full names; hovering a disc, or tapping it on a touch screen, shows the same name in a tooltip ("AAR · Aortic arch"). Both read `src/lessons/diagramLabels.ts`, so a new abbreviated compartment in a lesson scenario needs an entry there (`diagramLabels.test.ts` checks the lesson scenarios). Labels that are already words (UPPER BODY) are left out.

## Adding an intervention

Add one entry to `INTERVENTIONS` in `src/lessons/interventions.ts`, then name its id in a lesson's `controls` (or drive it from an action with a `control` op).

| Kind | Fields | UI |
|---|---|---|
| `toggle` | `read` (`Model.prop`), `on`/`off`: `{ label, value, it? }` | Two-option switch. `value: "baseline"` = the value the scenario was built with |
| `slider` | `read`, `min`/`max`/`step` (display units), `unit?`, `factor?` or `percentOf?`, `rounding?`, `it?`, `toOps?` | Slider (applied on release) plus a number field (applied on Enter/blur). The default applies a `set` on `read`; `toOps(raw)` replaces it (e.g. for a drug infusion `call`) |
| `button` | `ops`, `icon?` | One-shot button |

All kinds take `label`, `help?` (a line under the control) and `requires?` (model names that must exist).

Slider details:
- **Display units:** display = raw × `factor`. With `percentOf: "Model.maxProp"`, display = raw / max × 100 instead.
- **Tween duration:** `it` is the duration of a **full-range** move. A smaller move tweens proportionally faster, with a minimum of 1 s.
- **Control ops:** a `control` op with `"off"` moves the slider to its minimum, and `"on"` moves it to the scenario's baseline value.
- **The current interventions:**
  - `ductus` (slider) shows `Pda.diameter_relative` as a percentage of the maximum duct diameter. Fully closing from 100% (the `tof_severe` baseline) takes 50 s.
  - `foramen_ovale` (slider) shows `Shunts.diameter_fo` as a percentage of `Shunts.diameter_fo_max`, which is 10 mm. A `control` op with a number sets the raw diameter in mm (the ToF lesson's "make it large" uses 6).
  - `rvot` (toggle) is the RVOT balloon dilatation of the ToF scenarios: their RVOT is an orifice on `RV_PA` whose `r_k` is the Bernoulli coefficient of an effective diameter (`orifice_b` from the engine's `helpers/Orifice.js`, Cd 0.7). "Dilated" tweens `RV_PA.r_k` to the 4.5 mm value over 10 s, "Narrow" back to the scenario's own.

A toggle shows whichever of its two values the current value is nearer to. While a control is moving, it shows a "closing…/opening…" label until the tween arrives; a slider also shows "current → target". A step action button that drives the control fills up as a progress bar and shows the percentage. Only the button whose direction matches fills: an `"off"` op fills while closing, any other while opening. Progress is how far the value has moved from its start toward the target; tweens are linear in model time. It updates at the slow-stream rate (~1 Hz), and a paused model holds it where it is.

Lessons open in Dutch (`DEFAULT_LANG` in `i18n.ts`). A learner's NL/EN choice is remembered per browser.

Check engine paths against the scenario first (Model editor, or `modelState` from `useExplain()`). Candidates noted for the ToF lesson:
- **PGE1:** `call Drugs.set_infusion ["pge1", rate]`.
- **FiO₂:** `Gas.fio2`.
- **Knee-chest (SVR up):** `Circulation.svr_factor_art`.
- **Tet spell:** in the ToF scenarios the RVOT is an orifice, so tween `RV_PA.r_k_factor_ps` up (×3–5) over about 20 s. See [`chd_duct_fo_dependent.md`](../../explain-engine/docs/chd_duct_fo_dependent.md).

## Gotchas

- **Changes need a running model.** `setProp`/`call` only queue work on the engine's TaskScheduler, which runs inside the step loop. The lesson therefore auto-runs, and applying an op while paused starts the loop (`runOnAction`).
- **Going back doesn't undo.** Step navigation doesn't restore the model. If a step needs a known state, put explicit ops in its `onEnter` (e.g. `{ kind: "control", id: "ductus", state: "on" }`), or use a `restart` action.
- **A duct closed to exactly 0 can't be reopened by PGE1.** At `diameter_relative === 0` the Pda takes its closed-duct shortcut, and the drug factor multiplies the diameter. Reopening with a `set`/toggle works. A future PGE1 lesson should close to a small value (e.g. 0.05) instead. See [`Pda.md`](../../explain-engine/docs/Pda.md).
- **A long duct closure in `tof_severe` doesn't cause failure in the model.** Since coronary regulation (engine #129), coronary flow rises and the circulation holds: at 20 min closed, MAP 61, SaO2 40 %, lactate 5.7, pH 7.30, and reopening recovers fully. Before that, Mob weakened the heart after about a minute (MAP about 26). The lesson text says the failure isn't shown; the model has no acidotic depression of the heart, which is recorded as an open item in `docs/TermNeonateReference.md` in the engine.
- **Model time vs. real time.** Tweens run in model time. In realtime that is about wall-clock time, so keep durations short (a 30 s duct closure stands in for hours).
- **Readonly.** The lesson page has no save UI, and the server refuses writes for readonly lesson accounts anyway.

## Wiring

```
/api/auth/launch ─302→ / ─router.beforeEach─ auth.lesson.id has content? ─yes→ /lesson/<id>
                                                                         └─no──→ MainPage (loadLesson fallback)
LessonPage ── useLesson(lesson) ── provide(LessonKey)
   │            │ load(scenario) | loadFromObject(cloud state)
   │            │ modelReady → watchSlow(control paths) → onEnter → start()
   ├─ LessonStepPanel (inject)  markdown via loadStepMarkdown + renderMarkdown
   ├─ LessonPicture (HeartView | Diagram) · Monitor :lanes   (inside v-if="modelReady")
   ├─ NumericReadoutPanel :highlight=step.highlight
   └─ LessonControls (inject)   applyControl → setProp/call (+ start if paused)
```

The router guard also keeps a lesson account on its own lesson (`/lesson/other` redirects back) and sends unknown ids to `/`. `App.vue` keys `<router-view>` on the route name + id, so switching lessons remounts the page. A `?step=` change does not remount it.
