import { CollisionWorld } from './CollisionWorld';
import { CAR_SIZE, PROP_FOOTPRINT, type WorldLayout } from './WorldLayout';

/** Builds the static collision world from layout data (no rendering dependency). */
export function buildCollision(layout: WorldLayout): CollisionWorld {
  const cw = new CollisionWorld(layout.bounds);
  for (const b of layout.buildings) cw.addBox(b.x, b.z, b.w, b.d, 0, true, 'building');
  for (const c of layout.cars) {
    const s = CAR_SIZE[c.kind];
    cw.addBox(c.x, c.z, s.w, s.d, c.yaw, true, 'car');
  }
  for (const l of layout.lamps) cw.addCircle(l.x, l.z, 0.16, false, 'lamp');
  for (const p of layout.props) {
    const f = PROP_FOOTPRINT[p.kind];
    if (!f.solid) continue;
    if (f.circle) cw.addCircle(p.x, p.z, f.w / 2, f.bullets, p.kind);
    else cw.addBox(p.x, p.z, f.w, f.d, p.yaw, f.bullets, p.kind);
  }
  return cw;
}
