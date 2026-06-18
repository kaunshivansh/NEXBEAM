import { Filesystem, Directory } from '@capacitor/filesystem';

export async function writeNativeChunk(
  fileName: string, 
  base64Chunk: string, 
  isFirst: boolean
): Promise<void> {
  if (isFirst) {
    try {
      await Filesystem.deleteFile({
        path: fileName,
        directory: Directory.Documents
      });
    } catch {
      // File didn't exist, ignore safely
    }

    await Filesystem.writeFile({
      path: fileName,
      data: base64Chunk,
      directory: Directory.Documents
    });
  } else {
    await Filesystem.appendFile({
      path: fileName,
      data: base64Chunk,
      directory: Directory.Documents
    });
  }
}

export async function nativeSave(blob: Blob, fileName: string): Promise<string> {
  const reader = new FileReader();
  const base64Promise = new Promise<string>((resolve, reject) => {
    reader.onloadend = () => {
      try {
        const base64data = reader.result as string;
        resolve(base64data.split(',')[1]);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error);
  });
  
  reader.readAsDataURL(blob);
  const base64 = await base64Promise;

  await Filesystem.writeFile({
    path: fileName,
    data: base64,
    directory: Directory.Documents,
  });

  const uriResult = await Filesystem.getUri({
    path: fileName,
    directory: Directory.Documents
  });

  return uriResult.uri;
}
