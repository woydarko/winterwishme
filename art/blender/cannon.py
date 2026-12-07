import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    apply_transforms,
    bake_vertical_gradient,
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


def make_scalloped_platter(name, mat_ceramic):
    """Creates a watertight faceted cake-stand platter with 18 crisp scalloped lobes around the rim."""
    lobes = 18
    segs = lobes * 2  # 36 radial segments alternating crest / valley
    # (r_base, r_scallop_amp, z)
    prof = [
        (0.0, 0.0, 0.0),
        (0.220, 0.0, 0.0),
        (0.242, 0.016, 0.012),
        (0.245, 0.018, 0.026),
        (0.226, 0.008, 0.031),
        (0.0, 0.0, 0.029),
    ]
    bm = bmesh.new()
    bot_pole = bm.verts.new((0.0, 0.0, prof[0][2]))
    top_pole = bm.verts.new((0.0, 0.0, prof[-1][2]))
    rings = []
    for s in range(segs):
        ang = (s / segs) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        scallop = 0.5 + 0.5 * math.cos(s * math.pi)  # alternating peak/trough per lobe
        ring = []
        for r_base, amp, z in prof[1:-1]:
            r = r_base + amp * scallop
            ring.append(bm.verts.new((r * ca, r * sa, z)))
        rings.append(ring)

    for s in range(segs):
        s_next = (s + 1) % segs
        bm.faces.new((bot_pole, rings[s_next][0], rings[s][0]))
        for p in range(len(rings[0]) - 1):
            bm.faces.new((rings[s][p], rings[s_next][p], rings[s_next][p + 1], rings[s][p + 1]))
        bm.faces.new((rings[s][-1], rings[s_next][-1], top_pole))

    return create_bmesh_object(name, bm, mat=mat_ceramic)


def make_spoked_wheel(name, loc, mat_wood, mat_iron):
    """Builds a watertight faceted carriage wheel with hub, 8 spokes, and iron tire rim."""
    parts = []
    # Wooden hub
    hub = faceted_prism(f"{name}_Hub", 10, 0.024, 0.024, 0.042, loc, mat_wood, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.002)
    fill_vertex_color(hub, PALETTE["wood_dark"])
    parts.append(hub)

    # Outer wooden felloe + iron tire ring
    rim_wood = lathe_profile(
        f"{name}_Rim",
        [(0.048, -0.014), (0.062, -0.014), (0.062, 0.014), (0.048, 0.014)],
        mat_wood,
        segments=16,
        closed_loop=True,
    )
    rim_wood.rotation_euler = (0.0, math.pi / 2, 0.0)
    rim_wood.location = loc
    apply_transforms(rim_wood)
    fill_vertex_color(rim_wood, PALETTE["wood"])
    parts.append(rim_wood)

    tire = lathe_profile(
        f"{name}_Tire",
        [(0.061, -0.015), (0.068, -0.015), (0.068, 0.015), (0.061, 0.015)],
        mat_iron,
        segments=16,
        closed_loop=True,
    )
    tire.rotation_euler = (0.0, math.pi / 2, 0.0)
    tire.location = loc
    apply_transforms(tire)
    fill_vertex_color(tire, PALETTE["charcoal"])
    parts.append(tire)

    # 8 radial spokes
    for k in range(8):
        ang = (k / 8) * math.tau
        sy = math.cos(ang) * 0.036
        sz = math.sin(ang) * 0.036
        sp = faceted_box(
            f"{name}_Spoke_{k}",
            0.014,
            0.012,
            0.042,
            (loc[0], loc[1] + sy, loc[2] + sz),
            mat_wood,
            rot=(ang + math.pi / 2, 0.0, 0.0),
            bevel_w=0.001,
        )
        fill_vertex_color(sp, PALETTE["wood"])
        parts.append(sp)

    return parts


