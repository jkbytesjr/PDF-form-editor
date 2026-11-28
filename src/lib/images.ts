// Browser-only helpers for pictures the user chooses.
const MAX_SIDE = 2000;
const MAX_BYTES = 25 * 1024 * 1024;

export interface PickedImage {
  dataUrl: string;
  width: number;
  height: number;
}

/** Re-encodes any browser-readable picture as a PNG of sensible size. */
export async function toPng(file: File): Promise<PickedImage> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a picture file.");
  if (file.size > MAX_BYTES) throw new Error("Pictures over 25 MB are not supported.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
}

/**
 * Opens the file chooser and resolves with the picked picture. A dismissed
 * chooser simply never resolves: "cancel" events are not reliable (some Firefox
 * setups fire one before the choice), so the input is cleared next time instead.
 */
export function pickImage(): Promise<PickedImage | null> {
  return new Promise((resolve, reject) => {
    document.querySelectorAll("[data-image-picker]").forEach((old) => old.remove());
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("data-image-picker", "");
    input.style.display = "none";
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (file) toPng(file).then(resolve, reject);
      else resolve(null);
    };
    // Some browsers only open the chooser for inputs in the document.
    document.body.appendChild(input);
    input.click();
  });
}
