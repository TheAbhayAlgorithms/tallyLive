import { readFile } from "fs/promises";
import path from "path";

export interface LoadedFonts {
  regular: ArrayBuffer;
  semiBold: ArrayBuffer;
}

let cachedFontsPromise: Promise<LoadedFonts> | null = null;

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  return copy.buffer;
}

export function loadInterFonts(): Promise<LoadedFonts> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = (async () => {
      const base = path.join(process.cwd(), "src/assets/fonts");
      const [regularBuf, semiBoldBuf] = await Promise.all([
        readFile(path.join(base, "Inter-Regular.woff")),
        readFile(path.join(base, "Inter-SemiBold.woff")),
      ]);
      return {
        regular: toArrayBuffer(regularBuf),
        semiBold: toArrayBuffer(semiBoldBuf),
      };
    })();
  }
  return cachedFontsPromise;
}
