import type { L10n } from "@/lessons/i18n";
import type { Op } from "@/lessons/types";

// Registry of lesson interventions. A lesson lists the ids it offers in
// `controls`; LessonControls renders them and useLesson applies them. Adding a
// new intervention (PGE1, FiO₂, knee-chest, tet spell, …) means adding one
// entry here, then naming its id in a lesson. Check every engine path against
// the lesson's scenario first (Model editor, or modelState in the console).

// The RVOT of the tetralogy scenarios as a fraction of the pulmonary annulus area: an effective
// orifice diameter (valve and infundibulum lumped) through a discharge coefficient of 0.7, over the
// term pulmonary annulus the ToF babies are built from. Mirrors scripts/_make_tof.mjs in the engine.
const PV_ANNULUS_MM = 8.9;
const RVOT_CD = 0.7;
const rvotOpenFrac = (mm: number) => RVOT_CD * (mm / PV_ANNULUS_MM) ** 2;

// "baseline" = the value in the loaded scenario file, so "open" returns a duct
// to however open that scenario had it.
export type ControlValue = number | "baseline";

export interface ToggleSide {
  label: L10n; // state name shown on the switch, e.g. "Open"
  value: ControlValue;
  it?: number; // tween duration in seconds of model time (default 1)
}

interface InterventionBase {
  id: string;
  label: L10n;
  help?: L10n; // one-line explanation under the control
  requires?: string[]; // model names that must exist, else the control is hidden
}

// Two-state control that tweens `read` between an on and an off value.
export interface ToggleIntervention extends InterventionBase {
  kind: "toggle";
  read: string; // "Model.prop" — both the state source and the tween target
  on: ToggleSide;
  off: ToggleSide;
}

// Continuous control. The slider works in display units (raw × factor).
export interface SliderIntervention extends InterventionBase {
  kind: "slider";
  read: string;
  min: number; // display units
  max: number;
  step: number;
  unit?: string;
  factor?: number; // display = raw × factor (default 1)
  // display = factor / raw instead, for a quantity shown as the inverse of its
  // lever (diastolic function as a % of normal from the stiffness factor)
  invert?: boolean;
  // display = raw / (value at this path) × 100 — a percentage of a model max,
  // e.g. "Shunts.diameter_fo_max". Overrides `factor`.
  percentOf?: string;
  rounding?: number;
  // seconds of model time for a FULL-range change; a partial change tweens
  // proportionally faster (minimum 1 s). Default 1.
  it?: number;
  toOps?: (raw: number) => Op[]; // default: tween `read` to the raw value
}
// Sliders also accept control ops "off" (= min) and "on" (= the scenario's
// baseline value), so step actions like "Close the duct" work for either kind.

// One-shot action, e.g. "Start a tet spell".
export interface ButtonIntervention extends InterventionBase {
  kind: "button";
  icon?: string;
  ops: Op[];
}

// Up/down pair without a value: each press applies `up` or `down`, typically a relative change (scale
// op with relative: true), so the control shows nothing a learner could read the diagnosis from.
export interface UpDownIntervention extends InterventionBase {
  kind: "updown";
  up: Op[];
  down: Op[];
}

// Slider centred on "now": shows only the change relative to the state when it was last re-centred
// (a rebuild, or any lesson action button), never the absolute value.
// Log scale from /span to xspan; moving it sets the ModelScaler group to base x span^v. `read` is the
// group's factor on its first model (to take the base from). `invert`: the shown quantity is the
// inverse of the lever (diastolic function from the stiffness group).
export interface RelSliderIntervention extends InterventionBase {
  kind: "relslider";
  group: string;
  read: string;
  span?: number; // default 3
  invert?: boolean;
}

export type Intervention =
  | ToggleIntervention
  | SliderIntervention
  | ButtonIntervention
  | UpDownIntervention
  | RelSliderIntervention;

export const INTERVENTIONS: Record<string, Intervention> = {
  // 100% = the duct's maximum diameter (Pda.diameter_*_max); diameter_relative
  // is already that fraction.
  ductus: {
    id: "ductus",
    kind: "slider",
    label: { nl: "Ductus arteriosus", en: "Ductus arteriosus" },
    help: {
      nl: "100% = maximale diameter. Volledig sluiten duurt 50 s modeltijd (in werkelijkheid uren tot dagen).",
      en: "100% = maximum diameter. Fully closing takes 50 s of model time (hours to days in real life).",
    },
    requires: ["Pda"],
    read: "Pda.diameter_relative",
    min: 0,
    max: 100,
    step: 5,
    unit: "%",
    factor: 100,
    it: 50,
  },
  // 100% = Shunts.diameter_fo_max (10 mm in the neonatal scenarios)
  foramen_ovale: {
    id: "foramen_ovale",
    kind: "slider",
    label: { nl: "Foramen ovale", en: "Foramen ovale" },
    help: { nl: "100% = maximale diameter.", en: "100% = maximum diameter." },
    requires: ["Shunts"],
    read: "Shunts.diameter_fo",
    percentOf: "Shunts.diameter_fo_max",
    min: 0,
    max: 100,
    step: 5,
    unit: "%",
    it: 30,
  },
  // RVOT balloon dilatation in the ToF scenarios: their RVOT is the opening of the dynamic pulmonary
  // valve RV_PA, whose open_frac is the effective orifice as a fraction of the annulus area
  // (discharge coefficient 0.7 on an effective diameter, as in explain-engine/scripts/_make_tof.mjs).
  // "Dilated" = an effective 4.5 mm, a plausible result of balloon dilatation and a little wider than the
  // moderate grade's 4.2 mm; "Narrow" = the scenario's own (2 mm in tof_severe). The lesson text names
  // the 4.5 mm, so change both together.
  rvot: {
    id: "rvot",
    kind: "toggle",
    label: { nl: "RVOT (pulmonaal uitstroomtraject)", en: "RVOT (right ventricular outflow tract)" },
    help: {
      nl: "Ballondilatatie van 2 naar 4,5 mm effectieve diameter, in 10 s modeltijd.",
      en: "Balloon dilatation from 2 to 4.5 mm effective diameter, over 10 s of model time.",
    },
    requires: ["RV_PA"],
    read: "RV_PA.open_frac",
    on: { label: { nl: "Gedilateerd", en: "Dilated" }, value: rvotOpenFrac(4.5), it: 10 },
    off: { label: { nl: "Nauw", en: "Narrow" }, value: "baseline", it: 10 },
  },
};

export function getIntervention(id: string): Intervention | undefined {
  return INTERVENTIONS[id];
}
