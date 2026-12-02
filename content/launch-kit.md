# Keyframe.it launch kit

For the current four-tool MIT release, use [the December 2026 open-source launch
kit](open-source-launch.md). The material below preserves the earlier 2D-editor
launch. Its package versions, distribution status and share-link limitations are
historical, and its custom-event measurements require a supported analytics plan.

Prepared September 5, 2026. The copy below is a draft for the owner to post; no community or social messages have been sent.

## Positioning

Keyframe.it is a free browser editor for 2D skeletal animation. Start with a character or game symbol, edit the rig and timeline, and export an animation for your game. The core editor needs no account. Optional AI uses your own provider key; model usage can cost money. The Studio code and owner-cleared original artwork are MIT licensed; Sprout Bot is CC0. Third-party software retains its own terms (see LICENSE-SCOPE.md and THIRD_PARTY_NOTICES.md).

Use real editor footage. Show a finished loop in the first two seconds, then the one action that changes it. End with one example link. Avoid claims of full Spine feature parity: meshed parts currently export as static regions.

## Three short video scripts

### 1. Character breathing — 25 seconds

- 0–3s: Play the monkey idle. Caption: “A small movement makes a character feel alive.”
- 3–9s: Pause and scrub the timeline. Show the body bone and its middle keyframe.
- 9–17s: Change the middle pose slightly; replay the loop. Caption: “Adjust one pose. Keep the loop seam.”
- 17–22s: Export a GIF. Caption: “Keep the editable project JSON too.”
- 22–25s: “Try the rig free in your browser.”

Link: https://www.keyframe.it.com/examples/monkey?utm_source=youtube&utm_medium=short&utm_campaign=character_idle

### 2. Gem to game — 30 seconds

- 0–3s: Play the gem win clip. Caption: “Give a game reward a little celebration.”
- 3–10s: Switch idle → anticipation → win.
- 10–17s: Adjust a win keyframe and replay.
- 17–25s: Export a Spine 4.2 ZIP; show its skeleton, atlas and textures and run test.html with a local server.
- 25–30s: “Match the export version to your runtime. Try this gem rig.”

Link: https://www.keyframe.it.com/examples/gem?utm_source=youtube&utm_medium=short&utm_campaign=gem_export

### 3. Agent animation — 35 seconds

- 0–4s: Show the finished coin loop in the editor.
- 4–12s: Show the brief: “Create a two-second coin celebration. Preserve existing clips. Keep the symbol inside the frame.”
- 12–23s: Show the agent building a clip, inspecting a contact sheet and checking the loop. Label any sped-up footage.
- 23–30s: Open the editable result in Chrome and make a manual timing change.
- 30–35s: “Agent-made, still editable.”

Link: https://www.keyframe.it.com/learn/animate-with-an-agent?utm_source=youtube&utm_medium=short&utm_campaign=agent_workflow

## Community post drafts

### Game-development community

Title: I made a free browser editor for rigging and animating 2D game sprites

I’m building Keyframe.it, a browser editor for bone rigs, keyframes, mesh deformation and animation exports. I’ve added a gallery of editable characters and game symbols, so you can try a finished rig before importing your own artwork.

Here’s a gem with idle, land, anticipation and win clips. You can change the timing and export a GIF, sprite sheet or Spine-compatible bundle. The core editor is free and doesn’t need an account. I’d love feedback on the first-run workflow and the export results in your game.

Try it: https://www.keyframe.it.com/examples/gem?utm_source=reddit&utm_medium=community&utm_campaign=editable_examples

Post only in a community's designated showcase/self-promotion space after checking its current rules. Disclose that you made the tool. Attach a real animation preview and answer questions; do not cross-post identical text broadly.

### Show HN draft

Title: Show HN: Keyframe.it – browser-based 2D skeletal animation with an MCP interface

Keyframe.it is a free browser editor for rigging artwork and building 2D animation clips. Alongside the visual editor, it has an MCP server for agents to inspect the scene, build a clip, review a contact sheet, check the result and export files. The result stays editable on the timeline.

Projects autosave locally. The MCP connector uses a dedicated Chrome profile and can export project JSON for transfer to your usual browser. GIF, sprite-sheet, HTML and Spine-compatible export workflows are included. Mesh-heavy Spine exports need visual review because meshed parts currently export as static regions.

Demo: https://www.keyframe.it.com/?utm_source=hackernews&utm_medium=community&utm_campaign=agent_editor

### Short social post

Your art, a little more alive. Keyframe.it now has editable animation examples you can preview and remix in a free browser editor. Try the gem, change a keyframe and export a loop:
https://www.keyframe.it.com/examples/gem?utm_source=bluesky&utm_medium=social&utm_campaign=editable_examples

## Measurement

Use Vercel Analytics to compare landing_view → example_open → example_loaded → first_animation_edit → export_success. Separate editor and agent exports with the source property. referral is an allowlisted category; project names, artwork and prompts are not event properties. Treat these counts as directional, not a deduplicated user funnel. first_animation_edit counts a project's first keyed-animation edit per editor session, including edits to existing clips.

Compare traffic and activation by referral after enough visits to be useful. Improve the example with the most opens but fewest edits before buying ads. Public directories may take time to approve/index a listing; a submission is not a traffic guarantee.

## Distribution status

- AlternativeTo: submitted as Keyframe.it, with screenshots, video and Spine/Spriter alternatives. Waiting for moderation: https://alternativeto.net/software/keyframe-it/about/
- itch.io: interactive three-symbol preview uploaded, direct editor links and clearer description added to the existing listing. https://keyframeit.itch.io/keyframeit-free-browser-2d-skeletal-animation-editor
- Official MCP Registry: published as io.github.kendall8388/keyframe version 0.2.1. npm keyframe-mcp@0.2.1 is also published.
- Videos and community copy: drafts above; owner chooses accounts and records/posts them.

## Share-link limits

Export → Share an animation preview creates a snapshot encoded into the URL fragment. Anyone with the link can view and remix it. Source image layers and original import metadata are omitted; artwork is optimized to WebP at up to 512px while rig dimensions and animation clips remain. The link is limited to 64,000 encoded characters and a 2 MB expanded project. Large projects can use standalone HTML plus project JSON. Long links may be truncated by messaging platforms, have no custom social thumbnail, and cannot be revoked after distribution. This first version does not provide cloud hosting or short URLs.
