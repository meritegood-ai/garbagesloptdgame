import * as THREE from 'three';
import { EnemyArchetype } from '../types';
import { BoneName, GaitProfile, IntruderRig, LocomotionState } from './types';

/**
 * Archetype-specific procedural gait profiles calibrated to `ENEMY_CONFIGS`
 * speeds and visual scales in `lib/game/configs.ts`.
 */
export const GAIT_PROFILES: Record<EnemyArchetype, GaitProfile> = {
  [EnemyArchetype.GoblinSkirmisher]: {
    strideLength: 1.15,
    stepHeight: 0.14,
    hipSway: 0.045,
    torsoBounce: 0.065,
    forwardLean: 0.3,
    stanceWidth: 0.24,
    armSwing: 0.72,
    spineTwist: 0.16,
    stompSharpness: 1.1,
  },
  [EnemyArchetype.IroncladOrc]: {
    strideLength: 1.45,
    stepHeight: 0.16,
    hipSway: 0.055,
    torsoBounce: 0.05,
    forwardLean: 0.14,
    stanceWidth: 0.32,
    armSwing: 0.52,
    spineTwist: 0.11,
    stompSharpness: 1.45,
  },
  [EnemyArchetype.WraithWardedCultist]: {
    strideLength: 1.55,
    stepHeight: 0.1,
    hipSway: 0.025,
    torsoBounce: 0.024,
    forwardLean: 0.09,
    stanceWidth: 0.2,
    armSwing: 0.32,
    spineTwist: 0.08,
    stompSharpness: 0.75,
  },
  [EnemyArchetype.FellWyvern]: {
    strideLength: 1.85,
    stepHeight: 0.22,
    hipSway: 0.03,
    torsoBounce: 0.11,
    forwardLean: 0.22,
    stanceWidth: 0.34,
    armSwing: 0.78,
    spineTwist: 0.06,
    stompSharpness: 0.9,
  },
  [EnemyArchetype.BroodSpider]: {
    strideLength: 1.1,
    stepHeight: 0.11,
    hipSway: 0.04,
    torsoBounce: 0.028,
    forwardLean: 0.18,
    stanceWidth: 0.44,
    armSwing: 0.48,
    spineTwist: 0.09,
    stompSharpness: 1.25,
  },
  [EnemyArchetype.Broodling]: {
    strideLength: 0.82,
    stepHeight: 0.08,
    hipSway: 0.03,
    torsoBounce: 0.022,
    forwardLean: 0.22,
    stanceWidth: 0.34,
    armSwing: 0.56,
    spineTwist: 0.1,
    stompSharpness: 1.3,
  },
  [EnemyArchetype.DarkShaman]: {
    strideLength: 1.45,
    stepHeight: 0.12,
    hipSway: 0.04,
    torsoBounce: 0.032,
    forwardLean: 0.1,
    stanceWidth: 0.24,
    armSwing: 0.42,
    spineTwist: 0.095,
    stompSharpness: 0.95,
  },
  [EnemyArchetype.ArmoredSiegeTroll]: {
    strideLength: 2.15,
    stepHeight: 0.24,
    hipSway: 0.11,
    torsoBounce: 0.095,
    forwardLean: 0.2,
    stanceWidth: 0.52,
    armSwing: 0.58,
    spineTwist: 0.14,
    stompSharpness: 1.75,
  },
};

const DEFAULT_PROFILE: GaitProfile = GAIT_PROFILES[EnemyArchetype.IroncladOrc];

export function getGaitProfile(archetype: string): GaitProfile {
  return (GAIT_PROFILES as Record<string, GaitProfile>)[archetype] ?? DEFAULT_PROFILE;
}

const TWO_PI = Math.PI * 2;

// Pre-allocated module-level scratch math objects (zero per-frame heap allocations)
const _downAxis = new THREE.Vector3(0, -1, 0);
const _axisX = new THREE.Vector3(1, 0, 0);

const _hipPosRoot = new THREE.Vector3();
const _footTargetRoot = new THREE.Vector3();
const _targetInPelvis = new THREE.Vector3();
const _dirVec = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _xAxis = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();

const _qPelvisInv = new THREE.Quaternion();
const _qBase = new THREE.Quaternion();
const _qLocal = new THREE.Quaternion();
const _qLegAccumInv = new THREE.Quaternion();
const _qDesiredFoot = new THREE.Quaternion();

