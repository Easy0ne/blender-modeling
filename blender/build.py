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
    if tag == 'mirror':
        bs.inputs['Metallic'].default_value=1
        bs.inputs['Roughness'].default_value=.04
    if tag == 'plaster':
        # Fine roller stipple at a fixed physical scale, independent of wall length.
        tex = nodes.new('ShaderNodeTexCoord')
        tex.location = (-760, 0)
        grain = nodes.new('ShaderNodeTexNoise')
        grain.location = (-540, 0)
        grain.inputs['Scale'].default_value = 420
        grain.inputs['Detail'].default_value = 2.5
        link(tex.outputs['Object'], grain.inputs['Vector'])
        bump = nodes.new('ShaderNodeBump')
        bump.location = (-220, 0)
        bump.inputs['Strength'].default_value = .23
        bump.inputs['Distance'].default_value = .00024
        link(grain.outputs['Fac'], bump.inputs['Height'])
        link(bump.outputs[0], bs.inputs['Normal'])
        bs.inputs['Roughness'].default_value = .82
    if tag in ('keys','lacquer'):
        bs.inputs['Roughness'].default_value=.34 if tag=='keys' else .45
        bs.inputs['Coat Weight'].default_value=.2
        bs.inputs['Coat Roughness'].default_value=.29
    if tag=='quilt':
        tc=nodes.new('ShaderNodeTexCoord')
        waves=[]
        for sign in (-1,1):
            axis=nodes.new('ShaderNodeVectorMath')
            axis.operation='DOT_PRODUCT'
            axis.inputs[1].default_value=(0,122,sign*122)
            link(tc.outputs['Object'],axis.inputs[0])
            wave=nodes.new('ShaderNodeMath')
            wave.operation='COSINE'
            link(axis.outputs['Value'],wave.inputs[0])
            waves.append(wave)
        seams=nodes.new('ShaderNodeMath')
        seams.operation='MINIMUM'
        for i,wave in enumerate(waves):
            link(wave.outputs[0],seams.inputs[i])
        bump=nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value=.55
        bump.inputs['Distance'].default_value=.004
        link(seams.outputs[0],bump.inputs['Height'])
        link(bump.outputs[0],bs.inputs['Normal'])
        bs.inputs['Sheen Weight'].default_value=.27
    if tag=='metal':
        bs.inputs['Metallic'].default_value=.55
    if tag=='light':
        bs.inputs['Emission Color'].default_value=base
    if tag in ('glass','glazing'):
        bs.inputs['Roughness'].default_value=.13
        bs.inputs['Metallic'].default_value=.46
        bs.inputs['Transmission Weight'].default_value=.68
        bs.inputs['IOR'].default_value=1.46
    if tag=='glazing':
        # Two faces of a thin pane. Fresnel reflection naturally strengthens
        # off axis, with the room visible against a darker evening sky.
        path=nodes.new('ShaderNodeLightPath')
        clear=nodes.new('ShaderNodeBsdfTransparent')
        clear.inputs['Color'].default_value=(.962,.984,.987,1)
        fresnel=nodes.new('ShaderNodeFresnel')
        fresnel.inputs['IOR'].default_value=1.49
        weight=nodes.new('ShaderNodeMath')
        weight.operation='SUBTRACT'
        link(fresnel.outputs[0],weight.inputs[0])
        link(path.outputs['Is Shadow Ray'],weight.inputs[1])
        weight.use_clamp=True
        shine=nodes.new('ShaderNodeBsdfAnisotropic')
        shine.inputs['Roughness'].default_value=.055
        mix=nodes.new('ShaderNodeMixShader')
        link(weight.outputs[0],mix.inputs[0])
        link(clear.outputs[0],mix.inputs[1])
        link(shine.outputs[0],mix.inputs[2])
        link(mix.outputs[0],nodes.get('Material Output').inputs['Surface'])
        nodes.remove(bs)
    if tag in ('linen','plaid','satin','fabric','wood','tile'):
        cloth=tag not in ('wood','tile')
        bs.inputs['Roughness'].default_value={'satin':.39,'wood':.42,'tile':.18}.get(tag,.81)
        tc=nodes.new('ShaderNodeTexCoord')
        tc.location=(-1070,0)
        mapping=nodes.new('ShaderNodeVectorMath')
        mapping.location=(-865,0)
        mapping.operation='MULTIPLY'
        mapping.inputs[1].default_value={'wood':(9,.5,7),'tile':(.82,1.38,1)}.get(tag,(1,1,1))
        link(tc.outputs['Object'],mapping.inputs[0])
        noise=nodes.new('ShaderNodeTexNoise')
        noise.location=(-645,0)
        link(mapping.outputs[0],noise.inputs['Vector'])
        noise.inputs['Scale'].default_value={'wood':8,'tile':3.7}.get(tag,270)
        noise.inputs['Detail'].default_value=5
        noise.inputs['Distortion'].default_value=.79 if tag=='tile' else .46
        ramp=nodes.new('ShaderNodeValToRGB')
        ramp.location=(-380,80)
        link(noise.outputs['Fac'],ramp.inputs[0])
        for el,pos,k in zip(ramp.color_ramp.elements,(.27,.73),(.73,1.23)):
            el.position=pos
            el.color=tuple(min(1,c*k) for c in base[:3])+(1,)
        if tag=='tile':
            # Thin, irregular calcite seams in the stone. The scale uses metres.
            for k in (.386,.605):
                for delta,amount in ((-.013,.86),(-.002,1.52),(0,2.1),(.006,1.22),(.017,1.05)):
                    ramp.color_ramp.elements.new(k+delta).color=tuple(c*amount for c in base[:3])+(1,)
            # The veins modulate a satin polish, leaving the geometric top at zero.
            polish=nodes.new('ShaderNodeMapRange')
            polish.location=(-380,-200)
            polish.inputs['To Min'].default_value=.15
            polish.inputs['To Max'].default_value=.36
            link(noise.outputs['Fac'],polish.inputs['Value'])
            link(polish.outputs[0],bs.inputs['Roughness'])
            bs.inputs['Coat Weight'].default_value=.25
            bs.inputs['Coat Roughness'].default_value=.13
        link(ramp.outputs[0],bs.inputs['Base Color'])
        if tag!='tile':
            bump=nodes.new('ShaderNodeBump')
            bump.location=(-305,-230)
            bump.inputs['Strength'].default_value=.21
            bump.inputs['Distance'].default_value=.0007
            link(noise.outputs['Fac'],bump.inputs['Height'])
            link(bump.outputs[0],bs.inputs['Normal'])
        if tag=='wood':
            # Project onto two axes so both tops and upright fronts have
            # growth bands. The long grain follows local Y on floor boards.
            wave=nodes.new('ShaderNodeTexWave')
            wave.location=(-850,-420)
            wave.bands_direction='DIAGONAL'
            wave.inputs['Scale'].default_value=4.1
            wave.inputs['Distortion'].default_value=8
            wave.inputs['Detail'].default_value=4
            wave.inputs['Detail Scale'].default_value=1.8
            link(mapping.outputs[0],wave.inputs['Vector'])
            pores=nodes.new('ShaderNodeMixRGB')
            pores.location=(-550,-435)
            pores.blend_type='MULTIPLY'
            pores.inputs[0].default_value=.32
            link(noise.outputs['Fac'],pores.inputs[1])
            link(wave.outputs['Fac'],pores.inputs[2])
            link(pores.outputs[0],bump.inputs['Height'])
            bump.inputs['Distance'].default_value=.00038
            tint=nodes.new('ShaderNodeMixRGB')
            tint.blend_type='MULTIPLY'
            tint.inputs[0].default_value=.14
            link(ramp.outputs[0],tint.inputs[1])
            link(wave.outputs['Fac'],tint.inputs[2])
            link(tint.outputs[0],bs.inputs['Base Color'])
            polish=nodes.new('ShaderNodeMapRange')
            polish.inputs['To Min'].default_value=.56
            polish.inputs['To Max'].default_value=.29
            link(pores.outputs[0],polish.inputs[0])
            link(polish.outputs[0],bs.inputs['Roughness'])
            bs.inputs['Coat Weight'].default_value=.13
            bs.inputs['Coat Roughness'].default_value=.38
        if cloth:
            # Two crossing yarn directions, with slower variations in nap.
            warp=nodes.new('ShaderNodeMath')
            warp.operation='MULTIPLY'
            for i,direction in enumerate(('X','DIAGONAL')):
                weave=nodes.new('ShaderNodeTexWave')
                weave.location=(-860,-370-i*310)
                weave.bands_direction=direction
                weave.inputs['Scale'].default_value=(84 if tag=='linen' else 126)*(1+.12*i)
                weave.inputs['Distortion'].default_value=1.8
                weave.inputs['Detail'].default_value=2
                link(tc.outputs['Object'],weave.inputs['Vector'])
                link(weave.outputs['Fac'],warp.inputs[i])
            link(warp.outputs[0],bump.inputs['Height'])
            bump.inputs['Strength'].default_value=.27
            bump.inputs['Distance'].default_value=.00032
            bs.inputs['Sheen Weight'].default_value=.34 if tag=='satin' else .19
            bs.inputs['Sheen Roughness'].default_value=.56
            nap=nodes.new('ShaderNodeTexNoise')
            nap.inputs['Scale'].default_value=12
            nap.inputs['Detail'].default_value=4
            link(tc.outputs['Object'],nap.inputs['Vector'])
            mix=nodes.new('ShaderNodeMixRGB')
            mix.blend_type='MULTIPLY'
            mix.inputs[0].default_value=.21
            link(ramp.outputs[0],mix.inputs[1])
            link(nap.outputs['Fac'],mix.inputs[2])
            link(mix.outputs[0],bs.inputs['Base Color'])
            if tag=='plaid':
                pattern=nodes.new('ShaderNodeTexChecker')
                pattern.inputs['Scale'].default_value=11
                link(tc.outputs['Object'],pattern.inputs['Vector'])
                checks=nodes.new('ShaderNodeMixRGB')
                checks.blend_type='MULTIPLY'
                checks.inputs[0].default_value=.56
                link(mix.outputs[0],checks.inputs[1])
                link(pattern.outputs[0],checks.inputs[2])
                link(checks.outputs[0],bs.inputs['Base Color'])
        if tag in ('tile','wood'):
            # Very short-range diffuse occlusion for leg/floor contacts.
            # Use the actual meshes, including the moved furniture and bed.
            contact=nodes.new('ShaderNodeAmbientOcclusion')
            contact.inputs['Distance'].default_value=.075
            contact.samples=4
            shade=nodes.new('ShaderNodeMixRGB')
            shade.blend_type='MULTIPLY'
            shade.inputs[0].default_value=.31
            link(bs.inputs['Base Color'].links[0].from_socket,shade.inputs[1])
            link(contact.outputs['AO'],shade.inputs[2])
            link(shade.outputs[0],bs.inputs['Base Color'])
    return mat

