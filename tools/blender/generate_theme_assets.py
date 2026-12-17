"""Procedural low-poly asset factory for the Ashen Covenant theme.

Run:
  blender --background --factory-startup --python tools/blender/generate_theme_assets.py

Outputs GLB models into public/themes/ashen/models/. Characters are rigged and
carry Idle/Walk/Attack/Cast actions. Materials use semantic role names
(C_Body, C_Accent, ... for characters; P_Wood, P_Glow, ... for props) so the
runtime skin manager can recolor them per class/zone palette.
"""

from __future__ import annotations

import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "public", "themes", "ashen", "models")

ROLE_COLORS = {
    "C_Body": "#49525f",
    "C_Dark": "#222832",
    "C_Accent": "#ff9a3c",
    "C_Skin": "#c89a7a",
    "C_Metal": "#a7b2c2",
    "C_Eye": "#ffd27a",
    "C_Cloak": "#3b2a2f",
    "C_Weapon": "#cdd6e4",
    "C_Wood": "#6a4a2f",
    "P_Wood": "#5a3b25",
    "P_DarkWood": "#2e1e15",
    "P_Stone": "#5d5b62",
    "P_DarkStone": "#302e35",
    "P_Metal": "#6f7784",
    "P_DarkMetal": "#252a33",
    "P_Cloth": "#5c3038",
    "P_Leather": "#4a3122",
    "P_Glow": "#ff9a3c",
    "P_Accent": "#ff9a3c",
    "P_Light": "#ffd59a",
    "P_Glass": "#77b6c9",
}


# ───────────────────────────── basic helpers ─────────────────────────────


