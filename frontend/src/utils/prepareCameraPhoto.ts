const uploadBudget = 8 * 1024 * 1024;
const maxSide = 4600;
const maxPixels = 18_000_000;
const nativeFormats = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const cameraPhotoTypes = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/** Preserve ordinary photos and resize large camera originals before uploading. */
export async function prepareCameraPhoto(
  file: File,
  jpegOrPngOnly = false,
  limits: { maxBytes?: number; maxDimension?: number; jpegOnly?: boolean } = {},
): Promise<File> {
  const byteLimit = limits.maxBytes ?? uploadBudget;
  const dimensionLimit = limits.maxDimension ?? maxSide;
  if (!file.size) throw new Error('Choose a photo that is not empty.');

  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error('This phone photo could not be opened. Export it as JPEG and try again.');
    }

    const { naturalWidth: width, naturalHeight: height } = image;
    const scale = Math.min(1, dimensionLimit / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
    const supported = limits.jpegOnly ? file.type === 'image/jpeg' : nativeFormats.has(file.type) && (!jpegOrPngOnly || file.type !== 'image/webp');
    if (supported && scale === 1 && file.size <= byteLimit) return file;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Your browser could not resize the photo.');
    for (const size of [scale, scale * 0.8, scale * 0.64]) {
      canvas.width = Math.max(1, Math.round(width * size));
      canvas.height = Math.max(1, Math.round(height * size));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.76, 0.64]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.type === 'image/jpeg' && blob.size && blob.size <= byteLimit) {
          const name = file.name.replace(/\.[^./]+$/, '') || 'photo';
          return new File([blob], name + '.jpg', { type: blob.type });
        }
      }
    }
    throw new Error('This photo could not be reduced to upload size. Try taking it at a lower resolution.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
