// No credentials or network requests. Mirror these cases in the standalone provider tests.
import assert from 'node:assert/strict'
import { MODELS, estimateCost, buildInput, endpoint, planDownloads, usableViews } from '../meshforge-source/js/web/providers.js'

const cases = [
  ["meshy-t3",{"finish":"4k","rig":true,"animate":true,"clip":0,"topology":"quad","prompt":"elf"},{},1.12,"meshy/t3-preview/text-to-3d",{"prompt":"elf","animation_action_id":0,"enable_rigging":true,"enable_animation":true,"texture_resolution":"4k","topology":"quad"}],
  ["meshy-t3",{"finish":"bare"},{},0.4,"meshy/t3-preview/image-to-3d",{"image_url":"front","should_texture":false}],
  ["meshy-t25",{"prompt":"orc","finish":"bare"},{},0.2,"meshy/t2.5/text-to-3d",{"prompt":"orc","mode":"preview"}],
  ["meshy-t25",{"finish":"standard","rig":true,"animate":true,"clip":14,"faces":15000},{},0.92,"meshy/t2.5/image-to-3d",{"image_url":"front","enable_animation":true,"animation_action_id":14,"target_polycount":15000}],
  ["meshy-75",{"finish":"8k","ultra":true,"low_poly":true,"rig":true,"animate":true},{"back":"b"},2.32,"meshy/v7.5/multi-image-to-3d",{"image_urls":["front","b"],"geometry_resolution":"2k","texture_resolution":"8k","should_remesh":true,"add_low_poly":true,"enable_animation":true}],
  ["meshy-75",{"prompt":"test","finish":"2k"},{},1.2,"meshy/v7.5/text-to-3d",{"mode":"full","should_remesh":false}],
  ["tripo-h35",{"finish":"extreme","detailed_geometry":true},{"left":"l","back":"b"},0.75,"tripo3d/h3.5/multiview-to-3d",{"image_urls":["front","l","b"],"texture_quality":"extreme","geometry_quality":"detailed"}],
  ["tripo-h35",{"prompt":"gloves","finish":"bare"},{},0.3,"tripo3d/h3.5/text-to-3d",{"prompt":"gloves","pbr":false,"texture":false}],
  ["hunyuan-36",{"finish":"bare"},{},0.6,"hunyuan-3d/v3.6/image-to-3d",{"image_url":"front","generate_type":"Geometry"}],
  ["hunyuan-36",{"finish":"4k","strict":true,"multiview":true},{"right":"r"},2,"hunyuan-3d/v3.6/image-to-3d",{"view_images":[{"view":"right","image_url":"r"}],"face_strict_mode":true}],
  ["hunyuan-36",{"finish":"bare","prompt":"castle"},{},0.8,"hunyuan-3d/v3.6/text-to-3d",{"prompt":"castle","generate_type":"Geometry"}],
  ["hyper-low",{"template":"dragon","material":"PBR"},{"back":"b"},0.2,"hyper3d/lowpoly/image-to-3d",{"image_urls":["front","b"],"rigging":true,"rigging_bone_template":"dragon","geometry_file_format":"glb"}],
  ["hyper-low",{"prompt":"a mushroom","faces":2000},{},0.2,"hyper3d/lowpoly/text-to-3d",{"prompt":"a mushroom","face_count":2000}],
  ["hyper-rig",{"template":"custom","anatomy":"six legs"},{},0.2,"hyper3d/rigging",{"model_url":"front","geometry_file_format":"glb","skeleton_description":"six legs"}],
  ["meshy-n1",{"original_uv":false},{"style":"style.png"},0.3,"meshy/n1/retexture",{"model_url":"front","image_style_url":"style.png","enable_original_uv":false}]
]
for (const [key, options, views, cost, route, expected] of cases) {
  assert.equal(estimateCost(key, options), cost, key)
  assert.equal(endpoint(key, options, Object.keys(views).length), route)
  const payload = buildInput(key, 'front', options, views)
  for (const [name, value] of Object.entries(expected)) assert.deepEqual(payload[name], value, key + '.' + name)
  if (options.prompt) assert(!('image_url' in payload || 'image_urls' in payload))
}
assert.equal(Object.keys(MODELS).length, 24)
assert.deepEqual(usableViews('tripo-h35', { back: true }), [])
assert.throws(() => endpoint('trellis-2', { prompt: 'test' }))
const file = name => ({ url: 'https://cdn.example/' + name })
const result = { model_glb: file('base.glb'), basic_animations: { walking_armature_glb: file('bones.glb') },
  rigged_character_glb: file('rig.glb'), animation_glb: file('move.glb') }
assert.equal(planDownloads(result)[0].url, result.animation_glb.url)
assert.equal(planDownloads({ model_mesh: file('original.fbx') }, 'tripo-h35')[0].name, 'source.fbx')
assert.equal(planDownloads({ ...result, model_mesh: file('combined.glb') }, 'hyper-rig')[0].url, file('combined.glb').url)
console.log('MeshForge catalog, costs, endpoint selection and file handling passed.')
