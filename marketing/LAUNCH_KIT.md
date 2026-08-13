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

## Stake Engine community (Discord: discord.com/invite/stakeengine)

Research notes (verified 2026-07): their web-sdk ships one Spine skeleton per symbol
(h1–h5, l1–l4) plus 13+ spine FX, the official FAQ recommends only Spine for
animation ($379 for mesh features; the trial can't export), the going freelance rate
for a symbol set is $50–400/game, and the standard deliverable is skeleton+atlas
with `[symbol]_static` / `[symbol]_win` clips. Community tone is practical and
low-hype. ~6k members; channel list is behind the rules gate — join, read rules,
participate for a few days, THEN post in the showcase/tools channel.

### Main post (attach keyframeit_gem_symbol_demo.mp4)

> Hey all 👋 I've been building a free browser tool for exactly the gap I kept
> hitting with stake-engine work: the SDK wants Spine files for every symbol, but
> authoring them means a paid desktop editor or hiring it out per game.
>
> **keyframe.it.com** — free 2D skeletal animation editor, runs entirely in the
> browser. In stake-engine terms:
>
> • drop in your symbol PNGs (or slice a sheet / import a PSD — image editor built in)
> • rig with bones, auto-mesh + weights, keyframe on a dope sheet
> • symbol starters arrive with idle / land / anticipation / win clips already keyed
> • win FX presets: coin shower, shockwave, light rays, payline streak, anticipation
> • exports Spine 3.8/4.2 skeleton + atlas + png that loads in spine-pixi-v8 — name
>   your clips `symbol_static` / `symbol_win` to match the usual spec. Every export
>   includes a test.html so you can check it renders before wiring it into the sdk.
>
> No install, no signup, autosaves locally, actually free.
>
> One more thing for the automation-minded: it has a scripting API
> (keyframe.it.com/llms.txt, ~150 methods), so AI agents — Claude Cowork/Code,
> ChatGPT agent mode, Cursor, anything that drives a browser — can slice, rig,
> animate and export a whole symbol set on their own. I use Claude to batch-animate
> while I work on other things.
>
> It's new and I'm looking for testers 🙏 — if you have symbol art lying around I'd
> love to hear where it breaks. Live demos (real rigs, editable):
> keyframe.it.com/?example=gem (symbol with the full clip pack) ·
> keyframe.it.com/?example=noir (full character rig)

### Short reply blurb (when someone asks about animation/spine tooling)

> If it's symbol work, keyframe.it.com might save you the Spine license — free
> browser editor, exports skeleton+atlas that loads in spine-pixi-v8, and it
> generates idle/win/drop/destroy clip packs for symbols. The ?example=gem demo
> shows the whole thing. (I made it — feedback very welcome.)

### Power move (optional, high effort, high payoff)

Offer in-thread: "drop a symbol PNG here and I'll post back a rigged idle+win with
the project link so you can keep editing it." One live turnaround in front of the
channel is worth fifty feature lists.

### stakecommunity.com forum variant (secondary — audience is players, keep it tiny)

> Made a free browser tool for animating slot symbols (bones/mesh/spine-compatible
> export for stake-engine games) — keyframe.it.com, demo: keyframe.it.com/?example=gem
> Feedback welcome! 🎰

## Positioning guardrails

- Say **"Spine-compatible export"** / **"loads in pixi-spine"** — never "Spine
  editor" or anything implying affiliation. Comparison claims live on
  /spine-alternative where the trademark notice is.
- The niche wedge is **slot/casino symbol animation** — lead with it in iGaming
  spaces (LinkedIn, Stake Engine Discord, stakecommunity.com), lead with
  "free browser 2D animation" everywhere else.
