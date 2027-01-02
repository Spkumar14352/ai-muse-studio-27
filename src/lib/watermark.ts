/** Small "Made with CreatorFlow AI" mark for videos made on a plan without videos. */
export function drawWatermark(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const size = Math.round(Math.min(W, H) * 0.03);
  const text = "Made with CreatorFlow AI";
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = `600 ${size}px Inter, Arial, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const pad = size * 0.7;
  const w = ctx.measureText(text).width + pad * 2;
  const h = size * 1.9;
  const x = W - w - size;
  const y = H * 0.015; // above the on-screen title
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillText(text, x + pad, y + h / 2);
  ctx.restore();
}
