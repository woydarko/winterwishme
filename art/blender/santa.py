import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    add_bevel,
    add_displace,
    add_subsurf,
    apply_transforms,
    bake_vertical_gradient,
    create_bmesh_object,
    curve_tube,
    export_glb,
    join_objects,
    lathe_profile,
    make_empty,
    make_material,
    metaball_mesh,
    parse_out_arg,
    reset_scene,
    set_active,
    unify_vertex_colored_mesh,
)


def make_bevel_box(name, w, d, h, loc, mat, rot=(0.0, 0.0, 0.0), bevel_w=0.008):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    obj.rotation_euler = rot
    add_bevel(obj, width=bevel_w, segments=2)
    return obj


def assign_single_bone_weights(obj, bone_name: str):
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    all_verts = [v.index for v in obj.data.vertices]
    if all_verts:
        vg.add(all_verts, 1.0, "REPLACE")


def assign_smooth_weights_by_z(obj, bands):
    """bands: list of (bone_name, z_center, z_falloff). Normalizes weights per vertex."""
    mesh = obj.data
    vgs = {b: (obj.vertex_groups.get(b) or obj.vertex_groups.new(name=b)) for b, _, _ in bands}
    for v in mesh.vertices:
        z = v.co.z
        weights = {}
        total = 0.0
        for b, zc, falloff in bands:
            w = math.exp(-((z - zc) / max(1e-4, falloff)) ** 2)
            if w > 0.01:
                weights[b] = w
                total += w
        if total < 1e-5:
            best = min(bands, key=lambda item: abs(z - item[1]))[0]
            vgs[best].add([v.index], 1.0, "REPLACE")
        else:
            for b, w in weights.items():
                vgs[b].add([v.index], w / total, "REPLACE")


