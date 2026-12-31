"""Optional Blender sidebar for a shared room scene. Read saved layouts for opted-in scenes."""
bl_info = {
    "name": "我的家 · 布局工具",
    "author": "blender-modeling",
    "version": (0, 14, 0),
    "blender": (4, 3, 0),
    "location": "3D View > Sidebar > 我的家",
    "category": "3D View",
}

import json
from functools import lru_cache
from math import floor, cos, degrees, isfinite, radians, sin
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from bpy.props import StringProperty
from bpy_extras.io_utils import ExportHelper, ImportHelper


def furniture(scene):
    return [o for o in scene.objects if o.get("home_kind") == "furniture"]


def editable(scene):
    return furniture(scene) + [o for o in scene.objects if o.get("home_kind") in ("prop", "joint")]


def joint_pose(o, amount):
    x, y, z, yaw = o["home_base"]
    dx, dy, swing, tilt = o["home_motion"]
    return [x+dx*amount, y+dy*amount, z, yaw+swing*amount, tilt*amount]


def open_amount(o):
    x, y, _, yaw = o["home_base"]
    changes = [o.location.x*1000-x, o.location.y*1000-y, degrees(o.rotation_euler.z)-yaw, degrees(o.rotation_euler.x)]
    value = next(d/limit for d, limit in zip(changes, o["home_motion"]) if limit)
    if not -.00001 <= value <= 1.00001:
        raise ValueError(f"{o.name} 超出开合范围")
    return round(min(1, max(0, value)), 6)


def pose_row(o, base=False):
    kind = o["home_kind"]
    row = {"id": o["home_id"]}
    if kind == "joint":
        row["open"] = 0 if base else open_amount(o)
    else:
        if base:
            x, y, z, yaw = o["home_base"]
            row.update(pos=[x,y,z], yaw=yaw)
        else:
            row.update(pos=[round(v*1000, 3) for v in o.location], yaw=round(degrees(o.rotation_euler.z), 5))
        if kind == "prop":
            row["parent"] = (o.get("home_mount") or None) if base else (o.parent["home_id"] if o.parent else None)
    return row


def finish_state(scene):
    return json.loads(scene.get("home_finishes", "{}"))


def finish_changes(scene, choices):
    """Check the entire change, including inactive meshes, before the first write."""
    book = json.loads(scene.get('home_finish_book', '{}'))
    zones = book.get('zones', {})
    if not isinstance(choices, dict) or any(
            not isinstance(key, str) or key not in zones.get(zone, {}).get('choices', {})
            for zone, key in choices.items()):
        raise ValueError('材质选项无效，请使用与场景匹配的方案')
    current = finish_state(scene)
    slots, floors = [], []
    if not zones:
        return slots, floors

    def floor_mesh(obj, values):
        opt = zones['floor']['choices'].get(values.get('floor'), {})
        return obj.get('home_planks' if opt.get('mat') == 'wood' else 'home_tiles')

    for o in scene.objects:
        if 'home_id' not in o or o.type != 'MESH':
            continue
        meshes = [o.data]
        if 'home_tiles' in o:
            meshes = [o.get('home_tiles'), o.get('home_planks')]
            if o.data != floor_mesh(o, current):
                raise ValueError('地面已手调，请在副本上试装修')
            floors.append((o, floor_mesh(o, choices)))
        elif 'home_folded' in o:
            meshes = [o.get('home_folded'), o.get('home_unfolded')]
        for mesh in meshes:
            if not mesh or not mesh.is_editable:
                raise ValueError('缺少可编辑的材质网格')
            for index, zone in json.loads(mesh.get('home_zones', '{}')).items():
                prefix = 'home_finish_'+index+'_'
                old = mesh.get(prefix+current.get(zone, ''))
                new = mesh.get(prefix+choices.get(zone, ''))
                i = int(index)
                if (not old or not new or i >= len(mesh.materials) or mesh.materials[i] != old
                        or (o.data == mesh and o.material_slots[i].link != 'DATA')):
                    raise ValueError(o.name+' 的材质槽已手调或缺失，请先保留副本')
                if old != new:
                    slots.append((mesh, i, new))
    return slots, floors


def apply_finishes(scene, choices):
    slots, floors = finish_changes(scene, choices)
    for mesh, index, mat in slots:
        mesh.materials[index] = mat
    for obj, mesh in floors:
        if obj.data != mesh:
            obj.data = mesh
    if scene.get('home_finish_book'):
        scene['home_finishes'] = json.dumps(choices)


def snapshot(scene):
    items = editable(scene)
    if not items or len(items) != len({o["home_id"] for o in items}):
        raise ValueError("物品编号重复或场景为空，请先恢复原有的物品清单。")
    for o in items:
        kind = o["home_kind"]
        parent = o.parent
        if (o.constraints or o.animation_data or not o.is_editable or any(abs(k-1) > .00001 for k in o.scale)
                or o.rotation_mode != "XYZ" or abs(o.rotation_euler.y) > .00001
                or kind != "joint" and abs(o.rotation_euler.x) > .00001
                or parent and o.matrix_parent_inverse != Matrix.Identity(4)
                or kind == "furniture" and parent
                or kind == "prop" and parent and (o.get('home_floor_only') or not parent.get("home_surface"))
                or kind == "joint" and (not parent or parent.get("home_id") != o["home_mount"])):
            raise ValueError(f"{o.name} 有约束、动画或变换设置不兼容。请用可编辑副本试摆。")
        if kind == 'joint':
            actual = [v*1000 for v in o.location] + [degrees(o.rotation_euler.z),degrees(o.rotation_euler.x)]
            if any(abs(a-b) > .01 for a,b in zip(actual, joint_pose(o, open_amount(o)))):
                raise ValueError(f"{o.name} 已偏离开合轨道")
    return {
        "version": 2 if any(o["home_kind"] != "furniture" for o in items) else 1,
        "units": "mm", "scene": scene["geometry_sha256"][:16],
        **({"finishes": finish_state(scene)} if finish_state(scene) else {}),
        "groups": [pose_row(o) for o in items]
    }


