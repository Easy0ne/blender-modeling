"""Blender background checks for an opened .blend and matching scene, HTML and optional layout."""
import hashlib
import json
from pathlib import Path
import re
import sys
from math import radians, sin, cos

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
    assert o.hide_select == (g['kind'] not in ('furniture','prop','joint'))
    assert (o.parent.get('home_id') if o.parent else None) == g.get('parent')
    assert o.data.vertices and not o.data.validate()
    if g.get('measuredSize'):
        assert (o.dimensions*1000 - Vector(g['measuredSize'])).length < .01
        print('Measured XYZ (mm)', o.dimensions*1000)
        if g.get('surface'):
            width, depth, height = g['surface']
            for prop in o.children:
                if prop.get('home_kind') != 'prop':
                    continue
                # Check vertices in support-local space, including off-centre and rotated props.
                vertices = [(prop.matrix_local @ v.co)*1000 for v in prop.data.vertices]
                assert abs(min(p.z for p in vertices)-height) < .01, prop.name
                assert max(abs(p.x) for p in vertices) <= width/2+.01, prop.name
                assert max(abs(p.y) for p in vertices) <= depth/2+.01, prop.name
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
if data.get('finishBook'):
    book = data['finishBook']
    assert json.loads(scene['home_finish_book']) == book
    for key, preset in book['presets'].items():
        assert bpy.ops.home.finish(key=key) == {'FINISHED'}
        saved = panel.snapshot(scene)
        assert saved == {**base, 'finishes':preset['finishes']}
        assert not panel.unchanged(scene, saved)
        for obj in objs.values():
            if obj.get('home_tiles'):
                wood = book['zones']['floor']['choices'][preset['finishes']['floor']]['mat']=='wood'
                assert obj.data == obj['home_planks' if wood else 'home_tiles']
            for mesh in {obj.data, obj.get('home_folded'), obj.get('home_unfolded')} - {None}:
                for slot,zone in json.loads(mesh.get('home_zones','{}')).items():
                    assert mesh.materials[int(slot)] == mesh['home_finish_'+slot+'_'+preset['finishes'].get(zone,'')]
        assert bpy.ops.home.finish(key='original') == {'FINISHED'}
        assert panel.snapshot(scene) == base
        assert bpy.ops.home.finish(key='previous') == {'FINISHED'}
        assert panel.snapshot(scene) == saved
        for invalid in (None, [], {'bad':'option'}, {'floor':'unknown'}):
            try:
                panel.load_layout(scene,{**base,'finishes':invalid})
                raise AssertionError('accepted unknown finish')
            except ValueError:
                assert panel.snapshot(scene) == saved
        panel.load_layout(scene,base)
    print('PASS finish presets, material slots, rollback, original and previous')
for group in data['groups']:
    if group.get('bedParts'):
        obj = objs[group['id']]
        folded = obj.data
        assert bpy.ops.home.bed() == {'FINISHED'}
        bpy.context.view_layer.update()
        assert obj.data == obj['home_unfolded'] and not obj.data.validate()
        assert panel.snapshot(scene) == base
        assert bpy.ops.home.bed() == {'FINISHED'} and obj.data == folded
        assert panel.snapshot(scene) == base
        print('PASS sofa-bed preview and unchanged layout')
