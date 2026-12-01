/**
 * Acoustic Wooden Chess Sound Engine (Web Audio API + Mobile Haptics)
 * Synthesizes realistic, zero-latency wooden board impacts with subtle pitch
 * variation so consecutive moves feel tactile and organic rather than robotic.
 */

let audioCtx = null;
let noiseBuffer = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return noiseBuffer;
}

function jitter(base, pct = 0.04) {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

/**
 * Plays a crisp wooden piece-on-board thock at `when` (AudioContext time).
 */
function triggerWoodTap(ctx, when, {
  bodyFreq = 220,
  endFreq = 92,
  bodyGain = 0.34,
  bodyDecay = 0.055,
  clickFreq = 1450,
  clickGain = 0.22,
  clickDecay = 0.018,
} = {}) {
  const fStart = jitter(bodyFreq, 0.04);
  const fEnd = jitter(endFreq, 0.04);

  // 1. Hollow wooden board body resonance
  const osc = ctx.createOscillator();
  const bodyAmp = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(fStart, when);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), when + bodyDecay);

  bodyAmp.gain.setValueAtTime(0.0001, when);
  bodyAmp.gain.linearRampToValueAtTime(bodyGain, when + 0.002);
  bodyAmp.gain.exponentialRampToValueAtTime(0.0001, when + bodyDecay + 0.015);

  osc.connect(bodyAmp);
  bodyAmp.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + bodyDecay + 0.03);

  // 2. Crisp transient wooden click (bandpassed short noise burst)
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(jitter(clickFreq, 0.06), when);
  filter.Q.setValueAtTime(2.4, when);

  const clickAmp = ctx.createGain();
  clickAmp.gain.setValueAtTime(clickGain, when);
  clickAmp.gain.exponentialRampToValueAtTime(0.0001, when + clickDecay);

  noise.connect(filter);
  filter.connect(clickAmp);
  clickAmp.connect(ctx.destination);
  noise.start(when);
  noise.stop(when + clickDecay + 0.01);
}

function triggerTone(ctx, when, freq, { gain = 0.14, decay = 0.28, type = "sine" } = {}) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);

  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(gain, when + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + decay);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + decay + 0.02);
}

export function triggerHaptic(kind = "move") {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    if (kind === "capture") navigator.vibrate([12, 18, 10]);
    else if (kind === "check") navigator.vibrate([18, 30, 18]);
    else if (kind === "end") navigator.vibrate([22, 40, 28]);
    else if (kind === "vipWin") navigator.vibrate([25, 45, 25, 45, 40]);
    else if (kind === "error") navigator.vibrate([10, 20, 10]);
    else navigator.vibrate(7);
  } catch {
    // Ignore on unsupported browsers
  }
}

export function playChessSound(name, { enabled = true, haptic = true } = {}) {
  if (haptic) triggerHaptic(name);
  if (!enabled) return;

  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  switch (name) {
    case "move":
      triggerWoodTap(ctx, now, {
        bodyFreq: 215,
        endFreq: 95,
        bodyGain: 0.34,
        bodyDecay: 0.052,
        clickFreq: 1380,
        clickGain: 0.2,
      });
      break;

    case "capture":
      triggerWoodTap(ctx, now, {
        bodyFreq: 270,
        endFreq: 82,
        bodyGain: 0.42,
        bodyDecay: 0.068,
        clickFreq: 2100,
        clickGain: 0.34,
        clickDecay: 0.024,
      });
      // Subtle secondary knock of captured piece
      triggerWoodTap(ctx, now + 0.032, {
        bodyFreq: 160,
        endFreq: 75,
        bodyGain: 0.16,
        bodyDecay: 0.04,
        clickFreq: 980,
        clickGain: 0.12,
        clickDecay: 0.014,
      });
      break;

    case "castle":
      triggerWoodTap(ctx, now, {
        bodyFreq: 210,
        endFreq: 92,
        bodyGain: 0.32,
        clickFreq: 1350,
        clickGain: 0.2,
      });
      triggerWoodTap(ctx, now + 0.095, {
        bodyFreq: 245,
        endFreq: 105,
        bodyGain: 0.34,
        clickFreq: 1520,
        clickGain: 0.22,
      });
      break;

    case "check":
      triggerWoodTap(ctx, now, {
        bodyFreq: 240,
        endFreq: 100,
        bodyGain: 0.28,
        clickFreq: 1650,
        clickGain: 0.22,
      });
      triggerTone(ctx, now + 0.01, 587.33, { gain: 0.12, decay: 0.24, type: "triangle" });
      triggerTone(ctx, now + 0.01, 880, { gain: 0.08, decay: 0.2, type: "sine" });
      break;

    case "error":
      triggerTone(ctx, now, 165, { gain: 0.14, decay: 0.08, type: "triangle" });
      triggerTone(ctx, now + 0.075, 130, { gain: 0.12, decay: 0.09, type: "triangle" });
      break;

    case "end":
      triggerTone(ctx, now, 523.25, { gain: 0.13, decay: 0.22, type: "triangle" });
      triggerTone(ctx, now + 0.11, 659.25, { gain: 0.14, decay: 0.26, type: "triangle" });
      triggerTone(ctx, now + 0.22, 783.99, { gain: 0.16, decay: 0.42, type: "triangle" });
      break;

    case "vipWin": {
      // Triumphant warm major9 arpeggio + celebratory sparkle chimes
      const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
      notes.forEach((freq, i) => {
        triggerTone(ctx, now + i * 0.085, freq, {
          gain: 0.14,
          decay: i === notes.length - 1 ? 0.65 : 0.28,
          type: "triangle",
        });
      });
      [1567.98, 1975.53, 2093.0].forEach((freq, i) => {
        triggerTone(ctx, now + 0.48 + i * 0.14, freq, {
          gain: 0.085,
          decay: 0.45,
          type: "sine",
        });
      });
      break;
    }

    default:
      triggerWoodTap(ctx, now);
  }
}

export function unlockAudioOnGesture() {
  if (typeof window === "undefined") return;
  const unlock = () => {
    getCtx();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { passive: true, once: true });
  window.addEventListener("keydown", unlock, { passive: true, once: true });
}