def set_pose(o, pose):
    o.location = tuple(v * .001 for v in pose[:3])
    o.rotation_euler.z = radians(pose[3])
    if len(pose) == 5:
        o.rotation_euler.x = radians(pose[4])


def refit(vals, footprint, surface):
    """Keep in-bounds offsets. Allow a small inset when bringing overhangs back."""
    x0, y0, x1, y1 = footprint
    w, d, height = surface
    angle = radians(vals[3])
    c, s = cos(angle), sin(angle)
    xs, ys = zip(*[(x*c-y*s, x*s+y*c) for x in (x0,x1) for y in (y0,y1)])
    for i, (span, edge) in enumerate(((xs,w), (ys,d))):
        lo, hi = -edge/2-min(span), edge/2-max(span)
        if lo > hi+1e-6:
            raise ValueError("物品超出新版台面，请在原方案中先解除跟随")
        inset = min(6, (hi-lo)/2)
        if vals[i] < lo:
            vals[i] = lo+inset
        elif vals[i] > hi:
            vals[i] = hi-inset
    vals[2] = height


def load_layout(scene, layout):
    """Validate all poses and one-level links before changing the scene."""
    current = snapshot(scene)
    if not isinstance(layout, dict) or layout.get("units") != "mm":
        raise ValueError("布局单位无效")
    items = {o["home_id"]: o for o in editable(scene)}
    rows = layout.get("groups")
    if not isinstance(rows, list):
        raise ValueError("物品清单不完整")
    changed = next((r["parents"] for r in json.loads(scene.get("home_surface_revisions", "[]"))
                    if r["scene"] == layout.get("scene") and r["scene"] != current["scene"]), [])
    if layout.get("version") == 1 and layout.get("scene") in json.loads(scene.get("home_previous","[]")):
        rows = rows + [pose_row(o, True) for o in items.values() if o["home_kind"] != "furniture"]
    elif (layout.get("version") != current["version"] or
          not changed and layout.get("scene") not in [current['scene'], *json.loads(scene.get("home_compatible", "[]"))]):
        raise ValueError("布局版本或场景不符，请使用匹配的布局。")
    # Extend only an explicitly listed version 2 snapshot. Older version 1
    # files already received all non-furniture items in the branch above.
    additions = json.loads(scene.get('home_additions', '{}'))
    if (layout['version'] == 2 and layout.get('scene') != current['scene']
            and layout.get('scene') in additions.get('scenes', [])):
        rows = rows + [pose_row(items[key], True) for key in additions['ids']]
    if len(rows) != len(items):
        raise ValueError("物品清单不完整")
    poses = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("布局条目无效")
        key = row.get("id")
        if not isinstance(key, str) or key in poses or key not in items:
            raise ValueError("物品编号不符")
        o = items[key]
        mount = None
        if o["home_kind"] == "joint":
            value = row.get("open")
            if type(value) not in (int,float) or not 0 <= value <= 1:
                raise ValueError("开合范围无效")
            vals = joint_pose(o, value)
        else:
            pos = row.get("pos")
            if not isinstance(pos, list) or len(pos) != 3:
                raise ValueError("位置格式错误")
            vals = [*pos, row.get("yaw")]
            if any(type(v) not in (int, float) or abs(v) >= 1e6 or not isfinite(v) for v in vals):
                raise ValueError("位置或角度无效")
            if o["home_kind"] == "prop" and row.get("parent", False) is not None:
                target = row.get("parent")
                mount = items.get(target) if isinstance(target, str) else None
                if not mount or not mount.get("home_surface") or o.get("home_floor_only"):
                    raise ValueError("物品关联无效")
                if target in changed:
                    refit(vals, o["home_footprint"], mount["home_surface"])
        poses[key] = (vals, mount)
    apply_finishes(scene, layout.get('finishes', {}))
    for key, (vals, mount) in poses.items():
        obj = items[key]
        if obj["home_kind"] == "prop":
            obj.parent = mount
            obj.matrix_parent_inverse.identity()
        set_pose(obj, vals)
    return bool(changed)


def shared_path(scene):
    key = scene["geometry_sha256"][:16]
    if len(key) != 16 or any(c not in "0123456789abcdef" for c in key):
        raise ValueError("场景标识无效")
    return Path.home() / ".blender-modeling" / key / "latest.json"


