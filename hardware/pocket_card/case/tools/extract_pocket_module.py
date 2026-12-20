"""Export the placed es3c28p_3d mesh for the harness check, inside Blender.

Run on out/order/pocket_card_complete.blend with -- --out mod.npz. The
archive keeps the authored display transform. The harness checker applies
the seating correction and Y reflection when it reads the vertices.
"""
import argparse
from pathlib import Path
import sys

import bpy
import numpy as np


def connected_parts(mesh):
    """Number connected islands by first vertex, without SciPy in Blender."""
    roots = list(range(len(mesh.vertices)))

    def find(i):
        while roots[i] != i:
            roots[i] = roots[roots[i]]
            i = roots[i]
        return i

    edges = np.empty(2 * len(mesh.edges), dtype=np.int32)
    mesh.edges.foreach_get("vertices", edges)
    for a, b in edges.reshape(-1, 2):
        u, v = find(int(a)), find(int(b))
        roots[max(u, v)] = min(u, v)
    _, labels = np.unique([find(i) for i in range(len(roots))], return_inverse=True)
    return labels.astype(np.int32)


def extract(path):
    front = bpy.data.objects["shell_front_embossed"]
    display = bpy.data.objects["es3c28p_3d"]
    matrix = np.array(front.matrix_world.inverted() @ display.matrix_world)
    mesh = display.data
    mesh.calc_loop_triangles()
    raw = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", raw)
    xyz = raw.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]
    xyz[:, 1] = 93.0 - xyz[:, 1]
    xyz = xyz.astype(np.float32)
    faces = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
    mesh.loop_triangles.foreach_get("vertices", faces)
    faces = faces.reshape(-1, 3)
    labels = connected_parts(mesh)
    count = int(labels.max()) + 1
    lo, hi = np.full((count, 3), np.inf), np.full((count, 3), -np.inf)
    np.minimum.at(lo, labels, xyz)
    np.maximum.at(hi, labels, xyz)
    if ((len(xyz), len(faces), count) != (337253, 648765, 2154)
            or not np.allclose(lo[0], (2.00403, 2.50939, -7.51483), atol=0.0001)
            or not np.allclose(lo[2010], (66.39285, 47.80112, -10.91483), atol=0.0001)):
        raise ValueError("Check display revision, socket labels and placement before reusing this harness")
    np.savez_compressed(path, xyz=xyz, labels=labels, lo=lo, hi=hi, f=faces)
    print(f"Placed display, {len(xyz)} vertices, {len(faces)} triangles, {count} parts")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    extract(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]).out)
