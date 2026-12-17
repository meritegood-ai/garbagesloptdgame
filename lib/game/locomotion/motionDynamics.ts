import * as THREE from 'three';
import type { IntruderRig, LocomotionState } from './types';

export const HIT_FLINCH_DURATION = 0.22;
export const ATTACK_SWING_DURATION = 0.4;
export const DEATH_COLLAPSE_DURATION = 0.55;

// Pre-allocated scratch math objects (zero per-frame heap allocations)
const _deltaPos = new THREE.Vector3();
const _scratchDir = new THREE.Vector3();
const _scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scratchQuat = new THREE.Quaternion();
const _targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _targetQuat = new THREE.Quaternion();

// Per-state shiver clock mutated in-place (zero per-frame allocations)
const _shiverClocks = new WeakMap<LocomotionState, Float64Array>();

function clampFinite(value: number, min: number, max: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return value < min ? min : value > max ? max : value;
}

function wrapAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  const twoPi = Math.PI * 2;
  let wrapped = (angle + Math.PI) % twoPi;
  if (wrapped < 0) wrapped += twoPi;
  return wrapped - Math.PI;
}

function smoothstep01(t: number): number {
  const x = clampFinite(t, 0, 1, 0);
  return x * x * (3 - 2 * x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function applyLocalEulerDelta(bone: THREE.Bone | undefined, rx: number, ry: number, rz: number): void {
  if (!bone) return;
  if (rx === 0 && ry === 0 && rz === 0) return;
  _scratchEuler.set(rx, ry, rz, 'YXZ');
  _scratchQuat.setFromEuler(_scratchEuler);
  bone.quaternion.multiply(_scratchQuat);
}

function slerpTowardEuler(
  bone: THREE.Bone | undefined,
  rx: number,
  ry: number,
  rz: number,
  alpha: number,
): void {
  if (!bone || alpha <= 0) return;
  _targetEuler.set(rx, ry, rz, 'YXZ');
  _targetQuat.setFromEuler(_targetEuler);
  if (alpha >= 1) {
    bone.quaternion.copy(_targetQuat);
  } else {
    bone.quaternion.slerp(_targetQuat, alpha);
  }
}

function advanceShiverClock(state: LocomotionState, dt: number): number {
  let buf = _shiverClocks.get(state);
  if (!buf) {
    buf = new Float64Array(1);
    buf[0] = Math.abs(wrapAngle(state.heading)) * 1.37 + (state.phase % 6.283);
    _shiverClocks.set(state, buf);
  }
  buf[0] = (buf[0] + dt) % 1000;
  return buf[0];
}

/**
 * Derives horizontal speed, wrapped heading, angular velocity, and terrain slope pitch
 * from consecutive world-space transforms without heap allocations.
 */
export function updateKinematicsFromTransform(
  state: LocomotionState,
  prevPos: THREE.Vector3,
  currPos: THREE.Vector3,
  prevHeading: number,
  currHeading: number,
  dt: number,
): void {
  const safeCurrHeading = wrapAngle(currHeading);
  state.heading = safeCurrHeading;

  if (!Number.isFinite(dt) || dt <= 1e-6) {
    state.speed = 0;
    state.angularVel = 0;
    state.slopePitch = clampFinite(state.slopePitch, -0.65, 0.65, 0);
    return;
  }

  const safeDt = Math.max(dt, 1e-4);
  const clampedStep = Math.min(safeDt, 0.1);

  _deltaPos.subVectors(currPos, prevPos);
  const dx = Number.isFinite(_deltaPos.x) ? _deltaPos.x : 0;
  const dy = Number.isFinite(_deltaPos.y) ? _deltaPos.y : 0;
  const dz = Number.isFinite(_deltaPos.z) ? _deltaPos.z : 0;

  const horizDist = Math.hypot(dx, dz);
  state.speed = clampFinite(horizDist / safeDt, 0, 40, 0);

  const dHeading = wrapAngle(safeCurrHeading - wrapAngle(prevHeading));
  state.angularVel = clampFinite(dHeading / safeDt, -12, 12, 0);

  const slopeAlpha = 1 - Math.exp(-12 * clampedStep);
  if (horizDist > 1e-4) {
    const targetSlope = clampFinite(Math.atan2(dy, horizDist), -0.65, 0.65, 0);
    state.slopePitch = clampFinite(lerp(state.slopePitch, targetSlope, slopeAlpha), -0.65, 0.65, 0);
  } else {
    state.slopePitch = clampFinite(lerp(state.slopePitch, 0, slopeAlpha), -0.65, 0.65, 0);
  }
}

/**
 * Triggers a 0.22s damped-spring upper-body recoil aligned with the incoming impact vector.
 */
export function triggerHitFlinch(
  state: LocomotionState,
  impactDir: THREE.Vector3,
  strength = 1.0,
): void {
  const clampedStrength = clampFinite(strength, 0, 2.5, 1.0);
  if (clampedStrength <= 0) return;

  const ix = Number.isFinite(impactDir.x) ? impactDir.x : 0;
  const iy = Number.isFinite(impactDir.y) ? impactDir.y : 0;
  const iz = Number.isFinite(impactDir.z) ? impactDir.z : 0;
  _scratchDir.set(ix, iy, iz);

  if (_scratchDir.lengthSq() < 1e-8) {
    const h = wrapAngle(state.heading);
    _scratchDir.set(-Math.sin(h), 0, -Math.cos(h));
  } else {
    _scratchDir.normalize();
  }

  if (state.hitTimer <= 0) {
    state.hitImpulse.set(0, 0, 0);
  }
  state.hitImpulse.addScaledVector(_scratchDir, clampedStrength);
  const maxImpulse = 2.5;
  if (state.hitImpulse.lengthSq() > maxImpulse * maxImpulse) {
    state.hitImpulse.setLength(maxImpulse);
  }
  state.hitTimer = HIT_FLINCH_DURATION;
}

/**
 * Triggers a 0.4s weapon-arm raise-and-slash animation with torso counter-twist and lunge.
 */
export function triggerAttackSwing(state: LocomotionState): void {
  if (state.isDying) return;
  state.attackTimer = ATTACK_SWING_DURATION;
}

/**
 * Layers additive dynamics (turn banking, slope pitch, hit flinch, attack lunge,
 * frost/slow shiver, and 0.55s procedural death collapse) onto the rig bones.
 */
export function applyAdditiveDynamics(
  rig: IntruderRig,
  state: LocomotionState,
  dt: number,
): void {
  const stepDt = Number.isFinite(dt) ? clampFinite(dt, 0, 0.1, 0) : 0;
  const bones = rig.bones;
  const lod = state.lodTier;

  // Advance reaction and collapse timers safely
  if (state.hitTimer > 0) {
    state.hitTimer = Math.max(0, state.hitTimer - stepDt);
    if (state.hitTimer === 0) {
      state.hitImpulse.set(0, 0, 0);
    }
  }
  if (state.attackTimer > 0) {
    state.attackTimer = Math.max(0, state.attackTimer - stepDt);
  }
  if (state.isDying) {
    state.deathProgress = clampFinite(
      state.deathProgress + stepDt / DEATH_COLLAPSE_DURATION,
      0,
      1,
      1,
    );
  }

  const slopePitch = clampFinite(state.slopePitch, -0.65, 0.65, 0);
  const speed = clampFinite(state.speed, 0, 40, 0);
  const angularVel = clampFinite(state.angularVel, -12, 12, 0);
  const speedFactor = clampFinite(speed * 0.5, 0.2, 1.0, 0.2);
  const bankRoll = clampFinite(-angularVel * 0.085 * speedFactor, -0.34, 0.34, 0);
  const rootSlopePitch = -slopePitch * 0.72;

  // Procedural 0.55s death collapse takes precedence over combat/attack pose
  if (state.isDying) {
    const t = clampFinite(state.deathProgress, 0, 1, 0);
    const buckle = smoothstep01(t / 0.35);
    const bounce = t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.05 : 0;
    const collapseFrac = clampFinite(Math.pow(t, 1.55) - bounce, 0, 1, 0);
    const legLen = clampFinite(rig.legLength, 0.2, 4.0, 0.8);

    // Keep root grounded at y=0 and cap pelvis height so collapse never sinks underground
    if (bones.root) {
      bones.root.position.set(0, 0, 0);
      const settlePitch = lerp(rootSlopePitch, 0, collapseFrac);
      const settleRoll = lerp(bankRoll, 0, collapseFrac);
      _scratchEuler.set(settlePitch, 0, settleRoll, 'YXZ');
      bones.root.quaternion.setFromEuler(_scratchEuler);
    }

    if (bones.pelvis) {
      const targetPelvisY = lerp(legLen, Math.max(0.05, legLen * 0.1), collapseFrac);
      bones.pelvis.position.y = Math.max(0.04, Math.min(bones.pelvis.position.y, targetPelvisY));
    }

    if (lod < 2) {
      const blend = smoothstep01(t);
      slerpTowardEuler(
        bones.pelvis,
        -1.38 * collapseFrac,
        0.35 * collapseFrac,
        0.28 * collapseFrac,
        blend,
      );
      slerpTowardEuler(bones.spine, 0.22 * collapseFrac, 0.1 * collapseFrac, 0.08 * collapseFrac, blend);
      slerpTowardEuler(bones.chest, 0.28 * collapseFrac, 0.12 * collapseFrac, -0.06 * collapseFrac, blend);
      slerpTowardEuler(bones.head, 0.36 * collapseFrac, -0.24 * collapseFrac, 0.18 * collapseFrac, blend);

      // Knees buckle before torso settles on the ground
      slerpTowardEuler(bones.hipL, -0.55 * buckle, 0, 0.16 * collapseFrac, blend);
      slerpTowardEuler(bones.kneeL, 0.95 * buckle, 0, 0, blend);
      slerpTowardEuler(bones.hipR, -0.35 * buckle, 0, -0.18 * collapseFrac, blend);
      slerpTowardEuler(bones.kneeR, 0.72 * buckle, 0, 0, blend);

      // Arms splay outward limply
      slerpTowardEuler(bones.shoulderL, -0.6 * collapseFrac, 0, 0.45 * collapseFrac, blend);
      slerpTowardEuler(bones.elbowL, -0.3 * collapseFrac, 0, 0, blend);
      slerpTowardEuler(bones.shoulderR, -0.4 * collapseFrac, 0, -0.5 * collapseFrac, blend);
      slerpTowardEuler(bones.elbowR, -0.3 * collapseFrac, 0, 0, blend);
    }
    return;
  }

  // Attack swing & lunge (0.4s raise-and-slash + torso twist)
  let lungeZ = 0;
  let attackArmPitch = 0;
  let attackArmRoll = 0;
  let attackElbowPitch = 0;
  let attackTorsoYaw = 0;
  let attackLungePitch = 0;
  let attackOffArmPitch = 0;

  if (state.attackTimer > 0 && lod < 2) {
    const p = 1 - clampFinite(state.attackTimer / ATTACK_SWING_DURATION, 0, 1, 1);
    if (p < 0.35) {
      const k = smoothstep01(p / 0.35);
      attackArmPitch = -1.35 * k;
      attackArmRoll = -0.38 * k;
      attackElbowPitch = -0.55 * k;
      attackTorsoYaw = -0.42 * k;
      attackLungePitch = -0.12 * k;
      attackOffArmPitch = 0.2 * k;
      lungeZ = -0.05 * k;
    } else if (p < 0.68) {
      const k = smoothstep01((p - 0.35) / 0.33);
      attackArmPitch = lerp(-1.35, 0.15, k);
      attackArmRoll = lerp(-0.38, 0.48, k);
      attackElbowPitch = lerp(-0.55, -0.08, k);
      attackTorsoYaw = lerp(-0.42, 0.48, k);
      attackLungePitch = lerp(-0.12, 0.28, k);
      attackOffArmPitch = lerp(0.2, -0.28, k);
      lungeZ = lerp(-0.05, 0.16, k);
    } else {
      const k = smoothstep01((p - 0.68) / 0.32);
      attackArmPitch = lerp(0.15, 0, k);
      attackArmRoll = lerp(0.48, 0, k);
      attackElbowPitch = lerp(-0.08, 0, k);
      attackTorsoYaw = lerp(0.48, 0, k);
      attackLungePitch = lerp(0.28, 0, k);
      attackOffArmPitch = lerp(-0.28, 0, k);
      lungeZ = lerp(0.16, 0, k);
    }
  }

  // Root transform: slope pitch + turn banking + attack lunge displacement (idempotent)
  if (bones.root) {
    bones.root.position.set(0, 0, lod === 0 ? clampFinite(lungeZ, -0.1, 0.22, 0) : 0);
    _scratchEuler.set(rootSlopePitch, 0, bankRoll, 'YXZ');
    bones.root.quaternion.setFromEuler(_scratchEuler);
  }

  // LOD 2: root slope + turn bank only
  if (lod === 2) {
    return;
  }

  // Hit flinch: 0.22s damped-spring upper-body recoil
  let flinchPitch = 0;
  let flinchRoll = 0;
  let flinchYaw = 0;
  let flinchStrength = 0;

  if (state.hitTimer > 0) {
    const u = 1 - clampFinite(state.hitTimer / HIT_FLINCH_DURATION, 0, 1, 1);
    const spring =
      2.0 * Math.exp(-3.8 * u) * Math.sin((0.14 + u * 1.16) * Math.PI) * (1 - u * u);
    const heading = wrapAngle(state.heading);
    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);
    const ix = Number.isFinite(state.hitImpulse.x) ? state.hitImpulse.x : 0;
    const iz = Number.isFinite(state.hitImpulse.z) ? state.hitImpulse.z : 0;
    const localFwd = ix * sinH + iz * cosH;
    const localLeft = ix * cosH - iz * sinH;

    flinchPitch = clampFinite(localFwd * 0.34 * spring, -0.55, 0.55, 0);
    flinchRoll = clampFinite(-localLeft * 0.28 * spring, -0.45, 0.45, 0);
    flinchYaw = clampFinite(-localLeft * 0.22 * spring, -0.4, 0.4, 0);
    flinchStrength = clampFinite(Math.abs(spring), 0, 1.2, 0);
  }

  // Slow / frost shiver (high-frequency subtle chill tremor at LOD 0)
  let shiverRoll = 0;
  let shiverYaw = 0;
  const slowFactor = clampFinite(state.slowFactor, 0, 1, 0);
  if (slowFactor > 0.01 && lod === 0) {
    const shiverT = advanceShiverClock(state, stepDt);
    shiverRoll = Math.sin(shiverT * 34.0) * 0.042 * slowFactor;
    shiverYaw = Math.cos(shiverT * 29.0) * 0.032 * slowFactor;
  }

  // Apply upper-body additive dynamics
  const spinePitch = flinchPitch * 0.45 + attackLungePitch * 0.45;
  const spineYaw = flinchYaw * 0.45 + attackTorsoYaw * 0.45;
  const spineRoll = flinchRoll * 0.45 + shiverRoll * 0.35;
  applyLocalEulerDelta(bones.spine, spinePitch, spineYaw, spineRoll);

  const chestPitch = flinchPitch * 0.55 + attackLungePitch * 0.55;
  const chestYaw = flinchYaw * 0.55 + attackTorsoYaw * 0.55 + shiverYaw * 0.6;
  const chestRoll = flinchRoll * 0.55 + shiverRoll * 0.7;
  applyLocalEulerDelta(bones.chest, chestPitch, chestYaw, chestRoll);

  // Head counter-levels slope/bank while whipping slightly on hit flinch
  const headPitch =
    slopePitch * 0.25 + flinchPitch * 0.5 - attackLungePitch * 0.35;
  const headYaw = -flinchYaw * 0.35 - attackTorsoYaw * 0.35 + shiverYaw * 1.1;
  const headRoll = -bankRoll * 0.35 + flinchRoll * 0.35 + shiverRoll * 1.15;
  applyLocalEulerDelta(bones.head, headPitch, headYaw, headRoll);

  // Weapon & off-hand arm reactions
  if (lod === 0) {
    const armFlair = Math.abs(flinchPitch) * 0.45 + flinchStrength * 0.14;
    applyLocalEulerDelta(
      bones.shoulderR,
      attackArmPitch - armFlair * 0.4,
      flinchYaw * 0.3,
      attackArmRoll - armFlair * 0.45 - shiverRoll * 0.6,
    );
    applyLocalEulerDelta(bones.elbowR, attackElbowPitch, 0, 0);
    applyLocalEulerDelta(
      bones.shoulderL,
      attackOffArmPitch - armFlair * 0.4,
      flinchYaw * 0.3,
      armFlair * 0.45 + shiverRoll * 0.6,
    );
  } else {
    // LOD 1: preserve weapon swing readability without elbow/off-hand overhead
    applyLocalEulerDelta(bones.shoulderR, attackArmPitch, 0, attackArmRoll);
  }
}

/**
 * Assigns locomotion LOD tier (`0` full, `1` medium, `2` coarse) from camera distance
 * and active intruder count.
 */
export function assignLocomotionLOD(
  state: LocomotionState,
  distToCamera: number,
  activeCount: number,
): void {
  const dist = Number.isFinite(distToCamera) ? Math.max(0, distToCamera) : 0;
  const count = Number.isFinite(activeCount) ? Math.max(0, activeCount) : 0;

  let lod0Max = 34;
  let lod1Max = 52;
  if (count > 120) {
    lod0Max = 16;
    lod1Max = 28;
  } else if (count > 80) {
    lod0Max = 22;
    lod1Max = 36;
  } else if (count > 45) {
    lod0Max = 28;
    lod1Max = 44;
  }

  if (dist <= lod0Max) {
    state.lodTier = 0;
  } else if (dist <= lod1Max) {
    state.lodTier = 1;
  } else {
    state.lodTier = 2;
  }
}
