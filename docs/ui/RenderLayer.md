# Render Layer

`src/render/` is the **data-plane render layer**: the plain-TypeScript renderer adapters that the [RealtimeBus](../../explain-engine/docs/RealtimeBus.md) drives at ~60 Hz. Each adapter owns a canvas / WebGL surface (uPlot, raw 2D canvas, or PixiJS) and implements the `RendererAdapter` contract so the bus can hand it `onFrame(chart, anim)` every `requestAnimationFrame` tick. Nothing here is Vue-reactive: adapters read typed buffers directly and redraw, so per-frame telemetry never triggers a component re-render. The [host components](./HostComponents.md) construct these adapters, register them with the bus, and feed them control-plane settings imperatively.

## What lives here

| File | Responsibility |
|---|---|
| `types.ts` | Shell-side TypeScript mirrors of the bus shapes: `ChartFrame`, `AnimFrame`, `AnimComponent`, `AnimLayout`, `ChannelsPayload`, and the `RendererAdapter` contract |
| `ChartRenderer.ts` | uPlot adapter for the fast chart channel — rolling-window strip chart, 1–2 series, shared/split axes, lock/auto Y, area fill, CSV snapshot |
| `LoopRenderer.ts` | Raw-canvas X-Y "loop" plotter (e.g. PV loop): one chart signal against another parametrically; polyline, not uPlot |
| `SleLoopRenderer.ts` | SLE6000 loop (V/P, F/V, F/P): one signal against another per breath. Breath edges come from `Ventilator.ncc_insp` and HFO cycle edges from `Ventilator._hfo_phase` (`sleLoopBuffer.ts`, unit-tested). It overlays the last 3 breaths fading, a white saved loop, and axes snapped to round ranges |
| `SleTrendRenderer.ts` | SLE6000 trends: four display lines of up to two trends from the session `TrendStore` (`sle6000/sleTrends.ts`), per-pixel min/max, a cursor and value boxes, and a locator bar. Redrawn on a 250 ms timer when the store or the view changes (not the RealtimeBus; trends move at 1 Hz) |
| `MonitorRenderer.ts` | Bedside-monitor sweep renderer — stacked waveform lanes with a shared sweep head + big slow-stream numerics gutter. Used by `Monitor.vue` |
| `DopplerRenderer.ts` + `dopplerSpectrum.ts` | Spectral Doppler sweep with ECG, velocity scale and calipers; the pure, seeded, unit-tested function that makes one spectrum column. Used by `DopplerScreen.vue` |
| `HeartRenderer.ts`, `HeartEcgRenderer.ts` + `heart*.ts` | Animated cut-away heart and its ECG strip with the cardiac phases. Used by `HeartView.vue` |
| `DiagramRenderer.ts` | PixiJS v8 adapter for the sprite circulation diagram (viewer + editor): compartments scaled by volume, tinted by `to2`; connectors with streaming flow dots |
| `diagramConstants.ts` | Shared editor constants: `PICTOS`, `PATH_TYPES`, `LAYOUT_PATCH_WHITELIST` |

## The `RendererAdapter` contract

Defined in `types.ts`. Every renderer in this folder `implements RendererAdapter`:

```ts
interface RendererAdapter {
  onRegistry?(payload: ChannelsPayload): void;   // channels (re)configured
  onFrame(chart: ChartFrame | null, anim: AnimFrame | null): void;  // per rAF tick
  dispose?(): void;
}
```

- **`onRegistry(payload)`** — optional. Called when the worker's `RT_MSG.CHANNELS` handshake arrives, and **replayed immediately** by `RealtimeBus.addRenderer` if a registry already landed (late-registered adapters still get the layout). Adapters use it to resolve their signal names → column/slot indices against `payload.chart.slots` (and, for the diagram, `payload.anim.components`).
- **`onFrame(chart, anim)`** — required. Called once per tick that produced new data; **either argument may be `null`** (chart-only renderers ignore `anim`, the diagram ignores `chart`). Each call is wrapped in `try/catch` by the bus so one throwing adapter cannot starve the others.
- **`dispose()`** — optional. Tears down observers, destroys the plot/app, removes the canvas. Hosts call it from `onBeforeUnmount` after `removeRenderer`.

