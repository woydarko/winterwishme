import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    apply_transforms,
    bake_vertical_gradient,
    clean_watertight_mesh,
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
    swept_tube,
    unify_vertex_colored_mesh,
)


def build_goggles(out_dir):
    reset_scene()
    mat_leather = make_material("GoggleLeather", PALETTE["leather"], roughness=0.75, use_vertex_color=True)
    mat_brass = make_material("GoggleBrass", PALETTE["gold"], roughness=0.28, metallic=0.85)
    mat_lens = make_material("GoggleLens", PALETTE["ruby"], roughness=0.12, emission=PALETTE["ruby"], emission_strength=0.6)

    # Flat rectangular-section leather head strap + side brass buckle & keeper loop
    strap_pts = [(math.cos((i / 16) * math.tau) * 0.076, math.sin((i / 16) * math.tau) * 0.062 + 0.005, 0.046) for i in range(16)]
    strap = swept_tube("Strap", strap_pts, [0.011] * 16, mat_leather, sides=4, closed=True, subdiv_per_seg=1, aspect_xy=(0.45, 1.35))
    bake_vertical_gradient(strap, (0.10, 0.05, 0.03, 1.0), PALETTE["leather"])

    buckle = faceted_box("StrapBuckle", 0.012, 0.024, 0.032, (0.077, 0.005, 0.046), mat_brass, bevel_w=0.002)
    fill_vertex_color(buckle, PALETTE["gold"])
    keeper = faceted_box("StrapKeeper", 0.013, 0.012, 0.028, (0.074, 0.028, 0.046), mat_leather, rot=(0.0, 0.0, 0.35), bevel_w=0.002)
    fill_vertex_color(keeper, PALETTE["leather"])

    # Brass nose bridge + 2 faceted brass eye cups with side rivets
    parts = [strap, buckle, keeper, faceted_box("Bridge", 0.038, 0.016, 0.014, (0.0, -0.058, 0.046), mat_brass, bevel_w=0.003)]
    for sx in (-0.038, 0.038):
        cup_rz = [
            (0.022, -0.014),
            (0.034, -0.006),
            (0.035, 0.010),
            (0.027, 0.016),
            (0.021, 0.008),
        ]
        cup = lathe_profile(f"Cup_{sx}", cup_rz, mat_brass, segments=14, closed_loop=True)
        cup.rotation_euler = (math.pi / 2, 0.0, 0.0)
        cup.location = (sx, -0.062, 0.046)
        apply_transforms(cup)
        fill_vertex_color(cup, PALETTE["gold"])
        parts.append(cup)
        riv = faceted_prism(f"CupRiv_{sx}", 6, 0.005, 0.005, 0.008, (sx + (0.034 if sx > 0 else -0.034), -0.060, 0.046), mat_brass, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.001)
        fill_vertex_color(riv, PALETTE["gold"])
        parts.append(riv)

    unify_vertex_colored_mesh("GogglesBody", parts, mat_name="GogglesVertex", roughness=0.45)

    # Faceted glowing ruby red-nose lenses kept as named mesh "Lenses"
    lens_parts = []
    for sx in (-0.038, 0.038):
        l_obj = faceted_ellipsoid(f"Lens_{sx}", 0.025, (1.0, 0.65, 1.0), (sx, -0.069, 0.046), mat_lens, subdivisions=2)
        lens_parts.append(l_obj)
    join_objects("Lenses", lens_parts, mat=mat_lens)

    export_glb(os.path.join(out_dir, "item_goggles.glb"), animated=False)


