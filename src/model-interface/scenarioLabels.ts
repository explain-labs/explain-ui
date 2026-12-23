// What a scenario is CALLED where a user sees it.
//
// Scenario keys are filenames: short, stable identifiers that the engine's generators and probes,
// the lesson configs, saved startup states and the bot host all refer to. They are not names a
// clinician can read - "iaa" and "tof_pa" mean nothing to anyone who did not build them - so the
// picker and the header show the label from this map instead, and the key is never renamed.
//
// A scenario with no entry here falls back to its own key, so a newly added one shows up as a key
// rather than vanishing from the list. If you add a scenario, add its label here too.
export const SCENARIO_LABELS: Record<string, string> = {
  term_neonate_1h: "Healthy term neonate, 1 h",
  term_neonate_12h: "Healthy term neonate, 12 h",
  term_neonate_24h: "Healthy term neonate, 24 h",
  term_neonate_72h: "Healthy term neonate, 72 h",

  fetus_24wk: "Fetus, 24 weeks",
  fetus_30wk: "Fetus, 30 weeks",
  fetus_36wk: "Fetus, 36 weeks",

  adult_female: "Adult woman, non-pregnant",
  adult_female_pregnant_24wk: "Pregnant woman, 24 weeks",
  adult_female_pregnant_30wk: "Pregnant woman, 30 weeks",
  adult_female_pregnant_36wk: "Pregnant woman, 36 weeks",
  adult_male: "Adult man",

  // congenital heart disease
  tof_pink: 'Tetralogy of Fallot, "pink" (mild)',
  tof: "Tetralogy of Fallot, moderate obstruction",
  tof_severe: "Tetralogy of Fallot, severe (cyanotic)",
  tof_pa: "Tetralogy of Fallot with pulmonary atresia",
  hlhs: "Hypoplastic left heart syndrome",
  coarctation: "Critical coarctation of the aorta",
  iaa: "Interrupted aortic arch (type B) with VSD",
  tapvc: "TAPVC, supracardiac, unobstructed",
  tapvc_obstructed: "TAPVC, supracardiac, obstructed",
  tapvc_cardiac: "TAPVC, cardiac, via coronary sinus",
  tapvc_infracardiac: "TAPVC, infracardiac, ductus venosus open",
  tapvc_infracardiac_obstructed: "TAPVC, infracardiac, obstructed (ductus venosus closed)",
  paivs: "Pulmonary atresia, intact septum, tripartite RV",
  paivs_small_rv: "Pulmonary atresia, intact septum, small RV",
  pavsd_mapca_duct: "Pulmonary atresia, VSD, MAPCAs + duct (dual supply)",
  pavsd_mapca: "Pulmonary atresia, VSD, MAPCAs only",
};

/** The name to show for a scenario key, or the key itself when it has no label. */
export function scenarioLabel(key: string): string {
  return SCENARIO_LABELS[key] ?? key;
}