def collection(name):
    col=bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col

def swatch_color(hexcode, tone):
    # Match the linear-light multiplier used on the web for seams and boards.
    def encode(c):
        value = min(1, c*tone)
        return round(255*(12.92*value if value <= .0031308 else 1.055*value**(1/2.4)-.055))
    return '#' + ''.join(f'{encode(c):02x}' for c in linear(hexcode)[:3])


def build_mesh(group, profiles, book):
    # Parts stay as separate mesh islands. Each piece of furniture is one selectable object.
    verts,faces,indices,shading=[],[],[],[]
    mats=[]
    for p in group['parts']:
        slot=(surface(p['mat'],p['color']),p.get('zone'),p.get('tone',1))
        if slot not in mats:
            mats.append(slot)
        mi=mats.index(slot)
        bm=bmesh.new()
        kind=p['type']
        dims=metres(p['size'])
        if 'profile' in p:
            profile=profiles[p['profile']]
            points=[bm.verts.new(v) for v in profile['vertices']]
            for face in profile['faces']:
                bm.faces.new([points[i] for i in face])
        elif kind=='box':
            bmesh.ops.create_cube(bm,size=1)
        elif kind=='sphere':
            bmesh.ops.create_uvsphere(bm,u_segments=28,v_segments=16,radius=.5)
        elif kind=='cylinder':
            bmesh.ops.create_cone(bm,cap_ends=True,segments=40,radius1=.5,radius2=.5,depth=1)
        else:
            raise ValueError(kind)
        bmesh.ops.scale(bm,verts=bm.verts[:],vec=dims)
        if kind=='box' and 'profile' not in p and p['r']:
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
            shading.append('profile' in p or kind=='sphere' or (kind=='cylinder' and len(f.verts)==4) or
                           (kind=='box' and max(map(abs,f.normal))<.99999))
        bm.free()
    me=bpy.data.meshes.new(group['id'])
    me.from_pydata(verts,[],faces)
    zones = {}
    for index,(m,zone,tone) in enumerate(mats):
        me.materials.append(m)
        if not zone:
            continue
        zones[index] = zone
        # ID pointers survive renaming, saving, and reopening the file.
        prefix = f'home_finish_{index}_'
        me[prefix] = m
        for key,option in book['zones'][zone]['choices'].items():
            me[prefix+key] = surface(option['mat'], swatch_color(option['color'],tone))
    if zones:
        me['home_zones'] = json.dumps(zones)
    me.polygons.foreach_set('material_index',indices)
    me.polygons.foreach_set('use_smooth',shading)
    me.update()
    return me