def build_compress(out_dir):
    reset_scene()
    mat_ice = make_material("CompressCloth", PALETTE["ice"], roughness=0.68, use_vertex_color=True)
    mat_snow = make_material("CompressFrost", PALETTE["snow"], roughness=0.5)
    mat_red = make_material("CompressTie", PALETTE["red"], roughness=0.45)

    # Pleated faceted cloth ice-bag built via star-pleated lofted rings (0 metaballs!)
    rings_spec = [
        (0.006, 0.044, 0.02),
        (0.018, 0.064, 0.10),
        (0.036, 0.068, 0.14),
        (0.056, 0.052, 0.16),
        (0.072, 0.026, 0.12),
        (0.080, 0.020, 0.06),
        (0.094, 0.032, 0.18),
        (0.110, 0.040, 0.22),
    ]
    segs = 18
    bm = bmesh.new()
    bot_pole = bm.verts.new((0.0, 0.0, 0.003))
    top_pole = bm.verts.new((0.0, 0.0, 0.095))
    rings = []
    for z, r_base, pleat_amp in rings_spec:
        ring = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            pleat = 1.0 + pleat_amp * math.cos(ang * 9.0)
            r = r_base * pleat
            ring.append(bm.verts.new((math.cos(ang) * r * 1.08, math.sin(ang) * r, z)))
        rings.append(ring)

    for s in range(segs):
        s_next = (s + 1) % segs
        bm.faces.new((bot_pole, rings[0][s_next], rings[0][s]))
        for r in range(len(rings) - 1):
            bm.faces.new((rings[r][s], rings[r][s_next], rings[r + 1][s_next], rings[r + 1][s]))
        bm.faces.new((rings[-1][s], rings[-1][s_next], top_pole))

    bag = create_bmesh_object("IceBagBody", bm, mat=mat_ice)
    bake_vertical_gradient(bag, PALETTE["ice_dark"], PALETTE["ice"])

    # Ruffle rim ring
    # Ice cubes peeking out of the gathered top (it is an ice bag)
    ruffle = []
    for k, (cx, cy, cz, rz) in enumerate(((-0.010, 0.004, 0.100, 0.4), (0.011, -0.006, 0.104, -0.5), (0.002, 0.012, 0.110, 1.1))):
        cube = faceted_box(f"IceCube_{k}", 0.020, 0.020, 0.020, (cx, cy, cz), mat_snow, rot=(0.35 * (k - 1), 0.3, rz), bevel_w=0.003)
        fill_vertex_color(cube, (0.80, 0.93, 1.0, 1.0))
        ruffle.append(cube)

    # Red string tie + knot + bow loops & tails around gathered neck (z = 0.078)
    tie_pts = [(math.cos((i / 12) * math.tau) * 0.022, math.sin((i / 12) * math.tau) * 0.022, 0.078) for i in range(12)]
    tie = swept_tube("BagTie", tie_pts, [0.005] * 12, mat_red, sides=6, closed=True, subdiv_per_seg=1)
    knot = faceted_box("TieKnot", 0.012, 0.010, 0.010, (0.0, -0.024, 0.078), mat_red, bevel_w=0.002)
    bow1 = swept_tube("TieBowL", [(0.0, -0.024, 0.078), (-0.024, -0.032, 0.090), (-0.028, -0.028, 0.072)], [0.004, 0.006, 0.004], mat_red, sides=6, closed=True, subdiv_per_seg=1)
    bow2 = swept_tube("TieBowR", [(0.0, -0.024, 0.078), (0.024, -0.032, 0.090), (0.028, -0.028, 0.072)], [0.004, 0.006, 0.004], mat_red, sides=6, closed=True, subdiv_per_seg=1)
    tail1 = faceted_tuft("TieTail1", [(-0.004, -0.024, 0.075), (-0.016, -0.036, 0.056)], [0.004, 0.003], [0.004, 0.003], mat_red, sides=5)
    tail2 = faceted_tuft("TieTail2", [(0.004, -0.024, 0.075), (0.016, -0.036, 0.056)], [0.004, 0.003], [0.004, 0.003], mat_red, sides=5)

    # Raised white cross emblem sitting cleanly on front slope of pleated bag
    # Round label patch bridging the slanted pleat faces, with the raised cross on it (nothing floats)
    patch = faceted_prism("CrossPatch", 10, 0.023, 0.023, 0.012, (0.002, -0.066, 0.036), mat_snow, rot=(math.pi / 2, 0.0, 0.0), bevel_w=0.002)
    fill_vertex_color(patch, PALETTE["red"])
    c1 = faceted_box("SnowCross1", 0.026, 0.006, 0.008, (0.002, -0.073, 0.036), mat_snow, bevel_w=0.0015)
    c2 = faceted_box("SnowCross2", 0.008, 0.006, 0.026, (0.002, -0.073, 0.036), mat_snow, bevel_w=0.0015)
    fill_vertex_color(c1, PALETTE["snow"])
    fill_vertex_color(c2, PALETTE["snow"])

    unify_vertex_colored_mesh("SnowCompress", [bag, tie, knot, bow1, bow2, tail1, tail2, patch, c1, c2] + ruffle, mat_name="CompressVertex", roughness=0.62)
    export_glb(os.path.join(out_dir, "item_compress.glb"), animated=False)


