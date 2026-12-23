# INFINITE DIMENSIONS

**Beyond space. Beyond form. Beyond existence.**

An interactive digital universe in six worlds, built as one continuous space. A single persistent
WebGL canvas holds every scene; the interface around it is editorial, quiet and architectural.

- **Threshold** (`/`) — a dark horizon, a seam of silver light, and a ring suspended above the dark.
- **The Nexus** (`/nexus`) — six monolith gates around a still point. Orbit, focus a gate, enter.
- **01 The Void** (`/worlds/void`) — hold the ring until it collapses into a horizon.
- **02 Geometria** (`/worlds/geometria`) — rotate three rings until their marks meet the seam.
- **03 Fractal Worlds** (`/worlds/fractal-worlds`) — descend to depth seven, then hold the fold.
- **04 Hyperspace** (`/worlds/hyperspace`) — open the 4D projection fully, then hold the unfolding.
- **05 Temporal** (`/worlds/temporal`) — travel to −07:13 and remain there.
- **06 Beyond** (`/worlds/beyond`) — ascend until the bridge completes, and cross.
- **The Archive** (`/archive`) — six fragments, one per world, found by doing, kept in this browser.
- **The Between** — the epilogue, unlocked when all six fragments are recovered.

## Running

```bash
npm install
npm run dev        # http://localhost:3000 (dev server, any base path)
npm run build      # static export to ./out — no Node server needed
npm run preview    # serve ./out the way GitHub Pages does (after building with a base path)
npm run typecheck
npm run lint
```

To preview the exact GitHub Pages build locally:

```bash
# Git Bash / macOS / Linux — the base path must be set at build time
NEXT_PUBLIC_BASE_PATH=/infinite-dimensions npm run build
npm run preview    # http://localhost:4173/infinite-dimensions/
```

(There is no `next start` any more: `output: 'export'` produces static files only.)

## Deployment (GitHub Pages)

The site is published for free with GitHub Pages — no Vercel or other host required.

- `.github/workflows/deploy-pages.yml` builds the site on every push to `main` and deploys `./out`
  with the official Pages actions (`configure-pages` → `upload-pages-artifact` → `deploy-pages`).
- `next.config.ts` uses `output: 'export'`, so the build is plain HTML/CSS/JS. The workflow passes the
  Pages base path (`/infinite-dimensions` for a project site, empty for a user site or custom domain)
  as `NEXT_PUBLIC_BASE_PATH`; `next.config.ts` applies it as `basePath`, and `src/lib/navigation.ts`
  prefixes `history.pushState` URLs with the same value. `<Link>` and `usePathname()` handle it
  automatically.
- **One-time repository setting:** Settings → Pages → Build and deployment → Source =
  **GitHub Actions**. (The repository must be public on the free plan.)
- Live URL: <https://ruisunv-cmyk.github.io/infinite-dimensions/>
- Deep links work because every route is exported as its own HTML file (`/nexus` → `nexus.html`,
  `/worlds/void` → `worlds/void.html`); unknown paths are served `404.html`, which opens the
  "Signal lost" page in the reading layer. `public/.nojekyll` is shipped so no file is post-processed.
- Pushing to `main` redeploys automatically; the workflow can also be run manually from the Actions
  tab.

## Controls

| Context | Input |
| --- | --- |
| Any world | Pointer move, drag, scroll, and the on-screen controls |
| Threshold | Scroll or drag up to approach the seam |
| Nexus | Drag to orbit · scroll to move closer · hover/click a gate · `1`–`6` enter a world · `Enter` enters the focused gate |
| Void | Hold the canvas, `Space`, or the hold button to collapse · drag to drift · scroll to zoom |
| Geometria | Drag horizontally (or `←`/`→`, `A`/`D`) to rotate the rings · scroll to walk |
| Fractal Worlds | Drag to orbit · scroll (or `W`/`S`) to descend · click / `Space` / "Change fold" to change the rule |
| Hyperspace | Drag to turn the XW and YZ planes · scroll or `[` `]` to change projection · click to cycle the polytope |
| Temporal | Drag horizontally (or `←`/`→`) to move through time · `Space` freezes the moment |
| Beyond | Scroll, drag upward, or hold to ascend |
| Global | `M` toggles sound · `Esc` closes overlays · **Index** opens navigation, rendering quality and Reading Mode |

