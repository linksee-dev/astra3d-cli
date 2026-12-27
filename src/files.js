import { createWriteStream } from "node:fs";
import { open, readFile, rm, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Problem } from "./problem.js";

const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const MAX_BYTES = 10 * 1024 * 1024;

export async function readPicture(path) {
  const type = TYPES[extname(path).toLowerCase()];
  if (!type) throw new Problem("The picture has to be a JPG, PNG or WebP file.", "invalid_image");
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new Problem(`There is no file at ${path}`, "invalid_image");
  if (info.size > MAX_BYTES) throw new Problem("The picture is over 10 MB. Make it smaller and try again.", "image_too_large");
  return new File([await readFile(path)], basename(path), { type });
}

/** A short file name out of a sentence or another file's name. */
export function nameFrom(text) {
  const words = text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  const short = words.length > 40 ? words.slice(0, 41).replace(/-[^-]*$/, "").slice(0, 40) : words;
  return short || "model";
}

/** Never writes over a file: chair.glb, then chair-2.glb. */
async function reserve(folder, name, format) {
  for (let n = 1; ; n++) {
    const path = join(folder, `${name}${n > 1 ? `-${n}` : ""}.${format}`);
    try {
      return { path, handle: await open(path, "wx") };
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw new Problem(error.code === "ENOENT" ? `There is no folder at ${folder}` : `Can't save files in ${folder}`);
    }
  }
}

export async function saveFile(url, { folder, name, format }, signal) {
  const { path, handle } = await reserve(resolve(folder), name, format);
  try {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw new Error(`status ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(path, { fd: handle }));
    return path;
  } catch {
    await handle.close().catch(() => {});
    await rm(path, { force: true });
    throw new Problem("The model is ready, but the download stopped.", "download_failed");
  }
}