def build_carrot(out_dir):
    reset_scene()
    mat_orange = make_material("CarrotOrange", PALETTE["orange"], roughness=0.52, use_vertex_color=True)
    mat_green = make_material("CarrotLeaf", PALETTE["light_green"], roughness=0.6, use_vertex_color=True)
    mat_gold = make_material("CarrotSparkle", PALETTE["gold"], roughness=0.2, emission=PALETTE["gold"], emission_strength=1.1)

    # Crisply ridged faceted carrot split into CarrotMain + CarrotTipBite
    body_rz = [
        (0.0, -0.074),
        (0.036, -0.068),
        (0.046, -0.056),
        (0.046, -0.040),
        (0.042, -0.032),
        (0.043, -0.020),
        (0.039, -0.004),
        (0.036, 0.006),
        (0.036, 0.018),
        (0.031, 0.034),
        (0.029, 0.042),
        (0.026, 0.056),
        (0.0, 0.056),
    ]
    body = lathe_profile("CarrotBody", body_rz, mat_orange, segments=12)
    body.rotation_euler = (math.pi / 2, 0.0, 0.0)
    body.location = (0.0, 0.0, 0.046)
    apply_transforms(body)
    bake_vertical_gradient(body, (0.78, 0.25, 0.02, 1.0), PALETTE["orange"])

    tip_rz = [
        (0.0, 0.054),
        (0.026, 0.055),
        (0.022, 0.074),
        (0.020, 0.084),
        (0.015, 0.104),
        (0.008, 0.124),
        (0.0, 0.130),
    ]
    tip = lathe_profile("CarrotTipBite", tip_rz, mat_orange, segments=12)
    tip.rotation_euler = (math.pi / 2, 0.0, 0.0)
    tip.location = (0.0, 0.0, 0.046)
    apply_transforms(tip)
    bake_vertical_gradient(tip, (0.82, 0.28, 0.03, 1.0), PALETTE["orange"])

    # 8 flat faceted green leaf fronds radiating from crown
    leaves = []
    for k in range(8):
        ang = (k / 8) * math.tau
        dx, dz = math.cos(ang) * 0.032, math.sin(ang) * 0.032
        ox, oz = math.cos(ang) * 0.009, math.sin(ang) * 0.009
        leaf = faceted_tuft(
            f"Leaf_{k}",
            [
                (ox, 0.068, 0.046 + oz),
                (dx * 0.75, 0.104, 0.056 + dz * 0.55),
                (dx * 1.45, 0.134, 0.064 + dz * 1.15),
                (dx * 1.75, 0.148, 0.058 + dz * 1.30),
            ],
            [0.006, 0.014, 0.011, 0.002],
            [0.003, 0.004, 0.003, 0.001],
            mat_green,
            sides=4,
        )
        leaves.append(leaf)
    leaves_joined = join_objects("CarrotLeaves", leaves, mat=mat_green)
    bake_vertical_gradient(leaves_joined, PALETTE["green"], PALETTE["light_green"])

    unify_vertex_colored_mesh("CarrotMain", [body, leaves_joined], mat_name="CarrotVertex", roughness=0.55)

    # Faceted golden diamond star sparkles named "MagicSparkles"
    sparkles = []
    for i in range(4):
        ang = (i / 4) * math.tau + 0.4
        s = faceted_prism(
            f"Spark_{i}",
            4,
            0.012,
            0.002,
            0.026,
            (math.cos(ang) * 0.068, math.sin(ang) * 0.062, 0.096 + (i % 2) * 0.020),
            mat_gold,
            bevel_w=0.0,
        )
        sparkles.append(s)
    join_objects("MagicSparkles", sparkles, mat=mat_gold)

    export_glb(os.path.join(out_dir, "item_carrot.glb"), animated=False)


