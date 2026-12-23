// Seed ageing: the improved viability equation of Ellis and Roberts (1980).
//
//   v = Ki - p / sigma,   log10(sigma) = KE - CW*log10(m) - CH*t - CQ*t^2
//
// v and Ki are viabilities in probits (normal equivalent deviates, NOT the old "probit + 5"),
// p is the storage period in DAYS, m the seed moisture content in percent of FRESH weight,
// t the storage temperature in degrees Celsius. sigma is the number of days in which
// viability falls by one probit. References are in docs/SOURCES.md.

const DAY_MS = 86400000;

/** Standard normal cumulative distribution (W. J. Cody style erfc series, error below 1e-12). */
export function normalCdf(x) {
  if (x < -38) return 0;
  if (x > 38) return 1;
  const a = Math.abs(x);
  let tail;
  if (a < 5) {
    // Series for the area between 0 and a.
    let term = a;
    let sum = a;
    for (let k = 1; k < 200; k += 1) {
      term *= (a * a) / (2 * k + 1);
      sum += term;
      if (term < sum * 1e-16) break;
    }
    tail = 0.5 - sum * Math.exp(-0.5 * a * a) / Math.sqrt(2 * Math.PI);
  } else {
    // Continued fraction for the upper tail.
    let f = 0;
    for (let k = 60; k > 0; k -= 1) f = k / (a + f);
    tail = Math.exp(-0.5 * a * a) / (Math.sqrt(2 * Math.PI) * (a + f));
  }
  return x > 0 ? 1 - tail : tail;
}

/** Inverse of normalCdf: a proportion (0 to 1, exclusive) to probits. */
export function probit(p) {
  if (!(p > 0 && p < 1)) throw new RangeError("probit needs a proportion between 0 and 1.");
  let low = -10;
  let high = 10;
  for (let k = 0; k < 80; k += 1) {
    const mid = (low + high) / 2;
    if (normalCdf(mid) < p) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** Days for viability to fall by one probit, at moisture m (% fresh weight) and t (deg C). */
export function sigmaDays(constants, moisture, celsius) {
  const { KE, CW, CH, CQ } = constants;
  if (!(moisture > 0)) throw new RangeError("Moisture content must be above 0%.");
  return 10 ** (KE - CW * Math.log10(moisture) - CH * celsius - CQ * celsius * celsius);
}

export function daysBetween(from, to) {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

/**
 * Predicted germination (0 to 1) on a date, starting from the last germination test.
 * A test of 100% has no finite probit, so tests are read as at most 99.5% (one half seed
 * in a hundred), and at least 0.5%.
 */
export function germinationOn(lot, constants, date) {
  const tested = Math.min(0.995, Math.max(0.005, lot.test.germination));
  const days = Math.max(0, daysBetween(lot.test.date, date));
  const sigma = sigmaDays(constants, lot.store.moisture, lot.store.celsius);
  return normalCdf(probit(tested) - days / sigma);
}
