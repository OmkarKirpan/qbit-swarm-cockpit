import { useEffect, useRef, useState } from 'react';
import Globe from 'globe.gl';
import * as THREE from 'three';
import { feature } from 'topojson-client';
import countries110m from 'world-atlas/countries-110m.json';
import { PALETTE, formatRate } from '../../lib/format';
import { formatHomeCoords, ISO_NUM_TO_ALPHA2, peerLatLon } from '../../lib/geo3d';

const MAX_PEERS = 900;
const MAX_ARCS = 96;
const ARC_GRACE_MS = 4500; // Keep arcs alive across brief 1-2s BitTorrent choke blips

const WORLD_POLYGONS = feature(countries110m, countries110m.objects.countries).features
  .filter((f) => f.id !== '010')
  .map((f) => ({
    ...f,
    iso2: ISO_NUM_TO_ALPHA2[String(f.id)] || '',
    countryName: f.properties?.name || 'Territory'
  }));

function getPeerHex(peer, colorMode) {
  if (colorMode === 'lane') {
    return peer.lane === 'hotspot' ? PALETTE.cyan : PALETTE.lime;
  }
  if (peer.region === 'asia') return PALETTE.lime;
  if (peer.region === 'europe') return PALETTE.cyan;
  if (peer.region === 'americas') return PALETTE.amber;
  return PALETTE.coral;
}

function getCountryTint(region, lane, colorMode, isActive) {
  if (!isActive) return '#181818';
  const hue = colorMode === 'lane' ? (lane === 'hotspot' ? 'cyan' : 'lime') : region;
  if (hue === 'asia' || hue === 'lime') return '#1f2b0d';
  if (hue === 'europe' || hue === 'cyan') return '#0e2533';
  if (hue === 'americas') return '#2a200f';
  return '#2b151a';
}

function quantizeStroke(kbPerSec, isLocked) {
  if (isLocked) return 1.25;
  if (kbPerSec >= 512) return 0.92;
  if (kbPerSec >= 96) return 0.68;
  if (kbPerSec >= 16) return 0.50;
  return 0.36;
}

function quantizeAltitude(dlSpeed) {
  if (dlSpeed <= 0) return 0.008;
  const raw = 0.022 + Math.min(0.13, Math.log10(1 + dlSpeed / 1024) * 0.036);
  // Quantize to 12 discrete steps so pillars don't re-tween on tiny 1 KiB/s fluctuations
  return Math.round(raw * 100) / 100;
}

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function homePointOfView({ lat, lon }) {
  return {
    lat: Math.max(-45, Math.min(45, Math.round(lat + 2))),
    lng: Math.round(lon - 27),
    altitude: 1.92
  };
}