def unchanged(scene, current):
    """Only follow a save on top of the as-built layout or our last applied pose."""
    if scene.get("home_received"):
        return json.loads(scene["home_received"]) == current
    if current.get('finishes'):
        return False
    for o, row in zip(editable(scene), current["groups"]):
        base = pose_row(o, True)
        if row.get("parent") != base.get("parent") or row.get("open", 0) != 0:
            return False
        if "pos" in row and any(abs(a-b) >= .01 for a,b in zip(row["pos"]+[row["yaw"]], base["pos"]+[base["yaw"]])):
            return False
    return True


def receive(scene, path, manual=False):
    if path.stat().st_size > 262144:
        raise ValueError("共享布局过大")
    doc = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(doc, dict) or not isinstance(doc.get("revision"), str)
            or not doc["revision"] or not isinstance(doc.get("name"), str)):
        raise ValueError("共享文件格式异常")
    if doc.get("scene") != scene["geometry_sha256"][:16]:
        raise ValueError("共享文件属于其他版本，请手动导入旧方案")
    if not manual and scene.get("home_revision") == doc["revision"]:
        return "已接收 · " + doc["name"]
    before = snapshot(scene)
    if not manual and not unchanged(scene, before):
        return "已保留手调 · 有新方案待接收"
    load_layout(scene, doc)
    after = snapshot(scene)
    if before != after:
        scene["home_backup"] = json.dumps(before)
    scene["home_received"] = json.dumps(after)
    scene["home_revision"] = doc["revision"]
    scene["home_layout_name"] = doc["name"]
    return "已接收 · " + doc["name"]


# The timer only checks file metadata. No network, no .blend writes, no
# geometry rebuilds. Newer saves survive a closed app or a paused receiver.
_seen = None
_message = ""


def poll_shared():
    global _seen, _message
    try:
        ctx = bpy.context
        scene = ctx.scene
        if not scene or not scene.get("home_receive") or "geometry_sha256" not in scene:
            _seen = None
            _message = ""
            return 2
        if (ctx.mode != 'OBJECT' or bpy.app.is_job_running('RENDER')
                or ctx.screen and ctx.screen.is_animation_playing
                or ctx.window and getattr(ctx.window, "modal_operators", ())):
            return 2
        path = shared_path(scene)
        stat = path.stat()
        token = (scene.as_pointer(), path, stat.st_ino, stat.st_mtime_ns, stat.st_size)
        if token == _seen:
            return 2
        _seen = token
        message = receive(scene, path)
    except FileNotFoundError:
        _seen = None
        message = "等待网页保存"
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, AttributeError, OverflowError) as exc:
        message = "接收失败 · " + str(exc)
    if _message != message:
        _message = message
        for win in bpy.context.window_manager.windows:
            for area in win.screen.areas:
                if area.type == 'VIEW_3D':
                    area.tag_redraw()
    return 2


@bpy.app.handlers.persistent
def reset_receiver(_):
    global _seen, _message
    _seen = None
    _message = ""


class HOME_OT_sync(bpy.types.Operator):
    bl_idname = "home.sync"
    bl_label = "共享布局"
    bl_options = {'UNDO'}
    action: StringProperty()

    def execute(self, context):
        global _message, _seen
        scene = context.scene
        try:
            if self.action == "toggle":
                scene["home_receive"] = not scene.get("home_receive", False)
                reset_receiver(None)
            elif self.action == "previous":
                current = snapshot(scene)
                load_layout(scene, json.loads(scene["home_backup"]))
                scene["home_backup"] = json.dumps(current)
                _message = "已切换到上一次布局"
            elif self.action == "read":
                _message = receive(scene, shared_path(scene), manual=True)
            else:
                return {'CANCELLED'}
        except FileNotFoundError:
            self.report({'WARNING'}, "还没有共享布局。请从本机网页保存一次方案。")
            return {'CANCELLED'}
        except (OSError, ValueError, KeyError, TypeError, RuntimeError, OverflowError) as exc:
            self.report({'ERROR'}, str(exc))
            return {'CANCELLED'}
        return {'FINISHED'}


class HOME_OT_import(bpy.types.Operator, ImportHelper):
    bl_idname = "home.import_layout"
    bl_label = "导入布局"
    bl_options = {'UNDO'}
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={'HIDDEN'})

    def execute(self, context):
        try:
            doc = json.loads(Path(self.filepath).read_text(encoding="utf-8-sig"))
            if load_layout(context.scene, doc):
                self.report({'INFO'}, "已按新版台面调整跟随物品，请检查摆放")
        except (OSError, ValueError, KeyError) as exc:
            self.report({'ERROR'}, str(exc))
            return {'CANCELLED'}
        return {'FINISHED'}


class HOME_OT_export(bpy.types.Operator, ExportHelper):
    bl_idname = "home.export_layout"
    bl_label = "导出布局"
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={'HIDDEN'})

    def execute(self, context):
        try:
            doc = snapshot(context.scene)
            Path(self.filepath).write_text(json.dumps(doc, indent=2, allow_nan=False), encoding="utf-8")
        except (OSError, ValueError, KeyError) as exc:
            self.report({'ERROR'}, str(exc))
            return {'CANCELLED'}
        return {'FINISHED'}


