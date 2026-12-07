import math
import os
import sys
import bpy
import bmesh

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
    unify_vertex_colored_mesh,
)


def make_bevel_box(name, w, d, h, loc, mat, rot=(0.0, 0.0, 0.0), bevel_w=0.004):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    obj.rotation_euler = rot
    add_bevel(obj, width=bevel_w, segments=2)
    return obj


def build_goggles(out_dir):
    reset_scene()
    mat_leather = make_material("GoggleLeather", PALETTE["leather"], roughness=0.75, use_vertex_color=True)
    mat_brass = make_material("GoggleBrass", PALETTE["gold"], roughness=0.28, metallic=0.85)
    mat_lens = make_material("GoggleLens", PALETTE["ruby"], roughness=0.12, emission=PALETTE["ruby"], emission_strength=0.6)

    # Curved Bezier leather head strap
    strap_pts = []
    for i in range(13):
        ang = (i / 12) * math.tau
        strap_pts.append((math.cos(ang) * 0.075, math.sin(ang) * 0.062 + 0.005, 0.044))
    strap = curve_tube("Strap", strap_pts, [0.011] * len(strap_pts), mat_leather, bevel_res=3, res_u=8, closed=True)
    bake_vertical_gradient(strap, (0.10, 0.05, 0.03, 1.0), PALETTE["leather"])

    # Brass bridge + 2 sculpted eye cups (facing -Y_blender = +Z_three)
    parts = [strap, make_bevel_box("Bridge", 0.038, 0.016, 0.014, (0.0, -0.058, 0.046), mat_brass, bevel_w=0.003)]
    for sx in (-0.038, 0.038):
        cup_rz = [
            (0.022, -0.012),
            (0.032, -0.006),
            (0.033, 0.008),
            (0.026, 0.014),
            (0.021, 0.008),
        ]
        cup = lathe_profile(f"Cup_{sx}", cup_rz, mat_brass, segments=16, closed_loop=True)
        cup.rotation_euler = (math.pi / 2, 0.0, 0.0)
        cup.location = (sx, -0.062, 0.046)
        apply_transforms(cup)
        add_subsurf(cup, levels=1)
        parts.append(cup)

    unify_vertex_colored_mesh("GogglesBody", parts, mat_name="GogglesVertex", roughness=0.45)

    # Glowing dome red-nose lenses kept as named mesh "Lenses"
    lens_parts = []
    for sx in (-0.038, 0.038):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=0.025)
        l_obj = create_bmesh_object(f"Lens_{sx}", bm, mat=mat_lens)
        l_obj.scale = (1.0, 0.65, 1.0)
        l_obj.location = (sx, -0.068, 0.046)
        apply_transforms(l_obj)
        lens_parts.append(l_obj)
    join_objects("Lenses", lens_parts, mat=mat_lens)

    export_glb(os.path.join(out_dir, "item_goggles.glb"), animated=False)


