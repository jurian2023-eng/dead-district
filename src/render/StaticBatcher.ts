import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyOcclusionFade, occlusionDepthMaterial } from './Occlusion';

/** Occluder id of a mesh: nearest `userData.occluderId` up the parent chain (0 = none). */
function occluderIdOf(o: THREE.Object3D | null): number {
  for (; o; o = o.parent) if (typeof o.userData.occluderId === 'number') return o.userData.occluderId;
  return 0;
}

/**
 * Merges static meshes into one mesh per (spatial chunk, material, shadow flags).
 * Hundreds of small world pieces become a few dozen draw calls while chunking keeps
 * frustum culling effective. Mobile GPUs/drivers are very sensitive to draw-call count.
 * chunkSize = Infinity merges everything per material (fewest draw calls).
 * Every merged vertex carries `aOcc` (its building's occluder id, 0 otherwise) so single
 * buildings can still be faded out inside a batch (see Occlusion.ts).
 */
export function batchStatic(root: THREE.Object3D, chunkSize = 40): THREE.Group {
  root.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; recv: boolean; occ: boolean }>();
  const box = new THREE.Box3();
  const center = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const mat = mesh.material as THREE.Material;
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aOcc'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    const occId = occluderIdOf(mesh);
    g.setAttribute('aOcc', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(occId), 1));
    g.clearGroups();
    box.setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute).getCenter(center);
    const ck = Number.isFinite(chunkSize) ? `${Math.floor(center.x / chunkSize)},${Math.floor(center.z / chunkSize)}` : '0';
    const key = `${ck}|${mat.uuid}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat, geos: [], cast: mesh.castShadow, recv: mesh.receiveShadow, occ: false }));
    b.geos.push(g);
    if (occId > 0) b.occ = true;
    g = null!;
  });
  const out = new THREE.Group();
  out.name = 'static-batched';
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast;
    m.receiveShadow = b.recv;
    m.matrixAutoUpdate = false;
    if (b.occ) {
      applyOcclusionFade(b.mat);
      if (b.cast) m.customDepthMaterial = occlusionDepthMaterial();
    }
    out.add(m);
  }
  return out;
}
