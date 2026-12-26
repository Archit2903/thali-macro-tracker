/** Downscale an image file to a JPEG (base64 + data-URL preview) before sending it to Gemini. */
export async function fileToJpegBase64(file: File, maxSide = 1024): Promise<{ base64: string; preview: string }> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can't open that picture. Try a JPG or PNG, or take a new photo.");
  });
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const preview = canvas.toDataURL("image/jpeg", 0.85);
  return { base64: preview.split(",")[1], preview };
}