const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const _matBasis = new THREE.Matrix4();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function setEulerYXZ(q: THREE.Quaternion, pitchX: number, yawY: number, rollZ: number): void {
  _eulerTmp.set(pitchX, yawY, rollZ, 'YXZ');
  q.setFromEuler(_eulerTmp);
}

/**
 * Reads and caches the rest-pose position of a bone as primitive numbers on `userData`
 * so repeated gait updates never drift or allocate.
 */
function cacheRestPos(bone: THREE.Bone): void {
  if (typeof bone.userData._restY !== 'number') {
    bone.userData._restX = bone.position.x;
    bone.userData._restY = bone.position.y;
    bone.userData._restZ = bone.position.z;
  }
}

function getRestPosX(bone: THREE.Bone): number {
  cacheRestPos(bone);
  return bone.userData._restX as number;
}

function getRestPosY(bone: THREE.Bone): number {
  cacheRestPos(bone);
  return bone.userData._restY as number;
}

function getRestPosZ(bone: THREE.Bone): number {
  cacheRestPos(bone);
  return bone.userData._restZ as number;
}

/**
 * Analytical 2-bone leg IK solver using the Law of Cosines with pole-vector basis
 * alignment and safe clamping so degenerate or extreme targets never produce NaN.
 */
function solveTwoBoneLegIK(
  pelvis: THREE.Bone,
  hip: THREE.Bone,
  knee: THREE.Bone,
  foot: THREE.Bone,
  upperLen: number,
  lowerLen: number,
  footTargetRootX: number,
  footTargetRootY: number,
  footTargetRootZ: number,
  anklePitchRoot: number,
): void {
  // Compute hip pivot in root space: pelvis.position + pelvis.quaternion * hip.position
  _hipPosRoot.copy(hip.position).applyQuaternion(pelvis.quaternion).add(pelvis.position);
  _footTargetRoot.set(footTargetRootX, footTargetRootY, footTargetRootZ);

  // Transform hip-to-foot vector into pelvis-local space (hip's parent space)
  _qPelvisInv.copy(pelvis.quaternion).invert();
  _targetInPelvis.subVectors(_footTargetRoot, _hipPosRoot).applyQuaternion(_qPelvisInv);

  const l1 = Math.max(0.05, upperLen);
  const l2 = Math.max(0.05, lowerLen);
  const minReach = Math.abs(l1 - l2) + 0.015;
  const maxReach = (l1 + l2) * 0.994;

  const rawDist = _targetInPelvis.length();
  if (rawDist < 1e-5) {
    _dirVec.copy(_downAxis);
  } else {
    _dirVec.copy(_targetInPelvis).divideScalar(rawDist);
  }
  const d = clamp(rawDist, minReach, maxReach);

  // Law of Cosines for thigh elevation (alpha) and knee interior angle
  const cosAlpha = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);
  const cosKnee = clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
  const kneeBend = Math.PI - Math.acos(cosKnee);

  // Build orthonormal basis where -Y aligns with hip->foot and +X is the forward-knee hinge axis
  _poleVec.set(0, 0, 1);
  _xAxis.crossVectors(_poleVec, _dirVec);
  if (_xAxis.lengthSq() < 1e-6) {
    _xAxis.set(1, 0, 0);
  } else {
    _xAxis.normalize();
  }
  _yAxis.copy(_dirVec).negate();
  _zAxis.crossVectors(_xAxis, _yAxis).normalize();
  _matBasis.makeBasis(_xAxis, _yAxis, _zAxis);
  _qBase.setFromRotationMatrix(_matBasis);

  // Thigh rotates forward toward +Z (-X in local basis) by alpha; knee bends backward (+X)
  _qLocal.setFromAxisAngle(_axisX, -alpha);
  hip.quaternion.copy(_qBase).multiply(_qLocal);
  knee.quaternion.setFromAxisAngle(_axisX, kneeBend);

  // Compensate accumulated hip+knee rotation so ankle achieves desired root-space pitch
  _qLegAccumInv
    .copy(pelvis.quaternion)
    .multiply(hip.quaternion)
    .multiply(knee.quaternion)
    .invert();
  _qDesiredFoot.setFromAxisAngle(_axisX, anklePitchRoot);
  foot.quaternion.copy(_qLegAccumInv).multiply(_qDesiredFoot);
}

/**
 * Computes heel-strike dorsiflexion and toe-off plantarflexion pitch in root space.
 */