if scene.get("home_light_presets"):
    assert json.loads(scene["home_checks"]) == data.get("checks", [])
    active = scene['home_light']
    camera = scene.camera
    lights = {o.data['home_emitter']:o for o in scene.objects if o.type=='LIGHT' and o.data.get('home_emitter')}
    for fixture in data.get("lights", []):
        lamp = lights[fixture["key"]]
        assert (lamp.location*1000 - Vector(fixture["pos"])).length < .01
        assert abs(lamp.data.size*1000 - fixture["size"]) < .01
    modes = json.loads(scene['home_light_presets'])
    if data['room'].get('orientation'):
        config = json.loads((Path(__file__).resolve().parents[1]/'sunlight.json').read_text())
        for key, offset in config['positions'].items():
            sun = modes[key]['sun']
            assert sun['azimuth'] == (data['room']['orientation']['windowAzimuth']+offset)%360
            assert sun['altitude'] == config['altitude']
    for key,preset in modes.items():
        bpy.ops.home.light(preset=key)
        assert scene['home_light'] == key
        for emitter,lamp in lights.items():
            if emitter=='window':
                assert lamp.visible_glossy == lamp.visible_transmission == bool(preset['emission'])
            assert abs(lamp.data.energy-preset["watts"][emitter]) < .001
        if data['room'].get('orientation'):
            lamp = next(o for o in scene.objects if o.type == 'LIGHT' and o.data.get('home_sun'))
            sun = preset.get('sun')
            assert abs(lamp.data.energy - (sun['energy'] if sun else 0)) < .001
            if sun:
                if 'home_sun_angles' in scene:
                    for amount in (45,100,0):
                        scene.home_diffusion=amount
                        ratio=amount/100
                        assert abs(lamp.data.energy - sun['energy']*(1-ratio)) < .001
                        target=config['clearAngle']*(1-ratio)+config['softAngle']*ratio
                        assert abs(lamp.data.angle-radians(target))<.0001
                        diffuse=modes['day']['watts']['window']
                        expected=preset['watts']['window']*(1-ratio)+diffuse*ratio
                        assert abs(lights['window'].data.energy-expected)<.001
                        assert panel.snapshot(scene)==base
                az = radians(sun['azimuth'] + data['room']['orientation']['northYaw'])
                for angle in [None, 10, 70, sun['altitude']]:
                    if angle is not None:
                        scene.home_altitude = angle
                    alt = radians(angle or sun['altitude'])
                    ray = lamp.rotation_euler.to_matrix() @ Vector((0,0,-1))
                    assert (ray - Vector((-sin(az)*cos(alt), -cos(az)*cos(alt), -sin(alt)))).length < 1e-5
        assert scene.camera == camera and panel.snapshot(scene) == base
    bpy.ops.home.light(preset=active)
    for i,view in enumerate(data.get('views', []), 1):
        bpy.ops.home.action(action=f'cam{i:02}')
        bpy.context.view_layer.update()
        pose = scene.camera.matrix_world.copy()
        assert (pose.translation*1000 - Vector(view['eye'])).length < .01
        assert abs(scene.camera.data.angle_y - radians(view['fov'])) < .00001
        facing = pose.to_3x3() @ Vector((0,0,-1))
        assert facing.dot((Vector(view['target'])-Vector(view['eye'])).normalized()) > .99999
        if view.get('anchor') or view.get('follow'):
            seat = objs[view.get('anchor') or view['follow']]
            assert scene.camera.parent == seat
            rest = seat.matrix_world.copy()
            relative = rest.inverted() @ pose
            seat.location.x += .25
            seat.rotation_euler.z += radians(90)
            bpy.context.view_layer.update()
            moved = seat.matrix_world @ relative
            assert (scene.camera.matrix_world.translation - moved.translation).length < .00001
            assert scene.camera.matrix_world.to_quaternion().rotation_difference(moved.to_quaternion()).angle < .0001
            scene.home_eye_cm = 122
            bpy.context.view_layer.update()
            height = 1.22 if view.get('anchor') else moved.translation.z
            assert abs(scene.camera.matrix_world.translation.z - height) < .00001
            seat.matrix_world = rest
            scene.home_eye_cm = 113
            bpy.context.view_layer.update()
    scene.camera = camera
    if data.get('balcony'):
        depth = data['balcony']['depth']
        studies = [o for o in objs.values() if o.get('home_study')]
        assert {o['home_study'] for o in studies} == {'span','edge'}
        assert all(o.hide_viewport and o.hide_render for o in studies)
        scene.home_balcony = True
        for cm in (60,240,120):
            scene.home_depth_cm = cm
            for obj in studies:
                assert not obj.hide_render and not obj.hide_viewport
                if obj['home_study'] == 'span':
                    assert abs(obj.scale.y * depth - cm*10) < .01
                else:
                    assert abs(obj.location.y*1000 - obj['home_base'][1] - depth + cm*10) < .01
        scene.home_balcony = False
        assert all(o.hide_viewport and o.hide_render for o in studies)
    assert panel.snapshot(scene)==base
