# Host Components

`src/components/host/` holds the Vue 3 **host** components that bridge the two planes. Each one owns a DOM surface (a `<div>` mount), constructs a plain-TS [renderer adapter](./RenderLayer.md), and registers it with the singleton [RealtimeBus](../../explain-engine/docs/RealtimeBus.md) so the bus drives it at ~60 Hz on the **data plane**. The Vue layer itself only touches the **control plane**: it picks which signals to watch (`watchProps`/`watchSlow` via `useExplain`), reads slow ~1 Hz numerics, and pushes view settings into the adapter imperatively. Per-frame samples flow worker → bus → adapter and **never** through Vue reactivity.

## What lives here

| File | Responsibility |
|---|---|
| `RealtimeChart.vue` | Strip-chart host: pick up to two model.prop series; shared/split axes, lock-Y, fill, presets, CSV. Drives one or two `ChartRenderer`s |
| `LoopChart.vue` | X-Y loop host (PV loop): pick an x and a y series; presets, CSV. Drives one `LoopRenderer` |
| `Monitor.vue` | Bedside-monitor host: six fixed waveform lanes + slow-stream numerics. Drives a `MonitorRenderer` |
| `sle6000/Sle6000Screen.vue` | SLE6000 ventilator replica (center pane): the device's touchscreen, driving the engine's `Sle6000` model. Drives a `Sle6000Renderer` |
| `doppler/DopplerScreen.vue` | Echo Doppler screen (center pane) on the engine's read-only `Doppler` probe. Drives a `DopplerRenderer` |
| `HeartView.vue` | Animated cut-away heart (center pane, Heart tab) with read-outs. Drives a `HeartRenderer` and a `HeartEcgRenderer` |
| `Diagram.vue` | PixiJS circulation diagram + editor toolbar/inspector. Lazily mounts `DiagramRenderer`; bridges live edits to the engine |

Supporting: `src/composables/useChartParams.ts` (model/param catalog + presets) and `src/stores/diagram.ts` (publishes the live diagram renderer to the bot pipeline).

## The lifecycle pattern

Every host follows the same shape:

```ts
const { addRenderer, removeRenderer } = useRealtimeBus();
let adapter: SomeRenderer | null = null;

onMounted(() => {
  adapter = new SomeRenderer(el.value!, /* config */);
  addRenderer(adapter);          // bus replays the current registry to onRegistry
  watchProps([/* fast paths */]); // additive: ensure the signals are sampled
});

onBeforeUnmount(() => {
  if (adapter) { removeRenderer(adapter); adapter.dispose(); }
});
```

`addRenderer` immediately replays the cached `RT_MSG.CHANNELS` registry to the adapter's `onRegistry` (so a host mounted after the engine built still resolves its slot indices). Watch-list calls are **additive** — hosts never clear the shared fast watchlist, since other hosts (and the always-on ECG counters) live in it. `removeRenderer` + `dispose()` on unmount detach the adapter and free its canvas/WebGL surface.

## RealtimeChart.vue

Two `ChartRenderer` instances (`adapterTop`, `adapterBottom`); the bottom one carries `setColorOffset(1)` so a split B-series is blue. The user picks series A and B as `model` → `parameter` (`Select`s populated by `useChartParams`). View toggles: **Split** (A on top, B on a second stacked chart), **Shared Y** (both on one axis), **Fill**, **Auto Y / Lock Y**, and a rolling **window** select.

`applyView()` is the routing core: `watchProps(paths)` ensures the picks are sampled, then per view it calls `setSharedAxis` / `setVisible` on the right adapter(s) (split → one series each, single → both on top, bottom hidden with `setVisible([])`). A `watch([pathA, pathB, split, sharedAxis])` re-runs it and resets locked ranges back to autoscale.

