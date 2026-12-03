// Sound, synthesised live with WebAudio: no audio files, nothing to load. An engine hum
// whose pitch follows the player's speed, a scrape noise for the wall, a chime for a lap and
// beeps for the countdown. Silent until the first key or click, as browsers require.

export function createAudio() {
  let context = null;
  let engineOsc = null;
  let engineGain = null;
  let noiseBuffer = null;

  function ensure() {
    if (context) return true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return false;
      context = new AudioContext();
      noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      engineOsc = context.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 60;
      engineGain = context.createGain();
      engineGain.gain.value = 0;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      engineOsc.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(context.destination);
      engineOsc.start();
      return true;
    } catch {
      return false;
    }
  }

  /** Call on the first key or click: unlocks audio and starts the engine hum. */
  function unlock() {
    if (!ensure()) return;
    if (context.state === 'suspended') void context.resume();
  }

  /** Engine pitch and volume follow speed (px/s) and throttle 0..1. */
  function engine(speed, throttle) {
    if (!context || context.state !== 'running') return;
    const now = context.currentTime;
    engineOsc.frequency.setTargetAtTime(55 + Math.abs(speed) * 0.32, now, 0.08);
    engineGain.gain.setTargetAtTime(0.015 + throttle * 0.035 + Math.abs(speed) / 9000, now, 0.1);
  }

  function blip(frequency, seconds, volume, type) {
    if (!ensure() || context.state !== 'running') return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + seconds);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start();
    osc.stop(context.currentTime + seconds);
  }

  function noise(seconds, volume, frequency) {
    if (!ensure() || context.state !== 'running') return;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + seconds);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start();
    source.stop(context.currentTime + seconds);
  }

  return {
    unlock,
    engine,
    /** Countdown beep: low for 3-2-1, high for GO. */
    beep(go) {
      blip(go ? 880 : 440, go ? 0.35 : 0.18, 0.12);
    },
    /** Lap chime: two rising notes. */
    lap() {
      blip(660, 0.14, 0.1);
      setTimeout(() => blip(990, 0.22, 0.1), 120);
    },
    /** Wall scrape: a short burst of filtered noise. */
    scrape() {
      noise(0.16, 0.12, 2400);
    },
    /** Finish fanfare: three rising notes. */
    fanfare() {
      [523, 659, 784].forEach((note, i) => setTimeout(() => blip(note, 0.3, 0.12), i * 140));
    },
  };
}
