"""Build a standalone metric room from shared geometry. Run with Blender --background."""
import argparse
from functools import lru_cache
from math import radians, tan
import hashlib
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Euler, Vector

def args():
    parser = argparse.ArgumentParser()
    parser.add_argument("scene", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--scan", type=Path)
    parser.add_argument("--replace", action="store_true")
    opts = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    if opts.output.exists() and not opts.replace:
        parser.error("目标已存在。改用新文件名，或显式指定 --replace")
    return opts

def metres(point):
    return Vector(point) * .001

def linear(hexcode):
    def convert(x):
        return ((x+.055)/1.055)**2.4 if x > .04045 else x/12.92
    return tuple(convert(int(hexcode[i:i+2],16)/255) for i in (1,3,5)) + (1.,)

@lru_cache(None)
def surface(tag, color):
    mat=bpy.data.materials.new(f"{tag} {color}")
    mat.use_nodes=True
    nodes=mat.node_tree.nodes
    link=mat.node_tree.links.new
    bs=nodes.get('Principled BSDF')
    base=linear(color)
    mat.diffuse_color=base
    bs.inputs['Base Color'].default_value=base
    bs.inputs['Roughness'].default_value={'metal':.34,'tile':.25,'glass':.13,'fabric':.8,'wood':.47}.get(tag,.57)
    if tag=='metal':
        bs.inputs['Metallic'].default_value=.55
    if tag=='light':
        bs.inputs['Emission Color'].default_value=base
        bs.inputs['Emission Strength'].default_value=2.7
    if tag=='glass':
        bs.inputs['Metallic'].default_value=.55
        bs.inputs['Transmission Weight'].default_value=.33
        bs.inputs['IOR'].default_value=1.46
    if tag in ('fabric','wood','tile'):
        tc=nodes.new('ShaderNodeTexCoord')
        tc.location=(-1070,0)
        mapping=nodes.new('ShaderNodeVectorMath')
        mapping.location=(-865,0)
        mapping.operation='MULTIPLY'
        mapping.inputs[1].default_value={'wood':(3.5,.38,9),'fabric':(1,1,1),'tile':(1.7,1.2,1)}[tag]
        link(tc.outputs['Object'],mapping.inputs[0])
        noise=nodes.new('ShaderNodeTexNoise')
        noise.location=(-645,0)
        link(mapping.outputs[0],noise.inputs['Vector'])
        noise.inputs['Scale'].default_value={'fabric':395,'tile':3.9,'wood':6.3}[tag]
        noise.inputs['Detail'].default_value=5
        noise.inputs['Distortion'].default_value=.9 if tag=='tile' else .25
        ramp=nodes.new('ShaderNodeValToRGB')
        ramp.location=(-380,80)
        link(noise.outputs['Fac'],ramp.inputs[0])
        for el,pos,k in zip(ramp.color_ramp.elements,(.27,.73),(.73,1.23)):
            el.position=pos
            el.color=tuple(min(1,c*k) for c in base[:3])+(1,)
        if tag=='tile':
            ramp.color_ramp.elements.new(.677).color=(.96,.87,.76,1)
        link(ramp.outputs[0],bs.inputs['Base Color'])
        if tag!='tile':
            bump=nodes.new('ShaderNodeBump')
            bump.location=(-305,-230)
            bump.inputs['Strength'].default_value=.21
            bump.inputs['Distance'].default_value=.0007
            link(noise.outputs['Fac'],bump.inputs['Height'])
            link(bump.outputs[0],bs.inputs['Normal'])
        if tag=='fabric':
            # Layer a diagonal weave over noise in object space. Only the shading changes.
            weave=nodes.new('ShaderNodeTexWave')
            weave.location=(-840,-360)
            weave.bands_direction='DIAGONAL'
            weave.inputs['Scale'].default_value=115
            weave.inputs['Distortion'].default_value=2
            weave.inputs['Detail'].default_value=2
            link(tc.outputs['Object'],weave.inputs['Vector'])
            height=nodes.new('ShaderNodeMath')
            height.operation='MULTIPLY'
            height.location=(-540,-310)
            link(weave.outputs['Fac'],height.inputs[0])
            link(noise.outputs['Fac'],height.inputs[1])
            link(height.outputs[0],bump.inputs['Height'])
            bump.inputs['Distance'].default_value=.00036
            bs.inputs['Sheen Weight'].default_value=.24
    return mat

def collection(name):
    col=bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col

def mesh_group(group, col):
    # Parts stay as separate mesh islands. Each piece of furniture is one selectable object.
    verts,faces,indices,shading=[],[],[],[]
    mats=[]
    for p in group['parts']:
        mat=surface(p['mat'],p['color'])
        if mat not in mats:
            mats.append(mat)
        mi=mats.index(mat)
        bm=bmesh.new()
        kind=p['type']
        dims=metres(p['size'])
        if kind=='box':
            bmesh.ops.create_cube(bm,size=1)
        elif kind=='sphere':
            bmesh.ops.create_uvsphere(bm,u_segments=28,v_segments=16,radius=.5)
        elif kind=='cylinder':
            bmesh.ops.create_cone(bm,cap_ends=True,segments=40,radius1=.5,radius2=.5,depth=1)
        else:
            raise ValueError(kind)
        bmesh.ops.scale(bm,verts=bm.verts[:],vec=dims)
        if kind=='box' and p['r']:
            bmesh.ops.bevel(bm,geom=bm.edges[:],offset=p['r']*.001,segments=6 if p['r']>15 else 3,profile=.5,affect='EDGES')
        bm.verts.index_update()
        bm.normal_update()
        offset=len(verts)
        rotation=Euler(tuple(map(radians,p['rot'])),'XYZ').to_matrix()
        center=metres(p['pos'])
        verts.extend(tuple(rotation@v.co+center) for v in bm.verts)
        for f in bm.faces:
            faces.append([offset+v.index for v in f.verts])
            indices.append(mi)
            shading.append(kind=='sphere' or (kind=='cylinder' and len(f.verts)==4) or
                           (kind=='box' and max(map(abs,f.normal))<.99999))
        bm.free()
    me=bpy.data.meshes.new(group['id'])
    me.from_pydata(verts,[],faces)
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set('material_index',indices)
    me.polygons.foreach_set('use_smooth',shading)
    me.update()
    o=bpy.data.objects.new(group['id']+'  '+group['name'],me)
    col.objects.link(o)
    o.location=metres(group['pos'])
    o.rotation_euler.z=radians(group['yaw'])
    o['home_id']=group['id']
    o['home_kind']=group['kind']
    o['home_base']=[float(n) for n in (*group['pos'],group['yaw'])]
    o['依据']=group['source']
    if 'surface' in group:
        o['home_surface']=group['surface']
    if group['kind'] in ('joint','prop'):
        o['home_mount']=group['parent'] or ''
        if group.get('floorOnly'):o['home_floor_only']=True
    if group['kind']=='joint':
        o['home_motion']=group['motion']
        o.lock_location=(True,True,True)
        o.lock_rotation=(True,True,True)
    elif group['kind'] in ('furniture','prop'):
        o.lock_location[2]=True
        o.lock_rotation=(True,True,False)
    else:
        o.hide_select=True
    return o

def aim(o,eye,target):
    o.location=metres(eye)
    o.rotation_euler=(metres(target)-o.location).to_track_quat('-Z','Y').to_euler()

def setup_lighting(scene,data,col):
    room=data['room']
    x=room['width']/2
    y=room['step']/2
    def area(label,eye,target,power,size,color):
        lamp=bpy.data.lights.new(label,'AREA')
        lamp.energy=power
        lamp.shape='DISK'
        lamp.size=size
        lamp.color=color
        obj=bpy.data.objects.new(label,lamp)
        col.objects.link(obj)
        aim(obj,eye,target)
        obj.hide_set(True)
    area('01 · 主灯',(x,y,room['height']-120),(x,y,0),168,1.33,(1,.904,.78))
    area('02 · 门厅',(x,room['length']-1440,room['lowHeight']-115),(x,room['length']-1440,0),103,1.09,(1,.9,.75))
    area('03 · 入口',(room['entryEdge']-660,room['entryEnd']-720,room['lowHeight']-110),(room['entryEdge']-630,room['entryEnd']-800,0),54,.8,(1,.84,.69))
    area('04 · 阳台漫射光',(x,190,1760),(x,y,680),145,2.15,(.78,.86,1))
    scene.world=bpy.data.worlds.new('柔光环境')
    scene.world.use_nodes=True
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.70,.79,.92,1)
    scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.48
    for i,v in enumerate(data['views']):
        cam=bpy.data.cameras.new(v['name'])
        obj=bpy.data.objects.new(f"{i+1:02} · "+v['name'],cam)
        col.objects.link(obj)
        cam.sensor_fit='VERTICAL'
        cam.lens=cam.sensor_height/(2*tan(radians(v['fov'])/2))
        cam.clip_start=.03
        aim(obj,v['eye'],v['target'])
        obj.hide_set(True)
        if i==0:scene.camera=obj

    # A vertical near plane below the lowest ceiling element keeps the
    # lighting intact while revealing the furniture in a top-down render.
    cam=bpy.data.cameras.new('布局俯拍')
    plan=bpy.data.objects.new('Plan · 布局俯拍',cam)
    col.objects.link(plan)
    w,l=room.get('entryEdge',room['width']),room['length']
    plan.location=metres((w/2,l/2,room['height']+4000))
    cam.type='ORTHO'
    cam.sensor_fit='VERTICAL'
    cam.ortho_scale=max(l,w*1.25)*.00112
    bottom=min((p['pos'][2]-p['size'][2]/2 for g in data['groups']
                if g['kind']=='ceiling' for p in g['parts']),default=room['height'])
    cam.clip_start=plan.location.z-bottom*.001+.03
    plan.hide_set(True)
    scene['home_plan_camera']=plan.name

