import { Filesystem, Directory } from '@capacitor/filesystem';

export class NativeChunkStore {
  private static getSessionDir(sessionId: string): string {
    return `.nexbeam_chunks_${sessionId}`;
  }

  static async writeChunk(
    sessionId: string,
    chunkIndex: number,
    data: Uint8Array
  ): Promise<void> {
    const dir = this.getSessionDir(sessionId);
    
    // Ensure parent directory exists
    try {
      await Filesystem.mkdir({
        path: dir,
        directory: Directory.Cache,
        recursive: true
      });
    } catch {
      // directory already exists
    }

    // Convert Uint8Array to Base64 safely
    let binary = '';
    const len = data.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(data[i]);
    }
    const base64 = btoa(binary);

    await Filesystem.writeFile({
      path: `${dir}/${chunkIndex}`,
      data: base64,
      directory: Directory.Cache
    });
  }

  static async readChunk(
    sessionId: string,
    chunkIndex: number
  ): Promise<Uint8Array | null> {
    const dir = this.getSessionDir(sessionId);
    try {
      const result = await Filesystem.readFile({
        path: `${dir}/${chunkIndex}`,
        directory: Directory.Cache
      });
      
      // Convert base64 back to Uint8Array
      const binary = atob(result.data as string);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    } catch {
      return null;
    }
  }

  static async clearSession(sessionId: string): Promise<void> {
    const dir = this.getSessionDir(sessionId);
    try {
      await Filesystem.rmdir({
        path: dir,
        directory: Directory.Cache,
        recursive: true
      });
    } catch {
      // already cleared or doesn't exist
    }
  }

  static async reconstructFile(
    sessionId: string,
    totalChunks: number,
    finalFileName: string
  ): Promise<string> {
    const dir = this.getSessionDir(sessionId);
    
    // Delete final file if it already exists to overwrite cleanly
    try {
      await Filesystem.deleteFile({
        path: finalFileName,
        directory: Directory.Documents
      });
    } catch {
      // ignore
    }

    // Read chunks one by one and append them directly to the final file
    // This maintains constant O(1) memory footprint during final stitching!
    for (let i = 0; i < totalChunks; i++) {
      const result = await Filesystem.readFile({
        path: `${dir}/${i}`,
        directory: Directory.Cache
      });

      if (i === 0) {
        await Filesystem.writeFile({
          path: finalFileName,
          data: result.data as string,
          directory: Directory.Documents
        });
      } else {
        await Filesystem.appendFile({
          path: finalFileName,
          data: result.data as string,
          directory: Directory.Documents
        });
      }
    }

    // Clear temp cache chunks
    await this.clearSession(sessionId);

    const uriResult = await Filesystem.getUri({
      path: finalFileName,
      directory: Directory.Documents
    });

    return uriResult.uri;
  }
}