def hex_rgb(hex_color: str):
    h = hex_color.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def material(name: str, *, metallic: float = 0.0, roughness: float = 0.7, emission: str | None = None, emission_strength: float = 0.0):
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    col = ROLE_COLORS.get(name, "#808080")
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    rgb = hex_rgb(col)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if name in ("C_Accent", "C_Eye", "P_Glow", "P_Accent", "P_Light"):
        bsdf.inputs["Emission Color"].default_value = (*hex_rgb(emission or col), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength or (3.0 if name in ("C_Eye", "P_Light") else 1.8)
    elif emission:
        bsdf.inputs["Emission Color"].default_value = (*hex_rgb(emission), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength or 1.0
    return m


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24


def select_only(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_transform(obj):
    select_only(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def add_vg(obj, bone):
    if not bone:
        return
    vg = obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")


def box(name, loc, size, mat, rot=(0, 0, 0), bone=None, do_smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    add_vg(obj, bone)
    if do_smooth:
        smooth(obj)
    return obj


def ico(name, loc, radii, mat, rot=(0, 0, 0), bone=None, subdivisions=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=1.0, location=loc, rotation=rot)
    obj = bpy.context.object
    obj.name = name
    obj.scale = radii
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    add_vg(obj, bone)
    smooth(obj)
    return obj


def cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), bone=None, vertices=10, radius2=None, do_smooth=True):
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices,
        radius1=radius,
        radius2=radius if radius2 is None else radius2,
        depth=depth,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.object
    obj.name = name
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    add_vg(obj, bone)
    if do_smooth:
        smooth(obj)
    return obj


def cone(name, loc, radius, depth, mat, rot=(0, 0, 0), bone=None, vertices=8, radius2=0.02):
    return cyl(name, loc, radius, depth, mat, rot=rot, bone=bone, vertices=vertices, radius2=radius2)


def torus(name, loc, major, minor, mat, rot=(0, 0, 0), bone=None, major_segments=18, minor_segments=6, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major,
        minor_radius=minor,
        major_segments=major_segments,
        minor_segments=minor_segments,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    add_vg(obj, bone)
    smooth(obj)
    return obj


def limb(name, a, b, r1, r2, mat, bone=None, vertices=8):
    av, bv = Vector(a), Vector(b)
    v = bv - av
    length = max(0.001, v.length)
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices,
        radius1=r1,
        radius2=r2,
        depth=length,
        location=(av + bv) * 0.5,
    )
    obj = bpy.context.object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = v.to_track_quat("Z", "Y")
    apply_transform(obj)
    if mat:
        obj.data.materials.append(mat)
    add_vg(obj, bone)
    smooth(obj)
    return obj


def join_objects(objs, name, *, bevel=0.0, rig=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    obj = bpy.context.object
    obj.name = name
    obj.data.name = name
    apply_transform(obj)
    if bevel > 0:
        mod = obj.modifiers.new("EdgeBevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(35)
        select_only(obj)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if rig:
        obj.parent = rig
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = rig
    return obj


# ───────────────────────────── rig helpers ─────────────────────────────


def make_armature(name, bones):
    data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(arm)
    select_only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    for bname, parent, head, tail in bones:
        eb = data.edit_bones.new(bname)
        eb.head = head
        eb.tail = tail
        if parent:
            eb.parent = data.edit_bones[parent]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.animation_data_create()
    return arm


def bake_action(arm, name, frames, fn):
    """Samples a full-body pose function over [0,1] into a named action."""
    arm.animation_data.action = None
    action = bpy.data.actions.new(name)
    arm.animation_data.action = action
    bones = arm.pose.bones
    for pb in bones:
        pb.rotation_mode = "XYZ"
    for f in range(frames + 1):
        t = f / frames
        for pb in bones:
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
        fn(t, bones)
        for pb in bones:
            pb.keyframe_insert("rotation_euler", frame=f + 1)
    action.use_fake_user = True
    arm.animation_data.action = None
    return action


def r(bones, bone, x=0.0, y=0.0, z=0.0):
    pb = bones.get(bone)
    if pb is None:
        return
    pb.rotation_euler = (x, y, z)


def wave(t, freq=1.0, phase=0.0):
    return math.sin((t * freq + phase) * math.tau)


def pulse(t, a, b):
    if t <= a or t >= b:
        return 0.0
    return math.sin(((t - a) / (b - a)) * math.pi)


def humanoid_actions(arm, *, stride=0.58, arm_swing=0.48, heavy=False):
    def idle(t, b):
        s = wave(t, 1.0)
        s2 = wave(t, 1.0, 0.25)
        r(b, "chest", x=0.025 * s, z=0.018 * s2)
        r(b, "spine", x=0.018 * s)
        r(b, "head", z=0.07 * s2, x=0.012 * s)
        r(b, "upper_arm.L", x=0.03 * s, z=0.025 * s2)
        r(b, "upper_arm.R", x=-0.03 * s, z=-0.025 * s2)
        r(b, "forearm.L", x=-0.06 + 0.02 * s)
        r(b, "forearm.R", x=-0.06 - 0.02 * s)

    def walk(t, b):
        s = wave(t)
        c = wave(t, 1.0, 0.25)
        r(b, "thigh.L", x=stride * s)
        r(b, "thigh.R", x=-stride * s)
        r(b, "shin.L", x=max(0.0, -s) * 0.65)
        r(b, "shin.R", x=max(0.0, s) * 0.65)
        r(b, "foot.L", x=-0.12 * s)
        r(b, "foot.R", x=0.12 * s)
        r(b, "pelvis", z=0.04 * s, y=0.06 * s)
        r(b, "spine", x=0.06, z=-0.05 * s)
        r(b, "chest", x=0.04, z=0.08 * s, y=-0.06 * s)
        r(b, "head", x=-0.03, z=-0.04 * s)
        r(b, "upper_arm.L", x=-arm_swing * s, z=0.08)
        r(b, "upper_arm.R", x=arm_swing * s, z=-0.08)
        r(b, "forearm.L", x=-0.28 - 0.18 * max(0.0, -s))
        r(b, "forearm.R", x=-0.28 - 0.18 * max(0.0, s))

    def attack(t, b):
        wind = pulse(t, 0.0, 0.5)
        hit = pulse(t, 0.32, 0.86)
        follow = pulse(t, 0.55, 1.0)
        r(b, "upper_arm.R", x=0.95 * wind - (2.25 if heavy else 2.0) * hit + 0.25 * follow, z=-0.25 * hit)
        r(b, "forearm.R", x=-0.75 * wind - 0.25 * hit)
        r(b, "hand.R", x=-0.3 * hit)
        r(b, "upper_arm.L", x=0.35 * hit - 0.2 * wind, z=0.2 * hit)
        r(b, "forearm.L", x=-0.4 * hit)
        r(b, "chest", x=0.16 * hit + 0.05 * wind, y=-0.5 * hit + 0.25 * wind)
        r(b, "spine", x=0.08 * hit, y=-0.2 * hit + 0.1 * wind)
        r(b, "head", y=0.25 * hit - 0.12 * wind)
        r(b, "thigh.L", x=-0.22 * hit)
        r(b, "thigh.R", x=0.28 * hit)
        r(b, "shin.R", x=0.18 * hit)

    def cast(t, b):
        raise_amt = pulse(t, 0.0, 0.95)
        r(b, "upper_arm.L", x=-1.55 * raise_amt, z=0.22 * raise_amt)
        r(b, "upper_arm.R", x=-1.55 * raise_amt, z=-0.22 * raise_amt)
        r(b, "forearm.L", x=-0.45 * raise_amt)
        r(b, "forearm.R", x=-0.45 * raise_amt)
        r(b, "hand.L", x=-0.2 * raise_amt)
        r(b, "hand.R", x=-0.2 * raise_amt)
        r(b, "chest", x=-0.14 * raise_amt)
        r(b, "spine", x=-0.06 * raise_amt)
        r(b, "head", x=0.16 * raise_amt)
        r(b, "thigh.L", x=-0.08 * raise_amt)
        r(b, "thigh.R", x=0.08 * raise_amt)

    bake_action(arm, "Idle", 48, idle)
    bake_action(arm, "Walk", 24, walk)
    bake_action(arm, "Attack", 20, attack)
    bake_action(arm, "Cast", 24, cast)


# ───────────────────────────── humanoid factory ─────────────────────────────


def humanoid_bones(s, bulk):
    sx = (0.35 if bulk else 0.32) * s
    hx = (0.19 if bulk else 0.16) * s
    bones = [
        ("root", None, (0, 0, 0), (0, 0, 0.18 * s)),
        ("pelvis", "root", (0, 0, 0.90 * s), (0, 0, 1.08 * s)),
        ("spine", "pelvis", (0, 0, 1.08 * s), (0, 0, 1.35 * s)),
        ("chest", "spine", (0, 0, 1.35 * s), (0, 0, 1.62 * s)),
        ("head", "chest", (0, 0, 1.62 * s), (0, 0, 1.96 * s)),
        ("upper_arm.L", "chest", (sx, 0, 1.56 * s), (sx + 0.05 * s, 0, 1.26 * s)),
        ("forearm.L", "upper_arm.L", (sx + 0.05 * s, 0, 1.26 * s), (sx + 0.05 * s, 0, 0.98 * s)),
        ("hand.L", "forearm.L", (sx + 0.05 * s, 0, 0.98 * s), (sx + 0.05 * s, 0, 0.84 * s)),
        ("upper_arm.R", "chest", (-sx, 0, 1.56 * s), (-sx - 0.05 * s, 0, 1.26 * s)),
        ("forearm.R", "upper_arm.R", (-sx - 0.05 * s, 0, 1.26 * s), (-sx - 0.05 * s, 0, 0.98 * s)),
        ("hand.R", "forearm.R", (-sx - 0.05 * s, 0, 0.98 * s), (-sx - 0.05 * s, 0, 0.84 * s)),
        ("thigh.L", "pelvis", (hx, 0, 0.92 * s), (hx, 0, 0.50 * s)),
        ("shin.L", "thigh.L", (hx, 0, 0.50 * s), (hx, 0, 0.12 * s)),
        ("foot.L", "shin.L", (hx, 0, 0.12 * s), (hx, -0.20 * s, 0.06 * s)),
        ("thigh.R", "pelvis", (-hx, 0, 0.92 * s), (-hx, 0, 0.50 * s)),
        ("shin.R", "thigh.R", (-hx, 0, 0.50 * s), (-hx, 0, 0.12 * s)),
        ("foot.R", "shin.R", (-hx, 0, 0.12 * s), (-hx, -0.20 * s, 0.06 * s)),
    ]
    return bones


def build_body(kind, s, bulk):
    """Builds shared body, limbs and armor. Returns (objs, sx, hx)."""
    M = {k: material(k, metallic=0.75 if k in ("C_Metal", "C_Weapon") else 0.0, roughness=0.38 if k in ("C_Metal", "C_Weapon") else 0.72) for k in ROLE_COLORS if k.startswith("C_")}
    objs = []
    sx = (0.35 if bulk else 0.32) * s
    hx = (0.19 if bulk else 0.16) * s
    wb = 1.24 if bulk else 1.0

    # torso core
    objs.append(ico("torso", (0, 0, 1.36 * s), (0.26 * s * wb, 0.18 * s * (1.2 if bulk else 1.0), 0.34 * s), M["C_Body"], bone="chest"))
    objs.append(ico("abdomen", (0, 0, 1.12 * s), (0.21 * s * wb, 0.16 * s, 0.18 * s), M["C_Dark"], bone="spine"))
    objs.append(ico("pelvis", (0, 0, 0.94 * s), (0.24 * s * wb, 0.18 * s, 0.16 * s), M["C_Dark"], bone="pelvis"))
    objs.append(cyl("belt", (0, 0, 1.04 * s), 0.255 * s * wb, 0.085 * s, M["C_Metal"], bone="pelvis", vertices=12))
    objs.append(box("buckle", (0, -0.19 * s * wb, 1.04 * s), (0.11 * s, 0.05 * s, 0.10 * s), M["C_Accent"], bone="pelvis"))

    # chest plate / trim
    if kind in ("breacher", "warden", "brute", "boss"):
        objs.append(box("breastplate", (0, -0.185 * s * wb, 1.38 * s), (0.36 * s * wb, 0.07 * s, 0.30 * s), M["C_Metal"], bone="chest"))
        objs.append(box("chest_rune", (0, -0.228 * s * wb, 1.40 * s), (0.09 * s, 0.025 * s, 0.16 * s), M["C_Accent"], bone="chest"))
    elif kind in ("netrunner", "cultist"):
        objs.append(box("tabard_top", (0, -0.19 * s, 1.36 * s), (0.22 * s, 0.045 * s, 0.34 * s), M["C_Cloak"], bone="chest"))
        objs.append(box("tabard_rune", (0, -0.222 * s, 1.38 * s), (0.06 * s, 0.02 * s, 0.20 * s), M["C_Accent"], bone="chest"))
    else:
        objs.append(box("harness", (0, -0.19 * s, 1.38 * s), (0.10 * s, 0.055 * s, 0.36 * s), M["C_Leather" if "C_Leather" in M else "C_Dark"], rot=(0, 0, 0.55), bone="chest"))
        objs.append(box("harness2", (0, -0.19 * s, 1.38 * s), (0.10 * s, 0.055 * s, 0.36 * s), M["C_Leather" if "C_Leather" in M else "C_Dark"], rot=(0, 0, -0.55), bone="chest"))

    # robe / skirt / cloak
    if kind in ("netrunner", "cultist"):
        objs.append(cyl("robe", (0, 0.02 * s, 0.58 * s), 0.40 * s, 0.88 * s, M["C_Cloak"], bone="pelvis", vertices=12, radius2=0.22 * s))
        objs.append(box("robe_front", (0, -0.29 * s, 0.62 * s), (0.15 * s, 0.035 * s, 0.72 * s), M["C_Body"], bone="pelvis"))
        objs.append(box("robe_trim", (0, -0.315 * s, 0.62 * s), (0.055 * s, 0.015 * s, 0.68 * s), M["C_Accent"], bone="pelvis"))
    elif kind == "operative":
        objs.append(box("coat_tail", (0, 0.19 * s, 0.78 * s), (0.38 * s, 0.05 * s, 0.70 * s), M["C_Cloak"], rot=(-0.12, 0, 0), bone="pelvis"))
        objs.append(box("coat_sideL", (0.23 * s, 0.06 * s, 0.78 * s), (0.06 * s, 0.32 * s, 0.70 * s), M["C_Cloak"], bone="pelvis"))
        objs.append(box("coat_sideR", (-0.23 * s, 0.06 * s, 0.78 * s), (0.06 * s, 0.32 * s, 0.70 * s), M["C_Cloak"], bone="pelvis"))
    elif kind in ("boss", "guardian"):
        objs.append(box("boss_cloak", (0, 0.24 * s, 1.10 * s), (0.62 * s, 0.06 * s, 1.25 * s), M["C_Cloak"], rot=(-0.10, 0, 0), bone="chest"))
        objs.append(box("boss_cloak_edge", (0, 0.275 * s, 0.58 * s), (0.66 * s, 0.03 * s, 0.12 * s), M["C_Accent"], bone="chest"))

    # legs
    for side, sgn in (("L", 1), ("R", -1)):
        x = sgn * hx
        thigh_mat = M["C_Dark"] if kind in ("breacher", "warden", "brute", "boss") else M["C_Body"]
        objs.append(limb(f"thigh.{side}", (x, 0, 0.92 * s), (x, 0, 0.50 * s), 0.115 * s * (1.2 if bulk else 1.0), 0.095 * s * (1.15 if bulk else 1.0), thigh_mat, bone=f"thigh.{side}", vertices=8))
        objs.append(ico(f"knee.{side}", (x, -0.035 * s, 0.50 * s), (0.105 * s, 0.105 * s, 0.095 * s), M["C_Metal"], bone=f"shin.{side}", subdivisions=1))
        objs.append(limb(f"shin.{side}", (x, 0, 0.49 * s), (x, 0, 0.14 * s), 0.09 * s * (1.15 if bulk else 1.0), 0.072 * s, M["C_Dark"], bone=f"shin.{side}", vertices=8))
        objs.append(box(f"boot.{side}", (x, -0.055 * s, 0.08 * s), (0.18 * s * (1.18 if bulk else 1.0), 0.31 * s, 0.15 * s), M["C_Dark"], bone=f"foot.{side}"))
        objs.append(box(f"boot_plate.{side}", (x, -0.14 * s, 0.115 * s), (0.185 * s * (1.18 if bulk else 1.0), 0.17 * s, 0.06 * s), M["C_Metal"], bone=f"foot.{side}"))

    # arms
    for side, sgn in (("L", 1), ("R", -1)):
        sh = sgn * sx
        hx_arm = sgn * (sx + 0.05 * s)
        arm_mat = M["C_Skin"] if kind in ("corrupted", "minion") else M["C_Body"]
        objs.append(limb(f"upper_arm.{side}", (sh, 0, 1.56 * s), (hx_arm, 0, 1.27 * s), 0.095 * s * (1.2 if bulk else 1.0), 0.082 * s, arm_mat, bone=f"upper_arm.{side}", vertices=8))
        objs.append(limb(f"forearm.{side}", (hx_arm, 0, 1.26 * s), (hx_arm, 0, 0.99 * s), 0.083 * s * (1.18 if bulk else 1.0), 0.064 * s, M["C_Dark"], bone=f"forearm.{side}", vertices=8))
        objs.append(ico(f"hand.{side}", (hx_arm, 0, 0.89 * s), (0.085 * s * (1.2 if bulk else 1.0), 0.08 * s, 0.085 * s), M["C_Skin"] if kind in ("corrupted", "minion") else M["C_Dark"], bone=f"hand.{side}", subdivisions=1))
        if kind in ("breacher", "warden", "brute", "boss"):
            objs.append(ico(f"pauldron.{side}", (sh, 0, 1.58 * s), (0.19 * s * (1.25 if bulk else 1.0), 0.19 * s, 0.14 * s), M["C_Metal"], bone=f"upper_arm.{side}", subdivisions=2))
            objs.append(ico(f"pauldron_cap.{side}", (sh + sgn * 0.06 * s, 0, 1.64 * s), (0.10 * s, 0.12 * s, 0.08 * s), M["C_Accent"], bone=f"upper_arm.{side}", subdivisions=1))
            objs.append(box(f"bracer.{side}", (hx_arm, 0, 1.08 * s), (0.16 * s, 0.17 * s, 0.22 * s), M["C_Metal"], bone=f"forearm.{side}"))
        elif kind in ("netrunner", "cultist"):
            objs.append(cyl(f"sleeve.{side}", (hx_arm, 0, 1.18 * s), 0.11 * s, 0.32 * s, M["C_Cloak"], bone=f"upper_arm.{side}", vertices=8, radius2=0.16 * s))
            objs.append(cyl(f"cuff.{side}", (hx_arm, 0, 1.0 * s), 0.09 * s, 0.14 * s, M["C_Body"], bone=f"forearm.{side}", vertices=8, radius2=0.12 * s))
        else:
            objs.append(box(f"shoulder_guard.{side}", (sh, 0, 1.57 * s), (0.17 * s, 0.19 * s, 0.12 * s), M["C_Dark"] if kind == "operative" else M["C_Metal"], bone=f"upper_arm.{side}"))
            if kind == "operative":
                objs.append(box(f"glove.{side}", (hx_arm, 0, 0.94 * s), (0.115 * s, 0.115 * s, 0.17 * s), M["C_Cloak"], bone=f"forearm.{side}"))

    # neck
    objs.append(cyl("neck", (0, 0, 1.64 * s), 0.075 * s, 0.13 * s, M["C_Skin"] if kind not in ("netrunner", "cultist", "boss") else M["C_Dark"], bone="chest", vertices=8))
    return objs, M, sx, hx


def build_head(kind, objs, M, s):
    hx = 0
    if kind == "breacher":
        objs.append(ico("helm", (0, 0, 1.85 * s), (0.20 * s, 0.21 * s, 0.22 * s), M["C_Metal"], bone="head"))
        objs.append(box("visor", (0, -0.195 * s, 1.855 * s), (0.27 * s, 0.055 * s, 0.06 * s), M["C_Eye"], bone="head"))
        objs.append(box("brow", (0, -0.17 * s, 1.95 * s), (0.31 * s, 0.12 * s, 0.065 * s), M["C_Metal"], bone="head"))
        objs.append(box("crest", (0, 0.0, 2.095 * s), (0.065 * s, 0.32 * s, 0.17 * s), M["C_Accent"], bone="head"))
        for sgn in (-1, 1):
            objs.append(box(f"cheek{sgn}", (sgn * 0.17 * s, -0.06 * s, 1.76 * s), (0.075 * s, 0.19 * s, 0.22 * s), M["C_Metal"], bone="head"))
            objs.append(cyl(f"vent{sgn}", (sgn * 0.16 * s, 0.10 * s, 1.82 * s), 0.07 * s, 0.18 * s, M["C_Dark"], bone="head", vertices=8))
        objs.append(box("respirator", (0, -0.20 * s, 1.75 * s), (0.16 * s, 0.11 * s, 0.10 * s), M["C_Dark"], bone="head"))
        objs.append(box("resp_glow", (0, -0.26 * s, 1.75 * s), (0.09 * s, 0.025 * s, 0.04 * s), M["C_Accent"], bone="head"))
    elif kind == "warden":
        objs.append(ico("face", (0, -0.015 * s, 1.83 * s), (0.17 * s, 0.17 * s, 0.20 * s), M["C_Skin"], bone="head"))
        objs.append(ico("hair", (0, 0.04 * s, 1.91 * s), (0.18 * s, 0.16 * s, 0.15 * s), M["C_Dark"], bone="head"))
        objs.append(torus("circlet", (0, 0, 1.925 * s), 0.18 * s, 0.022 * s, M["C_Accent"], bone="head", major_segments=16))
        objs.append(ico("gem", (0, -0.17 * s, 1.93 * s), (0.035 * s, 0.03 * s, 0.04 * s), M["C_Accent"], bone="head", subdivisions=1))
        objs.append(box("mask", (0, -0.145 * s, 1.76 * s), (0.21 * s, 0.08 * s, 0.12 * s), M["C_Dark"], bone="head"))
        for sgn in (-1, 1):
            objs.append(box(f"eye{sgn}", (sgn * 0.07 * s, -0.175 * s, 1.86 * s), (0.065 * s, 0.03 * s, 0.03 * s), M["C_Eye"], bone="head"))
    elif kind in ("netrunner", "cultist", "operative"):
        objs.append(ico("hood", (0, 0.015 * s, 1.84 * s), (0.23 * s, 0.24 * s, 0.25 * s), M["C_Cloak"], bone="head"))
        objs.append(ico("hood_peak", (0, 0.12 * s, 2.0 * s), (0.11 * s, 0.17 * s, 0.15 * s), M["C_Cloak"], bone="head"))
        objs.append(ico("face_shadow", (0, -0.125 * s, 1.82 * s), (0.145 * s, 0.095 * s, 0.155 * s), M["C_Dark"], bone="head"))
        for sgn in (-1, 1):
            objs.append(box(f"eye{sgn}", (sgn * 0.065 * s, -0.225 * s, 1.855 * s), (0.06 * s, 0.025 * s, 0.03 * s), M["C_Eye"], bone="head"))
        if kind == "netrunner":
            objs.append(torus("hood_band", (0, -0.01 * s, 1.92 * s), 0.205 * s, 0.018 * s, M["C_Accent"], rot=(0.12, 0, 0), bone="head", major_segments=16))
        elif kind == "cultist":
            objs.append(box("mask", (0, -0.205 * s, 1.76 * s), (0.19 * s, 0.075 * s, 0.15 * s), M["C_Metal"], bone="head"))
            for i in range(3):
                objs.append(box(f"grill{i}", (0, -0.25 * s, 1.71 * s + i * 0.052 * s), (0.16 * s, 0.025 * s, 0.022 * s), M["C_Accent"], bone="head"))
        else:
            objs.append(box("mask", (0, -0.205 * s, 1.74 * s), (0.18 * s, 0.07 * s, 0.12 * s), M["C_Metal"], bone="head"))
    elif kind == "corrupted":
        objs.append(ico("face", (0, -0.015 * s, 1.83 * s), (0.17 * s, 0.17 * s, 0.20 * s), M["C_Skin"], bone="head"))
        objs.append(ico("lump", (0.09 * s, 0.06 * s, 1.94 * s), (0.09 * s, 0.10 * s, 0.08 * s), M["C_Dark"], bone="head"))
        for sgn in (-1, 1):
            objs.append(ico(f"eye{sgn}", (sgn * 0.07 * s, -0.165 * s, 1.86 * s), (0.038 * s, 0.035 * s, 0.042 * s), M["C_Eye"], bone="head", subdivisions=1))
        objs.append(box("mouth", (0, -0.16 * s, 1.73 * s), (0.15 * s, 0.06 * s, 0.065 * s), M["C_Dark"], bone="head"))
        for i in range(4):
            objs.append(cone(f"tooth{i}", (-0.06 * s + i * 0.04 * s, -0.20 * s, 1.715 * s), 0.025 * s, 0.09 * s, M["C_Accent"], rot=(math.pi, 0, 0), bone="head", vertices=5))
        for i in range(4):
            objs.append(cone(f"back_spike{i}", ((i - 1.5) * 0.1 * s, 0.18 * s, 1.85 * s + (i % 2) * 0.07 * s), 0.06 * s, 0.24 * s, M["C_Dark"], rot=(-0.7, 0, (i - 1.5) * 0.2), bone="head", vertices=6))
    elif kind == "brute":
        objs.append(ico("helm", (0, 0, 1.85 * s), (0.22 * s, 0.23 * s, 0.23 * s), M["C_Metal"], bone="head"))
        objs.append(box("brow", (0, -0.18 * s, 1.94 * s), (0.35 * s, 0.11 * s, 0.075 * s), M["C_Metal"], bone="head"))
        objs.append(box("visor", (0, -0.205 * s, 1.855 * s), (0.25 * s, 0.055 * s, 0.055 * s), M["C_Eye"], bone="head"))
        objs.append(box("jaw", (0, -0.16 * s, 1.72 * s), (0.31 * s, 0.16 * s, 0.13 * s), M["C_Dark"], bone="head"))
        objs.append(box("jaw_glow", (0, -0.25 * s, 1.72 * s), (0.20 * s, 0.025 * s, 0.035 * s), M["C_Accent"], bone="head"))
        for sgn in (-1, 1):
            objs.append(cone(f"horn{sgn}", (sgn * 0.25 * s, 0, 1.98 * s), 0.075 * s, 0.34 * s, M["C_Dark"], rot=(0, sgn * 0.75, 0), bone="head", vertices=7))
    elif kind == "boss":
        objs.append(ico("helm", (0, 0.02 * s, 1.86 * s), (0.21 * s, 0.22 * s, 0.23 * s), M["C_Dark"], bone="head"))
        objs.append(box("faceplate", (0, -0.18 * s, 1.84 * s), (0.29 * s, 0.09 * s, 0.28 * s), M["C_Metal"], bone="head"))
        for sgn in (-1, 1):
            objs.append(box(f"eye{sgn}", (sgn * 0.075 * s, -0.235 * s, 1.88 * s), (0.07 * s, 0.03 * s, 0.035 * s), M["C_Eye"], bone="head"))
            objs.append(cone(f"horn_base{sgn}", (sgn * 0.22 * s, 0, 2.0 * s), 0.085 * s, 0.45 * s, M["C_Dark"], rot=(0, sgn * 0.65, 0), bone="head", vertices=8))
            objs.append(cone(f"horn_tip{sgn}", (sgn * 0.41 * s, -0.02 * s, 2.21 * s), 0.055 * s, 0.42 * s, M["C_Accent"], rot=(-0.25, sgn * 0.25, 0), bone="head", vertices=7))
        for i in range(3):
            objs.append(cone(f"crown{i}", ((i - 1) * 0.09 * s, 0, 2.12 * s), 0.045 * s, 0.24 * s, M["C_Accent"], rot=(-0.1, 0, 0), bone="head", vertices=6))
    elif kind == "minion":
        objs.append(ico("big_head", (0, 0, 1.80 * s), (0.27 * s, 0.25 * s, 0.25 * s), M["C_Dark"], bone="head"))
        for sgn in (-1, 1):
            objs.append(ico(f"eye{sgn}", (sgn * 0.115 * s, -0.20 * s, 1.84 * s), (0.07 * s, 0.045 * s, 0.07 * s), M["C_Eye"], bone="head", subdivisions=1))
            objs.append(cone(f"ear{sgn}", (sgn * 0.27 * s, 0, 1.87 * s), 0.085 * s, 0.29 * s, M["C_Dark"], rot=(0, sgn * 1.15, 0), bone="head", vertices=6))
            objs.append(cone(f"horn{sgn}", (sgn * 0.16 * s, 0.04 * s, 2.03 * s), 0.06 * s, 0.25 * s, M["C_Accent"], rot=(-0.2, sgn * 0.35, 0), bone="head", vertices=6))
        objs.append(box("mouth", (0, -0.21 * s, 1.68 * s), (0.20 * s, 0.055 * s, 0.075 * s), M["C_Accent"], bone="head"))
        for i in range(3):
            objs.append(cone(f"tooth{i}", ((i - 1) * 0.065 * s, -0.24 * s, 1.64 * s), 0.025 * s, 0.075 * s, M["C_Metal"], rot=(math.pi, 0, 0), bone="head", vertices=5))


def build_weapon(kind, objs, M, s, sx):
    hxw = sx + 0.05 * s
    if kind == "breacher":
        # Two-handed hammer resting along the right arm.
        objs.append(cyl("hammer_haft", (-hxw, -0.06 * s, 1.25 * s), 0.035 * s, 1.34 * s, M["C_Dark"], bone="hand.R", vertices=8))
        objs.append(cyl("hammer_head", (-hxw, -0.06 * s, 1.94 * s), 0.19 * s, 0.42 * s, M["C_Metal"], rot=(0, math.pi / 2, 0.35), bone="hand.R", vertices=8))
        objs.append(box("hammer_glow", (-hxw - 0.24 * s, -0.06 * s, 1.94 * s), (0.05 * s, 0.20 * s, 0.30 * s), M["C_Accent"], bone="hand.R"))
        objs.append(ico("hammer_pommel", (-hxw, -0.06 * s, 0.58 * s), (0.06 * s, 0.06 * s, 0.06 * s), M["C_Accent"], bone="hand.R", subdivisions=1))
    elif kind in ("netrunner", "cultist"):
        objs.append(cyl("staff", (-hxw - 0.07 * s, -0.10 * s, 1.05 * s), 0.028 * s, 2.05 * s, M["C_Dark"], bone="hand.R", vertices=8))
        objs.append(torus("staff_ring", (-hxw - 0.07 * s, -0.10 * s, 2.12 * s), 0.115 * s, 0.022 * s, M["C_Metal"], rot=(math.pi / 2, 0, 0), bone="hand.R"))
        objs.append(ico("staff_orb", (-hxw - 0.07 * s, -0.10 * s, 2.12 * s), (0.085 * s, 0.085 * s, 0.085 * s), M["C_Accent"] if kind == "netrunner" else M["C_Eye"], bone="hand.R", subdivisions=2))
        objs.append(cone("staff_tip", (-hxw - 0.07 * s, -0.10 * s, 2.31 * s), 0.045 * s, 0.22 * s, M["C_Accent"], bone="hand.R", vertices=6))
    elif kind == "operative":
        # Long rifle aligned with the forward axis (Blender -Y).
        objs.append(box("rifle_stock", (-hxw, 0.12 * s, 0.92 * s), (0.085 * s, 0.46 * s, 0.17 * s), M["C_Dark"], bone="hand.R"))
        objs.append(box("rifle_body", (-hxw, -0.24 * s, 0.94 * s), (0.10 * s, 0.62 * s, 0.15 * s), M["C_Metal"], bone="hand.R"))
        objs.append(limb("rifle_barrel", (-hxw, -0.52 * s, 0.98 * s), (-hxw, -1.04 * s, 0.98 * s), 0.04 * s, 0.032 * s, M["C_Dark"], bone="hand.R", vertices=8))
        objs.append(cyl("rifle_scope", (-hxw, -0.25 * s, 1.07 * s), 0.045 * s, 0.34 * s, M["C_Dark"], rot=(math.pi / 2, 0, 0), bone="hand.R", vertices=8))
        objs.append(ico("scope_lens", (-hxw, -0.43 * s, 1.07 * s), (0.038 * s, 0.025 * s, 0.038 * s), M["C_Accent"], bone="hand.R", subdivisions=1))
        objs.append(box("rifle_cell", (-hxw, -0.16 * s, 0.86 * s), (0.07 * s, 0.16 * s, 0.18 * s), M["C_Dark"], rot=(0.2, 0, 0), bone="hand.R"))
        objs.append(box("rifle_glow", (-hxw, -0.42 * s, 0.94 * s), (0.025 * s, 0.34 * s, 0.04 * s), M["C_Accent"], bone="hand.R"))
    elif kind == "warden":
        # Heavy spirit gauntlets with glowing knuckles.
        for side, sgn in (("L", 1), ("R", -1)):
            hx_arm = sgn * hxw
            objs.append(box(f"gauntlet.{side}", (hx_arm, -0.055 * s, 0.86 * s), (0.20 * s, 0.23 * s, 0.26 * s), M["C_Metal"], bone=f"hand.{side}"))
            for i in range(3):
                objs.append(ico(f"knuckle_{side}_{i}", (hx_arm + (i - 1) * 0.062 * s, -0.17 * s, 0.84 * s), (0.035 * s, 0.035 * s, 0.045 * s), M["C_Accent"], bone=f"hand.{side}", subdivisions=1))
    elif kind == "brute":
        # Left-arm tower shield, right-hand mace.
        objs.append(box("shield", (hxw + 0.03 * s, -0.25 * s, 1.06 * s), (0.72 * s, 0.11 * s, 0.96 * s), M["C_Metal"], rot=(0.04, 0, 0), bone="forearm.L"))
        objs.append(box("shield_face", (hxw + 0.03 * s, -0.315 * s, 1.06 * s), (0.48 * s, 0.035 * s, 0.68 * s), M["C_Dark"], bone="forearm.L"))
        objs.append(ico("shield_boss", (hxw + 0.03 * s, -0.35 * s, 1.06 * s), (0.10 * s, 0.06 * s, 0.13 * s), M["C_Accent"], bone="forearm.L", subdivisions=1))
        objs.append(cyl("mace_haft", (-hxw, -0.08 * s, 1.06 * s), 0.04 * s, 1.1 * s, M["C_Dark"], bone="hand.R", vertices=8))
        objs.append(ico("mace_head", (-hxw, -0.08 * s, 1.66 * s), (0.17 * s, 0.17 * s, 0.20 * s), M["C_Metal"], bone="hand.R", subdivisions=1))
        for i in range(5):
            a = i * math.tau / 5
            objs.append(cone(f"mace_spike{i}", (-hxw + math.cos(a) * 0.17 * s, -0.08 * s + math.sin(a) * 0.17 * s, 1.66 * s), 0.05 * s, 0.2 * s, M["C_Accent"], rot=(math.pi / 2, 0, a), bone="hand.R", vertices=5))
    elif kind in ("boss", "guardian"):
        objs.append(cyl("greatsword_haft", (-hxw, -0.06 * s, 1.0 * s), 0.035 * s, 1.08 * s, M["C_Dark"], bone="hand.R", vertices=8))
        objs.append(box("greatsword_guard", (-hxw, -0.06 * s, 1.54 * s), (0.42 * s, 0.09 * s, 0.085 * s), M["C_Metal"], bone="hand.R"))
        objs.append(box("greatsword_blade", (-hxw, -0.06 * s, 2.18 * s), (0.15 * s, 0.07 * s, 1.25 * s), M["C_Metal"], bone="hand.R"))
        objs.append(box("greatsword_edge", (-hxw, -0.10 * s, 2.18 * s), (0.045 * s, 0.03 * s, 1.18 * s), M["C_Accent"], bone="hand.R"))
        objs.append(ico("greatsword_core", (-hxw, -0.06 * s, 1.64 * s), (0.09 * s, 0.09 * s, 0.11 * s), M["C_Accent"], bone="hand.R", subdivisions=1))
        objs.append(cone("greatsword_tip", (-hxw, -0.06 * s, 2.89 * s), 0.105 * s, 0.25 * s, M["C_Weapon"], bone="hand.R", vertices=4))


def build_humanoid_asset(name, kind, *, height_scale=1.0, bulk=False, heavy=False):
    reset_scene()
    s = height_scale
    arm = make_armature("Rig_" + name, humanoid_bones(s, bulk))
    objs, M, sx, hx = build_body(kind, s, bulk)
    build_head(kind, objs, M, s)
    build_weapon(kind, objs, M, s, sx)
    join_objects(objs, "Mesh_" + name, bevel=0.012 * s, rig=arm)
    humanoid_actions(arm, stride=0.44 if kind == "netrunner" else (0.52 if kind == "cultist" else 0.58), arm_swing=0.32 if kind in ("netrunner", "cultist") else 0.48, heavy=heavy)
    export_glb(name, animated=True)


# ───────────────────────────── hound ─────────────────────────────


def build_hound_asset():
    reset_scene()
    name = "enemy_hound"
    M = {k: material(k, metallic=0.4 if k == "C_Metal" else 0.0, roughness=0.45 if k == "C_Metal" else 0.76) for k in ROLE_COLORS if k.startswith("C_")}
    bones = [
        ("root", None, (0, 0, 0), (0, 0, 0.2)),
        ("pelvis", "root", (0, 0.42, 0.84), (0, 0.12, 0.86)),
        ("spine", "pelvis", (0, 0.12, 0.86), (0, -0.44, 0.90)),
        ("neck", "spine", (0, -0.44, 0.90), (0, -0.66, 1.04)),
        ("head", "neck", (0, -0.66, 1.04), (0, -1.02, 1.00)),
        ("jaw", "head", (0, -0.84, 0.94), (0, -1.12, 0.88)),
        ("legFL", "spine", (0.22, -0.38, 0.78), (0.22, -0.38, 0.06)),
        ("legFR", "spine", (-0.22, -0.38, 0.78), (-0.22, -0.38, 0.06)),
        ("legBL", "pelvis", (0.22, 0.42, 0.78), (0.22, 0.42, 0.06)),
        ("legBR", "pelvis", (-0.22, 0.42, 0.78), (-0.22, 0.42, 0.06)),
        ("tail1", "pelvis", (0, 0.62, 0.90), (0, 0.94, 1.10)),
        ("tail2", "tail1", (0, 0.94, 1.10), (0, 1.28, 1.28)),
    ]
    arm = make_armature("Rig_" + name, bones)
    objs = []
    # body
    objs.append(ico("torso", (0, 0.0, 0.86), (0.28, 0.62, 0.30), M["C_Body"], bone="spine"))
    objs.append(ico("chest", (0, -0.40, 0.90), (0.34, 0.36, 0.34), M["C_Body"], bone="spine"))
    objs.append(ico("hips", (0, 0.42, 0.84), (0.28, 0.30, 0.28), M["C_Body"], bone="pelvis"))
    # neck + head
    objs.append(limb("neck", (0, -0.44, 0.92), (0, -0.70, 1.04), 0.21, 0.17, M["C_Dark"], bone="head", vertices=8))
    objs.append(ico("skull", (0, -0.78, 1.04), (0.22, 0.28, 0.21), M["C_Body"], bone="head"))
    objs.append(box("snout", (0, -1.02, 1.00), (0.21, 0.30, 0.17), M["C_Dark"], bone="head"))
    objs.append(box("jaw", (0, -0.99, 0.88), (0.18, 0.28, 0.08), M["C_Dark"], bone="jaw"))
    for sgn in (-1, 1):
        objs.append(cone(f"ear{sgn}", (sgn * 0.16, -0.66, 1.24), 0.09, 0.28, M["C_Dark"], rot=(-0.25, sgn * 0.25, 0), bone="head", vertices=6))
        objs.append(ico(f"eye{sgn}", (sgn * 0.12, -0.99, 1.09), (0.05, 0.045, 0.05), M["C_Eye"], bone="head", subdivisions=1))
        for i in range(3):
            objs.append(cone(f"fang{sgn}_{i}", (sgn * 0.065, -1.16 + i * 0.02, 0.93), 0.025, 0.12, M["C_Accent"], rot=(math.pi, 0, 0), bone="jaw", vertices=5))
    objs.append(box("brow_glow", (0, -1.0, 1.16), (0.24, 0.06, 0.045), M["C_Accent"], bone="head"))
    # spine spikes
    for i in range(7):
        y = -0.38 + i * 0.14
        objs.append(cone(f"spike{i}", (0, y, 1.18 - abs(i - 2) * 0.012), 0.075, 0.30 - i * 0.012, M["C_Accent"] if i % 2 == 0 else M["C_Dark"], rot=(-0.35, 0, 0), bone="spine", vertices=6))
    # legs
    for bname, x, y in (("legFL", 0.22, -0.38), ("legFR", -0.22, -0.38), ("legBL", 0.22, 0.42), ("legBR", -0.22, 0.42)):
        objs.append(limb(f"{bname}_upper", (x, y, 0.76), (x, y + 0.04, 0.40), 0.085, 0.065, M["C_Body"], bone=bname, vertices=7))
        objs.append(limb(f"{bname}_lower", (x, y + 0.04, 0.42), (x, y, 0.10), 0.065, 0.048, M["C_Dark"], bone=bname, vertices=7))
        objs.append(box(f"{bname}_paw", (x, y - 0.03, 0.07), (0.17, 0.25, 0.11), M["C_Dark"], bone=bname))
        for j in (-1, 1):
            objs.append(cone(f"{bname}_claw{j}", (x + j * 0.05, y - 0.15, 0.06), 0.026, 0.13, M["C_Accent"], rot=(math.pi / 2, 0, 0), bone=bname, vertices=5))
    # tail
    objs.append(limb("tail_a", (0, 0.62, 0.90), (0, 0.94, 1.10), 0.075, 0.05, M["C_Dark"], bone="tail1", vertices=7))
    objs.append(limb("tail_b", (0, 0.94, 1.10), (0, 1.28, 1.28), 0.05, 0.015, M["C_Accent"], bone="tail2", vertices=7))
    # ragged back cloth
    objs.append(box("rag", (0, 0.18, 1.16), (0.38, 0.46, 0.045), M["C_Cloak"], rot=(-0.12, 0, 0), bone="spine"))
    join_objects(objs, "Mesh_" + name, bevel=0.012, rig=arm)

    def idle(t, b):
        s = wave(t, 1.0)
        s2 = wave(t, 1.0, 0.25)
        r(b, "spine", x=0.02 * s, z=0.025 * s2)
        r(b, "neck", x=0.03 * s, z=0.04 * s2)
        r(b, "head", x=0.025 * s2, z=0.07 * s)
        r(b, "jaw", x=0.11 + 0.07 * pulse(t, 0.05, 0.55))
        r(b, "tail1", y=0.22 * s, x=0.08 * s2)
        r(b, "tail2", y=0.3 * s2, x=0.08 * s)

    def walk(t, b):
        s = wave(t)
        c = wave(t, 1.0, 0.25)
        r(b, "legFL", x=0.72 * s)
        r(b, "legBR", x=0.72 * s)
        r(b, "legFR", x=-0.72 * s)
        r(b, "legBL", x=-0.72 * s)
        r(b, "spine", x=0.035 * c, z=0.035 * s)
        r(b, "hips", x=-0.035 * c, z=-0.035 * s)
        r(b, "head", x=-0.05 * c, z=-0.05 * s)
        r(b, "tail1", y=0.25 * s)
        r(b, "tail2", y=-0.28 * s)

    def attack(t, b):
        wind = pulse(t, 0.0, 0.42)
        lunge = pulse(t, 0.32, 0.88)
        r(b, "spine", x=-0.16 * wind + 0.22 * lunge)
        r(b, "neck", x=-0.30 * wind + 0.45 * lunge)
        r(b, "head", x=-0.22 * wind + 0.35 * lunge)
        r(b, "jaw", x=0.55 * lunge + 0.1 * wind)
        r(b, "legFL", x=-0.35 * wind + 0.45 * lunge)
        r(b, "legFR", x=-0.35 * wind + 0.45 * lunge)
        r(b, "legBL", x=0.28 * lunge)
        r(b, "legBR", x=0.28 * lunge)
        r(b, "tail1", x=-0.3 * lunge, y=0.2 * wind)

    def cast(t, b):
        rear = pulse(t, 0.0, 0.95)
        r(b, "spine", x=-0.28 * rear)
        r(b, "neck", x=-0.3 * rear)
        r(b, "head", x=0.2 * rear)
        r(b, "jaw", x=0.6 * rear)
        r(b, "legFL", x=-0.35 * rear)
        r(b, "legFR", x=-0.35 * rear)
        r(b, "legBL", x=0.25 * rear)
        r(b, "legBR", x=0.25 * rear)
        r(b, "tail1", y=0.35 * rear)

    bake_action(arm, "Idle", 48, idle)
    bake_action(arm, "Walk", 20, walk)
    bake_action(arm, "Attack", 20, attack)
    bake_action(arm, "Cast", 24, cast)
    export_glb(name, animated=True)


# ───────────────────────────── props ─────────────────────────────


def prop_materials():
    return {
        "wood": material("P_Wood", roughness=0.82),
        "darkwood": material("P_DarkWood", roughness=0.86),
        "stone": material("P_Stone", roughness=0.9),
        "darkstone": material("P_DarkStone", roughness=0.92),
        "metal": material("P_Metal", metallic=0.75, roughness=0.4),
        "darkmetal": material("P_DarkMetal", metallic=0.7, roughness=0.48),
        "cloth": material("P_Cloth", roughness=0.9),
        "leather": material("P_Leather", roughness=0.85),
        "glow": material("P_Glow"),
        "accent": material("P_Accent"),
        "light": material("P_Light"),
        "glass": material("P_Glass", roughness=0.15),
    }


def export_prop(kind, objs, bevel=0.015):
    join_objects(objs, f"Prop_{kind}", bevel=bevel)
    export_glb(f"prop_{kind}", animated=False)


def build_prop_crate():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("crate_body", (0, 0, 0.52), (1.06, 1.06, 0.96), M["wood"]))
    for x in (-0.54, 0.54):
        for z in (0.08, 0.96):
            o.append(box(f"band_x{x}_{z}", (x, 0, z), (0.09, 1.12, 0.11), M["darkmetal"]))
    for y in (-0.54, 0.54):
        for z in (0.08, 0.96):
            o.append(box(f"band_y{y}_{z}", (0, y, z), (1.12, 0.09, 0.11), M["darkmetal"]))
    for y in (-0.545, 0.545):
        o.append(box(f"brace_a{y}", (0, y, 0.52), (1.26, 0.055, 0.11), M["darkwood"], rot=(0, 0.72, 0)))
        o.append(box(f"brace_b{y}", (0, y, 0.52), (1.26, 0.055, 0.11), M["darkwood"], rot=(0, -0.72, 0)))
    o.append(box("lock", (0, -0.59, 0.58), (0.24, 0.07, 0.28), M["metal"]))
    o.append(box("lock_glow", (0, -0.635, 0.58), (0.10, 0.03, 0.14), M["glow"]))
    for x in (-0.38, 0.38):
        o.append(box(f"top_plank{x}", (x, 0, 1.02), (0.30, 1.08, 0.07), M["darkwood"]))
    export_prop("crate", o)


def build_prop_barrel():
    reset_scene()
    M = prop_materials()
    o = []
    for i, (z, rad) in enumerate(((0.18, 0.33), (0.5, 0.39), (0.85, 0.37), (1.12, 0.31))):
        o.append(cyl(f"stave{i}", (0, 0, z), rad, 0.34, M["wood"], vertices=14))
    for z in (0.16, 0.55, 0.94):
        o.append(torus(f"hoop{z}", (0, 0, z), 0.36 if z != 0.55 else 0.40, 0.035, M["darkmetal"], major_segments=16))
    o.append(cyl("lid", (0, 0, 1.31), 0.31, 0.06, M["darkwood"], vertices=14))
    o.append(cyl("lid_glow", (0, 0, 1.35), 0.10, 0.025, M["glow"], vertices=10))
    o.append(cyl("tap", (0.0, -0.38, 0.38), 0.055, 0.28, M["metal"], rot=(math.pi / 2, 0, 0), vertices=8))
    export_prop("barrel", o)


def build_prop_streetlight():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("base", (0, 0, 0.18), (0.52, 0.52, 0.36), M["darkstone"]))
    o.append(cyl("pole", (0, 0, 2.25), 0.13, 4.1, M["darkmetal"], vertices=10, radius2=0.09))
    for z in (0.85, 2.1, 3.3):
        o.append(torus(f"ring{z}", (0, 0, z), 0.14, 0.025, M["metal"], major_segments=12))
    o.append(limb("arm", (0, 0, 4.18), (0, -1.18, 4.38), 0.07, 0.055, M["darkmetal"], vertices=8))
    o.append(limb("brace", (0, 0, 3.92), (0, -0.72, 4.28), 0.04, 0.035, M["metal"], vertices=6))
    for sgn in (-1, 1):
        o.append(limb(f"chain{sgn}", (sgn * 0.19, -1.18, 4.26), (sgn * 0.20, -1.18, 3.62), 0.018, 0.018, M["darkmetal"], vertices=5))
    o.append(cyl("cage_top", (0, -1.18, 4.18), 0.27, 0.12, M["darkmetal"], vertices=8, radius2=0.10))
    o.append(cyl("cage_bottom", (0, -1.18, 3.62), 0.21, 0.10, M["darkmetal"], vertices=8))
    o.append(ico("flame", (0, -1.18, 3.92), (0.17, 0.17, 0.28), M["light"], subdivisions=2))
    for i in range(4):
        a = i * math.pi / 2
        o.append(limb(f"bar{i}", (math.cos(a) * 0.20, -1.18 + math.sin(a) * 0.20, 3.64), (math.cos(a) * 0.23, -1.18 + math.sin(a) * 0.23, 4.16), 0.02, 0.02, M["darkmetal"], vertices=5))
    export_prop("streetlight", o)


def build_prop_sign():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("base", (0, 0, 0.12), (1.15, 0.55, 0.24), M["darkstone"]))
    for x in (-0.9, 0.9):
        o.append(box(f"post{x}", (x, 0, 1.3), (0.16, 0.20, 2.45), M["darkwood"]))
        o.append(ico(f"post_cap{x}", (x, 0, 2.55), (0.13, 0.14, 0.14), M["metal"], subdivisions=1))
    o.append(box("board", (0, 0, 1.85), (2.5, 0.16, 1.05), M["wood"]))
    for z in (1.36, 2.34):
        o.append(box(f"frame_h{z}", (0, -0.095, z), (2.62, 0.08, 0.10), M["darkwood"]))
    for x in (-1.25, 1.25):
        o.append(box(f"frame_v{x}", (x, -0.095, 1.85), (0.10, 0.08, 1.06), M["darkwood"]))
    o.append(box("roof", (0, 0, 2.56), (2.72, 0.54, 0.12), M["darkwood"], rot=(0, 0, 0)))
    for x in (-0.7, 0.7):
        o.append(box(f"rope{x}", (x, -0.10, 2.45), (0.045, 0.045, 0.22), M["metal"]))
    o.append(box("trim_glow", (0, -0.145, 1.35), (2.1, 0.025, 0.045), M["glow"]))
    export_prop("sign", o)


def build_prop_car():
    reset_scene()
    M = prop_materials()
    o = []
    # Covered plague cart / caravan wagon, forward is -Y.
    o.append(box("bed", (0, 0, 0.72), (1.82, 3.45, 0.24), M["wood"]))
    o.append(box("bed_dark", (0, 0, 0.58), (1.68, 3.2, 0.14), M["darkwood"]))
    for x in (-0.88, 0.88):
        o.append(box(f"side{x}", (x, 0, 1.0), (0.12, 3.35, 0.48), M["wood"]))
        o.append(box(f"side_trim{x}", (x, 0, 1.26), (0.16, 3.4, 0.09), M["darkmetal"]))
    # canopy hoops and cloth
    for i, y in enumerate((-1.35, -0.7, 0.0, 0.7, 1.35)):
        o.append(torus(f"hoop{i}", (0, y, 1.68), 1.0, 0.055, M["darkwood"], rot=(0, math.pi / 2, 0), major_segments=16, scale=(1, 1, 0.9)))
    o.append(ico("canopy", (0, 0, 1.78), (0.94, 1.62, 0.63), M["cloth"], subdivisions=2))
    o.append(box("canopy_patch", (0, 0.2, 2.41), (0.42, 0.55, 0.035), M["leather"], rot=(0.05, 0, 0.1)))
    # wheels
    for sx in (-1, 1):
        for sz in (-1.15, 1.18):
            o.append(torus(f"wheel{sx}_{sz}", (sx * 1.0, sz, 0.48), 0.44, 0.085, M["darkwood"], rot=(0, math.pi / 2, 0), major_segments=16))
            o.append(cyl(f"hub{sx}_{sz}", (sx * 1.0, sz, 0.48), 0.13, 0.16, M["metal"], rot=(0, math.pi / 2, 0), vertices=8))
            for k in range(4):
                a = k * math.pi / 2
                o.append(limb(f"spoke{sx}_{sz}_{k}", (sx * 1.0, sz, 0.48), (sx * 1.0, sz + math.cos(a) * 0.42, 0.48 + math.sin(a) * 0.42), 0.035, 0.028, M["darkwood"], vertices=5))
    # driver seat and lantern
    o.append(box("seat", (0, -1.62, 1.12), (1.25, 0.48, 0.35), M["darkwood"]))
    o.append(box("seat_back", (0, -1.42, 1.43), (1.25, 0.12, 0.48), M["wood"]))
    for sx in (-1, 1):
        o.append(limb(f"shaft{sx}", (sx * 0.62, -1.75, 0.72), (sx * 0.52, -2.35, 0.52), 0.06, 0.045, M["darkwood"], vertices=6))
    o.append(limb("lantern_arm", (0.68, -1.72, 1.42), (0.78, -1.92, 1.64), 0.035, 0.03, M["darkmetal"], vertices=5))
    o.append(box("lantern", (0.78, -1.92, 1.46), (0.20, 0.20, 0.28), M["darkmetal"]))
    o.append(ico("lantern_glow", (0.78, -1.92, 1.46), (0.09, 0.09, 0.12), M["light"], subdivisions=1))
    o.append(box("cargo", (0, 0.4, 1.34), (0.65, 0.9, 0.35), M["leather"]))
    export_prop("car", o)


def build_prop_dumpster():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("chest_body", (0, 0, 0.62), (1.95, 1.15, 1.0), M["darkwood"]))
    o.append(box("chest_lid", (0, 0, 1.20), (2.02, 1.22, 0.18), M["wood"], rot=(-0.05, 0, 0)))
    for x in (-0.72, 0.0, 0.72):
        o.append(box(f"band_x{x}", (x, 0, 0.65), (0.12, 1.22, 1.08), M["darkmetal"]))
    for y in (-0.59, 0.59):
        o.append(box(f"band_y{y}", (0, y, 0.65), (1.99, 0.10, 1.08), M["darkmetal"]))
    o.append(box("lock", (0, -0.67, 0.78), (0.28, 0.10, 0.34), M["metal"]))
    o.append(ico("lock_glow", (0, -0.735, 0.78), (0.08, 0.045, 0.10), M["glow"], subdivisions=1))
    for x in (-1.14, 1.14):
        o.append(box(f"handle{x}", (x, 0, 0.85), (0.10, 0.42, 0.25), M["metal"]))
    export_prop("dumpster", o)


def build_prop_pillar():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("base1", (0, 0, 0.14), (1.28, 1.28, 0.28), M["darkstone"]))
    o.append(box("base2", (0, 0, 0.38), (1.02, 1.02, 0.22), M["stone"]))
    o.append(cyl("shaft", (0, 0, 2.15), 0.42, 3.3, M["stone"], vertices=12, radius2=0.36))
    for z in (0.72, 2.2, 3.62):
        o.append(cyl(f"collar{z}", (0, 0, z), 0.48 if z != 2.2 else 0.455, 0.14, M["darkstone"], vertices=12, radius2=0.46))
    o.append(cyl("capital", (0, 0, 3.98), 0.44, 0.28, M["stone"], vertices=12, radius2=0.62))
    o.append(box("capital_top", (0, 0, 4.2), (1.28, 1.28, 0.18), M["darkstone"]))
    # broken corner and glowing rune band
    o.append(box("chunk", (0.5, -0.35, 4.42), (0.34, 0.30, 0.25), M["stone"], rot=(0.2, 0.1, 0.5)))
    for i in range(4):
        a = i * math.pi / 2
        o.append(box(f"rune{i}", (math.cos(a) * 0.425, math.sin(a) * 0.425, 2.2), (0.045, 0.045, 0.62) if i % 2 == 0 else (0.32, 0.045, 0.09), M["glow"]))
    export_prop("pillar", o)