class HOME_OT_action(bpy.types.Operator):
    bl_idname = "home.action"
    bl_label = "调整布局"
    bl_options = {'UNDO'}
    action: StringProperty()

    def execute(self, context):
        cmd = self.action
        s = context.scene
        if cmd in ("wall", "ceiling"):
            objects = [o for o in s.objects if o.get("home_kind") == cmd or
                       cmd == 'wall' and o.get('home_kind') == 'joint' and o.parent and o.parent.get('home_kind') == 'wall']
            hide = any(not o.hide_get() for o in objects)
            for o in objects:
                o.hide_set(hide)
        elif cmd.startswith("cam"):
            camera = next((o for o in s.objects if o.type == 'CAMERA' and o.name.startswith(cmd[3:])), None)
            if camera is None:
                return {'CANCELLED'}
            render = s.render
            if cmd == "camPlan" and "home_frame" not in s:
                s["home_frame"] = [render.resolution_x, render.resolution_y]
                s["home_exposure"] = s.view_settings.exposure
                s.view_settings.exposure -= .55
                render.resolution_x, render.resolution_y = 1200, 1500
            elif cmd != "camPlan" and "home_frame" in s:
                render.resolution_x, render.resolution_y = s["home_frame"]
                s.view_settings.exposure = s["home_exposure"]
                del s["home_exposure"], s["home_frame"]
            s.camera = camera
            if context.space_data and context.space_data.type == 'VIEW_3D':
                context.space_data.region_3d.view_perspective = 'CAMERA'
        elif cmd == "above":
            bpy.ops.view3d.view_axis(type='TOP', align_active=False)
            context.space_data.region_3d.view_perspective = 'ORTHO'
        elif cmd == 'reset':
            try:
                load_layout(s, {**snapshot(s), "groups": [pose_row(o, True) for o in editable(s)]})
            except (ValueError, KeyError) as exc:
                self.report({'ERROR'}, str(exc))
                return {'CANCELLED'}
        else:
            o = context.active_object
            if not o or o.get("home_kind") != "furniture":
                return {'CANCELLED'}
            if cmd == "origin":
                set_pose(o, o["home_base"])
            elif cmd in ("left", "right"):
                o.rotation_euler.z += radians(90 if cmd == 'left' else -90)
        return {'FINISHED'}


def update_eye(scene, context):
    for obj in scene.objects:
        if obj.get('home_eye') and obj.parent:
            obj.location.z = scene.home_eye_cm * .01 - obj.parent.location.z


def update_study(scene, context):
    base = scene.get('home_study_depth')
    if not base:
        return
    depth = scene.home_depth_cm * 10
    for obj in scene.objects:
        role = obj.get('home_study')
        if not role:
            continue
        obj.hide_viewport = obj.hide_render = not scene.home_balcony
        if role == 'span':
            obj.scale.y = depth / base
        elif role == 'edge':
            obj.location.y = (obj['home_base'][1] - depth + base) * .001


def aim_sun(obj, sun, altitude):
    az, alt = radians(sun['yaw']), radians(altitude)
    rays = Vector((-sin(az)*cos(alt), -cos(az)*cos(alt), -sin(alt)))
    obj.rotation_euler = rays.to_track_quat('-Z', 'Y').to_euler()


def update_altitude(scene, context):
    modes = json.loads(scene.get('home_light_presets', '{}'))
    sun = modes.get(scene.get('home_light'), {}).get('sun')
    if sun:
        for obj in scene.objects:
            if obj.type == 'LIGHT' and obj.data.get('home_sun'):
                aim_sun(obj, sun, scene.home_altitude)


def update_diffusion(scene, context):
    key = scene.get('home_light')
    if key and 'home_sun_angles' in scene:
        set_lighting(scene, key)


def set_lighting(scene, key):
    modes = json.loads(scene["home_light_presets"])
    preset = modes[key]
    angles = scene.get('home_sun_angles')
    soft = scene.get('home_diffusion', 0)/100 if angles and preset.get('sun') else 0
    def rgb(color):
        raw = bytes.fromhex(color[1:])
        return tuple(((v/255+.055)/1.055)**2.4 if v > 10 else v/255/12.92 for v in raw)
    for obj in scene.objects:
        if obj.type != 'LIGHT':
            continue
        if obj.data.get('home_sun'):
            sun = preset.get('sun')
            obj.data.energy = sun['energy']*(1-soft) if sun else 0
            if angles:
                obj.data.angle = radians(angles[0]+soft*(angles[1]-angles[0]))
            if sun:
                aim_sun(obj, sun, scene.get('home_altitude', sun['altitude']))
                obj.data.color = rgb(sun['color'])
            continue
        if 'home_emitter' not in obj.data:
            continue
        source = obj.data['home_emitter']
        if source == 'window':
            # In Cycles the daylight softbox must not appear in window glass.
            obj.visible_glossy = obj.visible_transmission = bool(preset['emission'])
        watts = preset['watts'][source]
        if soft and source == 'window':
            watts += soft*(modes['day']['watts'][source]-watts)
        obj.data.energy = watts
        obj.data.color = rgb(preset['sky' if source == 'window' else 'lamp'])
    background = scene.world.node_tree.nodes.get('Background')
    if background:
        background.inputs[0].default_value = (*rgb(preset['sky']), 1)
        background.inputs[1].default_value = preset['world']
    sky = scene.world.node_tree.nodes.get('Window sky')
    if sky:
        sky.inputs[1].default_value = .019 if preset['emission'] else 2.1
    for obj in scene.objects:
        if obj.get('home_kind') != 'ceiling':
            continue
        for mat in obj.data.materials:
            if mat and mat.name.startswith('light ') and mat.use_nodes:
                shader = mat.node_tree.nodes.get('Principled BSDF')
                if shader:
                    shader.inputs['Emission Strength'].default_value = preset['emission']
                    shader.inputs['Emission Color'].default_value = (*rgb(preset['lamp']), 1)
    scene['home_light'] = key


