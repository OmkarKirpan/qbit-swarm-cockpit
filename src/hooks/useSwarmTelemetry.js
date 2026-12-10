import { useState, useEffect, useCallback } from 'react';

export function useSwarmTelemetry() {
  const [snapshot, setSnapshot] = useState(null);
  const [bannerError, setBannerError] = useState('');

  useEffect(() => {
    let active = true;
    let es = null;
    let retryTimer = null;

    fetch('/api/snapshot')
      .then(r => r.json())
      .then(data => {
        if (active) setSnapshot(data);
      })
      .catch(() => {
        if (active) setBannerError('Connecting to Swarm Cockpit telemetry server…');
      });

    const connect = () => {
      es = new EventSource('/api/stream');
      es.onmessage = (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          setSnapshot(parsed);
          setBannerError('');
        } catch {
          // ignore malformed frame
        }
      };
      es.onerror = () => {
        es.close();
        if (active) {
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
  }, []);

  const postJson = useCallback(async (url, payload) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      const msg = data.error || `HTTP ${res.status}`;
      setBannerError(msg);
      throw new Error(msg);
    }
    setBannerError('');
    if (data.snapshot) setSnapshot(data.snapshot);
    return data;
  }, []);

  const sendAction = useCallback((payload) => postJson('/api/action', payload), [postJson]);
  const sendCommand = useCallback((command) => postJson('/api/command', { command }), [postJson]);

  const uploadTorrent = useCallback(async (file) => {
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return postJson('/api/add-torrent', { fileName: file.name, fileBase64: btoa(binary) });
  }, [postJson]);

  const addMagnet = useCallback((magnet) => postJson('/api/add-torrent', { magnet }), [postJson]);

  return {
    snapshot,
    bannerError,
    setBannerError,
    sendAction,
    sendCommand,
    uploadTorrent,
    addMagnet
  };
}
