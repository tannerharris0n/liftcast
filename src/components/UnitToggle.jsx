import { useState, useEffect } from 'react';
import { getWeightUnit, setWeightUnit } from '../lib/units.js';

/**
 * Compact two-state toggle for lb/kg preference.
 * Writes to localStorage. Components reading `getWeightUnit()` should
 * also listen for the custom `liftcast:unitchange` event to update live.
 */
export default function UnitToggle({ className = '' }) {
  const [unit, setUnitState] = useState(() => getWeightUnit());

  useEffect(() => {
    const handler = () => setUnitState(getWeightUnit());
    window.addEventListener('liftcast:unitchange', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('liftcast:unitchange', handler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  function flip(target) {
    if (target === unit) return;
    setWeightUnit(target);
    setUnitState(target);
    window.dispatchEvent(new CustomEvent('liftcast:unitchange'));
  }

  return (
    <div
      className={
        'inline-flex items-center text-xs rounded-lg overflow-hidden border border-border ' +
        className
      }
      role="group"
      aria-label="Weight units"
    >
      <button
        type="button"
        onClick={() => flip('lb')}
        className={
          'px-2.5 py-1 transition-colors ' +
          (unit === 'lb'
            ? 'bg-accent text-bg font-semibold'
            : 'bg-bg-raised text-text-muted hover:text-text')
        }
        aria-pressed={unit === 'lb'}
      >
        lb
      </button>
      <button
        type="button"
        onClick={() => flip('kg')}
        className={
          'px-2.5 py-1 transition-colors ' +
          (unit === 'kg'
            ? 'bg-accent text-bg font-semibold'
            : 'bg-bg-raised text-text-muted hover:text-text')
        }
        aria-pressed={unit === 'kg'}
      >
        kg
      </button>
    </div>
  );
}