class HOME_OT_light(bpy.types.Operator):
    bl_idname = 'home.light'
    bl_label = '切换照明'
    bl_options = {'UNDO'}
    preset: StringProperty()

    def execute(self, context):
        set_lighting(context.scene, self.preset)
        return {'FINISHED'}


class HOME_OT_detail(bpy.types.Operator):
    bl_idname = "home.detail"
    bl_label = "物品取放与开合"
    bl_options = {'UNDO'}
    action: StringProperty()
    target: StringProperty()

    def execute(self, context):
        o = context.active_object
        if not o or o.get('home_kind') not in ('prop', 'joint'):
            return {'CANCELLED'}
        if o['home_kind'] == 'joint':
            if self.action not in ('0','0.25','0.5','0.75','1'):
                return {'CANCELLED'}
            set_pose(o, joint_pose(o, float(self.action)))
        elif self.action == 'restore':
            o.parent = next((p for p in furniture(context.scene) if p['home_id'] == o.get('home_mount')), None)
            o.matrix_parent_inverse.identity()
            set_pose(o, o['home_base'])
        elif self.action == 'detach':
            world = o.matrix_world.copy()
            o.parent = None
            o.matrix_parent_inverse.identity()
            o.matrix_world = world
        elif self.action == 'link' and not o.get('home_floor_only'):
            owner = next((p for p in furniture(context.scene) if p['home_id'] == self.target), None)
            if not owner or not owner.get('home_surface'):
                return {'CANCELLED'}
            local = owner.matrix_world.inverted() @ o.matrix_world
            w,d,h = owner['home_surface']
            # Keep the horizontal position and angle on the chosen surface.
            radius = owner.get('home_corner_mm', 0)
            def outside(point):
                dx = max(0, abs(point.x)*1000 - w/2 + radius)
                dy = max(0, abs(point.y)*1000 - d/2 + radius)
                return dx*dx + dy*dy > (radius + .01)**2
            if any(outside(local @ Vector(v)) for v in o.bound_box):
                self.report({'WARNING'}, "请先在俯视图中把物品移到目标台面范围内")
                return {'CANCELLED'}
            local.translation.z = h*.001
            o.parent = owner
            o.matrix_parent_inverse.identity()
            o.matrix_basis = local
        else:
            return {'CANCELLED'}
        return {'FINISHED'}


def wall_offset(obj, axis, line):
    """Distance to an extended reference plane using the closed body only."""
    _, at, sign = line
    points = (json.loads(obj['home_outline']) if obj.get('home_outline') else
              [(v[0]*1000, v[1]*1000) for v in obj.bound_box])
    a = obj.rotation_euler.z
    u, v = (cos(a), -sin(a)) if axis == 0 else (sin(a), cos(a))
    origin = obj.location[axis] * 1000
    return min(sign * (origin + x*u + y*v - at) for x,y in points)


def arrangeable(o):
    return not o.parent and (o.get('home_kind') == 'furniture' or
                             o.get('home_kind') == 'prop' and abs(o.location.z) < .00001)


def batch_move(objects, pivot, x, y, angle):
    """Translate in mm, rotating the group around the active object's origin."""
    u, v = pivot.location[:2]
    a = radians(angle)
    c, s = cos(a), sin(a)
    for obj in objects:
        dx, dy = obj.location.x-u, obj.location.y-v
        obj.location.x = u + .001*x + c*dx - s*dy
        obj.location.y = v + .001*y + s*dx + c*dy
        obj.rotation_euler.z += a


@lru_cache(maxsize=16)
def wall_choices(raw):
    # Keep dynamic enum strings alive for the Blender UI.
    return [(str(axis)+'_'+str(i), 'XY'[axis]+' · '+line[0], '')
            for axis, lines in enumerate(json.loads(raw)) for i, line in enumerate(lines)]


def reference_planes(self, context):
    if context is None:
        return []
    return wall_choices(context.scene.get('home_axes', '[]'))


