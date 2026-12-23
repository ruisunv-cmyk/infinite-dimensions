'use client';

import { useEffect, useRef } from 'react';
import type { WorldCommand, WorldId } from '@/types/universe';

const EVENT_NAME = 'id:command';

interface CommandDetail {
  world: WorldId;
  command: WorldCommand;
  payload?: unknown;
}

export function dispatchWorldCommand(
  world: WorldId,
  command: WorldCommand,
  payload?: unknown,
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<CommandDetail>(EVENT_NAME, {
      detail: { world, command, payload },
    }),
  );
}

export function useWorldCommand(
  world: WorldId,
  handler: (command: WorldCommand, payload?: unknown) => void,
): void {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<CommandDetail>).detail;
      if (!detail || detail.world !== world) return;
      handlerRef.current(detail.command, detail.payload);
    };
    window.addEventListener(EVENT_NAME, listener);
    return () => window.removeEventListener(EVENT_NAME, listener);
  }, [world]);
}
