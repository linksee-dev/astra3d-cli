import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nameFrom } from "../src/files.js";
import { after, before, beforeEach, test } from "node:test";

const BIN = new URL("../bin/astra3d.js", import.meta.url).pathname;
const ID = "3f0c8a52-6f0e-4a55-9d0b-0b6f5f1f2c11";
const model = (more) => ({ id: ID, status: "completed", prompt: "A red chair", credits: 30, credits_refunded: false, created_at: "2026-12-25T00:00:00Z", elapsed_seconds: 9, web_url: "https://astra3d.ai/?job=1", error: null, ...more });
const schema = { default: "good", enum: ["fast", "good", "flat"], description: "Which model makes it: fast 10, good 30, flat 40 (pictures only)." };

let server, site, seen, routes, folder, home;
const reply = (response, status, body, headers = {}) => response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));

before(async () => {
  server = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part.toString("latin1");
    const path = request.url.split("?")[0];
    seen.push({ what: `${request.method} ${path}`, headers: request.headers, body });
    const route = routes[`${request.method} ${path}`];
    if (route) route(response, body, request);
    else reply(response, 404, { error: { code: "not_found", message: "Not here." } });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  site = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  seen = [];
  folder = mkdtempSync(join(tmpdir(), "astra3d-"));
  home = mkdtempSync(join(tmpdir(), "astra3d-home-"));
  routes = {
    "GET /api/v1/credits": (r) => reply(r, 200, { credits: 100, account_email: "me@example.com" }),
    "GET /api/v1/openapi.json": (r) => reply(r, 200, { paths: { "/generations": { post: { requestBody: { content: { "application/json": { schema: { properties: { model: schema } } } } } } } } }),
    "POST /api/v1/generations": (r) => reply(r, 202, model({ status: "queued" })),
    [`GET /api/v1/generations/${ID}`]: (r) => reply(r, 200, model()),
    [`GET /api/v1/generations/${ID}/files/glb`]: (r) => reply(r, 200, { status: "ready", url: `${site}/file.glb` }),
    "GET /file.glb": (r) => r.end("glTF-bytes"),
  };
});

function start(args, { env = {}, input } = {}) {
  const { ASTRA3D_TOKEN: _, ...rest } = process.env;
  const child = spawn(process.execPath, [BIN, ...args], { cwd: folder, env: { ...rest, ASTRA3D_URL: site, XDG_CONFIG_HOME: home, ASTRA3D_TOKEN: "a3d_test", ...env } });
  const result = { out: "", err: "" };
  child.stdout.on("data", (d) => (result.out += d));
  child.stderr.on("data", (d) => (result.err += d));
  child.stdin.end(input);
  return { child, result, done: new Promise((done) => child.on("close", (code) => done({ ...result, code }))) };
}
const run = (args, options) => start(args, options).done;
const calls = (what) => seen.filter((call) => call.what === what);

test("a sentence becomes a file here, after saying what it costs", async () => {
  const { code, out, err } = await run(["text", "A red chair"]);
  assert.equal(code, 0, err);
  assert.match(err, /This uses 30 credits\. You have 100\./);
  assert.match(out, /Saved .*a-red-chair\.glb\nUsed 30 credits\. You have 100 left\./);
  assert.equal(readFileSync(join(folder, "a-red-chair.glb"), "utf8"), "glTF-bytes");
  assert.deepEqual(JSON.parse(calls("POST /api/v1/generations")[0].body), { prompt: "A red chair" });
  assert.equal(calls("GET /file.glb")[0].headers.authorization, undefined);
});

test("a second file of the same name does not replace the first", async () => {
  writeFileSync(join(folder, "a-red-chair.glb"), "mine");
  await run(["text", "A red chair"]);
  assert.equal(readFileSync(join(folder, "a-red-chair.glb"), "utf8"), "mine");
  assert.equal(readFileSync(join(folder, "a-red-chair-2.glb"), "utf8"), "glTF-bytes");
});

test("a picture is sent as a file and names the model", async () => {
  writeFileSync(join(folder, "My Chair.PNG"), "picture");
  const { code } = await run(["image", "My Chair.PNG", "--model", "fast"]);
  assert.equal(code, 0);
  const { headers, body } = calls("POST /api/v1/generations")[0];
  assert.match(headers["content-type"], /^multipart\/form-data/);
  assert.match(body, /name="model"\r\n\r\nfast/);
  assert.match(body, /filename="My Chair\.PNG"\r\nContent-Type: image\/png/);
  assert.ok(existsSync(join(folder, "my-chair.glb")));
});

test("nothing is started for a wrong file, model or option", async () => {
  writeFileSync(join(folder, "notes.txt"), "x");
  for (const args of [["image", "notes.txt"], ["image", "gone.png"], ["text", "a chair", "--model", "nope"], ["text", "a chair", "--fast"], ["text"]]) assert.equal((await run(args)).code, 1, args.join(" "));
  assert.equal(calls("POST /api/v1/generations").length, 0);
});

test("a lost connection repeats the same request, not a second model", async () => {
  let first = true;
  const answer = routes["POST /api/v1/generations"];
  routes["POST /api/v1/generations"] = (r) => (first ? ((first = false), r.destroy()) : answer(r));
  assert.equal((await run(["text", "A red chair"])).code, 0);
  const keys = calls("POST /api/v1/generations").map((call) => call.headers["idempotency-key"]);
  assert.equal(keys.length, 2);
  assert.ok(keys[0]);
  assert.equal(keys[0], keys[1]);
});

