/**
 * Copy a picked file into memory straight away.
 *
 * On Android, files chosen from Google Drive, Downloads or another document provider are
 * backed by a temporary content:// grant. Reading them later (for example after an earlier
 * upload in the same batch has finished) can fail with NotReadableError, which shows up as
 * "can't access this file" or an upload that fails after selection succeeded. Reading the
 * bytes while the picker's grant is still active avoids that.
 */
export async function readSelectedFile(file: File): Promise<File> {
  try {
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.onabort = () => reject(new Error('File selection cancelled.'));
      reader.readAsArrayBuffer(file);
    });
    return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    try {
      const bytes = await new Response(file.stream()).arrayBuffer();
      return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
    } catch {
      throw new Error(`Your device did not let the browser read “${file.name}”. If it is in Google Drive or another `
        + 'cloud app, download it to the phone first, then attach the downloaded copy.');
    }
  }
}

export type SelectedFile = { name: string; file?: File; error?: string };

/**
 * Snapshot a whole selection in parallel, skipping files that are too large to need reading.
 * `readLimit(file)` returns the largest size worth reading for that file.
 */
export function snapshotSelection(files: File[], readLimit: (file: File) => number): Promise<SelectedFile[]> {
  return Promise.all(files.map(async file => {
    if (!file.size) return { name: file.name, error: `${file.name} is empty.` };
    if (file.size > readLimit(file)) return { name: file.name, file };
    try {
      return { name: file.name, file: await readSelectedFile(file) };
    } catch (reason) {
      return { name: file.name, error: reason instanceof Error ? reason.message : 'Could not read this file.' };
    }
  }));
}
