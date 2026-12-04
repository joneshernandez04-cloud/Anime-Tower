import {
  getTrackTotalSteps,
  midiToFreq,
  noteToFreq,
  noteToMidi,
  type ChipNoteEvent,
  type ChiptuneTrackDefinition,
  type ChipWaveform,
} from './types.ts';

interface SynthPlaybackSession {
  sessionId: number;
  sessionKey: string;
  track: ChiptuneTrackDefinition;
  busGain: GainNode;
  stepMap: Map<
    number,
    Array<{ waveform: ChipWaveform; gain: number; event: ChipNoteEvent }>
  >;
  totalSteps: number;
  stepDurationSec: number;
  currentStep: number;
  nextStepTime: number;
  schedulerTimer: ReturnType<typeof setInterval> | null;
  fadeCleanupTimer: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
}

const LOOKAHEAD_SECONDS = 0.14;
const SCHEDULER_INTERVAL_MS = 35;
const DEFAULT_FADE_MS = 600;

/**
 * Pure Web Audio 8-bit chiptune synthesizer for ANIME TOWER's original menu soundtrack
 * (THE TOWER THEME), using band-limited Fourier pulse waves, triangle bass, LFSR retro
 * noise percussion, warm 7.6 kHz tone shelf, pause attenuation, and gentle SFX ducking.
 */