export function SwarmGlobe3D({
  snapshot,
  home,
  colorMode = 'region',
  dualLinkActive = false,
  primaryLinkName = 'Ethernet',
  resetSeq = 0,
  onReadoutChange,
  heightClass = 'h-[420px]'
}) {
  const containerRef = useRef(null);
  const globeRef = useRef(null);
  const [contextGen, setContextGen] = useState(0);

  // Persistent object pools preserve ThreeDigest (__threeObjPoint, __threeObjArc, __threeObjRing)
  // across 1 Hz SSE updates so dash animations and radar pulse rings NEVER reset!
  const poolsRef = useRef({
    points: new Map(), // peerKey -> persistent point object
    arcs: new Map(),   // peerKey -> persistent arc object
    ethRing: {
      id: 'home-eth',
      lat: home.lat,
      lng: home.lon,
      colorFn: (t) => `rgba(198, 242, 78, ${Math.max(0, 1 - t).toFixed(3)})`,
      maxR: 6.2,
      speed: 2.1,
      period: 1200
    },
    hotRing: {
      id: 'home-hot',
      lat: home.lat,
      lng: home.lon,
      colorFn: (t) => `rgba(56, 189, 248, ${Math.max(0, 1 - t).toFixed(3)})`,
      maxR: 8.4,
      speed: 2.5,
      period: 1450
    },
    lockRing: {
      id: 'peer-lock',
      lat: 0,
      lng: 0,
      colorFn: (t) => `rgba(255, 255, 255, ${Math.max(0, 1 - t).toFixed(3)})`,
      maxR: 4.5,
      speed: 2.0,
      period: 950
    },
    lastRingSig: '',
    lastPolySig: ''
  });

  const stateRef = useRef({
    lockedKey: null,
    hoveredPeer: null,
    countryStats: new Map(),
    home,
    colorMode,
    dualLinkActive,
    primaryLinkName
  });

  stateRef.current.home = home;
  stateRef.current.colorMode = colorMode;
  stateRef.current.dualLinkActive = dualLinkActive;
  stateRef.current.primaryLinkName = primaryLinkName;

  const formatPeerLine = (peer, isLocked = false) => {
    const laneLabel = stateRef.current.dualLinkActive
      ? (peer.lane === 'hotspot' ? 'Hotspot Wi-Fi' : 'Wired Ethernet')
      : stateRef.current.primaryLinkName;
    const prefix = isLocked ? 'Locked: ' : '';
    return `${prefix}[${peer.countryCode}] ${peer.country} · ${peer.ip}:${peer.port} · ${peer.client} (${peer.connection}) · ${laneLabel} · Down ${formatRate(peer.dlSpeed)}, Up ${formatRate(peer.upSpeed)}`;
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    // Reset pools cleanly whenever a fresh Globe WebGL instance mounts
    poolsRef.current.points.clear();
    poolsRef.current.arcs.clear();
    poolsRef.current.lastRingSig = '';
    poolsRef.current.lastPolySig = '';
    delete poolsRef.current.ethRing.__threeObjRing;
    delete poolsRef.current.hotRing.__threeObjRing;
    delete poolsRef.current.lockRing.__threeObjRing;

    const oceanMaterial = new THREE.MeshPhongMaterial({
      color: '#070707',
      emissive: '#020202',
      shininess: 6
    });

    const globe = new Globe(container, { animateIn: false, waitForGlobeReady: false })
      .width(width)
      .height(height)
      .backgroundColor(PALETTE.ground)
      .showGlobe(true)
      .globeMaterial(oceanMaterial)
      .showGraticules(true)
      .showAtmosphere(true)
      .atmosphereColor('#38bdf8')
      .atmosphereAltitude(0.11)
      .polygonsData(WORLD_POLYGONS)
      .polygonsTransitionDuration(0)
      .polygonAltitude((feat) => {
        if (feat.iso2 === stateRef.current.home.code) return 0.01;
        const st = stateRef.current.countryStats.get(feat.iso2);
        return st && st.dlSpeed > 0 ? 0.009 : 0.005;
      })
      .polygonCapColor((feat) => {
        if (feat.iso2 === stateRef.current.home.code) return '#222f0e';
        const st = stateRef.current.countryStats.get(feat.iso2);
        if (!st) return '#141414';
        return getCountryTint(st.region, st.topLane, stateRef.current.colorMode, st.dlSpeed > 0);
      })
      .polygonSideColor(() => '#0b0b0b')
      .polygonStrokeColor((feat) => (feat.iso2 === stateRef.current.home.code ? PALETTE.lime : '#282828'))
      .polygonLabel((feat) => {
        const currentHome = stateRef.current.home;
        const st = stateRef.current.countryStats.get(feat.iso2);
        if (feat.iso2 === currentHome.code) {
          return `<div><strong>${escapeHtml(currentHome.name)} · Receiver Hub (${formatHomeCoords(currentHome)})</strong>${
            st ? `<br/>${st.count} local peers · ${formatRate(st.dlSpeed)} down` : ''
          }</div>`;
        }
        if (!st) return '';
        return `<div><strong>[${escapeHtml(feat.iso2)}] ${escapeHtml(feat.countryName)}</strong><br/>${st.count} peers · ${formatRate(st.dlSpeed)} down</div>`;
      })
      .pointLat('lat')
      .pointLng('lng')
      .pointAltitude('alt')
      .pointRadius('radius')
      .pointColor('color')
      .pointResolution(10)
      .pointsMerge(false)
      .pointsTransitionDuration(reduced ? 0 : 450)
      .pointLabel((d) => {
        const p = d.peer;
        const lane = stateRef.current.dualLinkActive
          ? (p.lane === 'hotspot' ? 'Hotspot Wi-Fi' : 'Wired Ethernet')
          : stateRef.current.primaryLinkName;
        return `<div><strong style="color:${d.color}">[${escapeHtml(p.countryCode)}] ${escapeHtml(p.country)}</strong> · ${escapeHtml(p.ip)}:${p.port}<br/>${escapeHtml(p.client)} (${escapeHtml(p.connection)}) · ${escapeHtml(lane)}<br/>Down <strong>${formatRate(p.dlSpeed)}</strong> · Up ${formatRate(p.upSpeed)}</div>`;
      })
      .onPointHover((pt) => {
        stateRef.current.hoveredPeer = pt ? pt.peer : null;
        if (!onReadoutChange || stateRef.current.lockedKey) return;
        if (pt?.peer) {
          onReadoutChange(formatPeerLine(pt.peer, false));
        } else {
          onReadoutChange('Drag to orbit globe.gl · Scroll to zoom · Click any 3D peer pillar or arc to lock telemetry');
        }
      })
      .onPointClick((pt) => {
        if (!pt?.peer) return;
        const nextKey = stateRef.current.lockedKey === pt.peer.key ? null : pt.peer.key;
        stateRef.current.lockedKey = nextKey;
        const ctrl = globe.controls();
        if (ctrl) ctrl.autoRotate = !reduced && !nextKey;
        if (onReadoutChange) {
          onReadoutChange(
            nextKey
              ? formatPeerLine(pt.peer, true)
              : 'Drag to orbit globe.gl · Scroll to zoom · Click any 3D peer pillar or arc to lock telemetry'
          );
        }
      })
      .arcStartLat('startLat')
      .arcStartLng('startLng')
      .arcEndLat('endLat')
      .arcEndLng('endLng')
      .arcColor('colors')
      .arcAltitudeAutoScale(0.36)
      .arcStroke('stroke')
      .arcDashLength(0.38)
      .arcDashGap(0.22)
      .arcDashInitialGap('phase')
      .arcDashAnimateTime((d) => (reduced ? 0 : d.animateMs))
      .arcsTransitionDuration(0)
      .arcLabel((d) => {
        const p = d.peer;
        return `<div><strong style="color:${d.hex}">[${escapeHtml(p.countryCode)}] ${escapeHtml(p.country)} → ${escapeHtml(stateRef.current.home.name)} hub</strong><br/>${escapeHtml(p.client)} · ${formatRate(p.dlSpeed)}</div>`;
      })
      .onArcHover((arc) => {
        if (!onReadoutChange || stateRef.current.lockedKey) return;
        if (arc?.peer) {
          onReadoutChange(formatPeerLine(arc.peer, false));
        }
      })
      .onArcClick((arc) => {
        if (!arc?.peer) return;
        const nextKey = stateRef.current.lockedKey === arc.peer.key ? null : arc.peer.key;
        stateRef.current.lockedKey = nextKey;
        const ctrl = globe.controls();
        if (ctrl) ctrl.autoRotate = !reduced && !nextKey;
        if (onReadoutChange) {
          onReadoutChange(
            nextKey
              ? formatPeerLine(arc.peer, true)
              : 'Drag to orbit globe.gl · Scroll to zoom · Click any 3D peer pillar or arc to lock telemetry'
          );
        }
      })
      .onGlobeClick(() => {
        if (stateRef.current.lockedKey) {
          stateRef.current.lockedKey = null;
          const ctrl = globe.controls();
          if (ctrl) ctrl.autoRotate = !reduced;
          if (onReadoutChange) {
            onReadoutChange('Drag to orbit globe.gl · Scroll to zoom · Click any 3D peer pillar or arc to lock telemetry');
          }
        }
      })
      .ringLat('lat')
      .ringLng('lng')
      .ringColor('colorFn')
      .ringMaxRadius('maxR')
      .ringPropagationSpeed('speed')
      .ringRepeatPeriod('period');

    const renderer = globe.renderer();
    const dom = renderer?.domElement;
    const onContextLost = (ev) => {
      ev.preventDefault();
    };
    const onContextRestored = () => {
      setContextGen((g) => g + 1);
    };
    if (renderer && dom) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      dom.addEventListener('webglcontextlost', onContextLost, false);
      dom.addEventListener('webglcontextrestored', onContextRestored, false);
    }

    const controls = globe.controls();
    if (controls) {
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.minDistance = 145;
      controls.maxDistance = 420;
      controls.autoRotate = !reduced;
      controls.autoRotateSpeed = 0.38;
      controls.addEventListener('start', () => {
        controls.autoRotate = false;
      });
    }

    const onVisibility = () => {
      if (document.hidden) {
        globe.pauseAnimation();
      } else {
        globe.resumeAnimation();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr || cr.width < 4 || cr.height < 4) return;
      globe.width(cr.width).height(cr.height);
    });
    ro.observe(container);

    globeRef.current = globe;

    return () => {
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      if (dom) {
        dom.removeEventListener('webglcontextlost', onContextLost, false);
        dom.removeEventListener('webglcontextrestored', onContextRestored, false);
      }
      oceanMaterial.dispose();
      globe._destructor();
      container.innerHTML = '';
      globeRef.current = null;
    };
  }, [contextGen]);

  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    globe.pointOfView(homePointOfView(home), 0);
    globe.renderer()?.domElement?.setAttribute(
      'aria-label',
      `Interactive globe.gl 3D planetary BitTorrent swarm map anchored on ${home.name}`
    );
  }, [home, contextGen]);

  // Reconcile 1 Hz telemetry into persistent globe.gl objects without resetting animations
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;

    const now = Date.now();
    const pools = poolsRef.current;
    const rawPeers = (snapshot?.peers || []).slice(0, MAX_PEERS);
    const hot = snapshot?.netMerge?.adapters?.find((a) => a.lane === 'hotspot');
    const hotActive = Boolean(snapshot?.netMerge?.active && hot && hot.downMbps > 0.05);

    const stats = new Map();
    const seenKeys = new Set();
    const nextPoints = [];
    const activePeersByKey = new Map();
    let lockedPoint = null;

    for (let i = 0; i < rawPeers.length; i++) {
      const p = rawPeers[i];
      seenKeys.add(p.key);

      const code = (p.countryCode || '').toUpperCase();
      if (code) {
        const cur = stats.get(code) || {
          count: 0,
          dlSpeed: 0,
          region: p.region,
          hotCount: 0,
          topLane: 'ethernet'
        };
        cur.count += 1;
        cur.dlSpeed += p.dlSpeed || 0;
        if (p.lane === 'hotspot') cur.hotCount += 1;
        cur.topLane = cur.hotCount > cur.count * 0.5 ? 'hotspot' : 'ethernet';
        stats.set(code, cur);
      }

      const isDl = p.dlSpeed > 0;
      const isLocked = p.key === stateRef.current.lockedKey;
      const hex = isLocked ? PALETTE.text : getPeerHex(p, colorMode);
      const alt = quantizeAltitude(p.dlSpeed || 0);
      const radius = isLocked ? 0.58 : isDl ? 0.36 : 0.19;

      // Reuse persistent point object so __threeObjPoint stays attached
      let ptObj = pools.points.get(p.key);
      if (!ptObj) {
        const { lat, lon } = peerLatLon(p);
        ptObj = { lat, lng: lon, alt, radius, color: hex, peer: p };
        pools.points.set(p.key, ptObj);
      } else {
        ptObj.alt = alt;
        ptObj.radius = radius;
        ptObj.color = hex;
        ptObj.peer = p;
      }

      nextPoints.push(ptObj);
      if (isLocked) lockedPoint = ptObj;

      if (isDl || isLocked) {
        activePeersByKey.set(p.key, { peer: p, lat: ptObj.lat, lon: ptObj.lng, hex, isLocked });
      }
    }

    // Prune disconnected peers from point pool
    for (const k of pools.points.keys()) {
      if (!seenKeys.has(k)) pools.points.delete(k);
    }

    stateRef.current.countryStats = stats;

    // Refresh polygon materials only when the home highlight or country illumination changes
    const polySig =
      `${home.code ?? ''}#${colorMode}` +
      '#' +
      [...stats.entries()]
        .map(([k, v]) => `${k}:${v.dlSpeed > 0 ? 1 : 0}:${v.topLane}`)
        .sort()
        .join('|');
    if (polySig !== pools.lastPolySig) {
      pools.lastPolySig = polySig;
      globe
        .polygonCapColor(globe.polygonCapColor())
        .polygonAltitude(globe.polygonAltitude())
        .polygonStrokeColor(globe.polygonStrokeColor());
    }

    globe.pointsData(nextPoints);

    // Update or create persistent arc objects with 4.5s grace window so dash animations flow unbroken
    for (const [key, item] of activePeersByKey) {
      const kb = (item.peer.dlSpeed || 0) / 1024;
      const logRate = Math.min(3.5, Math.log10(1 + kb));
      const animateMs = Math.round(2400 - Math.min(1650, logRate * 470));
      const stroke = quantizeStroke(kb, item.isLocked);

      let arcObj = pools.arcs.get(key);
      if (!arcObj) {
        arcObj = {
          key,
          startLat: item.lat,
          startLng: item.lon,
          endLat: home.lat,
          endLng: home.lon,
          colors: [item.hex, PALETTE.lime],
          hex: item.hex,
          stroke,
          phase: item.peer.angleSeed || 0,
          animateMs,
          peer: item.peer,
          lastActiveMs: now
        };
        pools.arcs.set(key, arcObj);
      } else {
        // Mutate in-place, keeping exact same colors array if hex unchanged so vertexAttrsKey matches!
        if (arcObj.hex !== item.hex) {
          arcObj.hex = item.hex;
          arcObj.colors = [item.hex, PALETTE.lime];
        }
        arcObj.stroke = stroke;
        arcObj.animateMs = animateMs;
        arcObj.peer = item.peer;
        arcObj.lastActiveMs = now;
      }
    }

    // Evict arcs only if peer disconnected or stayed idle beyond ARC_GRACE_MS
    const survivingArcs = [];
    for (const [key, arcObj] of pools.arcs) {
      const stillConnected = seenKeys.has(key);
      const withinGrace = now - arcObj.lastActiveMs <= ARC_GRACE_MS;
      const isLocked = key === stateRef.current.lockedKey;
      if (stillConnected && (withinGrace || isLocked)) {
        arcObj.endLat = home.lat;
        arcObj.endLng = home.lon;
        survivingArcs.push(arcObj);
      } else {
        pools.arcs.delete(key);
      }
    }

    survivingArcs.sort((a, b) => (b.peer.dlSpeed || 0) - (a.peer.dlSpeed || 0));
    const chosenArcs = survivingArcs.slice(0, MAX_ARCS);
    globe.arcsData(chosenArcs);

    // Only call ringsData when ring topology or the hub position changes
    const ringSig = `${home.lat},${home.lon}|${hotActive ? 1 : 0}|${lockedPoint ? `${stateRef.current.lockedKey}:${lockedPoint.lat.toFixed(2)},${lockedPoint.lng.toFixed(2)}` : 'none'}`;
    if (ringSig !== pools.lastRingSig) {
      pools.lastRingSig = ringSig;
      pools.ethRing.lat = pools.hotRing.lat = home.lat;
      pools.ethRing.lng = pools.hotRing.lng = home.lon;
      const rings = [pools.ethRing];
      if (hotActive) rings.push(pools.hotRing);
      if (lockedPoint) {
        pools.lockRing.lat = lockedPoint.lat;
        pools.lockRing.lng = lockedPoint.lng;
        rings.push(pools.lockRing);
      }
      globe.ringsData(rings);
    }

    if (onReadoutChange && stateRef.current.lockedKey && lockedPoint) {
      onReadoutChange(formatPeerLine(lockedPoint.peer, true));
    }
  }, [snapshot, home, colorMode, contextGen]);

  useEffect(() => {
    if (!resetSeq || !globeRef.current) return;
    const globe = globeRef.current;
    stateRef.current.lockedKey = null;
    globe.pointOfView(homePointOfView(home), 650);
    const ctrl = globe.controls();
    if (ctrl) {
      ctrl.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    if (onReadoutChange) {
      onReadoutChange(`Recentered camera over ${home.name} receiver station (${formatHomeCoords(home)})`);
    }
  }, [resetSeq]);

  return (
    <div ref={containerRef} className={`relative w-full overflow-hidden bg-ground ${heightClass}`} />
  );
}
