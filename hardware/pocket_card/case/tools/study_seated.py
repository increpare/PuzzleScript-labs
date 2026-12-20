"""Re-fit the controller in a paired Pocket-wrap study, leaving the exterior alone.

Run each stage in a fresh case Python process. The previous revision is read
only. Keep disconnected engineering studies out of the production directories.
"""
import argparse
from pathlib import Path
import shutil
import sys

CASE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(CASE), str(CASE/'tools')]

from tools import fit_controller as seat
from tools import study_grip_wrap as wrap
from tools import study_pack_depth as depth
from tools import study_pack_height as fit
from tools import study_compact_pack as compact


INHERITED = ('pcb_placed.step', 'fasteners_placed.step', 'rear.step', 'rear.stl',
             'power.step', 'power.stl', 'mute.step', 'mute.stl')


def prepare(source, out):
    if not source or source == out or source in out.parents or out in source.parents:
        raise ValueError('Provide a separate Pocket-wrap CAD reference')
    for name in INHERITED:
        shutil.copyfile(source/name, out/name)
    seat.limits()
    front = fit.step(source/'front.step')
    revised = seat.seat(front)
    wrap.publish(revised, out, 'front')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=('prepare', 'assemble', 'inspect', 'coupon'))
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--wrap', type=Path)
    parser.add_argument('--module', type=Path)
    args = parser.parse_args()
    out = args.out.resolve()
    if out.is_relative_to(CASE/'out') or out == CASE:
        parser.error('Use a separate study folder')
    out.mkdir(exist_ok=True, parents=True)
    depth.configure()
    if args.stage == 'prepare':
        prepare(args.wrap.resolve() if args.wrap else None, out)
    elif args.stage == 'coupon':
        seat.coupon(out.parent/'Board-coupon')
    elif args.stage == 'assemble':
        if not args.module:
            parser.error('Supply the matching module NPZ')
        compact.verify_assembly(out, out, out/'front.step', args.module,
                                fit.step(out/'rear.step'), seated=True)
    else:
        if not args.module:
            parser.error('Supply the matching module NPZ')
        seat.inspect(out, args.module)


if __name__ == '__main__':
    main()
