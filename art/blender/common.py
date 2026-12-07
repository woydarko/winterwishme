import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix


# Kenney Holiday Kit matched crisp festive low-poly palette
PALETTE = {
    "red": (0.82, 0.11, 0.14, 1.0),
    "dark_red": (0.56, 0.06, 0.09, 1.0),
    "green": (0.11, 0.42, 0.19, 1.0),
    "light_green": (0.20, 0.60, 0.26, 1.0),
    "gold": (0.94, 0.72, 0.22, 1.0),
    "brass": (0.86, 0.60, 0.16, 1.0),
    "snow": (0.94, 0.97, 1.00, 1.0),
    "snow_shadow": (0.78, 0.87, 0.96, 1.0),
    "ice": (0.44, 0.78, 0.96, 1.0),
    "ice_dark": (0.24, 0.56, 0.84, 1.0),
    "wood": (0.44, 0.25, 0.13, 1.0),
    "wood_dark": (0.26, 0.15, 0.08, 1.0),
    "felt": (0.16, 0.11, 0.08, 1.0),
    "leather": (0.20, 0.11, 0.06, 1.0),
    "skin": (0.96, 0.76, 0.62, 1.0),
    "cheek": (0.93, 0.44, 0.42, 1.0),
    "nose": (0.90, 0.12, 0.15, 1.0),
    "charcoal": (0.10, 0.11, 0.15, 1.0),
    "ceramic": (0.95, 0.97, 1.00, 1.0),
    "cream": (0.96, 0.91, 0.81, 1.0),
    "navy": (0.13, 0.26, 0.48, 1.0),
    "orange": (0.98, 0.45, 0.07, 1.0),
    "teal": (0.18, 0.70, 0.78, 1.0),
    "teal_dark": (0.11, 0.46, 0.54, 1.0),
    "chrome": (0.80, 0.85, 0.90, 1.0),
    "ruby": (0.96, 0.11, 0.12, 1.0),
    "mug_green": (0.15, 0.44, 0.25, 1.0),
    "eggnog": (0.98, 0.93, 0.76, 1.0),
    "rope": (0.78, 0.68, 0.52, 1.0),
    "reindeer": (0.58, 0.32, 0.17, 1.0),
    "antler": (0.86, 0.74, 0.56, 1.0),
}


def parse_out_arg(default_path: str) -> str:
    argv = sys.argv
    if "--" in argv:
        idx = argv.index("--")
        rest = argv[idx + 1 :]
        if "--out" in rest:
            o_idx = rest.index("--out")
            if o_idx + 1 < len(rest):
                return os.path.abspath(rest[o_idx + 1])
    return os.path.abspath(default_path)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def get_or_create_collection(name: str):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def make_material(
    name: str,
    rgba,
    roughness: float = 0.65,
    metallic: float = 0.0,
    emission=None,
    emission_strength: float = 0.0,
    use_vertex_color: bool = False,
):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if use_vertex_color:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def set_active(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def shade_flat(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = False


def shade_smooth(obj):
    # Kept for compatibility; V3 low-poly faceted look uses flat shading.
    shade_flat(obj)


def apply_modifiers(obj):
    set_active(obj)
    for mod in list(obj.modifiers):
        if mod.type == "ARMATURE":
            continue
        bpy.ops.object.modifier_apply(modifier=mod.name)


def _component_signed_volume(faces) -> float:
    vol = 0.0
    for f in faces:
        verts = f.verts
        if len(verts) < 3:
            continue
        v0 = verts[0].co
        for i in range(1, len(verts) - 1):
            v1 = verts[i].co
            v2 = verts[i + 1].co
            vol += v0.dot(v1.cross(v2)) / 6.0
    return vol


def clean_bmesh_watertight(bm, merge_dist: float = 1e-5):
    """Welds coincident verts, strips degenerate/interior/duplicate faces, and enforces outward normals."""
    if merge_dist > 0:
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=merge_dist)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=list(bm.edges))

    # Remove zero-area faces and duplicate faces
    seen = set()
    to_del = []
    for f in bm.faces:
        if f.calc_area() < 1e-8 or len(f.verts) < 3:
            to_del.append(f)
            continue
        key = frozenset(v.index for v in f.verts)
        if len(key) < 3 or key in seen:
            to_del.append(f)
        else:
            seen.add(key)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # Remove strictly interior faces where every edge already has >2 faces
    bm.faces.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    interior = [f for f in bm.faces if f.edges and all(len(e.link_faces) > 2 for e in f.edges)]
    if interior:
        bmesh.ops.delete(bm, geom=interior, context="FACES")

    # Remove loose edges and loose verts
    loose_edges = [e for e in bm.edges if len(e.link_faces) == 0]
    if loose_edges:
        bmesh.ops.delete(bm, geom=loose_edges, context="EDGES")
    loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    # Recalc normals outward per connected component, verifying signed volume > 0
    bm.faces.ensure_lookup_table()
    visited = set()
    for start_f in bm.faces:
        if start_f.index in visited:
            continue
        comp = []
        stack = [start_f]
        visited.add(start_f.index)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in visited:
                        visited.add(nf.index)
                        stack.append(nf)
        bmesh.ops.recalc_face_normals(bm, faces=comp)
        if _component_signed_volume(comp) < 0.0:
            bmesh.ops.reverse_faces(bm, faces=comp)

    bm.normal_update()


