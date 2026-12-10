import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { PALETTE } from '../../lib/format';
import { disposeThreeScene } from '../../lib/geo3d';

const PARTICLE_COUNT = 240;

// C1-continuous GLSL particle conduit:
// Uses frame-integrated monotonic phase uniforms (uEthPhase, uHotPhase, uUpPhase, uSpinTime)
// instead of uTime * speed(Mbps), eliminating 1 Hz phase jumps when throughput changes.
const VERTEX_SHADER = `
  attribute float aPhase;
  attribute float aRatio;
  attribute float aSeed;

  uniform float uSpinTime;
  uniform float uEthPhase;
  uniform float uHotPhase;
  uniform float uUpPhase;
  uniform float uEthMbps;
  uniform float uHotMbps;
  uniform float uUpMbps;
  uniform float uDual;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float seedRate = 0.84 + 0.32 * aSeed;

    if (uDual > 0.5) {
      bool isEth = aRatio < 0.5;
      float laneMbps = isEth ? uEthMbps : uHotMbps;
      float lanePhase = isEth ? uEthPhase : uHotPhase;
      float t = mod(lanePhase * seedRate + aPhase, 1.0);

      float x = mix(-4.9, 4.9, t);
      float merge = smoothstep(0.06, 0.46, t);
      float entryY = isEth ? 0.52 : -0.52;

      float helixAngle = t * 18.0 + (isEth ? 0.0 : 3.14159265) + uSpinTime * 2.2;
      float helixRadius = mix(0.05, 0.22, merge) * (0.4 + 0.6 * aSeed);

      float y = mix(entryY, 0.0, merge) + sin(helixAngle) * helixRadius;
      float z = cos(helixAngle) * helixRadius;

      gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, z, 1.0);
      float sizeBoost = 0.85 + 0.38 * clamp(laneMbps / 35.0, 0.0, 1.0);
      gl_PointSize = (4.0 + 2.2 * aSeed) * sizeBoost * uPixelRatio;

      vColor = isEth ? vec3(0.776, 0.949, 0.306) : vec3(0.220, 0.741, 0.973);
      float edgeFade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.90, 1.0, t));
      float rateVis = 0.34 + 0.66 * clamp(laneMbps / 22.0, 0.0, 1.0);
      vAlpha = edgeFade * rateVis;
    } else {
      bool isDown = aRatio < 0.74;
      float laneMbps = isDown ? uEthMbps : uUpMbps;
      float lanePhase = isDown ? uEthPhase : uUpPhase;
      float t = mod(lanePhase * seedRate + aPhase, 1.0);

      float x = isDown ? mix(-4.9, 4.9, t) : mix(4.9, -4.9, t);
      float angle = t * 14.0 + aSeed * 6.28318 + uSpinTime * (isDown ? 2.0 : -1.6);
      float radius = isDown ? (0.05 + 0.14 * aSeed) : (0.22 + 0.05 * aSeed);

      float y = sin(angle) * radius;
      float z = cos(angle) * radius;

      gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, z, 1.0);
      float sizeBoost = isDown
        ? (0.88 + 0.38 * clamp(laneMbps / 35.0, 0.0, 1.0))
        : (0.72 + 0.35 * clamp(laneMbps / 8.0, 0.0, 1.0));
      gl_PointSize = (3.8 + 2.1 * aSeed) * sizeBoost * uPixelRatio;

      vColor = isDown ? vec3(0.776, 0.949, 0.306) : vec3(0.961, 0.690, 0.255);
      float edgeFade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.90, 1.0, t));
      float rateVis = isDown
        ? (0.38 + 0.62 * clamp(laneMbps / 22.0, 0.0, 1.0))
        : (0.22 + 0.68 * clamp(laneMbps / 4.0, 0.0, 1.0));
      vAlpha = edgeFade * rateVis;
    }
  }
`;

const FRAGMENT_SHADER = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    float glow = exp(-d * d * 3.6);
    vec3 col = mix(vColor, vec3(1.0), glow * 0.14);
    gl_FragColor = vec4(col, glow * vAlpha * 0.54);
  }
