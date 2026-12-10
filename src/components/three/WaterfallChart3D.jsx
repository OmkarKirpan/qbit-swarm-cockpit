import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PALETTE } from '../../lib/format';
import { disposeThreeScene } from '../../lib/geo3d';

const SLOTS = 90;
const SPAN_X = 12.6;
const MAX_H = 2.05;

function createRibbonTrack(zPos, hexColor) {
  const baseColor = new THREE.Color(hexColor);
  const floorColor = baseColor.clone().multiplyScalar(0.16);

  const vertCount = SLOTS * 2;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const currentHeights = new Float32Array(SLOTS).fill(0.025);
  const targetHeights = new Float32Array(SLOTS).fill(0.025);
  const indices = [];

  for (let i = 0; i < SLOTS; i++) {
    const x = -SPAN_X * 0.5 + (i / (SLOTS - 1)) * SPAN_X;
    const bIdx = i * 2;
    const tIdx = i * 2 + 1;

    positions[bIdx * 3] = x;
    positions[bIdx * 3 + 1] = 0;
    positions[bIdx * 3 + 2] = zPos;

    positions[tIdx * 3] = x;
    positions[tIdx * 3 + 1] = 0.025;
    positions[tIdx * 3 + 2] = zPos;

    colors[bIdx * 3] = floorColor.r;
    colors[bIdx * 3 + 1] = floorColor.g;
    colors[bIdx * 3 + 2] = floorColor.b;

    colors[tIdx * 3] = baseColor.r;
    colors[tIdx * 3 + 1] = baseColor.g;
    colors[tIdx * 3 + 2] = baseColor.b;

    if (i < SLOTS - 1) {
      const nB = (i + 1) * 2;
      const nT = (i + 1) * 2 + 1;
      indices.push(bIdx, nB, tIdx);
      indices.push(tIdx, nB, nT);
    }
  }

  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  ribbonGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  ribbonGeo.setIndex(indices);

  const ribbonMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);

  const crestPositions = new Float32Array(SLOTS * 3);
  for (let i = 0; i < SLOTS; i++) {
    const x = -SPAN_X * 0.5 + (i / (SLOTS - 1)) * SPAN_X;
    crestPositions[i * 3] = x;
    crestPositions[i * 3 + 1] = 0.04;
    crestPositions[i * 3 + 2] = zPos;
  }
  const crestGeo = new THREE.BufferGeometry();
  crestGeo.setAttribute('position', new THREE.BufferAttribute(crestPositions, 3));
  const crestLine = new THREE.Line(
    crestGeo,
    new THREE.LineBasicMaterial({ color: hexColor })
  );

  return {
    ribbonMesh,
    ribbonGeo,
    positions,
    crestLine,
    crestGeo,
    crestPositions,
    currentHeights,
    targetHeights,
    initialized: false,
    zPos
  };
}

function setTrackZ(track, nextZ) {
  if (track.zPos === nextZ) return;
  track.zPos = nextZ;
  for (let i = 0; i < SLOTS; i++) {
    track.positions[i * 2 * 3 + 2] = nextZ;
    track.positions[(i * 2 + 1) * 3 + 2] = nextZ;
    track.crestPositions[i * 3 + 2] = nextZ;
  }
  track.ribbonGeo.attributes.position.needsUpdate = true;
  track.crestGeo.attributes.position.needsUpdate = true;
}

function createFloorGrid(trackZs) {
  const pts = [];
  const halfX = SPAN_X * 0.5;
  const minZ = -1.6;
  const maxZ = 1.6;

  for (const z of [minZ, ...trackZs, maxZ]) {
    pts.push(-halfX, 0, z, halfX, 0, z);
  }
  for (let s = 0; s <= 6; s++) {
    const x = -halfX + (s / 6) * SPAN_X;
    pts.push(x, 0, minZ, x, 0, maxZ);
  }
  pts.push(halfX, 0, minZ, halfX, MAX_H, minZ);
  pts.push(halfX, MAX_H * 0.5, minZ, -halfX, MAX_H * 0.5, minZ);
  pts.push(halfX, MAX_H, minZ, -halfX, MAX_H, minZ);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x1f1f1f }));
}

