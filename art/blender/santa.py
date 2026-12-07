import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    apply_transforms,
    bake_vertical_gradient,
    clean_bmesh_watertight,
    create_bmesh_object,
    export_glb,
    faceted_box,
    faceted_ellipsoid,
    faceted_prism,
    faceted_tuft,
    fill_vertex_color,
    join_objects,
    lathe_profile,
    make_empty,
    make_material,
    parse_out_arg,
    reset_scene,
    set_active,
    swept_tube,
    unify_vertex_colored_mesh,
)


def belly_front_y(z: float) -> float:
    """Returns front-crest Y (negative = toward player) of Santa's huge round belly at height z."""
    if z < 0.16:
        return -0.36
    if z > 0.80:
        return -0.22
    t = (z - 0.16) / (0.80 - 0.16)
    bulge = math.sin(min(1.0, max(0.0, t)) * math.pi)
    belly_peak = math.exp(-((z - 0.39) / 0.22) ** 2)
    return -0.22 - 0.15 * bulge - 0.27 * belly_peak


def build_fat_torso_mesh(mat_red):
    """Builds a sculpted faceted pear-bellied Santa coat torso (belly width ~ 1.65x shoulder width)."""
    # (z, rx, ry_front, ry_back, y_offset)
    rings_spec = [
        (0.16, 0.44, 0.39, 0.34, -0.04),
        (0.20, 0.47, 0.45, 0.35, -0.06),
        (0.25, 0.49, 0.51, 0.36, -0.07),
        (0.31, 0.50, 0.55, 0.36, -0.08),
        (0.38, 0.49, 0.56, 0.35, -0.08),  # belly crest ~ 0.98m wide!
        (0.45, 0.46, 0.52, 0.33, -0.07),
        (0.52, 0.41, 0.44, 0.30, -0.05),
        (0.59, 0.36, 0.36, 0.27, -0.04),
        (0.66, 0.32, 0.30, 0.24, -0.03),
        (0.73, 0.28, 0.24, 0.21, -0.02),
        (0.79, 0.23, 0.20, 0.18, -0.02),
        (0.83, 0.18, 0.16, 0.16, -0.03),
    ]
    segs = 28
    bm = bmesh.new()
    bot_pole = bm.verts.new((0.0, -0.04, 0.155))
    top_pole = bm.verts.new((0.0, -0.03, 0.835))

    rings = []
    for z, rx, ryf, ryb, y_off in rings_spec:
        ring = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ry = ryf if sa < 0.0 else ryb
            # Slight faceted coat rib variation
            rib = 1.0 + 0.015 * math.cos(ang * 6.0)
            x = ca * rx * rib
            y = y_off + sa * ry * rib
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for s in range(segs):
        s_next = (s + 1) % segs
        bm.faces.new((bot_pole, rings[0][s_next], rings[0][s]))
        for r in range(len(rings) - 1):
            bm.faces.new((rings[r][s], rings[r][s_next], rings[r + 1][s_next], rings[r + 1][s]))
        bm.faces.new((rings[-1][s], rings[-1][s_next], top_pole))

    obj = create_bmesh_object("SantaBelly", bm, mat=mat_red)
    bake_vertical_gradient(obj, PALETTE["dark_red"], PALETTE["red"])
    return obj


def build_conforming_belt(mat_belt, mat_gold):
    """Builds a watertight faceted belt hugging the huge belly + oversized gold buckle & prong."""
    segs = 28
    # Cross-section in radial/Z around belly contour at z = 0.305..0.405
    bm = bmesh.new()
    belt_rings = []
    z_bot, z_top = 0.305, 0.405
    r_in_scale = 0.96
    r_out_scale = 1.045
    y_off = -0.08
    rx, ryf, ryb = 0.495, 0.562, 0.355

    prof = [
        (r_in_scale, z_bot),
        (r_out_scale, z_bot),
        (r_out_scale, z_top),
        (r_in_scale, z_top),
    ]
    for s in range(segs):
        ang = (s / segs) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        ry = ryf if sa < 0.0 else ryb
        ring = []
        for rs, z in prof:
            ring.append(bm.verts.new((ca * rx * rs, y_off + sa * ry * rs, z)))
        belt_rings.append(ring)

    for s in range(segs):
        s_next = (s + 1) % segs
        for p in range(4):
            p_next = (p + 1) % 4
            bm.faces.new((belt_rings[s][p], belt_rings[s_next][p], belt_rings[s_next][p_next], belt_rings[s][p_next]))

    belt = create_bmesh_object("Belt", bm, mat=mat_belt)

    # Oversized beveled gold buckle on belly front crest (y ~ -0.655, z ~ 0.355)
    by = -0.655
    bz = 0.355
    b_top = faceted_box("BuckleT", 0.22, 0.038, 0.028, (0.0, by, bz + 0.058), mat_gold, bevel_w=0.004)
    b_bot = faceted_box("BuckleB", 0.22, 0.038, 0.028, (0.0, by, bz - 0.058), mat_gold, bevel_w=0.004)
    b_l = faceted_box("BuckleL", 0.030, 0.038, 0.140, (-0.096, by, bz), mat_gold, bevel_w=0.004)
    b_r = faceted_box("BuckleR", 0.030, 0.038, 0.140, (0.096, by, bz), mat_gold, bevel_w=0.004)
    b_prong = faceted_box("BuckleProng", 0.020, 0.042, 0.088, (0.0, by - 0.005, bz), mat_gold, bevel_w=0.003)
    b_keeper = faceted_box("BeltKeeper", 0.028, 0.046, 0.120, (-0.138, by + 0.022, bz), mat_belt, rot=(0.0, 0.0, -0.22), bevel_w=0.003)
    return [belt, b_top, b_bot, b_l, b_r, b_prong, b_keeper]


