# Keyframe.it — Product Launch Kit

Reusable launch copy + assets for Product Hunt, itch.io, AlternativeTo, Slant, and socials.
Gallery images live in `~/Downloads/keyframeit_launch_gallery/`; the demo video is
`~/Downloads/keyframeit_linkedin_launch.mp4`.

---

## Core identity

- **Name:** Keyframe.it
- **URL:** https://www.keyframe.it.com
- **Category:** Design tools · Animation · Game development · Web app

### Tagline (Product Hunt limit: 60 chars)

**Primary:**
> Free 2D skeletal animation editor in your browser *(49)*

Alternates:
> Rig, animate & export game sprites — free, in the browser *(57)*
> Bones, meshes & keyframes for game art — free, no install *(57)*

### One-liner (anywhere)

> Rig your art with bones, animate it on a timeline, and export game-ready
> pixi-spine bundles — free, in a browser tab, no signup.

### Short description (~250 chars — PH, itch.io, directories)

> Keyframe.it is a free, browser-based 2D skeletal animation editor. Rig art with
> bones, add weighted meshes, IK and spring physics, keyframe on a dope sheet, and
> export to pixi-spine, GIF, sprite sheet or video. No install, no signup.

### Long description (AlternativeTo / itch.io page body)

> Keyframe.it is a free 2D skeletal animation editor that runs entirely in your
> browser. You rig artwork with bones (FK + IK), deform it with auto-traced weighted
> meshes, and animate on a keyframe dope sheet with a full curve editor. Spring
> physics adds automatic secondary motion — hair, tails, cloth, smoke — and bakes to
> keyframes on export.
>
> Exports are Spine-compatible bundles (3.8 / 4.2, JSON or binary .skel + atlas +
> packed PNG) that load directly in pixi-spine and spine-pixi-v8, plus GIF, sprite
> sheet, and video. It imports existing Spine exports and PSDs (layers become parts).
>
> It's built especially for slot & casino game art: one-click idle/win/drop/destroy
> animation packs, a win-FX library (coin showers, shockwaves, light rays, payline
> streaks), and slot-cell canvas guides. A built-in image editor and sheet slicer
> mean you never round-trip to Photoshop, and a 150+ method scripting API lets AI
> agents drive the whole editor. Work autosaves locally; nothing is uploaded.

---

## Product Hunt specifics

- **Topics:** Design Tools, Web App, Games, Animation (max 3 usually — prefer
  Design Tools + Games + Web App)
- **Gallery order:** 1-title-card → 2-noir-rig → 3-slot-symbol-win → 4-image-editor.
  First image doubles as the social share — that's why the title card leads.
- **Video:** upload the LinkedIn mp4 to YouTube (unlisted is fine) and link it — PH
  embeds YouTube.
- **Links:** primary = https://www.keyframe.it.com/?example=noir (lands in a live rig,
  not an empty editor).

### Maker's first comment (post immediately after launch goes live)

> Hey Product Hunt! 👋
>
> I built Keyframe.it because 2D skeletal animation tooling has been desktop-only
> and paywalled for a decade, while the runtimes it feeds (PixiJS, web game engines)
> live in the browser. It felt wrong that you needed a license and an install to
> make a slot symbol wiggle.
>
> So: the whole pipeline in a browser tab. Rig with bones, weight meshes, keyframe
> on a dope sheet, add spring physics, and export bundles that load straight into
> pixi-spine — or GIF/video if you just want the motion. Everything autosaves
> locally; there's no account and nothing gets uploaded.
>
> Two things I'm particularly proud of:
> 1) Canvas → export fidelity is enforced by an automated parity suite that compares
>    every frame of every animation against the official Spine runtime in CI.
> 2) The editor has a scripting API (window.keyframe, 150+ methods) — AI coding
>    agents can rig and animate in it autonomously. Docs: keyframe.it.com/llms.txt
>
> The demo link opens a real production rig you can edit immediately. I'd love to
> hear what breaks, what's missing, and what you'd animate with it. I'll be here
> all day! 🙏

### Launch-day checklist

- [ ] PH account active for ~30 days beforehand (comment/upvote genuinely — new
      accounts that only launch get buried)
- [ ] "Coming soon" teaser page enabled on PH ~2 weeks ahead to collect followers
- [ ] Launch 12:01 AM Pacific, Tuesday–Thursday
- [ ] First comment posted within minutes (above)
- [ ] Ping supporters to *visit organically* (PH devalues direct upvote links —
      share the homepage, not the launch URL)
- [ ] Reply to every comment same-day
- [ ] LinkedIn + X posts that morning pointing at the PH launch
- [ ] Add the "live on Product Hunt" badge to the site header for the day (optional)

---

## Reusable snippets

### itch.io (Tools category)

- **Title:** Keyframe.it — free browser 2D skeletal animation editor
- **Tags:** animation, 2d, pixijs, spine, game-assets, tool, free
- **Classification:** Tool · Runs in browser (link out to keyframe.it.com)
- Use the long description + gallery images; post a devlog on launch day (devlogs
  surface in itch feeds).

### AlternativeTo

- Submit as: **Web** platform, **Free** license
- Description: use the short description
- After approval, suggest as alternative on the **Spine** page; mention concrete
  overlap (bones, weighted meshes, IK, dope sheet, Spine-compatible export) in the
  suggestion note — factual, no marketing tone.

### X / Twitter launch post

> I built a free browser alternative to desktop 2D animation tools.
>
> Bones, weighted meshes, IK, spring physics, dope sheet — exports straight to
> pixi-spine. No install, no signup.
>
> Live demo (a real rig, editable): keyframe.it.com/?example=noir

*(attach the mp4)*

---

## Positioning guardrails

- Say **"Spine-compatible export"** / **"loads in pixi-spine"** — never "Spine
  editor" or anything implying affiliation. Comparison claims live on
  /spine-alternative where the trademark notice is.
- The niche wedge is **slot/casino symbol animation** — lead with it in iGaming
  spaces (LinkedIn, Stake Engine Discord, stakecommunity.com), lead with
  "free browser 2D animation" everywhere else.
