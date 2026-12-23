'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { dispatchWorldCommand } from '@/lib/commands';
import type { WorldCommand, WorldId } from '@/types/universe';

function HoldButton({
  world,
  label,
  hint,
}: {
  world: WorldId;
  label: string;
  hint?: string;
}) {
  const [held, setHeld] = useState(false);

  const start = useCallback(() => {
    setHeld(true);
    dispatchWorldCommand(world, 'hold-start');
  }, [world]);

  const end = useCallback(() => {
    setHeld(false);
    dispatchWorldCommand(world, 'hold-end');
  }, [world]);

  return (
    <button
      type="button"
      className={`act-btn act-hold${held ? ' is-held' : ''}`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start();
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          start();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          end();
        }
      }}
      aria-pressed={held}
      title={hint}
    >
      <span className="hold-dot" aria-hidden="true" />
      {label}
    </button>
  );
}

function ActButton({
  world,
  command,
  payload,
  children,
  active,
}: {
  world: WorldId;
  command: WorldCommand;
  payload?: unknown;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      className={`act-btn${active ? ' is-active' : ''}`}
      onClick={() => dispatchWorldCommand(world, command, payload)}
    >
      {children}
    </button>
  );
}

export function WorldActions({ world }: { world: WorldId }) {
  return (
    <div className="world-actions" role="group" aria-label={`${world} controls`}>
      {world === 'void' && (
        <>
          <HoldButton world="void" label="Hold to collapse" hint="Press and hold, or hold Space" />
          <ActButton world="void" command="reset">Recentre</ActButton>
        </>
      )}

      {world === 'geometria' && (
        <>
          <ActButton world="geometria" command="reset">Reset rings</ActButton>
          <span className="act-note mono">Drag horizontally</span>
        </>
      )}

      {world === 'fractal-worlds' && (
        <>
          <HoldButton world="fractal-worlds" label="Hold to crystallize" hint="At depth seven, press and hold" />
          <ActButton world="fractal-worlds" command="fold">Change fold</ActButton>
          <ActButton world="fractal-worlds" command="reset">Surface</ActButton>
        </>
      )}

      {world === 'hyperspace' && (
        <>
          <ActButton world="hyperspace" command="set-shape" payload={0}>Tesseract</ActButton>
          <ActButton world="hyperspace" command="set-shape" payload={1}>16-cell</ActButton>
          <ActButton world="hyperspace" command="set-shape" payload={2}>24-cell</ActButton>
          <ActButton world="hyperspace" command="project-in">− Projection</ActButton>
          <ActButton world="hyperspace" command="project-out">+ Projection</ActButton>
          <HoldButton world="hyperspace" label="Hold to unfold" hint="Open the projection fully, then hold" />
        </>
      )}

      {world === 'temporal' && (
        <>
          <ActButton world="temporal" command="time-past">−07:13</ActButton>
          <ActButton world="temporal" command="time-now">Now</ActButton>
          <ActButton world="temporal" command="time-future">+07:13</ActButton>
          <ActButton world="temporal" command="freeze">Freeze / release</ActButton>
        </>
      )}

      {world === 'beyond' && (
        <>
          <HoldButton world="beyond" label="Hold to ascend" hint="Scroll, drag upward, or hold" />
          <ActButton world="beyond" command="reset">Return to base</ActButton>
        </>
      )}
    </div>
  );
}
