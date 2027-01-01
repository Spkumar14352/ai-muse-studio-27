// Product Reel Maker: draws every frame on a 1080x1920 canvas, in the browser.
// One small line + one huge word at a time on a plain set; the user picks the set,
// the scenes, the transition and the pace (see DESIGN_OPTIONS in plan.ts).
import {
  isRtl,
  letters,
  money,
  PACE,
  palette,
  planScenes,
  rgba,
  shade,
  type Palette,
  type ReelInput,
} from "./plan";

type C = CanvasRenderingContext2D;
type Pic = CanvasImageSource & { width: number; height: number };
const W = 1080,
  H = 1920,
  INK = "#111B35";
export const REEL_W = W;
export const REEL_H = H;
/** How long a moving transition takes. */
const MOVE = 0.5;
export type ReelPart = "opening" | "points" | "showcase" | "price" | "end";
/* Set at the start of every frame, so two reels can never mix colours. */
let HOT = "#ea580c";
let LOOK: Palette = palette("studio", HOT);
const F = '"Noto Sans","Noto Sans Telugu","Noto Sans Devanagari",sans-serif';
const cl = (v: number) => Math.max(0, Math.min(1, v));
const out = (v: number) => 1 - Math.pow(1 - cl(v), 4);
const io = (v: number) => {
  v = cl(v);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
};
const land = (v: number) => {
  const u = cl(v) - 1;
  return 1 + 2.4 * u * u * u + 1.4 * u * u;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const make = (w: number, h: number) => {
  const v = document.createElement("canvas");
  v.width = w;
  v.height = h;
  return v;
};
const rr = (c: C, x: number, y: number, w: number, h: number, r: number) => {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
};

function backdrop(back: Palette["back"]): HTMLCanvasElement {
  const v = make(W, H),
    c = v.getContext("2d")!;
  c.fillStyle = back[2];
  c.fillRect(0, 0, W, H);
  const g = c.createRadialGradient(W / 2, 820, 80, W / 2, 860, 1180);
  g.addColorStop(0, back[0]);
  g.addColorStop(0.5, back[1]);
  g.addColorStop(1, back[2]);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  return v;
}
function fit(c: C, s: string, px: number, max: number, weight: number) {
  c.font = `${weight} ${px}px ${F}`;
  const w = c.measureText(s).width;
  return w > max ? (px * max) / w : px;
}
/* Small black line: words come one after the other. */
function small(c: C, s: string, y: number, t: number, off: number, px = 46) {
  if (t < 0 || off >= 1) return;
  const words = isRtl(s) ? [s] : s.split(/\s+/);
  px = fit(c, s, px, 860, 700);
  c.font = `700 ${px}px ${F}`;
  let x = W / 2 - c.measureText(s).width / 2;
  const sp = c.measureText(" ").width;
  c.textAlign = "left";
  c.fillStyle = LOOK.text;
  words.forEach((w, i) => {
    const e = out((t - i * 0.09) / 0.25),
      b = (1 - e) * 10 + off * 12;
    c.save();
    c.globalAlpha = e * (1 - off);
    if (b > 0.3) c.filter = `blur(${b}px)`;
    c.fillText(w, x, y + (1 - e) * 12);
    c.restore();
    x += c.measureText(w).width + sp;
  });
}
/* Huge coloured word: letters blur in from the left. */
function huge(c: C, s: string, y: number, t: number, off: number, px = 150, fill = LOOK.big) {
  if (t < 0 || off >= 1) return;
  px = fit(c, s, px, 900, 900);
  c.font = `900 ${px}px ${F}`;
  c.textAlign = "left";
  const gs = isRtl(s) ? [s] : letters(s),
    full = c.measureText(s).width,
    x0 = W / 2 - full / 2,
    step = Math.min(0.045, 0.45 / gs.length);
  let before = "";
  gs.forEach((g, i) => {
    const x = x0 + c.measureText(before + g).width - c.measureText(g).width;
    before += g;
    if (g === " ") return;
    const e = out((t - i * step) / 0.3);
    if (e <= 0) return;
    const b = (1 - e) * 22 + off * 16;
    c.save();
    c.globalAlpha = e * (1 - off);
    if (b > 0.4) c.filter = `blur(${b}px)`;
    else {
      c.shadowColor = rgba(HOT, 0.22);
      c.shadowBlur = 22;
      c.shadowOffsetY = 8;
    }
    c.fillStyle = fill;
    c.fillText(g, x, y + (1 - e) * 26);
    c.restore();
  });
}
type Pose = { x: number; y: number; w: number; r: number; sx: number; sk: number; a: number };
const pose = (x: number, y: number, w: number, r = 0, sx = 1, sk = 0, a = 1): Pose => ({
  x,
  y,
  w,
  r,
  sx,
  sk,
  a,
});
const blend = (p: Pose, q: Pose, t: number): Pose => {
  const o = {} as Pose;
  (Object.keys(p) as (keyof Pose)[]).forEach((k) => {
    o[k] = mix(p[k], q[k], t);
  });
  return o;
};
/* A photo as a real card with thickness, shadow and a light sweep. The whole photo is kept, so the product is never cut. */
function card(c: C, pic: HTMLCanvasElement, p: Pose, shine = -1) {
  if (p.a <= 0.01 || Math.abs(p.sx) < 0.01) return;
  const w = p.w,
    h = (w * pic.height) / pic.width;
  c.save();
  c.globalAlpha = p.a;
  c.translate(p.x, p.y);
  c.rotate(p.r);
  c.transform(p.sx, p.sk, 0, 1, 0, 0);
  c.save();
  c.shadowColor = "rgba(17,27,53,.28)";
  c.shadowBlur = 60;
  c.shadowOffsetY = 34;
  c.fillStyle = "#fff";
  rr(c, -w / 2, -h / 2, w, h, 44);
  c.fill();
  c.restore();
  c.fillStyle = "#c9ccd6";
  rr(c, -w / 2 + 6, -h / 2 + 8, w, h, 44);
  c.fill();
  c.fillStyle = "#fff";
  rr(c, -w / 2, -h / 2, w, h, 44);
  c.fill();
  c.save();
  rr(c, -w / 2 + 12, -h / 2 + 12, w - 24, h - 24, 34);
  c.clip();
  c.drawImage(pic, -w / 2 + 12, -h / 2 + 12, w - 24, h - 24);
  if (shine >= 0 && shine <= 1) {
    const x = mix(-w, w, shine),
      g = c.createLinearGradient(x - 120, 0, x + 120, 60);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,.5)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(-w / 2, -h / 2, w, h);
  }
  c.restore();
  c.restore();
}
function ball(c: C, x: number, y: number, r: number, hot: boolean) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r);
  g.addColorStop(0, hot ? shade(HOT, 0.5) : "#6d7796");
  g.addColorStop(0.45, hot ? HOT : "#1c2747");
  g.addColorStop(1, hot ? shade(HOT, -0.3) : "#090f20");
  c.save();
  c.shadowColor = "rgba(17,27,53,.35)";
  c.shadowBlur = 24;
  c.shadowOffsetY = 12;
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
  c.restore();
}
const tick = (c: C, x: number, y: number, r: number, t: number) => {
  c.save();
  c.strokeStyle = "#fff";
  c.lineWidth = r * 0.2;
  c.lineCap = c.lineJoin = "round";
  c.setLineDash([r * 1.7]);
  c.lineDashOffset = r * 1.7 * (1 - out(t));
  c.beginPath();
  c.moveTo(x - r * 0.4, y + r * 0.02);
  c.lineTo(x - r * 0.1, y + r * 0.32);
  c.lineTo(x + r * 0.44, y - r * 0.3);
  c.stroke();
  c.restore();
};
/* The running checklist: each point is added and stays, so the viewer sees value stack up. */
function row(
  c: C,
  s: string,
  x: number,
  y: number,
  w: number,
  t: number,
  hot: boolean,
  off: number,
) {
  if (t < 0 || off >= 1) return;
  const z = mix(0.6, 1, land(t / 0.4)),
    h = 132;
  c.save();
  c.globalAlpha = cl(t / 0.12) * (1 - off);
  c.translate(x + w / 2 + off * 260, y);
  c.scale(z, z);
  c.shadowColor = hot ? rgba(HOT, 0.28) : "rgba(17,27,53,.14)";
  c.shadowBlur = 34;
  c.shadowOffsetY = 14;
  c.fillStyle = "#fff";
  rr(c, -w / 2, -h / 2, w, h, 34);
  c.fill();
  c.shadowColor = "transparent";
  if (hot) {
    c.strokeStyle = HOT;
    c.lineWidth = 5;
    c.stroke();
  }
  ball(c, -w / 2 + 70, 0, 38, hot);
  tick(c, -w / 2 + 70, 0, 38, (t - 0.18) / 0.3);
  const px = fit(c, s, 42, w - 150, 700);
  c.font = `700 ${px}px ${F}`;
  c.fillStyle = INK;
  c.textAlign = "left";
  c.fillText(s, -w / 2 + 126, px * 0.35);
  c.restore();
}
function rays(c: C, x: number, y: number, r: number, t: number) {
  if (t < 0 || t > 0.6) return;
  const e = out(t / 0.5);
  c.save();
  c.globalAlpha = 1 - cl((t - 0.25) / 0.35);
  c.lineWidth = 7;
  c.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    c.strokeStyle = i % 2 ? LOOK.big : LOOK.text;
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r * (0.8 + e * 0.35), y + Math.sin(a) * r * 0.55 * (0.8 + e * 0.35));
    c.lineTo(x + Math.cos(a) * r * (0.9 + e * 0.5), y + Math.sin(a) * r * 0.55 * (0.9 + e * 0.5));
    c.stroke();
  }
  c.restore();
}

