import { FLOW_PATHS } from "./heartStreams";
import { ECMO_FLOW, MONITOR_PATHS, SO2_PATHS } from "./heartReadouts";
import { TINT_KEYS, TINT_SOURCE, type Read } from "./heartTint";
import { septumOf, sizeOf, REF, type Anatomy, type Arch, type HeartShape } from "./heartGeometry";

// Which engine values the heart view reads, and how they become a shape and colours.

const VOLUMES = ["LV", "RV", "LA", "RAIVCI", "RASVC", "AA", "PA"];
const VALVES = ["LA_LV", "RAIVCI_RV", "RASVC_RV", "RV_PA", "LV_AA", "RV_AA"];
/** Sampled for the beat-by-beat measurements: beat counter, ventricular pressures, ECG. */
export const SAMPLED = ["Heart.ncc_ventricular", "LV.pres", "RV.pres", "Heart.ecg_signal"];
export const FAST_PATHS: string[] = [
  ...VOLUMES.map((m) => `${m}.vol`),
  ...VALVES.map((m) => `${m}.zeta`),
  "IVS.vol_spt",
  ...FLOW_PATHS,
  ...SAMPLED,
];

const DUCT_AO = "Pda.diameter_ao";
const DUCT_PA = "Pda.diameter_pa";
const FO = "Shunts.diameter_fo";
const VSD = "Shunts.diameter_vsd";
const RVOT = "RV_PA.diameter";
const RVOT_OPEN = "RV_PA.open_frac";
const ISTHMUS = "Coarctation.diameter"; // coarctation: the shelf's current lumen, which narrows with the duct
// tapvc: the anomalous channel and its narrowest point. Read by model NAME, as Pda, Shunts and
// Coarctation are - the scenarios call it Tapvc - while `buildOf` decides from the same model whether
// this heart has the lesion at all.
const PVC = "Tapvc.diameter_eff";
const PVC_LUMEN = "Tapvc.diameter_stenosis_eff";
const SCALING = "LA_LV.diameter_factor_scaling_ps";
// the tricuspid annulus, split over the two halves of the right atrium (each carries d / sqrt 2)
const TV = "RAIVCI_RV.diameter";
// MAPCAs, by the names the PA-VSD generator gives them (see MAPCA_STREAMS): [lower, upper] place per lung
const MAPCA_R = [["MAPCA_R", "MAPCA_R1"], ["MAPCA_R2"]];
const MAPCA_L = [["MAPCA_L", "MAPCA_L1"], ["MAPCA_L2"]];
const MAPCA_PATHS = [...MAPCA_R, ...MAPCA_L].flat().map((m) => `${m}.diameter`);
export const SLOW_PATHS: string[] = [
  ...new Set(TINT_KEYS.flatMap((k) => TINT_SOURCE[k].flatMap((m) => [`${m}.to2`, `${m}.solutes.hemoglobin`]))),
  DUCT_AO, DUCT_PA, FO, VSD, RVOT, RVOT_OPEN, ISTHMUS, PVC, PVC_LUMEN, TV, ...MAPCA_PATHS,
  ...SO2_PATHS,
  ...MONITOR_PATHS,
  ECMO_FLOW,
  SCALING,
];
export type Shunts = Pick<HeartShape, "ductAo" | "ductPa" | "fo" | "vsd" | "rvot" | "isthmus" | "pvc" | "pvcLumen" | "tv" | "mapcaR" | "mapcaL">;
/** Sizes of the shunts and of the RV outflow (its open area as a diameter), relative to the annulus like everything else. */
export function shuntsOf(read: Read, annulusMm: number): Shunts {
  const d = (p: string) => (annulusMm > 0 ? Math.max(0, read(p) || 0) / annulusMm : 0);
  return {
    ductAo: d(DUCT_AO), ductPa: d(DUCT_PA), fo: d(FO), vsd: d(VSD), isthmus: d(ISTHMUS),
    pvc: d(PVC), pvcLumen: d(PVC_LUMEN), tv: d(TV) * Math.SQRT2,
    rvot: d(RVOT) * Math.sqrt(Math.max(0, read(RVOT_OPEN) || 0)),
    // a place holds whichever of its names the patient has; an occluded collateral (lumen 0) is not drawn
    mapcaR: MAPCA_R.map((names) => Math.max(...names.map((m) => d(`${m}.diameter`)))),
    mapcaL: MAPCA_L.map((names) => Math.max(...names.map((m) => d(`${m}.diameter`)))),
  };
}

