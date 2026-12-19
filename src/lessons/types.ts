import type { L10n, Lang } from "@/lessons/i18n";
import type { LaneId, LaneRange } from "@/render/monitorLanes";
import type { TaskCategory } from "@/services/commonTasks";
import type { Intervention } from "@/lessons/interventions";

// what the lesson page's centre column can show
export type CentreTab = "diagram" | "heart" | "sle6000";

// One thing a lesson does to the engine. Lesson actions, step `onEnter` hooks
// and interventions are all lists of ops, applied in order by useLesson.
export type Op =
  // tween a numeric prop to `value` over `it` s after `at` s (booleans/strings
  // swap instantly) — useExplain().setProp. `path` is "Model.prop".
  | { kind: "set"; path: string; value: number | boolean | string; it?: number; at?: number }
  // call a model method — useExplain().call, e.g. fn "Drugs.set_infusion"
  | { kind: "call"; fn: string; args?: unknown[]; at?: number }
  // set a ModelScaler group to an absolute factor (1 = baseline) — useExplain().scale,
  // the lever of Common tasks' scale tasks, e.g. "lung_compliance"'s elastance groups
  // `relative`: multiply the group's current factor (read back from the model)
  // instead of setting it, e.g. "increase contractility ×2" on top of a shock
  | { kind: "scale"; group: string | string[]; factor: number; relative?: boolean }
  // drive a registered intervention (see interventions.ts) to on/off, or a
  // slider to a raw value
  | { kind: "control"; id: string; state: "on" | "off" | number }
  // run `seconds` of model time synchronously (fast-forward)
  | { kind: "calculate"; seconds: number }
  | { kind: "run" }
  | { kind: "pause" }
  // rebuild the lesson's starting state and return to the first step
  | { kind: "restart" }
  // re-apply the current step's onEnter (a fresh patient for the case on screen); withStart: then run
  // the step's `restartWith` action too (e.g. set off the shock again)
  | { kind: "reenter"; withStart?: boolean }
  // switch to another bundled scenario (the page waits for the rebuild; later
  // ops in the same list are applied once the model is ready). `fresh` rebuilds
  // even when that scenario is already loaded: a clean patient for a new case
  | { kind: "loadScenario"; scenario: string; fresh?: boolean }
  // run one of the lesson's experiments (see `Lesson.experiments`): load its
  // scenario if needed, apply its ops, settle, sample and fill its result table
  | { kind: "experiment"; id: string };

// A button in a step's text panel.
export interface LessonAction {
  id: string;
  label: L10n;
  icon?: string; // PrimeIcons class, e.g. "pi pi-times"
  severity?: "primary" | "secondary" | "success" | "info" | "warn" | "danger" | "contrast";
  ops: Op[];
  // model seconds the action takes to play out (e.g. a bleed over 120 s): after a
  // click the button fills as model time passes, so fast-forward and pause show
  duration?: number;
}

// One numeric card in the lesson's readout. Same display rules as a scenario
// monitor parameter (factor, rounding, per-kg).
export interface LessonNumeric {
  label: L10n;
  props: string[]; // one path, or two rendered as "a/b"
  unit?: string;
  factor?: number;
  rounding?: number;
  weight_based?: boolean;
}

export interface LessonNumericGroup {
  key: string;
  title: L10n;
  collapsed?: boolean;
  parameters: LessonNumeric[];
}

// A fixed-series realtime chart shown under the monitor on a step.
export interface LessonChart {
  paths: string[]; // "Model.prop" series (one or two)
  title?: L10n;
  yMin?: number; // fixed y range; autoscaled when absent
  yMax?: number;
  fill?: boolean; // translucent area fill (Doppler-like)
  windowS?: number; // rolling time window (default 3 s)
}

// A literature reference a paper companion cites as [n]
export interface LessonReference {
  id: string; // the number used in the text, e.g. "21"
  text: string;
  url?: string;
}

// Who made a figure and under which licence: shown under it, as the source asks
// to be cited (e.g. CC BY-NC-ND images, which must be shown unchanged).
export interface LessonCredit {
  text: L10n;
  url?: string; // the source's own site
  licence?: string; // short licence name, e.g. "CC BY-NC-ND 4.0"
  licenceUrl?: string;
}

// A reference drawing on the lesson's Anatomy tab (left column): the image, its
// numbered legend and the credit.
export interface LessonFigure {
  file: string; // file in the lesson's img/ folder
  title: L10n;
  legend?: { nr: string; text: L10n }[];
  credit?: LessonCredit;
}

export interface LessonStep {
  id: string; // also the markdown file stem: steps/<id>.<lang>.md
  // folder under src/lessons/ holding this step's markdown + images; default is
  // the lesson's own folder ("_shared" for the reusable intro steps)
  source?: string;
  title: L10n;
  image?: { file: string; caption?: L10n }; // file in the lesson's img/ folder
  actions?: LessonAction[];
  highlight?: string[]; // numeric paths (props[0]) to ring while on this step
  // diagram component/connector names to point at; the heart knows those in render/heartMarks.ts
  diagramHighlight?: string[];
  // captions for highlighted diagram names; merged over the shared names in
  // diagramLabels.ts. Set a name to "" to highlight it without a caption.
  diagramLabels?: Record<string, L10n>;
  monitorHighlight?: LaneId[]; // bedside-monitor lanes to frame
  controls?: string[]; // intervention ids to spotlight (all stay usable)
  // the action a toolbar restart runs after the fresh patient (the step's shock button)
  restartWith?: string;
  onEnter?: Op[]; // applied when the learner arrives on this step
  centreTab?: CentreTab; // switch the centre column to this tab on arrival
  // an experiment id from `Lesson.experiments`: shows its comparison table and
  // a Run button on this step (the run itself is the `experiment` op)
  experiment?: string;
  chart?: LessonChart; // a fixed-series chart under the monitor
  draft?: boolean; // only shown in development builds
}

