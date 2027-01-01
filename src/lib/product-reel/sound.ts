// Product Reel Maker: the beat and sound effects are synthesised here, so
// exported reels carry no music licence.
export async function reelSound(s: {
  len: number;
  sound: "beat" | "soft" | "effects" | "none";
  whoosh: number[];
  pop: number[];
  keys: number[];
}): Promise<AudioBuffer> {
  const x = new OfflineAudioContext(2, Math.ceil(s.len * 48000), 48000),
    m = x.createDynamicsCompressor(),
    g0 = x.createGain();
  g0.gain.setValueAtTime(0.8, 0);
  g0.gain.setValueAtTime(0.8, s.len - 0.5);
  g0.gain.linearRampToValueAtTime(0, s.len);
  m.connect(g0);
  g0.connect(x.destination);
  const nb = x.createBuffer(1, 48000, 48000),
    nd = nb.getChannelData(0);
  let q = 7;
  for (let i = 0; i < nd.length; i++) {
    q = (q * 16807) % 2147483647;
    nd[i] = q / 1073741823 - 1;
  }
  const tone = (
    f: number,
    at: number,
    dur: number,
    v: number,
    type: OscillatorType = "sine",
    to = f,
  ) => {
    const o = x.createOscillator(),
      g = x.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(v, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(m);
    o.start(at);
    o.stop(at + dur);
  };
  const air = (
    at: number,
    dur: number,
    v: number,
    a: number,
    b: number,
    type: BiquadFilterType = "bandpass",
  ) => {
    const n = x.createBufferSource(),
      f = x.createBiquadFilter(),
      g = x.createGain();
    n.buffer = nb;
    f.type = type;
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(a, at);
    f.frequency.exponentialRampToValueAtTime(b, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(v, at + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    n.connect(f);
    f.connect(g);
    g.connect(m);
    n.start(at);
    n.stop(at + dur);
  };
  const chords = [
    [220, 261.63, 329.63],
    [174.61, 220, 261.63],
    [196, 246.94, 293.66],
    [164.81, 196, 246.94],
  ];
  const drums = s.sound === "beat",
    music = drums || s.sound === "soft";
  for (let b = 0, at = 0; music && at < s.len - 0.6; b++, at = b * 0.5) {
    if (drums) tone(120, at, 0.22, 0.42, "sine", 45);
    if (drums && b % 2) air(at, 0.09, 0.16, 5000, 3000, "highpass");
    if (drums) air(at + 0.25, 0.05, 0.07, 9000, 8000, "highpass");
    const ch = chords[Math.floor(b / 4) % 4];
    if (b % 4 === 0) ch.forEach((f) => tone(f, at, 1.9, drums ? 0.055 : 0.11, "triangle"));
    tone(ch[b % 3] * 2, at + 0.25, 0.3, drums ? 0.05 : 0.1, "triangle");
  }
  s.whoosh.forEach((t) => air(t, 0.5, s.sound === "soft" ? 0.2 : 0.5, 400, 4500));
  s.pop.forEach((t) => {
    tone(420, t, 0.12, 0.3, "sine", 980);
  });
  s.keys.forEach((t) => air(t, 0.03, 0.25, 3500, 2500));
  return x.startRendering();
}