Every 3D interaction has an equivalent button in the world console, so each world can be completed
with touch, keyboard or pointer alone.

## Architecture

```
src/
  app/            App Router pages (server components) + global design-system stylesheet
  experience/     ExperienceRoot, persistent canvas, SceneDirector, TransitionVeil, WorldEffects, QualityProbe
  worlds/         One folder per scene (threshold, nexus, void, geometria, fractal-worlds, hyperspace, temporal, beyond)
  ui/             EntryGate, TopBar, WorldOverlay, WorldActions, IndexOverlay, ArchiveOverlay,
                  EpilogueOverlay, FinaleOverlay, FragmentToast, ContextLostNotice, Chrome, Reading UI
  three/          GLSL chunks, input/entrance/telemetry hooks, disposable-resource helper
  state/          Zustand stores: universe (transient), settings (persisted), discovery (persisted)
  lib/            navigation, command bus, fragment unlocking
  audio/          Procedural Web Audio engine (no audio files)
  content/        Worlds, scenes and fragment texts — the typed source of truth
  design-system/  Palette, type scale, motion tokens
  types/          Shared domain types
```

- **One canvas, many scenes.** `UniverseCanvas` mounts a single R3F `Canvas`. `SceneDirector` swaps the
  mounted scene from `displayedWorld` in the universe store; each scene owns its geometry, shaders and
  frame loop and disposes what it creates.
- **Navigation is a state machine.** `navigateTo()` calls `requestNavigation()` and pushes the URL with
  `history.pushState`. `TransitionVeil` runs a GSAP timeline: veil in, seam opens, `swapWorld()` at
  0.66 s, seam expands, `finishTransition()` at 1.42 s. Back/forward is synced from `usePathname`.
- **Input is a shared ref.** `useWorldInput()` collects pointer, wheel and key state into one mutable
  ref consumed by each scene's `useFrame`; DOM buttons talk to scenes through a typed window
  `CustomEvent` command bus (`useWorldCommand` / `dispatchWorldCommand`).
- **Procedural first.** Every surface, light, particle field and sound is generated at runtime — GLSL
  shaders for the seam, dust, apertures, portal, rings and the raymarched Mandelbox; oscillators and
  filtered noise for the score. No textures, models or audio files are shipped.
- **Quality tiers.** Auto / High / Balanced / Low. Auto detects a starting tier from device hints and
  `QualityProbe` downgrades if measured frame time is poor. Low disables post-processing and swaps the
  Fractal raymarch for a lightweight crystal lattice.
- **Reading Mode.** Every route is also a server-rendered article in `#reading-layer` (hidden until
  Reading Mode is on). The same content is visible without JavaScript, and Reading Mode is the
  fallback whenever WebGL is unavailable or the context is lost.
- **Persistence.** Recovered fragments and settings (quality, sound, volume) persist in `localStorage`.
- **Reduced motion.** `prefers-reduced-motion` disables DOM animation/transition durations and stops
  ambient auto-rotation in the Nexus, Hyperspace, Temporal and Fractal scenes; interaction still works.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript (strict) · React Three Fiber 9 · Three.js
0.187 · Drei · `@react-three/postprocessing` · GSAP 3 · Framer Motion · Zustand · Tailwind CSS v4
(preflight + custom design-system CSS) · `next/font` (Instrument Serif, Manrope, IBM Plex Mono).

## Notes

- `three` is pinned to `0.187.x` because `postprocessing@6.39` requires `< 0.188.0`.
- All routes are statically prerendered and exported (`/`, `/nexus`, `/archive`, six
  `/worlds/[world]` pages, plus `404.html`).
- Unknown routes render the 404 page inside the reading layer, so a mistyped or stale URL always
  explains itself instead of silently landing on the Threshold.
- `docs/architecture-proposal.md` holds the original architecture proposal and design rationale.
