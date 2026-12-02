// All sound is synthesised with Web Audio: no audio files, no network. The engine is two
// detuned oscillators through a low-pass filter, its pitch following the car's speed; skids
// are filtered noise; the countdown, checkpoints and the finish fanfare are short beeps.
// Everything is created lazily on the first user gesture, so the page never needs autoplay
// permission up front.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;
  let skidSource = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: saw + square an octave up, through a low-pass that opens with speed.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 400;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      // Skid: looped white noise through a band-pass.
      const len = ctx.sampleRate * 1;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      skidSource = ctx.createBufferSource();
      skidSource.buffer = buffer;
      skidSource.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 900;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSource.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(master);
      skidSource.start();
      return true;
    } catch {
      return false;
    }
  }

  function beep(freq, dur, type, vol, when = 0) {
    if (!ensure() || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol || 0.25, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  return {
    /** Call from a user gesture (key, click) so the context is allowed to start. */
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume();
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    isMuted() {
      return muted;
    },
    /** Engine hum follows speed 0..1 and the boost state. */
    engine(speed01, boosting) {
      if (!ensure() || muted) return;
      const t = ctx.currentTime;
      const freq = 55 + speed01 * 165 + (boosting ? 40 : 0);
      engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
      engineOsc2.frequency.setTargetAtTime(freq * 2.02, t, 0.06);
      engineFilter.frequency.setTargetAtTime(350 + speed01 * 2600, t, 0.08);
      engineGain.gain.setTargetAtTime(0.05 + speed01 * 0.075, t, 0.09);
    },
    engineOff() {
      if (!ctx) return;
      engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    },
    /** Skid noise while drifting or sliding off-road. */
    skid(amount) {
      if (!ensure() || muted) return;
      skidGain.gain.setTargetAtTime(Math.min(0.22, amount * 0.22), ctx.currentTime, 0.05);
    },
    skidOff() {
      if (!ctx) return;
      skidGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    },
    countBeep(final) {
      beep(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.22);
    },
    lapChime() {
      beep(660, 0.14, 'sine', 0.25);
      beep(880, 0.22, 'sine', 0.25, 0.12);
    },
    boostWhoosh() {
      if (!ensure() || muted) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, t);
      osc.frequency.exponentialRampToValueAtTime(720, t + 0.35);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.2, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + 0.45);
    },
    scrape() {
      beep(140, 0.12, 'sawtooth', 0.16);
    },
    fanfare() {
      const notes = [523, 659, 784, 1047, 784, 1047];
      notes.forEach((f, i) => beep(f, 0.22, 'triangle', 0.28, i * 0.14));
    },
  };
}
