'use client';

import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { openArchive } from '@/lib/navigation';
import { useUniverseStore } from '@/state/universeStore';

const EASE = [0.16, 1, 0.3, 1] as const;

export function FragmentToast() {
  const toast = useUniverseStore((state) => state.toast);
  const clearToast = useUniverseStore((state) => state.clearToast);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => clearToast(), 8000);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  if (!toast) return null;

  return (
    <motion.aside
      className="fragment-toast"
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: -14, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.98 }}
      transition={{ duration: 0.55, ease: EASE }}
    >
      <span className="fragment-toast-mark" aria-hidden="true" />
      <div className="fragment-toast-body">
        <p className="kicker">
          Fragment {String(toast.index).padStart(2, '0')} / 06 recovered
        </p>
        <p className="fragment-toast-title">{toast.title}</p>
      </div>
      <button
        type="button"
        className="fragment-toast-btn"
        onClick={() => {
          clearToast();
          openArchive();
        }}
      >
        Archive <span aria-hidden="true">→</span>
      </button>
    </motion.aside>
  );
}
