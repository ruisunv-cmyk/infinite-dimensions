'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { navigateTo } from '@/lib/navigation';
import { audioEngine } from '@/audio/AudioEngine';
import {
  clamp,
  damp,
  easeInOutCubic,
  easeOutCubic,
  lerp,
  usePrefersReducedMotion,
  useWorldInput,
} from '@/three/hooks';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import {
  CORE_POS,
  createThresholdUniforms,
  resetThresholdController,
  startThresholdPassage,
  thresholdController,
} from './thresholdController';
import { MonumentalArchitecture } from './Architecture';
import { OrganicMatter } from './OrganicMatter';
import { Atmosphere } from './Atmosphere';
import { MandelboxBackdrop } from '@/three/MandelboxBackdrop';

const INTRO_DURATION = 5.1;

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function bezier2(out: THREE.Vector3, p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, t: number): void {
  const inv = 1 - t;
  out.set(
    inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
    inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
    inv * inv * p0.z + 2 * inv * t * p1.z + t * t * p2.z,
  );
}

export function ThresholdScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const { camera, gl } = useThree();

  const shared = useMemo(() => createThresholdUniforms(), []);
  const dragRigRef = useRef<THREE.Group>(null);
  const isCoarse = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
    [],
  );

  const sim = useRef({
    mountPerf: 0,
    introAccum: 0,
    skipRamp: 0,
    approach: 0,
    overScroll: 0,
    holdApproach: 0,
    nx: 0,
    ny: 0,
    prevNx: 0,
    prevNy: 0,
    pointerEnergy: 0,
    turnX: 0,
    turnY: 0,
    targetTurnX: 0,
    targetTurnY: 0,
    velX: 0,
    velY: 0,
    prevDown: false,
    prevEnter: false,
    wasPassageActive: false,
    passageSoundMid: false,
    tension: -1,
    passageStartCam: new THREE.Vector3(0, 2, 13),
    passageMid: new THREE.Vector3(),
    passageEnd: new THREE.Vector3(),
    normalCamPos: new THREE.Vector3(),
    recoverFrom: new THREE.Vector3(),
    recoverLookFrom: new THREE.Vector3(),
    recoverLook: new THREE.Vector3(),
    recoverT: 0,
    prePassageApproach: 0,
    normalLook: new THREE.Vector3(),
    lookTarget: new THREE.Vector3(),
    unproject: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    projected: new THREE.Vector3(),
  });

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      useUniverseStore.getState().markEntryStage('scene');
    });
    return () => {
      cancelAnimationFrame(frame);
      resetThresholdController();
    };
  }, []);

  // Escape aborts a passage cleanly before the transition veil commits.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && thresholdController.passageActive && !thresholdController.passageNavigated) {
        thresholdController.passageActive = false;
        thresholdController.passageCancelRequested = true;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const s = sim.current;
    const c = thresholdController;
    const nowPerf = performance.now();
    if (s.mountPerf === 0) {
      s.mountPerf = nowPerf;
      c.introStartPerf = nowPerf;
    }

    const motionReduced = reducedMotion.current;
    const timeScale = motionReduced ? 0.35 : 1;
    shared.uTime.value += dt * timeScale;
    shared.uPixelRatio.value = gl.getPixelRatio();

    const inp = input.current;

    // --- Opening sequence (wall-clock anchored, skippable by immediate interaction) ---
    const wallSeconds = (nowPerf - s.mountPerf) / 1000;
    const duration = motionReduced ? 1.2 : INTRO_DURATION;
    s.introAccum = Math.min(1, s.introAccum + dt / duration);
    if (inp.down || Math.abs(inp.wheel) > 0) {
      if (wallSeconds < duration) c.introSkipRequested = true;
    }
    if (c.introSkipRequested && wallSeconds > 0.35) {
      s.skipRamp = damp(s.skipRamp, 1, 7.5, dt);
    }
    const intro = clamp(Math.max(s.introAccum, (wallSeconds / duration) * 0.9, s.skipRamp), 0, 1);
    shared.uIntro.value = intro;
    shared.uLight.value = smoothstep01(0.13, 0.54, intro);
    shared.uOrganic.value = smoothstep01(0.3, 0.88, intro);

    // --- Passage sequence ---
    if (c.passageActive && !s.wasPassageActive) {
      s.passageStartCam.copy(camera.position);
      s.prePassageApproach = s.approach;
      s.recoverT = 0;
      s.passageSoundMid = false;
      audioEngine.ping(98, 0.085, 3.6);
      audioEngine.ping(196, 0.045, 3.0);
    }
    s.wasPassageActive = c.passageActive;

    // Escape aborts before commit: glide the camera back instead of snapping.
    if (c.passageCancelRequested) {
      c.passageCancelRequested = false;
      if (!c.passageNavigated) {
        s.recoverT = 1e-4;
        s.recoverFrom.copy(camera.position);
        s.approach = Math.min(s.approach, s.prePassageApproach);
      }
    }

    let passageVisual = 0;
    if (c.passageActive) {
      c.passageElapsed += Math.min(delta, 0.25);
      const navAt = c.passageDurationNavigate;
      passageVisual = clamp(c.passageElapsed / Math.max(0.4, navAt), 0, 1);
      if (motionReduced) passageVisual *= 0.5;

      if (!s.passageSoundMid && c.passageElapsed > 0.55 && !motionReduced) {
        s.passageSoundMid = true;
        audioEngine.ping(261.63, 0.05, 3.0);
        audioEngine.ping(392.0, 0.035, 2.8);
      }

      if (c.passageElapsed >= navAt && !c.passageNavigated) {
        c.passageNavigated = true;
        navigateTo('nexus');
      }
    }
    shared.uPassage.value = damp(shared.uPassage.value, passageVisual, 9, dt);

    // --- Pointer state & 3D world point on the midground plane ---
    s.nx = damp(s.nx, inp.nx, 4.2, dt);
    s.ny = damp(s.ny, inp.ny, 4.2, dt);
    const pointerSpeed = Math.hypot(inp.nx - s.prevNx, inp.ny - s.prevNy) / Math.max(dt, 0.016);
    s.prevNx = inp.nx;
    s.prevNy = inp.ny;
    s.pointerEnergy = damp(s.pointerEnergy, clamp(0.35 + pointerSpeed * 0.32, 0.35, 2.4), 5, dt);
    shared.uPointerEnergy.value = s.pointerEnergy;

    c.lensUV.x = inp.nx * 0.5 + 0.5;
    c.lensUV.y = inp.ny * 0.5 + 0.5;

    // Project NDC ray onto the core plane (z = CORE_POS.z).
    s.unproject.set(inp.nx, inp.ny, 0.5).unproject(camera);
    s.dir.copy(s.unproject).sub(camera.position).normalize();
    const planeT = (CORE_POS.z - camera.position.z) / (Math.abs(s.dir.z) < 0.05 ? -0.05 : s.dir.z);
    const targetPoint = s.unproject.copy(camera.position).addScaledVector(s.dir, Math.max(1, planeT));
    if (s.pointerEnergy >= 0) {
      shared.uPointer.value.lerp(targetPoint, 1 - Math.exp(-7 * dt));
    }

    // --- Click shock on canvas pointer press ---
    if (inp.down && !s.prevDown && !c.passageActive) {
      shared.uShock.value = 1;
      shared.uShockOrigin.value.copy(shared.uPointer.value);
      audioEngine.ping(146.83, 0.055, 2.4);
    }
    s.prevDown = inp.down;
    shared.uShock.value *= Math.exp(-dt * 2.3);

    // --- Drag & scroll (Phase E) ---
    const holdingStructure = inp.down && !c.passageActive;
    if (holdingStructure) {
      if (isCoarse) {
        c.lensStrength = Math.max(c.lensStrength, 0.9);
      } else {
        const dyaw = inp.dx * 0.0042;
        const dpitch = inp.dy * 0.0026;
        s.targetTurnY += dyaw;
        s.targetTurnX = clamp(s.targetTurnX + dpitch, -0.55, 0.55);
        s.velY = lerp(s.velY, dyaw / Math.max(dt, 0.016), 0.35);
        s.velX = lerp(s.velX, dpitch / Math.max(dt, 0.016), 0.35);
      }
    } else {
      // Inertial glide after release, decaying smoothly.
      s.targetTurnY += s.velY * dt;
      s.targetTurnX = clamp(s.targetTurnX + s.velX * dt, -0.55, 0.55);
      s.velY *= Math.exp(-3.2 * dt);
      s.velX *= Math.exp(-3.2 * dt);
    }

    if (!c.passageActive) {
      s.approach = clamp(s.approach + inp.wheel * 0.0006, 0, 1);
      if (isCoarse && holdingStructure) {
        s.approach = clamp(s.approach - inp.dy * 0.0024, 0, 1);
      }
      if (inp.keys.has('arrowup') || inp.keys.has('w')) s.approach = clamp(s.approach + dt * 0.34, 0, 1);
      if (inp.keys.has('arrowdown') || inp.keys.has('s')) s.approach = clamp(s.approach - dt * 0.34, 0, 1);

      // Scroll / push through once fully approached.
      if (s.approach >= 0.96) {
        s.overScroll += Math.max(0, inp.wheel);
        if (inp.keys.has('w') || inp.keys.has('arrowup')) s.holdApproach += dt;
        else s.holdApproach = Math.max(0, s.holdApproach - dt * 2);
      } else {
        s.overScroll = 0;
        s.holdApproach = 0;
      }
      if (s.overScroll > 260 || s.holdApproach > 1.15) {
        startThresholdPassage(motionReduced);
      }

      // Keyboard Enter crosses the threshold when body has focus.
      const enterDown = inp.keys.has('enter');
      if (enterDown && !s.prevEnter) startThresholdPassage(motionReduced);
      s.prevEnter = enterDown;
    }

    s.approach = damp(s.approach, c.passageActive ? 1 : s.approach, 8, dt);
    c.approach = s.approach;
    shared.uApproach.value = s.approach;

    // Apply drag rotation to the central rig around the core pivot.
    s.turnX = damp(s.turnX, s.targetTurnX, 4.5, dt);
    s.turnY = damp(s.turnY, s.targetTurnY, 4.5, dt);
    if (dragRigRef.current) {
      dragRigRef.current.rotation.x = s.turnX + s.ny * 0.025;
      dragRigRef.current.rotation.y = s.turnY - s.nx * 0.04;
    }

    // --- Camera choreography ---
    const aspect = state.size.width / Math.max(1, state.size.height);
    const baseZ = aspect < 0.8 ? 20.6 : aspect < 1.2 ? 16.6 : aspect < 1.6 ? 14.5 : 13.3;
    const camZ = lerp(baseZ, 5.4, s.approach);
    const parallaxScale = motionReduced ? 0.3 : 1;
    const introEase = easeOutCubic(intro);

    const parX = s.nx * 0.85 * parallaxScale;
    const parY = s.ny * 0.5 * parallaxScale;
    s.normalCamPos.set(
      CORE_POS.x * 0.45 + parX,
      CORE_POS.y - 0.25 + parY + (1 - introEase) * 0.9,
      camZ + (1 - introEase) * 4.6,
    );
    s.normalLook.set(CORE_POS.x - parX * 0.22, CORE_POS.y - 0.15 - parY * 0.15, CORE_POS.z);

    const baseFov = aspect < 0.8 ? 52 : 43;
    let fovTarget = baseFov + s.approach * 5;

    if (c.passageActive) {
      const span = c.passageDurationNavigate + 0.58;
      const u = clamp(c.passageElapsed / span, 0, 1);
      const e = motionReduced ? u : easeInOutCubic(u * 1.08);
      s.passageMid.set(
        lerp(s.passageStartCam.x, CORE_POS.x, 0.55) + (motionReduced ? 0 : 0.4),
        lerp(s.passageStartCam.y, CORE_POS.y, 0.6) + (motionReduced ? 0 : 0.9),
        lerp(s.passageStartCam.z, CORE_POS.z, 0.5),
      );
      s.passageEnd.set(CORE_POS.x, CORE_POS.y, CORE_POS.z - 3.8);
      bezier2(s.normalCamPos, s.passageStartCam, s.passageMid, s.passageEnd, e);
      s.normalLook.lerp(CORE_POS, 0.4).set(CORE_POS.x, CORE_POS.y, CORE_POS.z - 8);
      fovTarget = baseFov + (motionReduced ? 2 : 17) * passageVisual;
      camera.up.set(Math.sin(u * Math.PI) * (motionReduced ? 0 : 0.08), 1, 0).normalize();
    } else {
      camera.up.set(0, 1, 0);
    }

    if (s.recoverT > 0 && !c.passageActive) {
      s.recoverT = Math.min(1, s.recoverT + dt / (motionReduced ? 0.3 : 0.95));
      const r = easeInOutCubic(s.recoverT);
      s.recoverLookFrom.set(CORE_POS.x, CORE_POS.y, CORE_POS.z);
      s.recoverLook.copy(s.recoverLookFrom).lerp(s.normalLook, r);
      camera.position.lerpVectors(s.recoverFrom, s.normalCamPos, r);
      camera.lookAt(s.recoverLook);
      if (s.recoverT >= 1) s.recoverT = 0;
    } else {
      camera.position.copy(s.normalCamPos);
      camera.lookAt(s.normalLook);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      const nextFov = damp(camera.fov, fovTarget, 6, dt);
      if (Math.abs(camera.fov - nextFov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }

    // Project core to screen UV for the gravitational lensing pass.
    s.projected.copy(CORE_POS).project(camera);
    c.coreUV.x = s.projected.x * 0.5 + 0.5;
    c.coreUV.y = s.projected.y * 0.5 + 0.5;
    c.coreStrength = 0.55 + shared.uPassage.value * 2.4;

    // Subtle spatial audio tension follows approach & passage.
    const tension = clamp(s.approach * 0.65 + shared.uPassage.value * 0.6, 0, 1);
    if (Math.abs(tension - s.tension) > 0.04) {
      s.tension = tension;
      audioEngine.setTension(tension);
    }

    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;
    inp.tap = 0;
  });

  return (
    <>
      <MandelboxBackdrop
        base={{
          camDist: 11.4,
          fov: 1.05,
          orbitX: 0.52,
          orbitY: 0.2,
          roll: 0.28,
          exposure: 1.8,
          centerClear: 0.55,
          centerRadius: 1.35,
          bottomFade: 0.6,
          vignette: 0.5,
        }}
      />
      <Atmosphere shared={shared} quality={quality} />
      <group position={[CORE_POS.x, CORE_POS.y, CORE_POS.z]}>
        <group ref={dragRigRef}>
          <group position={[-CORE_POS.x, -CORE_POS.y, -CORE_POS.z]}>
            <MonumentalArchitecture shared={shared} quality={quality} />
            <OrganicMatter shared={shared} quality={quality} />
          </group>
        </group>
      </group>
    </>
  );
}
