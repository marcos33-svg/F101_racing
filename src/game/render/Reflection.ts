import * as THREE from 'three';

/**
 * Renders the scene mirrored in the road under the car. The road bends and climbs, so the mirror
 * is only exact nearby, which is where a wet road shows a clear image. Further out it is blurred.
 */
export class Reflection {
  readonly target: THREE.WebGLRenderTarget;
  /** World position to reflection texture coordinates. */
  readonly matrix = new THREE.Matrix4();
  private cam = new THREE.PerspectiveCamera();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();
  private rot = new THREE.Matrix4();
  private view = new THREE.Vector3();
  private look = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private aim = new THREE.Vector3();

  constructor() {
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true,
    });
  }

  setSize(w: number, h: number) {
    this.target.setSize(Math.max(16, Math.floor(w)), Math.max(16, Math.floor(h)));
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, main: THREE.PerspectiveCamera, point: THREE.Vector3, normal: THREE.Vector3) {
    this.camPos.setFromMatrixPosition(main.matrixWorld);
    this.view.subVectors(point, this.camPos);
    if (this.view.dot(normal) > 0) return;
    this.view.reflect(normal).negate().add(point);
    this.rot.extractRotation(main.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.rot).add(this.camPos);
    this.aim.subVectors(point, this.look).reflect(normal).negate().add(point);

    const c = this.cam;
    c.position.copy(this.view);
    c.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(normal);
    c.lookAt(this.aim);
    c.near = main.near;
    c.far = main.far;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(main.projectionMatrix);

    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.matrix.multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);

    /* Clip everything under the road (oblique near plane, after Eric Lengyel). */
    this.plane.setFromNormalAndCoplanarPoint(normal, point).applyMatrix4(c.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = c.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + p[8]) / p[0], (Math.sign(this.clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    p[2] = this.clip.x;
    p[6] = this.clip.y;
    p[10] = this.clip.z + 1 - 0.003;
    p[14] = this.clip.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const old = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, c);
    r.setRenderTarget(old);
  }
}
