import { useState, useEffect } from 'react';
import {
  isAudioEnabled,
  setAudioEnabled,
  getAudioVolume,
  setAudioVolume,
  playTestSequence,
  unlockAudio
} from '../lib/audio.js';

/**
 * Compact audio preferences control. Speaker icon that expands to show
 * a mute toggle, volume slider, and test button. Persists to localStorage.
 */
export default function AudioSettings({ className = '' }) {
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(() => isAudioEnabled());
  const [volume, setVolume] = useState(() => getAudioVolume());

  // Prime the audio context on any interaction with this panel so the
  // first real cue during a workout isn't blocked by autoplay policy.
  useEffect(() => {
    if (open) unlockAudio();
  }, [open]);

  function toggleEnabled() {
    const next = !enabled;
    setEnabled(next);
    setAudioEnabled(next);
    if (next) unlockAudio();
  }

  function changeVolume(v) {
    const num = Number(v);
    setVolume(num);
    setAudioVolume(num);
  }

  return (
    <div className={'relative ' + className}>
      <button
        onClick={() => setOpen((o) => !o)}
        className={`p-2 rounded-lg hover:bg-bg-raised transition-colors ${enabled ? 'text-text' : 'text-text-dim'}`}
        aria-label={enabled ? 'Audio enabled' : 'Audio muted'}
        title={enabled ? 'Audio cues on' : 'Audio cues muted'}
      >
        {enabled ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/>
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
            <line x1="23" y1="9" x2="17" y2="15"/>
            <line x1="17" y1="9" x2="23" y2="15"/>
          </svg>
        )}
      </button>

      {open && (
        <>
          {/* Click-away layer */}
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />

          <div className="absolute right-0 top-full mt-2 z-40 w-72 card p-4 border-border">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="font-semibold text-sm">Rest timer audio</div>
                <div className="text-text-muted text-xs">Beeps at 3, 2, 1, go</div>
              </div>
              <button
                onClick={toggleEnabled}
                className={`w-10 h-6 rounded-full transition-colors relative ${enabled ? 'bg-accent' : 'bg-bg-raised'}`}
                aria-label="Toggle audio cues"
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${enabled ? 'left-[18px]' : 'left-0.5'}`}
                />
              </button>
            </div>

            <div className={`transition-opacity ${enabled ? 'opacity-100' : 'opacity-40'}`}>
              <label className="block text-xs text-text-muted mb-1">
                Volume · {Math.round(volume * 100)}%
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) => changeVolume(e.target.value)}
                disabled={!enabled}
                className="w-full accent-accent"
              />

              <button
                onClick={playTestSequence}
                disabled={!enabled}
                className="btn-secondary w-full text-sm mt-3"
              >
                Test sound
              </button>
            </div>

            <div className="text-text-dim text-xs mt-3 pt-3 border-t border-border-subtle">
              Saved per-device. Phone and monitor independent.
            </div>
          </div>
        </>
      )}
    </div>
  );
}
