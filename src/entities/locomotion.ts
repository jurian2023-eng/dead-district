/**
 * Leg pose for twin-stick movement: the upper body faces the aim direction while the legs
 * follow the movement direction. Returns the hip yaw (relative to the body) and the stride
 * direction (+1 walking forward, -1 back-pedalling). Pure function – unit tested.
 */
export function legPose(vx: number, vz: number, yaw: number): { hipYaw: number; stride: 1 | -1 } {
  const sp = Math.hypot(vx, vz);
  if (sp < 0.05) return { hipYaw: 0, stride: 1 };
  // body frame: forward = (sin yaw, cos yaw), right = (cos yaw, -sin yaw)
  const fwd = (vx * Math.sin(yaw) + vz * Math.cos(yaw)) / sp;
  const side = (vx * Math.cos(yaw) - vz * Math.sin(yaw)) / sp;
  const a = Math.atan2(side, fwd); // 0 = forward, ±PI = backward
  const MAX = 1.1; // ~63°: beyond that the legs back-pedal instead of twisting further
  if (Math.abs(a) <= Math.PI / 2 + 0.01) return { hipYaw: clampHip(a * 0.75, MAX), stride: 1 };
  const back = a - Math.sign(a) * Math.PI; // angle relative to straight backwards
  return { hipYaw: clampHip(back * 0.75, MAX), stride: -1 };
}

function clampHip(v: number, m: number): number {
  return v < -m ? -m : v > m ? m : v;
}
