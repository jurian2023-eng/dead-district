import * as THREE from 'three';
import type { QualityProfile } from './Quality';

/**
 * WebGL renderer wrapper: sizing (incl. visualViewport / safe areas), pixel-ratio policy,
 * tone mapping, shadows, and WebGL context loss / restore handling.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  width = 1;
  height = 1;
  contextLost = false;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onResize?: (w: number, h: number) => void;
  private scale = 1;

  constructor(container: HTMLElement, private quality: QualityProfile) {
    this.gl = new THREE.WebGLRenderer({
      antialias: quality.antialias,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    this.canvas = this.gl.domElement;
    this.canvas.id = 'game-canvas';
    container.appendChild(this.canvas);
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.25;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.applyQuality(quality);

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allow restoration
      this.contextLost = true;
      this.onContextLost?.();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.onContextRestored?.();
    });
    const resize = () => this.resize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
    this.resize();
  }

  applyQuality(q: QualityProfile): void {
    this.quality = q;
    this.gl.shadowMap.enabled = q.shadows;
    this.updatePixelRatio();
  }

  setRenderScale(s: number): void {
    this.scale = s;
    this.updatePixelRatio();
  }

  get pixelRatio(): number {
    return this.gl.getPixelRatio();
  }

  private updatePixelRatio(): void {
    const pr = Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap) * this.scale;
    this.gl.setPixelRatio(Math.max(0.5, pr));
    this.gl.setSize(this.width, this.height, false);
  }

  resize(): void {
    const vv = window.visualViewport;
    this.width = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    this.height = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
    this.gl.setSize(this.width, this.height, false);
    this.canvas.style.width = this.width + 'px';
    this.canvas.style.height = this.height + 'px';
    this.onResize?.(this.width, this.height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.contextLost) return;
    this.gl.render(scene, camera);
  }
}
