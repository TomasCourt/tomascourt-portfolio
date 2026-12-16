"""Run with Blender --background --factory-startup --python scripts/forest.py.
Build the editable specimen scene and a compact indexed mesh pack for Three.js.
"""
import json
import base64
import math
import random
import struct
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
out = root.parent
if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Run in a fresh background instance")
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
Z = Vector((0,0,1))
tau = math.tau
names = ["pines","araucaria","leafy","poplar","peumo","rocks","shrub","log","grass","rush"]
labels = ["Pino","Araucaria","Quillay","Álamo","Peumo","Granito","Matorral","Rama","Coirón","Juncos"]
material = bpy.data.materials.new('Bosque • color')
material.use_nodes = True
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .88
attr = nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Tint'
material.node_tree.links.new(attr.outputs['Color'], shader.inputs['Base Color'])

def axis(angle):
    return Vector((math.cos(angle),math.sin(angle),0))

def tint(code, light=1):
    return tuple((v/255)**2.2*light for v in bytes.fromhex(code))

def point(p,c,light=1):
    colors.append(tuple(min(1,v*light) for v in c))
    verts.append(tuple(p))
    return len(verts)-1

def tube(path,radii,n=5):
    rings=[]
    for i,p in enumerate(path):
        tangent=(path[min(i+1,len(path)-1)]-path[max(i-1,0)]).normalized()
        u=tangent.orthogonal().normalized() if not rings else (u-tangent*u.dot(tangent)).normalized()
        v=tangent.cross(u)
        ring=[]
        for k in range(n):
            a=tau*k/n
            ring.append(point(p+(u*math.cos(a)+v*math.sin(a))*radii[i],bark,.73+.34*(k%2)+.18*i/len(path)))
        if rings:
            prev=rings[-1]
            for k in range(n):
                faces.append((prev[k-1],prev[k],ring[k],ring[k-1]))
        rings.append(ring)
    faces.append(tuple(rings[-1]))

def plume(p,angle,w,d,h,code,light=1,n=6,tilt=0,rag=.2):
    # Folded, asymmetric sprays with a darker underside and exposed sunlit tips.
    u,v=axis(angle),axis(angle+tau/4)
    if sprigs is not None and w>.25:
        # Anchor the outer sprays in the same coordinate system as the foliage.
        sprigs.append([round(v,3) for v in (p.x,p.z,-p.y,angle,w,d,h)])
    col=tint(code,light)
    top=point(p+Z*h+u*w*.12,col,1.28)
    base=point(p-Z*h*.72-u*w*.18,col,.42)
    ring=[]
    for k in range(n):
        a=tau*(k+rand(-.11,.11))/n
        x=math.cos(a)*rand(.81,1.14)
        y=math.sin(a)*rand(.83,1.19)
        ring.append(point(p+u*w*x+v*d*y+Z*(x*tilt+h*rand(-rag,rag)),col,rand(.69,1.08)))
    for k in range(n):
        faces.extend([(top,ring[k-1],ring[k]),(base,ring[k],ring[k-1])])