def assign_arm_weights(obj, side: str, x_shoulder: float):
    sign = -1.0 if side == "L" else 1.0
    sh_b = f"Shoulder_{side}"
    up_b = f"UpperArm_{side}"
    fo_b = f"Forearm_{side}"
    ha_b = f"Hand_{side}"
    vgs = {b: (obj.vertex_groups.get(b) or obj.vertex_groups.new(name=b)) for b in (sh_b, up_b, fo_b, ha_b)}
    for v in obj.data.vertices:
        # Weight smoothly from shoulder (y ~ 0, z ~ 0.72) along arm forward (-y) and down (-z)
        dist_forward = -v.co.y
        dx = (v.co.x - x_shoulder) * sign
        if dist_forward < -0.02 or (dx < -0.02 and v.co.z > 0.68):
            vgs[sh_b].add([v.index], 1.0, "REPLACE")
        elif dist_forward < 0.14:
            t = max(0.0, min(1.0, (dist_forward + 0.02) / 0.16))
            vgs[sh_b].add([v.index], 1.0 - t, "REPLACE")
            vgs[up_b].add([v.index], t, "REPLACE")
        elif dist_forward < 0.28:
            t = (dist_forward - 0.14) / 0.14
            vgs[up_b].add([v.index], 1.0 - t, "REPLACE")
            vgs[fo_b].add([v.index], t, "REPLACE")
        else:
            t = max(0.0, min(1.0, (dist_forward - 0.28) / 0.10))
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
    b_spine = add_bone("Spine", (0.0, 0.0, 0.16), (0.0, -0.02, 0.44), b_root, True)
    b_chest = add_bone("Chest", (0.0, -0.02, 0.44), (0.0, -0.03, 0.78), b_spine, True)
    b_neck = add_bone("Neck", (0.0, -0.03, 0.78), (0.0, -0.04, 0.90), b_chest, True)
    b_head = add_bone("Head", (0.0, -0.04, 0.90), (0.0, -0.04, 1.24), b_neck, True)
    add_bone("HatTip", (-0.11, -0.02, 1.39), (-0.34, 0.02, 1.33), b_head, False)

    # Left Arm (-X in Blender -> Santa's left on player's left when facing player? Wait: +X right, -X left)
    b_sh_l = add_bone("Shoulder_L", (-0.22, -0.02, 0.68), (-0.42, -0.02, 0.68), b_chest, False)
    b_up_l = add_bone("UpperArm_L", (-0.42, -0.02, 0.68), (-0.44, -0.18, 0.54), b_sh_l, True)
    b_fo_l = add_bone("Forearm_L", (-0.44, -0.18, 0.54), (-0.40, -0.34, 0.50), b_up_l, True)
    add_bone("Hand_L", (-0.40, -0.34, 0.50), (-0.38, -0.44, 0.50), b_fo_l, True)

    # Right Arm (+X)
    b_sh_r = add_bone("Shoulder_R", (0.22, -0.02, 0.68), (0.42, -0.02, 0.68), b_chest, False)
    b_up_r = add_bone("UpperArm_R", (0.42, -0.02, 0.68), (0.44, -0.18, 0.54), b_sh_r, True)
    b_fo_r = add_bone("Forearm_R", (0.44, -0.18, 0.54), (0.38, -0.34, 0.52), b_up_r, True)
    add_bone("Hand_R", (0.38, -0.34, 0.52), (0.36, -0.44, 0.52), b_fo_r, True)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_keyed_action(arm_obj, name: str, frame_poses: dict, fps: int = 24):
    """Creates a Blender Action with euler bone rotations & root locations across keyframes."""
    action = bpy.data.actions.new(name=name)
    action.use_fake_user = True
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = action

    # Reset all pose bones first
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)

    for frame, bone_dict in sorted(frame_poses.items()):
        bpy.context.scene.frame_set(frame)
        # Apply neutral defaults for bones touched across the action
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
    mat_fur = make_material("SantaFur", PALETTE["snow"], roughness=0.82)
    mat_belt = make_material("SantaBelt", PALETTE["charcoal"], roughness=0.45)
    mat_gold = make_material("SantaGold", PALETTE["gold"], roughness=0.25, metallic=0.85)
    mat_skin = make_material("SantaSkin", PALETTE["skin"], roughness=0.62, use_vertex_color=True)
    mat_cheek = make_material("SantaCheek", PALETTE["cheek"], roughness=0.65)
    mat_nose = make_material("SantaNose", PALETTE["nose"], roughness=0.24, emission=PALETTE["nose"], emission_strength=0.4)
    mat_eye = make_material("SantaEye", PALETTE["charcoal"], roughness=0.2)
    mat_mug = make_material("EggnogMugGreen", PALETTE["mug_green"], roughness=0.32, use_vertex_color=True)
    mat_cream = make_material("EggnogFoam", PALETTE["eggnog"], roughness=0.55)
    mat_cin = make_material("CinnamonStick", PALETTE["wood"], roughness=0.75)

    arm_obj = create_armature()

    # 1. Legs & Boots (weighted to Root)
    boot_parts = []
    for sx in (-0.21, 0.21):
        thigh = curve_tube(
            f"Thigh_{sx}",
            [(sx, -0.02, 0.14), (sx, -0.18, 0.12), (sx, -0.24, -0.02)],
            [0.115, 0.105, 0.092],
            mat_red,
            bevel_res=3,
            res_u=8,
        )
        boot = metaball_mesh(
            f"Boot_{sx}",
            [
                ((sx, -0.23, -0.18), 0.085, 1.2),
                ((sx, -0.22, -0.28), 0.085, 1.2),
                ((sx, -0.32, -0.30), 0.080, 1.2),
            ],
            resolution=0.028,
            mat=mat_belt,
        )
        boot_parts.extend([thigh, boot])
    boots_mesh = join_objects("SantaBoots", boot_parts)
    assign_single_bone_weights(boots_mesh, "Root")

    # 2. Chubby Jolly Torso (metaball belly + fur hem + belt + gold buckle)
    belly = metaball_mesh(
        "SantaBelly",
        [
            ((0.0, -0.04, 0.36), 0.36, 1.3),
            ((0.0, -0.12, 0.34), 0.30, 1.25),
            ((0.0, -0.02, 0.62), 0.30, 1.25),
            ((-0.14, -0.02, 0.68), 0.18, 1.1),
            ((0.14, -0.02, 0.68), 0.18, 1.1),
        ],
        resolution=0.044,
        mat=mat_red,
    )
    add_subsurf(belly, levels=1)
    bake_vertical_gradient(belly, PALETTE["dark_red"], PALETTE["red"])

    # Fluffy fur hem & vertical coat trim & collar
    fur_hem_pts = [(math.cos(i / 20 * math.tau) * 0.39, math.sin(i / 20 * math.tau) * 0.39 - 0.05, 0.19) for i in range(20)]
    fur_hem = curve_tube("FurHem", fur_hem_pts, [0.055] * 20, mat_fur, bevel_res=3, res_u=6, closed=True)
    add_displace(fur_hem, strength=0.012, noise_scale=0.12)
    fur_strip = curve_tube(
        "FurStrip",
        [(0.0, -0.36, 0.22), (0.0, -0.44, 0.40), (0.0, -0.36, 0.62), (0.0, -0.22, 0.78)],
        [0.045, 0.052, 0.048, 0.040],
        mat_fur,
        bevel_res=3,
        res_u=8,
    )
    collar_pts = [(math.cos(i / 16 * math.tau) * 0.20, math.sin(i / 16 * math.tau) * 0.19 - 0.04, 0.80) for i in range(16)]
    fur_collar = curve_tube("FurCollar", collar_pts, [0.052] * 16, mat_fur, bevel_res=3, res_u=6, closed=True)
    add_displace(fur_collar, strength=0.010, noise_scale=0.10)

    # Leather belt & gold buckle
    belt = lathe_profile("Belt", [(0.39, 0.34), (0.435, 0.35), (0.435, 0.44), (0.39, 0.45)], mat_belt, segments=28)
    belt.location = (0.0, -0.05, 0.0)
    apply_transforms(belt)
    buckle_pts = [
        (-0.075, -0.48, 0.34),
        (0.075, -0.48, 0.34),
        (0.075, -0.48, 0.45),
        (-0.075, -0.48, 0.45),
        (-0.075, -0.48, 0.34),
    ]
    buckle = curve_tube("BeltBuckle", buckle_pts, [0.018] * 5, mat_gold, bevel_res=3, res_u=4, closed=True)

    torso_mesh = join_objects("SantaTorso", [belly, fur_hem, fur_strip, fur_collar, belt, buckle])
    assign_smooth_weights_by_z(torso_mesh, [("Root", 0.16, 0.18), ("Spine", 0.36, 0.22), ("Chest", 0.66, 0.22), ("Neck", 0.82, 0.12)])

    # 3. Expressive Sculpted Head, Fluffy Beard, Curled Mustache, Rosy Nose & Hat
    head_base = metaball_mesh(
        "HeadBase",
        [
            ((0.0, -0.04, 1.03), 0.25, 1.3),
            ((0.0, -0.09, 0.99), 0.19, 1.1),
            ((-0.11, -0.19, 1.01), 0.08, 1.0),
            ((0.11, -0.19, 1.01), 0.08, 1.0),
        ],
        resolution=0.030,
        mat=mat_skin,
    )
    add_subsurf(head_base, levels=1)
    bake_vertical_gradient(head_base, (0.86, 0.60, 0.48, 1.0), PALETTE["skin"])

    # Rosy cheeks & shiny tipsy red nose
    cheek_l = metaball_mesh("CheekL", [((-0.135, -0.24, 1.00), 0.050, 1.1)], resolution=0.020, mat=mat_cheek)
    cheek_r = metaball_mesh("CheekR", [((0.135, -0.24, 1.00), 0.050, 1.1)], resolution=0.020, mat=mat_cheek)
    nose = metaball_mesh("SantaNose", [((0.0, -0.295, 1.015), 0.056, 1.2)], resolution=0.018, mat=mat_nose)
    nose.scale = (1.12, 1.0, 0.92)
    apply_transforms(nose)

    # Multi-lobe sculpted fluffy beard + curled Bezier mustache + bushy eyebrows
    beard = metaball_mesh(
        "Beard",
        [
            ((0.0, -0.21, 0.92), 0.155, 1.25),
            ((-0.11, -0.18, 0.94), 0.115, 1.1),
            ((0.11, -0.18, 0.94), 0.115, 1.1),
            ((0.0, -0.22, 0.79), 0.135, 1.2),
            ((-0.07, -0.19, 0.81), 0.095, 1.05),
            ((0.07, -0.19, 0.81), 0.095, 1.05),
        ],
        resolution=0.028,
        mat=mat_fur,
    )
    add_displace(beard, strength=0.010, noise_scale=0.10)

    stache_l = curve_tube(
        "MustacheL",
        [(0.0, -0.275, 0.965), (-0.075, -0.280, 0.955), (-0.145, -0.250, 0.975)],
        [0.036, 0.042, 0.016],
        mat_fur,
        bevel_res=3,
        res_u=8,
    )
    stache_r = curve_tube(
        "MustacheR",
        [(0.0, -0.275, 0.965), (0.075, -0.280, 0.955), (0.145, -0.250, 0.975)],
        [0.036, 0.042, 0.016],
        mat_fur,
        bevel_res=3,
        res_u=8,
    )
    brow_l = curve_tube(
        "BrowL",
        [(-0.045, -0.270, 1.115), (-0.095, -0.268, 1.132), (-0.145, -0.240, 1.112)],
        [0.018, 0.024, 0.012],
        mat_fur,
        bevel_res=3,
        res_u=6,
    )
    brow_r = curve_tube(
        "BrowR",
        [(0.045, -0.270, 1.115), (0.095, -0.268, 1.132), (0.145, -0.240, 1.112)],
        [0.018, 0.024, 0.012],
        mat_fur,
        bevel_res=3,
        res_u=6,
    )

    # Eyes
    eye_parts = []
    for sx in (-0.088, 0.088):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=10, radius=0.028)
        e = create_bmesh_object(f"Eye_{sx}", bm, mat=mat_eye)
        e.scale = (1.0, 0.72, 1.15)
        e.location = (sx, -0.262, 1.072)
        apply_transforms(e)
        eye_parts.append(e)

    # Sculpted Santa Hat base + fur cuff seated snugly on forehead (curved Bezier hat body)
    hat_cuff_pts = [(math.cos(i / 18 * math.tau) * 0.23, math.sin(i / 18 * math.tau) * 0.22 - 0.04, 1.155) for i in range(18)]
    hat_cuff = curve_tube("HatCuff", hat_cuff_pts, [0.058] * 18, mat_fur, bevel_res=3, res_u=6, closed=True)
    add_displace(hat_cuff, strength=0.012, noise_scale=0.10)
    hat_cone = curve_tube(
        "HatMain",
        [(0.0, -0.04, 1.175), (-0.04, -0.03, 1.32), (-0.12, -0.02, 1.41)],
        [0.225, 0.142, 0.078],
        mat_red,
        bevel_res=4,
        res_u=10,
    )
    bake_vertical_gradient(hat_cone, PALETTE["dark_red"], PALETTE["red"])

    head_mesh = join_objects(
        "SantaHead",
        [head_base, cheek_l, cheek_r, nose, beard, stache_l, stache_r, brow_l, brow_r] + eye_parts + [hat_cuff, hat_cone],
    )
    assign_single_bone_weights(head_mesh, "Head")

    # Separate half-lidded Eyelids mesh parented to Head bone so code can animate blink/squint/sleep!
    lid_parts = []
    for sx in (-0.088, 0.088):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.033)
        for v in list(bm.verts):
            if v.co.z < -0.002:
                bm.verts.remove(v)
        l = create_bmesh_object(f"Lid_{sx}", bm, mat=mat_skin)
        l.location = (sx, 0.0, 0.0)
        apply_transforms(l)
        lid_parts.append(l)
    eyelids_mesh = join_objects("Eyelids", lid_parts)
    eyelids_mesh.parent = arm_obj
    eyelids_mesh.parent_type = "BONE"
    eyelids_mesh.parent_bone = "Head"
    # In bone space: head bone starts at (0, -0.04, 0.90), points +Z; bone tail is +0.34 along bone Y!
    eyelids_mesh.location = (0.0, -0.172, 0.222)

    # Droopy Hat Tip & Fluffy Pom-Pom (weighted to HatTip bone)
    tip_cone = curve_tube(
        "HatTipCurve",
        [(-0.11, -0.02, 1.40), (-0.24, 0.00, 1.39), (-0.34, 0.02, 1.32)],
        [0.075, 0.048, 0.025],
        mat_red,
        bevel_res=3,
        res_u=8,
    )
    pom = metaball_mesh("HatPom", [((-0.36, 0.025, 1.30), 0.068, 1.2)], resolution=0.022, mat=mat_fur)
    add_displace(pom, strength=0.012, noise_scale=0.08)
    hat_tip_mesh = join_objects("SantaHatTip", [tip_cone, pom])
    assign_single_bone_weights(hat_tip_mesh, "HatTip")

    # 4. Left & Right Curved Arms + Fur Cuffs + Chunky Mittens
    for side, sx in (("L", -0.34), ("R", 0.34)):
        arm_tube = curve_tube(
            f"ArmSleeve_{side}",
            [(sx * 0.65, -0.02, 0.68), (sx * 1.22, -0.04, 0.65), (sx * 1.28, -0.18, 0.54), (sx * 1.16, -0.33, 0.50)],
            [0.105, 0.098, 0.088, 0.082],
            mat_red,
            bevel_res=4,
            res_u=10,
        )
        bake_vertical_gradient(arm_tube, PALETTE["dark_red"], PALETTE["red"])
        cuff_pts = [(sx * 1.15 + math.cos(i / 14 * math.tau) * 0.088, -0.34, 0.50 + math.sin(i / 14 * math.tau) * 0.088) for i in range(14)]
        cuff = curve_tube(f"ArmCuff_{side}", cuff_pts, [0.030] * 14, mat_fur, bevel_res=3, res_u=5, closed=True)
        add_displace(cuff, strength=0.007, noise_scale=0.08)
        mitten = metaball_mesh(
            f"SantaMitten_{side}",
            [
                ((sx * 1.12, -0.41, 0.50), 0.072, 1.2),
                ((sx * 1.10, -0.46, 0.50), 0.062, 1.2),
                ((sx * 0.96, -0.41, 0.53), 0.036, 1.1),
            ],
            resolution=0.022,
            mat=mat_belt,
        )
        arm_joined = join_objects(f"SantaArm_{side}", [arm_tube, cuff, mitten])
        assign_arm_weights(arm_joined, side, sx * 0.85)

    # 5. Eggnog Mug weighted to Hand_R
    mug_rz = [
        (0.0, 0.0),
        (0.066, 0.0),
        (0.074, 0.115),
        (0.060, 0.132),
        (0.054, 0.110),
        (0.0, 0.110),
    ]
    mug_body = lathe_profile("MugBody", mug_rz, mat_mug, segments=20)
    bake_vertical_gradient(mug_body, (0.08, 0.24, 0.14, 1.0), PALETTE["mug_green"])
    mug_handle = curve_tube(
        "MugHandle",
        [(0.064, 0.0, 0.095), (0.105, 0.0, 0.082), (0.105, 0.0, 0.042), (0.064, 0.0, 0.028)],
        [0.012, 0.012, 0.012, 0.012],
        mat_fur,
        bevel_res=3,
        res_u=8,
    )
    foam = metaball_mesh("MugFoam", [((0.0, 0.0, 0.122), 0.052, 1.2)], resolution=0.018, mat=mat_cream)
    foam.scale = (1.0, 1.0, 0.45)
    apply_transforms(foam)
    cinn = curve_tube("Cinnamon", [(0.01, 0.0, 0.115), (0.04, -0.01, 0.175)], [0.009, 0.008], mat_cin, bevel_res=2, res_u=4)
    mug = join_objects("EggnogMug", [mug_body, mug_handle, foam, cinn])
    mug.location = (0.35, -0.44, 0.43)
    apply_transforms(mug)
    assign_single_bone_weights(mug, "Hand_R")

    # Unify all skinned Santa meshes into 1 single draw call while keeping all vertex groups!
    santa_body = unify_vertex_colored_mesh(
        "SantaBody",
        [boots_mesh, torso_mesh, head_mesh, hat_tip_mesh, bpy.data.objects["SantaArm_L"], bpy.data.objects["SantaArm_R"], mug],
        mat_name="SantaToonVertex",
        roughness=0.68,
    )
    santa_body.parent = arm_obj
    mod = santa_body.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Bone-parented Empty Anchors for runtime attachments (bumps, held items, stars, Zzz)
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

    # 6. Author Blender Skeletal Actions (exported as glTF animations)
    add_keyed_action(
        arm_obj,
        "Idle",
        {
            1: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
            24: {"Chest": {"rot": (0.025, 0.02, 0.0)}, "Head": {"rot": (-0.02, -0.02, 0.0)}, "HatTip": {"rot": (0.0, 0.08, 0.0)}},
            48: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "SipMug",
        {
            1: {"UpperArm_R": {"rot": (0.0, 0.0, 0.0)}, "Forearm_R": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}},
            14: {"UpperArm_R": {"rot": (0.42, 0.0, -0.18)}, "Forearm_R": {"rot": (0.45, 0.0, -0.22)}, "Head": {"rot": (-0.12, 0.0, 0.0)}},
            22: {"UpperArm_R": {"rot": (0.45, 0.0, -0.18)}, "Forearm_R": {"rot": (0.48, 0.0, -0.22)}, "Head": {"rot": (-0.16, 0.0, 0.0)}},
            34: {"UpperArm_R": {"rot": (0.0, 0.0, 0.0)}, "Forearm_R": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Hiccup",
        {
            1: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
            5: {"Chest": {"rot": (-0.12, 0.0, 0.0)}, "Head": {"rot": (-0.18, 0.0, 0.05)}, "HatTip": {"rot": (0.0, 0.25, 0.0)}},
            12: {"Chest": {"rot": (0.04, 0.0, 0.0)}, "Head": {"rot": (0.06, 0.0, -0.03)}, "HatTip": {"rot": (0.0, -0.10, 0.0)}},
            18: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Laugh",
        {
            1: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.0, 0.0, 0.0)}},
            8: {"Chest": {"rot": (-0.16, 0.0, 0.0)}, "Head": {"rot": (-0.22, 0.0, 0.04)}, "UpperArm_R": {"rot": (0.55, 0.0, 0.0)}},
            16: {"Chest": {"rot": (0.05, 0.0, 0.0)}, "Head": {"rot": (-0.08, 0.0, -0.04)}, "UpperArm_R": {"rot": (0.35, 0.0, 0.0)}},
            24: {"Chest": {"rot": (-0.16, 0.0, 0.0)}, "Head": {"rot": (-0.22, 0.0, 0.04)}, "UpperArm_R": {"rot": (0.58, 0.0, 0.0)}},
            36: {"Chest": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "UpperArm_R": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Thinking",
        {
            1: {"Chest": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.08, 0.06, 0.04)}, "UpperArm_L": {"rot": (0.52, 0.0, 0.24)}, "Forearm_L": {"rot": (0.48, 0.0, 0.25)}},
            20: {"Chest": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.10, -0.05, 0.06)}, "UpperArm_L": {"rot": (0.56, 0.0, 0.28)}, "Forearm_L": {"rot": (0.52, 0.0, 0.18)}},
            40: {"Chest": {"rot": (0.12, 0.0, 0.0)}, "Head": {"rot": (0.08, 0.06, 0.04)}, "UpperArm_L": {"rot": (0.52, 0.0, 0.24)}, "Forearm_L": {"rot": (0.48, 0.0, 0.25)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "HitStagger",
        {
            1: {"Spine": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}},
            6: {"Spine": {"rot": (-0.32, 0.0, 0.08)}, "Head": {"rot": (-0.48, 0.0, -0.10)}, "HatTip": {"rot": (0.0, 0.42, 0.0)}, "UpperArm_L": {"rot": (0.25, 0.0, -0.35)}, "UpperArm_R": {"rot": (0.25, 0.0, 0.35)}},
            18: {"Spine": {"rot": (0.06, 0.0, -0.04)}, "Head": {"rot": (0.10, 0.0, 0.04)}, "HatTip": {"rot": (0.0, -0.15, 0.0)}},
            30: {"Spine": {"rot": (0.0, 0.0, 0.0)}, "Head": {"rot": (0.0, 0.0, 0.0)}, "HatTip": {"rot": (0.0, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "FallKO",
        {
            1: {"Root": {"rot": (0.0, 0.0, 0.0), "loc": (0.0, 0.0, 0.0)}},
            20: {"Root": {"rot": (-0.75, 0.0, 0.08), "loc": (0.0, 0.35, -0.18)}, "Head": {"rot": (-0.25, 0.0, 0.12)}, "UpperArm_L": {"rot": (0.4, 0.0, -0.45)}, "UpperArm_R": {"rot": (0.4, 0.0, 0.45)}},
            36: {"Root": {"rot": (-1.18, 0.0, 0.14), "loc": (0.0, 0.55, -0.34)}, "Head": {"rot": (-0.22, 0.0, 0.18)}, "UpperArm_L": {"rot": (0.3, 0.0, -0.55)}, "UpperArm_R": {"rot": (0.3, 0.0, 0.55)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "Doze",
        {
            1: {"Chest": {"rot": (0.18, 0.0, 0.0)}, "Head": {"rot": (0.32, 0.0, 0.0)}},
            24: {"Chest": {"rot": (0.24, 0.0, 0.03)}, "Head": {"rot": (0.42, 0.0, -0.05)}},
            48: {"Chest": {"rot": (0.18, 0.0, 0.0)}, "Head": {"rot": (0.32, 0.0, 0.0)}},
        },
    )
    add_keyed_action(
        arm_obj,
        "ItemReach",
        {
            1: {"UpperArm_L": {"rot": (0.0, 0.0, 0.0)}, "Forearm_L": {"rot": (0.0, 0.0, 0.0)}, "Chest": {"rot": (0.0, 0.0, 0.0)}},
            10: {"UpperArm_L": {"rot": (0.48, 0.0, 0.12)}, "Forearm_L": {"rot": (0.18, 0.0, 0.0)}, "Chest": {"rot": (0.14, 0.0, 0.0)}},
            22: {"UpperArm_L": {"rot": (0.62, 0.0, -0.12)}, "Forearm_L": {"rot": (0.32, 0.0, -0.14)}, "Chest": {"rot": (0.04, 0.0, 0.0)}},
            34: {"UpperArm_L": {"rot": (0.0, 0.0, 0.0)}, "Forearm_L": {"rot": (0.0, 0.0, 0.0)}, "Chest": {"rot": (0.0, 0.0, 0.0)}},
        },
    )

    # Set active action back to Idle in neutral rest pose before export
    arm_obj.animation_data.action = bpy.data.actions["Idle"]
    bpy.context.scene.frame_set(1)

    out_path = parse_out_arg("client/public/assets/models/santa.glb")
    export_glb(out_path, animated=True)


if __name__ == "__main__":
    build_santa()
