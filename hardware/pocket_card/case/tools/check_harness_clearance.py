"""Screen the seated Pocket harness against both boards, shells and payload.

python tools/check_harness_clearance.py --parts CAD --module mod.npz
Use --partial for a work in progress. Units are mm in the placed STEP frame.
The plugs STEP must follow PLUGS order. The payload STEP contains the inert
cell then the speaker with its two terminal tabs. Payload-to-shell fit is
checked separately. This tool checks only wires and plugs against the payload.
The checks model round swept wire along the supplied piecewise linear paths.
No prediction of cable stiffness, latch travel or assembly tolerances is made.
"""
import argparse
from dataclasses import dataclass
import hashlib
from itertools import combinations
import json
import math
from pathlib import Path
import sys

import cadquery as cq
import numpy as np
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from scipy.spatial import cKDTree, ConvexHull
import vtk
from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray


CASE = Path(__file__).resolve().parents[1]
PLUGS = ('J1', 'J2', 'J3', 'J4', 'P4', 'P3', 'JP1', 'JP3')
ENDS = {
    'J1': ('J1', 'P4'), 'J2': ('J2', 'P3'), 'J3': ('J3', 'cell'),
    'J4': ('J4', 'JP1'), 'SP': ('JP3', 'speaker'),
}
LEADS = {f'{ref}.{i+1}' for ref, count in zip(ENDS, (4, 1, 2, 2, 2))
         for i in range(count)}
STEP_TOL = 0.002
CONTACT = 0.00002   # allow numerical contact on intentionally seated faces
MAX_STEP = 0.12


def fmt(xyz):
    return '(' + ','.join(f'{x:.4f}' for x in xyz) + ')'


def poly_data(xyz, triangles):
    points = vtk.vtkPoints()
    points.SetData(numpy_to_vtk(xyz, deep=True))
    cells = vtk.vtkCellArray()
    cells.SetData(3, numpy_to_vtkIdTypeArray(triangles.ravel(), deep=True))
    data = vtk.vtkPolyData()
    data.SetPoints(points)
    data.SetPolys(cells)
    return data


class Surface:
    def __init__(self, xyz, triangles, labels=None):
        self.xyz = np.ascontiguousarray(xyz, dtype=float)
        self.faces = np.ascontiguousarray(triangles, dtype=np.int64)
        self.labels = labels
        if not (len(self.faces) and self.faces.shape[1] == self.xyz.shape[1] == 3
                and self.faces.min() >= 0 and self.faces.max() < len(self.xyz)
                and np.isfinite(self.xyz).all()):
            raise ValueError('Invalid surface mesh')
        self.data = poly_data(self.xyz, self.faces)
        self.lo, self.hi = self.xyz.min(0), self.xyz.max(0)
        self.tree = vtk.vtkStaticCellLocator()
        self.tree.SetDataSet(self.data)
        self.tree.BuildLocator()
        self.cell = vtk.vtkGenericCell()

    @classmethod
    def from_shape(cls, shape):
        # Absolute deflection instead of a fraction of the full case width.
        BRepMesh_IncrementalMesh(shape.wrapped, STEP_TOL, False, 0.10, True)
        vertices, faces = shape.tessellate(STEP_TOL, 0.10)
        return cls([v.toTuple() for v in vertices], faces)

    @classmethod
    def from_module(cls, path):
        with np.load(path, allow_pickle=False) as data:
            xyz = data['xyz'].astype(float)
            xyz[:, 1] = 93.0 - xyz[:, 1]
            xyz[:, 2] += 0.01482
            return cls(xyz, data['f'], data.get('labels'))

    def nearest(self, point):
        q = [0., 0., 0.]
        cell, sub, d2 = vtk.reference(0), vtk.reference(0), vtk.reference(0.0)
        self.tree.FindClosestPoint(point, q, self.cell, cell, sub, d2)
        if int(cell) < 0:
            raise ValueError('Locator failed to find a triangle')
        return math.sqrt(float(d2)), q, int(cell)

    def label(self, cell):
        return '' if self.labels is None else f' part {self.labels[self.faces[cell, 0]]}'

    def inside(self, point):
        # One interior probe catches a cable or plug lying wholly inside a
        # part. Any path entering or departing a solid also crosses a face.
        if (point < self.lo).any() or (point > self.hi).any():
            return False
        votes = 0
        for direction in ((1.3, 0.331, 1), (-0.291, 1.3, 1), (0.18, 0.437, -1)):
            q = point + 160 * np.array(direction)
            hit, ids = vtk.vtkPoints(), vtk.vtkIdList()
            hit.SetDataTypeToDouble()
            self.tree.IntersectWithLine(point, q, 1e-8, hit, ids, self.cell)
            votes += hit.GetNumberOfPoints() % 2
        return votes >= 2


