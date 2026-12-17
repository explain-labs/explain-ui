import { t, type L10n, type Lang } from "@/lessons/i18n";

// Full names for diagram component/connector names. Used as the caption when a
// lesson step highlights a name (connectors carry no caption of their own; a
// step's `diagramLabels` overrides these), as the hover/tap tooltip on the lesson
// diagram, and for the abbreviation list in its legend. Names are the
// diagram_definition component keys of the neonatal scenarios.
export const DIAGRAM_LABELS: Record<string, L10n> = {
  // heart
  LA: { nl: "Linkeratrium", en: "Left atrium" },
  RA: { nl: "Rechteratrium", en: "Right atrium" },
  LV: { nl: "Linkerventrikel", en: "Left ventricle" },
  RV: { nl: "Rechterventrikel", en: "Right ventricle" },
  // great arteries + lungs
  AA: { nl: "Aorta ascendens", en: "Ascending aorta" },
  AAR: { nl: "Aortaboog", en: "Aortic arch" },
  AD: { nl: "Aorta descendens", en: "Descending aorta" },
  PA: { nl: "A. pulmonalis", en: "Pulmonary artery" },
  LPA: { nl: "Linker a. pulmonalis", en: "Left pulmonary artery" },
  RPA: { nl: "Rechter a. pulmonalis", en: "Right pulmonary artery" },
  LL: { nl: "Linkerlong", en: "Left lung" },
  RL: { nl: "Rechterlong", en: "Right lung" },
  PV: { nl: "Longvenen", en: "Pulmonary veins" },
  SVC: { nl: "V. cava superior", en: "Superior vena cava" },
  IVCI: { nl: "V. cava inferior", en: "Inferior vena cava" },
  // organ beds and the lumped rest of the body (term_neonate diagrams)
  BR: { nl: "Hersenen", en: "Brain" },
  COR: { nl: "Kransslagaders", en: "Coronary arteries" },
  KID: { nl: "Nieren", en: "Kidneys" },
  INT: { nl: "Darmen", en: "Intestines" },
  LS: { nl: "Lever en milt", en: "Liver and spleen" },
  RUB: { nl: "Rest van het bovenlichaam", en: "Rest of the upper body" },
  RLB: { nl: "Rest van het onderlichaam", en: "Rest of the lower body" },
  VUB: { nl: "Venen van het bovenlichaam", en: "Veins of the upper body" },
  VLB: { nl: "Venen van het onderlichaam", en: "Veins of the lower body" },
  // valves
  LA_LV: { nl: "Mitralisklep", en: "Mitral valve" },
  RA_RV: { nl: "Tricuspidalisklep", en: "Tricuspid valve" },
  LV_AA: { nl: "Aortaklep", en: "Aortic valve" },
  RV_PA: { nl: "Pulmonalisklep", en: "Pulmonary valve" },
  // shunts
  DA: { nl: "Ductus arteriosus", en: "Ductus arteriosus" },
  FO: { nl: "Foramen ovale", en: "Foramen ovale" },
  VSD: { nl: "VSD", en: "VSD" },
};

// the table in one language: component name → full name
export function diagramNames(lang: Lang): Record<string, string> {
  return Object.fromEntries(Object.entries(DIAGRAM_LABELS).map(([k, v]) => [k, t(v, lang)]));
}