def build_hairdryer(out_dir):
    reset_scene()
    mat_teal = make_material("DryerTeal", PALETTE["teal"], roughness=0.30, use_vertex_color=True)
    mat_handle = make_material("DryerHandle", PALETTE["teal_dark"], roughness=0.40)
    mat_chrome = make_material("DryerChrome", PALETTE["chrome"], roughness=0.22, metallic=0.88)
    mat_cord = make_material("DryerCord", PALETTE["charcoal"], roughness=0.75)
    mat_red = make_material("DryerBtn", PALETTE["red"], roughness=0.40)

    # Faceted retro barrel + nozzle pointing forward (-Y_blender = +Z_three)
    barrel_rz = [
        (0.0, -0.072),
        (0.028, -0.068),
        (0.038, -0.044),
        (0.042, 0.015),
        (0.034, 0.068),
        (0.025, 0.095),
        (0.029, 0.114),
        (0.021, 0.116),
        (0.016, 0.085),
        (0.0, 0.085),
    ]
    barrel = lathe_profile("DryerBarrel", barrel_rz, mat_teal, segments=14)
    barrel.rotation_euler = (math.pi / 2, 0.0, 0.0)
    barrel.location = (0.0, 0.0, 0.094)
    apply_transforms(barrel)
    bake_vertical_gradient(barrel, PALETTE["teal_dark"], PALETTE["teal"])

    # Chrome nozzle ring + slotted rear intake vents (radial fins)
    nozzle_ring = lathe_profile(
        "DryerNozzleRing",
        [(0.023, 0.096), (0.031, 0.096), (0.031, 0.115), (0.023, 0.115)],
        mat_chrome,
        segments=14,
        closed_loop=True,
    )
    nozzle_ring.rotation_euler = (math.pi / 2, 0.0, 0.0)
    nozzle_ring.location = (0.0, 0.0, 0.094)
    apply_transforms(nozzle_ring)
    fill_vertex_color(nozzle_ring, PALETTE["chrome"])

    rear_cap = faceted_prism("DryerRearCap", 12, 0.026, 0.020, 0.014, (0.0, 0.074, 0.094), mat_chrome, rot=(math.pi / 2, 0.0, 0.0), bevel_w=0.002)
    fill_vertex_color(rear_cap, PALETTE["chrome"])

    vent_fins = []
    for k in range(6):
        ang = (k / 6) * math.pi
        fin = faceted_box(
            f"VentFin_{k}",
            0.056,
            0.008,
            0.005,
            (0.0, 0.082, 0.094),
            mat_cord,
            rot=(0.0, ang, 0.0),
            bevel_w=0.001,
        )
        fill_vertex_color(fin, PALETTE["charcoal"])
        vent_fins.append(fin)

    # Contoured grip handle + red rocker power switch + speed slider
    handle = swept_tube(
        "DryerHandle",
        [(0.0, 0.015, 0.074), (0.0, 0.024, 0.042), (0.0, 0.032, 0.014)],
        [0.018, 0.020, 0.016],
        mat_handle,
        sides=8,
        closed=False,
        subdiv_per_seg=2,
    )
    fill_vertex_color(handle, PALETTE["teal_dark"])

    btn1 = faceted_box("PowerButton", 0.012, 0.014, 0.016, (0.0, 0.006, 0.054), mat_red, rot=(0.25, 0.0, 0.0), bevel_w=0.002)
    fill_vertex_color(btn1, PALETTE["red"])
    btn2 = faceted_box("CoolButton", 0.010, 0.012, 0.010, (0.0, 0.012, 0.036), mat_chrome, rot=(0.25, 0.0, 0.0), bevel_w=0.001)
    fill_vertex_color(btn2, PALETTE["chrome"])

    # Coiled helical power cord + 2-prong plug
    cord_pts = [(0.0, 0.032, 0.014)]
    for i in range(18):
        t = i / 17.0
        ang = t * math.tau * 2.2
        r = 0.024 + t * 0.068
        cord_pts.append((math.cos(ang) * r, 0.025 + math.sin(ang) * r * 0.85, 0.011 + 0.004 * math.sin(ang * 2.0)))
    cord = swept_tube("DryerCord", cord_pts, [0.0055] * len(cord_pts), mat_cord, sides=6, closed=False, subdiv_per_seg=1)
    fill_vertex_color(cord, PALETTE["charcoal"])

    plug_pos = cord_pts[-1]
    plug = faceted_box("CordPlug", 0.020, 0.026, 0.016, (plug_pos[0] + 0.010, plug_pos[1], 0.012), mat_cord, bevel_w=0.003)
    prong1 = faceted_box("PlugProng1", 0.012, 0.003, 0.004, (plug_pos[0] + 0.025, plug_pos[1] - 0.005, 0.012), mat_chrome, bevel_w=0.0005)
    prong2 = faceted_box("PlugProng2", 0.012, 0.003, 0.004, (plug_pos[0] + 0.025, plug_pos[1] + 0.005, 0.012), mat_chrome, bevel_w=0.0005)
    fill_vertex_color(plug, PALETTE["charcoal"])
    fill_vertex_color(prong1, PALETTE["chrome"])
    fill_vertex_color(prong2, PALETTE["chrome"])

    unify_vertex_colored_mesh(
        "HairDryer",
        [barrel, nozzle_ring, rear_cap, handle, btn1, btn2, cord, plug, prong1, prong2] + vent_fins,
        mat_name="DryerVertex",
        roughness=0.35,
    )
    make_empty("NozzleAnchor", loc=(0.0, -0.118, 0.094))
    export_glb(os.path.join(out_dir, "item_hairdryer.glb"), animated=False)