def build_prop_obelisk():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("base1", (0, 0, 0.16), (1.35, 1.35, 0.32), M["darkstone"]))
    o.append(box("base2", (0, 0, 0.42), (1.02, 1.02, 0.24), M["stone"]))
    o.append(cyl("shaft", (0, 0, 2.38), 0.56, 3.68, M["darkstone"], vertices=4, radius2=0.23))
    o.append(box("shaft_edge", (0, -0.255, 2.42), (0.11, 0.11, 2.68), M["glow"], rot=(-0.085, 0, 0)))
    for z in (1.25, 2.34, 3.42):
        o.append(cyl(f"band{z}", (0, 0, z), 0.39 - (z - 1.25) * 0.055, 0.09, M["metal"], vertices=4))
    o.append(ico("crystal", (0, 0, 4.48), (0.24, 0.24, 0.42), M["glow"], subdivisions=1))
    o.append(torus("crystal_ring", (0, 0, 4.42), 0.38, 0.035, M["metal"], rot=(math.pi / 2, 0, 0), major_segments=12))
    for sgn in (-1, 1):
        o.append(box(f"rune_side{sgn}", (sgn * 0.34, 0, 2.08), (0.055, 0.055, 0.56), M["glow"]))
    export_prop("obelisk", o)


def build_prop_server():
    reset_scene()
    M = prop_materials()
    o = []
    # Arcane reliquary / forbidden archive rack.
    for x in (-0.48, 0.48):
        o.append(box(f"post{x}", (x, 0.28, 1.18), (0.12, 0.12, 2.28), M["darkwood"]))
    for z in (0.22, 0.78, 1.36, 1.94, 2.34):
        o.append(box(f"shelf{z}", (0, 0.28, z), (1.06, 0.66, 0.11), M["wood"]))
    o.append(box("back", (0, 0.56, 1.2), (1.06, 0.08, 2.2), M["darkwood"]))
    # Books and scrolls.
    book_mats = [M["cloth"], M["leather"], M["accent"], M["glass"]]
    import random

    rng = random.Random(7)
    for row, z in enumerate((0.34, 0.90, 1.48, 2.06)):
        x = -0.42
        while x < 0.38:
            w = rng.uniform(0.07, 0.13)
            h = rng.uniform(0.28, 0.40)
            mat = book_mats[(row + int(x * 100)) % len(book_mats)]
            o.append(box(f"book{row}_{x:.2f}", (x + w / 2, 0.05, z + h / 2), (w, 0.38, h), mat, rot=(0, rng.uniform(-0.08, 0.08), 0)))
            if rng.random() < 0.25:
                o.append(box(f"book_glow{row}_{x:.2f}", (x + w / 2, -0.15, z + h * 0.55), (w * 0.55, 0.025, 0.045), M["glow"]))
            x += w + 0.018
    o.append(ico("skull", (0.24, -0.04, 2.21), (0.11, 0.12, 0.10), M["stone"], subdivisions=1))
    for sgn in (-1, 1):
        o.append(ico(f"skull_eye{sgn}", (0.24 + sgn * 0.04, -0.14, 2.22), (0.022, 0.018, 0.025), M["glow"], subdivisions=1))
    o.append(box("candle", (-0.24, -0.04, 2.24), (0.045, 0.045, 0.18), M["stone"]))
    o.append(ico("flame", (-0.24, -0.04, 2.37), (0.045, 0.045, 0.085), M["light"], subdivisions=1))
    export_prop("server", o)


