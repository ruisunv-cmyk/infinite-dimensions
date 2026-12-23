'use client';

import { motion } from 'framer-motion';
import { useUniverseStore } from '@/state/universeStore';

export function ContextLostNotice() {
  const webglAvailable = useUniverseStore((state) => state.webglAvailable);
  const setReadingMode = useUniverseStore((state) => state.setReadingMode);

  if (webglAvailable !== false) return null;

  return (
    <motion.div
      className="context-notice"
      role="alertdialog"
      aria-modal="true"
      aria-label="Renderer interrupted"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
    >
      <div className="context-notice-card">
        <p className="kicker">Renderer interrupted</p>
        <h2>The light has stepped out of the room.</h2>
        <p>
          The graphics context was lost or is unavailable on this device. The universe
          is still readable in full, without the renderer.
        </p>
        <div className="context-notice-actions">
          <button type="button" className="btn-primary" onClick={() => setReadingMode(true)}>
            Continue in Reading Mode <span className="btn-arrow">→</span>
          </button>
          <button type="button" className="btn-quiet" onClick={() => window.location.reload()}>
            Reload the experience
          </button>
        </div>
      </div>
    </motion.div>
  );
}