/* The two busiest areas of a photo (stitching, buttons, dial...), so a zoom never lands on empty background. */
function busy(v: HTMLCanvasElement): [number, number][] {
  const n = 40,
    m = 50,
    q = make(n, m),
    c = q.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(v, 0, 0, n, m);
  let d: Uint8ClampedArray;
  try {
    d = c.getImageData(0, 0, n, m).data;
  } catch {
    return [
      [0.5, 0.36],
      [0.5, 0.62],
    ];
  }
  const L = (x: number, y: number) => {
      const i = (y * n + x) * 4;
      return d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
    },
    all: [number, number, number][] = [];
  for (let gy = 0; gy < 4; gy++)
    for (let gx = 0; gx < 3; gx++) {
      let e = 0;
      const x0 = 8 + gx * 8,
        y0 = 9 + gy * 8;
      for (let y = y0; y < y0 + 9; y++)
        for (let x = x0; x < x0 + 8; x++)
          e += Math.min(60, Math.abs(L(x, y) - L(x + 1, y)) + Math.abs(L(x, y) - L(x, y + 1)));
      const px = (x0 + 4) / n,
        py = (y0 + 4.5) / m;
      all.push([e * (1 - 1.5 * Math.hypot(px - 0.5, py - 0.48)), px, py]);
    }
  all.sort((a, b) => b[0] - a[0]);
  const a = all[0],
    b = all.find((k) => Math.hypot(k[1] - a[1], k[2] - a[2]) > 0.17) ?? all[1];
  return [
    [a[1], a[2]],
    [b[1], b[2]],
  ];
}
function lines2(c: C, s: string, max: number): string[] {
  const o: string[] = [""];
  for (const w of s.split(/\s+/)) {
    const k = o.length - 1,
      n = (o[k] + " " + w).trim();
    if (c.measureText(n).width <= max || !o[k]) o[k] = n;
    else o.push(w);
  }
  if (o.length > 2) {
    o.length = 2;
    while (c.measureText(o[1] + "…").width > max) o[1] = o[1].slice(0, -1);
    o[1] += "…";
  }
  return o;
}