`;

function buildYConduitRails() {
  const pts = [];
  const steps = 28;
  for (const sign of [1, -1]) {
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const x0 = -4.9 + t0 * 9.8;
      const x1 = -4.9 + t1 * 9.8;
      const m0 = THREE.MathUtils.smoothstep(t0, 0.06, 0.46);
      const m1 = THREE.MathUtils.smoothstep(t1, 0.06, 0.46);
      const y0 = sign * THREE.MathUtils.lerp(0.56, 0.25, m0);
      const y1 = sign * THREE.MathUtils.lerp(0.56, 0.25, m1);
      pts.push(x0, y0, -0.1, x1, y1, -0.1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x262626 }));
}

function buildStraightConduitRails() {
  const pts = [
    -4.9, 0.30, -0.1, 4.9, 0.30, -0.1,
    -4.9, -0.30, -0.1, 4.9, -0.30, -0.1
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x242424 }));
}

export function FusionConduit3D({
  ethMbps = 0,
  hotMbps = 0,
  upMbps = 0,
  dualLink = false
}) {
  const containerRef = useRef(null);
  const targetsRef = useRef({ ethMbps, hotMbps, upMbps, dualLink });
  const sceneObjectsRef = useRef(null);
  const [contextGen, setContextGen] = useState(0);

  targetsRef.current = { ethMbps, hotMbps, upMbps, dualLink };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.ground);

    const camera = new THREE.PerspectiveCamera(24, width / height, 0.1, 30);
    camera.position.set(0, 0, 3.65);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      '3D GPU particle conduit showing smooth packet velocity'
    );
    const dom = renderer.domElement;
    const onContextLost = (ev) => {
      ev.preventDefault();
    };
    const onContextRestored = () => {
      setContextGen((g) => g + 1);
    };
    dom.addEventListener('webglcontextlost', onContextLost, false);
    dom.addEventListener('webglcontextrestored', onContextRestored, false);
    container.appendChild(dom);

    const yRails = buildYConduitRails();
    const straightRails = buildStraightConduitRails();
    yRails.visible = Boolean(dualLink);
    straightRails.visible = !dualLink;
    scene.add(yRails, straightRails);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.02, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0x383838 })
    );
    collar.position.set(dualLink ? -0.22 : 0.0, 0, 0);
    collar.rotation.y = Math.PI * 0.42;
    scene.add(collar);

    const phases = new Float32Array(PARTICLE_COUNT);
    const ratios = new Float32Array(PARTICLE_COUNT);
    const seeds = new Float32Array(PARTICLE_COUNT);
    const dummyPos = new Float32Array(PARTICLE_COUNT * 3);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      phases[i] = (i / PARTICLE_COUNT + ((i * 37) % 97) / 97) % 1;
      ratios[i] = i / PARTICLE_COUNT;
      seeds[i] = ((i * 53) % 101) / 101;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aRatio', new THREE.BufferAttribute(ratios, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const uniforms = {
      uSpinTime: { value: 1.5 },
      uEthPhase: { value: 1.2 },
      uHotPhase: { value: 1.2 },
      uUpPhase: { value: 1.2 },
      uEthMbps: { value: ethMbps },
      uHotMbps: { value: hotMbps },
      uUpMbps: { value: upMbps },
      uDual: { value: dualLink ? 1.0 : 0.0 },
      uPixelRatio: { value: dpr }
    };

    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    sceneObjectsRef.current = { yRails, straightRails, collar, uniforms };

    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr || cr.width < 4 || cr.height < 4) return;
      camera.aspect = cr.width / cr.height;
      camera.updateProjectionMatrix();
      renderer.setSize(cr.width, cr.height);
    });
    ro.observe(container);

    const timer = new THREE.Timer();
    timer.connect(document);

    let smoothEth = ethMbps;
    let smoothHot = hotMbps;
    let smoothUp = upMbps;

    renderer.setAnimationLoop((timestamp) => {
      if (document.hidden) return;
      timer.update(timestamp);
      const dt = Math.min(0.1, timer.getDelta());
      const tgt = targetsRef.current;

      // Exponential 60fps rate smoothing so particle size, brightness, and velocity never snap
      const alpha = 1 - Math.exp(-dt * 5.0);
      smoothEth += (tgt.ethMbps - smoothEth) * alpha;
      smoothHot += (tgt.hotMbps - smoothHot) * alpha;
      smoothUp += (tgt.upMbps - smoothUp) * alpha;

      uniforms.uEthMbps.value = smoothEth;
      uniforms.uHotMbps.value = smoothHot;
      uniforms.uUpMbps.value = smoothUp;

      if (!reduced) {
        const ethSpeed = 0.18 + Math.min(0.88, smoothEth / 55.0);
        const hotSpeed = 0.16 + Math.min(0.88, smoothHot / 55.0);
        const upSpeed = 0.14 + Math.min(0.65, smoothUp / 18.0);

        uniforms.uEthPhase.value += dt * ethSpeed;
        uniforms.uHotPhase.value += dt * hotSpeed;
        uniforms.uUpPhase.value += dt * upSpeed;
        uniforms.uSpinTime.value += dt;
      }

      renderer.render(scene, camera);
    });

    return () => {
      timer.disconnect();
      ro.disconnect();
      dom.removeEventListener('webglcontextlost', onContextLost, false);
      dom.removeEventListener('webglcontextrestored', onContextRestored, false);
      disposeThreeScene(scene, renderer);
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      sceneObjectsRef.current = null;
    };
  }, [contextGen]);

  useEffect(() => {
    const objs = sceneObjectsRef.current;
    if (!objs) return;
    objs.uniforms.uDual.value = dualLink ? 1.0 : 0.0;
    objs.yRails.visible = Boolean(dualLink);
    objs.straightRails.visible = !dualLink;
    objs.collar.position.x = dualLink ? -0.22 : 0.0;
  }, [dualLink, contextGen]);

  return (
    <div ref={containerRef} className="relative h-[42px] w-full overflow-hidden rounded-lg bg-ground" />
  );
}
