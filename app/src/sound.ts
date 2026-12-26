/**
 * Zero-dependency Web Audio API synthesizer for playful KRL diorama audio.
 * Muted by default and lazily initialized on user interaction.
 */

export interface SoundController {
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  toggleMute(): boolean;
  playHorn(): void;
  playStationChime(): void;
  playClick(): void;
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

const MUTE_KEY = 'krl_sound_muted';

function loadMutedPref(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const saved = localStorage.getItem(MUTE_KEY);
    return saved === null ? true : saved !== 'false';
  } catch {
    return true;
  }
}

function saveMutedPref(val: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MUTE_KEY, val ? 'true' : 'false');
    }
  } catch {
    // Ignore storage errors
  }
}

export function createSound(): SoundController {
  let muted = loadMutedPref();
  let ctx: AudioContext | null = null;

  function ensureContext(): AudioContext | null {
    if (muted) return null;
    try {
      if (!ctx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return null;
        ctx = new Ctor();
      }
      return ctx;
    } catch {
      return null;
    }
  }

  /** Run audio synthesis only when the context is running (or after resuming on user gesture). */
  function withRunningAudio(fn: (audio: AudioContext) => void, allowResume = true): void {
    const audio = ensureContext();
    if (!audio) return;
    if (audio.state === 'running') {
      fn(audio);
      return;
    }
    if (!allowResume) return;
    void audio
      .resume()
      .then(() => {
        if (!muted && audio.state === 'running') fn(audio);
      })
      .catch(() => {});
  }

  function isMuted(): boolean {
    return muted;
  }

  function setMuted(nextMuted: boolean): void {
    muted = Boolean(nextMuted);
    saveMutedPref(muted);
    if (!muted) {
      const audio = ensureContext();
      if (audio && audio.state === 'suspended') {
        void audio.resume().catch(() => {});
      }
    }
  }

  function toggleMute(): boolean {
    setMuted(!muted);
    return muted;
  }

  // Friendly warm dual-tone electric train horn (~370Hz + ~466Hz, ~0.45s smooth envelope)
  function playHorn(): void {
    withRunningAudio((audio) => {
      try {
        const now = audio.currentTime;
        const duration = 0.45;

        const filter = audio.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1150, now);
        filter.Q.setValueAtTime(1.2, now);

        const master = audio.createGain();
        master.gain.setValueAtTime(0.0001, now);
        master.gain.exponentialRampToValueAtTime(0.11, now + 0.035);
        master.gain.setValueAtTime(0.11, now + duration - 0.14);
        master.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        filter.connect(master);
        master.connect(audio.destination);

        const freqs = [370, 466.16];
        let remaining = freqs.length;
        for (const freq of freqs) {
          const osc = audio.createOscillator();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now);

          const voiceGain = audio.createGain();
          voiceGain.gain.setValueAtTime(0.55, now);

          osc.connect(voiceGain);
          voiceGain.connect(filter);

          osc.onended = () => {
            osc.disconnect();
            voiceGain.disconnect();
            remaining--;
            if (remaining <= 0) {
              filter.disconnect();
              master.disconnect();
            }
          };

          osc.start(now);
          osc.stop(now + duration + 0.02);
        }
      } catch {
        // Ignore audio scheduling errors in restricted browser contexts
      }
    }, true);
  }

  // Pleasant 3-note ascending commuter chime (C5 -> E5 -> G5, soft sine/triangle)
  // Triggered from rAF loop on station arrival, so skip if context is suspended (no user gesture).
  function playStationChime(): void {
    withRunningAudio((audio) => {
      try {
        const now = audio.currentTime;
        const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5
        const step = 0.13;
        const noteLen = 0.36;

        notes.forEach((freq, i) => {
          const start = now + i * step;

          const oscMain = audio.createOscillator();
          oscMain.type = 'sine';
          oscMain.frequency.setValueAtTime(freq, start);

          const oscWarm = audio.createOscillator();
          oscWarm.type = 'triangle';
          oscWarm.frequency.setValueAtTime(freq, start);

          const warmGain = audio.createGain();
          warmGain.gain.setValueAtTime(0.22, start);

          const env = audio.createGain();
          env.gain.setValueAtTime(0.0001, start);
          env.gain.exponentialRampToValueAtTime(0.09, start + 0.018);
          env.gain.exponentialRampToValueAtTime(0.0001, start + noteLen);

          oscMain.connect(env);
          oscWarm.connect(warmGain);
          warmGain.connect(env);
          env.connect(audio.destination);

          oscMain.onended = () => {
            oscMain.disconnect();
            oscWarm.disconnect();
            warmGain.disconnect();
            env.disconnect();
          };

          oscMain.start(start);
          oscWarm.start(start);
          oscMain.stop(start + noteLen + 0.02);
          oscWarm.stop(start + noteLen + 0.02);
        });
      } catch {
        // Ignore audio scheduling errors in restricted browser contexts
      }
    }, false);
  }

  // Tiny soft wooden/glass UI tap
  function playClick(): void {
    withRunningAudio((audio) => {
      try {
        const now = audio.currentTime;
        const duration = 0.05;

        const osc = audio.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(860, now);
        osc.frequency.exponentialRampToValueAtTime(480, now + 0.035);

        const env = audio.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.055, now + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(env);
        env.connect(audio.destination);

        osc.onended = () => {
          osc.disconnect();
          env.disconnect();
        };

        osc.start(now);
        osc.stop(now + duration + 0.01);
      } catch {
        // Ignore audio scheduling errors in restricted browser contexts
      }
    }, true);
  }

  return {
    isMuted,
    setMuted,
    toggleMute,
    playHorn,
    playStationChime,
    playClick,
  };
}
