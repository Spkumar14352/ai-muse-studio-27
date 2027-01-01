// Small cover pictures for project cards.

/** A light JPEG (about 30 KB) made from a scene picture, or null if it can't be read. */
export async function posterFromImage(src: string | null | undefined, width = 400): Promise<string | null> {
  if (!src) return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = src;
    await img.decode();
    const k = Math.min(1, width / img.naturalWidth);
    const v = document.createElement("canvas");
    v.width = Math.round(img.naturalWidth * k);
    v.height = Math.round(img.naturalHeight * k);
    const c = v.getContext("2d");
    if (!c) return null;
    c.fillStyle = "#fff"; // JPEG has no transparency
    c.fillRect(0, 0, v.width, v.height);
    c.drawImage(img, 0, 0, v.width, v.height);
    return v.toDataURL("image/jpeg", 0.78);
  } catch {
    return null; // the card then shows the video's own first frame
  }
}

/** Asks the browser to show a frame shortly after the start, where the picture has faded in. */
export const frameUrl = (url: string) => `${url.split("#")[0]}#t=0.8`;