function computeAnklePitch(legPhase: number, locoWeight: number, slopePitch: number): number {
  const s = Math.sin(legPhase);
  const c = Math.cos(legPhase);
  // Heel-strike just before/at foot plant (s > 0.25, c > -0.35): toes lift up (-X)
  const heelStrike = smoothstep(0.25, 0.95, s) * smoothstep(-0.35, 0.25, c);
  // Toe-off push behind body (s < -0.25, c > -0.45): toes point down (+X)
  const toeOff = smoothstep(0.25, 0.95, -s) * smoothstep(-0.45, 0.2, c);
  const rawPitch = (-0.3 * heelStrike + 0.38 * toeOff) * locoWeight;
  return rawPitch - slopePitch * 0.35;
}

/**
 * Aerial wing-flap & trailing-talon solver for `FellWyvern`.
 */
function updateWyvernLocomotion(
  rig: IntruderRig,
  state: LocomotionState,
  profile: GaitProfile,
  locoWeight: number,
  idleWeight: number,
  effectiveSpeed: number,
): void {
  const {
    pelvis,
    spine,
    chest,
    head,
    hipL,
    kneeL,
    footL,
    hipR,
    kneeR,
    footR,
    shoulderL,
    elbowL,
    handL,
    shoulderR,
    elbowR,
    handR,
  } = rig.bones;

  const basePelvisX = getRestPosX(pelvis);
  const basePelvisY = getRestPosY(pelvis);
  const basePelvisZ = getRestPosZ(pelvis);

  const p = state.phase;
  const s1 = Math.sin(p);
  const c1 = Math.cos(p);
  const s2 = Math.sin(p * 2);

  const flapAmp = (0.58 * locoWeight + 0.26 * idleWeight) * clamp(effectiveSpeed / 2.6 + 0.35, 0.55, 1.25);
  const flap = (s1 + 0.22 * s2) * flapAmp;
  const bobY = (-c1 * profile.torsoBounce - 0.025 * Math.cos(p * 2)) * (0.45 + 0.55 * locoWeight);

  pelvis.position.set(basePelvisX, basePelvisY + bobY, basePelvisZ);
  setEulerYXZ(pelvis.quaternion, Math.sin(p - 0.25) * 0.09, s1 * 0.04 * locoWeight, 0);

  setEulerYXZ(spine.quaternion, profile.forwardLean * 0.35, 0, 0);
  setEulerYXZ(chest.quaternion, profile.forwardLean * 0.45 - s1 * 0.06, 0, 0);
  setEulerYXZ(head.quaternion, -profile.forwardLean * 0.65 - Math.sin(p - 0.25) * 0.08, 0, 0);

  const wingLag = Math.sin(p - 0.42) * flapAmp * 0.42;
  setEulerYXZ(shoulderL.quaternion, 0.08 * c1, 0, flap);
  setEulerYXZ(shoulderR.quaternion, 0.08 * c1, 0, -flap);

  if (state.lodTier === 0) {
    setEulerYXZ(elbowL.quaternion, -0.08, 0, wingLag);
    setEulerYXZ(elbowR.quaternion, -0.08, 0, -wingLag);
    setEulerYXZ(handL.quaternion, 0, 0, wingLag * 0.65);
    setEulerYXZ(handR.quaternion, 0, 0, -wingLag * 0.65);
  } else {
    elbowL.quaternion.identity();
    elbowR.quaternion.identity();
    handL.quaternion.identity();
    handR.quaternion.identity();
  }

  const talonSway = Math.sin(p - 0.35) * 0.12 * (0.4 + 0.6 * locoWeight);
  setEulerYXZ(hipL.quaternion, talonSway, 0, 0.04);
  setEulerYXZ(hipR.quaternion, talonSway, 0, -0.04);
  setEulerYXZ(kneeL.quaternion, 0.12 * c1, 0, 0);
  setEulerYXZ(kneeR.quaternion, 0.12 * c1, 0, 0);
  footL.quaternion.identity();
  footR.quaternion.identity();
}

/**
 * Alternating diagonal arachnid scuttle for `BroodSpider` and `Broodling` whose
 * rig limbs extend laterally in bind pose (`shoulder` = front pair, `hip` = rear pair).
 */