export class ChiptuneAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private pauseGain: GainNode | null = null;
  private synthToneFilter: BiquadFilterNode | null = null;

  private pulseWaves = new Map<'pulse12' | 'pulse25' | 'pulse50', PeriodicWave>();
  private noiseBuffer: AudioBuffer | null = null;

  private activeSession: SynthPlaybackSession | null = null;
  private fadingSessions = new Set<SynthPlaybackSession>();
  private nextSessionId = 1;

  private targetVolume = 0.25;
  private isMuted = false;
  private isPaused = false;
  private backgroundSuspended = false;
  private duckRestoreTimer: ReturnType<typeof setTimeout> | null = null;

  public isContextRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public isBackgroundSuspended(): boolean {
    return this.backgroundSuspended;
  }

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        const duck = ctx.createGain();
        const pause = ctx.createGain();
        const synthFilter = ctx.createBiquadFilter();

        synthFilter.type = 'lowpass';
        synthFilter.frequency.setValueAtTime(7600, ctx.currentTime);
        synthFilter.Q.setValueAtTime(0.6, ctx.currentTime);

        const initialMaster = this.isMuted
          ? 0.0001
          : Math.max(0.0001, this.targetVolume);
        master.gain.setValueAtTime(initialMaster, ctx.currentTime);
        duck.gain.setValueAtTime(1, ctx.currentTime);
        pause.gain.setValueAtTime(this.isPaused ? 0.35 : 1, ctx.currentTime);

        synthFilter.connect(master);
        master.connect(duck);
        duck.connect(pause);
        pause.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = master;
        this.duckGain = duck;
        this.pauseGain = pause;
        this.synthToneFilter = synthFilter;

        this.buildPulseWaves(ctx);
        this.noiseBuffer = this.buildRetroNoiseBuffer(ctx);
      } catch {
        return null;
      }
    }

    return this.ctx;
  }

  public async resumeIfSuspended(): Promise<boolean> {
    this.backgroundSuspended = false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'running') return true;
    try {
      await ctx.resume();
      return (ctx.state as AudioContextState) === 'running';
    } catch {
      return false;
    }
  }

  public clearBackgroundSuspension(): void {
    this.backgroundSuspended = false;
  }

  public setVolume(volume: number, muted: boolean): void {
    this.targetVolume = Math.max(0, Math.min(1, volume));
    this.isMuted = muted;

    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const effective = this.isMuted ? 0.0001 : Math.max(0.0001, this.targetVolume);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(effective, now, 0.045);
  }

  public setPausedAttenuation(paused: boolean): void {
    this.isPaused = paused;
    if (!this.ctx || !this.pauseGain) return;
    const now = this.ctx.currentTime;
    const target = paused ? 0.35 : 1.0;
    this.pauseGain.gain.cancelScheduledValues(now);
    this.pauseGain.gain.setTargetAtTime(target, now, 0.09);
  }

  public duckTemporarily(durationMs = 260, depth = 0.62): void {
    if (!this.ctx || !this.duckGain || this.isMuted || !this.activeSession) return;
    const now = this.ctx.currentTime;
    const clampedDepth = Math.max(0.35, Math.min(0.95, depth));

    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setTargetAtTime(clampedDepth, now, 0.018);

    if (this.duckRestoreTimer) {
      clearTimeout(this.duckRestoreTimer);
    }
    this.duckRestoreTimer = setTimeout(() => {
      this.duckRestoreTimer = null;
      if (!this.ctx || !this.duckGain) return;
      const restoreAt = this.ctx.currentTime;
      this.duckGain.gain.cancelScheduledValues(restoreAt);
      this.duckGain.gain.setTargetAtTime(1.0, restoreAt, 0.08);
    }, Math.max(120, Math.min(1200, durationMs)));
  }

  public getActiveSessionKey(): string | null {
    return this.activeSession && !this.activeSession.stopped
      ? this.activeSession.sessionKey
      : null;
  }

  /**
   * Starts THE TOWER THEME seamlessly. Never restarts if already active.
   */
  public playTrack(
    track: ChiptuneTrackDefinition,
    fadeMs = DEFAULT_FADE_MS
  ): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.synthToneFilter) return false;

    if (
      this.activeSession &&
      !this.activeSession.stopped &&
      this.activeSession.sessionKey === track.id
    ) {
      return true;
    }

    const fadeSec = Math.max(0.15, Math.min(1.5, fadeMs / 1000));

    if (this.activeSession) {
      this.fadeOutSession(this.activeSession, fadeSec);
      this.activeSession = null;
    }

    const totalSteps = getTrackTotalSteps(track);
    const stepMap: SynthPlaybackSession['stepMap'] = new Map();
    for (const channel of track.channels) {
      for (const event of channel.events) {
        if (event.step < 0 || event.step >= totalSteps) continue;
        const bucket = stepMap.get(event.step);
        const item = { waveform: channel.waveform, gain: channel.gain, event };
        if (bucket) {
          bucket.push(item);
        } else {
          stepMap.set(event.step, [item]);
        }
      }
    }

    const busGain = ctx.createGain();
    const trackTrim = track.masterGainTrim ?? 1.0;
    const now = ctx.currentTime;
    busGain.gain.setValueAtTime(0.0001, now);
    busGain.gain.linearRampToValueAtTime(trackTrim, now + fadeSec);
    busGain.connect(this.synthToneFilter);

    const stepDurationSec = 60 / track.bpm / 4;
    const session: SynthPlaybackSession = {
      sessionId: this.nextSessionId++,
      sessionKey: track.id,
      track,
      busGain,
      stepMap,
      totalSteps,
      stepDurationSec,
      currentStep: 0,
      nextStepTime: now + 0.04,
      schedulerTimer: null,
      fadeCleanupTimer: null,
      stopped: false,
    };

    this.activeSession = session;
    if (!this.backgroundSuspended) {
      this.pumpScheduler(session);
      session.schedulerTimer = setInterval(() => {
        this.pumpScheduler(session);
      }, SCHEDULER_INTERVAL_MS);
    }

    return true;
  }

  /**
   * Suspends AudioContext and stops the 35ms lookahead timer when the tab is
   * hidden, preserving the active track position without restarting it later.
   */
  public async suspendForBackground(): Promise<void> {
    this.backgroundSuspended = true;
    if (this.activeSession?.schedulerTimer) {
      clearInterval(this.activeSession.schedulerTimer);
      this.activeSession.schedulerTimer = null;
    }
    if (this.ctx && this.ctx.state === 'running') {
      try {
        await this.ctx.suspend();
      } catch {
        // Ignore browser suspend errors on closing/uninitialized contexts
      }
    }
  }

  /**
   * Resumes a background-suspended session cleanly from its preserved step
   * without restarting the song or overriding an explicit user mute.
   */
  public async resumeFromBackground(): Promise<boolean> {
    this.backgroundSuspended = false;
    const session = this.activeSession;
    if (!this.ctx || !session || session.stopped || this.isMuted) {
      return false;
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    if ((this.ctx.state as AudioContextState) !== 'running' || session.stopped) {
      return false;
    }

    session.nextStepTime = this.ctx.currentTime + 0.04;
    if (!session.schedulerTimer) {
      this.pumpScheduler(session);
      session.schedulerTimer = setInterval(() => {
        this.pumpScheduler(session);
      }, SCHEDULER_INTERVAL_MS);
    }
    return true;
  }

  public stopAll(fadeMs = 350): void {
    const fadeSec = Math.max(0.04, Math.min(1.0, fadeMs / 1000));
    if (this.activeSession) {
      this.fadeOutSession(this.activeSession, fadeSec);
      this.activeSession = null;
    }
  }

  public dispose(): void {
    this.backgroundSuspended = false;
    if (this.duckRestoreTimer) {
      clearTimeout(this.duckRestoreTimer);
      this.duckRestoreTimer = null;
    }
    if (this.activeSession) {
      this.destroySessionImmediately(this.activeSession);
      this.activeSession = null;
    }
    for (const session of Array.from(this.fadingSessions)) {
      this.destroySessionImmediately(session);
    }
    this.fadingSessions.clear();

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.duckGain = null;
      this.pauseGain = null;
      this.synthToneFilter = null;
      this.pulseWaves.clear();
      this.noiseBuffer = null;
      ctxToClose.close().catch(() => {});
    }
  }

  private fadeOutSession(session: SynthPlaybackSession, fadeSec: number): void {
    if (session.stopped) return;
    this.fadingSessions.add(session);

    if (this.ctx) {
      const now = this.ctx.currentTime;
      try {
        session.busGain.gain.cancelScheduledValues(now);
        const currentVal = Math.max(0.0001, session.busGain.gain.value);
        session.busGain.gain.setValueAtTime(currentVal, now);
        session.busGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      } catch {
        // Ignore automation errors on closing contexts
      }
    }

    if (session.fadeCleanupTimer) {
      clearTimeout(session.fadeCleanupTimer);
    }
    session.fadeCleanupTimer = setTimeout(() => {
      this.destroySessionImmediately(session);
      this.fadingSessions.delete(session);
    }, Math.ceil(fadeSec * 1000) + 60);
  }

  private destroySessionImmediately(session: SynthPlaybackSession): void {
    session.stopped = true;
    if (session.schedulerTimer) {
      clearInterval(session.schedulerTimer);
      session.schedulerTimer = null;
    }
    if (session.fadeCleanupTimer) {
      clearTimeout(session.fadeCleanupTimer);
      session.fadeCleanupTimer = null;
    }
    try {
      session.busGain.disconnect();
    } catch {
      // Ignore already disconnected node
    }
  }

  private pumpScheduler(session: SynthPlaybackSession): void {
    if (session.stopped || !this.ctx) return;
    if (this.ctx.state !== 'running') {
      session.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    const now = this.ctx.currentTime;
    if (session.nextStepTime < now - 0.25) {
      session.nextStepTime = now + 0.04;
    }

    const swing = session.track.swingAmount ?? 0;

    while (session.nextStepTime < now + LOOKAHEAD_SECONDS) {
      const stepIndex = session.currentStep;
      const events = session.stepMap.get(stepIndex);

      if (events && events.length > 0) {
        const swingOffset =
          swing > 0 && stepIndex % 2 === 1 ? session.stepDurationSec * swing : 0;
        const scheduleTime = session.nextStepTime + swingOffset;

        for (const item of events) {
          this.scheduleChipVoice(
            session,
            item.waveform,
            item.gain,
            item.event,
            scheduleTime
          );
        }
      }

      session.nextStepTime += session.stepDurationSec;
      session.currentStep = (session.currentStep + 1) % session.totalSteps;
    }
  }

  private scheduleChipVoice(
    session: SynthPlaybackSession,
    waveform: ChipWaveform,
    channelGain: number,
    event: ChipNoteEvent,
    startTime: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const velocity = event.velocity ?? 1.0;
    const peakGain = Math.max(0.001, channelGain * velocity * 0.42);
    const durationSec = Math.max(
      0.035,
      event.durationSteps * session.stepDurationSec * 0.94
    );

    if (
      waveform === 'noise-hat' ||
      waveform === 'noise-snare' ||
      waveform === 'noise-kick' ||
      waveform === 'noise-wood'
    ) {
      this.schedulePercussion(session, waveform, peakGain, startTime, durationSec);
      return;
    }

    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    if (waveform === 'triangle') {
      osc.type = 'triangle';
    } else {
      const wave = this.pulseWaves.get(waveform);
      if (wave) {
        osc.setPeriodicWave(wave);
      } else {
        osc.type = 'square';
      }
    }

    const baseMidi = noteToMidi(event.note);
    const targetFreq = noteToFreq(event.note);

    if (event.arpOffsets && event.arpOffsets.length > 1) {
      const arpIntervalSec = Math.max(0.025, (event.arpRateMs ?? 38) / 1000);
      let cursor = startTime;
      let idx = 0;
      while (cursor < startTime + durationSec - 0.01) {
        const offset = event.arpOffsets[idx % event.arpOffsets.length];
        osc.frequency.setValueAtTime(midiToFreq(baseMidi + offset), cursor);
        cursor += arpIntervalSec;
        idx += 1;
      }
    } else if (
      event.bendFromSemitones !== undefined &&
      event.bendFromSemitones !== 0
    ) {
      const startFreq = midiToFreq(baseMidi + event.bendFromSemitones);
      const bendSec = Math.min(durationSec * 0.5, (event.bendMs ?? 42) / 1000);
      osc.frequency.setValueAtTime(startFreq, startTime);
      osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime + bendSec);
    } else {
      osc.frequency.setValueAtTime(targetFreq, startTime);
    }

    let lfo: OscillatorNode | null = null;
    if (event.vibratoDepthCents && durationSec >= 0.28) {
      lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.6, startTime);
      lfoGain.gain.setValueAtTime(0, startTime);
      lfoGain.gain.linearRampToValueAtTime(
        event.vibratoDepthCents,
        startTime + Math.min(0.16, durationSec * 0.4)
      );
      lfo.connect(lfoGain);
      lfoGain.connect(osc.detune);
      lfo.start(startTime);
      lfo.stop(startTime + durationSec + 0.03);
    }

    const attackSec = waveform === 'triangle' ? 0.008 : 0.006;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + attackSec);

    if (event.steppedDecay) {
      const steps = 4;
      const stepSpan = (durationSec - attackSec) / steps;
      const levels = [0.82, 0.6, 0.36, 0.14];
      for (let i = 0; i < steps; i += 1) {
        env.gain.setValueAtTime(
          Math.max(0.0001, peakGain * levels[i]),
          startTime + attackSec + stepSpan * i
        );
      }
      env.gain.linearRampToValueAtTime(0.0001, startTime + durationSec);
    } else if (waveform === 'triangle') {
      const releaseStart = Math.max(
        startTime + attackSec,
        startTime + durationSec - 0.025
      );
      env.gain.setValueAtTime(peakGain * 0.92, releaseStart);
      env.gain.linearRampToValueAtTime(0.0001, startTime + durationSec);
    } else {
      const decayPoint = startTime + Math.min(0.09, durationSec * 0.35);
      const sustainLevel = Math.max(0.0001, peakGain * 0.66);
      const releaseStart = Math.max(decayPoint, startTime + durationSec - 0.03);
      env.gain.linearRampToValueAtTime(sustainLevel, decayPoint);
      env.gain.setValueAtTime(sustainLevel, releaseStart);
      env.gain.linearRampToValueAtTime(0.0001, startTime + durationSec);
    }

    osc.connect(env);
    env.connect(session.busGain);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.025);
  }

  private schedulePercussion(
    session: SynthPlaybackSession,
    kind: 'noise-hat' | 'noise-snare' | 'noise-kick' | 'noise-wood',
    peakGain: number,
    startTime: number,
    _durationSec: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    if (kind === 'noise-kick') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145, startTime);
      osc.frequency.exponentialRampToValueAtTime(46, startTime + 0.085);

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peakGain * 1.15, startTime + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.11);

      osc.connect(env);
      env.connect(session.busGain);
      osc.start(startTime);
      osc.stop(startTime + 0.12);
      return;
    }

    if (kind === 'noise-wood') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760, startTime);
      osc.frequency.exponentialRampToValueAtTime(340, startTime + 0.035);

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peakGain * 0.72, startTime + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);

      osc.connect(env);
      env.connect(session.busGain);
      osc.start(startTime);
      osc.stop(startTime + 0.065);
      return;
    }

    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    if (kind === 'noise-hat') {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(5200, startTime);
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peakGain * 0.42, startTime + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);
      src.connect(filter);
      filter.connect(env);
      env.connect(session.busGain);
      src.start(startTime);
      src.stop(startTime + 0.055);
    } else {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2100, startTime);
      filter.Q.setValueAtTime(0.9, startTime);
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peakGain * 0.7, startTime + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.11);
      src.connect(filter);
      filter.connect(env);
      env.connect(session.busGain);
      src.start(startTime);
      src.stop(startTime + 0.125);
    }
  }

  private buildPulseWaves(ctx: AudioContext): void {
    const duties: Array<['pulse12' | 'pulse25' | 'pulse50', number]> = [
      ['pulse12', 0.125],
      ['pulse25', 0.25],
      ['pulse50', 0.5],
    ];
    const harmonics = 24;

    for (const [key, duty] of duties) {
      const real = new Float32Array(harmonics + 1);
      const imag = new Float32Array(harmonics + 1);
      for (let n = 1; n <= harmonics; n += 1) {
        const rolloff = 1 / (1 + (n / 18) * (n / 18));
        imag[n] = ((2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty)) * rolloff;
      }
      this.pulseWaves.set(
        key,
        ctx.createPeriodicWave(real, imag, { disableNormalization: false })
      );
    }
  }

  private buildRetroNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lfsr = 0x4000;
    let hold = 0;
    const stepSamples = Math.max(1, Math.floor(ctx.sampleRate / 18000));
    for (let i = 0; i < length; i += 1) {
      if (i % stepSamples === 0) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
        lfsr = (lfsr >> 1) | (bit << 14);
        hold = lfsr & 1 ? 0.85 : -0.85;
      }
      data[i] = hold;
    }
    return buffer;
  }
}