def build_compress(out_dir):
    reset_scene()
    mat_ice = make_material("CompressCloth", PALETTE["ice"], roughness=0.68, use_vertex_color=True)
    mat_snow = make_material("CompressFrost", PALETTE["snow"], roughness=0.5)
    mat_red = make_material("CompressTie", PALETTE["red"], roughness=0.45)

    # Sculpted pleated ice-bag using metaball + gentle displacement
    bag = metaball_mesh(
        "IceBagBody",
        [
            ((0.0, 0.0, 0.038), 0.056, 1.2),
            ((-0.028, 0.012, 0.034), 0.040, 1.1),
            ((0.028, -0.010, 0.034), 0.040, 1.1),
            ((0.0, -0.022, 0.032), 0.038, 1.1),
        ],
        resolution=0.012,
        mat=mat_ice,
    )
    bag.scale = (1.08, 1.0, 0.72)
    apply_transforms(bag)
    add_subsurf(bag, levels=1)
    add_displace(bag, strength=0.005, noise_scale=0.14)
    bake_vertical_gradient(bag, (0.24, 0.56, 0.85, 1.0), PALETTE["ice"])

    # Pleated fabric ruffle top
    ruffle_rz = [
        (0.014, 0.072),
        (0.026, 0.088),
        (0.038, 0.106),
        (0.028, 0.112),
        (0.0, 0.095),
    ]
    ruffle = lathe_profile("BagRuffle", ruffle_rz, mat_snow, segments=18)
    add_displace(ruffle, strength=0.004, noise_scale=0.06)

    # Red tied string + bow loops around neck
    tie_pts = [(math.cos(i / 12 * math.tau) * 0.022, math.sin(i / 12 * math.tau) * 0.022, 0.080) for i in range(12)]
    tie = curve_tube("BagTie", tie_pts, [0.005] * 12, mat_red, bevel_res=3, res_u=6, closed=True)
    bow1 = curve_tube("TieBowL", [(0.0, -0.022, 0.080), (-0.028, -0.032, 0.092), (-0.018, -0.024, 0.072)], [0.004, 0.006, 0.004], mat_red, bevel_res=2, res_u=6)
    bow2 = curve_tube("TieBowR", [(0.0, -0.022, 0.080), (0.028, -0.032, 0.092), (0.018, -0.024, 0.072)], [0.004, 0.006, 0.004], mat_red, bevel_res=2, res_u=6)

    # Cross emblem on front (flush against bag surface)
    c1 = make_bevel_box("SnowCross1", 0.044, 0.014, 0.010, (0.0, -0.056, 0.040), mat_snow, bevel_w=0.002)
    c2 = make_bevel_box("SnowCross2", 0.010, 0.014, 0.044, (0.0, -0.056, 0.040), mat_snow, bevel_w=0.002)

    unify_vertex_colored_mesh("SnowCompress", [bag, ruffle, tie, bow1, bow2, c1, c2], mat_name="CompressVertex", roughness=0.62)
    export_glb(os.path.join(out_dir, "item_compress.glb"), animated=False)


def build_carrot(out_dir):
    reset_scene()
    mat_orange = make_material("CarrotOrange", PALETTE["orange"], roughness=0.52, use_vertex_color=True)
    mat_green = make_material("CarrotLeaf", PALETTE["light_green"], roughness=0.6, use_vertex_color=True)
    mat_gold = make_material("CarrotSparkle", PALETTE["gold"], roughness=0.2, emission=PALETTE["gold"], emission_strength=1.1)

    # Split carrot into CarrotMain (rear/body + leafy crown) and CarrotTipBite (front tip that gets bitten off!)
    body_rz = [
        (0.0, -0.072),
        (0.038, -0.065),
        (0.045, -0.045),
        (0.038, -0.010),
        (0.032, 0.025),
        (0.025, 0.055),
        (0.0, 0.055),
    ]
    body = lathe_profile("CarrotBody", body_rz, mat_orange, segments=20)
    # Add spiral ridge modulation via radial ripples
    for v in body.data.vertices:
        ang = math.atan2(v.co.y, v.co.x)
        r = math.hypot(v.co.x, v.co.y)
        if r > 0.005:
            ridge = 1.0 + 0.07 * math.sin(v.co.z * 110.0 + ang * 2.0)
            v.co.x *= ridge
            v.co.y *= ridge
    body.rotation_euler = (math.pi / 2, 0.0, 0.0)
    body.location = (0.0, 0.0, 0.045)
    apply_transforms(body)
    add_subsurf(body, levels=1)
    bake_vertical_gradient(body, (0.78, 0.25, 0.02, 1.0), PALETTE["orange"])

    # Tip bite chunk (front half of carrot, separate node "CarrotTipBite"!)
    tip_rz = [
        (0.0, 0.052),
        (0.024, 0.053),
        (0.018, 0.088),
        (0.009, 0.118),
        (0.0, 0.125),
    ]
    tip = lathe_profile("CarrotTipBite", tip_rz, mat_orange, segments=16)
    tip.rotation_euler = (math.pi / 2, 0.0, 0.0)
    tip.location = (0.0, 0.0, 0.045)
    apply_transforms(tip)
    add_subsurf(tip, levels=1)
    bake_vertical_gradient(tip, (0.82, 0.28, 0.03, 1.0), PALETTE["orange"])

    # Curly Bezier green leafy plumes
    leaves = []
    for k in range(5):
        ang = (k / 5) * math.tau
        dx, dz = math.cos(ang) * 0.028, math.sin(ang) * 0.028
        ox, oz = math.cos(ang) * 0.008, math.sin(ang) * 0.008
        leaf = curve_tube(
            f"Leaf_{k}",
            [(ox, 0.068, 0.046 + oz), (dx * 0.8, 0.105, 0.058 + dz * 0.5), (dx * 1.6, 0.132, 0.068 + dz * 1.1)],
            [0.008, 0.011, 0.003],
            mat_green,
            bevel_res=2,
            res_u=8,
        )
        leaves.append(leaf)
    leaves_joined = join_objects("CarrotLeaves", leaves, mat=mat_green)
    bake_vertical_gradient(leaves_joined, PALETTE["green"], PALETTE["light_green"])

    unify_vertex_colored_mesh("CarrotMain", [body, leaves_joined], mat_name="CarrotVertex", roughness=0.55)

    # Floating golden star sparkles named "MagicSparkles"
    sparkles = []
    for i in range(3):
        ang = (i / 3) * math.tau
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=0, radius=0.014)
        s = create_bmesh_object(f"Spark_{i}", bm, mat=mat_gold)
        s.scale = (0.65, 0.65, 1.35)
        s.location = (math.cos(ang) * 0.072, math.sin(ang) * 0.065, 0.095 + (i % 2) * 0.022)
        apply_transforms(s)
        sparkles.append(s)
    join_objects("MagicSparkles", sparkles, mat=mat_gold)

    export_glb(os.path.join(out_dir, "item_carrot.glb"), animated=False)