function updateArachnidLocomotion(
  rig: IntruderRig,
  state: LocomotionState,
  profile: GaitProfile,
  locoWeight: number,
  idleWeight: number,
): void {
  const {
    pelvis,
    spine,
    chest,
    head,
    hipL,
    kneeL,
    footL,
    hipR,
    kneeR,
    footR,
    shoulderL,
    elbowL,
    handL,
    shoulderR,
    elbowR,
    handR,
  } = rig.bones;

  const basePelvisX = getRestPosX(pelvis);
  const basePelvisY = getRestPosY(pelvis);
  const basePelvisZ = getRestPosZ(pelvis);

  const p = state.phase;
  const s1 = Math.sin(p);
  const c1 = Math.cos(p);
  const s2 = Math.sin(p * 2);
  const c2 = Math.cos(p * 2);

  const bobY = -0.5 * (1 - c2) * profile.torsoBounce * locoWeight + Math.sin(p) * 0.005 * idleWeight;
  const hipSwayX = -c1 * profile.hipSway * 0.75 * locoWeight;
  const pelvisYaw = -s1 * profile.spineTwist * 0.75 * locoWeight;
  const pelvisRoll = c1 * profile.hipSway * 1.1 * locoWeight;

  pelvis.position.set(basePelvisX + hipSwayX, basePelvisY + bobY, basePelvisZ);

  if (state.lodTier === 2) {
    setEulerYXZ(pelvis.quaternion, s2 * 0.04 * locoWeight, pelvisYaw * 0.5, 0);
    spine.quaternion.identity();
    chest.quaternion.identity();
    head.quaternion.identity();

    const sweep = s1 * 0.28 * locoWeight;
    setEulerYXZ(shoulderL.quaternion, 0, -sweep, 0);
    setEulerYXZ(hipR.quaternion, 0, sweep, 0);
    setEulerYXZ(shoulderR.quaternion, 0, -sweep, 0);
    setEulerYXZ(hipL.quaternion, 0, sweep, 0);
    elbowL.quaternion.identity();
    elbowR.quaternion.identity();
    handL.quaternion.identity();
    handR.quaternion.identity();
    kneeL.quaternion.identity();
    kneeR.quaternion.identity();
    footL.quaternion.identity();
    footR.quaternion.identity();
    return;
  }

  setEulerYXZ(pelvis.quaternion, s2 * 0.05 * locoWeight, pelvisYaw, pelvisRoll);
  const counterYaw = s1 * profile.spineTwist * locoWeight;
  setEulerYXZ(spine.quaternion, -0.02 * Math.sin(p) * idleWeight, counterYaw * 0.55, -pelvisRoll * 0.35);
  setEulerYXZ(chest.quaternion, profile.forwardLean * 0.25 * locoWeight, counterYaw * 0.75, -pelvisRoll * 0.35);
  setEulerYXZ(head.quaternion, -s2 * 0.04 * locoWeight, -(pelvisYaw + counterYaw * 1.3) * 0.75, -pelvisRoll * 0.25);

  // Diagonal pairs: (Front-Left + Rear-Right) vs (Front-Right + Rear-Left)
  const liftExp = clamp(1.1 - 0.3 * profile.stompSharpness, 0.45, 1.3);
  const sweepAmp = clamp(profile.armSwing * 0.55, 0.18, 0.36) * locoWeight;
  const liftAmp = clamp(profile.stepHeight * 2.2, 0.1, 0.28) * locoWeight;

  const sweepA = s1 * sweepAmp;
  const sweepB = -s1 * sweepAmp;
  const liftA = Math.pow(Math.max(0, c1), liftExp) * liftAmp;
  const liftB = Math.pow(Math.max(0, -c1), liftExp) * liftAmp;

  // On +X (Left): +Z rotation lifts upward; on -X (Right): -Z rotation lifts upward
  setEulerYXZ(shoulderL.quaternion, 0, -sweepA, liftA);
  setEulerYXZ(hipR.quaternion, 0, sweepA, -liftA);
  setEulerYXZ(shoulderR.quaternion, 0, sweepB, -liftB);
  setEulerYXZ(hipL.quaternion, 0, -sweepB, liftB);

  if (state.lodTier === 0) {
    setEulerYXZ(elbowL.quaternion, 0, 0, -liftA * 0.75);
    setEulerYXZ(kneeR.quaternion, 0, 0, liftA * 0.75);
    setEulerYXZ(elbowR.quaternion, 0, 0, liftB * 0.75);
    setEulerYXZ(kneeL.quaternion, 0, 0, -liftB * 0.75);
    setEulerYXZ(handL.quaternion, 0, 0, liftA * 0.35);
    setEulerYXZ(footR.quaternion, 0, 0, -liftA * 0.35);
    setEulerYXZ(handR.quaternion, 0, 0, -liftB * 0.35);
    setEulerYXZ(footL.quaternion, 0, 0, liftB * 0.35);
  } else {
    elbowL.quaternion.identity();
    elbowR.quaternion.identity();
    kneeL.quaternion.identity();
    kneeR.quaternion.identity();
    handL.quaternion.identity();
    handR.quaternion.identity();
    footL.quaternion.identity();
    footR.quaternion.identity();
  }
}

