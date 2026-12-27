# Astra 3D command line tool and agent skill

Turn a picture or a sentence into a 3D model without leaving your terminal. The model is saved in your folder as GLB, or as STL for 3D printing.

```bash
npx github:linksee-dev/astra3d-cli#v0.1.0 login
npx github:linksee-dev/astra3d-cli#v0.1.0 image chair.jpg
```

```
This uses 30 credits. You have 100.
Started 3f0c8a52-6f0e-4a55-9d0b-0b6f5f1f2c11
Saved /Users/you/chair.glb
Used 30 credits. You have 70 left.
```

You need Node.js 20 or later and an [Astra 3D](https://astra3d.ai/?ref=github&utm_source=github&utm_medium=referral&utm_campaign=cli&utm_content=readme_intro) account with credits. To type `astra3d` without `npx`, run `npm install -g github:linksee-dev/astra3d-cli#v0.1.0`.

## Commands

| Command | What it does |
| --- | --- |
| `astra3d login` | Signs you in with your browser |
| `astra3d image <file or link>` | Makes a model from a picture |
| `astra3d text "<what to make>"` | Makes a model from a sentence |
| `astra3d list` | Shows your latest models, from the site too |
| `astra3d status <id>` | Says how a model is going |
| `astra3d download <id>` | Saves a model |
| `astra3d credits` | Shows your account and credits |
| `astra3d models` | Shows what can make your model, and the credits it uses |
| `astra3d logout` | Signs you out on this computer |

| Option | What it does |
| --- | --- |
| `--stl` | Saves an STL for 3D printing instead of a GLB |
| `--model <name>` | Chooses what makes the model |
| `--out <folder>` | Saves in another folder |
| `--no-wait` | Starts the model and gives its ID right away |
| `--json` | Answers in JSON, for scripts |

Files are never written over: the second `chair.glb` becomes `chair-2.glb`. Ctrl+C stops the waiting, not the model, and shows you how to get it later.

## For your coding agent

The skill teaches Claude Code, Codex, Cursor and other agents to use these commands. It has them tell you the credits before they make anything.

```bash
npx skills add linksee-dev/astra3d-cli
```

In Claude Code you can install it as a plugin instead:

```
/plugin marketplace add linksee-dev/astra3d-cli
/plugin install astra3d@astra3d
```

In Gemini CLI, `gemini extensions install https://github.com/linksee-dev/astra3d-cli` adds the MCP address and the skill.

Then ask: *"Turn chair.jpg into an STL I can print."*

If you would rather connect an assistant without installing anything, use the MCP address `https://astra3d.ai/mcp`. [mcp/](mcp) has a ready file for each app.

## In scripts

Create a token in [API & Apps](https://astra3d.ai/api-apps?ref=github&utm_source=github&utm_medium=referral&utm_campaign=cli&utm_content=readme_token) and set it as `ASTRA3D_TOKEN`.

```bash
astra3d text "A small wooden treasure chest" --json | jq -r .file
```

A command that fails ends with a code other than 0. With `--json` you get `error.code` and `error.message`. The codes are in the [docs](https://astra3d.ai/docs/api?ref=github&utm_source=github&utm_medium=referral&utm_campaign=cli&utm_content=readme_errors#errors).

Your sign-in is kept in `~/.config/astra3d/credentials.json`, which only you can read.

Questions: support@astra3d.ai
