# Example model

`orc.glb` is the model a first visit to MeshForge's browser edition (keyframe.it.com/meshforge)
finds in its library (`js/web/backend.js`, `seedExample`). It was made with MeshForge itself:

1. Meshy 6 from a concept image (job `b109cda0e52b`)
2. Meshy Rig + Animate on that model (job `3165859aa435`)

`build_orc.py` merges that job's files into one GLB: `model.glb` (its Idle clip, renamed `Idle`)
plus the clips from `basic_animations_walking_armature.glb` and `basic_animations_running_armature.glb`
(as `Walk` and `Run`, matched to the model's bones by name). The 2048px PNG texture is re-encoded
as JPEG (it has no transparency), taking the file from 11 MB to about 4 MB.
`orc-thumb.png` is that job's thumbnail.

Run it from a folder holding those three GLBs: `python build_orc.py` (needs Pillow).