def add_scan(path, origin):
    # Copy raw scan references to a separate disabled collection without changing source.
    col=collection("90  原始扫描 · 未缩放 / 仅对齐原点")
    with bpy.data.libraries.load(str(path.resolve()),link=False) as (src,dst):
        dst.objects=src.objects
    for o in dst.objects:
        if o and o.type=='MESH':
            col.objects.link(o)
            o.location+=metres(origin)
            o.display_type='WIRE'
            o.hide_select=True
            o.hide_render=True
    col.hide_viewport=True
    col.hide_render=True

def main():
    opts=args()
    data=json.loads(opts.scene.read_text())
    assert data['unit']=='mm' and data['up']=='Z' and data['schema']==1
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.name='住宅 · 当前布局'
    s['home_receive']=True
    s['geometry_sha256']=hashlib.sha256(opts.scene.read_bytes()).hexdigest()
    s.unit_settings.system='METRIC'
    s.unit_settings.length_unit='MILLIMETERS'
    s.render.engine='CYCLES'
    s.cycles.samples=32
    s.cycles.use_denoising=False
    s.cycles.max_bounces=6
    s.cycles.sample_clamp_indirect=3
    s.view_settings.exposure=-.62
    s.render.resolution_x=1440
    s.render.resolution_y=1000
    s.view_settings.view_transform='AgX'
    s.view_settings.look='AgX - Medium High Contrast'
    s.render.image_settings.file_format='PNG'
    arch=collection('01  墙体与地面')
    roof=collection('02  顶面 · 默认隐藏 / 渲染可见')
    items=collection('03  可移动家具')
    props=collection('05  独立物品')
    joints=collection('06  门窗与抽屉')
    objects={}
    s['home_previous']=json.dumps(data.get('previous',[]))
    s['home_details']=len(data['views'])>=7
    for group in data['groups']:
        col={'ceiling':roof,'furniture':items,'prop':props,'joint':joints}.get(group['kind'],arch)
        obj=objects[group['id']]=mesh_group(group,col)
        if group['id']=='LR01':
            for k,v in data['friheten'].items():obj[k+' (mm)']=v
    for obj in objects.values():
        if obj.get('home_mount'):
            obj.parent=objects[obj['home_mount']]
    if opts.scan:add_scan(opts.scan,data['scanOffset'])
    setup_lighting(s,data,collection('04  相机与照明'))
    bpy.context.view_layer.update()
    for o in roof.objects:o.hide_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                sp=area.spaces.active
                sp.overlay.show_floor=False
                sp.overlay.show_axis_x=sp.overlay.show_axis_y=False
                sp.overlay.show_cursor=False
                sp.shading.color_type='MATERIAL'
                sp.shading.show_cavity=True
                sp.shading.cavity_type='BOTH'
                sp.shading.light='STUDIO'
                sp.region_3d.view_location=metres((data['room']['entryEdge']*.49,data['room']['length']/2,890))
                sp.region_3d.view_distance=10.2
                sp.region_3d.view_rotation=(1,0,0,0)
                sp.region_3d.view_perspective='ORTHO'
                sp.clip_start=.01
    note=bpy.data.texts.new("起步说明.txt")
    note.write("俯视图中点选整件家具，G 移动，R 旋转。Z 高度默认锁定。另存副本试摆。\n"
               "顶面仅在视图中隐藏，渲染时自动显示。F12 从活动相机渲染。\n"
               "请安装 v0.4 的 home_panel.py 以接收本机网页保存的布局。扫描参考在 90 集合中。\n")
    bpy.ops.wm.save_as_mainfile(filepath=str(opts.output.resolve()),compress=True)
if __name__=='__main__':
    main()