def build_prop_vending():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("cabinet", (0, 0.05, 1.04), (1.08, 0.82, 2.0), M["wood"]))
    o.append(box("back", (0, 0.48, 1.04), (1.0, 0.08, 1.92), M["darkwood"]))
    o.append(box("top", (0, 0.02, 2.1), (1.22, 0.96, 0.16), M["darkwood"]))
    o.append(box("arch", (0, -0.39, 1.58), (0.84, 0.08, 0.72), M["darkwood"]))
    o.append(box("window", (0, -0.44, 1.58), (0.64, 0.04, 0.54), M["glass"]))
    for x in (-0.52, 0.52):
        o.append(box(f"pilaster{x}", (x, -0.43, 1.04), (0.13, 0.12, 1.88), M["darkwood"]))
        o.append(ico(f"finial{x}", (x, 0.0, 2.26), (0.11, 0.11, 0.13), M["metal"], subdivisions=1))
    # Potion shelves inside window, glowing bottles.
    for i, x in enumerate((-0.22, 0.0, 0.22)):
        o.append(cyl(f"bottle{i}", (x, -0.455, 1.44), 0.075, 0.24, M["glow"] if i != 1 else M["accent"], vertices=8, radius2=0.045))
        o.append(cyl(f"cork{i}", (x, -0.455, 1.59), 0.025, 0.07, M["wood"], vertices=6))
        o.append(cyl(f"bottle_hi{i}", (x, -0.455, 1.72), 0.055, 0.20, M["glass"], vertices=8, radius2=0.035))
    for z in (1.32, 1.63, 1.86):
        o.append(box(f"shelf{z}", (0, -0.43, z), (0.72, 0.12, 0.055), M["wood"]))
    o.append(box("counter", (0, -0.42, 0.68), (0.92, 0.14, 0.12), M["darkwood"]))
    o.append(box("slot", (0, -0.48, 0.54), (0.44, 0.06, 0.16), M["darkmetal"]))
    o.append(box("emblem", (0, -0.49, 0.92), (0.18, 0.04, 0.18), M["accent"], rot=(0, 0.78, 0)))
    export_prop("vending", o)


