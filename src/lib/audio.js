/**
 * Audio cues for rest timers. Gym-timer style: three short high beeps for
 * countdown at T-3/T-2/T-1, one long lower beep at T-0.
 *
 * Everything generated via Web Audio API - no audio file assets, no network
 * preload. The AudioContext is lazy-initialized on first use because some
 * browsers suspend it until user gesture; subsequent plays reuse it.
 *
 * User preferences (enabled, volume) persist in localStorage per-device.
 * Two preferences (phone and monitor) can independently mute.
 */

const STORAGE_KEY_ENABLED = 'liftcast.audio.enabled';
const STORAGE_KEY_VOLUME = 'liftcast.audio.volume';

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

/** Read enabled preference. Default: true. */
export function isAudioEnabled() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ENABLED);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setAudioEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY_ENABLED, String(Boolean(enabled)));
  } catch {
    // Storage might be blocked; silently no-op
  }
}

/** Volume 0.0-1.0. Default 0.6. */
export function getAudioVolume() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VOLUME);
    if (raw === null) return 0.6;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0 || v > 1) return 0.6;
    return v;
  } catch {
    return 0.6;
  }
}

export function setAudioVolume(vol) {
  try {
    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
    localStorage.setItem(STORAGE_KEY_VOLUME, String(clamped));
  } catch {
    // no-op
  }
}

// ---------------------------------------------------------------------------
// AudioContext singleton
// ---------------------------------------------------------------------------

let ctx = null;
function getContext() {
  if (!ctx) {
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    } catch (err) {
      console.warn('[audio] AudioContext unavailable', err);
      return null;
    }
  }
  // iOS / some browsers suspend the context until user gesture. Try to
  // resume; if it fails we just return a probably-silent context.
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * Unlock audio on user gesture. Browsers require at least one user-initiated
 * play() or resume() before auto-triggered tones will produce sound. Call
 * this from any click/tap handler on mount to prime the pipe.
 */
export function unlockAudio() {
  const c = getContext();
  if (!c) return;
  if (c.state === 'suspended') {
    c.resume().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Low-level: single beep
// ---------------------------------------------------------------------------

/**
 * Play a sine-wave tone at the given frequency for the given duration.
 * Uses a short attack/release envelope to avoid click/pop artifacts.
 */
function playTone({ frequency, durationMs, volume = 0.6, delayMs = 0 }) {
  const c = getContext();
  if (!c) return;

  const startAt = c.currentTime + delayMs / 1000;
  const durationSec = durationMs / 1000;

  const osc = c.createOscillator();
  const gain = c.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, startAt);

  // Linear attack/release envelope
  const attack = 0.005; // 5ms
  const release = 0.03; // 30ms
  const peak = Math.max(0, Math.min(1, volume));

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peak, startAt + attack);
  gain.gain.linearRampToValueAtTime(peak, startAt + durationSec - release);
  gain.gain.linearRampToValueAtTime(0.0001, startAt + durationSec);

  osc.connect(gain);
  gain.connect(c.destination);

  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.05);
}

// ---------------------------------------------------------------------------
// Public cues
// ---------------------------------------------------------------------------

/**
 * Short high beep for the T-3, T-2, T-1 countdown marks.
 * 800Hz sine, ~120ms.
 */
export function playCountdownBeep() {
  if (!isAudioEnabled()) return;
  playTone({ frequency: 800, durationMs: 120, volume: getAudioVolume() });
}

/**
 * Long low beep for T-0 (rest is over, start the set).
 * 400Hz sine, ~500ms, louder than countdown beeps.
 */
export function playGoBeep() {
  if (!isAudioEnabled()) return;
  playTone({
    frequency: 400,
    durationMs: 500,
    volume: Math.min(1, getAudioVolume() * 1.15)
  });
}

/**
 * Test cue used in the audio settings panel. Plays the full sequence.
 * User pressing this also satisfies the gesture-unlock requirement.
 */
export function playTestSequence() {
  unlockAudio();
  const vol = getAudioVolume();
  // Force audio-on for the test even if user has it disabled - they're
  // explicitly testing
  playTone({ frequency: 800, durationMs: 120, volume: vol, delayMs: 0 });
  playTone({ frequency: 800, durationMs: 120, volume: vol, delayMs: 500 });
  playTone({ frequency: 800, durationMs: 120, volume: vol, delayMs: 1000 });
  playTone({
    frequency: 400,
    durationMs: 500,
    volume: Math.min(1, vol * 1.15),
    delayMs: 1500
  });
}
