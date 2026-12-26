"""Blender background checks for an opened .blend and matching scene, HTML and optional layout."""
import hashlib
import json
from pathlib import Path
import re
import sys
from math import radians

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import home_panel as panel

args = sys.argv[sys.argv.index("--") + 1:]
source, page = map(Path, args[:2])
scene = bpy.context.scene
data = json.loads(source.read_bytes())
text = page.read_text()
fingerprint = hashlib.sha256(source.read_bytes()).hexdigest()
assert scene['geometry_sha256'] == fingerprint
assert 'data-key="' + fingerprint[:16] + '"' in text
embedded = re.search(r'<script type="application/json" id="data"[^>]*>(.*?)</script>', text, re.S)
assert json.loads(embedded[1]) == data
objs = {o['home_id']: o for o in scene.objects if 'home_id' in o}
assert set(objs) == {g['id'] for g in data['groups']}
for g in data['groups']:
    o = objs[g['id']]
    assert (o.location * 1000 - Vector(g['pos'])).length < .01
    assert abs(o.rotation_euler.z - radians(g['yaw'])) < .00001
    assert o.hide_select == (g['kind'] != 'furniture')
    assert o.data.vertices and not o.data.validate()
    if g['kind'] == 'ceiling':
        assert o.hide_get() and not o.hide_render
spec = data.get('friheten')
if spec:
    sofa = objs['LR01']
    assert (sofa.dimensions * 1000 - Vector((spec['depth'], spec['width'], spec['height']))).length < .01
    assert all(sofa[k+' (mm)'] == v for k,v in spec.items())
    print('Sofa XYZ (mm)', sofa.dimensions * 1000)

panel.register()
base = panel.snapshot(scene)
obj = panel.furniture(scene)[0]
bpy.context.view_layer.objects.active = obj
bpy.ops.home.action(action='left')
assert panel.snapshot(scene) != base
bpy.ops.home.action(action='origin')
assert panel.snapshot(scene) == base
if len(args)>2:
    web = json.loads(Path(args[2]).read_text())
    panel.load_layout(scene,web)
    saved = panel.snapshot(scene)
    for g in web['groups']:
        o = objs[g['id']]
        assert (o.location * 1000 - Vector(g['pos'])).length < .01
        assert abs(o.rotation_euler.z - radians(g['yaw'])) < .00001
    if len(args)>3:
        bpy.ops.home.export_layout(filepath=str(Path(args[3]).resolve()))
    web['groups'][-1]['yaw'] = float('nan')
    web['groups'][0]['pos'][0] += 350
    try:
        panel.load_layout(scene,web)
    except ValueError:
        assert panel.snapshot(scene) == saved
    else:
        raise AssertionError("Expected invalid layout rejection")
    bpy.ops.home.action(action='reset')
    assert panel.snapshot(scene) == base
panel.unregister()
print('PASS',fingerprint[:16],len(objs),'objects',len(base['groups']),'furniture')
