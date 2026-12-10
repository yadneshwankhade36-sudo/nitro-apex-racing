export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.engineOsc = null;
    this.engineGain = null;
    this.driftGain = null;
    this.started = false;
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.started && this.ctx) {
      this.setupLoops();
    }
  }

  setupLoops() {
    this.started = true;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    gain.gain.value = 0.0;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();

    this.engineOsc = osc;
    this.engineFilter = filter;
    this.engineGain = gain;

    // White noise buffer for tire screech / nitro rush
    const bufferSize = this.ctx.sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1100;
    band.Q.value = 2.4;

    const dGain = this.ctx.createGain();
    dGain.gain.value = 0.0;

    noise.connect(band);
    band.connect(dGain);
    dGain.connect(this.ctx.destination);
    noise.start();
    this.driftGain = dGain;
  }

  setEnabled(flag) {
    this.enabled = flag;
    if (!flag && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      this.driftGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  updateRaceAudio({ speedRatio, drifting, nitroActive, active }) {
    if (!this.ctx || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (!this.enabled || !active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.driftGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const gearPhase = (speedRatio * 5) % 1;
    const baseFreq = 52 + speedRatio * 125 + gearPhase * 28 + (nitroActive ? 35 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(
      260 + speedRatio * 750 + (nitroActive ? 450 : 0),
      now,
      0.06
    );
    this.engineGain.gain.setTargetAtTime(0.045 + speedRatio * 0.055, now, 0.06);

    const screech = drifting && speedRatio > 0.25 ? 0.045 : nitroActive ? 0.025 : 0;
    this.driftGain.gain.setTargetAtTime(screech, now, 0.05);
  }

  beep(high = false) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = high ? 880 : 440;
    gain.gain.value = 0.09;
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(0.001, now + (high ? 0.35 : 0.16));
    osc.start(now);
    osc.stop(now + (high ? 0.36 : 0.18));
  }
}
