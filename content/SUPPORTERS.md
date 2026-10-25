# Keyframe Crew credits

The supporter page at `/crew` reads `supporters.json` during the normal site build.
Only add display names that the supporter has approved for public credit. Do not
copy payment details, email addresses, account identifiers, or anonymous names here.

Each entry has a `name` and a short `support` label. `founding: true` marks the
first supporter. An optional `tier` chooses the matching mascot portrait and label:
`pixel-pal`, `keyframe-keeper`, `timeline-legend`, or `keyframe-whale`.
Keep past supporters unless they ask to be removed. To update or
remove a credit, edit the entry and rebuild the site.

The four member illustrations are optimized in `public/crew/`. To regenerate
them from the original PNGs, run:

```powershell
node scripts/prepare-crew-art.mjs 'C:\path\to\memberImages'
```

This optional preparation step is not needed for builds or deployment. Membership
prices and current benefits live on Buy Me a Coffee; the site does not duplicate them.