def conifer(umbrella,detail):
    tip=9.7 if umbrella else 9.35
    tube([Z*z for z in [0,1,5,tip]],[.49,.28,.2,.06],8 if detail else 5)
    if umbrella:
        for layer,(z,span,count) in enumerate([(5.25,3.16,8),(6.9,2.75,9),(8.23,2.09,8),(9.13,1.28,6)]):
            for i in range(count if detail else 0):
                a=i*tau/count+layer*2.31+rand(-.17,.17)
                u=axis(a)
                v=axis(a+tau/4)
                length=span*rand(.83,1.06)
                b=Z*(z+rand(-.22,.22))
                elbow=b+u*length*.69+Z*(.08+layer*.08)
                end=b+u*length+Z*rand(.74,1.26)
                tube([b,elbow,end],[.121,.082,.028],4)
                col=['31594c','396650','518052','779852'][layer]
                for sign in [-1,1]:
                    plume(elbow.lerp(end,.49)+v*sign*.29+Z*.15,a+sign*.52,.72,.43,.43,col,rand(.83,1.12),6,.34,.36)
                plume(end+Z*.18,a,.58,.44,.59,col,1.12,6,.26)
            if not detail:
                plume(Z*(z+.67),layer,span,span,.92,'487457',.72+layer*.18,10,0,.56)
        plume(Z*9.82,0,1.02,.91,.76,'749756',1.1,8)
    else:
        for layer in range(9 if detail else 5):
            t=layer/(8 if detail else 4)
            h=2.4+t*6.17
            r=2.41*(1-.74*t)
            col=['285448','386957','44765a','5b885e','769856'][int(t*4)]
            if not detail:
                plume(Z*h,layer,r,r,1.85,col,1,8,0,.25)
                continue
            for j in range(8):
                a=j*tau/8+layer*2.16+rand(-.16,.16)
                u=axis(a)
                span=r*rand(.76,1.17)
                b=Z*(h+rand(-.23,.23))
                p=b+u*(span*.55)
                if layer<4:
                    tube([b+Z*.23,p],[.065,.034],3)
                plume(p,a,span*.65,r*.31,.61*(1-.28*t),col,rand(.8,1.14),7,-span*.18,.44)
                for sign in [-1,1]:
                    plume(p+u*span*.23+axis(a+tau/4)*r*.17*sign-Z*.18,a+sign*.48,span*.39,r*.17,.35,col,rand(.81,1.23),5,-span*.084,.55)
        plume(Z*8.91,.4,.65,.59,1.11,'709457',1,7)

def broad(kind,detail):
    tall=kind=='poplar'
    dark=kind=='peumo'
    height=11.7 if tall else 5.6 if dark else 6.5
    reach=1.13 if tall else 2.42 if dark else 2.77
    stem=[Z*0,Z*1.28+axis(.3)*.09,Z*height*.53-axis(1.7)*.18,Z*height*.93+axis(.8)*.16]
    tube(stem,[.43,.28,.17,.055],7 if detail else 4)
    palette=(['74953e','94ae43','aeca55','c9cf61'] if tall else
             ['264f43','35654c','538152','769450'] if dark else
             ['486740','668345','86a14f','a3b75f'])
    count=(28 if tall else 17) if detail else 7
    for i in range(count):
        t=i/count
        a=2.39996*i+rand(-.28,.28)
        u,v=axis(a),axis(a+tau/4)
        span=reach*rand(.74,1.09)*(1-t**2*.62)
        z=(2.68 if tall else height*.51)+t*(height-(2.68 if tall else height*.51))
        p=u*span+Z*(z+rand(-.21,.21))
        origin=Z*max(1.22,z*.56)
        joint=origin.lerp(p,.54)+v*.19-Z*.23
        if detail:
            tube([origin,joint,p],[.125*(1-.45*t),.078,.027],4)
        col=palette[min(3,int(t*3.8))]
        w=(.72 if tall else 1.19)*rand(.77,1.17)
        h=1.88 if tall else 1.08
        if not detail:
            plume(p-u*span*.35,a,w*1.46,w*1.46,h*1.24,col,1,6)
            continue
        plume(p-u*.25,a,w,w*.97,h,col,1,8,.19,.39)
        for k in range(6):
            ang=k*tau/6+a
            q=p+axis(ang)*w*rand(.44,.81)+Z*h*rand(-.49,.54)
            plume(q,ang,w*rand(.41,.72),w*.53,h*rand(.43,.73),col,rand(.78,1.28),6,.12,.42)
            if k%2==0:
                plume(q+axis(ang)*w*.35+Z*h*.23,ang,w*.44,w*.35,h*.35,col,1.22,5,.09,.47)
    plume(Z*height,0,1 if tall else 1.55,1 if tall else 1.48,1.52 if tall else 1.1,palette[-1],1,9)