def build_hairdryer(out_dir):
    reset_scene()
    mat_teal = make_material("DryerTeal", PALETTE["teal"], roughness=0.30, use_vertex_color=True)
    mat_handle = make_material("DryerHandle", PALETTE["teal_dark"], roughness=0.40)
    mat_chrome = make_material("DryerChrome", PALETTE["chrome"], roughness=0.22, metallic=0.88)
    mat_cord = make_material("DryerCord", PALETTE["charcoal"], roughness=0.75)

    # Retro curvy barrel pointing forward (-Y_blender = +Z_three)
    barrel_rz = [
        (0.0, -0.072),
        (0.026, -0.068),
        (0.036, -0.045),
        (0.040, 0.015),
        (0.033, 0.068),
        (0.024, 0.095),
        (0.028, 0.112),
        (0.020, 0.114),
        (0.016, 0.085),
        (0.0, 0.085),
    ]
    barrel = lathe_profile("DryerBarrel", barrel_rz, mat_teal, segments=24)
    barrel.rotation_euler = (math.pi / 2, 0.0, 0.0)
    barrel.location = (0.0, 0.0, 0.092)
    apply_transforms(barrel)
    add_subsurf(barrel, levels=1)
    bake_vertical_gradient(barrel, PALETTE["teal_dark"], PALETTE["teal"])

    # Chrome rear intake grille cap + nozzle ring
    rear_rz = [(0.0, -0.074), (0.024, -0.072), (0.033, -0.056), (0.026, -0.050)]
    rear = lathe_profile("DryerRear", rear_rz, mat_chrome, segments=20)
    rear.rotation_euler = (math.pi / 2, 0.0, 0.0)
    rear.location = (0.0, 0.0, 0.092)
    apply_transforms(rear)

    # Contoured curved grip handle
    handle = curve_tube(
        "DryerHandle",
        [(0.0, 0.015, 0.072), (0.0, 0.025, 0.040), (0.0, 0.032, 0.012)],
        [0.017, 0.020, 0.016],
        mat_handle,
        bevel_res=4,
        res_u=8,
    )

    # Long winding Bezier power cord curling around base + plug
    cord = curve_tube(
        "DryerCord",
        [
            (0.0, 0.032, 0.012),
            (0.055, 0.068, 0.010),
            (0.092, -0.015, 0.010),
            (0.035, -0.088, 0.010),
            (-0.078, -0.068, 0.010),
            (-0.105, 0.038, 0.010),
        ],
        [0.007, 0.007, 0.007, 0.007, 0.007, 0.006],
        mat_cord,
        bevel_res=3,
        res_u=14,
    )
    plug = make_bevel_box("CordPlug", 0.020, 0.026, 0.016, (-0.108, 0.048, 0.010), mat_cord, rot=(0.0, 0.0, 0.4), bevel_w=0.003)

    unify_vertex_colored_mesh("HairDryer", [barrel, rear, handle, cord, plug], mat_name="DryerVertex", roughness=0.35)
    make_empty("NozzleAnchor", loc=(0.0, -0.118, 0.092))
    export_glb(os.path.join(out_dir, "item_hairdryer.glb"), animated=False)