test("STL waits until it is ready", async () => {
  let asked = 0;
  routes[`GET /api/v1/generations/${ID}/files/stl`] = (r) => (asked++ ? reply(r, 200, { status: "ready", url: `${site}/file.glb` }) : reply(r, 202, { status: "preparing" }, { "retry-after": "1" }));
  assert.equal((await run(["download", ID, "--stl"])).code, 0);
  assert.deepEqual(readdirSync(folder), ["a-red-chair.stl"]);
});

test("--no-wait and --json give a program what it needs", async () => {
  const { out } = await run(["text", "A red chair", "--no-wait", "--json"], { env: { ASTRA3D_CLIENT: "skill" } });
  assert.equal(JSON.parse(out).id, ID);
  assert.deepEqual(readdirSync(folder), []);
  assert.equal(calls("POST /api/v1/generations")[0].headers["x-astra3d-client"], "skill");
});

test("a failed model, and too few credits, are explained", async () => {
  routes[`GET /api/v1/generations/${ID}`] = (r) => reply(r, 200, model({ status: "failed", credits_refunded: true, error: { code: "generation_failed", message: "It couldn't be made." } }));
  const failed = await run(["text", "A red chair"]);
  assert.equal(failed.code, 1);
  assert.match(failed.err, /It couldn't be made\. Your credits were returned\./);
  routes["POST /api/v1/generations"] = (r) => reply(r, 402, { error: { code: "insufficient_credits", message: "This needs 30 credits and you have 10. Nothing was charged." } });
  const { out, code } = await run(["text", "A red chair", "--json"]);
  assert.equal(code, 1);
  assert.deepEqual(JSON.parse(out), { error: { code: "insufficient_credits", message: "This needs 30 credits and you have 10. Nothing was charged." } });
});

test("a download that breaks leaves no half file and says how to get it", async () => {
  routes["GET /file.glb"] = (r) => { r.writeHead(200, { "content-length": "1000" }); r.write("half"); setTimeout(() => r.destroy(), 100); };
  const { code, err } = await run(["text", "A red chair"]);
  assert.equal(code, 1);
  assert.match(err, new RegExp(`astra3d download ${ID}`));
  assert.deepEqual(readdirSync(folder), []);
});

test("Ctrl+C stops the waiting and says how to get the model", { skip: process.platform === "win32" }, async () => {
  routes[`GET /api/v1/generations/${ID}`] = (r) => reply(r, 200, model({ status: "processing" }));
  const { child, result, done } = start(["text", "A red chair", "--stl"]);
  while (!result.err.includes("Started")) await new Promise((next) => setTimeout(next, 50));
  child.kill("SIGINT");
  const { code, err } = await done;
  assert.equal(code, 130);
  assert.match(err, new RegExp(`still being made.*\\n  astra3d download ${ID} --stl`));
});

test("signing in with the browser, a renewed key, and signing out", async () => {
  let n = 0;
  routes["POST /oauth/token"] = (r, body) => reply(r, 200, new URLSearchParams(body).has("token") ? {} : { access_token: `access-${++n}`, refresh_token: `refresh-${n}`, expires_in: 3600 });
  routes["GET /api/v1/credits"] = (r, _, request) => (request.headers.authorization === "Bearer old" ? reply(r, 401, { error: { code: "invalid_token", message: "No." } }) : reply(r, 200, { credits: 100, account_email: "me@example.com" }));
  const env = { ASTRA3D_TOKEN: "", PATH: "/nowhere" };
  const { result, done } = start(["login"], { env });
  while (!/code_challenge_method=S256/.test(result.err)) await new Promise((next) => setTimeout(next, 50));
  const link = new URL(result.err.match(/http\S+/)[0]);
  const back = link.searchParams.get("redirect_uri");
  assert.equal((await fetch(`${back}?code=evil&state=wrong`)).status, 404);
  assert.equal((await fetch(`${back}?code=good&state=${link.searchParams.get("state")}`)).status, 200);
  const signedIn = await done;
  assert.equal(signedIn.code, 0, signedIn.err);
  assert.match(signedIn.out, /Signed in as me@example\.com/);
  assert.equal(new URLSearchParams(calls("POST /oauth/token")[0].body).get("code"), "good");

  const file = join(home, "astra3d", "credentials.json");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), access: "old" }));
  assert.equal((await run(["credits"], { env })).code, 0);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).access, "access-2");

  // Kept for one site only.
  assert.match((await run(["credits"], { env: { ...env, ASTRA3D_URL: "http://127.0.0.1:9" } })).err, /Sign in first/);
  assert.equal((await run(["logout"], { env })).code, 0);
  assert.equal(new URLSearchParams(calls("POST /oauth/token").at(-1).body).get("token"), "refresh-2");
  assert.ok(!existsSync(file));
});

test("a pasted token is checked before it is kept", async () => {
  const env = { ASTRA3D_TOKEN: "" };
  assert.equal((await run(["login", "--token"], { env, input: "a3d_mine\n" })).code, 0);
  assert.equal(calls("GET /api/v1/credits")[0].headers.authorization, "Bearer a3d_mine");
  assert.equal((await run(["credits"], { env })).code, 0);
  routes["GET /api/v1/credits"] = (r) => reply(r, 401, { error: { code: "invalid_token", message: "This token doesn't work." } });
  assert.equal((await run(["login", "--token"], { env, input: "a3d_wrong" })).code, 1);
  assert.equal(JSON.parse(readFileSync(join(home, "astra3d", "credentials.json"), "utf8")).access, "a3d_mine");
});

test("long names end after a whole word", () => {
  assert.equal(nameFrom("A small wooden treasure chest, closed, with a rounded lid"), "a-small-wooden-treasure-chest-closed");
  assert.equal(nameFrom("红色的椅子"), "红色的椅子");
  assert.equal(nameFrom("x".repeat(60)).length, 40);
  assert.equal(nameFrom("../../!!"), "model");
});
