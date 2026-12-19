// Dutch for the texts of the heart view, by their English text. The abbreviations in the picture are the
// same in both languages, as in the circulation diagram.
export type HeartLang = "en" | "nl";

export const HEART_NL: Record<string, string> = {
  Pressures: "Drukken",
  Saturations: "Saturaties",
  Flows: "Stromen",
  ECG: "ECG",
  "mmHg. Ventricles: systolic/end-diastolic. Arteries: systolic/diastolic (mean). Atria: (mean)":
    "mmHg. Ventrikels: systolisch/einddiastolisch. Arteriën: systolisch/diastolisch (gemiddeld). Atria: (gemiddeld)",
  "O2 saturation, %": "O2-saturatie, %",
  "Outputs of the last beat; shunts averaged over the last 5 seconds":
    "Output van de laatste slag; shunts gemiddeld over de laatste 5 seconden",
  "ECG with the phase of the left ventricle, in HLHS of the right":
    "ECG met de fase van de linkerventrikel, bij HLHS van de rechter",
  Filling: "Vulling",
  "Isovolumic contraction": "Isovolumetrische contractie",
  Ejection: "Ejectie",
  "Isovolumic relaxation": "Isovolumetrische relaxatie",
  "LV to aorta": "LV naar aorta",
  "RV to aorta": "RV naar aorta",
  "RV to PA": "RV naar PA",
  "LV output": "LV-output",
  "RV output": "RV-output",
  Duct: "Ductus",
  "Foramen ovale": "Foramen ovale",
  VSD: "VSD",
  "Qp:Qs": "Qp:Qs",
  ECMO: "ECMO",
  "Loading the patient": "Patiënt laden",
  "This patient has no heart with four chambers.": "Deze patiënt heeft geen hart met vier holtes.",
  "Animated heart": "Bewegend hart",
  "ECG with the phase of the heart": "ECG met de fase van het hart",
  "Phases of the heart cycle": "Fasen van de hartcyclus",
  "Read-outs": "Meetwaarden",
};
export const heartText = (text: string, lang: HeartLang) => (lang === "nl" ? (HEART_NL[text] ?? text) : text);
