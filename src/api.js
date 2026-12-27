import { randomUUID } from "node:crypto";
import { read, SITE } from "./credentials.js";
import { Problem, sleep } from "./problem.js";
import { currentKey } from "./sign-in.js";

const TRIES = 4;
const API = `${SITE}/api/v1`;

const headers = (key) => ({
  authorization: `Bearer ${key}`,
  "user-agent": "astra3d-cli",
  "x-astra3d-client": process.env.ASTRA3D_CLIENT === "skill" ? "skill" : "cli",
});

/** `body` is a function: a request that is sent again needs a fresh one. Lost connections are safe to repeat, see create(). */
async function call(path, { method = "GET", body, extra } = {}) {
  let key = await currentKey();
  let renewed = false;
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(`${API}${path}`, { method, body: body?.(), headers: { ...headers(key), ...extra }, signal: AbortSignal.timeout(120_000) });
    } catch {
      if (attempt >= TRIES) throw new Problem("Couldn't reach Astra 3D. Check your connection and try again.", "network");
      await sleep(1000 * attempt);
      continue;
    }
    const answer = await response.json().catch(() => null);
    if (response.ok && answer) return { answer, retryAfter: Number(response.headers.get("retry-after")) || 5 };
    const error = answer?.error;
    if (response.status === 401 && !renewed && !process.env.ASTRA3D_TOKEN && (await read())?.kind === "oauth") {
      renewed = true;
      key = await currentKey({ renew: true });
      continue;
    }
    const again = error?.code === "rate_limited" || error?.code === "internal_error" || (!error && response.status >= 500);
    if (again && attempt < TRIES) {
      await sleep(1000 * Math.min(Number(response.headers.get("retry-after")) || attempt * 2, 60));
      continue;
    }
    throw new Problem([error?.message ?? "Astra 3D didn't answer as expected. Try again in a minute.", error?.request_id && `Request ${error.request_id}`].filter(Boolean).join(" "), error?.code);
  }
}

export const credits = async () => (await call("/credits")).answer;
export const get = async (id) => (await call(`/generations/${encodeURIComponent(id)}`)).answer;
export const list = async (limit) => (await call(`/generations?limit=${limit}`)).answer;

/** One key for all the tries, so a model is never made, or paid for, twice. */
export const create = async (body, json) =>
  (await call("/generations", { method: "POST", body, extra: { "idempotency-key": randomUUID(), ...(json ? { "content-type": "application/json" } : {}) } })).answer;

export async function fileLink(id, format, onWait) {
  for (;;) {
    const { answer, retryAfter } = await call(`/generations/${encodeURIComponent(id)}/files/${format}`);
    if (answer.url) return answer.url;
    onWait();
    await sleep(retryAfter * 1000);
  }
}

/** The models and what they cost now, from the API's own description. Null when it can't be read. */
export async function models() {
  try {
    const { model } = (await (await fetch(`${API}/openapi.json`, { signal: AbortSignal.timeout(15_000) })).json()).paths["/generations"].post.requestBody.content["application/json"].schema.properties;
    const cost = (name) => Number(model.description.split(/[:,]\s/).find((part) => part.startsWith(`${name} `))?.match(/ (\d+)/)?.[1]) || null;
    return { fallback: model.default, all: model.enum.map((name) => ({ name, credits: cost(name), picturesOnly: model.description.includes(`${name} ${cost(name)} (pictures only)`) })) };
  } catch {
    return null;
  }
}