/**
 * Updates skeletal bone transforms procedurally for a single enemy rig with zero
 * per-frame heap allocations across all 3 LOD tiers.
 */
export function updateProceduralGait(rig: IntruderRig, state: LocomotionState, dt: number): void {
  const stepDt = clamp(dt, 0, 0.1);
  const profile = getGaitProfile(rig.archetype);
  const slow = clamp(state.slowFactor, 0.05, 2.0);
  const effectiveSpeed = Math.max(0, state.speed * slow);

  // Anti-foot-sliding phase integration; freezes gait progression while dying
  if (!state.isDying) {
    if (state.speed < 0.05) {
      state.phase = (state.phase + stepDt * 2.0) % TWO_PI;
    } else {
      const phaseDelta =
        ((effectiveSpeed * stepDt) / Math.max(0.25, profile.strideLength)) * TWO_PI;
      state.phase = (state.phase + phaseDelta) % TWO_PI;
    }
  }

  const deathFade = state.isDying ? 1 - smoothstep(0, 0.35, state.deathProgress) : 1;
  const rawLocoWeight = state.speed < 0.05 ? 0 : smoothstep(0.05, 0.35, effectiveSpeed);
  const locoWeight = rawLocoWeight * deathFade;
  const idleWeight = (1 - rawLocoWeight) * deathFade;

  const bones: Record<BoneName, THREE.Bone> = rig.bones;
  const {
    pelvis,
    spine,
    chest,
    head,
    hipL,
    kneeL,
    footL,
    hipR,
    kneeR,
    footR,
    shoulderL,
    elbowL,
    handL,
    shoulderR,
    elbowR,
    handR,
  } = bones;

  const basePelvisX = getRestPosX(pelvis);
  const basePelvisY = getRestPosY(pelvis);
  const basePelvisZ = getRestPosZ(pelvis);

  if (rig.archetype === EnemyArchetype.FellWyvern) {
    updateWyvernLocomotion(rig, state, profile, locoWeight, idleWeight, effectiveSpeed);
    return;
  }

  if (rig.archetype === EnemyArchetype.BroodSpider || rig.archetype === EnemyArchetype.Broodling) {
    updateArachnidLocomotion(rig, state, profile, locoWeight, idleWeight);
    return;
  }

  const p = state.phase;
  const s1 = Math.sin(p);
  const c1 = Math.cos(p);
  const s2 = Math.sin(p * 2);
  const c2 = Math.cos(p * 2);

  // Speed-scaled stride & lean factors
  const speedScale = clamp(effectiveSpeed / 2.2, 0.45, 1.35);
  const leanFactor = profile.forwardLean * locoWeight * clamp(effectiveSpeed / 2.0, 0.55, 1.25);

  // 2x pelvis vertical bob (drops smoothly twice per cycle at double-support, never over-extends IK)
  const stanceCrouch = Math.max(0.015, rig.legLength * 0.05) * (0.35 + 0.65 * locoWeight) * deathFade;
  const bobAmp = Math.min(profile.torsoBounce, rig.legLength * 0.22);
  const locoBob = -0.5 * (1 - c2) * bobAmp * locoWeight;
  const idleBob = Math.sin(p) * 0.008 * idleWeight;
  const pelvisBobY = -stanceCrouch + locoBob + idleBob;

  // Lateral hip sway & roll: shifts weight onto stance leg (cos(p)=-1 -> Left stance -> +X sway & +Z roll)
  const hipSwayX = -c1 * profile.hipSway * locoWeight;
  const pelvisRoll = -c1 * profile.hipSway * 1.45 * locoWeight;
  const pelvisYaw = -s1 * profile.spineTwist * 0.55 * locoWeight;

  pelvis.position.set(basePelvisX + hipSwayX, basePelvisY + pelvisBobY, basePelvisZ);

  // LOD 2: Minimal crowd update (pelvis bob/lean + simple leg/arm swings, no IK or spinal chain)
  if (state.lodTier === 2) {
    setEulerYXZ(pelvis.quaternion, leanFactor * 0.65, pelvisYaw * 0.5, 0);
    spine.quaternion.identity();
    chest.quaternion.identity();
    head.quaternion.identity();

    const strideAngle = clamp((profile.strideLength * 0.38) / Math.max(0.25, rig.legLength), 0.2, 0.72) * locoWeight;
    setEulerYXZ(hipL.quaternion, -s1 * strideAngle, 0, 0);
    setEulerYXZ(hipR.quaternion, s1 * strideAngle, 0, 0);
    setEulerYXZ(kneeL.quaternion, Math.max(0, c1) * 0.48 * locoWeight + 0.08 * deathFade, 0, 0);
    setEulerYXZ(kneeR.quaternion, Math.max(0, -c1) * 0.48 * locoWeight + 0.08 * deathFade, 0, 0);
    footL.quaternion.identity();
    footR.quaternion.identity();

    const armAngle = profile.armSwing * locoWeight;
    setEulerYXZ(shoulderL.quaternion, s1 * armAngle, 0, 0.06);
    setEulerYXZ(shoulderR.quaternion, -s1 * armAngle, 0, -0.06);
    elbowL.quaternion.identity();
    elbowR.quaternion.identity();
    handL.quaternion.identity();
    handR.quaternion.identity();
    return;
  }

  // Pelvis full orientation for LOD 0 & 1
  const pelvisPitch = s2 * 0.035 * locoWeight;
  setEulerYXZ(pelvis.quaternion, pelvisPitch, pelvisYaw, pelvisRoll);

  // Counter-rotating spine & chest yaw + speed-scaled forward lean + idle breathing
  const breathPitch = -0.035 * Math.sin(p) * idleWeight;
  const counterYaw = s1 * profile.spineTwist * locoWeight;
  const spinePitch = leanFactor * 0.45 + breathPitch * 0.4;
  const chestPitch = leanFactor * 0.55 + breathPitch * 0.6;
  const spineYaw = counterYaw * 0.55;
  const chestYaw = counterYaw * 0.9;
  const spineRoll = -pelvisRoll * 0.25;
  const chestRoll = -pelvisRoll * 0.35;

  setEulerYXZ(spine.quaternion, spinePitch, spineYaw, spineRoll);
  setEulerYXZ(chest.quaternion, chestPitch, chestYaw, chestRoll);

  // Head stabilization: counter-rotate against accumulated torso yaw, pitch, and roll
  const totalTorsoYaw = pelvisYaw + spineYaw + chestYaw;
  const totalTorsoPitch = pelvisPitch + spinePitch + chestPitch;
  const totalTorsoRoll = pelvisRoll + spineRoll + chestRoll;
  const idleScanYaw = Math.sin(p * 0.5) * 0.07 * idleWeight;
  setEulerYXZ(
    head.quaternion,
    -totalTorsoPitch * 0.72,
    -totalTorsoYaw * 0.82 + idleScanYaw,
    -totalTorsoRoll * 0.62,
  );

  // Counter-phase arm swing (Left arm swings opposite to Left leg)
  const armAmp = profile.armSwing * locoWeight * clamp(0.7 + 0.3 * speedScale, 0.7, 1.25);
  const armPitchL = s1 * armAmp + 0.04 * Math.sin(p) * idleWeight - 0.1 * leanFactor;
  const armPitchR = -s1 * armAmp - 0.04 * Math.sin(p) * idleWeight - 0.1 * leanFactor;
  const armRollOut = 0.09;

  setEulerYXZ(shoulderL.quaternion, armPitchL, counterYaw * 0.25, armRollOut);
  setEulerYXZ(shoulderR.quaternion, armPitchR, counterYaw * 0.25, -armRollOut);

  // Elbow flexion & wrist follow-through (LOD 0 full; LOD 1 relaxed static bend)
  if (state.lodTier === 0) {
    const elbowBase = -0.24 * deathFade;
    const elbowFlexL = elbowBase - Math.max(0, -s1) * 0.28 * locoWeight;
    const elbowFlexR = elbowBase - Math.max(0, s1) * 0.28 * locoWeight;
    setEulerYXZ(elbowL.quaternion, elbowFlexL, 0, 0);
    setEulerYXZ(elbowR.quaternion, elbowFlexR, 0, 0);
    setEulerYXZ(handL.quaternion, Math.cos(p) * 0.1 * locoWeight, 0, 0);
    setEulerYXZ(handR.quaternion, -Math.cos(p) * 0.1 * locoWeight, 0, 0);
  } else {
    setEulerYXZ(elbowL.quaternion, -0.2 * deathFade, 0, 0);
    setEulerYXZ(elbowR.quaternion, -0.2 * deathFade, 0, 0);
    handL.quaternion.identity();
    handR.quaternion.identity();
  }

  // LOD 1: Fast FK leg animation (skips analytical 2-bone IK)
  if (state.lodTier === 1) {
    const strideAngle = clamp((profile.strideLength * 0.42) / Math.max(0.25, rig.legLength), 0.2, 0.78) * locoWeight;
    const legPitchL = -s1 * strideAngle;
    const legPitchR = s1 * strideAngle;
    const kneeFlexL = 0.12 * deathFade + Math.pow(Math.max(0, c1), 0.8) * 0.68 * locoWeight;
    const kneeFlexR = 0.12 * deathFade + Math.pow(Math.max(0, -c1), 0.8) * 0.68 * locoWeight;

    setEulerYXZ(hipL.quaternion, legPitchL, 0, 0.03);
    setEulerYXZ(hipR.quaternion, legPitchR, 0, -0.03);
    setEulerYXZ(kneeL.quaternion, kneeFlexL, 0, 0);
    setEulerYXZ(kneeR.quaternion, kneeFlexR, 0, 0);
    setEulerYXZ(footL.quaternion, -(legPitchL + kneeFlexL) * 0.75 + computeAnklePitch(p, locoWeight, state.slopePitch), 0, 0);
    setEulerYXZ(
      footR.quaternion,
      -(legPitchR + kneeFlexR) * 0.75 + computeAnklePitch(p + Math.PI, locoWeight, state.slopePitch),
      0,
      0,
    );
    return;
  }

  // LOD 0: Full Analytical 2-Bone Leg IK (Law of Cosines) + Heel-Strike / Toe-Off Ankle Pitch
  const maxSafeHalfStride = rig.legLength * 0.74;
  const halfStride = Math.min(profile.strideLength * 0.46, maxSafeHalfStride) * locoWeight;
  const stepAmp = Math.min(profile.stepHeight, rig.legLength * 0.48) * locoWeight;
  const liftExponent = clamp(1.15 - 0.35 * profile.stompSharpness, 0.42, 1.35);

  const restHipX_L = getRestPosX(hipL);
  const restHipX_R = getRestPosX(hipR);
  const footBaseY = basePelvisY - (rig.upperLegLen + rig.lowerLegLen);
  const targetWidthHalf = Math.max(0.05, profile.stanceWidth * 0.5);
  const footX_L = restHipX_L * 0.35 + targetWidthHalf * 0.65;
  const footX_R = restHipX_R * 0.35 - targetWidthHalf * 0.65;

  const slopeTan = Math.tan(clamp(state.slopePitch, -0.65, 0.65)) * 0.35;

  // Left leg (phase p)
  const footZ_L = s1 * halfStride;
  const lift_L = Math.pow(Math.max(0, c1), liftExponent) * stepAmp;
  const footY_L = footBaseY + lift_L + footZ_L * slopeTan;
  const anklePitch_L = computeAnklePitch(p, locoWeight, state.slopePitch);

  solveTwoBoneLegIK(
    pelvis,
    hipL,
    kneeL,
    footL,
    rig.upperLegLen,
    rig.lowerLegLen,
    footX_L,
    footY_L,
    footZ_L,
    anklePitch_L,
  );

  // Right leg (phase p + PI)
  const footZ_R = -s1 * halfStride;
  const lift_R = Math.pow(Math.max(0, -c1), liftExponent) * stepAmp;
  const footY_R = footBaseY + lift_R + footZ_R * slopeTan;
  const anklePitch_R = computeAnklePitch(p + Math.PI, locoWeight, state.slopePitch);

  solveTwoBoneLegIK(
    pelvis,
    hipR,
    kneeR,
    footR,
    rig.upperLegLen,
    rig.lowerLegLen,
    footX_R,
    footY_R,
    footZ_R,
    anklePitch_R,
  );
}
