# Merges the Meshy rig job files into the example orc.glb (see README.md).
import json,struct,io
from PIL import Image
def load(p):
    b=open(p,'rb').read()
    l=struct.unpack('<I',b[12:16])[0]
    j=json.loads(b[20:20+l]); o=20+l
    bl=struct.unpack('<I',b[o:o+4])[0]; bin_=b[o+8:o+8+bl]
    return j,bin_
base,bb=load('model.glb')
def view(j,b,i):
    v=j['bufferViews'][i]; o=v.get('byteOffset',0); return b[o:o+v['byteLength']]
# texture
img=Image.open(io.BytesIO(view(base,bb,base['images'][0]['bufferView'])))
print('tex',img.mode,img.size)
if img.mode in('RGBA','LA'):
    a=img.getchannel('A'); print('alpha extrema',a.getextrema())
img=img.convert('RGB')
if max(img.size)>2048: img=img.resize((2048,2048),Image.LANCZOS)
jb=io.BytesIO(); img.save(jb,'JPEG',quality=88,optimize=True); jpg=jb.getvalue(); print('jpg',len(jpg))
# rebuild buffer: collect chunks per bufferView
chunks=[]
for i,v in enumerate(base['bufferViews']):
    chunks.append(jpg if i==base['images'][0]['bufferView'] else view(base,bb,i))
base['images'][0]['mimeType']='image/jpeg'
base['animations'][0]['name']='Idle'
nodeidx={n['name']:i for i,n in enumerate(base['nodes'])}
for f,name in [('basic_animations_walking_armature.glb','Walk'),('basic_animations_running_armature.glb','Run')]:
    j,b=load(f)
    a=j['animations'][0]
    accmap={}
    def acc(i):
        if i in accmap: return accmap[i]
        A=dict(j['accessors'][i]); bv=A['bufferView']
        chunks.append(view(j,b,bv)); V=dict(j['bufferViews'][bv]); V.pop('byteOffset',None); V['buffer']=0
        base['bufferViews'].append(V); A['bufferView']=len(base['bufferViews'])-1; A.pop('byteOffset',None) if False else None
        base['accessors'].append(A); accmap[i]=len(base['accessors'])-1; return accmap[i]
    samplers=[dict(s,input=acc(s['input']),output=acc(s['output'])) for s in a['samplers']]
    chans=[]
    for c in a['channels']:
        nn=j['nodes'][c['target']['node']]['name']
        if nn not in nodeidx: print('skip',nn); continue
        chans.append({'sampler':c['sampler'],'target':{'node':nodeidx[nn],'path':c['target']['path']}})
    base['animations'].append({'name':name,'channels':chans,'samplers':samplers})
# pack
out=bytearray()
for i,(v,c) in enumerate(zip(base['bufferViews'],chunks)):
    while len(out)%4: out.append(0)
    v['byteOffset']=len(out); v['byteLength']=len(c); out+=c
while len(out)%4: out.append(0)
base['buffers']=[{'byteLength':len(out)}]
base['asset']['generator']='MeshForge example (Meshy 6 + Meshy rig/animate, merged)'
js=json.dumps(base,separators=(',',':')).encode()
while len(js)%4: js+=b' '
glb=struct.pack('<III',0x46546C67,2,12+8+len(js)+8+len(out))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(out),0x004E4942)+out
open('orc.glb','wb').write(glb); print('orc.glb',len(glb))
