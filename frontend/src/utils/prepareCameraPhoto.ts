import { readSelectedFile } from './selectedFiles';
const uploadBudget = 8 * 1024 * 1024;
const maxSide = 4600;
const maxPixels = 18_000_000;
const nativeFormats = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Keep enough detail for classroom faces while limiting decoded image memory.
export const recognitionPhotoLimits = { maxBytes: 2 * 1024 * 1024, maxDimension: 3200, maxPixels: 8_000_000 };

export const cameraPhotoTypes = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/** Preserve ordinary photos and resize large camera originals before uploading. */
export async function prepareCameraPhoto(
  file: File,
  jpegOrPngOnly = false,
  limits: { maxBytes?: number; maxDimension?: number; maxPixels?: number; jpegOnly?: boolean } = {},
): Promise<File> {
  const byteLimit = limits.maxBytes ?? uploadBudget;
  const dimensionLimit = limits.maxDimension ?? maxSide;
  if (!file.size) throw new Error('Choose a photo that is not empty.');

  file = await readSelectedFile(file);
  const image = new Image();
  let url = URL.createObjectURL(file);
  let converted = false;
  let decodedPhoto: ImageBitmap | undefined;
  try {
    image.src = url;
    try {
      await image.decode();
    } catch {
      // A phone picker may return a provider-backed file with an incorrect MIME type.
      const bytes = await file.arrayBuffer();
      const copy = new File([bytes], file.name);
      try {
        decodedPhoto = await createImageBitmap(copy);
      } catch {
        let source: Blob = copy;
        const signature = new TextDecoder().decode(bytes.slice(4, 12));
        if (signature.startsWith('ftyp') || /\.hei[cf]$/i.test(file.name)) {
          try {
            const { heicTo } = await import('heic-to/csp');
            source = await heicTo({ blob: copy, type: 'image/jpeg', quality: 0.92 });
          } catch {
            throw new Error('Could not convert this phone photo. Save a JPEG copy or use Live camera.');
          }
        }
        URL.revokeObjectURL(url);
        url = URL.createObjectURL(source);
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('Unable to read this image. Choose the original from Files or use Live camera.'));
          image.src = url;
        });
        converted = true;
      }
    }

    const width = decodedPhoto?.width ?? image.naturalWidth;
    const height = decodedPhoto?.height ?? image.naturalHeight;
    const scale = Math.min(1, dimensionLimit / Math.max(width, height), Math.sqrt((limits.maxPixels ?? maxPixels) / (width * height)));
    const supported = limits.jpegOnly ? file.type === 'image/jpeg' : nativeFormats.has(file.type) && (!jpegOrPngOnly || file.type !== 'image/webp');
    if (!converted && !decodedPhoto && supported && scale === 1 && file.size <= byteLimit) return file;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Your browser could not resize the photo.');
    for (const size of [scale, scale * 0.8, scale * 0.64]) {
      // Round down: rounding up can land a few pixels over the server limit.
      canvas.width = Math.max(1, Math.floor(width * size));
      canvas.height = Math.max(1, Math.floor(height * size));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(decodedPhoto ?? image, 0, 0, canvas.width, canvas.height);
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
    decodedPhoto?.close();
    URL.revokeObjectURL(url);
  }
}

const resizableImage = /\.(jpe?g|png|webp|hei[cf])$/i;

/** Phone photos for chat: convert HEIC and shrink large originals; other files pass through. */
export async function prepareChatAttachment(file: File): Promise<File> {
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  const image = /^image\/(jpeg|png|webp|hei[cf])$/i.test(file.type) || resizableImage.test(file.name);
  if (!image || (!heic && file.size <= 4 * 1024 * 1024)) return file;
  return prepareCameraPhoto(file, false, { maxBytes: 4 * 1024 * 1024, maxDimension: 3200, maxPixels: 12_000_000 });
}