def build_prop_barrier():
    reset_scene()
    M = prop_materials()
    o = []
    for x in (-0.82, 0.82):
        o.append(box(f"leg{x}", (x, 0, 0.44), (0.15, 0.62, 1.08), M["darkwood"], rot=(0.16 if x > 0 else -0.16, 0, 0)))
        o.append(ico(f"cap{x}", (x, 0, 1.02), (0.12, 0.14, 0.12), M["metal"], subdivisions=1))
    for z in (0.42, 0.82):
        o.append(box(f"rail{z}", (0, 0, z), (1.95, 0.16, 0.20), M["wood"]))
    o.append(box("cross_a", (0, -0.04, 0.62), (1.9, 0.13, 0.16), M["darkwood"], rot=(0, 0, 0.55)))
    o.append(box("cross_b", (0, 0.04, 0.62), (1.9, 0.13, 0.16), M["darkwood"], rot=(0, 0, -0.55)))
    # shields and stakes
    for x in (-0.52, 0.52):
        o.append(box(f"shield{x}", (x, -0.18, 0.68), (0.48, 0.09, 0.56), M["metal"]))
        o.append(ico(f"shield_glow{x}", (x, -0.245, 0.68), (0.075, 0.04, 0.09), M["accent"], subdivisions=1))
    for x in (-0.95, -0.48, 0.0, 0.48, 0.95):
        o.append(cone(f"spike{x}", (x, 0.02, 1.02), 0.07, 0.38, M["metal"], vertices=6))
    export_prop("barrier", o)


