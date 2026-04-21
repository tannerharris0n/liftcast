/**
 * Weight unit preferences and conversions.
 *
 * Database stores everything in kg (canonical). The UI displays in the
 * user's preferred unit (lbs by default). This library handles conversion
 * and localStorage persistence per-device.
 */

const STORAGE_KEY_UNIT = 'liftcast.weight.unit';
const KG_PER_LB = 0.45359237;

/** Returns 'lb' or 'kg'. Default: lb. */
export function getWeightUnit() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_UNIT);
    if (raw === 'kg' || raw === 'lb') return raw;
    return 'lb';
  } catch {
    return 'lb';
  }
}

export function setWeightUnit(unit) {
  if (unit !== 'kg' && unit !== 'lb') return;
  try {
    localStorage.setItem(STORAGE_KEY_UNIT, unit);
  } catch {
    // no-op
  }
}

/** Convert kg to the user's display unit. */
export function kgToDisplay(kg, unit) {
  const u = unit || getWeightUnit();
  if (kg == null || kg === '') return null;
  const num = Number(kg);
  if (!Number.isFinite(num)) return null;
  if (u === 'kg') return num;
  return num / KG_PER_LB;
}

/** Convert display unit to kg for storage. */
export function displayToKg(val, unit) {
  const u = unit || getWeightUnit();
  if (val == null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  if (u === 'kg') return num;
  return num * KG_PER_LB;
}

/** Format a kg value for display with unit label. Rounds sensibly. */
export function formatWeight(kg, unit, { showUnit = true, decimals = null } = {}) {
  const u = unit || getWeightUnit();
  const val = kgToDisplay(kg, u);
  if (val == null) return showUnit ? '— ' + u : '—';
  // Default: 0 decimals for lb (they come in 5lb jumps usually), 1 for kg
  const d = decimals != null ? decimals : (u === 'lb' ? 0 : 1);
  const formatted = val.toFixed(d);
  return showUnit ? formatted + ' ' + u : formatted;
}

/** Round a lb value to a realistic increment (5 lb jumps for barbells, 2.5 for dumbbells). */
export function roundToPlate(lb, increment = 5) {
  if (lb == null) return null;
  return Math.round(Number(lb) / increment) * increment;
}

/** Round a kg value to a realistic increment (2.5 kg default). */
export function roundToKgPlate(kg, increment = 2.5) {
  if (kg == null) return null;
  return Math.round(Number(kg) / increment) * increment;
}

export const CONSTANTS = {
  KG_PER_LB,
  LB_PER_KG: 1 / KG_PER_LB
};