def build_musicbox(out_dir):
    reset_scene()
    mat_mahogany = make_material("BoxMahogany", (0.44, 0.17, 0.10, 1.0), roughness=0.42, use_vertex_color=True)
    mat_brass = make_material("BoxBrass", PALETTE["gold"], roughness=0.25, metallic=0.86)
    mat_deer = make_material("MiniReindeer", PALETTE["reindeer"], roughness=0.55)
    mat_antler = make_material("MiniAntler", PALETTE["antler"], roughness=0.55)
    mat_nose = make_material("MiniNose", PALETTE["nose"], roughness=0.25, emission=PALETTE["nose"], emission_strength=0.45)

    # Box built with bottom plinth + 4 inset walls (zero coplanar outer faces!)
    floor = faceted_box("BoxFloor", 0.128, 0.102, 0.018, (0.0, 0.0, 0.013), mat_mahogany, bevel_w=0.003)
    w_f = faceted_box("WallF", 0.122, 0.014, 0.046, (0.0, -0.041, 0.043), mat_mahogany, bevel_w=0.002)
    w_b = faceted_box("WallB", 0.122, 0.014, 0.046, (0.0, 0.041, 0.043), mat_mahogany, bevel_w=0.002)
    w_l = faceted_box("WallL", 0.014, 0.066, 0.046, (-0.054, 0.0, 0.043), mat_mahogany, bevel_w=0.002)
    w_r = faceted_box("WallR", 0.014, 0.066, 0.046, (0.054, 0.0, 0.043), mat_mahogany, bevel_w=0.002)
    trim = faceted_box("BoxTrim", 0.130, 0.104, 0.010, (0.0, 0.0, 0.062), mat_brass, bevel_w=0.002)
    fill_vertex_color(trim, PALETTE["gold"])

    # Corner feet + rear brass barrel hinges + front clasp
    extra_parts = [floor, w_f, w_b, w_l, w_r, trim]
    for fx in (-0.052, 0.052):
        for fy in (-0.040, 0.040):
            foot = faceted_prism(f"Foot_{fx}_{fy}", 6, 0.010, 0.008, 0.008, (fx, fy, 0.004), mat_brass, bevel_w=0.001)
            fill_vertex_color(foot, PALETTE["gold"])
            extra_parts.append(foot)
    for hx in (-0.036, 0.036):
        hinge = faceted_prism(f"Hinge_{hx}", 8, 0.007, 0.007, 0.022, (hx, 0.052, 0.068), mat_brass, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.001)
        fill_vertex_color(hinge, PALETTE["gold"])
        extra_parts.append(hinge)
    clasp = faceted_box("FrontClasp", 0.022, 0.010, 0.018, (0.0, -0.051, 0.060), mat_brass, bevel_w=0.002)
    fill_vertex_color(clasp, PALETTE["gold"])
    extra_parts.append(clasp)

    stage = faceted_prism("Turntable", 14, 0.034, 0.034, 0.006, (0.0, 0.0, 0.026), mat_brass, bevel_w=0.001)
    fill_vertex_color(stage, PALETTE["gold"])
    extra_parts.append(stage)

    base_joined = join_objects("BoxWalls", [floor, w_f, w_b, w_l, w_r], mat=mat_mahogany)
    bake_vertical_gradient(base_joined, (0.25, 0.09, 0.05, 1.0), (0.48, 0.20, 0.12, 1.0))
    unify_vertex_colored_mesh("MusicBoxBody", [base_joined] + extra_parts[5:], mat_name="BoxBodyVertex", roughness=0.42)

    # Hinged BoxLid pivoted at rear edge (+Y_blender = 0.050, z = 0.068)
    lid_pivot = make_empty("BoxLid", loc=(0.0, 0.050, 0.068))
    lid_geo = faceted_box("LidPanel", 0.128, 0.102, 0.014, (0.0, -0.050, 0.007), mat_mahogany, bevel_w=0.004)
    lid_inlay = faceted_box("LidInlay", 0.088, 0.064, 0.006, (0.0, -0.050, 0.015), mat_brass, bevel_w=0.002)
    fill_vertex_color(lid_inlay, PALETTE["gold"])
    lid_mesh = unify_vertex_colored_mesh("BoxLidMesh", [lid_geo, lid_inlay], mat_name="BoxLidVertex", roughness=0.42)
    lid_mesh.parent = lid_pivot

    # Ornate brass WindKey pivoted on right side (+X = 0.064, z = 0.038)
    key_pivot = make_empty("WindKey", loc=(0.064, 0.0, 0.038))
    shaft = swept_tube("KeyShaft", [(0.0, 0.0, 0.0), (0.024, 0.0, 0.0)], [0.005, 0.005], mat_brass, sides=6, subdiv_per_seg=1)
    hub = faceted_prism("KeyHub", 8, 0.008, 0.008, 0.010, (0.026, 0.0, 0.0), mat_brass, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.0015)
    wings = [faceted_ellipsoid(f"KeyWing_{w}", 0.016, (0.42, 0.32, 1.0), (0.034, 0.0, w * 0.016), mat_brass, subdivisions=2) for w in (-1.0, 1.0)]
    key_mesh = join_objects("WindKeyMesh", [shaft, hub] + wings)
    key_mesh.parent = key_pivot

    # Faceted low-poly Mini Reindeer tucked inside cavity (z = 0.030) so closed lid covers it cleanly!
    deer_pivot = make_empty("MusicReindeer", loc=(0.0, 0.0, 0.030))
    d_torso = faceted_ellipsoid("DeerTorso", 0.013, (0.75, 1.35, 0.85), (0.0, 0.002, 0.016), mat_deer, subdivisions=1)
    d_neck = faceted_tuft("DeerNeck", [(0.0, -0.010, 0.018), (0.0, -0.015, 0.028)], [0.007, 0.006], [0.007, 0.006], mat_deer, sides=6)
    d_head = faceted_ellipsoid("DeerHead", 0.009, (0.85, 1.25, 0.90), (0.0, -0.019, 0.032), mat_deer, subdivisions=1)
    legs = []
    for lx in (-0.006, 0.006):
        for ly in (-0.008, 0.010):
            legs.append(faceted_prism(f"DeerLeg_{lx}_{ly}", 5, 0.0028, 0.0022, 0.014, (lx, ly, 0.007), mat_deer, bevel_w=0.0005))
    ant_l = faceted_tuft("AntlerL", [(-0.004, -0.017, 0.038), (-0.012, -0.016, 0.048), (-0.016, -0.020, 0.053)], [0.0022, 0.0018, 0.0012], [0.0022, 0.0018, 0.0012], mat_antler, sides=5)
    ant_r = faceted_tuft("AntlerR", [(0.004, -0.017, 0.038), (0.012, -0.016, 0.048), (0.016, -0.020, 0.053)], [0.0022, 0.0018, 0.0012], [0.0022, 0.0018, 0.0012], mat_antler, sides=5)
    tine_l = faceted_tuft("TineL", [(-0.010, -0.016, 0.046), (-0.006, -0.022, 0.052)], [0.0016, 0.0010], [0.0016, 0.0010], mat_antler, sides=4)
    tine_r = faceted_tuft("TineR", [(0.010, -0.016, 0.046), (0.006, -0.022, 0.052)], [0.0016, 0.0010], [0.0016, 0.0010], mat_antler, sides=4)
    nose = faceted_ellipsoid("DeerNose", 0.0038, (1.0, 1.0, 1.0), (0.0, -0.030, 0.031), mat_nose, subdivisions=1)
    fill_vertex_color(nose, PALETTE["nose"])

    deer_mesh = unify_vertex_colored_mesh(
        "MusicReindeerMesh",
        [d_torso, d_neck, d_head, ant_l, ant_r, tine_l, tine_r, nose] + legs,
        mat_name="DeerVertex",
        roughness=0.55,
    )
    deer_mesh.parent = deer_pivot

    export_glb(os.path.join(out_dir, "item_musicbox.glb"), animated=False)


