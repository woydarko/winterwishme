"""Builds client santa.glb: the Meshy Santa's body on the original Santa rig and animations (owner, 2026-12-10:
"only change the model, keep the animation").

santa.py builds the original Santa (17-bone SantaArmature, its 9 actions, the eggnog mug). This script keeps that rig
and its actions, swaps the body for the Meshy model, and exports with smooth normals. The mug stays on the table
(table.py), not in Santa's hand (owner, 2026-12-10).

1. The Meshy character (Mixamo-rigged) is scaled like the old Santa and its arms are posed into the old rig's rest pose.
2. That pose is baked into the mesh, and the old bones are moved (not rotated) onto the new joints, so every action
   and every procedural bone rotation in client/src/scene behaves exactly as before.
3. The Meshy skin weights are renamed onto the old bone names.

Usage:
  blender --background --factory-startup --python art/blender/santa_meshy.py -- <meshy_rigged.glb> <out.glb>
"""

import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import santa  # noqa: E402  (the original Santa build)

TARGET_HEIGHT = 1.83  # old Santa: boots z=-0.38 to hat tip z=1.45
FEET_Z = -0.38
M = "mixamorig:"
# old bone -> Mixamo joint it moves onto. The old _L side is -X, Mixamo's Right.
JOINTS = {
    "Spine": "Spine", "Chest": "Spine2", "Neck": "Neck", "Head": "Head", "HatTip": "HeadTop_End",
    "Shoulder_L": "RightShoulder", "UpperArm_L": "RightArm", "Forearm_L": "RightForeArm", "Hand_L": "RightHand",
    "Shoulder_R": "LeftShoulder", "UpperArm_R": "LeftArm", "Forearm_R": "LeftForeArm", "Hand_R": "LeftHand",
}
# Mixamo vertex group -> old bone (anything unlisted, the legs and hips, goes to Root: they sit behind the table).
WEIGHTS = {
    "Spine": "Spine", "Spine1": "Belly", "Spine2": "Chest", "Neck": "Neck",
    "Head": "Head", "HeadTop_End": "Head", "headfront": "Head",
    "RightShoulder": "Shoulder_L", "RightArm": "UpperArm_L", "RightForeArm": "Forearm_L",
    "LeftShoulder": "Shoulder_R", "LeftArm": "UpperArm_R", "LeftForeArm": "Forearm_R",
}


# The Meshy hands have straight, spread, pointing fingers and no finger bones. Each hand gets one Fingers_<side> bone
# from the knuckle line, KNUCKLE m from the wrist along the hand (weights blend over KNUCKLE +- BLEND), which
# client/src/scene moves a little. The fingers are baked into a closed fist (owner, 2026-12-10: open hands read as
# broken): shortened to SHORTEN, drawn together by SQUEEZE, and rolled into the palm, more towards the tips (CURL rad
# at the tip, about the knuckle line).
KNUCKLE, BLEND, SQUEEZE, CURL = 0.11, 0.03, 0.4, 2.9
SHORTEN = 0.32