def stone(p,w,d,h,a,n,detail,code):
    u,v=axis(a),axis(a+tau/4)
    rim=[(math.cos(tau*k/n)*rand(.75,1.17),math.sin(tau*k/n)*rand(.78,1.15)) for k in range(n)]
    rings=[(-.64,.75,.52),(.21,1,.86),(.75,.72,1.15),(.95,.44,1.22)] if detail else [(-.58,.75,.63),(.25,1,.97),(.86,.55,1.16)]
    for z,scale,val in rings:
        loop=[]
        for x,y in rim:
            q=u*w*(x*scale+.21*z)+v*d*(y*scale+.09*z)+Z*h*(z+.13*x+rand(-.105,.105))
            c=tint('878862' if detail and z>.5 and x<-.28 else code,val*rand(.86,1.12))
            loop.append(point(p+q,c))
        if z>0:
            for k in range(n):
                faces.append((prev[k-1],prev[k],loop[k],loop[k-1]))
        else:
            faces.append(tuple(reversed(loop)))
        prev=loop
    faces.append(tuple(loop))

def undergrowth(key,detail):
    if key=='rocks':
        stone(Z*.29,1.37,.91,.98,.14,10 if detail else 6,detail,'948c81')
        if detail:
            for i in range(6):
                a=i*1.11
                r=rand(.16,.48)
                stone(axis(a)*rand(.91,1.19)+Z*.39,r,r*.86,r*.83,a,6,False,'a79b86' if i%2 else '686764')
    elif key=='shrub':
        for i in range(12 if detail else 5):
            a=i*2.39
            u=axis(a)
            p=u*rand(.46,1.14)+Z*rand(.98,1.85)
            if detail:
                tube([Z*.47,p*.66,p],[.069,.046,.015],3)
            plume(p,a,.69,.55,.56,'758842',1,7,.18)
            if detail:
                for j in range(6):
                    f=a+1.05*j
                    q=p+axis(f)*.43+Z*rand(-.13,.32)
                    plume(q,f,.35,.26,.27,randColor(j),1,5,.17,.39)
                    if not j%3:
                        plume(q+Z*.25,f,.088,.071,.077,'e2b365',1.36,4)
    elif key=='log':
        tube([Vector(p) for p in [(-2,.08,.68),(-1,.11,.88),(.64,-.23,.89),(1.77,.12,.71)]],[.14,.23,.16,.096],8 if detail else 4)
        for i in range(7 if detail else 3):
            u=axis((1 if i%2 else -1)*rand(.59,1.39))
            p=Vector((rand(-1.14,.74),-.11,.84))
            joint=p+u*.58+Z*.16
            tube([p,joint,joint+u*.46+Z*rand(-.2,.39)],[.104,.059,.009],4)
            if detail:
                tube([joint,joint+u*.19+Z*.33],[.043,.008],3)
    else:
        reed=key=='rush'
        for i in range(35 if detail else 9):
            a=i*2.4
            u,v=axis(a),axis(a+tau/4)
            p=u*rand(.02,.53)+Z*.48
            h=rand(.74,2.18) if reed else rand(.46,1.17)
            w=rand(.027,.071)
            m=p+u*.21+Z*h*.6
            tip=p+Z*h+u*rand(.27,.83)
            col=tint(['87954e','728a43','bca55c','a2ac62'][i%4])
            j=len(verts)
            for q,k in [(p-v*w,.43),(p+v*w,.43),(m-v*w,.91),(m+v*w,.91),(tip,1.48)]:
                point(q,col,k)
            faces.extend([(j,j+1,j+3,j+2),(j+2,j+3,j+4)])
            if detail and not i%5:
                tube([m,tip],[.015,.012],3)
                plume(tip,a,.047,.041,.17,'976137' if reed else 'e5cb86',1,4)

def randColor(i):
    return ['a6af57','8fa545','698b4a','476f42'][i%4]