def build_prop_statue():
    reset_scene()
    M = prop_materials()
    o = []
    o.append(box("base1", (0, 0, 0.22), (1.65, 1.65, 0.44), M["darkstone"]))
    o.append(box("base2", (0, 0, 0.62), (1.22, 1.22, 0.34), M["stone"]))
    o.append(cyl("robe", (0, 0, 1.45), 0.52, 1.42, M["stone"], vertices=8, radius2=0.34))
    o.append(ico("torso", (0, 0, 2.25), (0.38, 0.30, 0.44), M["stone"], subdivisions=1))
    o.append(box("chest_rune", (0, -0.28, 2.25), (0.12, 0.06, 0.25), M["glow"]))
    o.append(ico("head", (0, -0.02, 2.86), (0.25, 0.25, 0.28), M["stone"], subdivisions=1))
    o.append(box("brow", (0, -0.21, 2.93), (0.34, 0.10, 0.09), M["darkstone"]))
    for sgn in (-1, 1):
        o.append(ico(f"eye{sgn}", (sgn * 0.085, -0.25, 2.87), (0.04, 0.025, 0.036), M["light"], subdivisions=1))
        o.append(cone(f"horn{sgn}", (sgn * 0.23, 0, 3.5), 0.10, 0.58, M["darkstone"], rot=(0, sgn * 0.55, 0), vertices=6))
        o.append(limb(f"arm{sgn}", (sgn * 0.35, 0, 2.38), (sgn * 0.55, -0.20, 2.0), 0.12, 0.09, M["stone"], vertices=6))
        o.append(limb(f"arm_low{sgn}", (sgn * 0.55, -0.20, 2.0), (sgn * 0.38, -0.44, 1.82), 0.09, 0.075, M["stone"], vertices=6))
    o.append(cyl("sword_blade", (0, -0.48, 2.67), 0.085, 2.15, M["metal"], vertices=4, radius2=0.025, do_smooth=False))
    o.append(box("sword_guard", (0, -0.48, 1.84), (0.66, 0.13, 0.11), M["darkstone"]))
    o.append(box("sword_grip", (0, -0.48, 1.58), (0.09, 0.09, 0.36), M["darkstone"]))
    o.append(ico("sword_gem", (0, -0.58, 1.84), (0.085, 0.05, 0.085), M["glow"], subdivisions=1))
    export_prop("statue", o)