def add_fingers(body, arm, side, wrist):
    hg = body.vertex_groups["Hand" + side]
    hand = [v for v in body.data.vertices if any(g.group == hg.index and g.weight >= 0.5 for g in v.groups)]
    reach = max((v.co - wrist).length for v in hand)
    tips = [v.co for v in hand if (v.co - wrist).length > 0.8 * reach]
    ax = (sum(tips, Vector()) / len(tips) - wrist).normalized()  # wrist -> fingertips
    knuckle = wrist + ax * KNUCKLE
    # palm normal: the fingers' thinnest direction, i.e. the smallest eigenvector of their covariance C (power
    # iteration on trace*I - C). Its sign happens to point out of the palm for both Meshy hands (checked in renders).
    fv = [v.co for v in hand if (v.co - wrist).dot(ax) > KNUCKLE]
    mean = sum(fv, Vector()) / len(fv)
    cov = Matrix(((0.0,) * 3,) * 3)
    for p in fv:
        d = p - mean
        cov += Matrix(((d.x * d.x, d.x * d.y, d.x * d.z), (d.y * d.x, d.y * d.y, d.y * d.z), (d.z * d.x, d.z * d.y, d.z * d.z)))
    m = Matrix.Identity(3) * (cov[0][0] + cov[1][1] + cov[2][2]) - cov
    nrm = Vector((0.3, 0.5, 0.8))
    for _ in range(60):
        nrm = (m @ nrm).normalized()
    nrm = (nrm - ax * nrm.dot(ax)).normalized()
    assert nrm.z > 0.5, f"palm normal {nrm} is not up: the curl would bend {side} fingers backwards"
    lat = ax.cross(nrm).normalized()
    print(f"PALM{side} normal={tuple(round(c, 3) for c in nrm)}")
    centre = sum(((v.co - knuckle).dot(lat) for v in hand if (v.co - wrist).dot(ax) > KNUCKLE), 0.0)
    centre /= max(1, sum(1 for v in hand if (v.co - wrist).dot(ax) > KNUCKLE))  # the fingers' mid line, across
    fg = body.vertex_groups.new(name="Fingers" + side)
    n = 0
    for v in hand:  # the body's transforms are applied: co is world space
        t = (v.co - wrist).dot(ax)
        if t <= KNUCKLE - BLEND:
            continue
        w, f = hg.weight(v.index), min(1.0, (t - KNUCKLE + BLEND) / (2 * BLEND))
        f = f * f * (3 - 2 * f)
        fg.add([v.index], w * f, "REPLACE")
        hg.add([v.index], w * (1 - f), "REPLACE")
        if t > KNUCKLE:
            s = (t - KNUCKLE) / (reach - KNUCKLE)
            v.co -= lat * (((v.co - knuckle).dot(lat) - centre) * (1 - SQUEEZE) * min(1.0, s * 3))
            v.co -= ax * ((t - KNUCKLE) * (1 - SHORTEN))
            v.co = knuckle + Matrix.Rotation(CURL * s ** 1.4, 4, lat) @ (v.co - knuckle)
        n += 1
    select_only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    ainv = arm.matrix_world.inverted()
    b = arm.data.edit_bones.new("Fingers" + side)
    b.head, b.tail = ainv @ knuckle, ainv @ (knuckle + ax * 0.08)
    b.align_roll(ainv.to_3x3() @ nrm)  # local X = the knuckle line (ax x palm normal): +rotation.x curls to the palm
    b.parent = arm.data.edit_bones["Hand" + side]
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"FINGERS{side} verts={n} axis={tuple(round(c, 3) for c in ax)}")


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def select_only(obj):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def main():
    rigged, out = sys.argv[sys.argv.index("--") + 1 :][:2]

    # --- the original Santa, without its export
    santa.export_glb = lambda *a, **k: None
    santa.build_santa()
    arm = bpy.data.objects["SantaArmature"]
    old_body = bpy.data.objects["SantaBody"]
    rest_old = {b.name: arm.matrix_world @ b.head_local for b in arm.data.bones}

    for o in (old_body, bpy.data.objects.get("Eyelids")):
        if o:
            bpy.data.objects.remove(o, do_unlink=True)

    # --- the Meshy Santa, scaled like the old one
    objs = import_glb(rigged)
    marm = next(o for o in objs if o.type == "ARMATURE")
    body = next(o for o in objs if o.type == "MESH" and o.parent == marm)
    bpy.context.view_layer.update()
    pts = [body.matrix_world @ Vector(c) for c in body.bound_box]
    lo_z, hi_z = min(p.z for p in pts), max(p.z for p in pts)
    k = TARGET_HEIGHT / (hi_z - lo_z)
    marm.scale = (k, k, k)
    marm.location = (0.0, 0.0, FEET_Z - lo_z * k)
    bpy.context.view_layer.update()

    # pose the T-pose arms along the old rig's rest arms (shoulder -> elbow -> wrist directions)
    select_only(marm)
    bpy.ops.object.mode_set(mode="POSE")
    inv3 = marm.matrix_world.inverted().to_3x3()
    for side_old, side_m in (("_L", "Right"), ("_R", "Left")):
        for old_a, m_a, old_b, m_b in (
            ("UpperArm" + side_old, side_m + "Arm", "Forearm" + side_old, side_m + "ForeArm"),
            ("Forearm" + side_old, side_m + "ForeArm", "Hand" + side_old, side_m + "Hand"),
        ):
            pa, pb = marm.pose.bones[M + m_a], marm.pose.bones[M + m_b]
            cur = (pb.head - pa.head).normalized()
            want = (inv3 @ (rest_old[old_b] - rest_old[old_a])).normalized()
            q = cur.rotation_difference(want).to_matrix().to_4x4()
            head = pa.head.copy()
            pa.matrix = Matrix.Translation(head) @ q @ Matrix.Translation(-head) @ pa.matrix
            bpy.context.view_layer.update()
    joints = {(b.name[len(M):] if b.name.startswith(M) else b.name): marm.matrix_world @ b.head for b in marm.pose.bones}
    bpy.ops.object.mode_set(mode="OBJECT")

    # bake the pose into the mesh, keep its vertex groups, drop the Mixamo rig
    select_only(body)
    for mod in list(body.modifiers):
        if mod.type == "ARMATURE":
            bpy.ops.object.modifier_apply(modifier=mod.name)
    world = body.matrix_world.copy()
    body.parent = None
    body.matrix_world = world
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in objs:
        if o is not body:
            bpy.data.objects.remove(o, do_unlink=True)

    # --- move the old bones onto the new joints, keeping each bone's direction (the actions stay valid)
    targets = {old: joints[m] for old, m in JOINTS.items()}
    targets["Belly"] = joints["Spine1"] + Vector((0.0, -0.16, 0.0))
    targets["BeardUpper"] = joints["headfront"]
    targets["BeardLower"] = targets["BeardUpper"] + (rest_old["BeardLower"] - rest_old["BeardUpper"])
    select_only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    ainv = arm.matrix_world.inverted()
    eb = arm.data.edit_bones
    for b in eb:
        b.use_connect = False
    for name, world_p in targets.items():
        b = eb[name]
        d = (ainv @ world_p) - b.head
        b.head += d
        b.tail += d
    bpy.ops.object.mode_set(mode="OBJECT")

    # --- Meshy weights onto the old bone names
    groups = {g.index: (g.name[len(M):] if g.name.startswith(M) else g.name) for g in body.vertex_groups}
    acc = {}
    for v in body.data.vertices:
        for g in v.groups:
            src = groups[g.group]
            tgt = WEIGHTS.get(src) or (
                "Hand_L" if src.startswith("RightHand") else "Hand_R" if src.startswith("LeftHand") else "Root"
            )
            acc.setdefault(tgt, {}).setdefault(v.index, 0.0)
            acc[tgt][v.index] += g.weight
    body.vertex_groups.clear()
    for tgt, ws in acc.items():
        vg = body.vertex_groups.new(name=tgt)
        for i, w in ws.items():
            vg.add([i], min(w, 1.0), "REPLACE")
    add_fingers(body, arm, "_L", targets["Hand_L"])
    add_fingers(body, arm, "_R", targets["Hand_R"])
    body.name = "SantaMeshyBody"
    body.parent = arm
    mod = body.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm
    select_only(body)
    bpy.ops.object.shade_smooth()

    for o in list(bpy.data.objects):  # importer bone display shapes
        if o.type == "MESH" and o is not body:
            bpy.data.objects.remove(o, do_unlink=True)

    arm.animation_data.action = bpy.data.actions["Idle"]
    bpy.context.scene.frame_set(1)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", export_yup=True, export_apply=False,
        export_materials="EXPORT", export_normals=True, export_texcoords=True,
        export_vertex_color="MATERIAL", export_all_vertex_colors=True, export_cameras=False, export_lights=False,
        export_animations=True, export_animation_mode="ACTIONS", export_nla_strips=False, export_skins=True,
        export_def_bones=True, export_bake_animation=True, export_force_sampling=True,
    )
    print(f"SANTA_OK scale={k:.4f} groups={sorted(acc)} out={out}")


main()
