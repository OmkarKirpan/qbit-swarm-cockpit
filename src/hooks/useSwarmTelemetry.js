import { useState, useEffect, useCallback } from 'react';

function mergeIncomingSnapshot(prev, next) {
  if (!next) return prev;
  if (
    next.pieces &&
    next.pieces.raw === undefined &&
    prev?.pieces?.raw !== undefined &&
    prev?.selectedHash === next.selectedHash
  ) {
    return {
      ...next,
      pieces: {
        ...next.pieces,
        raw: prev.pieces.raw
      }
    };
  }
  return next;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('Failed to read .torrent file'));
    reader.readAsDataURL(file);
  });
}

export function useSwarmTelemetry() {
  const [snapshot, setSnapshot] = useState(null);
  const [bannerError, setBannerError] = useState('');
  const [needsAccessToken, setNeedsAccessToken] = useState(false);
  const requireAccessToken = useCallback(() => {
    setSnapshot(null);
    setNeedsAccessToken(true);
  }, []);

  useEffect(() => {
    if (needsAccessToken) return;
    let active = true;
    let es = null;
    let retryTimer = null;

    const hydrateFullSnapshot = () => {
      fetch('/api/snapshot')
        .then((r) => {
          if (r.status === 401) {
            if (active) requireAccessToken();
            return null;
          }
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((data) => {
          if (active && data) setSnapshot((prev) => mergeIncomingSnapshot(prev, data));
        })
        .catch(() => {
          if (active) setBannerError('Connecting to Swarm Cockpit telemetry server…');
        });
    };

    hydrateFullSnapshot();

    const connect = () => {
      es = new EventSource('/api/stream');
      es.onmessage = (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          setSnapshot((prev) => {
            if (parsed?.pieces && parsed.pieces.raw === undefined && prev?.pieces?.raw === undefined) {
              hydrateFullSnapshot();
            }
            return mergeIncomingSnapshot(prev, parsed);
          });
          setBannerError('');
        } catch {
          // ignore malformed frame
        }
      };
      es.onerror = () => {
        es.close();
        if (active) {
          hydrateFullSnapshot();
          retryTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      active = false;
      if (es) es.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [needsAccessToken, requireAccessToken]);

  const getPairingPath = useCallback(async () => {
    const res = await fetch('/api/pairing');
    if (res.status === 401) requireAccessToken();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).mobilePath;
  }, [requireAccessToken]);

  const postJson = useCallback(async (url, payload) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.status === 401) {
      requireAccessToken();
      throw new Error('Access token required');
    }
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      const msg = data.error || `HTTP ${res.status}`;
      setBannerError(msg);
      throw new Error(msg);
    }
    setBannerError('');
    if (data.snapshot) setSnapshot((prev) => mergeIncomingSnapshot(prev, data.snapshot));
    return data;
  }, [requireAccessToken]);

  const sendAction = useCallback((payload) => postJson('/api/action', payload), [postJson]);
  const sendCommand = useCallback((command) => postJson('/api/command', { command }), [postJson]);

  const uploadTorrent = useCallback(async (file) => {
    if (!file) return;
    const fileBase64 = await readFileAsBase64(file);
    return postJson('/api/add-torrent', { fileName: file.name, fileBase64 });
  }, [postJson]);

  const addMagnet = useCallback((magnet) => postJson('/api/add-torrent', { magnet }), [postJson]);

  return {
    snapshot,
    bannerError,
    needsAccessToken,
    getPairingPath,
    setBannerError,
    sendAction,
    sendCommand,
    uploadTorrent,
    addMagnet
  };
}
