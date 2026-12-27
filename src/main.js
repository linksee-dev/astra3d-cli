import { basename, extname } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import * as api from "./api.js";
import { forget, save } from "./credentials.js";
import { nameFrom, readPicture, saveFile } from "./files.js";
import { Problem, sleep } from "./problem.js";
import { revoke, signIn } from "./sign-in.js";

const HELP = `Turn a picture or a sentence into a 3D model.

  astra3d login                 Sign in with your browser
  astra3d image <file or link>  Make a model from a picture
  astra3d text "<what to make>" Make a model from a sentence
  astra3d list                  Your latest models
  astra3d status <id>           How a model is going
  astra3d download <id>         Save a model
  astra3d credits               Your account and credits
  astra3d models                What can make your model, and the credits it uses
  astra3d logout                Sign out on this computer

Options
  --stl            Save an STL for 3D printing instead of a GLB
  --model <name>   Choose what makes the model
  --out <folder>   Save somewhere else than this folder
  --no-wait        Start the model and give its ID right away
  --limit <n>      list: how many, 1 to 50 (20 if you don't say)
  --token          login: paste a token instead of using the browser
  --json           Answer in JSON

You can also set ASTRA3D_TOKEN. Tokens: https://astra3d.ai/api-apps
Docs: https://astra3d.ai/docs/api`;

const OPTIONS = {
  stl: { type: "boolean" }, model: { type: "string" }, out: { type: "string" }, "no-wait": { type: "boolean" }, limit: { type: "string" },
  token: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
};

const FINAL = new Set(["completed", "failed", "refused"]);
// What people typed comes back from the server: keep it from moving the cursor or changing colors.
const plain = (text) => text.replace(/[\p{Cc}\p{Cf}]+/gu, " ").trim();
const say = (text) => process.stderr.write(`${text}\n`);
const tty = process.stderr.isTTY;
const progress = (text) => tty && process.stderr.write(`\r\x1b[K${text}`);
const clear = () => tty && process.stderr.write("\r\x1b[K");

async function pastedToken() {
  if (!process.stdin.isTTY) {
    let text = "";
    for await (const part of process.stdin) text += part;
    return text.trim();
  }
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await lines.question("Paste your token: ")).trim();
  } finally {
    lines.close();
  }
}

/** Runs `work` so that Ctrl+C stops the waiting, not the model. */
async function untilStopped(message, work) {
  const stop = new AbortController();
  const onStop = () => stop.abort();
  process.once("SIGINT", onStop);
  const stopped = new Promise((_, fail) => stop.signal.addEventListener("abort", () => fail(new Problem(message(), "stopped")), { once: true }));
  stopped.catch(() => {});
  const running = work(stop.signal);
  try {
    return await Promise.race([running, stopped]);
  } catch (error) {
    // A half-saved file is removed before the program ends.
    if (stop.signal.aborted) await Promise.race([running.catch(() => {}), sleep(1500)]);
    throw error;
  } finally {
    process.off("SIGINT", onStop);
    clear();
  }
}

const later = (id, stl) => `astra3d download ${id}${stl ? " --stl" : ""}`;

async function finish(id, { stl, out }, name, signal) {
  let model = await api.get(id);
  while (!FINAL.has(model.status)) {
    progress(`Making your model… ${model.elapsed_seconds} s`);
    await sleep(5000);
    if (signal.aborted) throw new Problem("Stopped.", "stopped");
    model = await api.get(id);
  }
  if (model.status !== "completed") {
    throw new Problem(`${plain(model.error?.message ?? "This model couldn't be made.")}${model.credits_refunded ? " Your credits were returned." : ""}`, model.error?.code ?? model.status);
  }
  const format = stl ? "stl" : "glb";
  progress(stl ? "Preparing the STL…" : "Saving…");
  const url = await api.fileLink(id, format, () => progress("Preparing the STL…"));
  return { model, file: await saveFile(url, { folder: out ?? ".", name: name ?? nameFrom(model.prompt ?? "model"), format }, signal) };
}

async function wait(id, options, name) {
  try {
    return await untilStopped(() => `Stopped waiting. Your model is still being made. Get it later with:\n  ${later(id, options.stl)}`, (signal) => finish(id, options, name, signal));
  } catch (error) {
    if (error.code === "download_failed" || error.code === "network") error.message += ` Get it with:\n  ${later(id, options.stl)}`;
    throw error;
  }
}