export function WaterfallChart3D({ history = [], showHotspot = false, resetSeq = 0 }) {
  const containerRef = useRef(null);
  const sceneRefs = useRef(null);
  const [contextGen, setContextGen] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.ground);

    const camera = new THREE.PerspectiveCamera(26, width / height, 0.1, 60);
    camera.position.set(1.2, 3.55, 7.6);
    camera.lookAt(0, 0.72, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      '3D 90-second throughput waterfall spectrogram'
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

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.target.set(0, 0.72, 0);
    controls.minDistance = 4.2;
    controls.maxDistance = 15;
    controls.maxPolarAngle = Math.PI * 0.48;

    const gridDual = createFloorGrid([-1.15, 0.0, 1.15]);
    const gridSingle = createFloorGrid([-0.75, 0.75]);
    scene.add(gridDual, gridSingle);

    const ethTrack = { ...createRibbonTrack(-1.15, PALETTE.lime), key: 'ethDownMbps' };
    const hotTrack = { ...createRibbonTrack(0.0, PALETTE.cyan), key: 'hotDownMbps' };
    const upTrack = { ...createRibbonTrack(1.15, PALETTE.amber), key: 'qbitUpMbps' };

    scene.add(
      ethTrack.ribbonMesh, ethTrack.crestLine,
      hotTrack.ribbonMesh, hotTrack.crestLine,
      upTrack.ribbonMesh, upTrack.crestLine
    );

    sceneRefs.current = { ethTrack, hotTrack, upTrack, gridDual, gridSingle, camera, controls };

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

    renderer.setAnimationLoop((timestamp) => {
      if (document.hidden) return;
      timer.update(timestamp);
      const dt = Math.min(0.1, timer.getDelta());
      const lerpAlpha = reduced ? 1.0 : 1 - Math.exp(-dt * 8.0);

      for (const tr of [ethTrack, hotTrack, upTrack]) {
        if (!tr.ribbonMesh.visible) continue;
        let dirty = false;
        for (let slot = 0; slot < SLOTS; slot++) {
          const cur = tr.currentHeights[slot];
          const tgt = tr.targetHeights[slot];
          if (Math.abs(tgt - cur) > 0.0005) {
            const next = cur + (tgt - cur) * lerpAlpha;
            tr.currentHeights[slot] = next;
            tr.positions[(slot * 2 + 1) * 3 + 1] = next;
            tr.crestPositions[slot * 3 + 1] = next + 0.015;
            dirty = true;
          }
        }
        if (dirty) {
          tr.ribbonGeo.attributes.position.needsUpdate = true;
          tr.crestGeo.attributes.position.needsUpdate = true;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      timer.disconnect();
      ro.disconnect();
      dom.removeEventListener('webglcontextlost', onContextLost, false);
      dom.removeEventListener('webglcontextrestored', onContextRestored, false);
      controls.dispose();
      disposeThreeScene(scene, renderer);
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      sceneRefs.current = null;
    };
  }, [contextGen]);

  useEffect(() => {
    const sr = sceneRefs.current;
    if (!sr) return;

    const { ethTrack, hotTrack, upTrack, gridDual, gridSingle } = sr;

    gridDual.visible = Boolean(showHotspot);
    gridSingle.visible = !showHotspot;
    hotTrack.ribbonMesh.visible = Boolean(showHotspot);
    hotTrack.crestLine.visible = Boolean(showHotspot);

    setTrackZ(ethTrack, showHotspot ? -1.15 : -0.75);
    setTrackZ(upTrack, showHotspot ? 1.15 : 0.75);

    let maxMbps = 10;
    for (let i = 0; i < history.length; i++) {
      const pt = history[i];
      const eth = pt.ethDownMbps || 0;
      const hot = showHotspot ? (pt.hotDownMbps || 0) : 0;
      const up = pt.qbitUpMbps || 0;
      maxMbps = Math.max(maxMbps, eth, hot, up);
    }
    maxMbps = Math.ceil(maxMbps / 10) * 10;

    const startOffset = Math.max(0, SLOTS - history.length);
    const activeTracks = showHotspot ? [ethTrack, hotTrack, upTrack] : [ethTrack, upTrack];

    for (const tr of activeTracks) {
      for (let slot = 0; slot < SLOTS; slot++) {
        const hIdx = slot - startOffset;
        const val = hIdx >= 0 && hIdx < history.length ? (history[hIdx][tr.key] || 0) : 0;
        const y = Math.max(0.025, (val / maxMbps) * MAX_H);
        tr.targetHeights[slot] = y;
        if (!tr.initialized) {
          tr.currentHeights[slot] = y;
          tr.positions[(slot * 2 + 1) * 3 + 1] = y;
          tr.crestPositions[slot * 3 + 1] = y + 0.015;
        }
      }
      if (!tr.initialized && history.length > 0) {
        tr.initialized = true;
        tr.ribbonGeo.attributes.position.needsUpdate = true;
        tr.crestGeo.attributes.position.needsUpdate = true;
      }
    }
  }, [history, showHotspot, contextGen]);

  useEffect(() => {
    if (!resetSeq || !sceneRefs.current) return;
    const { camera, controls } = sceneRefs.current;
    camera.position.set(1.2, 3.55, 7.6);
    controls.target.set(0, 0.72, 0);
    controls.update();
  }, [resetSeq]);

  return (
    <div ref={containerRef} className="relative h-[132px] w-full overflow-hidden bg-ground" />
  );
}
