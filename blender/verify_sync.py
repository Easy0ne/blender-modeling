"""Test the add-on against a browser save in a disposable HOME. No .blend writes."""
from pathlib import Path
import json
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import home_panel as panel

scene = bpy.context.scene
assert scene["home_receive"]
panel.register()
source = Path(sys.argv[sys.argv.index("--")+1]).resolve()
assert source == panel.shared_path(scene)
doc = json.loads(source.read_bytes())
original = panel.snapshot(scene)
assert panel.unchanged(scene, original)
panel.poll_shared()
assert scene["home_revision"] == doc["revision"], panel._message
received = panel.snapshot(scene)
assert received != original
assert received.get('finishes') == doc.get('finishes')
for row in received["groups"]:
    saved = next(g for g in doc["groups"] if g["id"] == row["id"])
    if 'open' in row:
        assert abs(row['open']-saved['open']) < .00001
        continue
    assert row.get('parent') == saved.get('parent')
    assert all(abs(a-b) < .01 for a,b in zip(row["pos"]+[row["yaw"]], saved["pos"]+[saved["yaw"]]))
assert panel.unchanged(scene, received)
bpy.ops.home.sync(action='previous')
assert panel.snapshot(scene) == original
panel.poll_shared()
assert panel.snapshot(scene) == original
bpy.ops.home.sync(action='previous')
assert panel.snapshot(scene) == received

# A manual edit suspends adoption of the next version, even after a reopen.
from tempfile import TemporaryDirectory
with TemporaryDirectory() as tmp:
    second = Path(tmp)/'new.json'
    second.write_text(json.dumps({**original, "name":"B", "revision":"second"}))
    panel.furniture(scene)[0].location.x += .135
    manual = panel.snapshot(scene)
    assert "保留手调" in panel.receive(scene, second)
    assert panel.snapshot(scene) == manual
    panel.receive(scene, second, manual=True)
    assert panel.snapshot(scene) == original
    bpy.ops.home.sync(action='previous')
    assert panel.snapshot(scene) == manual
    invalid = {**doc, "revision":"bad", "scene":"unknown"}
    second.write_text(json.dumps(invalid))
    try:
        panel.receive(scene, second, manual=True)
        raise AssertionError("invalid file accepted")
    except ValueError:
        assert panel.snapshot(scene) == manual
bpy.ops.home.sync(action='toggle')
assert not scene["home_receive"]
panel.poll_shared()
assert panel.snapshot(scene) == manual
bpy.ops.home.action(action="camPlan")
assert scene.camera.type=='CAMERA' and scene.camera.data.type=='ORTHO'
bpy.ops.home.action(action="cam01")
assert "home_frame" not in scene
panel.unregister()
print('PASS Blender save sync, manual changes, backup, pause and cameras', len(received["groups"]))