def build_mitten_item(out_dir):
    reset_scene()
    mat_red = make_material("PackMittenRed", PALETTE["red"], roughness=0.72, use_vertex_color=True)
    mat_cream = make_material("PackMittenCream", PALETTE["cream"], roughness=0.80)
    mat_snow = make_material("PackMittenMotif", PALETTE["snow"], roughness=0.55)

    # Oversized chunky faceted crimson mitten + separate thumb
    palm = faceted_tuft(
        "PackPalm",
        [(0.0, 0.040, 0.034), (0.0, 0.000, 0.035), (0.0, -0.040, 0.036), (0.0, -0.070, 0.035), (0.0, -0.092, 0.034), (0.0, -0.104, 0.034)],
        [0.046, 0.054, 0.056, 0.050, 0.036, 0.012],
        [0.026, 0.031, 0.032, 0.030, 0.023, 0.008],
        mat_red,
        sides=12,
    )
    bake_vertical_gradient(palm, PALETTE["dark_red"], PALETTE["red"])

    thumb = faceted_tuft(
        "PackThumb",
        [(0.032, 0.010, 0.034), (0.054, -0.012, 0.038), (0.064, -0.042, 0.040), (0.058, -0.058, 0.038)],
        [0.022, 0.024, 0.020, 0.011],
        [0.018, 0.020, 0.016, 0.009],
        mat_red,
        sides=7,
    )
    bake_vertical_gradient(thumb, PALETTE["dark_red"], PALETTE["red"])

    # Watertight solid scalloped ribbed knit cuff overlapping palm cleanly (no open wrist hole!)
    cuff_segs = 24  # 12 knit ribs
    cuff_prof = [(0.0, 0.025), (0.052, 0.028), (0.058, 0.042), (0.058, 0.066), (0.050, 0.076), (0.0, 0.078)]
    bm_c = bmesh.new()
    bp = bm_c.verts.new((0.0, 0.025, 0.034))
    tp = bm_c.verts.new((0.0, 0.078, 0.034))
    c_rings = []
    for s in range(cuff_segs):
        ang = (s / cuff_segs) * math.tau
        rib = 1.0 + (0.065 if s % 2 == 0 else -0.035)
        ring = []
        for r, yy in cuff_prof[1:-1]:
            rr = r * rib
            ring.append(bm_c.verts.new((math.cos(ang) * rr * 1.04, yy, 0.034 + math.sin(ang) * rr * 0.68)))
        c_rings.append(ring)
    for s in range(cuff_segs):
        sn = (s + 1) % cuff_segs
        bm_c.faces.new((bp, c_rings[sn][0], c_rings[s][0]))
        for p in range(len(c_rings[0]) - 1):
            bm_c.faces.new((c_rings[s][p], c_rings[sn][p], c_rings[sn][p + 1], c_rings[s][p + 1]))
        bm_c.faces.new((c_rings[s][-1], c_rings[sn][-1], tp))
    cuff = create_bmesh_object("PackCuff", bm_c, mat=mat_cream)
    fill_vertex_color(cuff, PALETTE["cream"])

    # 6-pointed snowflake motif on back of mitten
    flakes = []
    for k in range(3):
        f = faceted_box(f"Flake_{k}", 0.036, 0.008, 0.010, (0.0, -0.028, 0.064), mat_snow, rot=(0.0, 0.0, (k / 3) * math.pi), bevel_w=0.001)
        fill_vertex_color(f, PALETTE["snow"])
        flakes.append(f)

    unify_vertex_colored_mesh("PackingMitten", [palm, thumb, cuff] + flakes, mat_name="PackMittenVertex", roughness=0.72)
    export_glb(os.path.join(out_dir, "item_mitten.glb"), animated=False)


