# Curating the Studio showcase

`/showcase` accepts opt-in submissions through the existing Studio feedback inbox.
Submitting does **not** publish an entry. `content/showcase.json` is the manually
reviewed publication list and starts empty.

Before adding an entry, check the public project link, the requested creator credit,
and the sender's publication permission. Use only a preview the creator approved.
Save its image in `public/showcase/` with a simple PNG, JPEG, WebP or GIF filename.
Keep contact emails, submission messages and private permission records out of Git.

Each approved entry has these public fields:

- `title`, `creator`, `description`: the reviewed text and approved display name.
- `url`: the HTTPS project link.
- `creatorUrl`: optional HTTPS credit link.
- `preview`: an existing `/showcase/<filename>` image.
- `tools`: a list of `keyframe-it`, `sprite-puppeteer`, `meshforge`, `pixelforge`.
- `approved: true` and `permissionConfirmed: true`: both are required for display.

Publication permission does not include permission to distribute an editable project.
Only add `remixUrl` when the creator separately granted remix permission and supplied
the editable file. Record `remixPermission: true` and `editableProjectProvided: true`
for that link to appear. Otherwise omit all three fields.

Build and inspect the page before publishing. Approved entries with missing preview
images or unsafe links stop the build so a broken card is not silently published.
For changes or removal requests, use `/feedback?type=credits`, update/remove the entry
and publish the change. A supporter credit on `/crew` is not a showcase submission.