class HOME_OT_arrange(bpy.types.Operator):
    bl_idname = 'home.arrange'
    bl_label = '组合摆放'
    bl_options = {'UNDO'}
    mode: bpy.props.EnumProperty(items=[('MOVE','组合移动',''), ('WALL','沿墙摆正',''), ('GAP','家具留缝','')])
    x: bpy.props.FloatProperty(name='X 移动 (mm)', min=-100000, max=100000)
    y: bpy.props.FloatProperty(name='Y 移动 (mm)', min=-100000, max=100000)
    angle: bpy.props.FloatProperty(name='旋转 (°)', min=-36000, max=36000)
    gap: bpy.props.FloatProperty(name='间距 (mm)', min=0, max=100000)
    wall: bpy.props.EnumProperty(name='参考墙', items=reference_planes)
    side: bpy.props.EnumProperty(name='位于参照物', items=[
        ('R','右侧 +X',''), ('L','左侧 −X',''), ('U','上方 +Y',''), ('D','下方 −Y','')])

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self, width=354)

    def draw(self, context):
        layout = self.layout
        active = context.active_object
        if self.mode == 'MOVE':
            layout.label(text='绕活动物体旋转 · '+active.name)
            for k in ('x', 'y', 'angle'):
                layout.prop(self, k)
        else:
            if self.mode == 'GAP':
                layout.label(text='固定最后选中的参照 · '+active.name)
                layout.prop(self, 'side')
            else:
                layout.label(text='摆正活动物体，组合一起转动')
                layout.prop(self, 'wall')
            layout.prop(self, 'gap')
            layout.label(text='按关闭外沿投影定位，应用后请检查重叠')

    def execute(self, context):
        pivot = context.active_object
        roots = [o for o in context.selected_objects if arrangeable(o)]
        if not pivot or pivot not in roots or context.mode != 'OBJECT':
            self.report({'WARNING'}, '请选择家具或独立落地物品')
            return {'CANCELLED'}
        try:
            snapshot(context.scene)
            if self.mode == 'MOVE':
                batch_move(roots, pivot, self.x, self.y, self.angle)
                return {'FINISHED'}
            if self.mode == 'GAP':
                roots.remove(pivot)
                if not roots:
                    self.report({'WARNING'}, '先选要移动的物品，再按 Shift 加选参照家具')
                    return {'CANCELLED'}
                axis = int(self.side in ('U','D'))
                sign = 1 if self.side in ('R','U') else -1
                at = -sign * wall_offset(pivot, axis, ('', 0, -sign))
                line = ('', at, sign)
            else:
                axis, ref = map(int, self.wall.split('_'))
                line = json.loads(context.scene['home_axes'])[axis][ref]
                angle = degrees(pivot.rotation_euler.z)
                batch_move(roots, pivot, 0, 0, 90*floor(angle/90+.5)-angle)
            delta = self.gap - min(wall_offset(obj, axis, line) for obj in roots)
            for obj in roots:
                obj.location[axis] += line[2]*delta*.001
        except (ValueError, KeyError, IndexError) as error:
            self.report({'ERROR'}, str(error))
            return {'CANCELLED'}
        return {'FINISHED'}


class HOME_OT_offset(bpy.types.Operator):
    bl_idname = 'home.offset'
    bl_label = '按墙距定位'
    bl_options = {'REGISTER', 'UNDO'}
    axis: bpy.props.IntProperty(min=0, max=1, options={'HIDDEN'})
    ref: bpy.props.IntProperty(min=0, options={'HIDDEN'})
    distance: bpy.props.FloatProperty(name='距离 (mm)', min=0, max=100000, precision=2)

    def invoke(self, context, event):
        obj = context.active_object
        line = json.loads(context.scene['home_axes'])[self.axis][self.ref]
        self.distance = max(0, wall_offset(obj, self.axis, line))
        return context.window_manager.invoke_props_dialog(self)

    def draw(self, context):
        line = json.loads(context.scene['home_axes'])[self.axis][self.ref]
        self.layout.label(text=line[0] + ' 到家具关闭时外沿')
        self.layout.prop(self, 'distance')
        self.layout.label(text='沿墙面延长线估算，应用后请检查重叠')

    def execute(self, context):
        obj = context.active_object
        if not obj or not obj.get('home_outline') or obj.get('home_kind') != 'furniture':
            return {'CANCELLED'}
        try:
            snapshot(context.scene)
            line = json.loads(context.scene['home_axes'])[self.axis][self.ref]
            delta = self.distance - wall_offset(obj, self.axis, line)
        except (KeyError, ValueError, IndexError) as error:
            self.report({'ERROR'}, str(error))
            return {'CANCELLED'}
        obj.location[self.axis] += line[2] * delta * .001
        return {'FINISHED'}


def convertible(scene):
    return next((o for o in furniture(scene) if o.get('home_unfolded') and o.get('home_folded')), None)


class HOME_OT_bed(bpy.types.Operator):
    bl_idname = 'home.bed'
    bl_label = '切换沙发床预览'
    bl_options = {'UNDO'}

    def execute(self, context):
        sofa = convertible(context.scene)
        if not sofa or context.mode != 'OBJECT':
            return {'CANCELLED'}
        if sofa.data not in (sofa['home_folded'], sofa['home_unfolded']):
            self.report({'WARNING'}, '家具网格已更换，请保留手调版本')
            return {'CANCELLED'}
        sofa.data = sofa['home_folded'] if sofa.data == sofa['home_unfolded'] else sofa['home_unfolded']
        return {'FINISHED'}


class HOME_OT_finish(bpy.types.Operator):
    bl_idname = 'home.finish'
    bl_label = '试换材质'
    bl_options = {'UNDO'}
    key: StringProperty()

    def execute(self, context):
        scene = context.scene
        try:
            presets = json.loads(scene['home_finish_book'])['presets']
            before = finish_state(scene)
            if self.key == 'previous':
                choices = json.loads(scene['home_before_finish'])
            elif self.key == 'original':
                choices = {}
            else:
                choices = presets[self.key]['finishes']
            apply_finishes(scene, choices)
            if choices != before:
                scene['home_before_finish'] = json.dumps(before)
        except (ValueError, KeyError, RuntimeError, TypeError) as error:
            self.report({'ERROR'}, str(error))
            return {'CANCELLED'}
        return {'FINISHED'}


