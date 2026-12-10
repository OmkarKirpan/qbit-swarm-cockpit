import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { PALETTE } from '../../lib/format';
import { disposeThreeScene } from '../../lib/geo3d';

// C1-continuous GLSL Liquid Plasma Bar:
// Integrates uFlowPhase += dt * speedFactor and smooths uProgress at 60fps
// so 1 Hz throughput updates never snap wave positions.
const VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uFlowPhase;
  uniform float uProgress;
  uniform float uShockAge;

  varying vec2 vUv;

  void main() {
    vec2 uv = vUv;
    float p = clamp(uProgress, 0.008, 1.0);

    vec3 colLime  = vec3(0.776, 0.949, 0.306);
    vec3 colCyan  = vec3(0.220, 0.741, 0.973);
    vec3 colAmber = vec3(0.961, 0.690, 0.255);
    vec3 colCoral = vec3(0.941, 0.384, 0.467);
    vec3 colDark  = vec3(0.035, 0.035, 0.035);

    float tick25 = smoothstep(0.0035, 0.0, abs(uv.x - 0.25));
    float tick50 = smoothstep(0.0035, 0.0, abs(uv.x - 0.50));
    float tick75 = smoothstep(0.0035, 0.0, abs(uv.x - 0.75));
    float ticks = max(max(tick25, tick50), tick75) * 0.16;
    vec3 chamber = colDark + vec3(ticks);

    // Continuous wave deformation integrated via uFlowPhase
    float wave = sin(uv.y * 9.5 + uFlowPhase * 3.6) * 0.006
               + cos(uv.y * 5.0 - uFlowPhase * 2.2) * 0.004;
    float edgeX = p + (p < 0.998 ? wave : 0.0);

    float fillMask = 1.0 - smoothstep(edgeX - 0.006, edgeX + 0.006, uv.x);
    float normX = clamp(uv.x / max(0.02, p), 0.0, 1.0);

    float flow1 = 0.5 + 0.5 * sin(uv.x * 16.0 - uFlowPhase * 2.6 + sin(uv.y * 6.0 + uTime));
    float flow2 = 0.5 + 0.5 * cos(uv.x * 26.0 - uFlowPhase * 3.9 - uv.y * 4.5);

    vec3 grad = mix(colLime, colCyan, smoothstep(0.12, 0.58, normX));
    grad = mix(grad, colAmber, smoothstep(0.58, 0.88, normX));
    grad = mix(grad, colCoral, smoothstep(0.88, 1.0, normX) * 0.55);

    float ribbon = smoothstep(0.32, 0.88, flow1 * 0.65 + flow2 * 0.35);
    vec3 plasma = mix(grad * 0.76, mix(grad, vec3(1.0), 0.22), ribbon);

    float coreY = 1.0 - pow(abs(uv.y - 0.5) * 2.0, 2.2) * 0.42;
    plasma *= coreY;

    if (uShockAge < 1.0) {
      float shockPos = uShockAge * p;
      float shockDist = abs(uv.x - shockPos);
      float shockRing = exp(-shockDist * shockDist * 1600.0) * (1.0 - uShockAge);
      plasma += mix(colLime, vec3(1.0), 0.5) * shockRing * 0.65;
    }

    float frontierDist = abs(uv.x - edgeX);
    float meniscus = exp(-frontierDist * frontierDist * 3800.0) * (p < 0.999 ? 1.0 : 0.3);
    vec3 frontierCol = mix(colCyan, vec3(1.0), 0.55);

    vec3 finalCol = mix(chamber, plasma, fillMask) + frontierCol * meniscus * 0.78;
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

export function PlasmaProgress3D({
  progress = 0,
  dlSpeedMbps = 0,
  donePieces = 0,
  heightClass = 'h-[42px]'
}) {
  const containerRef = useRef(null);
  const targetsRef = useRef({ progress, dlSpeedMbps });
  const elapsedRef = useRef(0);
  const prevDoneRef = useRef(donePieces);
  const shockStartRef = useRef(-10);
  const [contextGen, setContextGen] = useState(0);

  targetsRef.current = {
    progress: Math.max(0, Math.min(1, progress)),
    dlSpeedMbps
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      'GLSL liquid plasma progress bar with smooth continuous fluid motion'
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

    const uniforms = {
      uTime: { value: 2.0 },
      uFlowPhase: { value: 2.0 },
      uProgress: { value: Math.max(0, Math.min(1, progress)) },
      uShockAge: { value: 2.0 }
    };

    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        depthTest: false,
        depthWrite: false
      })
    );
    scene.add(quad);

    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr || cr.width < 4 || cr.height < 4) return;
      renderer.setSize(cr.width, cr.height);
    });
    ro.observe(container);

    const timer = new THREE.Timer();
    timer.connect(document);

    let smoothSpeed = dlSpeedMbps;
    let smoothProg = Math.max(0, Math.min(1, progress));

    renderer.setAnimationLoop((timestamp) => {
      if (document.hidden) return;
      timer.update(timestamp);
      const dt = Math.min(0.1, timer.getDelta());
      const elapsed = timer.getElapsed();
      elapsedRef.current = elapsed;

      const tgt = targetsRef.current;
      const alpha = 1 - Math.exp(-dt * 5.0);
      smoothSpeed += (tgt.dlSpeedMbps - smoothSpeed) * alpha;
      smoothProg += (tgt.progress - smoothProg) * (1 - Math.exp(-dt * 6.5));
      uniforms.uProgress.value = smoothProg;

      if (!reduced) {
        const speedFactor = 0.65 + Math.min(2.4, smoothSpeed / 24.0);
        uniforms.uTime.value += dt;
        uniforms.uFlowPhase.value += dt * speedFactor;

        const age = (elapsed - shockStartRef.current) / 1.1;
        uniforms.uShockAge.value = age >= 0 && age <= 1.0 ? age : 2.0;
      } else {
        uniforms.uShockAge.value = 2.0;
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
    };
  }, [contextGen]);

  useEffect(() => {
    // Throttle shockwave ripple to at most once every 2.2s so continuous high-speed arrivals don't strobe every second
    if (donePieces > prevDoneRef.current && prevDoneRef.current > 0) {
      const nowElapsed = elapsedRef.current;
      if (nowElapsed - shockStartRef.current > 2.2) {
        shockStartRef.current = nowElapsed;
      }
    }
    prevDoneRef.current = donePieces;
  }, [donePieces]);

  return (
    <div
      ref={containerRef}
      style={{ backgroundColor: PALETTE.ground }}
      className={`relative w-full overflow-hidden rounded-lg ${heightClass}`}
    />
  );
}
