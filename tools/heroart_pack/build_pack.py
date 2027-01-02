"""heroart2: build assets3d/heroart_pack/ from the two Quaternius [Source] packs Scott bought (CC0 1.0, 12/27/2026).

    python -I tools/heroart_pack/build_pack.py --ubc <unzipped Universal Base Characters[Source]>
                                               --ual2 <unzipped Universal Animation Library 2[Source]>
The .glb files are written plain, like every model in assets3d/: the site build (tools/build/build_site.mjs) slims and
meshopt-compresses them for the shipped site, as it does the rest (qa/tests/meshopt.test.mjs checks that).

The packs are data only: this reads their glTF JSON, binary buffers and PNG textures, and runs nothing from them.
It writes (only with ?gfx=hd&heroart=pack on a desktop does the game load any of it, src/render3d/heroart/pack.js):
  Regular_Male.glb, Regular_Female.glb   the pack's "Regular" (natural proportion) bodies on the same 65-joint rig as
        the game's Superhero bodies: body, eyes and brows, with only the attributes the game's materials read
        (position, normal, uv, joints, weights; the pack's extra uv sets and vertex colours are dropped)
  T_Regular_<Sex>_{BaseColor,Normal,Roughness}.webp   the body textures, resized (BUDGET below) and WebP-encoded;
        eyes and brows keep the textures the game already ships (assets3d/tex/)
  hair/<Name>.glb   hairstyles the game does not have yet (rigged to the head bone, same rig)
  UAL2_clips.glb    the library-2 clips the clip map uses (src/render3d/heroart/pack_rules.js PACK_CLIPS and PACK_WORK):
        rotations only, plus the pelvis and root positions (assets3d/_build/build_assets3d.py build_ual does the same)
Prints PACK_BUILD_DONE: files=<n> bytes=<n> tris=<male>/<female>.
"""
import argparse, json, os, struct, sys
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'assets3d', 'heroart_pack')

# Budgets (justified in D:/LQOnline/roadmap/done/heroart2.md): 4 heroes + 12 townsfolk on screen at once.
BUDGET = {
    'body_tris': 15000,        # a base body file (body + eyes + brows, before the outfit cuts the covered parts away);
                               # today's Superhero files are 14.3k (male) and 15.1k (female)
    'body_bytes': 1200000,     # one body .glb
    'hair_bytes': 400000,      # one hairstyle .glb
    'clips_bytes': 2500000,    # UAL2_clips.glb
    'tex': {'BaseColor': 1024, 'Normal': 1024, 'Roughness': 512},   # px (today: 1024 / 512 / 256)
    'total_bytes': 6000000,    # everything a flag-on page may load from the pack
}
WEBP_Q = {'BaseColor': 88, 'Normal': 92, 'Roughness': 85}
BODIES = {'Male': ('Regular_Male_FullBody', 'MI_Regular_Male'), 'Female': ('Regular_Female_FullBody', 'MI_Regular_Female')}
# the game's own copies of the shared textures (assets3d/tex/, built from the free pack's identical files)
SHARED_TEX = {
    'MI_Eyes': {'normalTexture': '../tex/T_Eye_Normal_png.jpg', 'baseColorTexture': '../tex/T_Eye_Brown.jpg'},
    'MI_Hair_1': {'normalTexture': '../tex/T_Hair_1_Normal.jpg', 'baseColorTexture': '../tex/T_Hair_1_BaseColor.jpg'},
    'MI_Hair_2': {'normalTexture': '../tex/T_Hair_2_Normal.jpg', 'baseColorTexture': '../tex/T_Hair_2_BaseColor.jpg'},
}
# hairstyles the game does not ship yet (assets3d/hair/ has SimpleParted, Beard, Buns, Long, Buzzed, BuzzedFemale)
HAIR = {'Male': ['Hair_SlickBack', 'Hair_Balding', 'Hair_MuttonChops', 'Hair_Moustache', 'Hair_Ponytail'],
        'Female': ['Hair_Bob', 'Hair_Ponytail_2']}
# (the sword cuts Sword_Regular_A/B were tried for PACK_CLIPS and dropped, 12/29: see pack_rules.js)
CLIPS = ['Mining_Loop', 'Farm_Harvest', 'Idle_FoldArms_Loop']
KEEP_ATTR = ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')
COMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
CSIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}

written = []


def read_gltf(path):
    j = json.load(open(path, encoding='utf-8'))
    bufs = [open(os.path.join(os.path.dirname(path), b['uri']), 'rb').read() for b in j['buffers']]
    return j, bufs


def read_glb(path):
    b = open(path, 'rb').read()
    assert struct.unpack('<I', b[:4])[0] == 0x46546C67, path
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack('<I', b[off:off + 4])[0]
    return j, [b[off + 8:off + 8 + bl]]