class HOME_PT_layout(bpy.types.Panel):
    bl_idname = "HOME_PT_layout"
    bl_label = "住宅布局"
    bl_category = "我的家"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'

    @classmethod
    def poll(cls, context):
        return "geometry_sha256" in context.scene and context.mode == "OBJECT"

    def draw(self, context):
        layout = self.layout
        scene = context.scene
        follow = bool(scene.get("home_receive"))
        shared = layout.box()
        shared.label(text="Three.js · 保存时同步", icon='FILE_REFRESH')
        shared.label(text=(_message or "检查共享布局…") if follow else "接收已暂停")
        row = shared.row(align=True)
        row.operator("home.sync", text="暂停接收" if follow else "自动接收").action = "toggle"
        row.operator("home.sync", text="应用最新版").action = "read"
        if scene.get("home_backup"):
            shared.operator("home.sync", text="切换前后布局", icon='ARROW_LEFTRIGHT').action = 'previous'
        if scene.get('home_finish_book'):
            book = json.loads(scene['home_finish_book'])
            current = finish_state(scene)
            box = layout.box()
            box.label(text='试装修 · 仅切换材质', icon='MATERIAL')
            row = box.row(align=True)
            for key, preset in book['presets'].items():
                row.operator('home.finish', text=preset['name'], depress=current == preset['finishes']).key=key
            row = box.row(align=True)
            row.operator('home.finish', text='原貌材质', depress=not current).key='original'
            if 'home_before_finish' in scene:
                row.operator('home.finish', text='切换前后材质').key='previous'
            for zone, key in current.items():
                spec = book['zones'][zone]
                box.label(text=spec['name']+' · '+spec['choices'][key]['name'])
        sofa = convertible(scene)
        if sofa:
            opened = sofa.data == sofa['home_unfolded']
            layout.operator('home.bed', text='收起沙发床' if opened else '展开沙发床', depress=opened)
            if opened:
                layout.label(text='仅预览，通道与重叠请在网页检查')
        active = context.active_object
        if active and arrangeable(active) and active.select_get():
            count = sum(arrangeable(o) for o in context.selected_objects)
            batch = layout.box()
            batch.label(text=f'组合摆放 · {count} 件')
            row = batch.row(align=True)
            row.operator('home.arrange', text='移动旋转').mode = 'MOVE'
            if scene.get('home_axes','[]') != '[]':
                row.operator('home.arrange', text='沿墙摆正').mode = 'WALL'
            if count > 1:
                row.operator('home.arrange', text='家具留缝').mode = 'GAP'
                batch.label(text='留缝时固定最后选中的物体')
        if active and active.get('home_kind') == 'joint':
            layout.label(text='开启路径可在网页「开合检查」查看')
        if scene.camera and scene.camera.get('home_eye'):
            layout.label(text="跟随座位 · " + scene.camera.parent.name)
            layout.prop(scene, "home_eye_cm", text="坐姿眼高 (cm)", slider=True)
        if scene.get('home_study_depth'):
            box = layout.box()
            box.prop(scene, "home_balcony", text="模拟阳台遮阳 · 未实测")
            if scene.home_balcony:
                box.prop(scene, "home_depth_cm", text="假设进深 (cm)", slider=True)
                box.label(text="仅比较光影，未计入布局")
        if scene.get("home_plan_camera"):
            layout.operator("home.action", text="布局俯拍 · 可渲染", icon='CAMERA_DATA').action = "camPlan"
        for cmds in ((("above","俯视"),("cam01","室内"),("cam02","坐姿")),
                     (("wall","墙面显隐"),("ceiling","顶面显隐"))):
            row = layout.row(align=True)
            for key,title in cmds:
                row.operator("home.action", text=title).action = key
        if scene.get('home_light_presets'):
            row = layout.row(align=True)
            modes = json.loads(scene['home_light_presets'])
            for i, (name, preset) in enumerate(modes.items()):
                if i and i % 3 == 0:
                    row = layout.row(align=True)
                row.operator("home.light", text=preset['name'], depress=scene['home_light']==name).preset = name
            sun = modes[scene['home_light']].get('sun')
            if sun:
                layout.label(text=f"光源方位 {sun['azimuth']:g}° · 示意")
                layout.prop(scene, 'home_altitude', text="高度角 (°)", slider=True)
                if 'home_sun_angles' in scene:
                    layout.prop(scene, 'home_diffusion', text="柔光比例 (%)", slider=True)
            if scene.get('home_window_azimuth') is not None:
                extra = sorted((o for o in scene.objects if o.type == 'CAMERA'
                                and o.name[2:5] == ' · ' and o.name[:2].isdigit() and int(o.name[:2]) >= 8),
                               key=lambda o: o.name)
                for camera in extra:
                    layout.operator("home.action", text=camera.data.name, icon='CAMERA_DATA').action = 'cam'+camera.name[:2]
            layout.label(text="渲染预览或 F12 查看光照")
        if scene.get('home_checks') and scene['home_checks'] != '[]':
            box = layout.box()
            box.prop(scene, 'home_show_checks', text="原貌复尺 · 毫米", toggle=True)
            if scene.home_show_checks:
                for item in json.loads(scene['home_checks']):
                    size = sum((a-b)**2 for a,b in zip(item['start'], item['end']))**.5
                    box.label(text=f"{item['title']}  {size:g} · {item['source']}")
        if scene.get('home_details'):
            row = layout.row(align=True)
            for key,title in (("cam05","茶几"),("cam06","电视柜"),("cam07","玄关")):
                row.operator("home.action",text=title).action = key
        box = layout.box()
        o = context.active_object
        if o and o.get('home_kind') == 'furniture':
            for cam in scene.objects:
                if cam.get('home_detail') and cam.parent == o:
                    box.operator('home.action', text='特写 · '+cam.data.name,
                                 icon='CAMERA_DATA').action = 'cam'+cam.name[:2]
        if o and o.get('home_kind') == 'joint':
            box.label(text=o.name)
            box.label(text=o['依据'])
            try:
                box.label(text=f'当前开启 {open_amount(o)*100:.0f}%')
            except ValueError:
                box.label(text='超出开合范围，请选择下方开度', icon='ERROR')
            row = box.row(align=True)
            for k in ('0','0.25','0.5','0.75','1'):
                row.operator('home.detail',text=f'{int(float(k)*100)}%').action = k
        elif o and o.get('home_kind') == 'prop':
            box.label(text=o.name)
            box.label(text='跟随 · '+o.parent.name if o.parent else '独立物品')
            if o.parent:
                box.operator("home.detail",text="原地解除跟随").action='detach'
            elif not o.get('home_floor_only'):
                box.label(text='俯视移到台面上方，再选台面')
                for owner in furniture(scene):
                    if owner.get('home_surface'):
                        btn = box.operator("home.detail",text='放到 '+owner.name)
                        btn.action='link'
                        btn.target=owner['home_id']
            box.operator("home.detail",text="放回原处").action='restore'
        elif o and o.get("home_kind") == "furniture":
            box.label(text=o.name)
            box.label(text=" × ".join(str(round(i*1000)) for i in o.dimensions)+" mm")
            x, y, z, angle = o["home_base"]
            dx, dy = round(o.location.x*1000-x), round(o.location.y*1000-y)
            turn = (degrees(o.rotation_euler.z)-angle+180)%360-180
            box.label(text=f"比原位  X {dx:+}   Y {dy:+} mm   {turn:+.1f}°")
            box.prop(o, "location", index=0, text="X")
            box.prop(o, "location", index=1, text="Y")
            box.prop(o, "rotation_euler", index=2, text="旋转")
            row = box.row(align=True)
            for key,title in (("left","左转"),("right","右转"),("origin","归位")):
                row.operator("home.action", text=title).action = key
            if o.get("home_outline") and scene.get('home_axes'):
                box.prop(scene, 'home_show_offsets', text='按墙距定位 · 毫米', toggle=True)
                if scene.home_show_offsets:
                    for axis, lines in enumerate(json.loads(scene['home_axes'])):
                        for ref, line in enumerate(lines):
                            distance = wall_offset(o, axis, line)
                            text = f"{'XY'[axis]} · {line[0]}  {distance:.1f}"
                            btn = box.operator('home.offset', text=text)
                            btn.axis, btn.ref = axis, ref
        else:
            box.label(text="点选家具、物品或门窗抽屉")
        row = layout.row(align=True)
        row.operator("home.import_layout")
        row.operator("home.export_layout")
        layout.operator("home.action", text="恢复原始布局").action = 'reset'


