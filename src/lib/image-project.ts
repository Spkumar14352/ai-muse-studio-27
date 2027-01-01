// AI images live in account storage; the project row keeps only a small preview.
import { posterFromImage } from "@/lib/video-poster";
import { saveUrlToLibrary } from "@/lib/save-to-library";

/**
 * Saves the full picture to the Media Library and returns the project columns.
 * If storage refuses it, the full picture goes in the row as before, so an
 * image people paid for is never lost.
 */
export async function imageProjectColumns(
  image: string,
  opts: { title: string; ratio?: string; style?: string },
): Promise<{ thumbnail_url: string; metadata?: { image_path: string } }> {
  try {
    const preview = await posterFromImage(image, 640);
    if (!preview) return { thumbnail_url: image };
    const image_path = await saveUrlToLibrary({
      url: image,
      kind: "image",
      title: opts.title,
      tags: ["image", ...(opts.ratio ? [opts.ratio] : [])],
      metadata: { ratio: opts.ratio ?? null, style: opts.style ?? null },
    });
    return { thumbnail_url: preview, metadata: { image_path } };
  } catch (e) {
    console.warn("[images] storage save failed, keeping it in the project", e);
    return { thumbnail_url: image };
  }
}

/** The picture as a data URL: edits send the file itself, not a private link. */
export async function toDataUrl(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't open the image. Please refresh and try again.");
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read the image"));
    r.readAsDataURL(blob);
  });
}
