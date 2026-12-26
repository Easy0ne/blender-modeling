"""Optional Blender sidebar for a shared room scene. No background handlers."""
bl_info = {
    "name": "我的家 · 布局工具",
    "author": "blender-modeling",
    "version": (0, 1, 0),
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
        if (o.parent or any(abs(k - 1) > .00001 for k in o.scale)
                or o.rotation_mode != "XYZ" or abs(o.rotation_euler.x) > .00001
                or abs(o.rotation_euler.y) > .00001):
            raise ValueError(f"{o.name} 已经重新缩放、关联或倾斜。布局仅支持平移和竖轴旋转。")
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
            s.camera = camera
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


classes = (HOME_OT_action, HOME_OT_import, HOME_OT_export, HOME_PT_layout)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
