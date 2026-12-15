import * as THREE from 'three';

export class TacticalOverlayManager {
  private rangeRing: THREE.Mesh;
  private upgradeRing: THREE.Mesh;
  private synergyGroup: THREE.Group;
  private synergyLines: THREE.Line[] = [];
  private visible = true;

  constructor(scene: THREE.Scene) {
    const ringGeo = new THREE.RingGeometry(0.96, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);

    this.rangeRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xc8a45c,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    this.rangeRing.position.y = 0.04;
    this.rangeRing.visible = false;
    scene.add(this.rangeRing);

    this.upgradeRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    this.upgradeRing.position.y = 0.04;
    this.upgradeRing.visible = false;
    scene.add(this.upgradeRing);

    this.synergyGroup = new THREE.Group();
    scene.add(this.synergyGroup);
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    if (!v) {
      this.rangeRing.visible = false;
      this.upgradeRing.visible = false;
      this.clearSynergyArcs();
    }
  }

  public showRange(x: number, z: number, radius: number, upgradeRadius?: number): void {
    if (!this.visible) return;
    this.rangeRing.position.set(x, 0.04, z);
    this.rangeRing.scale.set(radius, 1, radius);
    this.rangeRing.visible = true;

    if (upgradeRadius && upgradeRadius > radius) {
      this.upgradeRing.position.set(x, 0.04, z);
      this.upgradeRing.scale.set(upgradeRadius, 1, upgradeRadius);
      this.upgradeRing.visible = true;
    } else {
      this.upgradeRing.visible = false;
    }
  }

  public hideRange(): void {
    this.rangeRing.visible = false;
    this.upgradeRing.visible = false;
  }

  public showSynergyArcs(from: THREE.Vector3, targets: THREE.Vector3[], colorHex = 0x93c5fd): void {
    this.clearSynergyArcs();
    if (!this.visible) return;
    const mat = new THREE.LineDashedMaterial({
      color: colorHex,
      dashSize: 0.35,
      gapSize: 0.2,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    for (let i = 0; i < targets.length; i++) {
      const to = targets[i];
      const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
      mid.y += 1.4;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(from.x, 0.8, from.z),
        mid,
        new THREE.Vector3(to.x, 0.8, to.z),
      );
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(16));
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      this.synergyGroup.add(line);
      this.synergyLines.push(line);
    }
  }

  public clearSynergyArcs(): void {
    while (this.synergyLines.length > 0) {
      const line = this.synergyLines.pop()!;
      this.synergyGroup.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
  }

  public dispose(): void {
    this.clearSynergyArcs();
    this.rangeRing.parent?.remove(this.rangeRing);
    this.upgradeRing.parent?.remove(this.upgradeRing);
    this.synergyGroup.parent?.remove(this.synergyGroup);
    this.rangeRing.geometry.dispose();
    (this.rangeRing.material as THREE.Material).dispose();
    (this.upgradeRing.material as THREE.Material).dispose();
  }
}
