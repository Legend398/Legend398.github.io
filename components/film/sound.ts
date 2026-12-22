import type { Director } from "./director";

const STEPS = 5;

/**
 * Wind and boots, made on the spot instead of downloaded: two bands of filtered noise for the wind,
 * and short grains of brighter noise for snow giving way under a heel and then a toe.
 */
export class Sound {
  private context = new AudioContext();
  private out: GainNode;
  private low: { band: BiquadFilterNode; gain: GainNode };
  private high: { band: BiquadFilterNode; gain: GainNode };
  private crunches: AudioBuffer[] = [];
  private step = -1;
  private on = false;
  private held = false;

  constructor() {
    const { context } = this;
    this.out = new GainNode(context, { gain: 0 });
    this.out.connect(new DynamicsCompressorNode(context, { threshold: -18, ratio: 3 })).connect(context.destination);
    const noise = this.noise(6);
    const layer = (frequency: number, Q: number) => {
      const source = new AudioBufferSourceNode(context, { buffer: noise, loop: true, loopStart: Math.random() * 2 });
      const band = new BiquadFilterNode(context, { type: "bandpass", frequency, Q }), gain = new GainNode(context, { gain: 0 });
      source.connect(band).connect(gain).connect(this.out);
      source.start(0, Math.random() * 5);
      return { band, gain };
    };
    this.low = layer(180, 0.5);
    this.high = layer(620, 2.4);
    for (let i = 0; i < STEPS; i++) this.crunches.push(this.crunch());
  }

  /** Noise with more bass than treble, which is what air moving over a field sounds like. */
  private noise(seconds: number) {
    const { sampleRate } = this.context, buffer = new AudioBuffer({ length: seconds * sampleRate, sampleRate }), data = buffer.getChannelData(0);
    let a = 0, b = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      a = 0.985 * a + 0.015 * white;
      b = 0.86 * b + 0.14 * white;
      data[i] = a * 5.5 + b * 0.35;
    }
    // cross the end into the beginning so the loop has no seam
    const fade = Math.floor(sampleRate * 0.4);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      data[data.length - fade + i] = data[data.length - fade + i] * (1 - k) + data[i] * k;
    }
    return buffer;
  }

  private crunch() {
    const { sampleRate } = this.context, length = Math.floor(sampleRate * 0.34), buffer = new AudioBuffer({ length, sampleRate }), data = buffer.getChannelData(0);
    const press = (from: number, seconds: number, loud: number) => {
      const start = Math.floor(from * sampleRate), n = Math.floor(seconds * sampleRate);
      // hundreds of tiny breaks, dense at first
      for (let g = 0; g < 210; g++) {
        const at = start + Math.floor(n * Math.pow(Math.random(), 1.5)), size = 20 + Math.floor(Math.random() * 130), level = loud * (0.25 + Math.random()) * (1 - (at - start) / n);
        for (let i = 0; i < size && at + i < length; i++) data[at + i] += (Math.random() * 2 - 1) * level * Math.exp((-5 * i) / size) * 0.22;
      }
    };
    press(0, 0.12, 1);
    press(0.13 + Math.random() * 0.03, 0.15, 0.7);
    return buffer;
  }

  play(on: boolean) {
    this.on = on;
    if (on) void this.context.resume();
    this.level();
  }

  hold(paused: boolean) {
    this.held = paused;
    this.level();
  }

  private level() {
    const now = this.context.currentTime, up = this.on && !this.held;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(up ? 0.55 : 0, now, up ? 0.6 : 0.15);
  }

  follow(mood: Director["mood"]) {
    if (!this.on || this.held) return;
    const now = this.context.currentTime, gust = 0.5 + 0.5 * Math.sin(now * 0.37) * Math.sin(now * 0.23 + 1.7);
    const force = Math.min(1, mood.wind / 11);
    this.low.gain.gain.setTargetAtTime(0.05 + 0.42 * force * (0.6 + 0.4 * gust), now, 0.5);
    this.low.band.frequency.setTargetAtTime(140 + 170 * force + 60 * gust, now, 0.6);
    this.high.gain.gain.setTargetAtTime(0.012 + 0.32 * force * force * (0.4 + 0.6 * gust), now, 0.35);
    this.high.band.frequency.setTargetAtTime(480 + 620 * force * gust + 90 * gust, now, 0.5);
    if (mood.step !== this.step) {
      const walked = this.step >= 0 && Math.abs(mood.step - this.step) < 4;
      this.step = mood.step;
      if (walked) {
        const source = new AudioBufferSourceNode(this.context, { buffer: this.crunches[Math.abs(mood.step) % STEPS], playbackRate: 0.86 + Math.random() * 0.24 });
        const tone = new BiquadFilterNode(this.context, { type: "lowpass", frequency: 3800 + Math.random() * 1600 });
        const gain = new GainNode(this.context, { gain: 0.42 * (1 - 0.6 * force) });
        source.connect(tone).connect(gain).connect(new StereoPannerNode(this.context, { pan: mood.step % 2 ? 0.16 : -0.16 })).connect(this.out);
        source.start();
      }
    }
  }
}
