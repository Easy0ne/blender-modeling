"""Optional Blender sidebar for a shared room scene. Read saved layouts for opted-in scenes."""
bl_info = {
    "name": "我的家 · 布局工具",
    "author": "blender-modeling",
    "version": (0, 3, 0),
    "blender": (4, 3, 0),
    "location": "3D View > Sidebar > 我的家",
    "category": "3D View",
}

import json
from math import degrees, isfinite, radians
from pathlib import Path

import bpy
from bpy.props import StringProperty
from bpy_extras.io_utils import ExportHelper, ImportHelper


def furniture(scene):
    return [o for o in scene.objects if o.get("home_kind") == "furniture"]


def snapshot(scene):
    items = furniture(scene)
    if not items or len(items) != len({o["home_id"] for o in items}):
        raise ValueError("家具编号重复或场景为空。请先恢复原有的家具清单。")
    for o in items:
        if (o.parent or o.constraints or o.animation_data or not o.is_editable or any(abs(k - 1) > .00001 for k in o.scale)
                or o.rotation_mode != "XYZ" or abs(o.rotation_euler.x) > .00001
                or abs(o.rotation_euler.y) > .00001):
            raise ValueError(f"{o.name} 有约束、动画或变换设置不兼容。请用可编辑副本试摆。")
    return {
        "version": 1, "units": "mm", "scene": scene["geometry_sha256"][:16],
        "groups": [{"id": o["home_id"],
                    "pos": [round(v * 1000, 3) for v in o.location],
                    "yaw": round(degrees(o.rotation_euler.z), 5)} for o in items]
    }


def set_pose(o, pose):
    o.location = tuple(v * .001 for v in pose[:3])
    o.rotation_euler.z = radians(pose[3])


def load_layout(scene, layout):
    """Validate the entire document before moving any object."""
    current = snapshot(scene)
    if not isinstance(layout, dict) or any(layout.get(k) != current[k] for k in ("version", "units", "scene")):
        raise ValueError("布局的版本、单位或场景指纹不符，请使用同一版导出的布局。")
    items = {o["home_id"]: o for o in furniture(scene)}
    rows = layout.get("groups")
    if not isinstance(rows, list) or len(rows) != len(items):
        raise ValueError("家具清单不完整")
    poses = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("布局条目无效")
        key, pos = row.get("id"), row.get("pos")
        if not isinstance(key, str) or key in poses or key not in items:
            raise ValueError("物品编号不符")
        if not isinstance(pos, list) or len(pos) != 3:
            raise ValueError("位置格式错误")
        vals = [*pos, row.get("yaw")]
        if any(type(v) not in (int, float) or abs(v) >= 1e6 or not isfinite(v) for v in vals):
            raise ValueError("位置或角度无效")
        poses[key] = vals
    for key, pose in poses.items():
        set_pose(items[key], pose)


def shared_path(scene):
    key = scene["geometry_sha256"][:16]
    if len(key) != 16 or any(c not in "0123456789abcdef" for c in key):
        raise ValueError("场景标识无效")
    return Path.home() / ".blender-modeling" / key / "latest.json"


def unchanged(scene, current):
    """Only follow a save on top of the as-built layout or our last applied pose."""
    if scene.get("home_received"):
        return json.loads(scene["home_received"]) == current
    base = {o["home_id"]: o["home_base"] for o in furniture(scene)}
    return all(abs(value - expected) < .01 for row in current["groups"]
               for value, expected in zip([*row["pos"], row["yaw"]], base[row["id"]]))


def receive(scene, path, manual=False):
    if path.stat().st_size > 262144:
        raise ValueError("共享布局过大")
    doc = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(doc, dict) or not isinstance(doc.get("revision"), str)
            or not doc["revision"] or not isinstance(doc.get("name"), str)):
        raise ValueError("共享文件格式异常")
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
            load_layout(context.scene, json.loads(Path(self.filepath).read_text(encoding="utf-8-sig")))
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
            objects = [o for o in s.objects if o.get("home_kind") == cmd]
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
            for o in furniture(s):
                set_pose(o, o['home_base'])
        else:
            o = context.active_object
            if not o or o.get("home_kind") != "furniture":
                return {'CANCELLED'}
            if cmd == "origin":
                set_pose(o, o["home_base"])
            elif cmd in ("left", "right"):
                o.rotation_euler.z += radians(90 if cmd == 'left' else -90)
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
        if scene.get("home_plan_camera"):
            layout.operator("home.action", text="布局俯拍 · 可渲染", icon='CAMERA_DATA').action = "camPlan"
        for cmds in ((("above","俯视"),("cam01","室内"),("cam02","坐姿")),
                     (("wall","墙面显隐"),("ceiling","顶面显隐"))):
            row = layout.row(align=True)
            for key,title in cmds:
                row.operator("home.action", text=title).action = key
        box = layout.box()
        o = context.active_object
        if o and o.get("home_kind") == "furniture":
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
        else:
            box.label(text="选中家具以调整位置")
        row = layout.row(align=True)
        row.operator("home.import_layout")
        row.operator("home.export_layout")
        layout.operator("home.action", text="恢复原始布局").action = 'reset'


classes = (HOME_OT_sync, HOME_OT_action, HOME_OT_import, HOME_OT_export, HOME_PT_layout)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)
    reset_receiver(None)
    bpy.app.handlers.load_post.append(reset_receiver)
    if not bpy.app.background:
        bpy.app.timers.register(poll_shared, first_interval=0.5, persistent=True)


def unregister():
    if bpy.app.timers.is_registered(poll_shared):
        bpy.app.timers.unregister(poll_shared)
    bpy.app.handlers.load_post.remove(reset_receiver)
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
