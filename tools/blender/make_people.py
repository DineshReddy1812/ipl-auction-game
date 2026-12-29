"""Generate the auction hall's 3D people with Blender + MPFB (MakeHuman, CC0 assets).

Usage (from a terminal):
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python make_people.py -- OUT_DIR [--render] [--only NAME]

Writes one .glb per character into OUT_DIR (and preview PNGs with --render).
Delegates are posed sitting (forearms forward on the table); the auctioneer stands.
The pose is applied as the rest pose, so the game only has to rotate a few bones
(paddle arm, gavel arm, head) on top of it.
"""
import bpy, sys, os, math
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import people_common as pc
from bl_ext.blender_org.mpfb.services.rigservice import RigService

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = args[0] if args else os.path.join(HERE, "out")
RENDER = "--render" in args
ONLY = args[args.index("--only") + 1] if "--only" in args else None
os.makedirs(OUT, exist_ok=True)


def pheno(gender, age=0.5, muscle=0.5, weight=0.5, height=0.5, asian=0.8, caucasian=0.12, african=0.08, prop=0.6):
    return {"gender": gender, "age": age, "muscle": muscle, "weight": weight, "proportions": prop, "height": height,
            "cupsize": 0.5, "firmness": 0.5, "race": {"asian": asian, "caucasian": caucasian, "african": african}}


# skin_tint darkens the skin texture toward South-Asian tones; hair_tint recolours hair.
# Everyone at the franchise tables wears the team-management jersey: the white T-shirt
# (male_casualsuit06) is recoloured to the team colours in the game (team_tint).
# Mostly men, as at the real tables; a mix of ages, skin tones and overseas coaches.
TEE = ["male_casualsuit06.mhclo", "shoes03.mhclo"]
CAST = [
    {"name": "j_ind_young", "phenotype": pheno(1.0, 0.35, 0.6, 0.5, 0.6), "skin": "young_asian_male.mhmat", "skin_tint": (0.62, 0.47, 0.38),
     "hair": "short02.mhclo", "hair_tint": (0.07, 0.06, 0.06), "eyebrows": "eyebrow007.mhclo", "clothes": TEE, "pose": "sit", "team_tint": True},
    {"name": "j_ind_mid", "phenotype": pheno(1.0, 0.72, 0.45, 0.72, 0.5), "skin": "middleage_asian_male.mhmat", "skin_tint": (0.68, 0.52, 0.42),
     "hair": "short04.mhclo", "hair_tint": (0.24, 0.23, 0.22), "eyebrows": "eyebrow001.mhclo", "clothes": TEE, "pose": "sit", "team_tint": True},
    {"name": "j_ind_b", "phenotype": pheno(1.0, 0.5, 0.55, 0.58, 0.55), "skin": "middleage_asian_male.mhmat", "skin_tint": (0.55, 0.41, 0.33),
     "hair": "short03.mhclo", "hair_tint": (0.06, 0.05, 0.05), "eyebrows": "eyebrow010.mhclo", "clothes": TEE, "pose": "sit", "team_tint": True},
    {"name": "j_for_mid", "phenotype": pheno(1.0, 0.62, 0.5, 0.6, 0.62, asian=0.1, caucasian=0.85, african=0.05), "skin": "middleage_caucasian_male.mhmat",
     "hair": "short01.mhclo", "hair_tint": (0.3, 0.22, 0.16), "eyebrows": "eyebrow001.mhclo", "clothes": TEE, "pose": "sit", "team_tint": True},
    {"name": "j_for_old", "phenotype": pheno(1.0, 0.82, 0.5, 0.55, 0.6, asian=0.05, caucasian=0.9, african=0.05), "skin": "old_caucasian_male.mhmat",
     "hair": "short04.mhclo", "hair_tint": (0.62, 0.6, 0.57), "eyebrows": "eyebrow003.mhclo", "clothes": TEE, "pose": "sit", "team_tint": True},
    {"name": "f_tee", "phenotype": pheno(0.0, 0.4, 0.45, 0.45, 0.45), "skin": "young_asian_female.mhmat", "skin_tint": (0.76, 0.6, 0.5),
     "hair": "long01.mhclo", "hair_tint": (0.08, 0.06, 0.05), "eyebrows": "eyebrow012.mhclo", "eyelashes": "eyelashes02.mhclo",
     "clothes": ["male_casualsuit06.mhclo", "shoes05.mhclo"], "pose": "sit", "team_tint": True},
    {"name": "auctioneer", "phenotype": pheno(0.0, 0.5, 0.45, 0.42, 0.62, asian=0.4, caucasian=0.55, african=0.05), "skin": "young_caucasian_female.mhmat",
     "skin_tint": (0.95, 0.85, 0.78), "hair": "bob02.mhclo", "hair_tint": (0.1, 0.07, 0.05), "eyebrows": "eyebrow012.mhclo", "eyelashes": "eyelashes02.mhclo",
     "clothes": ["female_elegantsuit01.mhclo", "shoes01.mhclo"], "pose": "stand", "outfit_color": (0.93, 0.91, 0.86)},
]


