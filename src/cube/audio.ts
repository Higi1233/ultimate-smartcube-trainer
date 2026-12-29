class SoundEngine {
  private ctx: AudioContext | null = null;
  private metroTimer: number | null = null;
  private metroBeat = 0;
  private metroBpm = 180;
  public enabled = true;

  private ensureContext(force = false): AudioContext | null {
    if (!force && !this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
    force = false
  ) {
    const ctx = this.ensureContext(force);
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.008);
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

  public playInspectionCue(stage: '8s' | '12s' | 'over') {
    if (stage === '8s') {
      this.tone(740, 0.12, 'sine', 0.09, 0);
    } else if (stage === '12s') {
      this.tone(880, 0.1, 'triangle', 0.1, 0);
      this.tone(880, 0.12, 'triangle', 0.1, 0.13);
    } else {
      this.tone(320, 0.26, 'sawtooth', 0.08, 0);
    }
  }

  public playMetronomeTick(accent = false) {
    this.tone(accent ? 1140 : 780, 0.038, 'triangle', accent ? 0.095 : 0.06, 0, true);
  }

  public startMetronome(bpm: number) {
    const clamped = Math.max(90, Math.min(320, Math.round(bpm)));
    if (this.metroTimer !== null && this.metroBpm === clamped) return;
    this.stopMetronome();
    this.metroBpm = clamped;
    this.metroBeat = 0;
    const intervalMs = Math.round(60000 / clamped);
    this.playMetronomeTick(true);
    this.metroBeat = 1;
    this.metroTimer = window.setInterval(() => {
      this.playMetronomeTick(this.metroBeat % 4 === 0);
      this.metroBeat++;
    }, intervalMs);
  }

  public stopMetronome() {
    if (this.metroTimer !== null) {
      clearInterval(this.metroTimer);
      this.metroTimer = null;
    }
  }
}

export const soundFX = new SoundEngine();
