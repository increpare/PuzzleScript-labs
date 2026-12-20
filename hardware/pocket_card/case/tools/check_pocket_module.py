"""Screen the seated display vertices against the finished rear STL in mm.

Run after extract_pocket_module.py. This samples signed vertex distances,
including local socket drift. It cannot certify full triangle clearance.
"""
import argparse
from pathlib import Path
import sys

import numpy as np
import vtk
from vtk.util.numpy_support import numpy_to_vtk, vtk_to_numpy


NAMES = {0: "PCB", 1930: "JP1", 1947: "JP3", 1968: "P2",
         1989: "P4", 2010: "P3", 2076: "USB"}
CONTACT = 1e-5  # floating point noise at the four support planes


def tray(path):
    reader = vtk.vtkSTLReader()
    reader.SetFileName(str(path))
    reader.Update()
    target = reader.GetOutput()
    if not target.GetNumberOfPoints():
        raise ValueError(f"No rear mesh in {path}")
    # Reflect to top-origin layout Y. Restore outward winding for signed gaps.
    vertices = vtk_to_numpy(target.GetPoints().GetData())
    vertices[:, 1] = 93.0 - vertices[:, 1]
    reverse = vtk.vtkReverseSense()
    reverse.SetInputData(target)
    reverse.ReverseCellsOn()
    reverse.ReverseNormalsOn()
    reverse.Update()
    mesh = vtk.vtkImplicitPolyDataDistance()
    mesh.SetInput(reverse.GetOutput())
    return mesh


def check(mesh, points, labels, dx, dy):
    placed = points + (dx, dy, 0)
    values = vtk.vtkDoubleArray()
    mesh.EvaluateFunction(numpy_to_vtk(np.ascontiguousarray(placed), deep=True), values)
    gaps = vtk_to_numpy(values).ravel()
    if not np.isfinite(gaps).all():
        raise ValueError("Non-finite gap")
    intruding = np.count_nonzero(gaps < -CONTACT)
    print(f"Offset {dx:+.2f},{dy:+.2f} mm, {len(points)} vertices, {intruding} intruding")
    for label in np.unique(labels):
        indices = np.flatnonzero(labels == label)
        i = indices[gaps[indices].argmin()]
        if label in NAMES or gaps[i] < 0.15:
            print(f"  {NAMES.get(label, label)} {gaps[i]:+.5f} mm at {placed[i].round(5)}")
    return intruding == 0


def screen(module, rear):
    with np.load(module, allow_pickle=False) as data:
        xyz, labels = data["xyz"].astype(float), data["labels"]
    # Seat the PCB at the nominal design datums for the support test.
    shift = np.array([2.0, 2.50, -7.50]) - xyz[labels == 0].min(axis=0)
    if np.max(abs(shift)) >= 0.02 or len(xyz) != 337253:
        raise ValueError("Check display revision and placement datums")
    print("PCB datum adjustment", shift)
    xyz += shift
    mesh = tray(rear)
    ok = check(mesh, xyz, labels, 0, 0)
    x, y, z = xyz.T
    edges = ((x < 10) | (x > 79) | (y < 8) | (y > 45) | (z < -10.95)) & (z < -5)
    for dx, dy in [(-0.1, 0), (0.1, 0), (0, -0.1), (0, 0.1)]:
        ok &= check(mesh, xyz[edges], labels[edges], dx, dy)
    ports = np.isin(labels, (1930, 1968, 2076))
    for dy in (-0.30, 0.30):
        ok &= check(mesh, xyz[ports], labels[ports], -0.1, dy)
    print("PASS" if ok else "INTERFERENCE")
    return ok


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--module", type=Path, required=True)
    parser.add_argument("--rear", type=Path, required=True)
    args = parser.parse_args()
    sys.exit(0 if screen(args.module, args.rear) else 1)
