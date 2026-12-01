// Procedural Web Audio API sound effects — original synthesized tones, zero copyrighted audio

type SoundEffect =
  | 'select'
  | 'correct'
  | 'incorrect'
  | 'duplicate'
  | 'levelUp'
  | 'tick'
  | 'victory'
  | 'timeout'
  | 'rouletteTick'
  | 'rouletteWin'
  | 'turnSwap'
  | 'lifeLost'
  | 'eliminated';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private onPlayHook: ((durationMs: number, depth: number) => void) | null = null;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setOnPlayHook(
    hook: ((durationMs: number, depth: number) => void) | null
  ): void {
    this.onPlayHook = hook;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.08,
    delay = 0,
    endFreq?: number
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public play(effect: SoundEffect): void {
    if (!this.enabled) return;

    if (
      effect === 'victory' ||
      effect === 'rouletteWin' ||
      effect === 'timeout' ||
      effect === 'eliminated'
    ) {
      this.onPlayHook?.(520, 0.56);
    } else if (effect === 'select' || effect === 'tick' || effect === 'rouletteTick') {
      this.onPlayHook?.(150, 0.82);
    } else {
      this.onPlayHook?.(280, 0.68);
    }

    switch (effect) {
      case 'select':
        this.playTone(520, 0.09, 'triangle', 0.06, 0, 660);
        break;
      case 'correct':
        this.playTone(523.25, 0.14, 'triangle', 0.08, 0);
        this.playTone(659.25, 0.16, 'triangle', 0.08, 0.07);
        this.playTone(783.99, 0.22, 'sine', 0.07, 0.14);
        break;
      case 'levelUp':
        this.playTone(440, 0.12, 'sine', 0.06, 0);
        this.playTone(587.33, 0.12, 'sine', 0.06, 0.08);
        this.playTone(880, 0.24, 'triangle', 0.07, 0.16);
        break;
      case 'incorrect':
        this.playTone(230, 0.14, 'sawtooth', 0.045, 0, 170);
        this.playTone(170, 0.18, 'triangle', 0.05, 0.09, 130);
        break;
      case 'duplicate':
        this.playTone(340, 0.1, 'triangle', 0.06, 0);
        this.playTone(310, 0.14, 'triangle', 0.06, 0.09);
        break;
      case 'tick':
        this.playTone(880, 0.055, 'sine', 0.045, 0);
        break;
      case 'timeout':
        this.playTone(300, 0.2, 'sawtooth', 0.05, 0, 150);
        this.playTone(180, 0.35, 'triangle', 0.06, 0.18, 95);
        break;
      case 'victory': {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, idx) => {
          this.playTone(n, idx === notes.length - 1 ? 0.55 : 0.16, 'triangle', 0.08, idx * 0.09);
        });
        break;
      }
      case 'rouletteTick':
        this.playTone(740, 0.035, 'square', 0.035, 0, 560);
        break;
      case 'rouletteWin':
        this.playTone(587.33, 0.12, 'triangle', 0.075, 0);
        this.playTone(739.99, 0.12, 'triangle', 0.075, 0.08);
        this.playTone(880, 0.14, 'triangle', 0.08, 0.16);
        this.playTone(1174.66, 0.34, 'sine', 0.08, 0.24);
        break;
      case 'turnSwap':
        this.playTone(440, 0.09, 'triangle', 0.06, 0);
        this.playTone(659.25, 0.14, 'triangle', 0.065, 0.07);
        break;
      case 'lifeLost':
        this.playTone(330, 0.14, 'sawtooth', 0.055, 0, 220);
        this.playTone(220, 0.24, 'triangle', 0.065, 0.11, 130);
        break;
      case 'eliminated':
        this.playTone(293.66, 0.14, 'sawtooth', 0.06, 0, 220);
        this.playTone(220, 0.16, 'sawtooth', 0.06, 0.13, 146.83);
        this.playTone(146.83, 0.36, 'triangle', 0.07, 0.26, 82.41);
        break;
    }
  }

  /**
   * Progressive suspense audio when the countdown clock is running low (7s -> 1s).
   * Combines a heartbeat bass pulse with rising-pitch clock ticks and urgent
   * off-beat double-pulses in the final 3 seconds.
   */
  public playCountdownTension(secondsLeft: number): void {
    if (!this.enabled || secondsLeft <= 0) return;
    this.onPlayHook?.(200, 0.72);

    const clamped = Math.max(1, Math.min(7, Math.floor(secondsLeft)));
    const urgency = (8 - clamped) / 7; // 0.14 at 7s -> 1.0 at 1s

    // Low heartbeat thump that deepens and intensifies as time runs out
    const bassFreq = 104 + urgency * 36;
    this.playTone(bassFreq, 0.11, 'triangle', 0.042 + urgency * 0.036, 0, 58);

    // Rising-pitch tension clock tick
    const tickFreq = 720 + urgency * 560;
    this.playTone(
      tickFreq,
      0.055,
      clamped <= 3 ? 'square' : 'triangle',
      0.034 + urgency * 0.03,
      0,
      tickFreq * 0.92
    );

    if (clamped <= 5 && clamped >= 4) {
      // Secondary softer heartbeat echo at half-second to raise tension
      this.playTone(bassFreq * 0.92, 0.085, 'sine', 0.035, 0.22, 56);
      this.playTone(tickFreq * 0.85, 0.04, 'triangle', 0.025, 0.48);
    } else if (clamped <= 3 && clamped >= 2) {
      // Urgent double heartbeat + high off-beat clock tick
      this.playTone(bassFreq * 1.05, 0.09, 'triangle', 0.058, 0.19, 60);
      this.playTone(tickFreq * 1.12, 0.05, 'square', 0.044, 0.47, tickFreq);
    } else if (clamped === 1) {
      // Final-second climax double ping + rapid heartbeat
      this.playTone(bassFreq * 1.12, 0.095, 'triangle', 0.068, 0.17, 62);
      this.playTone(1360, 0.055, 'square', 0.05, 0.34, 1240);
      this.playTone(1520, 0.07, 'square', 0.052, 0.62, 1380);
    }
  }

  /**
   * Dynamic roulette peg click that gains dramatic weight and suspenseful
   * harmonic tension during the final crawl (progress >= 0.72).
   */
  public playRouletteTick(progress: number): void {
    if (!this.enabled) return;
    this.onPlayHook?.(130, 0.82);
    const t = Math.max(0, Math.min(1, progress));

    if (t < 0.72) {
      const pitch = 780 - t * 140;
      this.playTone(pitch, 0.032, 'square', 0.032, 0, pitch * 0.74);
      return;
    }

    // Final suspense zone (0.72 -> 1.0): heavier mechanical clapper + tense harmonic ping
    const tension = (t - 0.72) / 0.28; // 0 -> 1
    const clackPitch = 640 - tension * 150;
    const suspensePing = 420 + tension * 340;
    this.playTone(clackPitch, 0.055 + tension * 0.025, 'square', 0.044 + tension * 0.018, 0, clackPitch * 0.62);
    this.playTone(130 + tension * 35, 0.09, 'triangle', 0.045 + tension * 0.025, 0, 74);
    this.playTone(suspensePing, 0.075, 'sine', 0.026 + tension * 0.022, 0.015, suspensePing * 1.06);
  }
}

export const soundEngine = new SoundEngine();