def build_cannon():
    reset_scene()

    mat_ceramic = make_material("CakeCeramic", PALETTE["ceramic"], roughness=0.28)
    mat_gold = make_material("GoldFiligree", PALETTE["gold"], roughness=0.25, metallic=0.85)
    mat_wood = make_material("CarriageWood", PALETTE["wood"], roughness=0.72, use_vertex_color=True)
    mat_brass = make_material("CannonBrass", PALETTE["brass"], roughness=0.26, metallic=0.88, use_vertex_color=True)
    mat_ribbon = make_material("SatinRibbon", PALETTE["red"], roughness=0.35, use_vertex_color=True)
    mat_bore = make_material("CannonBore", PALETTE["charcoal"], roughness=0.9)
    mat_rope = make_material("FuseRope", PALETTE["rope"], roughness=0.9)

    # 1. Fixed Faceted Cake-Stand Pedestal Base at origin
    pedestal_rz = [
        (0.0, 0.0),
        (0.180, 0.0),
        (0.182, 0.014),
        (0.150, 0.030),
        (0.072, 0.048),
        (0.056, 0.084),
        (0.076, 0.102),
        (0.138, 0.118),
        (0.0, 0.118),
    ]
    pedestal = lathe_profile("Pedestal", pedestal_rz, mat_ceramic, segments=18)
    # Bead ring around the stem so the pedestal is not a bare lathe
    stem_bead = lathe_profile("StemBead", [(0.050, 0.074), (0.066, 0.078), (0.066, 0.090), (0.050, 0.094)], mat_ceramic, segments=18, closed_loop=True)
    pedestal = join_objects("Pedestal", [pedestal, stem_bead])

    # 2. Rotating Turret Group (parented at z_blender = 0.118)
    turret = make_empty("Turret", loc=(0.0, 0.0, 0.118))

    platter = make_scalloped_platter("PlatterCeramic", mat_ceramic)
    gold_ring = lathe_profile(
        "PlatterGoldRim",
        [(0.214, 0.025), (0.226, 0.026), (0.226, 0.032), (0.214, 0.032)],
        mat_gold,
        segments=24,
        closed_loop=True,
    )
    # Frosting dollops topped with cherries around the cake-stand rim (between the wheels' reach)
    frosting = []
    for k in range(12):
        ang = (k / 12) * math.tau + math.pi / 12
        fx, fy = math.cos(ang) * 0.205, math.sin(ang) * 0.205
        dollop = faceted_ellipsoid(f"Frosting_{k}", 0.022, (1.0, 1.0, 0.85), (fx, fy, 0.040), mat_ceramic, subdivisions=1, noise_amp=0.06, seed=300 + k)
        fill_vertex_color(dollop, PALETTE["snow"])
        cherry = faceted_ellipsoid(f"Cherry_{k}", 0.010, (1.0, 1.0, 1.0), (fx, fy, 0.062), mat_ceramic, subdivisions=1)
        fill_vertex_color(cherry, PALETTE["ruby"])
        frosting.extend([dollop, cherry])
    platter_joined = join_objects("PlatterMesh", [platter, gold_ring] + frosting)

    # Stepped wooden carriage cheeks + axle transoms + 4 spoked wheels + iron plates
    carriage_parts = [
        faceted_box("CarriageBase", 0.22, 0.28, 0.030, (0.0, 0.0, 0.056), mat_wood, bevel_w=0.005),
        faceted_box("CheekL", 0.034, 0.22, 0.095, (-0.094, 0.01, 0.108), mat_wood, bevel_w=0.005),
        faceted_box("CheekR", 0.034, 0.22, 0.095, (0.094, 0.01, 0.108), mat_wood, bevel_w=0.005),
        faceted_box("CheekStepL", 0.036, 0.14, 0.036, (-0.094, 0.05, 0.145), mat_wood, bevel_w=0.004),
        faceted_box("CheekStepR", 0.036, 0.14, 0.036, (0.094, 0.05, 0.145), mat_wood, bevel_w=0.004),
        faceted_prism("AxleF", 8, 0.016, 0.016, 0.28, (0.0, -0.09, 0.068), mat_wood, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.002),
        faceted_prism("AxleB", 8, 0.016, 0.016, 0.28, (0.0, 0.09, 0.068), mat_wood, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.002),
    ]
    carriage = join_objects("CarriageMesh", carriage_parts, mat=mat_wood)
    bake_vertical_gradient(carriage, (0.24, 0.13, 0.07, 1.0), (0.46, 0.27, 0.15, 1.0))

    wheel_parts = []
    for wx in (-0.138, 0.138):
        for wy in (-0.09, 0.09):
            wheel_parts.extend(make_spoked_wheel(f"Wheel_{wx}_{wy}", (wx, wy, 0.070), mat_wood, mat_bore))

    # Brass trunnions & caps
    trunnion = faceted_prism("TrunnionBar", 12, 0.025, 0.025, 0.255, (0.0, 0.0, 0.156), mat_gold, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.003)

    turret_mesh = unify_vertex_colored_mesh("TurretMesh", [platter_joined, carriage, trunnion] + wheel_parts, mat_name="TurretVertex", roughness=0.45)
    turret_mesh.parent = turret

    # 3. Barrel Group (pivots at trunnion z = 0.156; muzzle points along -Y_blender = +Z_three)
    barrel = make_empty("Barrel", loc=(0.0, 0.0, 0.156), parent=turret)

    main_rz = [
        (0.0, -0.21),
        (0.112, -0.19),
        (0.118, -0.11),
        (0.128, -0.10),
        (0.108, -0.08),
        (0.098, 0.06),
        (0.110, 0.075),
        (0.094, 0.09),
        (0.090, 0.22),
        (0.124, 0.285),
        (0.128, 0.315),
        (0.114, 0.326),
        (0.084, 0.320),
        (0.078, 0.175),
        (0.0, 0.175),
    ]
    tube_obj = lathe_profile("BarrelBody", main_rz, mat_brass, segments=16)
    tube_obj.rotation_euler = (math.pi / 2, 0.0, 0.0)
    apply_transforms(tube_obj)
    bake_vertical_gradient(tube_obj, (0.64, 0.40, 0.10, 1.0), (0.95, 0.74, 0.25, 1.0))

    # Raised brass reinforcement bands & rings of rivets around barrel
    band_parts = []
    for by_pos, b_rad in ((0.10, 0.122), (-0.08, 0.110), (-0.23, 0.104)):
        band = lathe_profile(
            f"Band_{by_pos}",
            [(b_rad - 0.012, -0.014), (b_rad + 0.008, -0.012), (b_rad + 0.008, 0.012), (b_rad - 0.012, 0.014)],
            mat_gold,
            segments=16,
            closed_loop=True,
        )
        band.rotation_euler = (math.pi / 2, 0.0, 0.0)
        band.location = (0.0, by_pos, 0.0)
        apply_transforms(band)
        fill_vertex_color(band, PALETTE["gold"])
        band_parts.append(band)

        for r_idx in range(12):
            ang = (r_idx / 12) * math.tau
            rx = math.cos(ang) * (b_rad + 0.007)
            rz = math.sin(ang) * (b_rad + 0.007)
            riv = faceted_ellipsoid(f"Rivet_{by_pos}_{r_idx}", 0.009, (1.0, 1.0, 1.0), (rx, by_pos, rz), mat_gold, subdivisions=1)
            fill_vertex_color(riv, PALETTE["gold"])
            band_parts.append(riv)

    # Cascabel knob at rear (+Y_blender)
    casc_rz = [
        (0.0, 0.20),
        (0.038, 0.215),
        (0.044, 0.244),
        (0.026, 0.268),
        (0.0, 0.272),
    ]
    casc = lathe_profile("Cascabel", casc_rz, mat_brass, segments=14)
    casc.rotation_euler = (-math.pi / 2, 0.0, 0.0)
    apply_transforms(casc)
    bake_vertical_gradient(casc, (0.58, 0.36, 0.08, 1.0), (0.88, 0.65, 0.18, 1.0))

    # Flared brass funnel hopper + rim rivets
    hopper_rz = [
        (0.0, 0.085),
        (0.036, 0.085),
        (0.048, 0.105),
        (0.110, 0.175),
        (0.122, 0.192),
        (0.108, 0.200),
        (0.094, 0.184),
        (0.040, 0.115),
        (0.0, 0.105),
    ]
    hopper = lathe_profile("HopperFunnel", hopper_rz, mat_brass, segments=16)
    hopper.location = (0.0, 0.06, 0.0)
    apply_transforms(hopper)
    bake_vertical_gradient(hopper, (0.65, 0.42, 0.10, 1.0), (0.95, 0.74, 0.26, 1.0))

    for r_idx in range(10):
        ang = (r_idx / 10) * math.tau
        riv = faceted_ellipsoid(
            f"HopperRiv_{r_idx}",
            0.008,
            (1.0, 1.0, 1.0),
            (math.cos(ang) * 0.115, 0.06 + math.sin(ang) * 0.115, 0.193),
            mat_gold,
            subdivisions=1,
        )
        fill_vertex_color(riv, PALETTE["gold"])
        band_parts.append(riv)

    # Dark bore disk
    bore = faceted_prism("BoreDisk", 16, 0.080, 0.080, 0.022, (0.0, -0.22, 0.0), mat_bore, rot=(math.pi / 2, 0.0, 0.0), bevel_w=0.001)

    # Red satin ribbon collar + pinched center knot + 2-loop bow + forked bow tails
    ribbon_pts = [(math.cos((k / 16) * math.tau) * 0.106, -0.04, math.sin((k / 16) * math.tau) * 0.106) for k in range(16)]
    ribbon_ring = swept_tube("RibbonCollar", ribbon_pts, [0.016] * 16, mat_ribbon, sides=6, closed=True, subdiv_per_seg=1)

    knot = faceted_box("BowKnot", 0.036, 0.028, 0.030, (0.0, -0.04, 0.118), mat_ribbon, bevel_w=0.005)
    bow_l = swept_tube(
        "BowLoopL",
        [(0.0, -0.04, 0.118), (-0.055, -0.032, 0.152), (-0.088, -0.04, 0.118), (-0.045, -0.048, 0.100)],
        [0.011, 0.020, 0.022, 0.015],
        mat_ribbon,
        sides=6,
        closed=True,
        subdiv_per_seg=2,
    )
    bow_r = swept_tube(
        "BowLoopR",
        [(0.0, -0.04, 0.118), (0.055, -0.032, 0.152), (0.088, -0.04, 0.118), (0.045, -0.048, 0.100)],
        [0.011, 0.020, 0.022, 0.015],
        mat_ribbon,
        sides=6,
        closed=True,
        subdiv_per_seg=2,
    )
    tail_l = faceted_tuft(
        "BowTailL",
        [(-0.012, -0.04, 0.114), (-0.050, -0.022, 0.078), (-0.086, -0.012, 0.035), (-0.102, -0.008, 0.012)],
        [0.014, 0.020, 0.024, 0.010],
        [0.007, 0.007, 0.006, 0.004],
        mat_ribbon,
        sides=6,
    )
    tail_r = faceted_tuft(
        "BowTailR",
        [(0.012, -0.04, 0.114), (0.050, -0.022, 0.078), (0.086, -0.012, 0.035), (0.102, -0.008, 0.012)],
        [0.014, 0.020, 0.024, 0.010],
        [0.007, 0.007, 0.006, 0.004],
        mat_ribbon,
        sides=6,
    )
    ribbon_joined = join_objects("RibbonBow", [ribbon_ring, knot, bow_l, bow_r, tail_l, tail_r], mat=mat_ribbon)
    bake_vertical_gradient(ribbon_joined, PALETTE["dark_red"], PALETTE["red"])

    # Twisted faceted rope fuse curving from rear breech
    fuse = swept_tube(
        "RopeFuse",
        [(0.0, 0.14, 0.07), (0.032, 0.21, 0.14), (-0.024, 0.27, 0.19), (0.02, 0.33, 0.225)],
        [0.013, 0.012, 0.011, 0.010],
        mat_rope,
        sides=6,
        closed=False,
        subdiv_per_seg=2,
    )

    fuse_char = faceted_ellipsoid("FuseChar", 0.013, (1.0, 1.0, 1.2), (0.02, 0.33, 0.228), mat_rope, subdivisions=1)
    fill_vertex_color(fuse_char, PALETTE["charcoal"])

    barrel_mesh = unify_vertex_colored_mesh(
        "BarrelMesh",
        [tube_obj, casc, hopper, bore, ribbon_joined, fuse, fuse_char] + band_parts,
        mat_name="BarrelBrassVertex",
        roughness=0.30,
        metallic=0.35,
    )
    barrel_mesh.parent = barrel

    make_empty("MuzzleAnchor", loc=(0.0, -0.34, 0.0), parent=barrel)
    make_empty("HopperAnchor", loc=(0.0, 0.06, 0.20), parent=barrel)
    make_empty("FuseTip", loc=(0.02, 0.33, 0.225), parent=barrel)

    out_path = parse_out_arg("client/public/assets/models/cannon.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_cannon()