- **Lock-Y:** `autoY=false` → `setAutoScaleY(false)` snapshots the live ranges; `refreshYAxes()` pulls `getYAxes()` into a reactive `yAxes` array of `{ role, key, label, color, min, max }`; inline `InputNumber`s call `setYRange(key,min,max)` per edit.
- **Presets:** `useChartParams("RealTimeCharts")`. Selecting a preset fills A/B from its first two `paths`; a preset may also ship `fill` and a fixed scale (`autoscale:false` + `yMin`/`yMax` → `applyFixedYRange` after `nextTick`). Save/delete via a name input.
- **CSV:** `onDownload` snapshots `adapterTop.getSeries()` (plus the bottom chart when split, merged on a shared time base) → `seriesToCsv` → `downloadText("realtime_chart.csv", …)`.

Default on mount: aortic pressure `AA.pres` on series A when present.

## LoopChart.vue

One `LoopRenderer`. The user picks an x and a y `model.prop`; `applyView()` does `watchProps([x, y])` then `adapter.setSignals(x, y)`. Window select drives `setWindow`. Presets (`useChartParams("LoopCharts")`) map `paths[0]→x`, `paths[1]→y`. `onDownload` → `adapter.getSeries()` → `loop_chart.csv`. Default on mount: `LV.vol` (x) vs `LV.pres` (y) — a pressure-volume loop.

## Monitor.vue

It builds a `MonitorRenderer` from a `LANES: MonitorLane[]` array and split fast vs. slow. `Monitor.vue` takes its lanes from the `LANE_DEFS` catalogue in `src/render/monitorLanes.ts`. Optional props, whose defaults reproduce the full monitor: `lanes?: LaneId[]` (a subset, in order; fixed for the component's lifetime), `height?`/`minHeight?`, `showWindowSelect?` and `highlight?: LaneId[]` (lanes framed in amber through `MonitorRenderer.setHighlight`). Each lane carries its `slow` paths, so the watchlists follow the chosen lanes.

- **Fast (waveforms):** `FAST_PATHS = LANES.map(l => l.signal)` → `watchProps(FAST_PATHS)`; the bus feeds these to `onFrame`, never through Vue.
- **Slow (numerics):** `SLOW_PATHS` → `watchSlow(...)`; a `latest` computed reads the newest `slowValues` snapshot and `watch(latest, n => adapter.setNumerics(n))` pushes it into the renderer's gutter. Safe at ~1 Hz.
- **Re-watch on rebuild:** `watch(modelReady, ...)` re-issues `watchProps`/`watchSlow` because each engine `build()` resets the `DataCollector` watchlist.

`Monitor.vue` lanes: ECG, SpO₂ pre/post, ABP (post-ductal AD, max/min with mean sub), Resp, CO₂; signals are the `Monitor.signals.*` purpose-built waveforms, numerics are `Monitor.*` slow values. It has a **sweep** window select → `setWindow`.

## HeartView.vue — the animated heart

The `heart` tab shows the heart in a frontal cut-away: chambers, valves and septum move with the live
model, blood streams through it, and the duct, foramen ovale and VSD appear at their own size. It is
read-only and needs nothing from the engine beyond the existing streams.

- **Signals.** `FAST_PATHS` and `SLOW_PATHS` in `heartSignals.ts`. They are watched once the tab has been
  opened, and again after each build (a build clears the watchlists). While paused the picture comes from
  `modelState`.
- **Read-outs.** Pressures, saturations, flows and ECG, each switched by a button; the choice is
  `heartReadouts` in the layout store, so it survives a change of patient. Pressures (mmHg) and outputs are the
  engine's `Monitor` values. Measured in the view itself: end-diastolic pressure (at the start of the
  beat), shunt flows (whole beats covering at least 5 s, with both directions when the smaller is over 5 % of the
  larger) and Qp:Qs (branch pulmonary flow / (flow into the aorta - duct)). Up to 20 kg in mL/kg/min, above in L/min. While ECMO runs its
  flow takes the place of Qp:Qs, which would leave out what the pump sends to the body.
- **Saturations.** The engine keeps `so2` fresh only in AA, PA, SVC, IVCI, RAIVCI and RASVC. LV, LA and RV
  follow from their O2 content against AA or PA.