// The experiments file of a paper companion (explain-engine/papers/<id>/experiments.json):
// the same file scripts/probe_<id>.mjs runs headlessly, so the page shows the
// probe's numbers. Ops use the lesson Op shapes (set / scale / call).
export interface ExperimentMeasure {
  key: string;
  label: string;
  unit?: string;
  path?: string; // sampled from the slow stream and averaged over the window
  derive?: [string, string, string]; // [op, keyA, keyB] over earlier measures
  factor?: number;
  per_kg?: boolean;
  round?: number;
  paper?: number | string; // the paper's value (a string for a qualitative pattern)
  tol?: number; // absolute tolerance on |engine − paper|
  literature?: { value: string; ref: number | string }[];
}
// how a pipeline-built experiment state was produced (summary of the archived
// spec + build report under papers/<id>/specs/)
export interface ExperimentBuild {
  baseline: string;
  targets: Record<string, number | string>; // the spec's targets as the bot wrote them
  converged: boolean;
  iters: number;
  results: { key: string; target: number; value: number; within: boolean; lever_at_bound?: boolean }[];
  not_targeted?: string; // the bot's own note on reported values it could not use
  model?: string; // the language model that wrote the spec
}
export interface Experiment {
  id: string;
  title: string;
  paper_section?: string;
  paper_table?: string;
  scenario: string;
  description?: string;
  spec?: string; // archived spec file (relative to papers/<id>/) when pipeline-built
  build?: ExperimentBuild;
  ops: Op[];
  settle_s: number;
  window_s: number;
  chart?: string;
  measures: ExperimentMeasure[];
}
export interface ExperimentSpec {
  paper: { id: string; title: string; authors?: string; journal?: string; engine_tag?: string | null; note?: string };
  references: Record<string, string>;
  sample_s: number;
  experiments: Experiment[];
}

export interface Lesson {
  id: string; // must match the folder name and the nicupicu lesson account id
  // "lesson" (default): a guided lesson at /lesson/<id>, behind login.
  // "paper": a paper companion at /paper/<id>, public, with experiments.
  kind?: "lesson" | "paper";
  title: L10n;
  subtitle?: L10n;
  experiments?: ExperimentSpec; // the paper's experiments file (paper companions)
  references?: LessonReference[]; // cited as [n] in the step text
  // reference drawings, shown on an "Anatomy" tab next to Lesson / Interventions
  figures?: LessonFigure[];
  scenario: string; // bundled scenario stem in model_definitions/
  lang?: Lang; // language to open in when the reader has not chosen one (default nl; papers en)
  autoRun?: boolean; // start the realtime loop once the model is built (default true)
  runOnAction?: boolean; // start the loop when an op is applied while paused (default true)
  controls: string[]; // intervention ids (interventions.ts or `interventions` below), in display order
  // invasive ventilation stops spontaneous breathing (a sedated, intubated child):
  // while Ventilator.is_enabled with interface "ett" the lesson keeps
  // Breathing off, and turns it back on when that ends. However the ventilator
  // was started (an action, an intervention, the SLE6000 screen). Non-invasive
  // CPAP (prongs/mask) keeps the child breathing.
  ventilatorStopsBreathing?: boolean;
  // a button bar at the top of the Interventions tab: fast-forward (minutes) and/or "Start this case
  // again" (re-applies the current step's onEnter; hidden on steps without one)
  controlsToolbar?: { fastForward?: number; restart?: boolean };
  // lesson-specific interventions, looked up before the shared registry (e.g. a
  // bolus sized for this lesson's patient)
  interventions?: Record<string, Intervention>;
  numerics: LessonNumericGroup[];
  monitorLanes?: LaneId[]; // default: ecg, spo2_pre, spo2_post, abp
  // fixed y-scales per lane instead of autoscaling (e.g. ABP, so pulse-pressure changes show)
  monitorRanges?: Partial<Record<LaneId, LaneRange>>;
  layout?: LessonLayout;
  steps: LessonStep[];
}

// Optional page layout beyond the default (diagram in the centre, no tasks).
export interface LessonLayout {
  // centre column tabs in order; the first is shown on load. Default ["diagram"]
  centre?: CentreTab[];
  // adds a "Patient" tab on the left with the Common tasks panel, narrowed to
  // these categories and/or task ids (commonTasks.ts), sections opened
  tasks?: { categories?: TaskCategory[]; ids?: string[] };
  // a wider text column for longer, paper-style steps
  reading?: boolean;
}

// identity helper so lesson files get type checking and completion
export const defineLesson = (l: Lesson): Lesson => l;
