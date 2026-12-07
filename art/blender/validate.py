import os
import subprocess
import sys
import tempfile
import bpy
import bmesh
from mathutils import Vector


def parse_args():
    argv = sys.argv
    out_dir = "client/public/assets/models"
    if "--" in argv:
        rest = argv[argv.index("--") + 1 :]
        if "--dir" in rest:
            i = rest.index("--dir")
            if i + 1 < len(rest):
                out_dir = rest[i + 1]
    return os.path.abspath(out_dir)


def component_signed_volume(faces) -> float:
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


def import_glb_any(filepath: str):
    import struct
    with open(filepath, "rb") as f:
        hdr = f.read(20)
        json_len = struct.unpack("<I", hdr[12:16])[0] if len(hdr) >= 20 else 8192
        json_bytes = f.read(min(json_len, 4 * 1024 * 1024))
    if b"EXT_meshopt_compression" in json_bytes:
        tmp = os.path.join(tempfile.gettempdir(), f"val_{os.getpid()}_{os.path.basename(filepath)}")
        subprocess.run(
            f'npx --yes @gltf-transform/cli copy "{filepath}" "{tmp}"',
            shell=True,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            bpy.ops.import_scene.gltf(filepath=tmp)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
    else:
        bpy.ops.import_scene.gltf(filepath=filepath)


def inspect_glb(filepath: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import_glb_any(filepath)

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    total_tris = 0
    total_boundary = 0
    total_non_manifold = 0
    total_flipped = 0
    total_loose_verts = 0
    total_zero_area = 0

    for obj in meshes:
        mesh = obj.data
        mesh.calc_loop_triangles()
        total_tris += len(mesh.loop_triangles)

        # Evaluate raw mesh metrics before welding normal splits
        bm_raw = bmesh.new()
        bm_raw.from_mesh(mesh)
        bm_raw.verts.ensure_lookup_table()
        bm_raw.faces.ensure_lookup_table()
        total_loose_verts += sum(1 for v in bm_raw.verts if len(v.link_faces) == 0)
        total_zero_area += sum(1 for f in bm_raw.faces if f.calc_area() < 1e-8)

        # Check imported split normals against geometric face normal (flipped normal detection)
        flipped_in_obj = 0
        det_sign = 1.0 if obj.matrix_world.determinant() >= 0 else -1.0
        for poly in mesh.polygons:
            if poly.area < 1e-8 or len(poly.loop_indices) < 3:
                continue
            geom_n = poly.normal
            if geom_n.length < 1e-6:
                continue
            avg_loop_n = Vector((0.0, 0.0, 0.0))
            for li in poly.loop_indices:
                avg_loop_n += mesh.loops[li].normal
            if avg_loop_n.length > 1e-6 and avg_loop_n.normalized().dot(geom_n) < -0.1:
                flipped_in_obj += 1
        bm_raw.free()

        # Weld coincident glTF normal-split vertices to inspect topological manifoldness
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()

        boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
        non_manifold = sum(1 for e in bm.edges if len(e.link_faces) == 0 or len(e.link_faces) > 2)

        # Check face winding consistency across shared edges & signed volume per closed component
        non_contig_faces = set()
        for e in bm.edges:
            if len(e.link_faces) == 2 and not e.is_contiguous:
                for f in e.link_faces:
                    non_contig_faces.add(f.index)

        visited = set()
        inward_faces = 0
        for start_f in bm.faces:
            if start_f.index in visited:
                continue
            comp = []
            stack = [start_f]
            visited.add(start_f.index)
            is_closed = True
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for e in cur.edges:
                    if len(e.link_faces) != 2:
                        is_closed = False
                    for nf in e.link_faces:
                        if nf.index not in visited:
                            visited.add(nf.index)
                            stack.append(nf)
            if is_closed and len(comp) >= 4:
                vol = component_signed_volume(comp) * det_sign
                if vol < -1e-9:
                    inward_faces += len(comp)

        bm.free()

        total_boundary += boundary
        total_non_manifold += non_manifold
        total_flipped += max(flipped_in_obj, len(non_contig_faces), inward_faces)

    return {
        "name": os.path.basename(filepath),
        "meshes": len(meshes),
        "tris": total_tris,
        "boundary": total_boundary,
        "non_manifold": total_non_manifold,
        "flipped": total_flipped,
        "loose_verts": total_loose_verts,
        "zero_area": total_zero_area,
    }


def main():
    target_dir = parse_args()
    if not os.path.isdir(target_dir):
        print(f"Directory not found: {target_dir}", file=sys.stderr)
        sys.exit(1)

    glb_files = sorted(
        os.path.join(target_dir, f)
        for f in os.listdir(target_dir)
        if f.lower().endswith(".glb") and os.path.isfile(os.path.join(target_dir, f))
    )
    if not glb_files:
        print(f"No GLB files found in {target_dir}", file=sys.stderr)
        sys.exit(1)

    rows = [inspect_glb(p) for p in glb_files]

    print("\n| Model | Meshes | Tris | Boundary (Holes) | Non-Manifold | Flipped Faces | Loose Verts | Zero-Area | Status |")
    print("|---|---|---|---|---|---|---|---|---|")
    failed = False
    for r in rows:
        ok = (
            r["boundary"] == 0
            and r["non_manifold"] == 0
            and r["flipped"] == 0
            and r["loose_verts"] == 0
            and r["zero_area"] == 0
        )
        if not ok:
            failed = True
        status = "PASS" if ok else "FAIL"
        print(
            f"| `{r['name']}` | {r['meshes']} | {r['tris']} | {r['boundary']} | "
            f"{r['non_manifold']} | {r['flipped']} | {r['loose_verts']} | {r['zero_area']} | {status} |"
        )
    print()

    if failed:
        print("Mesh integrity validation FAILED: holes, non-manifold edges, flipped faces, loose verts, or zero-area faces detected.", file=sys.stderr)
        sys.exit(1)
    print(f"Mesh integrity validation PASSED for all {len(rows)} hero GLBs.")


if __name__ == "__main__":
    main()