def mesh_group(group, col, profiles, book):
    me=build_mesh(group,profiles,book)
    o=bpy.data.objects.new(group['id']+'  '+group['name'],me)
    col.objects.link(o)
    if group.get('bedParts'):
        # Keep both mesh data-blocks on one object, including across save/reopen.
        o['home_folded']=me
        o['home_unfolded']=build_mesh({'id':group['id']+' · 展开','parts':group['bedParts']},profiles,book)
    if group.get('plankParts'):
        o['home_tiles']=me
        o['home_planks']=build_mesh({'id':group['id']+' · 木地板','parts':group['plankParts']},profiles,book)
    o.location=metres(group['pos'])
    o.rotation_euler.z=radians(group['yaw'])
    o['home_id']=group['id']
    o['home_kind']=group['kind']
    o['home_base']=[float(n) for n in (*group['pos'],group['yaw'])]
    o['依据']=group['source']
    if group.get('outline'):
        o['home_outline']=json.dumps(group['outline'])
    if 'surface' in group:
        o['home_surface']=group['surface']
        if group.get('surfaceRadius'):
            o['home_corner_mm']=group['surfaceRadius']
    if 'footprint' in group:
        o['home_footprint']=group['footprint']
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

def sky_backdrop(world):
    """Anonymous ground, horizon and sky for camera rays only, independent of ambient fill."""
    nodes=world.node_tree.nodes
    link=world.node_tree.links.new
    direction=nodes.new('ShaderNodeTexCoord')
    axes=nodes.new('ShaderNodeSeparateXYZ')
    link(direction.outputs['Normal'],axes.inputs[0])
    level=nodes.new('ShaderNodeMath')
    level.operation='MULTIPLY_ADD'
    level.inputs[1].default_value=-.78
    level.inputs[2].default_value=.5
    link(axes.outputs['Z'],level.inputs[0])
    ramp=nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation='EASE'
    for item,pos,c in zip(ramp.color_ramp.elements,(.12,.98),('#798981','#75afe0')):
        item.position=pos
        item.color=linear(c)
    for pos,c in ((.42,'#b3c3be'),(.52,'#fff9e9'),(.62,'#daefff')):
        ramp.color_ramp.elements.new(pos).color=linear(c)
    link(level.outputs[0],ramp.inputs[0])
    backdrop=nodes.new('ShaderNodeBackground')
    backdrop.name='Window sky'
    backdrop.inputs[1].default_value=.019
    link(ramp.outputs[0],backdrop.inputs[0])
    mix=nodes.new('ShaderNodeMixShader')
    path=nodes.new('ShaderNodeLightPath')
    link(path.outputs['Is Camera Ray'],mix.inputs[0])
    link(nodes['Background'].outputs[0],mix.inputs[1])
    link(backdrop.outputs[0],mix.inputs[2])
    link(mix.outputs[0],nodes.get('World Output').inputs[0])