async function make(kind, input, options) {
  if (!input) throw new Problem(kind === "image" ? "Say which picture: astra3d image chair.jpg" : 'Say what to make: astra3d text "a small wooden stool"', "invalid_request");
  const link = kind === "image" && /^https?:\/\//i.test(input);
  const picture = kind === "image" && !link ? await readPicture(input) : null;
  const [{ credits: have }, known] = await Promise.all([api.credits(), api.models()]);
  const chosen = known?.all.find(({ name }) => name === (options.model ?? known.fallback));
  if (options.model && known && !chosen) throw new Problem(`There is no model called ${options.model}. See: astra3d models`, "invalid_request");
  say(chosen?.credits ? `This uses ${chosen.credits} credits. You have ${have}.` : `This uses credits. You have ${have}.`);

  const fields = { ...(options.model ? { model: options.model } : {}), ...(link ? { image_url: input } : {}), ...(kind === "text" ? { prompt: input } : {}) };
  const body = () => {
    if (!picture) return JSON.stringify(fields);
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.set("image", picture);
    return form;
  };
  progress("Starting…");
  const made = await untilStopped(() => "Stopped before Astra 3D answered. A model may have started. Check with: astra3d list", () => api.create(body, !picture));
  if (options["no-wait"]) return { data: made, text: `${made.id}\nGet it later with: ${later(made.id, options.stl)}` };
  say(`Started ${made.id}`);
  const source = link ? new URL(input).pathname : input;
  const name = nameFrom(kind === "text" ? input : basename(source, extname(source)));
  const { model, file } = await wait(made.id, options, name);
  const left = await api.credits().then((now) => now.credits, () => null);
  return { data: { ...model, file, credits_left: left }, text: `Saved ${file}\nUsed ${model.credits} credits.${left === null ? "" : ` You have ${left} left.`}` };
}

const need = (id) => {
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) throw new Problem("Give the model's ID. You can see it with: astra3d list", "invalid_request");
  return id;
};
const STATES = { queued: "waiting", processing: "being made", completed: "ready", failed: "failed", refused: "not made" };
const account = ({ account_email: email, credits }) => `${email}\n${credits} credits`;

const COMMANDS = {
  async login(_, options) {
    if (process.env.ASTRA3D_TOKEN && !options.token) throw new Problem("ASTRA3D_TOKEN is set, and it is used instead of a sign-in. Remove it first.");
    if (options.token) {
      const token = await pastedToken();
      if (!token) throw new Problem("No token was given.", "invalid_token");
      process.env.ASTRA3D_TOKEN = token;
      const data = await api.credits();
      await save({ kind: "token", access: token });
      return { data, text: `Signed in as ${account(data)}` };
    }
    await signIn(say);
    const data = await api.credits();
    return { data, text: `Signed in as ${account(data)}` };
  },
  async logout() {
    await revoke();
    await forget();
    return { data: { signed_out: true }, text: `Signed out on this computer.${process.env.ASTRA3D_TOKEN ? " ASTRA3D_TOKEN is still set." : ""}` };
  },
  image: ([input], options) => make("image", input, options),
  text: (words, options) => make("text", words.join(" ").trim(), options),
  async list(_, options) {
    const limit = Number(options.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Problem("--limit takes a number from 1 to 50.", "invalid_request");
    const data = await api.list(limit);
    const rows = data.data.map((model) => `${model.id}  ${model.created_at.slice(0, 10)}  ${(STATES[model.status] ?? model.status).padEnd(10)}  ${plain(model.prompt ?? "From a picture").slice(0, 60)}`);
    return { data, text: rows.join("\n") || "No models yet." };
  },
  async status([id]) {
    const data = await api.get(need(id));
    const lines = [`${STATES[data.status] ?? data.status}, ${data.elapsed_seconds} s, ${data.credits} credits${data.credits_refunded ? " returned" : ""}`, data.error && plain(data.error.message), data.web_url];
    return { data, text: lines.filter(Boolean).join("\n") };
  },
  async download([id], options) {
    const { model, file } = await wait(need(id), options);
    return { data: { ...model, file }, text: `Saved ${file}` };
  },
  async credits() {
    const data = await api.credits();
    return { data, text: account(data) };
  },
  async models() {
    const known = await api.models();
    if (!known) throw new Problem("Couldn't read the list. See https://astra3d.ai/docs/api#models", "network");
    return { data: known.all, text: known.all.map(({ name, credits, picturesOnly }) => `${name.padEnd(20)}${String(credits ?? "?").padStart(4)} credits${name === known.fallback ? "  used if you don't choose" : ""}${picturesOnly ? "  pictures only" : ""}`).join("\n") };
  },
};

export async function main(args) {
  const json = args.includes("--json");
  try {
    let parsed;
    try {
      parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true });
    } catch (error) {
      throw new Problem(`${error.message.split(". ")[0]}. See: astra3d --help`, "invalid_request");
    }
    const { values, positionals: [command, ...rest] } = parsed;
    if (values.version) {
      const { default: { version } } = await import("../package.json", { with: { type: "json" } });
      console.log(version);
      return 0;
    }
    if (values.help || !command) {
      console.log(HELP);
      return 0;
    }
    if (!Object.hasOwn(COMMANDS, command)) throw new Problem(`There is no command called ${command}. See: astra3d --help`, "invalid_request");
    const { data, text } = await COMMANDS[command](rest, values);
    console.log(json ? JSON.stringify(data) : text);
    return 0;
  } catch (error) {
    clear();
    if (!(error instanceof Problem)) throw error;
    if (json) console.log(JSON.stringify({ error: { code: error.code, message: error.message } }));
    else say(error.message);
    return error.code === "stopped" ? 130 : 1;
  }
}
