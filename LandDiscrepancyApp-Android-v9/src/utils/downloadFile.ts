import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  const chunks: string[] = [];
  const chunkSize = 8192;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(i, i + chunkSize))
    );
  }

  return btoa(chunks.join(''));
};

export async function saveReportFile(
  blob: Blob,
  fileName: string
): Promise<void> {

  if (!blob.size) {
    throw new Error('The generated report is empty.');
  }

  const safeName = fileName
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();

  if (!safeName) {
    throw new Error('Invalid report filename.');
  }

  if (Capacitor.isNativePlatform()) {

    if (
      !Capacitor.isPluginAvailable('Filesystem') ||
      !Capacitor.isPluginAvailable('Share')
    ) {
      throw new Error(
        'Android file-saving plugins are unavailable. Rebuild the APK after syncing Capacitor.'
      );
    }

    const base64 = await blobToBase64(blob);

    const result = await Filesystem.writeFile({
      path: safeName,
      data: base64,
      directory: Directory.Cache
    });

    await Share.share({
      title: safeName,
      files: [result.uri],
      dialogTitle: 'Save or share audit report'
    });

    return;
  }

  const url = URL.createObjectURL(blob);

  try {
    const link = document.createElement('a');

    link.href = url;
    link.download = safeName;
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