def build_prop_pipes():
    reset_scene()
    M = prop_materials()
    o = []
    # Ruined wooden/iron conduit arch.
    for x in (-1.15, 1.15):
        o.append(box(f"post{x}", (x, 0, 1.15), (0.24, 0.28, 2.3), M["darkwood"]))
        o.append(box(f"foot{x}", (x, 0, 0.16), (0.52, 0.56, 0.32), M["darkstone"]))
        o.append(ico(f"cap{x}", (x, 0, 2.38), (0.2, 0.2, 0.18), M["metal"], subdivisions=1))
    o.append(box("beam", (0, 0, 2.42), (2.7, 0.30, 0.28), M["wood"]))
    o.append(limb("brace_a", (-1.0, 0, 1.85), (-0.35, 0, 2.34), 0.075, 0.065, M["darkwood"], vertices=6))
    o.append(limb("brace_b", (1.0, 0, 1.85), (0.35, 0, 2.34), 0.075, 0.065, M["darkwood"], vertices=6))
    for i, z in enumerate((1.78, 2.08)):
        o.append(limb(f"pipe{i}", (-1.3, 0.18 + i * 0.13, z + 0.55), (1.3, 0.18 + i * 0.13, z + 0.55), 0.10, 0.10, M["metal"] if i == 0 else M["darkmetal"], vertices=8))
        o.append(torus(f"pipe_band{i}", (0, 0.18 + i * 0.13, z + 0.55), 0.125, 0.025, M["darkmetal"], rot=(math.pi / 2, 0, 0), major_segments=12))
    o.append(torus("valve", (-0.78, -0.10, 1.98), 0.24, 0.04, M["accent"], rot=(math.pi / 2, 0, 0), major_segments=12))
    o.append(cyl("valve_stem", (-0.78, -0.14, 1.98), 0.045, 0.25, M["metal"], rot=(math.pi / 2, 0, 0), vertices=6))
    o.append(limb("chain", (0.25, 0.1, 2.28), (0.25, 0.1, 1.55), 0.022, 0.022, M["metal"], vertices=5))
    o.append(box("lantern", (0.25, 0.1, 1.42), (0.28, 0.28, 0.36), M["darkmetal"]))
    o.append(ico("lantern_glow", (0.25, 0.1, 1.42), (0.11, 0.11, 0.15), M["light"], subdivisions=1))
    export_prop("pipes", o)


