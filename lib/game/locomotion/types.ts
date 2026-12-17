import * as THREE from 'three';

export type BoneName =
  | 'root'
  | 'pelvis'
  | 'spine'
  | 'chest'
  | 'head'
  | 'hipL'
  | 'kneeL'
  | 'footL'
  | 'hipR'
  | 'kneeR'
  | 'footR'
  | 'shoulderL'
  | 'elbowL'
  | 'handL'
  | 'shoulderR'
  | 'elbowR'
  | 'handR';

export interface IntruderRig {
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bones: Record<BoneName, THREE.Bone>;
  legLength: number;
  upperLegLen: number;
  lowerLegLen: number;
  archetype: string;
  disposeInstance: () => void;
}

export interface LocomotionState {
  phase: number;
  speed: number;
  heading: number;
  angularVel: number;
  slopePitch: number;
  hitImpulse: THREE.Vector3;
  hitTimer: number;
  attackTimer: number;
  slowFactor: number;
  isDying: boolean;
  deathProgress: number;
  lodTier: 0 | 1 | 2;
}

export interface GaitProfile {
  strideLength: number;
  stepHeight: number;
  hipSway: number;
  torsoBounce: number;
  forwardLean: number;
  stanceWidth: number;
  armSwing: number;
  spineTwist: number;
  stompSharpness: number;
}
