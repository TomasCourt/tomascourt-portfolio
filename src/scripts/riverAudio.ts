// A stereo stream generated only after a deliberate click. No audio downloads.
export function riverAudio(dialog: HTMLDialogElement, progress: () => number) {
  const button = document.querySelector<HTMLButtonElement>("#sound")!;
  if (!window.AudioContext) { button.hidden = true; return; }
  let context: AudioContext | undefined;
  let enabled = false;
  let filter: BiquadFilterNode;
  const move = () => {
    if (!context || !enabled) return;
    filter.frequency.setTargetAtTime(1800 - 1380 * progress(), context.currentTime, 0.45);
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
      const gain = ctx.createGain();
      gain.gain.value = 0.095;
      const waves = ctx.createOscillator();
      const depth = ctx.createGain();
      waves.frequency.value = 0.148;
      depth.gain.value = 0.035;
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