def setup_lighting(scene,data,col,objects):
    room=data['room']
    x=room['width']/2
    y=room['step']/2
    def area(label,eye,target,power,size,color,key):
        lamp=bpy.data.lights.new(label,'AREA')
        lamp['home_emitter']=key
        if key=='window':
            # The softbox represents light from outside. Its rectangle should
            # not appear as a physical luminous panel in the glazing.
            lamp.specular_factor=0
        lamp.energy=power
        lamp.shape='SQUARE' if key in ('main','window') else 'DISK'
        lamp.size=size
        if key=='window':
            lamp.shape='RECTANGLE'
            lamp.size_y=size*.87
        lamp.color=color
        obj=bpy.data.objects.new(label,lamp)
        col.objects.link(obj)
        aim(obj,eye,target)
        obj.hide_set(True)
    presets=json.loads((Path(__file__).resolve().parent.parent/'lighting.json').read_text())
    orientation=room.get('orientation')
    if orientation:
        config=json.loads((Path(__file__).resolve().parent.parent/'sunlight.json').read_text())
        scene['home_window_azimuth']=orientation['windowAzimuth']
        for key,offset in config['positions'].items():
            azimuth=(orientation['windowAzimuth']+offset)%360
            name=config['directions'][int((azimuth+22.5)//45)%8]+'光'
            presets[key]=dict(presets['day'], name=name, watts=config['watts'], web=config['web'],
                              sun=dict(azimuth=azimuth, yaw=azimuth+orientation['northYaw'],
                                       altitude=config['altitude'], color=config['color'], energy=config['energy']))
        lamp=bpy.data.lights.new('太阳 · 方位示意','SUN')
        lamp.energy=0
        lamp.angle=radians(config['clearAngle'])
        scene['home_sun_angles']=[config['clearAngle'],config['softAngle']]
        lamp['home_sun']=True
        sun=bpy.data.objects.new(lamp.name,lamp)
        col.objects.link(sun)
        sun.hide_set(True)
    scene['home_light_presets']=json.dumps(presets)
    scene['home_light']='evening'
    for mat in bpy.data.materials:
        if mat.name.startswith('light '):
            emit=mat.node_tree.nodes.get('Principled BSDF')
            emit.inputs['Emission Color'].default_value=linear(presets['evening']['lamp'])
            emit.inputs['Emission Strength'].default_value=presets['evening']['emission']
    preset=presets['evening']
    names={'main':'主灯','desk':'工作区','entry':'玄关','window':'阳台漫射光'}
    fixtures=data.get('lights') or [
        {'key':'main','pos':[x,y,room['height']-120],'size':620},
        {'key':'desk','pos':[x,room['length']-1440,room['lowHeight']-115],'size':420},
        {'key':'entry','pos':[room['entryEdge']-660,room['entryEnd']-720,room['lowHeight']-110],'size':150},
        {'key':'window','pos':[x,105,1480],'size':2400}]
    for i,fixture in enumerate(fixtures):
        key=fixture['key']
        eye=fixture['pos']
        target=(x,y,840) if key=='window' else (*eye[:2],0)
        area(f"L{i+1:02} · "+names[key],eye,target,preset['watts'][key],fixture['size']*.001,
             linear(preset['sky' if key=='window' else 'lamp'])[:3],key)
    scene.world=bpy.data.worlds.new('柔光环境')
    scene.world.use_nodes=True
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value=linear(preset['sky'])
    scene.world.node_tree.nodes.get('Background').inputs[1].default_value=preset['world']
    if orientation:
        sky_backdrop(scene.world)
    for i,v in enumerate(data['views']):
        cam=bpy.data.cameras.new(v['name'])
        obj=bpy.data.objects.new(f"{i+1:02} · "+v['name'],cam)
        col.objects.link(obj)
        cam.sensor_fit='VERTICAL'
        cam.lens=cam.sensor_height/(2*tan(radians(v['fov'])/2))
        cam.clip_start=.03
        aim(obj,v['eye'],v['target'])
        if v.get('anchor') or v.get('follow'):
            # Both views start in world mm. Only seats use the eye-height control.
            owner=objects[v.get('anchor') or v['follow']]
            assert owner['home_kind']=='furniture'
            inv=owner.rotation_euler.to_matrix().transposed()
            obj.location=inv @ (obj.location-owner.location)
            obj.rotation_euler=(inv @ obj.rotation_euler.to_matrix()).to_euler()
            obj.parent=owner
            if v.get('anchor'):
                obj['home_eye']=True
            else:
                obj['home_detail']=True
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
    s.cycles.max_bounces=8
    s.cycles.transparent_max_bounces=12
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
    s['home_additions']=json.dumps(data.get('layoutAdditions',{}))
    s['home_axes']=json.dumps(data.get('axes',[]),ensure_ascii=False)
    s['home_surface_revisions']=json.dumps(data.get('surfaceRevisions',[]))
    s['home_compatible']=json.dumps(data.get('compatible',[]))
    s['home_checks']=json.dumps(data.get('checks',[]),ensure_ascii=False)
    s['home_previous']=json.dumps(data.get('previous',[]))
    s['home_details']=len(data['views'])>=7
    if data.get('finishBook'):
        s['home_finish_book']=json.dumps(data['finishBook'],ensure_ascii=False)
    for group in data['groups']:
        col={'ceiling':roof,'furniture':items,'prop':props,'joint':joints}.get(group['kind'],arch)
        obj=objects[group['id']]=mesh_group(group,col,data.get('profiles',{}),data.get('finishBook'))
        if group['kind']=='study':
            obj['home_study']=group['role']
            obj.hide_render=obj.hide_viewport=True
            s['home_study_depth']=data['balcony']['depth']
        if group['id']=='LR01':
            for k,v in data['friheten'].items():obj[k+' (mm)']=v
    for obj in objects.values():
        if obj.get('home_mount'):
            obj.parent=objects[obj['home_mount']]
    if opts.scan:add_scan(opts.scan,data['scanOffset'])
    setup_lighting(s,data,collection('04  相机与照明'),objects)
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
               "请安装配套的 home_panel.py 以接收本机网页保存的布局。扫描参考在 90 集合中。\n")
    bpy.ops.wm.save_as_mainfile(filepath=str(opts.output.resolve()),compress=True)
if __name__=='__main__':
    main()