# ---------------- posing (rotations about world axes; character faces -Y, up +Z, its left is +X) ----------------
def rot_world(rig, bone_name, axis, deg):
    pb = rig.pose.bones.get(bone_name)
    if not pb:
        return
    bpy.context.view_layer.update()
    head = pb.head.copy()  # armature space
    R = Matrix.Translation(head) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-head)
    pb.matrix = R @ pb.matrix
    bpy.context.view_layer.update()


def aim(rig, bone_name, target):
    """Rotate a pose bone (about its head) so it points along `target` (armature space)."""
    pb = rig.pose.bones.get(bone_name)
    if not pb:
        return
    bpy.context.view_layer.update()
    cur = (pb.tail - pb.head).normalized()
    q = cur.rotation_difference(Vector(target).normalized())
    head = pb.head.copy()
    R = Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head)
    pb.matrix = R @ pb.matrix
    bpy.context.view_layer.update()


def curl_fingers(rig, deg):
    for f in ("index", "middle", "ring", "pinky"):
        for i in (1, 2, 3):
            for s in ("l", "r"):
                rot_world(rig, f"{f}_0{i}_{s}", 'X', -deg)


SEAT_THIGH_Z = 0.6   # seated: the thigh bones end up this high (sitting on a ~0.5 m seat)


def pose_sit(rig):
    rot_world(rig, "spine_01", 'X', -5)
    for s, sx in (("l", 1), ("r", -1)):
        aim(rig, f"thigh_{s}", (0.07 * sx, -1.0, 0.02))
        aim(rig, f"calf_{s}", (0.02 * sx, 0.06, -1.0))
        aim(rig, f"foot_{s}", (0.0, -1.0, -0.35))
        aim(rig, f"upperarm_{s}", (0.12 * sx, -0.55, -0.83))
        aim(rig, f"lowerarm_{s}", (-0.3 * sx, -0.95, 0.04))
        aim(rig, f"hand_{s}", (-0.25 * sx, -0.97, -0.05))
    curl_fingers(rig, 14)


def pose_stand(rig):
    for s, sx in (("l", 1), ("r", -1)):
        aim(rig, f"upperarm_{s}", (0.16 * sx, -0.12, -0.98))
        aim(rig, f"lowerarm_{s}", (-0.12 * sx, -0.72, -0.68))
        aim(rig, f"hand_{s}", (-0.1 * sx, -0.75, -0.66))
    curl_fingers(rig, 16)


# ---------------- materials / textures ----------------
import numpy as np

TEX_SIZE = {"skin": 1024, "clothes": 512, "hair": 512, "eye": 256, "shoe": 256, "brow": 256}