export function shapeOf(read: Read, annulusMm: number, shunts: Shunts, build: Build): HeartShape {
  const size = (...m: string[]) => sizeOf(m.reduce((s, k) => s + read(`${k}.vol`), 0), annulusMm);
  const z = (m: string) => read(`${m}.zeta`) || 0;
  return {
    ...shunts,
    anatomy: build.anatomy,
    arch: build.arch,
    pvcCardiac: build.pvcCardiac,
    pvcInfra: build.pvcInfra,
    centralPa: build.centralPa,
    rvot: build.pulmonaryAtresia ? 0 : shunts.rvot,
    lv: size("LV"),
    rv: size("RV"),
    la: size("LA"),
    ra: size("RAIVCI", "RASVC"),
    ao: size("AA"),
    pa: size("PA"),
    septum: septumOf(read("IVS.vol_spt") || 0, annulusMm),
    mitral: z("LA_LV"),
    tricuspid: Math.max(z("RAIVCI_RV"), z("RASVC_RV")),
    aortic: Math.max(z("LV_AA"), z("RV_AA")), // one valve, also when both ventricles eject into it
    pulmonary: z("RV_PA"),
  };
}

/**
 * The yardstick of the drawing: the mitral annulus of the patient as loaded (mm). It is read once per
 * patient, so a mitral stenosis set later narrows the valve and not the whole heart.
 */
export function annulusOf(models: any): number {
  const d = Number(models?.LA_LV?.diameter);
  if (d > 0) return d;
  // an older saved state without valve sizes: take its LV as filled to the usual average
  const v = Number(models?.LV?.vol);
  return v > 0 ? Math.cbrt(v * 1e6) / (REF.lv * 0.87) : 12;
}
/** How much the patient was scaled since: the annulus grows along. */
export const scalingOf = (read: Read) => read(SCALING) || 1;

/** How this patient's heart is built: from the connections that are open, not from the scenario's name. */
export interface Build {
  anatomy: Anatomy;
  pulmonaryAtresia: boolean;
  arch: Arch;
  pvcCardiac: boolean; // tapvc: drains into the right atrium (Darling type II) rather than a systemic vein
  pvcInfra: boolean; // tapvc: drains DOWN, below the diaphragm (Darling type III), into the portal vein or the IVC
  centralPa: boolean; // false: the central pulmonary arteries are absent (PA-VSD fed by collaterals only)
}
export function buildOf(models: any): Build {
  const open = (m: string) => !!models?.[m]?.is_enabled && !models[m].no_flow;
  // TAPVC is read from the anomalous channel rather than from which valves are open, because the
  // lesion is upstream of every chamber: all four of them and all four valves are normal. A
  // PulmonaryVenousConnection model that is enabled IS the lesion. It is checked first because it can
  // in principle sit on top of another anatomy, and the pulmonary venous side is what the view then
  // has to show.
  const anatomy: Anatomy = models?.Tapvc?.is_enabled
    ? "tapvc"
    : !open("LV_AA") && !open("RV_AA")
      ? "hlhs"
      : open("RV_AA")
        ? "tof"
        : // pulmonary atresia with an intact septum: the RV has no way out at all - no valve, no overriding
          // aorta, no VSD - so only the tricuspid valve, backwards
          !open("RV_PA") && !(Number(models?.Shunts?.diameter_vsd) > 0)
          ? "paivs"
          : "normal";
  // The arch is read the same way, from the model rather than from the scenario's name: a Coarctation
  // model means a shelf of ductal tissue at the isthmus, an isthmus that carries no flow means the arch
  // is interrupted.
  const arch: Arch = models?.AAR_AD?.no_flow === true ? "interrupted" : models?.Coarctation?.is_enabled ? "coarctation" : "normal";
  // Which Darling type, from the channel's declared outlet. A connection that empties into the right
  // atrium is the cardiac type (through the coronary sinus, or straight into the atrium); anything
  // that empties below the diaphragm - the portal vein, or the inferior cava itself - is the
  // infracardiac type; anything else is a systemic vein above the heart and so the supracardiac route. The outlet is read as a NAME rather than
  // from the resistor's comp_to, which is an object reference by the time the model is running and
  // does not survive the trip to this side.
  const outlet = String(models?.Tapvc?.outlet ?? "");
  return {
    anatomy,
    pulmonaryAtresia: (anatomy === "tof" || anatomy === "paivs") && !open("RV_PA"),
    arch,
    pvcCardiac: anatomy === "tapvc" && ["RAIVCI", "RASVC", "RA"].includes(outlet),
    pvcInfra: anatomy === "tapvc" && ["PORTAL", "IVCI", "IVC"].includes(outlet),
    // absent central pulmonary arteries: the scenario switches their branch vessels off
    centralPa: models?.PAAL?.is_enabled !== false || models?.PAAR?.is_enabled !== false,
  };
}

/** Why this patient has no heart view, or "" when it has one. */
export function heartViewSupport(models: any): string {
  return models?.LV && models?.RV && models?.LV_AA ? "" : "This patient has no heart with four chambers.";
}