- **Malformations.** `buildOf` reads the anatomy from the open connections, not from the scenario's name:
  - *Tetralogy of Fallot* (`RV_AA` open): the aorta overrides the septum, the RV wall is thick and the outflow tract
    is as narrow as the open area of `RV_PA`; with `RV_PA` closed it is pulmonary atresia. The flow list shows the
    three ways out: LV to aorta, RV to aorta, RV to PA.
  - *HLHS* (`LV_AA` and `RV_AA` both closed): atretic mitral and aortic valve, a thin ascending aorta that fills
    backwards with the coronary flow (`AA_COR`), and a small grey LV without numbers. The phases under the ECG
    follow the RV. The LV has a fixed size: the engine keeps a normal, stagnant volume in it.
  - *Pulmonary atresia, intact septum* (`RV_PA` closed, no `RV_AA`, no VSD), after chd-diagrams.com 077_1 and
    077_3: a thick-walled blind RV, the atretic valve as a plate across the end of a thin trunk, thin branches fed
    through the duct. The tricuspid ring is drawn at the patient's annulus against the mitral (full at TV/MV
    0.95, smaller below it), so the small-RV type has a small inflow; the purple left heart comes from the live
    saturations. Unlike Basel we keep the foramen, the only way out of the right atrium. The flow list shows
    LV output and the tricuspid regurgitation in place of an RV output.
  - *Pulmonary atresia, VSD and MAPCAs* (Fallot with `RV_PA` closed, plus `Mapca` collaterals), after
    chd-diagrams.com 079 and 080_2: tortuous collaterals off the descending aorta, behind the heart, out to each
    hilum, at their live lumen (an occluded one disappears). Where the atria, the aorta or the caval vein cover
    them, their course is traced dashed. With collaterals the central branches are drawn thin; with `PAAL` and
    `PAAR` switched off (collateral-only type) there is no trunk and no branches. The flow list adds the
    collateral flow, and Qp:Qs counts it as pulmonary, not systemic. The collaterals are read by the names
    `scripts/_make_pavsd.mjs` gives them (`MAPCA_R`/`MAPCA_L`, or `..1` lower and `..2` upper): one named
    otherwise is simulated but not drawn, because the heart's watch list is fixed.
