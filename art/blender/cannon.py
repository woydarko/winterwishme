import math
import os
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    add_bevel,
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
    parse_out_arg,
    reset_scene,
    unify_vertex_colored_mesh,
)


def make_beveled_block(name, w, d, h, loc, mat, rot=(0.0, 0.0, 0.0), bevel_w=0.006):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    obj.rotation_euler = rot
    add_bevel(obj, width=bevel_w, segments=2)
    return obj


def build_cannon():
    reset_scene()

    mat_ceramic = make_material("CakeCeramic", PALETTE["ceramic"], roughness=0.28)
    mat_gold = make_material("GoldFiligree", PALETTE["gold"], roughness=0.25, metallic=0.85)
    mat_wood = make_material("CarriageWood", PALETTE["wood"], roughness=0.72, use_vertex_color=True)
    mat_brass = make_material("CannonBrass", PALETTE["brass"], roughness=0.26, metallic=0.88, use_vertex_color=True)
    mat_ribbon = make_material("SatinRibbon", PALETTE["red"], roughness=0.35, use_vertex_color=True)
    mat_bore = make_material("CannonBore", PALETTE["charcoal"], roughness=0.9)
    mat_rope = make_material("FuseRope", PALETTE["rope"], roughness=0.9)

    # 1. Fixed Pedestal Base at origin (0, 0, 0)
    pedestal_rz = [
        (0.0, 0.0),
        (0.175, 0.0),
        (0.178, 0.015),
        (0.145, 0.032),
        (0.068, 0.052),
        (0.054, 0.088),
        (0.072, 0.105),
        (0.135, 0.118),
        (0.0, 0.118),
    ]
    pedestal = lathe_profile("Pedestal", pedestal_rz, mat_ceramic, segments=28)
    add_subsurf(pedestal, levels=1)

    # 2. Rotating Turret Group (parented at z_blender = 0.118 -> y_three = 0.118)
    turret = make_empty("Turret", loc=(0.0, 0.0, 0.118))

    # Scalloped ceramic cake platter + gold rim
    platter_rz = [
        (0.0, 0.0),
        (0.225, 0.0),
        (0.242, 0.012),
        (0.238, 0.028),
        (0.220, 0.030),
        (0.0, 0.028),
    ]
    platter = lathe_profile("PlatterCeramic", platter_rz, mat_ceramic, segments=32)
    gold_ring = lathe_profile(
        "PlatterGoldRim",
        [(0.235, 0.016), (0.246, 0.020), (0.246, 0.027), (0.234, 0.029)],
        mat_gold,
        segments=28,
        closed_loop=True,
    )
    platter_joined = join_objects("PlatterMesh", [platter, gold_ring])

    # Wooden cannon carriage cheeks + trunnion caps
    carriage_parts = [
        make_beveled_block("CarriageBase", 0.23, 0.27, 0.034, (0.0, 0.0, 0.045), mat_wood, bevel_w=0.006),
        make_beveled_block("CheekL", 0.034, 0.19, 0.11, (-0.098, 0.01, 0.102), mat_wood, bevel_w=0.007),
        make_beveled_block("CheekR", 0.034, 0.19, 0.11, (0.098, 0.01, 0.102), mat_wood, bevel_w=0.007),
    ]
    carriage = join_objects("CarriageMesh", carriage_parts, mat=mat_wood)
    bake_vertical_gradient(carriage, (0.24, 0.13, 0.07, 1.0), (0.44, 0.26, 0.14, 1.0))

    # Brass trunnions
    trunnion_bm = bmesh.new()
    bmesh.ops.create_cone(trunnion_bm, cap_ends=True, cap_tris=False, segments=16, radius1=0.025, radius2=0.025, depth=0.26)
    bmesh.ops.rotate(trunnion_bm, cent=(0, 0, 0), matrix=bpy.mathutils.Matrix.Rotation(math.pi / 2, 3, "Y") if hasattr(bpy, "mathutils") else __import__("mathutils").Matrix.Rotation(math.pi / 2, 3, "Y"), verts=trunnion_bm.verts)
    trunnion = create_bmesh_object("TrunnionBar", trunnion_bm, mat=mat_gold)
    trunnion.location = (0.0, 0.0, 0.148)
    add_bevel(trunnion, width=0.004, segments=2)

    turret_mesh = unify_vertex_colored_mesh("TurretMesh", [platter_joined, carriage, trunnion], mat_name="TurretVertex", roughness=0.45)
    turret_mesh.parent = turret

    # 3. Barrel Group (pivots at trunnion z = 0.148; points along -Y_blender = +Z_three!)
    barrel = make_empty("Barrel", loc=(0.0, 0.0, 0.148), parent=turret)

    # Revolved flared brass barrel along Y (negative Y = muzzle front)
    barrel_rz = [
        (0.0, 0.21),
        (0.038, 0.22),
        (0.042, 0.25),
        (0.020, 0.265),
        (0.0, 0.265),
    ]
    # Main barrel profile oriented along -Y via rotation
    main_rz = [
        (0.0, -0.21),
        (0.112, -0.19),
        (0.118, -0.11),
        (0.124, -0.10),
        (0.108, -0.08),
        (0.098, 0.06),
        (0.106, 0.075),
        (0.094, 0.09),
        (0.090, 0.22),
        (0.122, 0.285),
        (0.126, 0.315),
        (0.112, 0.325),
        (0.084, 0.320),
        (0.078, 0.175),
        (0.0, 0.175),
    ]
    tube_obj = lathe_profile("BarrelBody", main_rz, mat_brass, segments=28)
    # Rotate so +Z_lathe maps to -Y_blender (+Z_three muzzle)
    tube_obj.rotation_euler = (math.pi / 2, 0.0, 0.0)
    apply_transforms(tube_obj)
    add_subsurf(tube_obj, levels=1)
    bake_vertical_gradient(tube_obj, (0.62, 0.39, 0.09, 1.0), (0.94, 0.72, 0.24, 1.0))

    # Cascabel knob at rear (+Y_blender)
    casc_rz = [
        (0.0, 0.20),
        (0.035, 0.215),
        (0.042, 0.242),
        (0.025, 0.265),
        (0.0, 0.270),
    ]
    casc = lathe_profile("Cascabel", casc_rz, mat_brass, segments=20)
    casc.rotation_euler = (-math.pi / 2, 0.0, 0.0)
    apply_transforms(casc)
    bake_vertical_gradient(casc, (0.58, 0.36, 0.08, 1.0), (0.88, 0.65, 0.18, 1.0))

    # Flared brass funnel hopper on top of breech (compact so Santa trays remain visible)
    hopper_rz = [
        (0.0, 0.085),
        (0.036, 0.085),
        (0.046, 0.105),
        (0.108, 0.175),
        (0.118, 0.192),
        (0.105, 0.198),
        (0.092, 0.184),
        (0.040, 0.115),
        (0.0, 0.105),
    ]
    hopper = lathe_profile("HopperFunnel", hopper_rz, mat_brass, segments=24)
    hopper.location = (0.0, 0.06, 0.0)
    apply_transforms(hopper)
    add_subsurf(hopper, levels=1)
    bake_vertical_gradient(hopper, (0.65, 0.42, 0.10, 1.0), (0.95, 0.74, 0.26, 1.0))

    # Dark bore & dark hopper throat
    bore_bm = bmesh.new()
    bmesh.ops.create_cone(bore_bm, cap_ends=True, cap_tris=False, segments=20, radius1=0.078, radius2=0.078, depth=0.02)
    bore = create_bmesh_object("BoreDisk", bore_bm, mat=mat_bore)
    bore.rotation_euler = (math.pi / 2, 0.0, 0.0)
    bore.location = (0.0, -0.22, 0.0)
    apply_transforms(bore)

    # Red satin ribbon collar + sculpted 2-loop Bezier bow + trailing tails around barrel
    ribbon_pts = []
    for k in range(17):
        ang = (k / 16) * math.tau
        ribbon_pts.append((math.cos(ang) * 0.102, -0.06, math.sin(ang) * 0.102))
    ribbon_ring = curve_tube("RibbonCollar", ribbon_pts, [0.015] * len(ribbon_pts), mat_ribbon, bevel_res=3, res_u=8, closed=True)

    bow_l = curve_tube(
        "BowLoopL",
        [(0.0, -0.06, 0.112), (-0.055, -0.05, 0.145), (-0.085, -0.06, 0.115), (-0.045, -0.07, 0.098), (0.0, -0.06, 0.112)],
        [0.010, 0.018, 0.022, 0.016, 0.010],
        mat_ribbon,
        bevel_res=3,
        res_u=10,
        closed=True,
    )
    bow_r = curve_tube(
        "BowLoopR",
        [(0.0, -0.06, 0.112), (0.055, -0.05, 0.145), (0.085, -0.06, 0.115), (0.045, -0.07, 0.098), (0.0, -0.06, 0.112)],
        [0.010, 0.018, 0.022, 0.016, 0.010],
        mat_ribbon,
        bevel_res=3,
        res_u=10,
        closed=True,
    )
    tail_l = curve_tube(
        "BowTailL",
        [(-0.01, -0.06, 0.108), (-0.045, -0.04, 0.085), (-0.078, -0.03, 0.052)],
        [0.012, 0.015, 0.008],
        mat_ribbon,
        bevel_res=3,
        res_u=8,
    )
    tail_r = curve_tube(
        "BowTailR",
        [(0.01, -0.06, 0.108), (0.045, -0.04, 0.085), (0.078, -0.03, 0.052)],
        [0.012, 0.015, 0.008],
        mat_ribbon,
        bevel_res=3,
        res_u=8,
    )
    ribbon_joined = join_objects("RibbonBow", [ribbon_ring, bow_l, bow_r, tail_l, tail_r], mat=mat_ribbon)
    bake_vertical_gradient(ribbon_joined, PALETTE["dark_red"], PALETTE["red"])

    # Twisted rope fuse curving from rear breech
    fuse = curve_tube(
        "RopeFuse",
        [(0.0, 0.14, 0.07), (0.028, 0.21, 0.14), (-0.022, 0.27, 0.19), (0.02, 0.33, 0.225)],
        [0.012, 0.011, 0.010, 0.009],
        mat_rope,
        bevel_res=3,
        res_u=10,
    )

    barrel_mesh = unify_vertex_colored_mesh("BarrelMesh", [tube_obj, casc, hopper, bore, ribbon_joined, fuse], mat_name="BarrelBrassVertex", roughness=0.30, metallic=0.35)
    barrel_mesh.parent = barrel

    # Named Empty Anchors on Barrel
    make_empty("MuzzleAnchor", loc=(0.0, -0.34, 0.0), parent=barrel)
    make_empty("HopperAnchor", loc=(0.0, 0.06, 0.20), parent=barrel)
    make_empty("FuseTip", loc=(0.02, 0.33, 0.225), parent=barrel)

    out_path = parse_out_arg("client/public/assets/models/cannon.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_cannon()
