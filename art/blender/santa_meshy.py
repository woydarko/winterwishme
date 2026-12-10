"""Builds client santa.glb: the Meshy Santa's body on the original Santa rig and animations (owner, 2026-12-10:
"only change the model, keep the animation").

santa.py builds the original Santa (17-bone SantaArmature, its 9 actions, the eggnog mug). This script keeps that rig
and its actions, swaps the body for the Meshy model, and exports with smooth normals. The mug stays on the table
(table.py), not in Santa's hand (owner, 2026-12-10).

1. The Meshy character (Mixamo-rigged) is scaled like the old Santa and its arms are posed into the old rig's rest pose.
2. That pose is baked into the mesh, and the old bones are moved (not rotated) onto the new joints, so every action
   and every procedural bone rotation in client/src/scene behaves exactly as before.
3. The Meshy skin weights are renamed onto the old bone names.
4. The Meshy hands (long, spread fingers that read as broken however they were bent) are tucked into the sleeves, and
   each wrist gets a Meshy-generated white glove closed in a fist (owner, 2026-12-11), rigid on its Hand bone.

Usage:
  blender --background --factory-startup --python art/blender/santa_meshy.py -- <meshy_rigged.glb> <glove.glb> <out.glb>

Inputs (Meshy MCP `download_model`, format glb): rigged Santa = rigging task 01a25c9e-95b4-72d4-b5cc-1d50f2a1cd3f;
glove = text-to-3d refine task 01a260fe-2b88-7555-9f3c-a8be31075b4b (a right glove, latest + meshy-7 texture).
"""

import os
import sys

import bmesh
import bpy
import numpy as np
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


# The glove as Meshy made it: fist towards -X, cuff at +X, palm facing -Y, thumb +Z (checked in renders). GLOVE_WRIST
# is the glove point placed on Santa's wrist (where its cuff starts); GLOVE_SCALE sizes it to his hand; GLOVE_FACES is
# the decimated face count (Meshy's is 30k).
GLOVE_FIST, GLOVE_PALM, GLOVE_THUMB = Vector((-1, 0, 0)), Vector((0, -1, 0)), Vector((0, 0, 1))
GLOVE_WRIST, GLOVE_SCALE, GLOVE_FACES = Vector((0.85, 0, 0)), 0.14, 9000


def hand_frame(body, side, wrist):
    """Santa's hand from its vertices: the hand's vertices, wrist->fingertips, and the palm normal (out of the palm)."""
    hg = body.vertex_groups["Hand" + side]
    hand = [v for v in body.data.vertices if any(g.group == hg.index and g.weight >= 0.5 for g in v.groups)]
    reach = max((v.co - wrist).length for v in hand)
    tips = [v.co for v in hand if (v.co - wrist).length > 0.8 * reach]
    ax = (sum(tips, Vector()) / len(tips) - wrist).normalized()
    # palm normal: the fingers' thinnest direction, i.e. the smallest eigenvector of their covariance C (power
    # iteration on trace*I - C). Its sign happens to point out of the palm for both Meshy hands (checked in renders).
    fv = [v.co for v in hand if (v.co - wrist).dot(ax) > 0.11]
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
    assert nrm.z > 0.5, f"palm normal {nrm} is not up for {side}"
    return hand, ax, nrm


def skin_vertices(body):
    """Indices of vertices whose texture colour is skin (warm, not the red suit, not the white fur)."""
    img = next(n.image for n in body.active_material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    w, h = img.size
    px = np.asarray(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    uv = body.data.uv_layers.active.data
    skin = set()
    for loop in body.data.loops:
        u, v = uv[loop.index].uv
        r, g, b, _ = px[min(h - 1, int((v % 1) * h)), min(w - 1, int((u % 1) * w))]
        if r - b > 0.12 and g > 0.3:
            skin.add(loop.vertex_index)
    return skin


def tuck_hand(hand, wrist, ax, skin):
    """Shrinks the bare (skin) hand past the wrist to a stub inside the glove; the fur cuff, also on Hand, stays."""
    for v in hand:
        if v.index in skin and (v.co - wrist).dot(ax) > 0.0:
            v.co = wrist + (v.co - wrist) * 0.25


def add_glove(src, arm, side, wrist, ax, nrm, mirror):
    """A copy of the glove on this wrist, skinned whole to Hand<side>; mirror makes a left glove of the right one.
    The glove basis (fist, palm normal, thumb) goes onto the hand's (ax, palm normal, ax x palm normal): a right
    glove's thumb is fist x palm normal, so the unmirrored copy belongs on Santa's anatomical right hand."""
    g = src.copy()
    g.data = src.data.copy()
    bpy.context.scene.collection.objects.link(g)
    g.name = "SantaGlove" + side
    to_hand = Matrix((ax, nrm, ax.cross(nrm))).transposed() @ Matrix((GLOVE_FIST, GLOVE_PALM, GLOVE_THUMB))
    flip = Matrix.Diagonal((1, 1, -1, 1)) if mirror else Matrix.Identity(4)  # across the thumb axis
    g.matrix_world = Matrix.Translation(wrist) @ to_hand.to_4x4() @ Matrix.Scale(GLOVE_SCALE, 4) @ flip @ Matrix.Translation(-GLOVE_WRIST)
    select_only(g)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if mirror:  # a mirrored mesh is inside out
        bm = bmesh.new()
        bm.from_mesh(g.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        bm.to_mesh(g.data)
        bm.free()
    vg = g.vertex_groups.new(name="Hand" + side)
    vg.add([v.index for v in g.data.vertices], 1.0, "REPLACE")
    g.parent = arm
    g.modifiers.new(name="Armature", type="ARMATURE").object = arm
    bpy.ops.object.shade_smooth()
    return g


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
    rigged, glove_path, out = sys.argv[sys.argv.index("--") + 1 :][:3]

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
    frames = {side: hand_frame(body, side, targets["Hand" + side]) for side in ("_L", "_R")}
    skin = skin_vertices(body)
    for side, (hand, ax, _) in frames.items():
        tuck_hand(hand, targets["Hand" + side], ax, skin)
    body.name = "SantaMeshyBody"
    body.parent = arm
    mod = body.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm
    select_only(body)
    bpy.ops.object.shade_smooth()

    for o in list(bpy.data.objects):  # importer bone display shapes
        if o.type == "MESH" and o is not body:
            bpy.data.objects.remove(o, do_unlink=True)

    # --- the gloves (after the cleanup above, which drops every other mesh)
    glove = next(o for o in import_glb(glove_path) if o.type == "MESH")
    select_only(glove)
    dec = glove.modifiers.new(name="Decimate", type="DECIMATE")
    dec.ratio = min(1.0, GLOVE_FACES / len(glove.data.polygons))
    bpy.ops.object.modifier_apply(modifier=dec.name)
    for side, (_, ax, nrm) in frames.items():
        add_glove(glove, arm, side, targets["Hand" + side], ax, nrm, mirror=side == "_R")  # Hand_R: anatomical left
    bpy.data.objects.remove(glove, do_unlink=True)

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