def write_glb(path, j, binary):
    js = json.dumps(j, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    binary = bytes(binary) + b'\0' * ((4 - len(binary) % 4) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack('<II', len(binary), 0x004E4942))
        f.write(binary)
    written.append(path)


class Packer:
    """Copies accessors out of a source glTF into one tight buffer (strides removed, 4-byte aligned)."""

    def __init__(self, j, bufs):
        self.j, self.bufs = j, bufs
        self.out, self.acc, self.bv, self.map = bytearray(), [], [], {}

    def take(self, ai, target=None):
        if ai in self.map:
            return self.map[ai]
        a = self.j['accessors'][ai]
        assert 'sparse' not in a
        bv = self.j['bufferViews'][a['bufferView']]
        n, cs = COMP[a['type']], CSIZE[a['componentType']]
        el = n * cs
        stride = bv.get('byteStride') or el
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        src = self.bufs[bv['buffer']]
        data = b''.join(src[start + i * stride:start + i * stride + el] for i in range(a['count'])) if stride != el \
            else src[start:start + a['count'] * el]
        while len(self.out) % 4:
            self.out.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.out), 'byteLength': len(data)}
        if target:
            v['target'] = target
        self.bv.append(v)
        self.out.extend(data)
        na = {k: val for k, val in a.items() if k not in ('bufferView', 'byteOffset')}
        na['bufferView'] = len(self.bv) - 1
        self.acc.append(na)
        self.map[ai] = len(self.acc) - 1
        return self.map[ai]


def tex_out(src_png, sex, kind):
    name = 'T_Regular_%s_%s.webp' % (sex, kind)
    im = Image.open(src_png).convert('RGB')
    s = BUDGET['tex'][kind]
    if im.size != (s, s):
        im = im.resize((s, s), Image.LANCZOS)
    path = os.path.join(OUT, name)
    im.save(path, 'WEBP', quality=WEBP_Q[kind], method=6)
    written.append(path)
    return name


def build_body(ubc, sex):
    stem, skin_mat = BODIES[sex]
    exp = os.path.join(ubc, 'Base Characters', 'Exports', 'Godot - UE')
    j, bufs = read_gltf(os.path.join(exp, stem + '.gltf'))
    P = Packer(j, bufs)
    meshes, tris = [], 0
    for m in j['meshes']:
        prims = []
        for p in m['primitives']:
            q = {'attributes': {k: P.take(v, 34962) for k, v in p['attributes'].items() if k in KEEP_ATTR}}
            q['indices'] = P.take(p['indices'], 34963)
            tris += j['accessors'][p['indices']]['count'] // 3
            if 'material' in p:
                q['material'] = p['material']
            prims.append(q)
        meshes.append({'name': m['name'], 'primitives': prims})
    skins = [{**s, 'inverseBindMatrices': P.take(s['inverseBindMatrices'])} for s in j['skins']]
    # materials: the body's own maps (ours, resized), the eyes' and brows' from the game's tex/ folder
    images, textures, mats = [], [], []

    def tex(uri, mime):
        images.append({'uri': uri, 'mimeType': mime})
        textures.append({'sampler': 0, 'source': len(images) - 1})
        return {'index': len(textures) - 1}
    src_img = lambda ti: os.path.join(exp, j['images'][j['textures'][ti]['source']]['uri'])
    for mt in j['materials']:
        o = {k: v for k, v in mt.items() if k not in ('normalTexture', 'pbrMetallicRoughness')}
        pbr = {k: v for k, v in mt.get('pbrMetallicRoughness', {}).items() if not k.endswith('Texture')}
        if mt['name'] == skin_mat:
            o['normalTexture'] = tex(tex_out(src_img(mt['normalTexture']['index']), sex, 'Normal'), 'image/webp')
            pbr['baseColorTexture'] = tex(tex_out(src_img(mt['pbrMetallicRoughness']['baseColorTexture']['index']), sex, 'BaseColor'), 'image/webp')
            pbr['metallicRoughnessTexture'] = tex(tex_out(src_img(mt['pbrMetallicRoughness']['metallicRoughnessTexture']['index']), sex, 'Roughness'), 'image/webp')
        else:
            sh = SHARED_TEX[mt['name']]
            assert os.path.exists(os.path.join(ROOT, 'assets3d', 'heroart_pack', sh['normalTexture'])), sh
            o['normalTexture'] = tex(sh['normalTexture'], 'image/jpeg')
            pbr['baseColorTexture'] = tex(sh['baseColorTexture'], 'image/jpeg')
        o['pbrMetallicRoughness'] = pbr
        mats.append(o)
    nodes = [{k: v for k, v in n.items()} for n in j['nodes']]
    out = {'asset': {'version': '2.0', 'generator': 'Lexicon Realms tools/heroart_pack/build_pack.py'},
           'scene': 0, 'scenes': j['scenes'], 'nodes': nodes, 'meshes': meshes, 'skins': skins, 'materials': mats,
           'images': images, 'textures': textures, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
           'accessors': P.acc, 'bufferViews': P.bv, 'buffers': [{'byteLength': len(P.out)}]}
    write_glb(os.path.join(OUT, 'Regular_%s.glb' % sex), out, P.out)
    return tris


