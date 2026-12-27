---
name: astra3d
description: Turns a picture or a sentence into a 3D model and saves it as GLB or STL, using the Astra 3D command line tool. Use when someone wants a 3D model, a game prop or character, a GLB for a website or Blender, or an STL to 3D print, from an image file or a description. Also lists, checks and downloads models they already made.
license: MIT
compatibility: Needs Node.js 20 or later, internet access and an Astra 3D account with credits.
---

# Astra 3D

Every command starts with `npx -y github:linksee-dev/astra3d-cli#v0.1.0`. Set `ASTRA3D_CLIENT=skill` in front of it, so the user can see in their account that a model came from here.

## Before the first model

Run `npx -y github:linksee-dev/astra3d-cli#v0.1.0 credits`. If it says to sign in, ask the user to run `npx github:linksee-dev/astra3d-cli#v0.1.0 login` themselves: it opens their browser. Never ask them to paste a token into the chat.

## Make a model

1. Run `npx -y github:linksee-dev/astra3d-cli#v0.1.0 models` and `npx -y github:linksee-dev/astra3d-cli#v0.1.0 credits`. The first shows what each model uses now.
2. Tell the user which model you will use, how many credits it takes and how many they have. Wait for a yes. One yes covers one model, unless they asked for several and know the total.
3. Start it:

```bash
ASTRA3D_CLIENT=skill npx -y github:linksee-dev/astra3d-cli#v0.1.0 image chair.jpg --json
ASTRA3D_CLIENT=skill npx -y github:linksee-dev/astra3d-cli#v0.1.0 text "A small wooden treasure chest with iron bands" --json
```

It takes from 30 seconds to several minutes. If your commands have a time limit, add `--no-wait`, keep the `id` from the answer, and check it with `npx -y github:linksee-dev/astra3d-cli#v0.1.0 status <id>`. When it is ready, save it with `npx -y github:linksee-dev/astra3d-cli#v0.1.0 download <id>`.

4. Say where the file is (`file` in the answer), how many credits were used and how many are left.

## Choose

- `--stl` for 3D printing. Without it you get a GLB with materials, for games, websites and Blender.
- `--model <name>` for another model. Some take pictures only: the list says which.
- `--out <folder>` to save in a folder that already exists. Files are never written over.

## Write the sentence

Describe one object: its shape, materials and colors, in up to 600 characters. Don't promise exact counts or sizes. A model may come out with four legs when you asked for three, so look at the result before you say it matches.

For a picture, use one object, fully in view, on a plain background. JPG, PNG or WebP, up to 10 MB.

## If something goes wrong

- The command ends with an error and says why. With `--json` it is in `error.code` and `error.message`. Tell the user what it says.
- Don't start the same model again after a lost connection or a stopped command. Run `npx -y github:linksee-dev/astra3d-cli#v0.1.0 list` first: it may already be there, and another one uses credits again.
- With `insufficient_credits`, tell the user and stop.
- If a model fails, its credits come back.
