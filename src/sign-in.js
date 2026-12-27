import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { read, save, SITE } from "./credentials.js";
import { Problem } from "./problem.js";

const CLIENT_ID = "astra3d-cli";
const RESOURCE = `${SITE}/mcp`;
const WAIT_MS = 5 * 60_000;
const secret = () => randomBytes(32).toString("base64url");

function openBrowser(url) {
  const [command, ...args] =
    process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url] : ["xdg-open", url];
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
}

async function askForTokens(fields) {
  let response;
  try {
    response = await fetch(`${SITE}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: CLIENT_ID, resource: RESOURCE, ...fields }), signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Problem("Couldn't reach Astra 3D. Check your connection and try again.", "network");
  }
  const body = await response.json().catch(() => ({}));
  if (response.ok && body.access_token) return body;
  if (response.status >= 500) throw new Problem("Astra 3D didn't answer. Try again in a minute.", "network");
  throw new Problem("Your sign-in has ended. Run: astra3d login", "invalid_token");
}

const keep = async (tokens, before) => {
  const credentials = { kind: "oauth", access: tokens.access_token, refresh: tokens.refresh_token ?? before, until: Date.now() + (tokens.expires_in ?? 3600) * 1000 };
  await save(credentials);
  return credentials;
};

const page = (title, text) =>
  `<!doctype html><meta charset="utf-8"><title>Astra 3D</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;background:#000;color:#fff;font:16px/1.5 system-ui"><h1 style="font-size:24px;font-weight:500;margin:0 0 8px">${title}</h1><p style="margin:0;color:#b4b4ba">${text}</p>`;

/** Opens the browser, and waits on this computer for the answer. */
export async function signIn(say, open = openBrowser) {
  const state = secret();
  const verifier = secret();
  let finish;
  const answer = new Promise((resolve, reject) => (finish = { resolve, reject }));
  answer.catch(() => {});
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    // Any page open in the browser can call this address. Only the one with our state counts.
    if (url.pathname !== "/callback" || url.searchParams.get("state") !== state) {
      response.writeHead(404).end();
      return;
    }
    const code = url.searchParams.get("code");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", connection: "close" });
    response.end(code ? page("You're signed in", "Close this tab and go back to your terminal.") : page("Not signed in", "Nothing was connected. You can close this tab."));
    if (code) finish.resolve(code);
    else finish.reject(new Problem("You didn't allow access, so nothing was connected."));
  });
  await new Promise((done, fail) => server.once("error", fail).listen(0, "127.0.0.1", done));
  const redirect = `http://127.0.0.1:${server.address().port}/callback`;
  const timer = setTimeout(() => finish.reject(new Problem("No answer after 5 minutes. Run astra3d login to try again.")), WAIT_MS);
  try {
    const url = `${SITE}/authorize?${new URLSearchParams({
      response_type: "code", client_id: CLIENT_ID, redirect_uri: redirect, scope: "models:read models:create", state, resource: RESOURCE,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    })}`;
    say(`Opening your browser to sign in. If it doesn't open, go to:\n${url}`);
    open(url);
    const code = await answer;
    await keep(await askForTokens({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier }));
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}

/** The key to send, renewed when it is about to run out. */
export async function currentKey({ renew = false } = {}) {
  if (process.env.ASTRA3D_TOKEN) return process.env.ASTRA3D_TOKEN.trim();
  const saved = await read();
  if (!saved) throw new Problem("Sign in first: astra3d login", "invalid_token");
  if (saved.kind === "token") return saved.access;
  if (!renew && saved.until - Date.now() > 60_000) return saved.access;
  return (await keep(await askForTokens({ grant_type: "refresh_token", refresh_token: saved.refresh }), saved.refresh)).access;
}

/** Best effort: signing out on this computer works offline too. */
export async function revoke() {
  const saved = await read();
  if (saved?.kind !== "oauth") return;
  await fetch(`${SITE}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: CLIENT_ID, token: saved.refresh, token_type_hint: "refresh_token" }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
}