/* Every photo is fitted whole on the same 4:5 white sheet. Sheets are kept per photo, so
   trying styles in the live preview doesn't redo the work or fill the phone's memory. */
const sheets = new WeakMap<object, HTMLCanvasElement>();
function sheet(p: Pic): HTMLCanvasElement {
  const old = sheets.get(p);
  if (old) return old;
  const v = make(1200, 1500),
    c = v.getContext("2d")!,
    k = Math.min(1200 / p.width, 1500 / p.height);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 1200, 1500);
  c.imageSmoothingQuality = "high";
  c.drawImage(p, 600 - (p.width * k) / 2, 750 - (p.height * k) / 2, p.width * k, p.height * k);
  sheets.set(p, v);
  return v;
}
const spotsOf = new WeakMap<object, [number, number][]>();
function details(v: HTMLCanvasElement): [number, number][] {
  const d = spotsOf.get(v) ?? busy(v);
  spotsOf.set(v, d);
  return d;
}

export function reelScenes(photos: Pic[], input: ReelInput, logo: Pic | null = null) {
  const plan = planScenes(input, photos.length),
    look = palette(input.design.look, input.color),
    { transition } = input.design,
    speed = PACE[input.design.pace],
    { hook, brand, site, title: name } = input,
    hasPrice = input.price !== null;
  HOT = input.color;
  LOOK = look;
  const pics = photos.slice(0, 6).map(sheet);
  const pts = input.points,
    bg = backdrop(look.back),
    word = input.headline,
    at = (i: number) => pics[i % pics.length],
    P = 2,
    amount = input.price ?? 0,
    cost = hasPrice ? money(amount, input.currency) : "";
  const spots = details(pics[0]),
    lens = make(800, 1000),
    lc = lens.getContext("2d")!;
  lc.imageSmoothingQuality = "high";
  type Seg = {
    len: number;
    pop: number[];
    draw: (c: C, u: number, off: number, bob: number) => void;
  };
  const title = (c: C, u: number, off: number, late = 0.55) => {
    small(c, hook, 300, u - 0.02, off);
    huge(c, word, 482, u - late, off, 190);
  };
  const price = (c: C, u: number, y: number, off: number, px = 230, fill = LOOK.big) => {
    if (u < 0) return;
    const z = 1 + 0.12 * Math.max(0, 1 - Math.abs(u - 0.8) / 0.14);
    c.save();
    c.globalAlpha = cl(u / 0.15) * (1 - off);
    c.translate(W / 2, y);
    c.scale(z, z);
    c.font = `900 ${fit(c, cost, px, 860, 900)}px ${F}`;
    c.textAlign = "center";
    c.fillStyle = fill;
    c.shadowColor = rgba(HOT, 0.3);
    c.shadowBlur = 40;
    c.shadowOffsetY = 14;
    c.fillText(money(u >= 0.8 ? amount : Math.floor(amount * out(u / 0.8)), input.currency), 0, 0);
    c.restore();
  };

  /* Starts inside the fabric, pulls back to the whole product. */
  const reveal: Seg = {
    len: 3,
    pop: [1.15],
    draw(c, u, off, bob) {
      const e = io(u / 1.15),
        w = Math.exp(mix(Math.log(2500), Math.log(640), e)),
        h = w * 1.25,
        [fx, fy] = spots[0];
      card(
        c,
        at(0),
        pose(
          mix(W / 2 - (fx - 0.5) * w, W / 2, e),
          mix(960 - (fy - 0.5) * h, 1010, e) + bob * e,
          w,
        ),
        (u - 1.5) / 0.8,
      );
      if (e < 1) {
        c.save();
        c.globalAlpha = 1 - cl((e - 0.75) / 0.25);
        c.fillStyle = look.back[1];
        c.font = `700 46px ${F}`;
        const pw = Math.min(900, c.measureText(hook).width + 90);
        rr(c, W / 2 - pw / 2, 238, pw, 92, 46);
        c.fill();
        c.restore();
      }
      title(c, u, off, 1.0);
    },
  };
  /* Snaps to the two busiest details, then back out. */
  const zoom: Seg = {
    len: 3.4,
    pop: [0.95, 1.85, 2.7],
    draw(c, u, off, bob) {
      const q1 = io((u - 0.9) / 0.35),
        q2 = io((u - 1.8) / 0.35),
        q3 = io((u - 2.65) / 0.4),
        z = 1 + 0.95 * (q1 - q3),
        fx = mix(spots[0][0], spots[1][0], q2),
        fy = mix(spots[0][1], spots[1][1], q2),
        sw = 1200 / z,
        sh = 1500 / z,
        sx = Math.max(0, Math.min(1200 - sw, fx * 1200 - sw / 2)),
        sy = Math.max(0, Math.min(1500 - sh, fy * 1500 - sh / 2));
      lc.drawImage(at(0), sx, sy, sw, sh, 0, 0, 800, 1000);
      card(c, lens, pose(W / 2, mix(1900, 1010, land(u / 0.6)) + bob, 640));
      const k = q1 - q3;
      if (k > 0.02) {
        c.save();
        c.globalAlpha = k;
        c.translate(W / 2, 1010 + bob);
        c.strokeStyle = HOT;
        c.lineWidth = 9;
        c.lineCap = "round";
        const a = mix(300, 230, k),
          b = mix(380, 290, k);
        for (const [i, j] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          c.beginPath();
          c.moveTo(i * a, j * (b - 70));
          c.lineTo(i * a, j * b);
          c.lineTo(i * (a - 70), j * b);
          c.stroke();
        }
        c.restore();
      }
      title(c, u, off, 0.45);
    },
  };
  /* Flies through one photo into the next. */
  const jump: Seg = {
    len: 3.4,
    pop: pics.length > 2 ? [1.2, 2.2] : pics.length > 1 ? [1.2] : [],
    draw(c, u, off, bob) {
      const n = Math.min(3, pics.length),
        hop = (i: number) => io((u - 1.0 - i * 1.0) / 0.5);
      for (let i = n - 1; i >= 0; i--) {
        const inn = i ? hop(i - 1) : land(u / 0.6),
          gone = i < n - 1 ? hop(i) : 0;
        if (inn <= 0 || gone >= 1) continue;
        card(
          c,
          at(i),
          pose(
            W / 2,
            1010 + bob,
            640 * mix(0.25, 1, inn) * Math.exp(gone * 1.5),
            0,
            1,
            0,
            cl(inn * 3) * (1 - gone * gone),
          ),
          -1,
        );
      }
      title(c, u, off, 0.4);
    },
  };
  const spot = (i: number) => pose(i % 2 ? 300 : 780, 965, 500, i % 2 ? -0.035 : 0.035);
  const list: Seg = {
    len: pts.length * P,
    pop: pts.map((_, i) => i * P + 0.5),
    draw(c, t, off0, bob) {
      const i = Math.min(pts.length - 1, Math.floor(t / P)),
        u = t - i * P,
        off = Math.max(off0, i < pts.length - 1 ? cl((u - P + 0.22) / 0.22) : 0),
        from = i ? spot(i - 1) : pose(W / 2, 1010, 640),
        q = io(u / 0.55),
        p = blend(from, spot(i), q),
        turn = Math.cos(q * Math.PI);
      small(c, i === 0 ? "you get" : i === pts.length - 1 ? "and" : "with", 300, u - 0.12, off);
      huge(c, pts[i], 450, u - 0.25, off, 140);
      for (let k = 0; k <= i; k++) {
        const side = (n: number) => (n % 2 ? 580 : 50);
        row(
          c,
          pts[k],
          mix(side(i ? i - 1 : 0), side(i), i ? q : 1),
          800 + k * 165,
          450,
          k === i ? u - 0.45 : 9,
          k === i,
          off0,
        );
      }
      card(
        c,
        turn > 0 ? at(i) : at(i + 1),
        { ...p, y: p.y + bob, sx: Math.max(0.02, Math.abs(turn)) },
        (u - 0.8) / 0.7,
      );
    },
  };
  const orbit: Seg = {
    len: 2.3,
    pop: [],
    draw(c, u, off, bob) {
      const e = out(u / 0.7),
        n = Math.max(5, pics.length + 1),
        spin = u * 0.85 + (1 - e) * 1.6;
      small(c, "see it from", 300, u - 0.1, off);
      huge(c, "Every Angle", 450, u - 0.25, off, 150);
      c.save();
      c.strokeStyle = look.big;
      c.lineWidth = 16;
      c.globalAlpha = e * (1 - off);
      c.beginPath();
      c.ellipse(W / 2, 1335, 470, 74, 0, 0, 7);
      c.stroke();
      c.restore();
      for (const { k, a, z } of Array.from({ length: n }, (_, k) => {
        const a = spin + (k / n) * Math.PI * 2;
        return { k, a, z: Math.cos(a) };
      }).sort((a, b) => a.z - b.z))
        card(
          c,
          at(k),
          pose(
            W / 2 + Math.sin(a) * 400 * e,
            980 + z * 42 + bob,
            mix(200, 470, (z + 1) / 2),
            0,
            Math.max(0.12, Math.abs(z) * 0.55 + 0.45),
            Math.sin(a) * -0.16,
            cl(e * 2) * (1 - off),
          ),
        );
    },
  };
  /* The product as a magazine cover with the price on it. */
  const cover: Seg = {
    len: 3,
    pop: [1.3],
    draw(c, u, off, bob) {
      const q = out(u / 0.7),
        sx = Math.sin((q * Math.PI) / 2),
        z = 1 + u * 0.012;
      c.save();
      c.globalAlpha = 1 - off;
      c.translate(W / 2, 835 + bob);
      c.rotate(mix(0.12, -0.02, q));
      c.scale(Math.max(0.02, sx) * z, z);
      c.shadowColor = "rgba(17,27,53,.32)";
      c.shadowBlur = 70;
      c.shadowOffsetY = 40;
      c.fillStyle = "#fff";
      c.fillRect(-400, -590, 800, 1180);
      c.shadowColor = "transparent";
      for (let i = 3; i > 0; i--) {
        c.fillStyle = i % 2 ? "#d9dbe2" : "#eef0f4";
        c.fillRect(400, -584 + i * 3, i * 4, 1176);
      }
      c.fillStyle = INK;
      c.textAlign = "center";
      c.font = `900 ${fit(c, brand.toUpperCase(), 170, 730, 900)}px ${F}`;
      c.fillText(brand.toUpperCase(), 0, -455);
      c.fillStyle = HOT;
      c.fillRect(-365, -432, 730, 7);
      const pw = 600,
        ph = 750;
      c.drawImage(at(0), -pw / 2, -410, pw, ph);
      c.textAlign = "left";
      c.fillStyle = INK;
      const wp = fit(c, word, 62, 380, 900);
      c.font = `900 ${wp}px ${F}`;
      c.fillText(word, -365, 435);
      c.font = `700 34px ${F}`;
      c.fillStyle = "#5a6480";
      if (site) {
        const sp = fit(c, `Now at ${site}`, 34, 380, 700);
        c.font = `700 ${sp}px ${F}`;
        c.fillText(`Now at ${site}`, -365, 495);
      }
      const k = land((u - 0.9) / 0.4);
      if (hasPrice && u > 0.9) {
        c.save();
        c.translate(225, 450);
        c.rotate(-0.08);
        c.scale(k, k);
        c.fillStyle = HOT;
        rr(c, -160, -88, 320, 176, 28);
        c.fill();
        c.fillStyle = "#fff";
        c.textAlign = "center";
        c.font = `900 ${fit(c, cost, 118, 270, 900)}px ${F}`;
        c.fillText(cost, 0, 40);
        c.restore();
      }
      c.restore();
    },
  };
  /* The product page on a phone, with one tap on the button. */
  const phone: Seg = {
    len: 3.2,
    pop: [1.15, 2.05],
    draw(c, u, off, bob) {
      small(c, "all this for just", 300, u - 0.1, off);
      price(c, u - 0.3, 500, off);
      rays(c, W / 2, 430, 470, u - 1.0);
      const e = land(u / 0.65),
        w = 470,
        h = 860;
      c.save();
      c.globalAlpha = 1 - off;
      c.translate(W / 2, mix(1950, 1050, e) + bob);
      c.rotate(mix(0.2, 0.025, out(u / 0.8)));
      c.shadowColor = "rgba(17,27,53,.4)";
      c.shadowBlur = 70;
      c.shadowOffsetY = 40;
      c.fillStyle = "#0b1122";
      rr(c, -w / 2 - 14, -h / 2 - 14, w + 28, h + 28, 72);
      c.fill();
      c.shadowColor = "transparent";
      rr(c, -w / 2, -h / 2, w, h, 58);
      c.clip();
      c.fillStyle = "#fff";
      c.fillRect(-w / 2, -h / 2, w, h);
      c.fillStyle = INK;
      c.fillRect(-w / 2, -h / 2, w, 104);
      c.fillStyle = "#0b1122";
      rr(c, -62, -h / 2 + 14, 124, 30, 15);
      c.fill();
      c.fillStyle = "#fff";
      c.textAlign = "center";
      c.font = `900 ${fit(c, brand, 34, 400, 900)}px ${F}`;
      c.fillText(brand, 0, -h / 2 + 86);
      c.drawImage(at(0), -190, -h / 2 + 118, 380, 475);
      c.textAlign = "left";
      c.fillStyle = INK;
      const long = name.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), "");
      c.font = `700 ${fit(c, long, 27, 400, 700)}px ${F}`;
      lines2(c, name, 400).forEach((s, i) => c.fillText(s, -200, 205 + i * 35));
      c.font = `900 50px ${F}`;
      c.fillStyle = HOT;
      c.fillText(cost, -200, 305);
      const tap = u > 2.0,
        dn = Math.max(0, 1 - Math.abs(u - 2.05) / 0.14);
      c.save();
      c.translate(0, 366);
      c.scale(1 - dn * 0.06, 1 - dn * 0.06);
      c.fillStyle = tap ? "#0f8a4b" : HOT;
      rr(c, -200, -38, 400, 76, 38);
      c.fill();
      c.fillStyle = "#fff";
      c.textAlign = "center";
      c.font = `700 34px ${F}`;
      c.fillText(tap ? "Added to cart" : "Add to cart", 0, 12);
      c.restore();
      const f = cl((u - 1.4) / 0.5) * (1 - cl((u - 2.3) / 0.3));
      if (f > 0) {
        c.globalAlpha = f * 0.45 * (1 - off);
        c.fillStyle = INK;
        c.beginPath();
        c.arc(
          mix(160, 60, io((u - 1.4) / 0.55)),
          mix(480, 370, io((u - 1.4) / 0.55)),
          34 - dn * 8,
          0,
          7,
        );
        c.fill();
      }
      c.restore();
    },
  };
  /* A torn sheet slides up with the price. */
  const torn = (() => {
    let q = 11;
    const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 28 }, () => [r(), r()]);
  })();
  const paper: Seg = {
    len: 3,
    pop: [0.35, 1.35],
    draw(c, u, off, bob) {
      small(c, "all this", 300, u - 0.05, off);
      huge(c, "For Just", 450, u - 0.2, off, 150);
      card(c, at(0), pose(W / 2, 830 + bob, 520, 0.02), (u - 1.6) / 0.8);
      const y = mix(2050, 1080, land((u - 0.25) / 0.6)) + off * 900,
        edge = (dy: number, n: number) => {
          c.beginPath();
          c.moveTo(-20, y + dy);
          torn.forEach((k, i) =>
            c.lineTo((i / 27) * (W + 40) - 20, y + dy + k[n] * 46 + Math.sin(i * 0.7) * 10),
          );
          c.lineTo(W + 20, H + 20);
          c.lineTo(-20, H + 20);
          c.closePath();
        };
      c.save();
      c.shadowColor = "rgba(17,27,53,.35)";
      c.shadowBlur = 50;
      c.shadowOffsetY = -14;
      c.fillStyle = "#fff";
      edge(-24, 0);
      c.fill();
      c.restore();
      c.fillStyle = "#f6eeda";
      edge(6, 1);
      c.fill();
      if (u > 0.6) price(c, u - 0.6, y + 285, off, 250, HOT);
    },
  };
  const end: Seg = {
    len: 2.8,
    pop: site ? [1.78] : [],
    draw(c, u, _off, bob) {
      const e = io(u / 0.6),
        k = Math.floor(cl((u - 0.75) / 0.8) * site.length),
        done = u > 1.75;
      small(c, "get yours at", 300, u - 0.1, 0);
      huge(c, brand, 470, u - 0.25, 0, 180);
      card(c, at(0), blend(pose(W / 2, 1000 + bob, 560, 0, 1, 0, 0), pose(W / 2, 880, 500), e));
      if (logo) {
        const k2 = Math.min(360 / logo.width, 100 / logo.height);
        c.save();
        c.globalAlpha = cl((u - 0.2) / 0.3);
        c.drawImage(
          logo,
          W / 2 - (logo.width * k2) / 2,
          225 - logo.height * k2,
          logo.width * k2,
          logo.height * k2,
        );
        c.restore();
      }
      if (!site || u <= 0.4) return;
      const z = land((u - 0.4) / 0.45);
      c.save();
      c.translate(W / 2, 1310);
      c.scale(mix(0.7, 1, z), mix(0.7, 1, z));
      c.globalAlpha = cl((u - 0.4) / 0.12);
      c.shadowColor = "rgba(17,27,53,.25)";
      c.shadowBlur = 50;
      c.shadowOffsetY = 20;
      c.fillStyle = "#fff";
      rr(c, -410, -72, 820, 144, 72);
      c.fill();
      c.shadowColor = "transparent";
      c.font = `700 ${fit(c, site, 58, 610, 700)}px ${F}`;
      c.fillStyle = INK;
      c.textAlign = "left";
      const s = site.slice(0, k);
      c.fillText(s, -350, 20);
      if (!done && Math.floor(u * 5) % 2 === 0)
        c.fillRect(-344 + c.measureText(s).width, -32, 5, 62);
      ball(c, 338, 0, 50, done);
      c.strokeStyle = "#fff";
      c.lineWidth = 8;
      c.lineCap = c.lineJoin = "round";
      if (done) tick(c, 338, 0, 50, (u - 1.75) / 0.3);
      else {
        c.beginPath();
        c.moveTo(338, 20);
        c.lineTo(338, -20);
        c.moveTo(320, -3);
        c.lineTo(338, -21);
        c.lineTo(356, -3);
        c.stroke();
      }
      c.restore();
      small(c, "Link in bio", 1448, u - 1.8, 0, 44);
    },
  };

  const parts: [ReelPart, Seg | null][] = [
      ["opening", { reveal, zoom, jump }[plan.opening]],
      ["points", pts.length ? list : null],
      ["showcase", plan.showcase === "orbit" ? orbit : null],
      ["price", plan.priceScene === "none" ? null : { cover, phone, paper }[plan.priceScene]],
      ["end", end],
    ],
    used = parts.filter((p): p is [ReelPart, Seg] => !!p[1]),
    segs = used.map((p) => p[1]),
    starts: number[] = [];
  let total = 0;
  for (const x of segs) {
    starts.push(total);
    total += x.len;
  }
  /* The leaving scene is held on its own sheet while the next one comes in. */
  const held = make(W, H),
    hc = held.getContext("2d", { alpha: false })!;
  const scene = (x: C, i: number, u: number, off: number, t: number) => {
    x.drawImage(bg, 0, 0);
    segs[i].draw(x, u, off, Math.sin(t * 2.1) * 7);
  };
  const reset = (x: C) => {
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1;
    x.filter = "none";
    x.textBaseline = "alphabetic";
  };
  function draw(c: C, seconds: number) {
    const t = seconds * speed;
    HOT = input.color;
    LOOK = look;
    reset(c);
    let i = segs.length - 1;
    while (i && t < starts[i]) i--;
    const u = t - starts[i],
      last = i === segs.length - 1,
      left = segs[i].len - u;
    if (transition === "fade") return scene(c, i, u, last ? 0 : cl((0.22 - left) / 0.22), t);
    if (transition === "flash") {
      scene(c, i, u, 0, t);
      const a = Math.max(i ? 1 - u / 0.28 : 0, last ? 0 : 1 - left / 0.1);
      if (a > 0) {
        c.globalAlpha = a;
        c.fillStyle = "#fff";
        c.fillRect(0, 0, W, H);
      }
      return;
    }
    const e = io(u / MOVE);
    if (!i || u >= MOVE) return scene(c, i, u, 0, t);
    reset(hc);
    scene(hc, i - 1, segs[i - 1].len + u, 0, t);
    c.save();
    if (transition === "slide") {
      c.drawImage(held, -W * e, 0);
      c.translate(W * (1 - e), 0);
      c.beginPath();
      c.rect(0, 0, W, H);
      c.clip();
      scene(c, i, u, 0, t);
    } else if (transition === "zoom") {
      scene(c, i, u, 0, t);
      const z = Math.exp(e * 1.3);
      c.globalAlpha = 1 - e * e;
      c.drawImage(held, W / 2 - (W * z) / 2, 960 - 960 * z, W * z, H * z);
    } else {
      c.drawImage(held, 0, 0);
      c.beginPath();
      c.arc(W / 2, 960, 1 + e * 1120, 0, 7);
      c.clip();
      scene(c, i, u, 0, t);
    }
    c.restore();
  }
  const real = (v: number[]) => v.map((x) => x / speed);
  return {
    draw,
    len: total / speed,
    plan,
    /** When each part starts, in seconds, so the preview can jump to it. */
    marks: Object.fromEntries(used.map(([name], i) => [name, starts[i] / speed])) as Partial<
      Record<ReelPart, number>
    >,
    sound: input.design.sound,
    whoosh: real(
      starts.map((x) => x + 0.05).concat(pts.slice(1).map((_, i) => starts[1] + (i + 1) * P)),
    ),
    pop: real(segs.flatMap((x, i) => x.pop.map((p) => p + starts[i]))),
    keys: !site ? [] : real(Array.from({ length: 13 }, (_, i) => total - 2.8 + 0.78 + i * 0.061)),
  };
}
