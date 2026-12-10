import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PALETTE, formatBytes } from '../../lib/format';
import { disposeThreeScene } from '../../lib/geo3d';

const WAFER_W = 14.0;
const WAFER_D = 9.4;

const COL_VERIFIED = new THREE.Color(PALETTE.lime);
const COL_ARRIVING = new THREE.Color(PALETTE.cyan);
const COL_HIGH_PEND = new THREE.Color('#c98a24');
const COL_NORM_PEND = new THREE.Color('#252525');
const COL_SKIP_PEND = new THREE.Color('#111111');
const COL_HIGHLIGHT_MIX = new THREE.Color('#ffffff');

function prioName(val) {
  if (val === 0) return 'Skip';
  if (val >= 6) return 'High';
  return 'Normal';
}

export function WaferTerrain3D({
  pieces,
  files = [],
  activeTorrent,
  highlightedFileIndex,
  onHighlightFile,
  onAction,
  resetSeq = 0,
  onReadoutChange
}) {
  const containerRef = useRef(null);
  const [contextGen, setContextGen] = useState(0);
  const stateRef = useRef({
    pieces,
    files,
    activeTorrent,
    highlightedFileIndex,
    hoveredIdx: -1,
    activeIndices: [],
    hlActiveSet: new Set(),
    elapsed: 0,
    lastSig: '',
    layout: { cols: 1, rows: 1, cellW: 1, cellD: 1, total: 0 }
  });

  stateRef.current.pieces = pieces;
  stateRef.current.files = files;
  stateRef.current.activeTorrent = activeTorrent;
  stateRef.current.highlightedFileIndex = highlightedFileIndex;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    stateRef.current.lastSig = '';
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.ground);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 80);
    camera.position.set(0, 11.1, 11.9);
    camera.lookAt(0, 0, 0.35);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      '3D instanced silicon piece terrain; click any voxel to cycle owning file priority'
    );
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0, 0.25);
    controls.minDistance = 4.5;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.47;

    const ambient = new THREE.AmbientLight(0xffffff, 0.95);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x161616, 0.9);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.25);
    keyLight.position.set(8, 16, 10);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-10, 8, -9);
    scene.add(ambient, hemi, keyLight, rimLight);

    const plateGeo = new THREE.BoxGeometry(WAFER_W + 0.36, 0.12, WAFER_D + 0.36);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x0e0e0e,
      roughness: 0.85,
      metalness: 0.1
    });
    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.position.y = -0.065;
    scene.add(plate);

    const borderEdges = new THREE.EdgesGeometry(plateGeo);
    const borderLines = new THREE.LineSegments(
      borderEdges,
      new THREE.LineBasicMaterial({ color: 0x262626 })
    );
    borderLines.position.y = -0.065;
    scene.add(borderLines);

    const cursorGeo = new THREE.BoxGeometry(1, 1, 1);
    cursorGeo.translate(0, 0.5, 0);
    const cursorEdges = new THREE.EdgesGeometry(cursorGeo);
    const cursorBox = new THREE.LineSegments(
      cursorEdges,
      new THREE.LineBasicMaterial({ color: PALETTE.text })
    );
    cursorBox.visible = false;
    scene.add(cursorBox);

    const voxelGeo = new THREE.BoxGeometry(1, 1, 1);
    voxelGeo.translate(0, 0.5, 0);
    const voxelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.12
    });

    stateRef.current.three = {
      scene,
      camera,
      controls,
      voxelGeo,
      voxelMat,
      instancedMesh: null,
      allocatedCount: 0,
      cursorBox
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const pickInstance = (clientX, clientY) => {
      const mesh = stateRef.current.three?.instancedMesh;
      if (!mesh) return -1;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(mesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        return hits[0].instanceId;
      }
      return -1;
    };

    const onPointerMove = (e) => {
      const idx = pickInstance(e.clientX, e.clientY);
      const st = stateRef.current;
      const raw = st.pieces?.raw || '';
      if (idx === st.hoveredIdx) return;
      st.hoveredIdx = idx;

      if (idx >= 0 && idx < raw.length) {
        renderer.domElement.style.cursor = 'pointer';
        const code = raw.charCodeAt(idx);
        const statusLabel = code === 50 ? 'Verified' : code === 49 ? 'Arriving live' : 'Pending';
        const pieceBytes = st.activeTorrent && raw.length > 0 ? st.activeTorrent.size / raw.length : 0;
        const owner = st.files.find((f) => f.pieceRange && idx >= f.pieceRange[0] && idx <= f.pieceRange[1]);
        if (owner && onHighlightFile) onHighlightFile(owner.index);
        if (onReadoutChange) {
          onReadoutChange(
            `Piece #${idx.toLocaleString()} @ ${formatBytes(idx * pieceBytes)} · ${statusLabel}${
              owner ? ` · ${owner.shortName} [${prioName(owner.priority)}] (click voxel to toggle High boost)` : ''
            }`
          );
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        if (onHighlightFile) onHighlightFile(null);
        if (onReadoutChange) {
          onReadoutChange('Drag to tilt 3D wafer · Scroll to zoom · Click any voxel to toggle High priority boost');
        }
      }
    };

    const onPointerLeave = () => {
      stateRef.current.hoveredIdx = -1;
      cursorBox.visible = false;
      if (onHighlightFile) onHighlightFile(null);
      if (onReadoutChange) {
        onReadoutChange('Drag to tilt 3D wafer · Scroll to zoom · Click any voxel to toggle High priority boost');
      }
    };

    const onPointerDown = (e) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = async (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const idx = pickInstance(e.clientX, e.clientY);
      if (idx < 0) return;
      const owner = stateRef.current.files.find(
        (f) => f.pieceRange && idx >= f.pieceRange[0] && idx <= f.pieceRange[1]
      );
      if (!owner || !onAction) return;
      // Toggle Normal (1) <-> High (6) without ever accidentally setting destructive Skip (0)
      const nextPrio = owner.priority === 0 ? 1 : owner.priority >= 6 ? 1 : 6;
      await onAction({ type: 'filePriority', fileIndex: owner.index, priority: nextPrio });
      if (onReadoutChange) {
        onReadoutChange(`Updated ${owner.shortName} priority to ${prioName(nextPrio)} via voxel #${idx.toLocaleString()}`);
      }
    };

    const onContextLost = (ev) => {
      ev.preventDefault();
    };
    const onContextRestored = () => {
      setContextGen((g) => g + 1);
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerleave', onPointerLeave);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('webglcontextlost', onContextLost, false);
    dom.addEventListener('webglcontextrestored', onContextRestored, false);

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
    const dummy = new THREE.Object3D();

    renderer.setAnimationLoop((timestamp) => {
      if (document.hidden) return;
      timer.update(timestamp);
      const elapsed = timer.getElapsed();
      stateRef.current.elapsed = elapsed;

      const st = stateRef.current;
      const mesh = st.three?.instancedMesh;
      const { cols, rows, cellW, cellD, total } = st.layout;

      if (mesh && !reduced && st.activeIndices.length > 0) {
        const drawW = cellW * 0.80;
        const drawD = cellD * 0.80;
        for (let k = 0; k < st.activeIndices.length; k++) {
          const i = st.activeIndices[k];
          const c = i % cols;
          const r = (i / cols) | 0;
          const x = -WAFER_W * 0.5 + (c + 0.5) * cellW;
          const z = -WAFER_D * 0.5 + (r + 0.5) * cellD;
          let h = 1.05 + 0.30 * Math.sin(elapsed * 4.6 + (i % 19));
          if (st.hlActiveSet.has(i)) h *= 1.35;
          dummy.position.set(x, 0, z);
          dummy.scale.set(drawW, h, drawD);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }

      if (mesh && st.hoveredIdx >= 0 && st.hoveredIdx < total && rows > 0) {
        const i = st.hoveredIdx;
        const c = i % cols;
        const r = (i / cols) | 0;
        cursorBox.visible = true;
        cursorBox.position.set(
          -WAFER_W * 0.5 + (c + 0.5) * cellW,
          0,
          -WAFER_D * 0.5 + (r + 0.5) * cellD
        );
        cursorBox.scale.set(cellW * 1.4, 1.35, cellD * 1.4);
      } else {
        cursorBox.visible = false;
      }

      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      timer.disconnect();
      ro.disconnect();
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('webglcontextlost', onContextLost, false);
      dom.removeEventListener('webglcontextrestored', onContextRestored, false);
      controls.dispose();
      disposeThreeScene(scene, renderer);
      if (dom.parentNode === container) container.removeChild(dom);
      stateRef.current.three = null;
    };
  }, [contextGen]);

  // Recompute voxel matrix ONLY when piece states, file priorities, or highlight actually change
  useEffect(() => {
    const three = stateRef.current.three;
    const raw = pieces?.raw || '';
    const total = raw.length;
    if (!three || !total) return;

    const prioSig = files.map((f) => `${f.index}:${f.priority}`).join(',');
    const nextSig = `${raw}|${prioSig}|${highlightedFileIndex ?? 'none'}`;
    if (nextSig === stateRef.current.lastSig) return;
    stateRef.current.lastSig = nextSig;

    if (!three.instancedMesh || three.allocatedCount !== total) {
      if (three.instancedMesh) {
        three.scene.remove(three.instancedMesh);
        three.instancedMesh.dispose();
      }
      const mesh = new THREE.InstancedMesh(three.voxelGeo, three.voxelMat, total);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      three.scene.add(mesh);
      three.instancedMesh = mesh;
      three.allocatedCount = total;
    }

    const mesh = three.instancedMesh;
    const aspect = WAFER_W / WAFER_D;
    const cols = Math.max(16, Math.ceil(Math.sqrt(total * aspect)));
    const rows = Math.ceil(total / cols);
    const cellW = WAFER_W / cols;
    const cellD = WAFER_D / rows;
    stateRef.current.layout = { cols, rows, cellW, cellD, total };

    const prioArr = new Uint8Array(total);
    prioArr.fill(1);
    let hlStart = -1;
    let hlEnd = -1;

    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const f = files[fIdx];
      if (!f.pieceRange) continue;
      const p0 = Math.max(0, f.pieceRange[0]);
      const p1 = Math.min(total - 1, f.pieceRange[1]);
      const pv = f.priority === 0 ? 0 : f.priority >= 6 ? 6 : 1;
      if (pv !== 1) {
        prioArr.fill(pv, p0, p1 + 1);
      }
      if (highlightedFileIndex !== null && f.index === highlightedFileIndex) {
        hlStart = p0;
        hlEnd = p1;
      }
    }

    const dummy = new THREE.Object3D();
    const colTmp = new THREE.Color();
    const activeIndices = [];
    const hlActiveSet = new Set();
    const drawW = cellW * 0.80;
    const drawD = cellD * 0.80;
    const elapsed = stateRef.current.elapsed;

    for (let i = 0; i < total; i++) {
      const code = raw.charCodeAt(i);
      const prio = prioArr[i];
      const isHl = i >= hlStart && i <= hlEnd;

      let h = 0.11;
      if (code === 50) {
        h = prio === 6 ? 0.58 : 0.44;
        colTmp.copy(COL_VERIFIED);
      } else if (code === 49) {
        // Match exact live sine phase of the 60fps loop so active spires never twitch on update
        h = 1.05 + 0.30 * Math.sin(elapsed * 4.6 + (i % 19));
        colTmp.copy(COL_ARRIVING);
        activeIndices.push(i);
        if (isHl) hlActiveSet.add(i);
      } else if (prio === 6) {
        h = 0.28;
        colTmp.copy(COL_HIGH_PEND);
      } else if (prio === 0) {
        h = 0.04;
        colTmp.copy(COL_SKIP_PEND);
      } else {
        h = 0.11;
        colTmp.copy(COL_NORM_PEND);
      }

      if (isHl) {
        h = Math.max(0.32, h * 1.35);
        colTmp.lerp(COL_HIGHLIGHT_MIX, 0.38);
      }

      const c = i % cols;
      const r = (i / cols) | 0;
      const x = -WAFER_W * 0.5 + (c + 0.5) * cellW;
      const z = -WAFER_D * 0.5 + (r + 0.5) * cellD;

      dummy.position.set(x, 0, z);
      dummy.scale.set(drawW, h, drawD);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, colTmp);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    stateRef.current.activeIndices = activeIndices;
    stateRef.current.hlActiveSet = hlActiveSet;
  }, [pieces, files, highlightedFileIndex, contextGen]);

  useEffect(() => {
    if (!resetSeq || !stateRef.current.three) return;
    const { camera, controls } = stateRef.current.three;
    camera.position.set(0, 11.1, 11.9);
    controls.target.set(0, 0, 0.25);
    controls.update();
    if (onReadoutChange) {
      onReadoutChange('Reset 3D wafer isometric camera');
    }
  }, [resetSeq]);

  return (
    <div ref={containerRef} className="relative h-[272px] w-full overflow-hidden bg-ground" />
  );
}