### Typed-buffer shapes (`types.ts`)

```ts
interface ChartFrame {
  version: number;
  stride: number;        // floats per row (col 0 = time, then one per slot)
  slots: string[];       // ["time", "<Model.prop>", …]
  count: number;         // number of rows in this drain
  rows: Float64Array;    // count * stride values, row-major
}

interface AnimFrame {
  version: number;
  stride: number;
  components: AnimComponent[];
  layout: AnimLayout;    // { count, stride, max_to2 }
  frame: Float32Array;   // one frame: [time, (mag, tint) * componentCount]
}

interface AnimComponent { name: string; index: number; kind: "vol"|"flow"; models: string[]; tinting: boolean; }
interface AnimLayout    { count: number; stride: number; max_to2: number; }
```

`ChartFrame.rows` is **count×stride** `Float64Array`: row `r`'s time is `rows[r*stride]`, and signal `s` is `rows[r*stride + 1 + slotIndex]`. `AnimFrame.frame` is a single `Float32Array`; a component's two values are read with the `animMagOffset(idx)` / `animTintOffset(idx)` helpers from `@explain/helpers/RealtimeChannels` (`1 + idx*2` and `1 + idx*2 + 1`). In shared transport `frame` is the reader's reusable scratch buffer — copy if you need to retain it.

## Channels handshake & transport

`ChannelsPayload` (the `RT_MSG.CHANNELS` payload) is:

```ts
interface ChannelsPayload {
  descriptor: any;       // transport + SAB/ctrl handles (read by ChannelReader)
  chart: { version: number; slots: string[] };
  anim: { version: number; components: AnimComponent[]; layout: AnimLayout } | null;
}
```

The worker posts this **once per (re)build**, then streams `RT_MSG.CHART` / `RT_MSG.ANIM` (transferable) or writes SABs directly (shared). The bus's `_handleMessage` routes `CHANNELS` → `reader.configure` + every adapter's `onRegistry`, and `CHART`/`ANIM` → `reader.onMessage`. Adapters never see raw messages — only the drained `ChartFrame` / `AnimFrame`. Transport selection (`RT_TRANSPORT.SHARED` when `crossOriginIsolated`, else `TRANSFERABLE`) is invisible to renderers: the same `onFrame` shapes arrive either way.

## ChartRenderer (uPlot)

Strip chart over the fast chart channel. Appends **every** drained row (no dropped samples), keeps a rolling `windowS`-second window, redraws once per frame via `plot.setData`. Holds plain `xs`/`ys[]` arrays. `onRegistry` caches `allLabels = slots.slice(1)` (slot 0 is `time`); `rebuildDisplay` resolves the host-supplied `visible` labels → drawn series + their `displayIdx` data columns, preserving `visible` order regardless of watchlist insertion order.