@dataclass
class Wire:
    points: np.ndarray
    radius: float

    def __post_init__(self):
        self.points = np.asarray(self.points, dtype=float)
        if (self.points.ndim != 2 or self.points.shape[1] != 3 or len(self.points) < 2
                or not np.isfinite(self.points).all() or not math.isfinite(self.radius)
                or self.radius <= 0):
            raise ValueError('Invalid wire radius or path')
        self.steps = np.linalg.norm(np.diff(self.points, axis=0), axis=1)
        if self.steps.max() > MAX_STEP + 1e-5:
            raise ValueError(f'Wire step {self.steps.max():.6f} exceeds {MAX_STEP} mm')
        self.tree = cKDTree(self.points)


def wire_pair(a, b):
    # The nearest vertices bound the minimum from above. Only segment
    # pairs with starts within that distance plus both steps can improve it.
    best = float(b.tree.query(a.points)[0].min())
    p, q, s, t = [0.]*3, [0.]*3, vtk.reference(0.), vtk.reference(0.)
    best2, pair = math.inf, None
    candidates = a.tree.sparse_distance_matrix(
        b.tree, best + a.steps.max() + b.steps.max() + 1e-8, output_type='coo_matrix')
    for i, j in zip(candidates.row, candidates.col):
        if i >= len(a.steps) or j >= len(b.steps):
            continue
        d2 = vtk.vtkLine.DistanceBetweenLineSegments(
            a.points[i], a.points[i+1], b.points[j], b.points[j+1], p, q, s, t)
        if d2 < best2:
            best2, pair = d2, (p.copy(), q.copy())
    return math.sqrt(best2) - a.radius - b.radius, *pair


def wire_surface(wire, mesh, own=False):
    points, r = wire.points, wire.radius
    if own:
        # The wire crosses its own exit plane at the end of the crimp.
        # Trim only the first 1.2 radii. A return to this plug is a collision.
        ends = [mesh.nearest(p)[0] for p in (points[0], points[-1])]
        if min(ends) > 0.05:
            raise ValueError(f'Wire does not terminate on its contact (gap {min(ends):.4f})')
        if ends[1] < ends[0]:
            points = points[::-1]
        run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
        points = points[run >= 1.2 * r]
        if len(points) < 2:
            raise ValueError('Path too short to check its terminal exit')

    samples = [mesh.nearest(x) for x in points]
    distances = np.array([s[0] for s in samples])
    i = int(distances.argmin())
    d, q, cell = samples[i]
    best = (d - r, points[i], q, cell)
    # A closest approach inside a segment can be at most half a step
    # from one end along the line. Pythagoras bounds the missed distance.
    # Bisect ambiguous intervals rather than allowing gaps between probes.
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    lower2 = np.minimum(distances[:-1], distances[1:])**2 - (lengths / 2)**2
    todo = [(points[i], points[i+1]) for i in np.flatnonzero(lower2 <= r*r)]
    while todo and best[0] > 0:
        a, b = todo.pop()
        m = (a+b)/2
        d, q, cell = mesh.nearest(m)
        if d-r < best[0]:
            best = d-r, m, q, cell
        half = np.linalg.norm(a-b)/2
        if d*d - half*half <= r*r:
            if half < 1e-5:
                return 0., m, q, cell
            todo.extend(((a, m), (m, b)))
    if best[0] > 0 and mesh.inside(points[0]):
        return -r, points[0], samples[0][1], samples[0][2]
    return best


def clip(tri, planes):
    """Clip an obstacle triangle against the open interior of a convex plug."""
    poly = list(tri)
    for plane in planes:
        normal, offset = plane[:3], plane[3] + CONTACT
        new = []
        p = poly[-1]
        a = p @ normal + offset
        for q in poly:
            b = q @ normal + offset
            if (a < 0) != (b < 0):
                new.append(p + (q - p) * (a / (a - b)))
            if b < 0:
                new.append(q)
            p, a = q, b
        if not new:
            return None
        poly = new
    return np.mean(poly, axis=0)


def plug_intersection(plug, other):
    """Test full faces including edge crossings and complete containment."""
    lo, hi = plug.xyz.min(0), plug.xyz.max(0)
    ids = vtk.vtkIdList()
    other.tree.FindCellsWithinBounds(np.column_stack((lo, hi)).ravel(), ids)
    indices = [ids.GetId(i) for i in range(ids.GetNumberOfIds())]
    tris = other.xyz[other.faces[indices]]
    hull = ConvexHull(plug.xyz)
    planes = np.unique(hull.equations.round(10), axis=0)
    if len(tris):
        mask = np.ones(len(tris), dtype=bool)
        for row in planes:
            mask &= np.min(tris @ row[:3], axis=1) + row[3] < -CONTACT
        for i in np.flatnonzero(mask):
            q = clip(tris[i], planes)
            if q is not None:
                return q, other.label(indices[i])
    centre = plug.xyz.mean(0)
    if other.inside(centre):
        return centre, ' inside'
    return None


def load_wires(path, partial):
    raw = json.loads(path.read_text())
    if not raw or set(raw) - LEADS or (not partial and set(raw) != LEADS):
        raise ValueError(f'Check wire names, missing {sorted(LEADS - set(raw))}, '
                         f'unexpected {sorted(set(raw) - LEADS)}')
    wires = {}
    for key, data in raw.items():
        try:
            wires[key] = Wire(data['points'], float(data['radius']))
        except (ValueError, KeyError) as err:
            raise ValueError(f'{key}: {err}') from err
    return wires


