import { FLOW_PATHS } from "./heartStreams";
import { MONITOR_PATHS, SO2_PATHS } from "./heartReadouts";
import { TINT_KEYS, TINT_SOURCE, type Read } from "./heartTint";
import { septumOf, sizeOf, REF, type HeartShape } from "./heartGeometry";

// Which engine values the heart view reads, and how they become a shape and colours.

const VOLUMES = ["LV", "RV", "LA", "RAIVCI", "RASVC", "AA", "PA"];
const VALVES = ["LA_LV", "RAIVCI_RV", "RASVC_RV", "RV_PA", "LV_AA"];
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
const SCALING = "LA_LV.diameter_factor_scaling_ps";
export const SLOW_PATHS: string[] = [
  ...new Set(TINT_KEYS.flatMap((k) => TINT_SOURCE[k].flatMap((m) => [`${m}.to2`, `${m}.solutes.hemoglobin`]))),
  DUCT_AO, DUCT_PA, FO, VSD,
  ...SO2_PATHS,
  ...MONITOR_PATHS,
  SCALING,
];
export type Shunts = Pick<HeartShape, "ductAo" | "ductPa" | "fo" | "vsd">;
/** Sizes of the shunts, relative to the annulus like everything else. */
export function shuntsOf(read: Read, annulusMm: number): Shunts {
  const d = (p: string) => (annulusMm > 0 ? Math.max(0, read(p) || 0) / annulusMm : 0);
  return { ductAo: d(DUCT_AO), ductPa: d(DUCT_PA), fo: d(FO), vsd: d(VSD) };
}

export function shapeOf(read: Read, annulusMm: number, shunts: Shunts): HeartShape {
  const size = (...m: string[]) => sizeOf(m.reduce((s, k) => s + read(`${k}.vol`), 0), annulusMm);
  const z = (m: string) => read(`${m}.zeta`) || 0;
  return {
    ...shunts,
    lv: size("LV"),
    rv: size("RV"),
    la: size("LA"),
    ra: size("RAIVCI", "RASVC"),
    ao: size("AA"),
    pa: size("PA"),
    septum: septumOf(read("IVS.vol_spt") || 0, annulusMm),
    mitral: z("LA_LV"),
    tricuspid: Math.max(z("RAIVCI_RV"), z("RASVC_RV")),
    aortic: z("LV_AA"),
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

/** Why this patient has no heart view, or "" when it has one. */
export function heartViewSupport(models: any): string {
  if (!models?.LV || !models?.RV || !models?.LV_AA) return "This patient has no heart with four chambers.";
  if (models.RV_AA?.is_enabled) return "The heart view does not show an overriding aorta yet.";
  if (!models.LV_AA.is_enabled) return "The heart view does not show a hypoplastic left heart yet.";
  return "";
}