def clean_watertight_mesh(obj, merge_dist: float = 1e-5):
    if obj.type != "MESH":
        return obj
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    clean_bmesh_watertight(bm, merge_dist=merge_dist)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    shade_flat(obj)
    return obj


def add_bevel(obj, width: float = 0.006, segments: int = 1, angle_limit_deg: float = 35.0, apply_now: bool = True):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_limit_deg)
    mod.use_clamp_overlap = True
    if apply_now:
        apply_modifiers(obj)
        clean_watertight_mesh(obj, merge_dist=1e-5)
    shade_flat(obj)
    return obj


def add_subsurf(obj, levels: int = 1, apply_now: bool = True):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    if apply_now:
        apply_modifiers(obj)
        clean_watertight_mesh(obj, merge_dist=1e-5)
    shade_flat(obj)
    return obj


def add_displace(obj, strength: float = 0.012, noise_scale: float = 0.25, apply_now: bool = True):
    tex = bpy.data.textures.new(name=f"{obj.name}_Noise", type="CLOUDS")
    tex.noise_scale = noise_scale
    tex.noise_depth = 2
    mod = obj.modifiers.new(name="Displace", type="DISPLACE")
    mod.texture = tex
    mod.strength = strength
    mod.mid_level = 0.5
    if apply_now:
        apply_modifiers(obj)
        clean_watertight_mesh(obj, merge_dist=1e-5)
    shade_flat(obj)
    return obj


def fill_vertex_color(obj, rgba):
    if obj.type != "MESH":
        return
    mesh = obj.data
    if "Col" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    col_attr = mesh.color_attributes["Col"]
    r, g, b = float(rgba[0]), float(rgba[1]), float(rgba[2])
    a = float(rgba[3]) if len(rgba) > 3 else 1.0
    for d in col_attr.data:
        d.color = (r, g, b, a)


def _get_object_base_rgba(obj):
    if obj.type == "MESH" and obj.data.materials:
        mat = obj.data.materials[0]
        if mat and mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    c = node.inputs["Base Color"].default_value
                    return (c[0], c[1], c[2], c[3])
    return (1.0, 1.0, 1.0, 1.0)


