// Published crop constants. Every row says where it comes from; see docs/SOURCES.md.
//
// KE, CW, CH, CQ: seed viability constants, as tabulated in the viabilitymetrics R package.
// isolationM: "minimum isolation distance for home use", Organic Seed Alliance (2010),
//   A Seed Saving Guide for Gardeners and Farmers, crop chart, feet converted at 0.3048.
// plants: "minimum population size for genetic maintenance" in the same chart. Where the
//   chart gives a range (10 - 20), the upper end is used.
// m2PerPlant: planting space. NOT from the guide: an assumption of this project.

const FOOT = 0.3048;

export const CROPS = {
  "Lactuca sativa": {
    name: "Lettuce", shape: "lettuce", KE: 7.938, CW: 5.25, CH: 0.0329, CQ: 0.000478,
    constantsFrom: "Ellis et al. 1989", isolationFeet: 10, plants: 20, m2PerPlant: 0.09, seasons: 1,
  },
  "Phaseolus vulgaris": {
    name: "Common bean", shape: "bean", KE: 9.09, CW: 4.761, CH: 0.0329, CQ: 0.000478,
    constantsFrom: "Ellis et al. 1990", isolationFeet: 10, plants: 20, m2PerPlant: 0.06, seasons: 1,
  },
  "Vigna unguiculata": {
    name: "Cowpea", shape: "cowpea", KE: 9.401, CW: 5.118, CH: 0.0329, CQ: 0.000478,
    constantsFrom: "Ellis et al. 1982, Dickie et al. 1990", isolationFeet: 160, plants: 40, m2PerPlant: 0.09, seasons: 1,
  },
  "Cucurbita pepo": {
    name: "Squash", shape: "squash", KE: 6.913, CW: 3.604, CH: 0.04, CQ: 0.0004,
    constantsFrom: "Hong et al. 1996", isolationFeet: 1600, plants: 20, m2PerPlant: 1, seasons: 1,
  },
  "Zea mays": {
    name: "Maize", shape: "maize", KE: 8.579, CW: 4.91, CH: 0.0329, CQ: 0.000478,
    constantsFrom: "Hong et al. 1996", isolationFeet: 1600, plants: 200, m2PerPlant: 0.18, seasons: 1,
  },
  "Allium cepa": {
    name: "Onion", shape: "onion", KE: 6.975, CW: 3.47, CH: 0.04, CQ: 0.000428,
    constantsFrom: "Ellis and Roberts 1981", isolationFeet: 1600, plants: 200, m2PerPlant: 0.03, seasons: 2,
  },
  "Beta vulgaris": {
    name: "Beet", shape: "beet", KE: 8.943, CW: 4.723, CH: 0.0329, CQ: 0.000478,
    constantsFrom: "Ellis et al. 1990", isolationFeet: 3200, plants: 80, m2PerPlant: 0.18, seasons: 2,
  },
};

for (const crop of Object.values(CROPS)) {
  crop.isolationM = crop.isolationFeet * FOOT;
  crop.areaM2 = Math.round(crop.plants * crop.m2PerPlant * 10) / 10;
  Object.freeze(crop);
}

export const SPECIES = Object.keys(CROPS);

/** FAO/IPGRI Genebank Standards (1994), paragraph 37: regenerate at 85% of the initial value. */
export const REGENERATE_AT = 0.85;

/** Assumption of this project: seven of ten living seeds become a plant that sets seed. */
export const ESTABLISHMENT = 0.7;

export function cropOf(species) {
  const crop = Object.hasOwn(CROPS, species) ? CROPS[species] : null;
  if (!crop) throw new Error(`No published constants for "${String(species).slice(0, 60)}".`);
  return crop;
}

/** Living seeds needed to raise the minimum population. */
export function seedsNeeded(species) {
  return Math.ceil(cropOf(species).plants / ESTABLISHMENT);
}