def assign_single_bone_weights(obj, bone_name: str):
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    all_verts = [v.index for v in obj.data.vertices]
    if all_verts:
        vg.add(all_verts, 1.0, "REPLACE")


def assign_torso_weights(obj):
    """Weights torso cleanly across Root, Spine, Chest, Neck, and Belly jiggle bone."""
    names = ("Root", "Spine", "Chest", "Neck", "Belly")
    vgs = {n: (obj.vertex_groups.get(n) or obj.vertex_groups.new(name=n)) for n in names}
    for v in obj.data.vertices:
        z = v.co.z
        y = v.co.y
        w = {}
        # Belly jiggle bone captures forward belly bulge (y < -0.26, z in [0.20, 0.56])
        belly_fwd = max(0.0, min(1.0, (-y - 0.24) / 0.24))
        belly_z = math.exp(-((z - 0.37) / 0.17) ** 2)
        w_belly = belly_fwd * belly_z * 0.85

        w_root = math.exp(-((z - 0.17) / 0.14) ** 2)
        w_spine = math.exp(-((z - 0.36) / 0.20) ** 2)
        w_chest = math.exp(-((z - 0.64) / 0.20) ** 2)
        w_neck = math.exp(-((z - 0.82) / 0.11) ** 2)

        w["Root"] = w_root
        w["Spine"] = w_spine * (1.0 - w_belly * 0.7)
        w["Chest"] = w_chest
        w["Neck"] = w_neck
        w["Belly"] = w_belly
        tot = sum(w.values())
        if tot < 1e-5:
            vgs["Spine"].add([v.index], 1.0, "REPLACE")
        else:
            for k, val in w.items():
                if val > 0.01:
                    vgs[k].add([v.index], val / tot, "REPLACE")


def assign_beard_weights(obj):
    """Weights beard tufts across Head, BeardUpper, and BeardLower jiggle bones."""
    vgs = {n: (obj.vertex_groups.get(n) or obj.vertex_groups.new(name=n)) for n in ("Head", "BeardUpper", "BeardLower")}
    for v in obj.data.vertices:
        z = v.co.z
        if z >= 0.88:
            t = max(0.0, min(1.0, (0.98 - z) / 0.10))
            vgs["Head"].add([v.index], 1.0 - t * 0.6, "REPLACE")
            if t > 0.02:
                vgs["BeardUpper"].add([v.index], t * 0.6, "REPLACE")
        elif z >= 0.60:
            t = (0.88 - z) / 0.28
            vgs["Head"].add([v.index], 0.4 * (1.0 - t), "REPLACE")
            vgs["BeardUpper"].add([v.index], 0.6 + 0.4 * (1.0 - t * 0.7), "REPLACE")
            if t > 0.25:
                vgs["BeardLower"].add([v.index], (t - 0.25) * 0.5, "REPLACE")
        else:
            t = max(0.0, min(1.0, (0.60 - z) / 0.22))
            vgs["BeardUpper"].add([v.index], 0.35 * (1.0 - t), "REPLACE")
            vgs["BeardLower"].add([v.index], 0.65 + 0.35 * t, "REPLACE")


def assign_arm_weights(obj, side: str, x_shoulder: float):
    sign = -1.0 if side == "L" else 1.0
    sh_b = f"Shoulder_{side}"
    up_b = f"UpperArm_{side}"
    fo_b = f"Forearm_{side}"
    ha_b = f"Hand_{side}"
    vgs = {b: (obj.vertex_groups.get(b) or obj.vertex_groups.new(name=b)) for b in (sh_b, up_b, fo_b, ha_b)}
    for v in obj.data.vertices:
        dist_forward = -v.co.y
        dx = (v.co.x - x_shoulder) * sign
        if dist_forward < 0.0 or (dx < -0.02 and v.co.z > 0.68):
            vgs[sh_b].add([v.index], 1.0, "REPLACE")
        elif dist_forward < 0.16:
            t = max(0.0, min(1.0, dist_forward / 0.16))
            vgs[sh_b].add([v.index], 1.0 - t, "REPLACE")
            vgs[up_b].add([v.index], t, "REPLACE")
        elif dist_forward < 0.32:
            t = (dist_forward - 0.16) / 0.16
            vgs[up_b].add([v.index], 1.0 - t, "REPLACE")
            vgs[fo_b].add([v.index], t, "REPLACE")
        else:
            t = max(0.0, min(1.0, (dist_forward - 0.32) / 0.10))
            vgs[fo_b].add([v.index], 1.0 - t, "REPLACE")
            vgs[ha_b].add([v.index], t, "REPLACE")