def build(key,detail):
    global verts,colors,faces,rand,bark,sprigs
    sprigs=anchors.setdefault(key,[]) if detail and key in names[:5]+["shrub"] else None
    verts,colors,faces=[],[],[]
    rand=random.Random(524+names.index(key)).uniform
    bark=tint('785039' if key!='araucaria' else '694a39')
    if names.index(key)>=5:
        undergrowth(key,detail)
    elif key in ('pines','araucaria'):
        conifer(key=='araucaria',detail)
    else:
        broad(key,detail)
    if detail and names.index(key)<5:
        for j in range(6):
            u=axis(j*tau/6)
            tube([Z*1.41+u*.14,Z*.73+u*.41,Z*.38+u*.82],[.074,.16,.031],4)
    mesh=bpy.data.meshes.new(key+(' Near' if detail else ' Mid'))
    mesh.from_pydata(verts,[],faces)
    bm=bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.triangulate(bm,faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate()
    color=mesh.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
    for datum,c in zip(color.data,colors):
        datum.color=(*c,1)
    mesh.materials.append(material)
    obj=bpy.data.objects.new(labels[names.index(key)]+('' if detail else ' • LOD'),mesh)
    scene.collection.objects.link(obj)
    obj.location=((names.index(key)-2)*7.4,0,-.62)
    if names.index(key)>=5:
        obj.location=((names.index(key)-7)*3.65,-16,-.42 if key=='rocks' else -.62)
    obj.hide_render=not detail
    obj.hide_set(not detail)
    mesh.update()
    # Three.js uses Y up. Signed millimetres and sRGB bytes, then uint16 indices.
    data=bytearray(struct.pack('<H',len(mesh.vertices)))
    for vertex,datum in zip(mesh.vertices,color.data):
        x,y,z=vertex.co
        data.extend(struct.pack('<hhhBBB',round(x*1000),round(z*1000),round(-y*1000),
            *(round(v*255) for v in datum.color_srgb[:3])))
    for f in mesh.polygons:
        data.extend(struct.pack('<HHH',*f.vertices))
    print(mesh.name,len(mesh.polygons),len(data))
    return base64.b64encode(data).decode('ascii')

anchors={}
with (root/'src/scene/treePack.ts').open('w',encoding='utf8',newline='\n') as dest:
    dest.write('// Generated by scripts/forest.py in Blender. Mid and near meshes.\nexport const treePack = {\n')
    for key in names:
        pair=[build(key,d) for d in (False,True)]
        dest.write(f'  {key}: ["{pair[0]}",\n    "{pair[1]}"],\n')
    dest.write('} as const;\n')
    dest.write('export const sprays: Record<string, number[][]> = '+json.dumps(anchors,separators=(',',':'))+';\n')

if '--studio' in sys.argv:
    bpy.ops.mesh.primitive_plane_add(size=300,location=(0,0,0))
    ground=bpy.context.object
    mat=bpy.data.materials.new('Arena')
    mat.diffuse_color=(.63,.59,.49,1)
    ground.data.materials.append(mat)
    bpy.ops.object.light_add(type='SUN',location=(-6,-8,14))
    sun=bpy.context.object
    sun.rotation_euler=Vector((.56,.44,-1)).to_track_quat('-Z','Y').to_euler()
    sun.data.energy=3.1
    sun.data.angle=.19
    scene.world.use_nodes=True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.68,.78,.91,1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value=.69
    bpy.ops.object.camera_add(location=(0,-52,16))
    cam=bpy.context.object
    cam.rotation_euler=(Vector((0,0,5.35))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.type='ORTHO'
    cam.data.ortho_scale=39.5
    cam.data.clip_start=43
    scene.camera=cam
    scene.render.engine='CYCLES'
    scene.cycles.samples=5
    scene.cycles.use_denoising=True
    scene.render.resolution_x=1680
    scene.render.resolution_y=720
    scene.render.resolution_percentage=100
    scene.render.filepath='//Bosque.png'
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'Bosque.blend'),compress=True)
    bpy.ops.render.render(write_still=True)
    cam.location=(0,-40,7)
    cam.rotation_euler=(Vector((0,-16,.97))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.clip_start=.1
    cam.data.ortho_scale=18
    scene.render.resolution_y=440
    scene.render.filepath='//Ribera.png'
    bpy.ops.render.render(write_still=True)