def bake_vertical_gradient(obj, bottom_rgba, top_rgba, power: float = 1.0):
    mesh = obj.data
    if "Col" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    col_attr = mesh.color_attributes["Col"]
    zs = [v.co.z for v in mesh.vertices]
    min_z = min(zs) if zs else 0.0
    max_z = max(zs) if zs else 1.0
    span = max(1e-5, max_z - min_z)
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            t = max(0.0, min(1.0, (mesh.vertices[v_idx].co.z - min_z) / span))
            t = pow(t, power)
            col_attr.data[loop_idx].color = (
                bottom_rgba[0] + (top_rgba[0] - bottom_rgba[0]) * t,
                bottom_rgba[1] + (top_rgba[1] - bottom_rgba[1]) * t,
                bottom_rgba[2] + (top_rgba[2] - bottom_rgba[2]) * t,
                1.0,
            )


def create_bmesh_object(name: str, bm, mat=None, collection=None, clean: bool = True):
    if clean:
        clean_bmesh_watertight(bm, merge_dist=1e-5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    if collection is None:
        bpy.context.scene.collection.objects.link(obj)
    else:
        collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    shade_flat(obj)
    return obj


def _sample_catmull_rom(pts, radii, samples_per_seg: int, closed: bool):
    n = len(pts)
    if samples_per_seg <= 1 or n < 3:
        return list(pts), list(radii)
    out_pts = []
    out_rad = []
    seg_count = n if closed else n - 1
    for i in range(seg_count):
        if closed:
            p0 = pts[(i - 1) % n]
            p1 = pts[i]
            p2 = pts[(i + 1) % n]
            p3 = pts[(i + 2) % n]
            r1 = radii[i]
            r2 = radii[(i + 1) % n]
        else:
            p1 = pts[i]
            p2 = pts[i + 1]
            p0 = pts[i - 1] if i > 0 else (p1 * 2.0 - p2)
            p3 = pts[i + 2] if i + 2 < n else (p2 * 2.0 - p1)
            r1 = radii[i]
            r2 = radii[i + 1]
        steps = samples_per_seg
        for s in range(steps):
            t = s / steps
            t2 = t * t
            t3 = t2 * t
            pos = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out_pts.append(pos)
            out_rad.append(r1 + (r2 - r1) * t)
    if not closed:
        out_pts.append(pts[-1].copy())
        out_rad.append(radii[-1])
    return out_pts, out_rad


def _parallel_transport_frames(pts, closed: bool):
    n = len(pts)
    tangents = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[(i - 1) % n]
        elif i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-7:
            t = Vector((0.0, 0.0, 1.0))
        else:
            t.normalize()
        tangents.append(t)

    ref = Vector((0.0, 0.0, 1.0)) if abs(tangents[0].z) < 0.9 else Vector((1.0, 0.0, 0.0))
    n0 = tangents[0].cross(ref).normalized()
    b0 = tangents[0].cross(n0).normalized()
    normals = [n0]
    binormals = [b0]
    for i in range(1, n):
        rot = tangents[i - 1].rotation_difference(tangents[i])
        ni = (rot @ normals[-1]).normalized()
        bi = tangents[i].cross(ni).normalized()
        normals.append(ni)
        binormals.append(bi)

    if closed and n >= 3:
        # Remove residual twist around closing seam
        rot_close = tangents[-1].rotation_difference(tangents[0])
        n_back = (rot_close @ normals[-1]).normalized()
        ang_err = math.atan2(n_back.dot(binormals[0]), n_back.dot(normals[0]))
        for i in range(n):
            theta = -ang_err * (i / n)
            ca, sa = math.cos(theta), math.sin(theta)
            ni = normals[i] * ca + binormals[i] * sa
            bi = tangents[i].cross(ni).normalized()
            normals[i] = ni
            binormals[i] = bi

    return tangents, normals, binormals


def swept_tube(
    name: str,
    points,
    radii,
    mat,
    sides: int = 8,
    closed: bool = False,
    subdiv_per_seg: int = 2,
    aspect_xy=(1.0, 1.0),
):
    """Builds a 100% watertight faceted swept tube via bmesh parallel-transport frames."""
    raw_pts = [Vector(p) for p in points]
    raw_rad = [float(radii[i] if i < len(radii) else radii[-1]) for i in range(len(raw_pts))]
    if closed and len(raw_pts) > 2 and (raw_pts[-1] - raw_pts[0]).length < 1e-4:
        raw_pts.pop()
        raw_rad.pop()

    # Deduplicate adjacent coincident control points
    pts = []
    rads = []
    for p, r in zip(raw_pts, raw_rad):
        if not pts or (p - pts[-1]).length > 1e-5:
            pts.append(p)
            rads.append(max(1e-4, r))

    if len(pts) < 2:
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=max(1e-3, rads[0] if rads else 0.01))
        bmesh.ops.translate(bm, verts=bm.verts, vec=pts[0] if pts else Vector((0, 0, 0)))
        return create_bmesh_object(name, bm, mat=mat)

    s_pts, s_rads = _sample_catmull_rom(pts, rads, subdiv_per_seg, closed)
    _, normals, binormals = _parallel_transport_frames(s_pts, closed)

    bm = bmesh.new()
    rings = []
    ax, ay = float(aspect_xy[0]), float(aspect_xy[1])
    for i, (center, r, nvec, bvec) in enumerate(zip(s_pts, s_rads, normals, binormals)):
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.tau
            offset = nvec * (math.cos(ang) * r * ax) + bvec * (math.sin(ang) * r * ay)
            ring.append(bm.verts.new(center + offset))
        rings.append(ring)

    n_rings = len(rings)
    seg_end = n_rings if closed else n_rings - 1
    for i in range(seg_end):
        i_next = (i + 1) % n_rings
        r0 = rings[i]
        r1 = rings[i_next]
        for s in range(sides):
            s_next = (s + 1) % sides
            try:
                bm.faces.new((r0[s], r0[s_next], r1[s_next], r1[s]))
            except ValueError:
                pass

    if not closed:
        c0 = bm.verts.new(s_pts[0])
        c1 = bm.verts.new(s_pts[-1])
        for s in range(sides):
            s_next = (s + 1) % sides
            try:
                bm.faces.new((c0, rings[0][s_next], rings[0][s]))
                bm.faces.new((c1, rings[-1][s], rings[-1][s_next]))
            except ValueError:
                pass

    return create_bmesh_object(name, bm, mat=mat)