def load_surfaces(parts, module, partial, cache=None):
    surfaces, plugs = {}, {}
    for name in ('front', 'rear', 'pcb_placed', 'fasteners_placed', 'plugs', 'payload'):
        path = parts / (name + '.step')
        if name == 'fasteners_placed' and not path.exists():
            path = CASE / 'out/order/fasteners_placed.step'
        if partial and not path.exists():
            print(f'Partial check skips {name}', flush=True)
            continue
        if cache and name not in ('plugs', 'payload'):
            cache.mkdir(exist_ok=True, parents=True)
            saved = cache / f'{name}.npz'
            key = hashlib.sha256(path.read_bytes()).hexdigest() + f'-{STEP_TOL}'
            if saved.exists():
                with np.load(saved, allow_pickle=False) as data:
                    if str(data['key']) == key:
                        surfaces[name] = Surface(data['xyz'], data['faces'])
                        print(f'{name} matched mesh cache', flush=True)
                        continue
        shape = cq.importers.importStep(str(path)).val()
        solids = shape.Solids()
        if not solids:
            raise ValueError(f'No solids in {path}')
        if name == 'plugs':
            if len(solids) != len(PLUGS):
                raise ValueError(f'Expected {len(PLUGS)} plug envelopes, found {len(solids)}')
            for ref, solid in zip(PLUGS, solids):
                if len(solid.Vertices()) != 8 or len(solid.Faces()) != 6:
                    raise ValueError(f'{ref} must be a cuboid')
                plugs[ref] = Surface.from_shape(solid)
        elif name == 'payload':
            if len(solids) != 2:
                raise ValueError('Expected two payload solids in order, inert cell then speaker')
            for ref, solid in zip(('cell', 'speaker'), solids):
                surfaces[ref] = Surface.from_shape(solid)
        else:
            surfaces[name] = Surface.from_shape(shape)
            if cache:
                mesh = surfaces[name]
                np.savez_compressed(saved, key=key, xyz=mesh.xyz, faces=mesh.faces)
        print(f'{name} loaded, {len(solids)} solid(s)', flush=True)
    if module:
        surfaces['display'] = Surface.from_module(module)
        print(f'Display loaded, {len(surfaces["display"].faces)} triangles, Z +0.01482', flush=True)
    return surfaces, plugs


def check(wires, surfaces, plugs):
    """Report each conflict, and the weakest clearance for every conductor."""
    problems = []
    margins = {name: [] for name in wires}

    def fail(msg):
        print('FAIL', msg, flush=True)
        problems.append(msg)

    for name, plug in plugs.items():
        for other, mesh in {**surfaces, **plugs}.items():
            if name == other or (other in plugs and name > other):
                continue
            collision = plug_intersection(plug, mesh)
            if collision:
                point, detail = collision
                fail(f'{name} plug vs {other}{detail} at {fmt(point)}')

    for a, b in combinations(wires, 2):
        gap, p, q = wire_pair(wires[a], wires[b])
        if gap <= 0:
            fail(f'{a} vs {b}: {gap:+.5f} mm at {fmt(p)} and {fmt(q)}')
        margins[a].append((gap, b, p))
        margins[b].append((gap, a, q))

    for name, wire in wires.items():
        attached = ENDS[name.split('.')[0]]
        for other, mesh in {**surfaces, **plugs}.items():
            own = other in attached
            try:
                gap, p, q, cell = wire_surface(wire, mesh, own)
            except ValueError as err:
                fail(f'{name} vs {other}: {err}')
                continue
            label = other + mesh.label(cell)
            if gap <= 0:
                fail(f'{name} vs {label}: {gap:+.5f} mm at {fmt(p)}, surface {fmt(q)}')
            if not own:
                margins[name].append((gap, label, p))
        if margins[name]:
            gap, label, p = min(margins[name], key=lambda v: v[0])
            print(f'{name:5} nearest {label:22} {gap:+.5f} mm at {fmt(p)}', flush=True)
    return not problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--parts', required=True, type=Path)
    parser.add_argument('--module', type=Path)
    parser.add_argument('--mesh-cache', type=Path,
                        help='Reuse STEP triangulations by file hash in this temporary directory')
    parser.add_argument('--partial', action='store_true',
                        help='Allow a subset of wires or missing solids during development')
    args = parser.parse_args()
    if not args.partial and args.module is None:
        parser.error('--module is required for a complete check')
    print('Placed STEP coordinates (mm), Y from slider edge, Z negative towards rear.')
    print('Nominal seated fit only. Nearest gaps are sampled, own exits omitted from minima.')
    wires = load_wires(args.parts / 'paths.json', args.partial)
    surfaces, plugs = load_surfaces(args.parts, args.module, args.partial, args.mesh_cache)
    ok = check(wires, surfaces, plugs)
    mode = 'PARTIAL' if args.partial else 'COMPLETE'
    print(mode, 'PASS' if ok else 'FAIL', f'({len(wires)} wires, {len(plugs)} plugs)')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
