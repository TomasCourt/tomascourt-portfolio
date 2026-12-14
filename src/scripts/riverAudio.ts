// A stereo stream generated only after a deliberate click. No audio downloads.
// Shapes filter cutoff, waterfall rush and ocean wave swell across the river biomes.
export function riverAudio(dialog: HTMLDialogElement, progress: () => number) {
  const button = document.querySelector<HTMLButtonElement>("#sound")!;
  if (!window.AudioContext) { button.hidden = true; return; }
  let context: AudioContext | undefined;
  let enabled = false;
  let filter: BiquadFilterNode;
  let gain: GainNode;
  let waves: OscillatorNode;
  let depth: GainNode;
  const move = () => {
    if (!context || !enabled) return;
    const p = Math.max(0, Math.min(1, progress()));
    const falls = Math.exp(-Math.pow((p - 0.11) / 0.065, 2));
    const sea = Math.max(0, Math.min(1, (p - 0.8) / 0.2));
    const cutoff = 1850 - 1350 * p + falls * 950;
    const baseGain = 0.085 + falls * 0.055 + sea * 0.02;
    filter.frequency.setTargetAtTime(cutoff, context.currentTime, 0.4);
    gain.gain.setTargetAtTime(baseGain, context.currentTime, 0.4);
    waves.frequency.setTargetAtTime(0.148 - sea * 0.045, context.currentTime, 0.6);
    depth.gain.setTargetAtTime(0.025 + sea * 0.032, context.currentTime, 0.5);
  };
  const sync = () => {
    if (!context) return;
    const play = enabled && !document.hidden && !dialog.open;
    button.setAttribute("aria-pressed",String(enabled));
    if (play) {
      move();
      context.resume().catch(() => { enabled = false; button.setAttribute("aria-pressed","false"); });
    } else void context.suspend();
  };
  button.onclick = () => {
    if (!context) {
      const ctx = context = new AudioContext();
      const buffer = ctx.createBuffer(2,ctx.sampleRate*5,ctx.sampleRate);
      for (let ch=0; ch<2; ch++) {
        const channel = buffer.getChannelData(ch);
        for (let i=0; i<channel.length; i++) channel[i] = Math.random()*2-1;
      }
      const stream = ctx.createBufferSource();
      stream.buffer = buffer;
      stream.loop = true;
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      gain = ctx.createGain();
      gain.gain.value = 0.095;
      waves = ctx.createOscillator();
      depth = ctx.createGain();
      waves.frequency.value = 0.148;
      depth.gain.value = 0.03;
      waves.connect(depth).connect(gain.gain);
      stream.connect(filter).connect(gain).connect(ctx.destination);
      waves.start();
      stream.start();
      new MutationObserver(sync).observe(dialog,{attributes:true,attributeFilter:["open"]});
      window.addEventListener("scroll",move,{passive:true});
      document.addEventListener("visibilitychange",sync);
      window.addEventListener("pagehide",e => { if (!e.persisted) void ctx.close(); });
    }
    enabled = !enabled;
    sync();
  };
}
