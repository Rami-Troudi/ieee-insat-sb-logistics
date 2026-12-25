const LONGEST_SIDE = 1280;
/** The server accepts 500 KB; base64 text is a third longer. */
const MAX_TEXT = 660_000;

/** Reduces a phone photo to a small JPEG and returns it as base64, without its location data. */
export async function reducePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This photo cannot be read. Try another one.");
  });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.8, 0.6, 0.4]) {
    const text = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (text.length <= MAX_TEXT) return text;
  }
  throw new Error("This photo is too large. Try another one.");
}