- **Lessons.** `lang` (`en` default, `nl`; the Dutch is in `heartNames.ts`) and `highlight` (parts to point at, with
  captions). The default slot lies over the picture (the lesson's legend).
- **No heart view.** `heartViewSupport` returns the message for a model without four chambers.

Drawing: [RenderLayer](./RenderLayer.md#heartrenderer-canvas-heart). Tests: `heartGeometry.test.ts`,
`heartReadouts.test.ts`, `heartSignals.test.ts` (every watched path exists in every shipped scenario),
`heartStreams.test.ts`, `heartMarks.test.ts` (lesson pointers and Dutch texts).

## doppler/ — the echo Doppler screen

The `doppler` tab shows the velocities of the engine's [`Doppler`](../../explain-engine/docs/Doppler.md)
probe as a spectral trace. It is read-only: nothing on this screen changes the patient.

- **Who makes what.** The engine gives the velocity (fast stream, `Doppler.velocity.<site>`) and the
  measurements of each beat (slow stream, `Doppler.beat.*`). Filling, speckle and noise are drawn by
  [`dopplerSpectrum.ts`](./RenderLayer.md#dopplerrenderer-canvas-spectrum) and carry no physiology.
- **Sites.** `dopplerSites.ts` holds the nine sites with their orientation (duct left to right and
  inflow above the baseline, outflow below), usual mode and the results that fit. A dashed button is a
  site without flow in this patient. A new patient opens on
  the site the user chose, else the duct, else the first site with flow.
- **PW / CW.** PW aliases: its whole scale is limited to 400 cm/s (`PW_MAX_SPAN`, about a 5 MHz neonatal
  probe at 3 cm depth). CW doesn't alias. A site too fast for PW opens in CW.
- **Auto scale** fits the last beat and everything recorded (up to 10 s), as some sites vary with breathing.
- **Freeze** holds the picture and its read-outs, in time order. Site, scale, gain and filter still
  work on a frozen picture, because the renderer keeps the recording of every site. Unfreezing starts a
  new trace.
- **Calipers** (frozen): velocity + gradient, time, traced VTI; up to four, then the oldest goes.
  They read the scale, so an aliased velocity measures wrong, as on a real machine.
- **Model curve** draws the model's own velocity over the spectrum.
- **Watches** start when the tab is first opened, and again after every build.
- **New patient.** `MainPage` rebuilds its tabs on `modelReady`, before the new state is in. The screen asks for
  a state on mount and shows nothing of the old patient until it arrives.
- **Older saved patients** have no probe; the screen says so and asks to load the scenario again.

The noise setting is kept in `localStorage` (`explain.doppler.noise`). Tests: `dopplerSites.test.ts`,
`dopplerSpectrum.test.ts`.

## sle6000/ — the SLE6000 ventilator screen

An on-screen replica of the SLE6000 touchscreen (IFU V2.0 §21; see the engine's
[`Sle6000`](../../explain-engine/docs/Sle6000.md) doc). It sits in the center pane as the `sle6000` tab
and is the app's only ventilator UI.
- **Which scenarios.** Every scenario up to 30 kg uses an `Sle6000`.
- **Adults.** The adult scenarios keep the generic `Ventilator`. For them the tab shows "Patient
  outside the SLE6000 range (0.3–30 kg)" over the screen.
- **Modes.** The invasive conventional modes (phase 1) and the oscillatory modes HFOV and HFOV+CMV
  (phase 2). The generic `VentilatorPanel` and `VentilatorScope` were removed.

- **Frame.** `Sle6000Screen.vue` lays the device out on a fixed 1024 × 768 frame, CSS-scaled to the
  pane width. It has:
  - the information bar: mode button, messages, lock, pause, clock;
  - the button column: Additional Parameters and Manual Breath. In HFOV, Manual Breath becomes
    **Sigh** and an **Oscillation Pause** button (with its 60 s countdown) sits above Additional
    Parameters, as on the vendor HFOV screen. Layout opens the Layout panel and Utilities the
    Utilities panel; Alarms is disabled for now;
  - the mode name with its sub-labels (VTV, and Sigh in HFOV), lit when on;
  - the waveforms;
  - the monitored values;
  - the parameter row with +/− (stacked, + above −, in the row as on the device) and Confirm.
- **Settings table.** `sleUi.ts` imports the settings table from the engine
  (`@explain/device_models/sle6000_params`), so ranges, resolutions, per-mode rows and interlocks
  have one source. It adds the display parts:
  - decimals;
  - labels such as PIP MAX / VTV Target, ΔP Max / Vte Target in HFOV, and "O2 %" on the O2 tile (ward photo);
  - list texts (`formatParam`: I:E "1:2", HFO Activity);
  - the monitored-value groups per mode (`monGroups`: conventional, HFOV, HFOV+CMV; a `null` cell
    keeps the device's layout);
  - the slow paths.
- **`ParamTile.vue`.** One parameter control: an SVG 270° arc gauge, coloured by type (time blue,
  pressure orange, O2 green, sensitivity white). Its states are available, selected (white) and
  preview (black). A tap selects it. A hold emits `hold`: 2 s switches on an Off function (VTV, RR
  Backup, P Support, Sigh RR; the HFO VTV at the last measured Vte), and 2 s on O2 opens the O2
  menu (see OxyGenie below). `display` / `ends` show a list setting by name, and `tag` puts a
  text under the value at nearly its size (OxyGenie's "Auto" / "---", as "25 / Auto" on the device).
- **Tap vs hold** (`press.ts`, `usePress`), shared by the tiles, the monitored values (1 s) and
  the Lock button (1 s). The pointer is captured on press, and a hold is cancelled only when the
  pointer moves off the control (a bounds check on `pointermove`), not on `pointerleave`. In Safari,
  `pointerleave` cancelled every hold (the screen re-renders each second), so each hold became a tap.
- **`MonitoredValues.vue`.** The grouped value column, in a single (8) or double (16) layout. A
  1 s hold switches between them. Sized from a ward photo of the device: the group boxes share the
  column height by their number of rows, and values are 36 px (single) / 32 px (double) with 13 px
  captions.
- **`LayoutPanel.vue`** (IFU §21.1.8 to 21.1.9, pp 145–146; the vendor brochure's Loops screen).
  The Waveforms / Loops / Trends layouts, applied on Confirm and kept per viewer in `localStorage`.
  - **Waveforms:** up to two of pressure / flow / volume off, and Filled on or off
    (`Sle6000Renderer.setHidden` / `setFilled`).
  - **Loops:** one waveform on top, a primary loop (V/P default) on the left and a secondary loop
    (F/V default) on the right, each a `SleLoopRenderer`. The capture buttons follow the manual:
    - Save leads to Keep / Discard.
    - Keep leads to Save New / Hide / Discard.
    - Hide leads to Save New / Show / Delete.
    - The saved loop is drawn white over the active teal ones, with a date/time stamp, and is
      kept for the session.
  - Without breaths (HFOV) the loops show a rolling 1 s trail, broken at each oscillation.
  - **Trends** (IFU §21.1.9.2–21.1.9.4; the brochure's Trends capture): four display lines of up
    to two trends each (the first light blue, the second pale yellow on its own scale), with the
    capture's defaults PIP/PEEP, O2/MAP, Vte/Vmin and Resistance/Compliance, and an optional
    background grid. They are drawn by `SleTrendRenderer`.
    - **Controls column:** Zoom / Cursor / Scroll, plus the cursor or latest time and "Current
      Zoom". The shared +/− buttons act on the active control.
      - Zoom steps are 15, 30 min, 1 h (default), 2, 4, 6, 9, 12 and 24 h.
      - The cursor moves 1/60 of the window per press, and wraps to the next window.
      - Scroll moves half a window per press, and follows live data again at the end.
    - **History.** `sle6000/sleTrends.ts` keeps the session's 1 Hz slow-stream samples, up to 24 h
      of model time, in typed ring buffers. It is fed from `rts` (realtime) and `data_slow` (after
      a fast-forward), so fast-forwarding fills the trends with no gap.
    - **Time axis.** Model time, labelled from the first stored sample. SIQ is listed but not
      modelled.
- **`UtilitiesPanel.vue`** (IFU §18.3, p104). Only Sensors → SpO2 is modelled: SpO2 monitoring
  on/off, the OxyGenie target range (90–94, 91–95, 92–96, 94–98 %) and the averaging time (greyed at
  2–4 s while OxyGenie is on). Confirm sends the changed fields as one `sle_set_spo2`.
- **SpO2 and OxyGenie** (IFU ch. 19, pp 118–121; engine: [`Sle6000` OxyGenie](../../explain-engine/docs/Sle6000.md#oxygenie)).
  - With SpO2 monitoring on, `MonitoredValues` adds an SpO2 box at the bottom (`mon_spo2`; `---`
    without a signal). The value is cyan and right-aligned across the box, as on the device
    (`SLE_THEME.spo2`, sampled from a ward photo; a `MonValue` can carry its own `color`).
  - **Hold O2 2 s** (3 s on the device, pp 119, 128; shortened as it felt slow on screen). As on
    the device (and a capture of it), two buttons appear stacked above the O2 tile: **OxyGenie (target %)** over **O2 Boost (+inc% 2min)**.
    Press one, then Confirm. O2 Boost previews first ("O2 Boost in Standby", the tile renamed O2
    Boost with the red arc). OxyGenie switches it on, or off when it is on. OxyGenie is greyed
    without SpO2 monitoring, and O2 Boost while OxyGenie is on (p121). A running Boost stops on
    the hold instead.
  - **Status box** beside the O2 tile, where the +/− buttons and Confirm go (p120). It is drawn
    as on a ward photo of the device: about 1.5 tiles wide, solid green (#57a61b: the hue of the photo, darker than its overexposed #72dc20) with
    white "OxyGenie" / the state / the target range. The states are "Auto", "Waiting for Signal"
    (no valid SpO2; its colour is not documented, so it stays green), and a blue "Manual
    Override" with its 30 s countdown. It is hidden while a setting is being edited. The O2 tile shows
    the delivered O2 with "Auto", or "---" in the other two states.
  - **Manual override.** Tapping O2 in Auto and confirming is an ordinary `sle_apply({o2})`; the
    engine treats any `o2` it receives while OxyGenie is on as the override.
  - "O2 > N %" appears in the message bar while `oxy_high_o2_flag` is set (there is no alarm
    system yet).
  - **SpO2** (IFU §19.3, p120; a ward photo of the device): from top to bottom:
    - one waveform (pressure by default, picked in the tab);
    - the pleth: a second `Sle6000Renderer` on `Monitor.signals.sat_pre`, the patient monitor's
      preductal pulse, in the SpO2 cyan. SIQ is not modelled, and the y-axis shows the source's
      mmHg ticks, which the device doesn't;
    - two trend lines from a second `SleTrendRenderer`, over a fixed last hour labelled "-10 min"
      (`relative`):
      - **SpO2** (`Ventilator.mon_spo2`, the ventilator's sensor) on 70–100 % with the target
        range as a blue band and the alarm limits 1 % outside it in orange; "Target range: …" in
        the header. A lost signal leaves a gap.
      - **Set O2** on 20–100 % with, while OxyGenie is on, the reference O2 dashed and the
        O2 > N % level in orange; "Reference O2: …%" in the header.
    The extras come from `TrendView.decor` (per line: fixed range, band, horizontal marks, colour,
    right header text).
- **`ModePanel.vue`.** The Invasive / Non-invasive / Standby tabs, the mode buttons (CPAP to SIMV,
  HFOV, HFOV+CMV; nCPAP) and the 10/15 mm circuit picker, or on Non-invasive the patient-interface
  picker (prongs / mask, `sle_interface`). It opens on the tab of the mode in use. nIPPV and nHFOV
  come later. The mouth opening on nasal CPAP (`mouth_leak`) is a model-editor field, not a device
  setting.
- **`src/render/Sle6000Renderer.ts`.** Pressure / flow / volume as on the device: coloured traces
  on black, filled or lines (`setFilled`), dark header strips, a y-axis that snaps to round ranges
  (grows at once, shrinks a sweep later), channels that can be hidden (`setHidden`), and a pause
  (`setPaused`). It uses the same column store as `MonitorRenderer`, plus
  `setCssScale` so the canvas backs the real pixel size inside the scaled frame.

**Colours.** The IFU draws the screen as grey line art, but the device has SLE's dark, low-glare
"Lunar" interface. The greys, traces and arcs are sampled (pixel modes) from the screen captures in
the SLE6000 brochure (`SLE6000_screens.pdf`, gitignored: SIMV, HFOV, NIPPV Tr., loops and trends
screens); the rest by eye from the GE HealthCare product page and the Inspiration Healthcare N/C/H
brochure. They live in one palette, `sle6000/sleTheme.ts`, which the frame applies as `--sle-*` CSS
variables and passes to the renderers:
- a black screen with one neutral mid-grey (#4b4a4a) for the header strips, buttons, tiles and the
  monitored-value boxes, with light captions; a tile's value sits on that grey inside a black arc
  ring;
- light teal-grey traces over a dark teal fill on all three channels, with a red sweep head. The
  green line on the captures' flow channel is the trigger-level marker, not the trace;
- in HFO the traces are lines only, as on the HFOV capture;
- the inspiration of a patient-triggered breath is drawn **yellow** (`Sle6000Renderer.setMark` on
  `triggered_breath`, `_mandatory_breath` and `_inspiration`; booleans reach the chart as 1/0 since
  engine #43);
- tile arcs: time light blue, pressure/volume orange, O2 green, sensitivities white;
- a yellow alarm-mute outline.
- white monitored values, each with a grey "label (unit)" under it

The mode panel colours are an assumption, because no photo shows it open. The palette also reserves
the etCO2 yellow and the orange-red alarm-limit lines for later phases.

**Write rule.** Edits are local until Confirm: `pending` settings, `previewMode`, `pendingCircuit`.
Confirm sends one `call("Ventilator.sle_apply", [settings])`, so every change goes through the
engine's clamping and interlocks. The screen never `setProp`s.
- Manual Breath calls `sle_manual_breath`, O2 Boost `sle_o2_boost`, the OxyGenie button
  `sle_oxygenie` and the Utilities panel `sle_set_spo2`.
- The settings read off the slow stream (`Ventilator.sle_*`). The values just sent overlay them until
  two slow samples have arrived.
- Timeouts follow the device: a selected parameter is discarded after 15 s, a panel or preview after
  120 s, and the additional row closes after 120 s.

## Diagram.vue — editor & live re-bind

Optional props: `toolbar?` (default `true`; `false` hides the edit toggle and so every edit affordance, as on the lesson page), `height?` (default `65vh`), `minHeight?` (default `480px`) `highlight?: { names, labels? }`, which is forwarded to `DiagramRenderer.setHighlight` (lesson pointing), and `names?: Record<name, fullName>`: outside edit mode a hovered (or tapped) compartment with an entry gets a tooltip "label · full name" above its disc, from `DiagramRenderer.setHoverCallback`. It emits `compartments` (`{ name, label }[]` of the discs on screen) after each mount, for the lesson legend's abbreviation list.

The richest host. Pixi is **lazily** imported so it lands in its own chunk:

```ts
const { DiagramRenderer } = await import("@/render/DiagramRenderer");
adapter = new DiagramRenderer(el.value, diagram);
await adapter.init();
```

`mountRenderer(diagram)` reads the diagram from `model.loadedFileData.diagram_definition`, wires callbacks, syncs toolbar state from `diagram.settings`, `addRenderer(adapter)`, and **publishes the renderer** to `useDiagramStore().register(adapter)` so the chat/bot pipeline can drive edits while it's mounted.

**Selection inspector.** `adapter.setSelectCallback((name, comp, kind) => …)` mirrors the selected component/connector's `layout` into a panel of refs (alpha, z, tinting, models, plus sprite color/scale/rotation/picto/label for compartments, or path type/width for connectors). Edits call either:
- `patch(p)` → `adapter.applyLayoutPatch(name, p)` for **cosmetic** layout changes (re-renders live, no engine touch), or
- `setModels` / `setTinting` / `setLabel` / `setPicto` for component-level changes.

**Live re-bind (no model rebuild).** Cosmetic patches stay client-side. **Structural** edits (add / connect / delete / `setModels` / `setTinting`) fire the renderer's change callback:

```ts
adapter.setChangeCallback(() => pushDiagram());
function pushDiagram() {
  if (adapter) model.updateDiagram?.(adapter.getDiagram());
}
```

`model.updateDiagram(getDiagram())` ships the edited definition to the worker, which rebuilds the `AnimationPacker` and re-handshakes the channel — so new/changed components start animating **without rebuilding the running model**. The live anim binding is otherwise fixed at build time, which is why newly added components are static until this push (or a rebuild).

**Toolbar.** Edit / Connect toggles; `addCompartment(model, picto)`; Delete + keyboard shortcuts (Delete/Backspace removes selection, Escape clears — ignored while typing in a field); Grid on/off + size (`setGrid`/`setGridSize`); global **scale** (`setScaling` — sprites, labels, path widths, dots, persisted to `settings.scaling`); **O₂ tint window** lo/hi in saturation % (`setSatRange`, persisted as fractions to `settings.sat_lo`/`sat_hi`); Export/Import JSON (import accepts a diagram or a full scenario, tearing down and remounting).

**ECLS circuit.** The ECLS diagram components are in the `"ecls"` device group (see [RenderLayer](./RenderLayer.md)). `Diagram.vue` watches `Ecls.ecls_running`/`drainage_site`/`return_site`/`pump_rpm`/`pump_mode` (`ECLS_DIAGRAM.watch` in `diagramConstants.ts`) — off the slow stream while running (re-subscribed on every `model_ready`, since a build resets the watchlist) and off each state snapshot while paused — and shows the group while ECLS is on (`ecls_running`, the ECLS panel's Running toggle; every scenario ships it off). Clamped or not: a clamped circuit is drawn static, since its flow is forced to 0 and the dots fade out. The drainage/return connectors are re-routed via `setConnectorEnds` to `componentForModel(site)`, so a VA→VV site change in the ECLS panel moves the line. The pump sprite spins with `Ecls.pump_rpm`/`pump_mode` via `pumpSpinRate` (roller pumps at their true rate; centrifugal speeds compressed to a readable 0–1.5 rev/s, since 25–65 rev/s would only strobe). The view is re-applied after every (re)mount.

## useChartParams.ts

Shared catalog + preset logic for `RealtimeChart.vue` and `LoopChart.vue`, parameterized by `presetKey` (`"RealTimeCharts"` / `"LoopCharts"`):

- `modelNames` — sorted keys of `modelState.models`.
- `numericProps(modelName)` — that model's numeric-valued props, sorted (the editable parameter list).
- `pathToSel(path)` — `"Model.prop"` → `[model, prop]` for loading a preset into the selectors.
- `presets` — `configuration.presets[presetKey]` from the loaded scenario, merged under `savedPresets` (session-only, until the chart remounts on reload); `savePreset` / `deletePreset` manage the session layer.

## diagram.ts (store)

A tiny Pinia store bridging `Diagram.vue` (which owns the renderer locally) and the engine-only chat/bot pipeline. `register(r)` / `unregister(r)` publish/clear `activeRenderer` (a `shallowRef`; unregister guards against a remount race), and `getDiagram()` returns the live definition. When the renderer is absent (Diagram tab torn down), bot diagram commands surface as an actionable "open the Diagram tab" card rather than failing silently.

## Wiring

- Data-plane bus + buffer contract: [RealtimeBus](../../explain-engine/docs/RealtimeBus.md), [ChannelReader](../../explain-engine/docs/ChannelReader.md), [RealtimeChannels](../../explain-engine/docs/RealtimeChannels.md).
- Anim registry/frame layout for the diagram: [AnimationPacker](../../explain-engine/docs/AnimationPacker.md).
- The adapters these hosts construct: [RenderLayer](./RenderLayer.md).
- Control-plane composable (`watchProps`/`watchSlow`/`slowValues`/`modelReady`/`model`): `src/composables/useExplain.ts`; bus singleton: `src/composables/useRealtimeBus.ts`.

## Gotchas

- **Additive watchlists — never clear.** Hosts only ever *add* to the shared fast/slow watchlists. Each engine `build()` resets the `DataCollector`, so `Monitor`/`Sle6000Screen` re-issue their watches on `modelReady`; the chart hosts re-issue via `applyView` when picks change.
- **Slow numerics are the only reactive path.** Waveforms (`watchProps`) bypass Vue entirely; only the 1 Hz `slowValues` snapshot is read reactively and pushed via `setNumerics`. Don't route fast data through refs.
- **Two charts always exist in RealtimeChart.** `adapterBottom` is constructed even when not split (kept hidden via `setVisible([])`), so a split toggle is instant and CSV export can merge it.
- **Diagram requires the tab mounted.** `DiagramRenderer` is owned by `Diagram.vue`; bot/chat diagram commands work only while the tab (and thus `diagramStore.activeRenderer`) is live. Diagram and Chat are sibling non-lazy tabs, so it normally stays mounted.
- **Cosmetic vs. structural edits differ.** `applyLayoutPatch` is local and never rebuilds; only structural edits call `pushDiagram()` → `model.updateDiagram` for the live anim re-bind. Added components are static until that push.
- **Pixi lazy-import.** `Diagram.vue` `await import`s the renderer so PixiJS stays out of the main bundle — keep it a type-only import at module scope.
