"""Shared helpers for generating the game's 3D people with Blender + MPFB (MakeHuman).

Run through make_people.py with Blender in background mode, e.g.
  blender -b --factory-startup? (no: MPFB must load) -> see make_people.py
All MakeHuman system assets used here are CC0.
"""
import bpy
import math
from bl_ext.blender_org.mpfb.services.humanservice import HumanService


def clear_scene():
    bpy.ops.wm.read_homefile(use_empty=True)
    for c in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
        for item in list(c):
            c.remove(item)


def build_human(spec):
    """spec: dict with name, phenotype, skin, hair, eyebrows, clothes(list), eyes_mat, proxy."""
    info = HumanService._create_default_human_info_dict()
    info["name"] = spec["name"]
    info["phenotype"] = spec["phenotype"]
    info["rig"] = "game_engine"
    info["eyes"] = "low-poly.mhclo"
    info["eyebrows"] = spec.get("eyebrows", "eyebrow001.mhclo")
    info["eyelashes"] = spec.get("eyelashes", "eyelashes01.mhclo")
    info["hair"] = spec.get("hair", "")
    info["proxy"] = spec.get("proxy", "")
    info["clothes"] = spec["clothes"]
    info["skin_mhmat"] = spec["skin"]
    info["skin_material_type"] = "GAMEENGINE"
    info["eyes_material_type"] = "GAMEENGINE"
    info["clothes_material_type"] = "GAMEENGINE"
    settings = HumanService.get_default_deserialization_settings()
    settings["subdiv_levels"] = 0
    settings["load_clothes"] = True
    settings["material_instances"] = "NEVER"
    settings["override_clothes_model"] = "GAMEENGINE"
    settings["override_eyes_model"] = "GAMEENGINE"
    basemesh = HumanService.deserialize_from_dict(info, settings)
    rig = basemesh.parent
    return basemesh, rig


def describe(rig):
    out = []
    for o in rig.children_recursive:
        if o.type == 'MESH':
            mats = [s.material.name if s.material else '-' for s in o.material_slots]
            mods = [m.type for m in o.modifiers]
            out.append(f"  {o.name}: verts={len(o.data.vertices)} mats={mats} mods={mods}")
    return "\n".join(out)