def build_musicbox(out_dir):
    reset_scene()
    mat_mahogany = make_material("BoxMahogany", (0.42, 0.16, 0.10, 1.0), roughness=0.42, use_vertex_color=True)
    mat_brass = make_material("BoxBrass", PALETTE["gold"], roughness=0.25, metallic=0.86)
    mat_deer = make_material("MiniReindeer", PALETTE["reindeer"], roughness=0.55)
    mat_antler = make_material("MiniAntler", PALETTE["antler"], roughness=0.55)
    mat_nose = make_material("MiniNose", PALETTE["nose"], roughness=0.25, emission=PALETTE["nose"], emission_strength=0.45)

    # Box base with gold corner trim & inner brass turntable stage
    base = make_bevel_box("BoxBase", 0.124, 0.098, 0.064, (0.0, 0.0, 0.032), mat_mahogany, bevel_w=0.006)
    bake_vertical_gradient(base, (0.25, 0.09, 0.05, 1.0), (0.48, 0.20, 0.12, 1.0))
    trim = make_bevel_box("BoxTrim", 0.130, 0.104, 0.012, (0.0, 0.0, 0.062), mat_brass, bevel_w=0.003)
    stage_bm = bmesh.new()
    bmesh.ops.create_cone(stage_bm, cap_ends=True, cap_tris=False, segments=20, radius1=0.036, radius2=0.036, depth=0.008)
    stage = create_bmesh_object("Turntable", stage_bm, mat=mat_brass)
    stage.location = (0.0, 0.0, 0.068)
    unify_vertex_colored_mesh("MusicBoxBody", [base, trim, stage], mat_name="BoxBodyVertex", roughness=0.42)

    # Hinged BoxLid pivoted at rear edge (+Y_blender = 0.050, z = 0.068)
    lid_pivot = make_empty("BoxLid", loc=(0.0, 0.050, 0.068))
    lid_geo = make_bevel_box("LidPanel", 0.128, 0.102, 0.016, (0.0, -0.050, 0.008), mat_mahogany, bevel_w=0.005)
    lid_inlay = make_bevel_box("LidInlay", 0.088, 0.064, 0.005, (0.0, -0.050, 0.017), mat_brass, bevel_w=0.002)
    lid_mesh = unify_vertex_colored_mesh("BoxLidMesh", [lid_geo, lid_inlay], mat_name="BoxLidVertex", roughness=0.42)
    lid_mesh.parent = lid_pivot

    # Curved brass WindKey pivoted on right side (+X = 0.065, z = 0.034)
    key_pivot = make_empty("WindKey", loc=(0.065, 0.0, 0.034))
    shaft = curve_tube("KeyShaft", [(0.0, 0.0, 0.0), (0.024, 0.0, 0.0)], [0.005, 0.005], mat_brass, bevel_res=3, res_u=4)
    loop1 = curve_tube("KeyLoop", [(0.024, 0.0, 0.0), (0.042, 0.0, 0.016), (0.048, 0.0, 0.0), (0.042, 0.0, -0.016)], [0.004] * 4, mat_brass, bevel_res=3, res_u=8, closed=True)
    key_mesh = join_objects("WindKeyMesh", [shaft, loop1])
    key_mesh.parent = key_pivot

    # Sculpted Mini Reindeer inside/on top of music box ("MusicReindeer")
    deer_pivot = make_empty("MusicReindeer", loc=(0.0, 0.0, 0.072))
    deer_body = metaball_mesh(
        "DeerBody",
        [
            ((0.0, 0.005, 0.020), 0.014, 1.2),
            ((0.0, -0.012, 0.022), 0.013, 1.2),
            ((0.0, -0.018, 0.036), 0.010, 1.1),
            ((0.0, -0.024, 0.044), 0.011, 1.2),
        ],
        resolution=0.005,
        mat=mat_deer,
    )
    ant_l = curve_tube("AntlerL", [(-0.006, -0.020, 0.052), (-0.016, -0.018, 0.066), (-0.022, -0.024, 0.072)], [0.0025, 0.002, 0.0015], mat_antler, bevel_res=2, res_u=6)
    ant_r = curve_tube("AntlerR", [(0.006, -0.020, 0.052), (0.016, -0.018, 0.066), (0.022, -0.024, 0.072)], [0.0025, 0.002, 0.0015], mat_antler, bevel_res=2, res_u=6)
    nose_bm = bmesh.new()
    bmesh.ops.create_icosphere(nose_bm, subdivisions=1, radius=0.0045)
    nose = create_bmesh_object("DeerNose", nose_bm, mat=mat_nose)
    nose.location = (0.0, -0.036, 0.043)
    deer_mesh = unify_vertex_colored_mesh("MusicReindeerMesh", [deer_body, ant_l, ant_r, nose], mat_name="DeerVertex", roughness=0.55)
    deer_mesh.parent = deer_pivot

    export_glb(os.path.join(out_dir, "item_musicbox.glb"), animated=False)


