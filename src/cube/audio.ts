class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainPeak: number, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playReady() {
    this.tone(660, 0.11, 'sine', 0.08, 0);
    this.tone(990, 0.14, 'sine', 0.07, 0.07);
  }

  public playWrongMove() {
    this.tone(190, 0.09, 'triangle', 0.09, 0);
  }

  public playSolved() {
    this.tone(523.25, 0.16, 'sine', 0.08, 0);
    this.tone(659.25, 0.16, 'sine', 0.08, 0.065);
    this.tone(783.99, 0.22, 'sine', 0.09, 0.13);
    this.tone(1046.5, 0.28, 'sine', 0.07, 0.19);
  }
}

export const soundFX = new SoundEngine();