classes = (HOME_OT_finish, HOME_OT_arrange, HOME_OT_bed, HOME_OT_offset, HOME_OT_light, HOME_OT_detail, HOME_OT_sync, HOME_OT_action, HOME_OT_import, HOME_OT_export, HOME_PT_layout)


def register():
    bpy.types.Scene.home_show_offsets = bpy.props.BoolProperty(default=False)
    bpy.types.Scene.home_eye_cm = bpy.props.IntProperty(default=113, min=80, max=155, update=update_eye)
    bpy.types.Scene.home_balcony = bpy.props.BoolProperty(default=False, update=update_study)
    bpy.types.Scene.home_depth_cm = bpy.props.IntProperty(default=120, min=60, max=240, update=update_study)
    bpy.types.Scene.home_diffusion = bpy.props.IntProperty(default=0, min=0, max=100, update=update_diffusion)
    bpy.types.Scene.home_altitude = bpy.props.IntProperty(default=32, min=10, max=70, update=update_altitude)
    bpy.types.Scene.home_show_checks = bpy.props.BoolProperty(default=False)
    for cls in classes:
        bpy.utils.register_class(cls)
    reset_receiver(None)
    bpy.app.handlers.load_post.append(reset_receiver)
    if not bpy.app.background:
        bpy.app.timers.register(poll_shared, first_interval=0.5, persistent=True)


def unregister():
    del bpy.types.Scene.home_show_offsets
    del bpy.types.Scene.home_eye_cm
    del bpy.types.Scene.home_balcony
    del bpy.types.Scene.home_depth_cm
    del bpy.types.Scene.home_diffusion
    del bpy.types.Scene.home_altitude
    del bpy.types.Scene.home_show_checks
    if bpy.app.timers.is_registered(poll_shared):
        bpy.app.timers.unregister(poll_shared)
    bpy.app.handlers.load_post.remove(reset_receiver)
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