# ───────────────────────────── export ─────────────────────────────


def export_glb(name, *, animated):
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_animations=animated,
        export_animation_mode="ACTIONS",
        export_materials="EXPORT",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_apply=False,
        use_selection=False,
    )
    print(f"[ashen] wrote {os.path.relpath(path, ROOT)} ({os.path.getsize(path) // 1024} KB)")


def main():
    targets = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    jobs = {
        "hero_breacher": lambda: build_humanoid_asset("hero_breacher", "breacher", height_scale=1.04, bulk=True, heavy=True),
        "hero_netrunner": lambda: build_humanoid_asset("hero_netrunner", "netrunner", height_scale=1.0, bulk=False),
        "hero_operative": lambda: build_humanoid_asset("hero_operative", "operative", height_scale=1.0, bulk=False),
        "hero_warden": lambda: build_humanoid_asset("hero_warden", "warden", height_scale=1.0, bulk=False),
        "enemy_corrupted": lambda: build_humanoid_asset("enemy_corrupted", "corrupted", height_scale=1.0, bulk=False),
        "enemy_hound": build_hound_asset,
        "enemy_cultist": lambda: build_humanoid_asset("enemy_cultist", "cultist", height_scale=1.0, bulk=False),
        "enemy_brute": lambda: build_humanoid_asset("enemy_brute", "brute", height_scale=1.12, bulk=True, heavy=True),
        "enemy_boss": lambda: build_humanoid_asset("enemy_boss", "boss", height_scale=1.16, bulk=True, heavy=True),
        "enemy_minion": lambda: build_humanoid_asset("enemy_minion", "minion", height_scale=0.66, bulk=False),
        "prop_crate": build_prop_crate,
        "prop_barrel": build_prop_barrel,
        "prop_streetlight": build_prop_streetlight,
        "prop_sign": build_prop_sign,
        "prop_car": build_prop_car,
        "prop_dumpster": build_prop_dumpster,
        "prop_pillar": build_prop_pillar,
        "prop_obelisk": build_prop_obelisk,
        "prop_server": build_prop_server,
        "prop_vending": build_prop_vending,
        "prop_barrier": build_prop_barrier,
        "prop_statue": build_prop_statue,
        "prop_pipes": build_prop_pipes,
    }
    selected = targets or list(jobs.keys())
    for name in selected:
        if name not in jobs:
            raise SystemExit(f"Unknown asset: {name}. Available: {', '.join(jobs)}")
        jobs[name]()
    print(f"[ashen] done: {len(selected)} assets -> {os.path.relpath(OUT_DIR, ROOT)}")


if __name__ == "__main__":
    main()