def curve_tube(name: str, points, radii, mat, bevel_res: int = 3, res_u: int = 6, closed: bool = False, fill_caps: bool = True):
    sides = max(6, min(12, bevel_res * 2 + 2))
    subdiv = 1 if len(points) <= 2 else max(1, min(3, res_u // 4))
    return swept_tube(name, points, radii, mat, sides=sides, closed=closed, subdiv_per_seg=subdiv)


def lathe_profile(name: str, rz_points, mat, segments: int = 16, axis: str = "Z", closed_loop: bool = False):
    """Watertight solid of revolution (open-axis profiles auto-capped at r=0 poles; closed cross-sections stitched)."""
    pts = [(max(0.0, float(r)), float(z)) for r, z in rz_points]
    if not closed_loop:
        # Ensure clean single-pole caps at r=0 and strictly positive r inside
        cleaned = []
        for idx, (r, z) in enumerate(pts):
            if idx == 0 or idx == len(pts) - 1:
                cleaned.append((0.0 if r < 1e-4 else r, z))
            else:
                cleaned.append((max(1e-4, r), z))
        if cleaned[0][0] > 0.0:
            cleaned.insert(0, (0.0, cleaned[0][1]))
        if cleaned[-1][0] > 0.0:
            cleaned.append((0.0, cleaned[-1][1]))
        pts = cleaned

    bm = bmesh.new()

    def make_pt(r, z, ca, sa):
        if axis == "Z":
            return Vector((r * ca, r * sa, z))
        return Vector((r * ca, z, r * sa))

    if closed_loop:
        ring_verts = []
        n_pts = len(pts)
        for s in range(segments):
            ang = (s / segments) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ring_verts.append([bm.verts.new(make_pt(max(1e-4, r), z, ca, sa)) for r, z in pts])
        for s in range(segments):
            s_next = (s + 1) % segments
            for p in range(n_pts):
                p_next = (p + 1) % n_pts
                try:
                    bm.faces.new((ring_verts[s][p], ring_verts[s_next][p], ring_verts[s_next][p_next], ring_verts[s][p_next]))
                except ValueError:
                    pass
    else:
        bot_pole = bm.verts.new(make_pt(0.0, pts[0][1], 1.0, 0.0))
        top_pole = bm.verts.new(make_pt(0.0, pts[-1][1], 1.0, 0.0))
        mid_pts = pts[1:-1]
        ring_verts = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ring_verts.append([bm.verts.new(make_pt(r, z, ca, sa)) for r, z in mid_pts])

        for s in range(segments):
            s_next = (s + 1) % segments
            if len(mid_pts) >= 1:
                try:
                    bm.faces.new((bot_pole, ring_verts[s_next][0], ring_verts[s][0]))
                except ValueError:
                    pass
                for p in range(len(mid_pts) - 1):
                    try:
                        bm.faces.new((ring_verts[s][p], ring_verts[s_next][p], ring_verts[s_next][p + 1], ring_verts[s][p + 1]))
                    except ValueError:
                        pass
                try:
                    bm.faces.new((ring_verts[s][-1], ring_verts[s_next][-1], top_pole))
                except ValueError:
                    pass

    return create_bmesh_object(name, bm, mat=mat)


def faceted_box(name: str, w: float, d: float, h: float, loc, mat, rot=(0.0, 0.0, 0.0), bevel_w: float = 0.005, bevel_seg: int = 1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    obj.rotation_euler = rot
    if bevel_w > 0:
        add_bevel(obj, width=bevel_w, segments=bevel_seg)
    return obj


def faceted_prism(name: str, sides: int, r1: float, r2: float, depth: float, loc, mat, rot=(0.0, 0.0, 0.0), bevel_w: float = 0.002):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=sides, radius1=r1, radius2=r2, depth=depth)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    obj.rotation_euler = rot
    if bevel_w > 0:
        add_bevel(obj, width=bevel_w, segments=1)
    return obj


def faceted_ellipsoid(name: str, radius: float, scale, loc, mat, subdivisions: int = 2, noise_amp: float = 0.0, seed: int = 0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    if noise_amp > 0.0:
        rng = random.Random(seed)
        for v in bm.verts:
            f = 1.0 + rng.uniform(-noise_amp, noise_amp)
            v.co *= f
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    return obj


def faceted_tuft(name: str, points, radii_x, radii_y, mat, sides: int = 6):
    """Chunky low-poly tapered faceted tuft (e.g. beard locks, hat curl, leaves), watertight."""
    pts = [Vector(p) for p in points]
    rxs = [max(1e-4, float(r)) for r in radii_x]
    rys = [max(1e-4, float(r)) for r in radii_y]
    _, normals, binormals = _parallel_transport_frames(pts, False)

    bm = bmesh.new()
    rings = []
    for center, rx, ry, nvec, bvec in zip(pts, rxs, rys, normals, binormals):
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.tau
            offset = nvec * (math.cos(ang) * rx) + bvec * (math.sin(ang) * ry)
            ring.append(bm.verts.new(center + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(sides):
            s_next = (s + 1) % sides
            try:
                bm.faces.new((r0[s], r0[s_next], r1[s_next], r1[s]))
            except ValueError:
                pass

    c0 = bm.verts.new(pts[0])
    c1 = bm.verts.new(pts[-1])
    for s in range(sides):
        s_next = (s + 1) % sides
        try:
            bm.faces.new((c0, rings[0][s_next], rings[0][s]))
            bm.faces.new((c1, rings[-1][s], rings[-1][s_next]))
        except ValueError:
            pass

    return create_bmesh_object(name, bm, mat=mat)


def metaball_mesh(name: str, balls, resolution: float = 0.04, mat=None):
    mball = bpy.data.metaballs.new(f"{name}_MB")
    mball.resolution = resolution
    mball.render_resolution = resolution
    mball.threshold = 0.6
    for pos, radius, stiffness in balls:
        el = mball.elements.new(type="BALL")
        el.co = pos
        el.radius = radius
        el.stiffness = stiffness
    mb_obj = bpy.data.objects.new(f"{name}_MB", mball)
    bpy.context.scene.collection.objects.link(mb_obj)
    set_active(mb_obj)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = name
    if mat is not None:
        obj.data.materials.append(mat)
    # Collapse Marching-Cubes micro-slivers and fill any boundary loops before final clean
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=5e-4)
    bmesh.ops.dissolve_degenerate(bm, dist=5e-4, edges=list(bm.edges))
    b_edges = [e for e in bm.edges if len(e.link_faces) == 1]
    if b_edges:
        bmesh.ops.holes_fill(bm, edges=b_edges, sides=0)
    clean_bmesh_watertight(bm, merge_dist=1e-5)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    shade_flat(obj)
    return obj


def join_objects(name: str, objs, mat=None):
    if not objs:
        return None
    has_col = any(o.type == "MESH" and "Col" in o.data.color_attributes for o in objs)
    if has_col:
        for o in objs:
            if o.type == "MESH" and "Col" not in o.data.color_attributes:
                fill_vertex_color(o, _get_object_base_rgba(o))
    for o in objs:
        if o.type == "MESH":
            apply_transforms(o)
            shade_flat(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    if mat is not None and len(joined.data.materials) == 0:
        joined.data.materials.append(mat)
    shade_flat(joined)
    return joined


def unify_vertex_colored_mesh(name: str, objs, mat_name: str = "ToonVertex", roughness: float = 0.68, metallic: float = 0.0):
    if not objs:
        return None
    shared_mat = make_material(mat_name, (1.0, 1.0, 1.0, 1.0), roughness=roughness, metallic=metallic, use_vertex_color=True)
    for o in objs:
        if o.type != "MESH":
            continue
        if "Col" not in o.data.color_attributes:
            fill_vertex_color(o, _get_object_base_rgba(o))
        o.data.materials.clear()
        o.data.materials.append(shared_mat)
    return join_objects(name, objs, mat=shared_mat)


def make_empty(name: str, loc=(0.0, 0.0, 0.0), parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.08
    emp.location = loc
    bpy.context.scene.collection.objects.link(emp)
    if parent is not None:
        emp.parent = parent
    return emp


def apply_transforms(obj):
    if obj.type != "MESH":
        return
    set_active(obj)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def export_glb(out_path: str, animated: bool = False):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    # Apply all non-armature modifiers and ensure flat shading before export
    for obj in list(bpy.data.objects):
        if obj.type == "MESH":
            apply_modifiers(obj)
            shade_flat(obj)
    kwargs = dict(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=not animated,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="MATERIAL",
        export_all_vertex_colors=True,
        export_cameras=False,
        export_lights=False,
    )
    if animated:
        kwargs.update(
            export_animations=True,
            export_animation_mode="ACTIONS",
            export_nla_strips=False,
            export_skins=True,
            export_def_bones=True,
            export_bake_animation=True,
            export_force_sampling=True,
        )
    else:
        kwargs.update(export_animations=False)
    bpy.ops.export_scene.gltf(**kwargs)
    print(f"Exported: {out_path} ({os.path.getsize(out_path)} bytes)")