def build_hair(ubc, sex, name):
    d = os.path.join(ubc, 'Hairstyles', 'Rigged to Head Bone', 'glTF (Godot -Unreal)', sex)
    j, bufs = read_gltf(os.path.join(d, name + '.gltf'))
    P = Packer(j, bufs)
    meshes = [{'name': m['name'], 'primitives': [{'attributes': {k: P.take(v, 34962) for k, v in p['attributes'].items() if k in KEEP_ATTR},
                                                  'indices': P.take(p['indices'], 34963), **({'material': p['material']} if 'material' in p else {})}
                                                 for p in m['primitives']]} for m in j['meshes']]
    skins = [{**s, 'inverseBindMatrices': P.take(s['inverseBindMatrices'])} for s in j['skins']]
    images, textures, mats = [], [], []
    for mt in j['materials']:
        # the pack's hair materials are MI_Hair_1 / MI_Hair_2 (two texture sets); the game ships both in tex/
        sh = SHARED_TEX[mt['name']]
        o = {k: v for k, v in mt.items() if k not in ('normalTexture', 'pbrMetallicRoughness')}
        pbr = {k: v for k, v in mt.get('pbrMetallicRoughness', {}).items() if not k.endswith('Texture')}
        for key, uri in (('normalTexture', sh['normalTexture']), ('baseColorTexture', sh['baseColorTexture'])):
            images.append({'uri': '../' + uri, 'mimeType': 'image/jpeg'})
            textures.append({'sampler': 0, 'source': len(images) - 1})
            if key == 'normalTexture':
                o[key] = {'index': len(textures) - 1}
            else:
                pbr[key] = {'index': len(textures) - 1}
        o['pbrMetallicRoughness'] = pbr
        mats.append(o)
    out = {'asset': {'version': '2.0', 'generator': 'Lexicon Realms tools/heroart_pack/build_pack.py'},
           'scene': 0, 'scenes': j['scenes'], 'nodes': j['nodes'], 'meshes': meshes, 'skins': skins, 'materials': mats,
           'images': images, 'textures': textures, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
           'accessors': P.acc, 'bufferViews': P.bv, 'buffers': [{'byteLength': len(P.out)}]}
    os.makedirs(os.path.join(OUT, 'hair'), exist_ok=True)
    write_glb(os.path.join(OUT, 'hair', name + '.glb'), out, P.out)


def build_clips(ual2):
    j, bufs = read_glb(os.path.join(ual2, 'Unreal-Godot', 'UAL2.glb'))
    names = [n.get('name') for n in j['nodes']]
    P = Packer(j, bufs)
    anims = []
    for an in j['animations']:
        if an['name'] not in CLIPS:
            continue
        samplers, channels = [], []
        for ch in an['channels']:
            node, path = ch['target'].get('node'), ch['target']['path']
            if path == 'scale' or (path == 'translation' and names[node] not in ('pelvis', 'root')):
                continue
            s = an['samplers'][ch['sampler']]
            samplers.append({'input': P.take(s['input']), 'output': P.take(s['output']), 'interpolation': s.get('interpolation', 'LINEAR')})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': node, 'path': path}})
        anims.append({'name': an['name'], 'samplers': samplers, 'channels': channels})
    missing = set(CLIPS) - {a['name'] for a in anims}
    assert not missing, missing
    anims.sort(key=lambda a: CLIPS.index(a['name']))
    nodes = [{k: v for k, v in n.items() if k not in ('mesh', 'skin')} for n in j['nodes']]
    out = {'asset': {'version': '2.0', 'generator': 'Lexicon Realms tools/heroart_pack/build_pack.py (UAL2 clips only)'},
           'scene': 0, 'scenes': j['scenes'], 'nodes': nodes, 'animations': anims, 'accessors': P.acc,
           'bufferViews': P.bv, 'buffers': [{'byteLength': len(P.out)}]}
    write_glb(os.path.join(OUT, 'UAL2_clips.glb'), out, P.out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ubc', required=True)
    ap.add_argument('--ual2', required=True)
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    tris = {sex: build_body(a.ubc, sex) for sex in BODIES}
    for sex, names in HAIR.items():
        for n in names:
            build_hair(a.ubc, sex, n)
    build_clips(a.ual2)
    total = sum(os.path.getsize(p) for p in written)
    for sex, t in tris.items():
        assert t <= BUDGET['body_tris'], (sex, t)
    print('PACK_BUILD_DONE: files=%d bytes=%d tris=%d/%d' % (len(written), total, tris['Male'], tris['Female']))


if __name__ == '__main__':
    sys.exit(main())