def base_image_node(m):
    if not m or not m.use_nodes:
        return None, None
    bsdf = next((n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    if not bsdf or not bsdf.inputs['Base Color'].links:
        return bsdf, None
    node = bsdf.inputs['Base Color'].links[0].from_node
    return bsdf, (node if node.bl_idname == 'ShaderNodeTexImage' else None)


def shrink(img, max_px):
    if img and img.size[0] > max_px:
        f = max_px / max(img.size)
        img.scale(max(1, int(img.size[0] * f)), max(1, int(img.size[1] * f)))
        img.pack()


def tint_material(obj, rgb):
    """Multiply the base-colour texture by rgb, baked into a copy of the image (glTF keeps it)."""
    for slot in obj.material_slots:
        bsdf, node = base_image_node(slot.material)
        if not node:
            if bsdf: bsdf.inputs['Base Color'].default_value = (*rgb, 1)
            continue
        img = node.image.copy(); img.name = node.image.name + "_t"
        a = np.empty(len(img.pixels), dtype=np.float32); img.pixels.foreach_get(a)
        a = a.reshape(-1, 4); a[:, 0] *= rgb[0]; a[:, 1] *= rgb[1]; a[:, 2] *= rgb[2]
        img.pixels.foreach_set(a.ravel()); img.update()
        img.pack()  # keep the edited pixels (otherwise Blender reloads the file)
        node.image = img
        # every texture node of this material that used the old image (alpha too) -> new image
        for n in slot.material.node_tree.nodes:
            if n.bl_idname == 'ShaderNodeTexImage' and n.image and n.image.name == img.name[:-2]:
                n.image = img


def plain_outfit(obj, rgb):
    """Replace a clothing texture with a solid colour."""
    for slot in obj.material_slots:
        bsdf, node = base_image_node(slot.material)
        if not bsdf: continue
        for l in list(bsdf.inputs['Base Color'].links):
            slot.material.node_tree.links.remove(l)
        bsdf.inputs['Base Color'].default_value = (*rgb, 1)
        bsdf.inputs['Roughness'].default_value = 0.55


def shrink_all(spec):
    hair = spec["hair"].split(".")[0]
    for img in bpy.data.images:
        n = img.name.lower()
        if 'skin' in n or 'diffuse3' in n or 'male_diffuse' in n or 'female_diffuse' in n or 'litsphere' in n:
            size = TEX_SIZE["skin"]
        elif 'eye' in n and 'lash' not in n and 'brow' not in n: size = TEX_SIZE["eye"]
        elif 'shoe' in n: size = TEX_SIZE["shoe"]
        elif 'brow' in n or 'lash' in n: size = TEX_SIZE["brow"]
        elif hair in n: size = TEX_SIZE["hair"]
        else: size = TEX_SIZE["clothes"] if img.size[0] < 4000 else 512
        shrink(img, size)


def drop_normal_maps():
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        for n in list(m.node_tree.nodes):
            if n.bl_idname == 'ShaderNodeNormalMap':
                for l in list(n.outputs[0].links):
                    m.node_tree.links.remove(l)


# ---------------- build one character ----------------
def build(spec):
    pc.clear_scene()
    body, rig = pc.build_human(spec)
    children = [o for o in rig.children_recursive if o.type == 'MESH']
    drop_normal_maps()
    shrink_all(spec)
    proxy = [o for o in children if 'male_generic' in o.name or 'female_generic' in o.name]
    for o in children:
        n = o.name
        if spec.get("skin_tint") and o == body:
            tint_material(o, spec["skin_tint"])
        if spec.get("hair_tint") and spec["hair"].split(".")[0] in n:
            tint_material(o, spec["hair_tint"])
        if spec.get("outfit_color") and spec["clothes"][0].split(".")[0] in n:
            plain_outfit(o, spec["outfit_color"])

    # pose, then make it the rest pose (meshes keep the posed shape, bones the posed rest)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    (pose_sit if spec["pose"] == "sit" else pose_stand)(rig)
    bpy.context.view_layer.update()
    drop = (rig.pose.bones["thigh_l"].head.z - SEAT_THIGH_Z) if spec["pose"] == "sit" else 0.0
    bpy.ops.object.mode_set(mode='OBJECT')
    RigService.apply_pose_as_rest_pose(rig)
    bpy.context.view_layer.update()

    # origin: seated -> pelvis above (0,0); standing -> feet on the floor
    pelvis = rig.matrix_world @ rig.data.bones["pelvis"].head_local
    rig.location -= Vector((pelvis.x, pelvis.y, drop))
    bpy.context.view_layer.update()

    # lighter mesh: hide what the clothes cover (MPFB masks) and decimate
    for o in children:
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            if m.type == 'MASK':
                try: bpy.ops.object.modifier_apply(modifier=m.name)
                except RuntimeError: pass
        if len(o.data.polygons) > 3000:
            d = o.modifiers.new("dec", 'DECIMATE'); d.ratio = 0.45
            # decimate must come before the armature modifier to be applied
            while o.modifiers[0] != d:
                bpy.ops.object.modifier_move_up(modifier=d.name)
            bpy.ops.object.modifier_apply(modifier=d.name)
    return body, rig


def export(spec, rig):
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    for o in rig.children_recursive: o.select_set(True)
    path = os.path.join(OUT, spec["name"] + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_skins=True, export_animations=False, export_image_format='WEBP', export_image_quality=80, export_yup=True)
    return path


def render_preview(spec, rig, side=False):
    scene = bpy.context.scene
    cam_d = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_d); scene.collection.objects.link(cam)
    h = 0.95 if spec["pose"] == "sit" else 1.1
    if side:
        cam.location = (3.2, -0.6, h); cam.rotation_euler = (math.radians(88), 0, math.radians(100))
    else:
        cam.location = (0.0, -3.2, h); cam.rotation_euler = (math.radians(88), 0, 0)
    cam_d.lens = 50; scene.camera = cam
    for loc, en in [((2, -3, 3), 900), ((-3, -2, 2), 400), ((1, 3, 3), 300)]:
        ld = bpy.data.lights.new("l", 'AREA'); ld.energy = en; ld.size = 3
        lo = bpy.data.objects.new("l", ld); lo.location = loc; scene.collection.objects.link(lo)
        c = lo.constraints.new('TRACK_TO'); c.target = rig
    w = bpy.data.worlds.new("w"); scene.world = w
    try:
        w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.06, 0.1, 1)
    except Exception:
        pass
    # a box "chair" + "table" for scale
    if spec["pose"] == "sit":
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.05, 0.47)); s = bpy.context.object; s.scale = (0.5, 0.5, 0.06)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.65, 0.77)); t = bpy.context.object; t.scale = (1.2, 0.9, 0.06)
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 560; scene.render.resolution_y = 700
    scene.render.filepath = os.path.join(OUT, spec["name"] + ("_side" if side else "") + ".png")
    bpy.ops.render.render(write_still=True)


for spec in CAST:
    if ONLY and spec["name"] != ONLY:
        continue
    body, rig = build(spec)
    if RENDER:
        render_preview(spec, rig)
        render_preview(spec, rig, side=True)
        for o in list(bpy.data.objects):
            if o.type in ('CAMERA', 'LIGHT') or o.name.startswith('Cube'):
                bpy.data.objects.remove(o)
    p = export(spec, rig)
    print("EXPORTED", spec["name"], os.path.getsize(p) // 1024, "KB",
          "tris", sum(len(o.data.polygons) for o in rig.children_recursive if o.type == 'MESH'))