obj = panel.furniture(scene)[0]
bpy.context.view_layer.objects.active = obj
bpy.ops.home.action(action='left')
assert panel.snapshot(scene) != base
bpy.ops.home.action(action='origin')
assert panel.snapshot(scene) == base
if data.get('axes'):
    for obj in panel.furniture(scene):
        if not obj.get('home_outline'):
            continue
        bpy.context.view_layer.objects.active = obj
        obj.rotation_euler.z += radians(37)
        for axis, lines in enumerate(data['axes']):
            for ref, line in enumerate(lines):
                assert bpy.ops.home.offset(axis=axis, ref=ref, distance=126.5) == {'FINISHED'}
                assert abs(panel.wall_offset(obj,axis,line)-126.5)<.01
        bpy.ops.home.action(action='origin')
    assert panel.snapshot(scene)==base
    members=[o for o in panel.furniture(scene) if o.get('home_outline')]
    if len(members)>=3:
        lead, other, ref=members[:3]
        bpy.ops.object.select_all(action='DESELECT')
        lead.select_set(True)
        other.select_set(True)
        bpy.context.view_layer.objects.active=lead
        start=other.location-lead.location
        assert bpy.ops.home.arrange(mode='MOVE', x=30, y=-80, angle=90)=={'FINISHED'}
        delta=other.location-lead.location
        assert (delta-Vector((-start.y,start.x,start.z))).length<.00001
        assert bpy.ops.home.arrange(mode='WALL', wall='0_0', gap=32)=={'FINISHED'}
        line=data['axes'][0][0]
        assert abs(min(panel.wall_offset(o,0,line) for o in (lead,other))-32)<.01
        ref.select_set(True)
        bpy.context.view_layer.objects.active=ref
        original=ref.location.copy()
        for side,axis,sign in [('L',0,-1),('R',0,1),('U',1,1),('D',1,-1)]:
            assert bpy.ops.home.arrange(mode='GAP',side=side,gap=128.5)=={'FINISHED'}
            edge=-sign*panel.wall_offset(ref,axis,('',0,-sign))
            assert abs(min(panel.wall_offset(o,axis,('',edge,sign)) for o in (lead,other))-128.5)<.01
            assert (ref.location-original).length<.00001
        bpy.ops.home.action(action="reset")
        assert panel.snapshot(scene)==base
        print('PASS group rotation, wall alignment, stationary reference and four gaps')
# Exercise the same actions as the sidebar, including a rotated support.
for o in objs.values():
    if o['home_kind'] == 'joint':
        bpy.context.view_layer.objects.active = o
        bpy.ops.home.detail(action='0.5')
        assert abs(panel.open_amount(o) - .5) < 1e-5
        bpy.ops.home.detail(action='1')
        assert abs(panel.open_amount(o) - 1) < 1e-5
        bpy.ops.home.detail(action='0')
    elif o['home_kind'] == 'prop' and o.parent:
        mount = o.parent
        bpy.context.view_layer.objects.active = o
        mount.rotation_euler.z += radians(90)
        bpy.context.view_layer.update()
        before = o.matrix_world.copy()
        bpy.ops.home.detail(action='detach')
        bpy.context.view_layer.update()
        assert o.parent is None
        assert (o.matrix_world.translation-before.translation).length < .00001
        bpy.ops.home.detail(action='link', target=mount['home_id'])
        bpy.context.view_layer.update()
        assert o.parent == mount
        assert (o.matrix_world.translation-before.translation).length < .00001
        bpy.ops.home.action(action='reset')
assert panel.snapshot(scene) == base
if len(args)>2:
    web = json.loads(Path(args[2]).read_text())
    panel.load_layout(scene,web)
    saved = panel.snapshot(scene)
    for g in web['groups']:
        o = objs[g['id']]
        if 'open' in g:
            assert abs(panel.open_amount(o) - g['open']) < .00001
            continue
        if 'parent' in g:
            assert (o.parent['home_id'] if o.parent else None) == g['parent']
        assert (o.location * 1000 - Vector(g['pos'])).length < .01
        assert abs(o.rotation_euler.z - radians(g['yaw'])) < .00001
    if len(args)>3:
        bpy.ops.home.export_layout(filepath=str(Path(args[3]).resolve()))
    web['groups'][0]['yaw'] = float('nan')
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
print('PASS',fingerprint[:16],len(objs),'objects',len(base['groups']),'layout entries')
