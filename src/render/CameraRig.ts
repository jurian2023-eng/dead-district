import * as THREE from 'three';
import { CAMERA } from '../config';
import { dampFactor } from '../core/math';

/**
 * Elevated 3/4 "isometric-style" perspective camera that follows a target with
 * critically damped smoothing, aim look-ahead and trauma-based screen shake.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly focus = new THREE.Vector3();
  private trauma = 0;
  private time = 0;
  private frustum = new THREE.Frustum();
  private projView = new THREE.Matrix4();
  private ray = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ndc = new THREE.Vector2();
  private hit = new THREE.Vector3();
  private tmpSphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
  /** <1 moves the camera closer (bigger characters) on small screens. */
  zoom = 1;
  height: number = CAMERA.height;
  distance: number = CAMERA.distance;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, aspect, 1, 160);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // portrait / narrow screens: widen vertical FOV so the playfield width stays readable
    this.camera.fov = aspect < 1.3 ? CAMERA.fov * 1.25 : CAMERA.fov;
    this.camera.updateProjectionMatrix();
  }

  /** Small screens (phones) get a closer camera so characters stay readable. */
  setViewport(w: number, h: number): void {
    this.zoom = smallScreenZoom(w, h);
  }

  snapTo(x: number, z: number): void {
    this.focus.set(x, 0, z);
    this.apply(0);
  }

  addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number, x: number, z: number, aimX: number, aimZ: number): void {
    this.time += dt;
    const tx = x + aimX * CAMERA.lookAhead, tz = z + aimZ * CAMERA.lookAhead;
    const k = dampFactor(CAMERA.followLambda, dt);
    this.focus.x += (tx - this.focus.x) * k;
    this.focus.z += (tz - this.focus.z) * k;
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    this.apply(dt);
  }

  private apply(_dt: number): void {
    const s = this.trauma * this.trauma * 0.45;
    const sx = s ? Math.sin(this.time * 61) * s : 0, sz = s ? Math.cos(this.time * 47) * s : 0;
    this.camera.position.set(this.focus.x + sx, this.height * this.zoom, this.focus.z + this.distance * this.zoom + sz);
    this.camera.lookAt(this.focus.x + sx * 0.5, 0, this.focus.z + sz * 0.5);
    this.camera.updateMatrixWorld();
    this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
  }

  /** True if a ground point (with small radius) is inside the view frustum. */
  isVisible(x: number, z: number): boolean {
    this.tmpSphere.center.set(x, 0.9, z);
    return this.frustum.intersectsSphere(this.tmpSphere);
  }

  /** Screen pixel -> ground plane (y = h). Returns null if the ray misses. */
  screenToGround(px: number, py: number, w: number, h: number, y = 0): THREE.Vector3 | null {
    this.ndc.set((px / w) * 2 - 1, -(py / h) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.ground.constant = -y;
    return this.ray.ray.intersectPlane(this.ground, this.hit);
  }

  /** World point → CSS pixel position (used by tests to aim at moving targets with the real mouse). */
  worldToScreen(x: number, y: number, z: number, w: number, h: number): { x: number; y: number } {
    const v = this.proj.set(x, y, z).project(this.camera);
    return { x: (v.x + 1) * 0.5 * w, y: (1 - v.y) * 0.5 * h };
  }
  private proj = new THREE.Vector3();
}

/** Camera distance factor by CSS viewport size: 1 on desktop/tablet, down to 0.84 on small phones. */
export function smallScreenZoom(w: number, h: number): number {
  const m = Math.min(w, h);
  if (m >= 600) return 1;
  if (m <= 340) return 0.84;
  return 0.84 + ((m - 340) / 260) * 0.16;
}