| Method | Purpose |
|---|---|
| `setVisible(labels)` | Choose which watched channels to plot, in order (colours follow order) |
| `setWindow(seconds)` | Rolling x-window length |
| `setSharedAxis(on)` | All series on one left `y` scale vs. one independent `y<i>` scale + axis each (series 0 left, series 1 right) |
| `setColorOffset(n)` | Shift into the `COLORS` palette (split chart's lone B series → blue) |
| `setAutoScaleY(on)` | Toggle uPlot autoscale; switching OFF snapshots the live ranges and pins them |
| `applyFixedYRange(min,max)` | Pin every active y scale to an explicit range (preset-supplied) |
| `setYRange(key,min,max)` | Edit one locked scale's range; re-feeds data so it applies even when paused |
| `getYAxes()` | Describe editable axes (key/label/color/min/max) for the host controls |
| `setFill(on)` | Translucent area fill under each trace (Doppler-like) |
| `getSeries()` | Snapshot `{ time, labels, cols }` of the rolling buffer for CSV export |

x-scale `range` fn pins exactly `[dataMax - windowS, dataMax]` (no uPlot padding). uPlot's own legend + cursor are disabled; the host draws its own legend. A `ResizeObserver` calls `setSize`.

## LoopRenderer (canvas)

Parametric X-Y plot for closed, non-monotonic loops (PV loop), so it draws a polyline directly on a 2D canvas rather than uPlot. `onRegistry` caches `slots`; `setSignals(x,y)` / `applySignals` resolve `xi`/`yi` via `slots.indexOf`. `onFrame` pushes `(time, x, y)` per row, trims to `windowS` (and a hard `MAX_POINTS = 20000` cap), then `draw()` autoscales to the current point cloud and strokes the trail in blue with rotated axis labels. `getSeries()` returns `{ time, labels:[xSig,ySig], cols:[xs,ys] }`. DPR-aware via `ResizeObserver`.

## MonitorRenderer (canvas sweep)

Bedside-monitor renderer: one canvas, `lanes: MonitorLane[]` stacked vertically with a single shared **sweep head** (refresh bar travels left→right, overwriting the previous pass, with a small blanked erase gap just ahead). Waveforms come off the fast chart stream (`onFrame`); the big numerics come off the **slow 1 Hz stream**, pushed in via `setNumerics`.

```ts
interface MonitorLane {
  signal: string;        // chart slot path, e.g. "Monitor.signals.ecg"
  label: string; color: string; unit: string;
  fill?: boolean;
  fixedRange?: [number, number];               // omit → autoscale over the window
  readNumeric: (n: Record<string, number>) => string;   // big value, slow-keyed
  readSub?:    (n: Record<string, number>) => string;    // small secondary
}
```

`onRegistry` resolves each lane's `signal` → slot index. Per row, time maps to a column `c = floor((time mod windowS)/windowS * plotW)`; the lane's value is written into `cols[li][c]` and `filled[li][c]=1`. `draw()` renders each lane (autoscale or `fixedRange`), the numerics gutter (`GUTTER = 132` px right column), and the shared sweep marker. `setWindow` re-allocs the width-keyed column store; the store is also reset on resize.

`setHighlight(indices)` frames lanes in amber, with an amber caption and a gentle pulse, so a lesson step can point at them. The pulse only animates while frames arrive; a paused sim shows a static frame.

## HeartRenderer (canvas heart)

Canvas 2D, painted on `requestAnimationFrame` only when something changed; nothing is painted while hidden.

| File | Role |
|---|---|
| `heartGeometry.ts` | Pure: live values in, outlines out (chambers, valves, papillary muscles, vessels, duct, defects), in a fixed design box |
| `heartDraw.ts` | Paints those outlines, the streaks and the labels |
| `heartStreams.ts` | The blood streams: which flow moves which streak, along which line |
| `heartTint.ts` | Reading by path; O2 content to colour |
| `heartSignals.ts` | Watch lists, shape from the live values, `buildOf` (normal, Fallot, HLHS, TAPVC or PA-IVS; `centralPa`), `heartViewSupport` |
| `heartMarks.ts` | Lesson pointers: diagram component name to a ring around the part and a place for its caption in the margin |
| `heartNames.ts` | Dutch for the texts of the heart view |
| `heartReadouts.ts` | Labels, flow list, `BeatMeter` (whole-beat averages), phase of the pumping ventricle from its valves |

- **Size.** A chamber is drawn at `cbrt(volume) / mitral annulus diameter`. End-diastolic LV is then 1.55-1.78
  from a 24 week fetus to an adult, so one drawing fits all, and a dilated heart still looks dilated.
- **Valves.** `zeta` blends each leaflet between a shut and an open shape at constant length. Simplified: each
  papillary muscle holds one leaflet. Proportions are drawn by eye, not measured.
- **Anatomy.** `HeartShape.anatomy` is `normal`, `tof`, `hlhs`, `tapvc` or `paivs` (a `paTrunk` with
  `valvePlate`, thin branches, a thick RV and a tricuspid ring scaled by `tv`). `outline` then adds `override` and `paTrunk` (tof) or
  `aortaRoot` (hlhs), and `atresia` marks the valves that never formed. In tof only the pulmonary valve and trunk
  narrow; the branches follow the PA volume. Collaterals (`mapcaR` / `mapcaL`, two places per lung) are `wavy`
  tubes in the descending aorta's layer, and `hiddenRuns` finds the stretches the atria, aorta and caval vein
  cover, which are traced dashed; `centralPa` false drops the trunk and branches.
- **HLHS shapes** (`hlhsShapes`). The RV makes the lower border and the apex and moves with its volume. The LV is a
  thick muscle (`lvMuscle`) with a small still cavity; its upper side is the floor of the LA, because the mitral valve
  never formed. The ascending aorta (`aortaRoot`) is a narrow tube with a blind end that flares into the arch. It is
  painted after the ventricles and before the pulmonary trunk, and its blood runs backwards (`coronary`).
- **Streaks.** They move by the summed flow of every fast sample, at half speed.
- **Signs.** `AAR_DA` + is aorta to PA; `LA_RAIVCI`, `LA_RASVC` and `VSD` + are left to right; `IVS.vol_spt` + is
  towards the RV.

## DopplerRenderer (canvas spectrum)

Constructed with a list of watch paths: `[0]` is the ECG, the rest the velocity of each Doppler site.

- **Recording.** A ring keeps the last 10 s of every path, so `setChannel` (site) and `setView` (scale, gain,
  filter, sweep, invert) redraw the whole picture from it, at most once per animation frame. A step in model
  time over 0.25 s (fast-forward, another patient) starts a new recording.
- **Columns.** Each pixel column has an absolute number on the model's time axis, which is also the seed of its
  speckle: a redraw gives the same picture. Live, only new columns are computed.
- **`dopplerSpectrum.ts`.** `spectrumColumn` spreads the velocities of about 8 ms over a velocity profile, adds
  slower blood along the beam (more in CW), broadening, speckle, a noise floor, the wall filter and a 45 dB grey
  scale, after the method in [arXiv 2609.20858](https://doi.org/10.48550/arXiv.2609.20858). The amount of filling and noise was set by eye.
- **Frozen.** `setFrozen(true)` stops recording and lays the picture out in time order; `pointAt` turns a pointer
  position into time and velocity, `setCalipers` draws the measurements.
- **Hidden tab.** With zero width it records but doesn't draw.

## DiagramRenderer (PixiJS v8)

Viewer **and** editor for the circulation diagram. Lazily imported by `Diagram.vue` so PixiJS lands in its own async chunk. `init()` is async: creates the `Application`, preloads sprite pictos via `Assets.load`, builds procedural glow/vignette textures, then builds compartments and connectors from `diagram.components`.

**Per-frame (`onFrame(_chart, anim)`):** for each compartment, `radiusFromVolume(frame[animMagOffset(idx)])` scales the disc/glow/rim, and `frame[animTintOffset(idx)]` (O₂ saturation, `to2 / Hb`) maps through `rgbFromSat` across the `[satLo, satHi]` window onto a deox-blue → ox-red ramp, smoothed by `TINT_LERP`. For each connector, the magnitude is `|flow|` (advances + sizes the streaming dot train) and the tint is the upstream component's saturation. `onRegistry` builds `animIndex[name] = component.index` from `payload.anim.components`.

**Positions:** `sprite.pos.type` is `"arc"` (on the ring at `dgs`), `"rel"` (`x`/`y` in ring radii from the centre) or `"bottom"` (`x` in ring radii, `y` = px up from the canvas bottom edge — the scenario `TITLE` uses it, so the caption sits at the foot of the diagram whatever the panel height or device band). The ring geometry keeps a strip clear for bottom-pinned captions (`footerHeight`: offset + half the caption + a gap, at least the normal margin); a drag keeps a bottom-pinned node bottom-pinned. The edge margin is `settings.ringMargin` px at scaling 1 (default 60, × `scaling`): diagrams whose sprites are large for their scaling raise it — the 0.4-scaled adult scenarios use 135 (adult volumes are ~15× a neonate's), with `yOffset` 0, so the lungs aren't clipped at the top.

**Connector paths:** `layout.path.type` is one of `PATH_TYPES` (`diagramConstants.ts`): `straight`, `arc`/`arc_r` (along the ring between ring nodes, or a chord-arc to an off-ring node), `arc_flip` (that chord-arc mirrored), or `outer` for device lines such as the ECLS cannulas. An `outer` route runs radially out of the ring node, along a concentric track outside the ring, and onto the device node (`outerRoute`, polyline geometry `poly`). The track normally passes through the device node itself. If that arc would cross another node of the same device group (a VV return line heading for RA across the ECLS row), it switches to the bypass track `path.track` (ring radii; ECLS: return 1.6, drainage 1.68, below the row's labels). As a last resort it goes the long way round. When both ends sit on the ring (the device's own radius *is* the ring — e.g. the PA-VSD collaterals, descending aorta → lungs), the route always takes the `path.track` bypass outside it, the short way round. A radial run always meets the concentric track at 90°, so `roundCorners` turns each such elbow into a quadratic-Bézier bend (`path.corner`, ring radii, default 0.2, capped at 45% of the adjacent run). Dots on a `poly` move at the same px speed as on a ring arc.

**Flow arrows (opt-in):** `settings.flowMarker: "arrow"` draws each connector's flow markers as small arrowheads pointing along the flow (they turn round when the flow reverses) instead of dots; count, speed, size, opacity and colour follow the same rules. The four ToF scenarios use it.

**Connector colour and caption (opt-in):** a path is drawn in one neutral grey (`CONNECTOR_COLOR`); the stored `layout.path.color` is a legacy grey in every shipped diagram and is ignored. `layout.path.accent` (a hex colour) gives a connector its own colour, and `layout.label.visible: true` draws its `label` on the path at `layout.label.at` (fraction from `dbcFrom`, default 0.5) plus `pos_x`/`pos_y`. With `layout.label.along: true` the caption is turned along the path (kept upright) and `pos_x`/`pos_y` are measured along and across the path instead of the screen axes. The caption follows re-routes, rescaling and group visibility. The four ToF scenarios (built by `explain-engine/scripts/_make_tof.mjs`) give their shunts an accent and `along` captions, and caption the overriding aorta and the RVOT. Diagrams without these fields are unchanged.

**Live control knobs (no rebuild):** `setScaling`, `setSatRange(lo,hi)`, `setGrid`/`setGridSize`, `setLabel`, `setPicto`, `setModels`, `setTinting`. Several re-apply immediately so a paused sim updates and persist into `diagram.settings` for export.

**Colour ramp:** `SAT_LO/SAT_HI`, `DEOX_RGB/OX_RGB`, `RAMP_GAMMA` and `rgbFromSat` live in `diagramConstants.ts`, which has no Pixi. The lesson legend draws the same ramp from there via `satRampCss()`.

**Device groups:** a component may carry `group: "<name>"` (the ECLS circuit uses `"ecls"`).
- Grouped components are built like any other but start **hidden**; `setGroupVisible(group, on)` shows/hides their sprite, glow, rim, label, paths and dots. `enabled: false` still means "never drawn".
- A connector shows only when its own group and both endpoints are shown, so a line into a hidden device never dangles.
- While any grouped node is visible, the ring shrinks up to open a **device band** below it: `ringR = (H − 2·margin) / (2 + b)` with `b = settings.deviceBand` (default `DEVICE_BAND_DEFAULT` = 0.35 × ringR), centre raised by `b·ringR/2`. Grouped nodes use ordinary `rel` positions (y > 1 lands in the band).
- Layout options that support the band: `sprite.band_pos` is an alternate position used while the band is open (drags in band mode write to it); `sprite.fixed_size` gives a constant disc radius instead of volume sizing (devices whose priming volume would dwarf the heart).
- `setSpin(name, revPerSec)` spins a sprite (and its rim) on top of its authored rotation, advanced by wall-clock time in `onFrame` — so it stops when the sim pauses. Runtime only; `layout.sprite.rotation` and the export are untouched.
- Edit mode shows every group (so device nodes can be positioned); leaving it restores the runtime visibility. Hidden nodes skip per-frame updates and lesson highlights.
- `setConnectorEnds(name, from?, to?)` re-routes a connector's live endpoints (runtime override — the definition's `dbcFrom`/`dbcTo` and the export are untouched); `componentForModel(model)` finds the drawn ungrouped component whose `models` include an engine model (e.g. `RASVC` → `RA`).

**Name tooltip:** outside edit mode `setHoverCallback(fn)` reports the compartment under the mouse (`pointerover`/`pointerout`), or the one tapped on touch (a second tap or a tap on empty canvas clears it), with the top-centre of its disc in canvas CSS px; entering edit mode clears it. `shownCompartments()` lists the visible discs with their label text.

**Lesson highlight:** `setHighlight(names, labels)` points at components or connectors by diagram name.
- It draws on its own `highlightG` layer, independent of the editor selection and of edit mode.
- **Components** get an amber pulsing ring round the sprite; **connectors** get a wide amber glow along the path. Each can have an optional caption: under the sprite for a component, at the path midpoint for a connector. A connector that already shows its own caption (`layout.label.visible`) gets no highlight caption, so it isn't labelled twice.
- It is redrawn on the Pixi ticker while active, so it follows volume-scaled sprites and resizes.
- Unknown names are ignored; `[]` clears.

**Editor:** `setEditMode`, `setConnectMode`, sprite drag (`onSpriteDown`/`onDragMove`/`onDragEnd` — snaps to the layout ring or commits a relative position, grid-snap when on), `select`/`clearSelection`/`deleteSelected`/`removeByName`, `addCompartment`, `connect`/`createConnection`, `applyLayoutPatch(name, patch)` (deep-merges into `component.layout` and re-renders live). `setSelectCallback(fn)` notifies the host of selection; `setChangeCallback(fn)` fires after **structural** edits (add/connect/delete/models/tinting) so the host can push the diagram to the engine for a live anim re-bind. `getDiagram()` returns the mutated definition for export. Connector hit-testing uses a `PolylineHitArea` so thin strokes are clickable.

## Wiring

- Engine producer + buffer contract: [RealtimeBus](../../explain-engine/docs/RealtimeBus.md), [ChannelReader](../../explain-engine/docs/ChannelReader.md), [RealtimeChannels](../../explain-engine/docs/RealtimeChannels.md).
- The anim frame layout (`[time, (mag, tint)*N]`) and the `AnimComponent` registry are produced by [AnimationPacker](../../explain-engine/docs/AnimationPacker.md).
- The bus singleton + start/stop gating: `src/composables/useRealtimeBus.ts`.
- Hosts that construct and drive these adapters: [HostComponents](./HostComponents.md).

## Gotchas

- **Shared, additive fast watchlist.** The fast watchlist is global (PV loop's LV props, the always-on ECG counters, other charts' picks all live there). `ChartRenderer` therefore defaults `visible = []` and draws **nothing** until the host calls `setVisible`; signal resolution is by name against `slots`, so a series simply doesn't appear until its watch is applied.
- **`anim.frame` is reused in shared mode.** The diagram smooths tint across frames using its own `cr/cg/cb` fields, but any adapter that retains raw frame values must copy them — the buffer is the reader's scratch.
- **MonitorRenderer is generic.** `Monitor.vue` instantiates it with its `lanes`; it has no monitor-specific assumptions beyond the `MonitorLane` shape, so another host can reuse it with different lanes.
- **Loops use canvas, not uPlot.** A PV loop isn't monotonic in x, so uPlot can't draw it; `LoopRenderer` strokes a raw polyline and autoscales each frame.
- **Width-keyed buffers reset on resize.** `MonitorRenderer`'s column store and the diagram's geometry are recomputed on `ResizeObserver` ticks; the monitor clears its sweep history on a window change.
- **Pixi is lazy.** `DiagramRenderer` is `await import(...)`-ed in `Diagram.vue`; never static-import it into the main bundle. `init()` is async and must complete before `onFrame` does anything (guarded by `ready`). Loading another patient can dispose the renderer while `init()` still waits: it then returns `false`, destroys the Pixi app itself (Pixi throws when destroyed before its own init is done), and `Diagram.vue` drops that mount.
- **The tint is O₂ saturation.** The engine packs `to2 / Hb` (a fraction, within ~1.5 points of `so2`); `seedFromModels` mirrors it with `satOf`. The colour window is `[SAT_LO, SAT_HI]` = `[0.30, 0.98]` by default (identical to the old neonatal content window 3–9.8 mmol/l at Hb 10), overridable per diagram via `settings.sat_lo`/`sat_hi`. Until 2026-11 the tint was O₂ *content* (`to2`): haemodilution (a saline bolus, a bleed) then turned the diagram blue while the saturations stayed put, and low-Hb circuits needed their own window. The old `settings.to2_lo`/`to2_hi` are ignored.