def create_armature():
    arm_data = bpy.data.armatures.new("SantaArmatureData")
    arm_obj = bpy.data.objects.new("SantaArmature", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    set_active(arm_obj)
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connected=False):
        b = eb.new(name)
        b.head = head
        b.tail = tail
        if parent is not None:
            b.parent = parent
            b.use_connect = connected
        return b

    # Spine & Head chain (Santa faces -Y_blender = +Z_three)
    b_root = add_bone("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.16))
    b_spine = add_bone("Spine", (0.0, 0.0, 0.16), (0.0, -0.03, 0.44), b_root, True)
    b_chest = add_bone("Chest", (0.0, -0.03, 0.44), (0.0, -0.04, 0.78), b_spine, True)
    b_neck = add_bone("Neck", (0.0, -0.04, 0.78), (0.0, -0.06, 0.88), b_chest, True)
    b_head = add_bone("Head", (0.0, -0.06, 0.88), (0.0, -0.06, 1.22), b_neck, True)
    add_bone("HatTip", (-0.12, -0.04, 1.38), (-0.37, -0.01, 1.25), b_head, False)

    # Secondary-motion jiggle bones (belly + two-segment long beard)
    add_bone("Belly", (0.0, -0.14, 0.37), (0.0, -0.52, 0.37), b_spine, False)
    b_beard_u = add_bone("BeardUpper", (0.0, -0.26, 0.88), (0.0, -0.45, 0.64), b_head, False)
    add_bone("BeardLower", (0.0, -0.45, 0.64), (0.0, -0.54, 0.38), b_beard_u, True)

    # Broad round shoulders & short arms
    b_sh_l = add_bone("Shoulder_L", (-0.24, -0.02, 0.70), (-0.43, -0.03, 0.68), b_chest, False)
    b_up_l = add_bone("UpperArm_L", (-0.43, -0.03, 0.68), (-0.49, -0.20, 0.54), b_sh_l, True)
    b_fo_l = add_bone("Forearm_L", (-0.49, -0.20, 0.54), (-0.45, -0.38, 0.50), b_up_l, True)
    add_bone("Hand_L", (-0.45, -0.38, 0.50), (-0.43, -0.50, 0.50), b_fo_l, True)

    b_sh_r = add_bone("Shoulder_R", (0.24, -0.02, 0.70), (0.43, -0.03, 0.68), b_chest, False)
    b_up_r = add_bone("UpperArm_R", (0.43, -0.03, 0.68), (0.49, -0.20, 0.54), b_sh_r, True)
    b_fo_r = add_bone("Forearm_R", (0.49, -0.20, 0.54), (0.44, -0.38, 0.52), b_up_r, True)
    add_bone("Hand_R", (0.44, -0.38, 0.52), (0.42, -0.50, 0.52), b_fo_r, True)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_keyed_action(arm_obj, name: str, frame_poses: dict):
    action = bpy.data.actions.new(name=name)
    action.use_fake_user = True
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = action

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)

    for frame, bone_dict in sorted(frame_poses.items()):
        bpy.context.scene.frame_set(frame)
        for pb in arm_obj.pose.bones:
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
        for bone_name, vals in bone_dict.items():
            pb = arm_obj.pose.bones[bone_name]
            if "rot" in vals:
                pb.rotation_euler = vals["rot"]
            if "loc" in vals:
                pb.location = vals["loc"]
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
            if "loc" in vals or bone_name == "Root":
                pb.keyframe_insert(data_path="location", frame=frame)

    return action


