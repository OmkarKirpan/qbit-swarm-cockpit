import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Copy, Check, Smartphone, Wifi, Globe } from 'lucide-react';
import { renderQrToCanvas } from '../lib/qr';
import { EASE_OUT, SPRING_SNAPPY } from '../lib/format';

export function PhoneDrawer({ open, endpoints = [], onOpenMobileView }) {
  const port = window.location.port || '4777';
  const list = endpoints.length
    ? endpoints
    : [{
        id: 'local',
        kind: 'lan',
        label: `Local (${window.location.hostname})`,
        url: `${window.location.protocol}//${window.location.hostname}:${port}/mobile`,
        hint: 'Connect Wi-Fi or Ethernet LAN to expose a phone-reachable IPv4 address.'
      }];

  const [selectedId, setSelectedId] = useState(list[0].id);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef(null);

  const activeEp = list.find(e => e.id === selectedId) || list[0];

  useEffect(() => {
    if (open && canvasRef.current) {
      renderQrToCanvas(canvasRef.current, activeEp.url, '#000000', '#ffffff');
    }
  }, [open, activeEp.url]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeEp.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked over non-HTTPS remote IP
    }
  };

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.section
          aria-label="LAN, Hotspot, and Tailscale phone companion links"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
          className="mx-4 mt-3.5 flex flex-col items-start gap-5 rounded-[20px] bg-surface p-5 text-ink md:mx-7 md:flex-row md:items-center"
        >
          <canvas
            ref={canvasRef}
            aria-label="QR code for selected phone companion URL"
            className="shrink-0 rounded-xl"
          />

          <div className="flex min-w-0 flex-col gap-2.5">
            <h2 className="text-[16px] font-medium tracking-[-0.01em]">
              LAN, Hotspot, and Tailscale phone companion
            </h2>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Select network path for phone QR">
              {list.map((ep) => {
                const isSelected = ep.id === activeEp.id;
                const Icon = ep.kind === 'tailscale' ? Globe : ep.kind === 'hotspot' ? Smartphone : Wifi;
                return (
                  <motion.button
                    key={ep.id}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setSelectedId(ep.id)}
                    className={`relative inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
                      isSelected ? 'bg-pill-cyan text-pill-cyan-ink' : 'bg-raised text-muted hover:bg-active hover:text-ink'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="activeQrEndpointPill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-pill-cyan"
                      />
                    )}
                    <Icon size={13} strokeWidth={1.75} className="relative z-10" />
                    <span className="relative z-10">{ep.label}</span>
                  </motion.button>
                );
              })}
            </div>

            <p className="text-[14px] text-muted">{activeEp.hint}</p>

            <div className="flex flex-wrap items-center gap-2.5">
              <code className="rounded-lg bg-raised px-3 py-1.5 text-[13px] text-pill-cyan-ink">
                {activeEp.url}
              </code>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleCopy}
                className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
              >
                {copied ? <Check size={13} strokeWidth={1.75} /> : <Copy size={13} strokeWidth={1.75} />}
                <span>{copied ? 'Copied' : 'Copy URL'}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onOpenMobileView}
                className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
              >
                <Smartphone size={13} strokeWidth={1.75} />
                <span>Open mobile view</span>
              </motion.button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