def build_mitten_item(out_dir):
    reset_scene()
    mat_red = make_material("PackMittenRed", PALETTE["red"], roughness=0.72, use_vertex_color=True)
    mat_cream = make_material("PackMittenCream", PALETTE["cream"], roughness=0.80)
    mat_snow = make_material("PackMittenMotif", PALETTE["snow"], roughness=0.55)

    # Oversized quilted crimson mitten + curved thumb
    palm = metaball_mesh(
        "PackPalm",
        [
            ((0.0, 0.015, 0.034), 0.044, 1.25),
            ((0.0, -0.025, 0.035), 0.044, 1.25),
            ((0.0, -0.060, 0.035), 0.036, 1.2),
            ((0.040, -0.005, 0.038), 0.025, 1.15),
            ((0.056, -0.030, 0.040), 0.021, 1.1),
        ],
        resolution=0.011,
        mat=mat_red,
    )
    palm.scale = (1.0, 1.0, 0.62)
    apply_transforms(palm)
    add_subsurf(palm, levels=1)
    bake_vertical_gradient(palm, PALETTE["dark_red"], PALETTE["red"])

    # Ribbed cream cuff
    cuff_rz = [(0.044, 0.038), (0.054, 0.046), (0.050, 0.058), (0.056, 0.070), (0.046, 0.082)]
    cuff = lathe_profile("PackCuff", cuff_rz, mat_cream, segments=22)
    cuff.rotation_euler = (-math.pi / 2, 0.0, 0.0)
    cuff.scale = (1.06, 1.0, 0.68)
    cuff.location = (0.0, 0.0, 0.034)
    apply_transforms(cuff)
    add_displace(cuff, strength=0.003, noise_scale=0.08)

    # Stitched snowflake accent on back of mitten
    s1 = make_bevel_box("Flake1", 0.036, 0.008, 0.006, (0.0, -0.020, 0.058), mat_snow, bevel_w=0.001)
    s2 = make_bevel_box("Flake2", 0.008, 0.036, 0.006, (0.0, -0.020, 0.058), mat_snow, bevel_w=0.001)

    unify_vertex_colored_mesh("PackingMitten", [palm, cuff, s1, s2], mat_name="PackMittenVertex", roughness=0.72)
    export_glb(os.path.join(out_dir, "item_mitten.glb"), animated=False)


def main():
    out_dir = parse_out_arg("client/public/assets/models")
    # If --out points to a file, use its parent directory
    if out_dir.endswith(".glb"):
        out_dir = os.path.dirname(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    build_goggles(out_dir)
    build_compress(out_dir)
    build_carrot(out_dir)
    build_hairdryer(out_dir)
    build_musicbox(out_dir)
    build_mitten_item(out_dir)


if __name__ == "__main__":
    main()