def build_santa():
    reset_scene()

    mat_red = make_material("SantaRed", PALETTE["red"], roughness=0.68, use_vertex_color=True)
    mat_fur = make_material("SantaFur", PALETTE["snow"], roughness=0.80, use_vertex_color=True)
    mat_belt = make_material("SantaBelt", PALETTE["charcoal"], roughness=0.45)
    mat_gold = make_material("SantaGold", PALETTE["gold"], roughness=0.25, metallic=0.82)
    mat_skin = make_material("SantaSkin", PALETTE["skin"], roughness=0.62, use_vertex_color=True)
    mat_cheek = make_material("SantaCheek", PALETTE["cheek"], roughness=0.65)
    mat_nose = make_material("SantaNose", PALETTE["nose"], roughness=0.22, emission=PALETTE["nose"], emission_strength=0.35)
    mat_eye = make_material("SantaEye", PALETTE["charcoal"], roughness=0.18)
    mat_mug = make_material("EggnogMugGreen", PALETTE["mug_green"], roughness=0.32, use_vertex_color=True)
    mat_cream = make_material("EggnogFoam", PALETTE["eggnog"], roughness=0.55)
    mat_cin = make_material("CinnamonStick", PALETTE["wood"], roughness=0.75)

    arm_obj = create_armature()

    # 1. Short Thick Legs & Chunky Boots (weighted to Root)
    boot_parts = []
    for sx in (-0.24, 0.24):
        leg = swept_tube(
            f"Leg_{sx}",
            [(sx, -0.04, 0.22), (sx, -0.20, 0.14), (sx, -0.25, -0.10)],
            [0.145, 0.130, 0.105],
            mat_red,
            sides=10,
            subdiv_per_seg=1,
        )
        bake_vertical_gradient(leg, PALETTE["dark_red"], PALETTE["red"])
        boot_cuff = lathe_profile(
            f"BootCuff_{sx}",
            [(0.095, -0.14), (0.125, -0.13), (0.128, -0.07), (0.095, -0.06)],
            mat_fur,
            segments=12,
            closed_loop=True,
        )
        boot_cuff.location = (sx, -0.25, 0.0)
        apply_transforms(boot_cuff)
        boot_shaft = faceted_prism(f"BootShaft_{sx}", 10, 0.112, 0.105, 0.20, (sx, -0.25, -0.24), mat_belt, bevel_w=0.004)
        boot_toe = faceted_ellipsoid(f"BootToe_{sx}", 0.105, (0.95, 1.35, 0.72), (sx, -0.34, -0.31), mat_belt, subdivisions=1)
        boot_sole = faceted_box(f"BootSole_{sx}", 0.20, 0.30, 0.042, (sx, -0.30, -0.36), mat_belt, bevel_w=0.005)
        boot_parts.extend([leg, boot_cuff, boot_shaft, boot_toe, boot_sole])
    boots_mesh = join_objects("SantaBoots", boot_parts)
    assign_single_bone_weights(boots_mesh, "Root")

    # 2. Huge Round Belly Torso + Fur Trim + Buttons + Belt & Buckle
    belly = build_fat_torso_mesh(mat_red)

    # Chunky faceted fur hem around coat bottom (26 overlapping puffs)
    fur_parts = []
    for i in range(26):
        ang = (i / 26) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        rx = 0.465
        ry = 0.44 if sa < 0.0 else 0.36
        fx = ca * rx
        fy = -0.05 + sa * ry
        p = faceted_ellipsoid(f"FurHem_{i}", 0.076, (1.05, 1.05, 0.85), (fx, fy, 0.185), mat_fur, subdivisions=2, noise_amp=0.10, seed=10 + i)
        fur_parts.append(p)

    # Vertical coat fur placket running up the belly front
    placket_pts = [(0.0, belly_front_y(z) + 0.015, z) for z in (0.20, 0.30, 0.40, 0.52, 0.65, 0.78)]
    fur_strip = faceted_tuft("FurStrip", placket_pts, [0.058, 0.064, 0.062, 0.058, 0.052, 0.044], [0.044] * 6, mat_fur, sides=10)

    # Plush collar puffs around neck
    for i in range(16):
        ang = (i / 16) * math.tau
        fx = math.cos(ang) * 0.23
        fy = -0.05 + math.sin(ang) * 0.21
        p = faceted_ellipsoid(f"Collar_{i}", 0.064, (1.05, 1.0, 0.82), (fx, fy, 0.80), mat_fur, subdivisions=2, noise_amp=0.08, seed=60 + i)
        fur_parts.append(p)

    # 3 faceted brass coat buttons below & above belt
    buttons = []
    for bz in (0.24, 0.50, 0.64):
        by = belly_front_y(bz) - 0.025
        btn = faceted_prism(f"Btn_{bz}", 10, 0.026, 0.022, 0.018, (0.0, by, bz), mat_gold, rot=(math.pi / 2, 0.0, 0.0), bevel_w=0.002)
        buttons.append(btn)

    belt_parts = build_conforming_belt(mat_belt, mat_gold)
    torso_mesh = join_objects("SantaTorso", [belly, fur_strip] + fur_parts + buttons + belt_parts)
    assign_torso_weights(torso_mesh)

    # 3. Expressive Round Head, Rosy Cheeks, Big Red Nose, Bushy Brows & Hat Base
    head_base = faceted_ellipsoid("HeadBase", 0.25, (1.06, 1.00, 0.96), (0.0, -0.06, 1.04), mat_skin, subdivisions=2)
    bake_vertical_gradient(head_base, (0.86, 0.60, 0.48, 1.0), PALETTE["skin"])

    ear_l = faceted_ellipsoid("EarL", 0.052, (0.55, 0.85, 1.15), (-0.255, -0.05, 1.04), mat_skin, subdivisions=1)
    ear_r = faceted_ellipsoid("EarR", 0.052, (0.55, 0.85, 1.15), (0.255, -0.05, 1.04), mat_skin, subdivisions=1)

    cheek_l = faceted_ellipsoid("CheekL", 0.058, (1.1, 0.75, 0.95), (-0.140, -0.255, 1.005), mat_cheek, subdivisions=1)
    cheek_r = faceted_ellipsoid("CheekR", 0.058, (1.1, 0.75, 0.95), (0.140, -0.255, 1.005), mat_cheek, subdivisions=1)
    nose = faceted_ellipsoid("SantaNose", 0.064, (1.14, 1.05, 0.94), (0.0, -0.320, 1.022), mat_nose, subdivisions=2)

    eye_parts = []
    for sx in (-0.090, 0.090):
        e = faceted_ellipsoid(f"Eye_{sx}", 0.030, (1.0, 0.72, 1.18), (sx, -0.282, 1.072), mat_eye, subdivisions=1)
        eye_parts.append(e)

    # Bushy faceted eyebrows
    brow_l = faceted_tuft("BrowL", [(-0.042, -0.288, 1.118), (-0.095, -0.290, 1.140), (-0.155, -0.258, 1.116)], [0.022, 0.028, 0.014], [0.018, 0.024, 0.012], mat_fur, sides=6)
    brow_r = faceted_tuft("BrowR", [(0.042, -0.288, 1.118), (0.095, -0.290, 1.140), (0.155, -0.258, 1.116)], [0.022, 0.028, 0.014], [0.018, 0.024, 0.012], mat_fur, sides=6)

    # Sweeping curly faceted moustache
    stache_l = faceted_tuft(
        "MustacheL",
        [(0.0, -0.305, 0.968), (-0.065, -0.312, 0.952), (-0.130, -0.288, 0.960), (-0.172, -0.252, 0.992)],
        [0.036, 0.046, 0.032, 0.014],
        [0.030, 0.038, 0.026, 0.012],
        mat_fur,
        sides=7,
    )
    stache_r = faceted_tuft(
        "MustacheR",
        [(0.0, -0.305, 0.968), (0.065, -0.312, 0.952), (0.130, -0.288, 0.960), (0.172, -0.252, 0.992)],
        [0.036, 0.046, 0.032, 0.014],
        [0.030, 0.038, 0.026, 0.012],
        mat_fur,
        sides=7,
    )

    # Bushy faceted white hair wrapping around back & sides of head beneath hat band
    hair_parts = []
    for i in range(9):
        ang = math.radians(-128 + i * 32)
        hx = math.sin(ang) * 0.228
        hy = -0.06 + math.cos(ang) * 0.222
        for row_z, row_r in ((1.09, 0.072), (0.98, 0.068)):
            hp = faceted_ellipsoid(
                f"Hair_{i}_{row_z}",
                row_r,
                (1.15, 0.90, 1.12),
                (hx, hy, row_z),
                mat_fur,
                subdivisions=1,
            )
            fill_vertex_color(hp, PALETTE["snow"])
            hair_parts.append(hp)

    # Hat fur band (chunky faceted puffs seated slightly higher so eyes & brows read clearly)
    hat_band_parts = []
    for i in range(18):
        ang = (i / 18) * math.tau
        hx = math.cos(ang) * 0.246
        hy = -0.06 + math.sin(ang) * 0.240
        hb = faceted_ellipsoid(f"HatBand_{i}", 0.062, (1.05, 1.0, 0.85), (hx, hy, 1.185), mat_fur, subdivisions=2, noise_amp=0.08, seed=100 + i)
        hat_band_parts.append(hb)

    hat_cone = swept_tube(
        "HatMain",
        [(0.0, -0.06, 1.20), (-0.03, -0.055, 1.31), (-0.12, -0.04, 1.41)],
        [0.244, 0.168, 0.088],
        mat_red,
        sides=16,
        subdiv_per_seg=2,
    )
    bake_vertical_gradient(hat_cone, PALETTE["dark_red"], PALETTE["red"])

    head_mesh = join_objects(
        "SantaHead",
        [head_base, ear_l, ear_r, cheek_l, cheek_r, nose, brow_l, brow_r, stache_l, stache_r, hat_cone] + eye_parts + hair_parts + hat_band_parts,
    )
    assign_single_bone_weights(head_mesh, "Head")

    # 4. LONG Chunky Faceted Beard Flowing Over the Huge Belly to the Belt (z = 1.02 -> 0.34)!
    beard_parts = []
    tuft_configs = [
        # (x_top, x_mid, x_tip, z_top, z_tip, w_base, depth_offset)
        (0.00, 0.00, 0.00, 0.95, 0.33, 0.135, -0.055),    # Center king lock reaching buckle!
        (-0.08, -0.10, -0.09, 0.96, 0.36, 0.112, -0.046), # Left-center long lock
        (0.08, 0.10, 0.09, 0.96, 0.36, 0.112, -0.046),    # Right-center long lock
        (-0.15, -0.19, -0.17, 0.98, 0.44, 0.092, -0.032), # Outer-left mid lock
        (0.15, 0.19, 0.17, 0.98, 0.44, 0.092, -0.032),    # Outer-right mid lock
        (-0.21, -0.25, -0.22, 1.01, 0.56, 0.072, -0.018), # Left sideburn cascade
        (0.21, 0.25, 0.22, 1.01, 0.56, 0.072, -0.018),    # Right sideburn cascade
        (-0.04, -0.05, -0.04, 0.92, 0.42, 0.088, -0.075), # Front layered mid-tuft L
        (0.04, 0.05, 0.04, 0.92, 0.42, 0.088, -0.075),    # Front layered mid-tuft R
        (0.00, 0.00, 0.00, 0.89, 0.48, 0.098, -0.088),    # Front volume ridge
        (-0.11, -0.13, -0.12, 0.91, 0.52, 0.075, -0.055), # Mid-left overlap lock
        (0.11, 0.13, 0.12, 0.91, 0.52, 0.075, -0.055),    # Mid-right overlap lock
    ]
    for idx, (xt, xm, xb, zt, zb, wb, doff) in enumerate(tuft_configs):
        z1 = zt
        z2 = zt * 0.68 + zb * 0.32
        z3 = zt * 0.34 + zb * 0.66
        z4 = zb
        def y_at(z_val, d):
            base_y = -0.25 if z_val > 0.84 else belly_front_y(z_val) * (1.0 - (abs(xm) / 0.58) * 0.35)
            return min(-0.25, base_y + d)

        pts = [
            (xt, y_at(z1, doff * 0.6), z1),
            (xm, y_at(z2, doff * 1.15), z2),
            ((xm + xb) * 0.5, y_at(z3, doff * 1.1), z3),
            (xb, y_at(z4, doff * 0.7), z4),
        ]
        rxs = [wb * 0.85, wb, wb * 0.74, wb * 0.24]
        rys = [wb * 0.55, wb * 0.68, wb * 0.52, wb * 0.18]
        t_obj = faceted_tuft(f"BeardTuft_{idx}", pts, rxs, rys, mat_fur, sides=8)
        bake_vertical_gradient(t_obj, PALETTE["snow_shadow"], PALETTE["snow"])
        beard_parts.append(t_obj)

    # Jaw/chin fullness backing
    chin_puff = faceted_ellipsoid("BeardChin", 0.17, (1.38, 0.88, 0.95), (0.0, -0.26, 0.90), mat_fur, subdivisions=2)
    bake_vertical_gradient(chin_puff, PALETTE["snow_shadow"], PALETTE["snow"])
    beard_parts.append(chin_puff)

    beard_mesh = join_objects("SantaBeard", beard_parts)
    assign_beard_weights(beard_mesh)

    # 5. Droopy Hat Tip & Faceted Fluffy Pom-Pom (weighted to HatTip bone)
    tip_cone = swept_tube(
        "HatTipCurve",
        [(-0.11, -0.04, 1.38), (-0.25, -0.02, 1.36), (-0.36, -0.01, 1.25)],
        [0.088, 0.056, 0.026],
        mat_red,
        sides=10,
        subdiv_per_seg=1,
    )
    bake_vertical_gradient(tip_cone, PALETTE["dark_red"], PALETTE["red"])
    pom = faceted_ellipsoid("HatPom", 0.072, (1.05, 1.05, 1.0), (-0.38, -0.01, 1.22), mat_fur, subdivisions=2, noise_amp=0.12, seed=77)
    fill_vertex_color(pom, PALETTE["snow"])
    hat_tip_mesh = join_objects("SantaHatTip", [tip_cone, pom])
    assign_single_bone_weights(hat_tip_mesh, "HatTip")

    # 6. Broad Shoulders, Short Thick Sleeves, Chunky Fur Cuffs & Big Mittens
    for side, sx in (("L", -1.0), ("R", 1.0)):
        arm_tube = swept_tube(
            f"ArmSleeve_{side}",
            [(sx * 0.26, -0.02, 0.70), (sx * 0.44, -0.04, 0.67), (sx * 0.50, -0.20, 0.54), (sx * 0.45, -0.37, 0.50)],
            [0.132, 0.122, 0.108, 0.098],
            mat_red,
            sides=12,
            subdiv_per_seg=2,
        )
        bake_vertical_gradient(arm_tube, PALETTE["dark_red"], PALETTE["red"])

        cuff = lathe_profile(
            f"ArmCuff_{side}",
            [(0.078, -0.036), (0.115, -0.032), (0.120, 0.0), (0.115, 0.032), (0.078, 0.036)],
            mat_fur,
            segments=16,
            closed_loop=True,
        )
        cuff.rotation_euler = (math.pi / 2, 0.0, sx * 0.12)
        cuff.location = (sx * 0.45, -0.38, 0.50)
        apply_transforms(cuff)
        fill_vertex_color(cuff, PALETTE["snow"])

        m_palm = faceted_ellipsoid(f"MittenPalm_{side}", 0.085, (0.95, 1.25, 0.72), (sx * 0.44, -0.47, 0.50), mat_belt, subdivisions=2)
        m_thumb = faceted_ellipsoid(f"MittenThumb_{side}", 0.044, (0.85, 1.25, 0.80), (sx * 0.365, -0.445, 0.53), mat_belt, subdivisions=1)
        m_thumb.rotation_euler = (0.0, 0.0, -sx * 0.35)
        apply_transforms(m_thumb)

        arm_joined = join_objects(f"SantaArm_{side}", [arm_tube, cuff, m_palm, m_thumb])
        assign_arm_weights(arm_joined, side, sx * 0.32)

    # 7. Eggnog Mug weighted to Hand_R
    mug_rz = [
        (0.0, 0.0),
        (0.068, 0.0),
        (0.076, 0.118),
        (0.064, 0.134),
        (0.056, 0.110),
        (0.0, 0.110),
    ]
    mug_body = lathe_profile("MugBody", mug_rz, mat_mug, segments=12)
    bake_vertical_gradient(mug_body, (0.08, 0.24, 0.14, 1.0), PALETTE["mug_green"])
    mug_handle = swept_tube(
        "MugHandle",
        [(0.066, 0.0, 0.096), (0.108, 0.0, 0.082), (0.108, 0.0, 0.040), (0.066, 0.0, 0.028)],
        [0.013, 0.013, 0.013, 0.013],
        mat_fur,
        sides=6,
        subdiv_per_seg=1,
    )
    foam = faceted_ellipsoid("MugFoam", 0.058, (1.0, 1.0, 0.46), (0.0, 0.0, 0.122), mat_cream, subdivisions=1)
    cinn = faceted_prism("Cinnamon", 6, 0.009, 0.008, 0.075, (0.025, -0.005, 0.145), mat_cin, rot=(0.15, 0.35, 0.0), bevel_w=0.001)
    mug = join_objects("EggnogMug", [mug_body, mug_handle, foam, cinn])
    mug.location = (0.42, -0.50, 0.44)
    apply_transforms(mug)
    assign_single_bone_weights(mug, "Hand_R")

    # Unify all skinned meshes into 1 single vertex-colored draw call
    santa_body = unify_vertex_colored_mesh(
        "SantaBody",
        [boots_mesh, torso_mesh, head_mesh, beard_mesh, hat_tip_mesh, bpy.data.objects["SantaArm_L"], bpy.data.objects["SantaArm_R"], mug],
        mat_name="SantaToonVertex",
        roughness=0.68,
    )
    santa_body.parent = arm_obj
    mod = santa_body.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Bone-parented Empty Anchors
    head_anchor = make_empty("HeadAnchor")
    head_anchor.parent = arm_obj
    head_anchor.parent_type = "BONE"
    head_anchor.parent_bone = "Head"

    held_l = make_empty("HeldItemAnchor_L")
    held_l.parent = arm_obj
    held_l.parent_type = "BONE"
    held_l.parent_bone = "Hand_L"

    eggnog_r = make_empty("EggnogAnchor_R")
    eggnog_r.parent = arm_obj
    eggnog_r.parent_type = "BONE"
    eggnog_r.parent_bone = "Hand_R"

    # 8. Blender Skeletal Actions (with Belly + Beard + HatTip secondary motion)
    add_keyed_action(
        arm_obj,
        "Idle",
        {
            1: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
            24: {"Chest": {"rot": (0.03, 0.015, 0.0)}, "Belly": {"rot": (0.05, 0.0, 0.0)}, "Head": {"rot": (-0.025, -0.015, 0.0)}, "BeardUpper": {"rot": (0.03, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.09, 0.0)}},
            48: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "SipMug",
        {
            1: {"UpperArm_R": {"rot": (0.0, 0.0, 0.0)}, "Forearm_R": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}},
            14: {"UpperArm_R": {"rot": (0.44, 0.0, -0.18)}, "Forearm_R": {"rot": (0.46, 0.0, -0.22)}, "Head": {"rot": (-0.12, 0.0, 0.0)}, "BeardUpper": {"rot": (-0.06, 0.0, 0.0)}},
            24: {"UpperArm_R": {"rot": (0.48, 0.0, -0.18)}, "Forearm_R": {"rot": (0.50, 0.0, -0.22)}, "Head": {"rot": (-0.16, 0.0, 0.0)}, "BeardUpper": {"rot": (-0.08, 0.0, 0.0)}},
            38: {"UpperArm_R": {"rot": (0.0, 0.0, 0.0)}, "Forearm_R": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Hiccup",
        {
            1: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
            6: {"Chest": {"rot": (-0.14, 0.0, 0.0)}, "Belly": {"rot": (-0.18, 0.0, 0.0)}, "Head": {"rot": (-0.20, 0.0, 0.05)}, "BeardUpper": {"rot": (-0.14, 0.0, 0.0)}, "BeardLower": {"rot": (0.12, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.28, 0.0)}},
            14: {"Chest": {"rot": (0.05, 0.0, 0.0)}, "Belly": {"rot": (0.10, 0.0, 0.0)}, "Head": {"rot": (0.06, 0.0, -0.03)}, "BeardUpper": {"rot": (0.08, 0.0, 0.0)}, "BeardLower": {"rot": (-0.08, 0.0, 0.0)}, "HatTip": {"rot": (0.0, -0.12, 0.0)}},
            22: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "BeardLower": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Laugh",
        {
            1: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.0, 0.0, 0.0)}},
            10: {"Chest": {"rot": (-0.18, 0.0, 0.0)}, "Belly": {"rot": (0.18, 0.0, 0.0)}, "Head": {"rot": (-0.24, 0.0, 0.04)}, "BeardUpper": {"rot": (-0.15, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.55, 0.0, 0.0)}},
            20: {"Chest": {"rot": (0.06, 0.0, 0.0)}, "Belly": {"rot": (-0.14, 0.0, 0.0)}, "Head": {"rot": (-0.08, 0.0, -0.04)}, "BeardUpper": {"rot": (0.10, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.35, 0.0, 0.0)}},
            30: {"Chest": {"rot": (-0.18, 0.0, 0.0)}, "Belly": {"rot": (0.18, 0.0, 0.0)}, "Head": {"rot": (-0.24, 0.0, 0.04)}, "BeardUpper": {"rot": (-0.15, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.58, 0.0, 0.0)}},
            44: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Thinking",
        {
            1: {"Chest": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.08, 0.06, 0.04)}, "UpperArm_L": {"rot": (0.52, 0.0, 0.24)}, "Forearm_L": {"rot": (0.48, 0.0, 0.25)}},
            20: {"Chest": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.10, -0.05, 0.06)}, "BeardUpper": {"rot": (0.0, 0.05, 0.0)}, "UpperArm_L": {"rot": (0.56, 0.0, 0.28)}, "Forearm_L": {"rot": (0.52, 0.0, 0.18)}},
            40: {"Chest": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.08, 0.06, 0.04)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "UpperArm_L": {"rot": (0.52, 0.0, 0.24)}, "Forearm_L": {"rot": (0.48, 0.0, 0.25)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "HitStagger",
        {
            1: {"Spine": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}},
            8: {"Spine": {"rot": (-0.34, 0.0, 0.08)}, "Belly": {"rot": (-0.22, 0.0, 0.0)}, "Head": {"rot": (-0.50, 0.0, -0.10)}, "BeardUpper": {"rot": (-0.28, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.45, 0.0)}, "UpperArm_L": {"rot": (0.25, 0.0, -0.35)}, "UpperArm_R": {"rot": (0.25, 0.0, 0.35)}},
            22: {"Spine": {"rot": (0.08, 0.0, -0.04)}, "Belly": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.12, 0.0, 0.05)}, "BeardUpper": {"rot": (0.14, 0.0, 0.0)}, "HatTip": {"rot": (0.0, -0.18, 0.0)}},
            36: {"Spine": {"rot": (0.0, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "BeardUpper": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "FallKO",
        {
            1: {"Root": {"rot": (0.0, 0.0, 0.0), "loc": (0.0, 0.0, 0.0)}},
            14: {"Root": {"rot": (0.08, 0.0, -0.04), "loc": (0.0, -0.04, 0.0)}, "Head": {"rot": (0.10, 0.0, -0.05)}, "HatTip": {"rot": (0.0, -0.14, 0.0)}},
            34: {"Root": {"rot": (-0.75, 0.0, 0.08), "loc": (0.0, 0.35, -0.18)}, "Head": {"rot": (-0.28, 0.0, 0.14)}, "BeardUpper": {"rot": (-0.22, 0.0, 0.0)}, "UpperArm_L": {"rot": (0.4, 0.0, -0.45)}, "UpperArm_R": {"rot": (0.4, 0.0, 0.45)}},
            54: {"Root": {"rot": (-1.18, 0.0, 0.14), "loc": (0.0, 0.55, -0.34)}, "Head": {"rot": (-0.22, 0.0, 0.18)}, "BeardUpper": {"rot": (-0.12, 0.0, 0.0)}, "UpperArm_L": {"rot": (0.3, 0.0, -0.55)}, "UpperArm_R": {"rot": (0.3, 0.0, 0.55)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Doze",
        {
            1: {"Chest": {"rot": (0.18, 0.0, 0.0)}, "Head": {"rot": (0.32, 0.0, 0.0)}},
            24: {"Chest": {"rot": (0.24, 0.0, 0.03)}, "Belly": {"rot": (0.06, 0.0, 0.0)}, "Head": {"rot": (0.42, 0.0, -0.05)}},
            48: {"Chest": {"rot": (0.18, 0.0, 0.0)}, "Belly": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.32, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "ItemReach",
        {
            1: {"UpperArm_L": {"rot": (0.0, 0.0, 0.0)}, "Forearm_L": {"rot": (0.0, 0.0, 0.0)}, "Chest": {"rot": (0.0, 0.0, 0.0)}},
            12: {"UpperArm_L": {"rot": (0.50, 0.0, 0.12)}, "Forearm_L": {"rot": (0.20, 0.0, 0.0)}, "Chest": {"rot": (0.15, 0.0, 0.0)}},
            26: {"UpperArm_L": {"rot": (0.65, 0.0, -0.12)}, "Forearm_L": {"rot": (0.34, 0.0, -0.14)}, "Chest": {"rot": (0.05, 0.0, 0.0)}},
            40: {"UpperArm_L": {"rot": (0.0, 0.0, 0.0)}, "Forearm_L": {"rot": (0.0, 0.0, 0.0)}, "Chest": {"rot": (0.0, 0.0, 0.0)}},
        },
    )

    arm_obj.animation_data.action = bpy.data.actions["Idle"]
    bpy.context.scene.frame_set(1)

    out_path = parse_out_arg("client/public/assets/models/santa.glb")
    export_glb(out_path, animated=True)


if __name__ == "__main__":
    build_santa()
