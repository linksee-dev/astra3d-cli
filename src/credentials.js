import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const SITE = (process.env.ASTRA3D_URL || "https://astra3d.ai").replace(/\/+$/, "");

const file = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "astra3d", "credentials.json");

/** Kept with the site it belongs to, so it is never sent anywhere else. */
export async function read() {
  try {
    const saved = JSON.parse(await readFile(file(), "utf8"));
    return saved.site === SITE ? saved : null;
  } catch {
    return null;
  }
}

export async function save(credentials) {
  const path = file();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const next = `${path}.${process.pid}`;
  await writeFile(next, JSON.stringify({ ...credentials, site: SITE }), { mode: 0o600 });
  await chmod(next, 0o600);
  await rename(next, path);
}

export const forget = () => rm(file(), { force: true });