def _hull_bm(points):
    """Convex hull of points as a fresh bmesh (crisp planar facets, always closed)."""
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in points]
    res = bmesh.ops.convex_hull(bm, input=verts)
    junk = {v for v in res["geom_interior"] + res["geom_unused"] if isinstance(v, bmesh.types.BMVert)}
    bmesh.ops.delete(bm, geom=list(junk), context="VERTS")
    return bm


def _shade_faces(obj, color_fn):
    col = obj.data.color_attributes.get("Col") or obj.data.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    for poly in obj.data.polygons:
        c = color_fn(poly)
        for li in poly.loop_indices:
            col.data[li].color = c


def build_coal(out_dir):
    reset_scene()
    rng = random.Random(1225)
    mat_coal = make_material("CoalRock", PALETTE["charcoal"], roughness=0.42, use_vertex_color=True)
    mat_ember = make_material("CoalEmber", PALETTE["orange"], roughness=0.6, emission=PALETTE["orange"], emission_strength=2.0, use_vertex_color=True)
    ember_hot = (1.0, 0.58, 0.10, 1.0)
    ember_deep = (0.88, 0.18, 0.04, 1.0)

    # Chunky lump: main hull of few jittered points (big crisp facets) + two fused nubs to break the silhouette
    def lump(n, r, centre, base_z=None):
        out = []
        for _ in range(n):
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized() * rng.uniform(0.80, 1.10)
            p = Vector((d.x * r[0], d.y * r[1], d.z * r[2])) + centre
            if base_z is not None:
                p.z = max(p.z, base_z)
            out.append(p)
        return out

    base = -0.017
    lumps = [
        lump(30, (0.042, 0.037, 0.034), Vector((0.0, 0.0, 0.0)), base),
        lump(12, (0.021, 0.019, 0.018), Vector((-0.024, 0.010, 0.004)), base),
        lump(12, (0.018, 0.017, 0.016), Vector((0.021, 0.013, 0.008)), base),
    ]
    rock_parts = []
    for i, pts in enumerate(lumps):
        obj = create_bmesh_object(f"CoalLump_{i}", _hull_bm(pts), mat=mat_coal)
        _shade_faces(obj, lambda poly: (lambda g: (g, g, g * 1.15, 1.0))(rng.uniform(0.04, 0.16)))
        rock_parts.append(obj)
    coal = unify_vertex_colored_mesh("CoalRock", rock_parts, mat_name="CoalRockVertex", roughness=0.42)

    bm_rock = bmesh.new()
    bm_rock.from_mesh(coal.data)
    bvh = BVHTree.FromBMesh(bm_rock)
    bm_rock.free()
    centre = Vector((0.0, 0.0, 0.004))

    def surface(dirn, lift=0.0016):
        dirn = dirn.normalized()
        hit, n, _, _ = bvh.ray_cast(centre + dirn * 0.2, -dirn)
        return hit + n * lift

    # Glowing jagged cracks: thin ridges barely proud of the surface, own emissive mesh "CoalEmbers"
    # so the scene can pulse emissiveIntensity when the coal is blown on
    def crack(name, d0, d1, steps, zig, w):
        d0, d1 = Vector(d0).normalized(), Vector(d1).normalized()
        side = d0.cross(d1).normalized()
        dirs = [d0.lerp(d1, t / steps) + side * (zig * (1 if t % 2 else -1) * (0 < t < steps)) for t in range(steps + 1)]
        pts = [surface(d, lift=-0.0002) for d in dirs]
        return swept_tube(name, pts, [w] * len(pts), mat_ember, sides=4, subdiv_per_seg=1)

    cracks = [
        crack("CrackA", (-0.9, -0.5, 0.7), (0.6, -0.8, 0.5), 7, 0.10, 0.0016),
        crack("CrackA2", (-0.05, -0.75, 0.70), (0.25, -1.0, -0.25), 4, 0.08, 0.0012),
        crack("CrackB", (0.2, 0.6, 1.0), (1.0, 0.2, 0.1), 5, 0.09, 0.0014),
        crack("CrackC", (-1.0, 0.2, 0.4), (-0.6, -0.9, -0.3), 5, 0.10, 0.0014),
        crack("CrackD", (-0.4, 1.0, 0.6), (0.8, 0.9, -0.2), 6, 0.10, 0.0015),
    ]
    for c in cracks:
        bake_vertical_gradient(c, ember_deep, ember_hot)
    join_objects("CoalEmbers", cracks, mat=mat_ember)

    # Naughty-list tag: little red bow on top, string draped over the front (-Y here = glTF +Z forward) to a tag
    knot_at = surface(Vector((0.1, -0.35, 1.0)), lift=0.003)
    front = bvh.ray_cast(Vector((0.020, -0.2, -0.004)), Vector((0.0, 1.0, 0.0)))[0]
    tag_center = Vector((0.020, front.y - 0.005, -0.004))
    tag_rot = Euler((math.radians(-14.0), 0.0, math.radians(6.0)))
    tag_m = Matrix.Translation(tag_center) @ tag_rot.to_matrix().to_4x4()
    eyelet_at = tag_m @ Vector((0.0, 0.0, 0.0052))
    d0, d1 = (knot_at - centre).normalized(), (eyelet_at - centre).normalized()
    string_pts = [surface(d0.lerp(d1, t / 6.0)) for t in range(6)] + [eyelet_at]
    parts = [swept_tube("TagString", string_pts, [0.0012] * len(string_pts), mat_coal, sides=4, subdiv_per_seg=1)]
    for side in (-1.0, 1.0):
        petal = faceted_ellipsoid(f"BowLoop_{side}", 0.0085, (1.0, 0.45, 0.62), knot_at + Vector((side * 0.0075, 0.0, 0.0015)), mat_coal, subdivisions=1)
        petal.rotation_euler = (0.0, side * math.radians(-22.0), side * math.radians(10.0))
        tail = faceted_box(f"BowTail_{side}", 0.0035, 0.0016, 0.012, knot_at + Vector((side * 0.0045, -0.001, -0.005)), mat_coal, rot=(0.25, side * 0.45, 0.0), bevel_w=0.0)
        parts += [petal, tail]
    for p in parts:
        fill_vertex_color(p, PALETTE["red"])
    knot = faceted_ellipsoid("BowKnot", 0.0042, (1.0, 0.9, 0.9), knot_at + Vector((0.0, -0.001, 0.0012)), mat_coal, subdivisions=1)
    fill_vertex_color(knot, PALETTE["dark_red"])
    tag = faceted_box("Tag", 0.028, 0.0026, 0.016, tag_center, mat_coal, rot=tag_rot, bevel_w=0.001)
    fill_vertex_color(tag, PALETTE["red"])
    eyelet = faceted_prism("TagEyelet", 8, 0.0021, 0.0021, 0.0036, eyelet_at, mat_coal, rot=(tag_rot.to_matrix() @ Euler((math.pi / 2, 0.0, 0.0)).to_matrix()).to_euler(), bevel_w=0.0)
    fill_vertex_color(eyelet, PALETTE["gold"])
    parts += [knot, tag, eyelet]

    # "NAUGHTY" in cream, raised just proud of the tag's front face
    bpy.ops.object.text_add(location=(0.0, 0.0, 0.0))
    txt = bpy.context.active_object
    txt.data.body = "NAUGHTY"
    txt.data.align_x = "CENTER"
    txt.data.align_y = "CENTER"
    txt.data.size = 0.0046
    txt.data.extrude = 0.0005
    txt.data.resolution_u = 2
    txt.data.fill_mode = "BOTH"
    bpy.ops.object.convert(target="MESH")
    txt = bpy.context.active_object
    txt.data.transform(tag_m @ Matrix.Translation((0.0, -0.0015, -0.0020)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    clean_watertight_mesh(txt, merge_dist=2e-6)
    txt.data.materials.clear()
    txt.data.materials.append(mat_coal)
    fill_vertex_color(txt, PALETTE["cream"])
    parts.append(txt)
    unify_vertex_colored_mesh("CoalTag", parts, mat_name="CoalTagVertex", roughness=0.7)

    # Origin at base centre: rest on z=0, centred in XY over the rock
    xs = [v.co.x for v in coal.data.vertices]
    ys = [v.co.y for v in coal.data.vertices]
    off = Matrix.Translation((-(min(xs) + max(xs)) * 0.5, -(min(ys) + max(ys)) * 0.5, -min(v.co.z for v in coal.data.vertices)))
    for o in bpy.data.objects:
        if o.type == "MESH":
            o.data.transform(off)

    export_glb(os.path.join(out_dir, "item_coal.glb"), animated=False)


def main():
    out_dir = parse_out_arg("client/public/assets/models")
    if out_dir.endswith(".glb"):
        out_dir = os.path.dirname(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    build_goggles(out_dir)
    build_compress(out_dir)
    build_carrot(out_dir)
    build_hairdryer(out_dir)
    build_musicbox(out_dir)
    build_mitten_item(out_dir)
    build_coal(out_dir)


if __name__ == "__main__":
    main()
