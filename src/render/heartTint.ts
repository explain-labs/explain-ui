// Reading engine values by path, and the O2 content that colours each part of the heart view.

/** Reads one value by dot-path; NaN when the model does not have it. */
export type Read = (path: string) => number;

// the compartment that colours each part
export const TINT_SOURCE = {
  lv: ["LV"], rv: ["RV"], la: ["LA"], ra: ["RAIVCI", "RASVC"], ao: ["AA"], pa: ["PA"], svc: ["SVC"], ivc: ["IVCI"], pv: ["PV"],
  // The descending aorta is coloured from AD, not AA. In a normal patient the two are the same blood, but
  // below an arch obstruction the lower body is fed through the duct, and then it is not: that difference
  // IS the differential cyanosis, so the drawing has to be able to show it.
  ad: ["AD"],
} as const;
export type TintKey = keyof typeof TINT_SOURCE;
export const TINT_KEYS = Object.keys(TINT_SOURCE) as TintKey[];

/** O2 saturation (fraction) of a part, as AnimationPacker.tintOf: O2 content over haemoglobin. */
export function saturation(key: TintKey, read: Read): number {
  let sum = 0;
  let n = 0;
  for (const m of TINT_SOURCE[key]) {
    const s = read(`${m}.to2`) / read(`${m}.solutes.hemoglobin`);
    if (!Number.isFinite(s)) continue;
    sum += s;
    n++;
  }
  return n ? sum / n : NaN;
}
