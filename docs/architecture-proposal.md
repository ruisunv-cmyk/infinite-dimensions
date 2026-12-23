# INFINITE DIMENSIONS

## Architecture and Implementation Proposal

**Status:** Proposal for approval. No application code has been written.
**Prepared:** 23 December 2026
**Scope of this document:** Requirements analysis, technical architecture, design system, folder structure, dependency choices, 3D and interaction architecture, phased delivery plan, risks, and performance constraints.

---

## 1. Executive summary

INFINITE DIMENSIONS is a single, persistent real-time environment with seven spatial states: Threshold (homepage), The Nexus, and six worlds. It is not seven separate 3D pages. The architecture is built around one WebGL canvas that survives navigation, one explicit transition state machine, and self-contained world modules that plug into a typed registry.

Five decisions define the build:

1. **One persistent canvas in the root layout.** Scenes are swapped inside the canvas, never by mounting a new renderer per route.
2. **URL is the location; a state machine owns the transition.** Navigation updates the route immediately, while the director keeps the old world visible until the exit choreography finishes, then swaps behind a veil and enters the next world.
3. **Procedural-first 3D.** Geometry is generated in code, repeated elements are instanced, and the look is created with authored GLSL, lighting logic, and particles rather than heavy GLTF downloads. Any texture or model added later must justify its bytes.
4. **DOM for interface, WebGL for atmosphere.** Typography, menus, hints, and accessible content live in the DOM. The canvas is treated as an `aria-hidden` visual layer; it is never the only route to navigation or information.
5. **Quality is tiered per world.** Every world declares a performance budget and implements high, balanced, and low render paths. Fractal Worlds has a distinct non-raymarched fallback path so low-tier devices get the same interaction, not a disabled feature.

The build is divided into the six phases from the brief, with an additional vertical-slice gate inside Phase 4: **The Void ships first as the reference world**. The remaining five worlds are not started until The Void passes visual, interaction, performance, and memory review.

Indicative effort for one senior creative developer is **about 12 weeks** from kickoff. A two-person team (3D plus UI/audio) can compress the middle phases, but integration and art review remain on the critical path. Public launch happens only after all six worlds and the Nexus are complete.

---

## 2. Requirements analysis

### 2.1 What must be true

- **Artistic identity:** abstract, monumental, surreal, minimalist, architectural, experimental, immersive. The first impression must read as a contemporary digital art installation, not a product site or a game menu.
- **Functional interaction:** every pointer, drag, hold, scroll, keyboard, and audio control changes world state, reveals content, moves the camera, or unlocks a discovery. Decorative-only motion is not counted as interaction.
- **Structural modularity:** rendering, scene management, UI, animation, interaction, audio, state, and content are separate concerns with explicit boundaries.
- **World independence:** each world owns its visual language, scene graph, interaction mechanics, sound profile, quality budget, and discovery trigger.
- **Production quality:** real loading states, real error handling, real mobile behavior, accessibility, performance budgets, automated checks, and no placeholder routes presented as finished features.

### 2.2 Non-goals for v1

- No user accounts, database, CMS, multiplayer, leaderboards, or server-side personalization.
- No game engine, physics engine, or heavy post-processing stack.
- No generic page-scroll layout inside worlds. Worlds are full-viewport spatial experiences; editorial content is delivered through overlays, the archive, and Reading Mode.
- No public release of partial worlds. Preview builds stay internal until a world passes its gate.

### 2.3 Working assumptions

| Topic | Assumption | Can be changed before Phase 1 |
| --- | --- | --- |
| Language | English-first experience and editorial copy; no localization in v1 | Yes |
| Backend | None. Static generation plus versioned `localStorage` for discoveries and settings | Yes |
| Graphics | WebGL2 baseline. Reading Mode and a static editorial fallback cover unsupported or failed contexts | No, unless a different fallback is requested |
| Toolchain | Node 22 LTS, npm 10 (both verified locally), Git | Yes |
| Audio | Procedural Web Audio soundscapes, no commissioned stems required | Yes |
| Launch scope | Threshold, Nexus, six worlds, Archive, epilogue | Yes |
| Deployment | Vercel by default; static-first output remains portable to a CDN or container host | Yes |

---

## 3. Architecture at a glance

```text
                          ┌──────────────────────────────────────────────┐
                          │  Next.js App Router (server-rendered pages)  │
                          │  metadata · semantic content · Reading Mode  │
                          └──────────────────────┬───────────────────────┘
                                                 │ hydrates client islands
                          ┌──────────────────────▼───────────────────────┐
                          │              Experience shell                │
                          │  persistent DOM chrome · Framer Motion UI    │
                          │  EntryGate · IndexOverlay · TransitionVeil   │
                          └───────────────┬──────────────────────────────┘
                                          │ navigateTo / state
                          ┌───────────────▼──────────────────────────────┐
                          │              Scene director                  │
                          │  transition state machine · preload queue    │
                          │  active world swap · route/history sync      │
                          └───────────────┬──────────────────────────────┘
                                          │ mounts exactly one world
        ┌─────────────────────────────────▼─────────────────────────────────┐
        │                  Persistent WebGL canvas (R3F)                    │
        │  SceneDirector → WorldRoot → CameraRig + world content + Effects  │
        │  shared systems: InputManager · particles · light · portals       │
        │  quality director · disposal registry · context recovery          │
        └───────────────────────────────────────────────────────────────────┘
                                          │ state subscriptions / events
        ┌─────────────────────────────────▼─────────────────────────────────┐
        │  Runtime stores (Zustand)  ·  AudioEngine (Web Audio)  ·  Storage  │
        └───────────────────────────────────────────────────────────────────┘
```

### 3.1 Core architectural decisions

| ID | Decision | Rationale |
| --- | --- | --- |
| ADR-01 | One persistent `<Canvas>` in the root layout | Eliminates renderer churn, preserves GPU state and audio continuity, makes spatial transitions possible without a reload |
| ADR-02 | Route-driven location plus an explicit transition state machine | Deep links and browser history work, while cinematic timing is not left to React mount/unmount timing |
| ADR-03 | One active world at a time, with the next world preloaded | Keeps draw calls, memory, and shader compilation bounded; avoids hidden scenes still consuming frames |
| ADR-04 | Procedural geometry and shaders first | Lower download weight, sharper scale independence, easier art direction, fewer asset pipeline risks |
| ADR-05 | Primary UI in DOM, not in-canvas text | Crisp editorial typography, real focus management, accessibility, and simple responsive behavior |
| ADR-06 | URL, stores, and frame refs have separate jobs | Shareable location in the URL, low-frequency UI state in Zustand, per-frame values in mutable refs. No per-frame React renders |
| ADR-07 | GSAP animates plain parameter objects, not Three objects directly | R3F's single loop remains the only writer to the scene graph; no competing tickers or double updates |
| ADR-08 | Per-world effects graph, no global post stack | Each world pays only for the effects it needs; low tiers can drop passes cleanly |
| ADR-09 | Reading Mode is a first-class path, not an error page | Accessibility, low-power devices, WebGL failure, and SEO all use the same authored content |
| ADR-10 | No physics engine and no shadow maps | Interactions are authored and deterministic; procedural lighting and volumetric cones give better art control at a fraction of the cost |

---

## 4. Technology stack and dependencies

Versions are pinned in Phase 1 after a short compatibility spike. The pairing that matters most is React 19 with React Three Fiber v9 (or the current stable R3F line compatible with the chosen React version). Do not mix major versions from different generations.

### 4.1 Runtime dependencies

| Layer | Package | Role and notes |
| --- | --- | --- |
| Framework | `next` (App Router), `react`, `react-dom` | Routing, metadata, static generation, server-rendered editorial content |
| Language | `typescript` (strict) | Contracts for manifests, world props, stores, and events |
| 3D runtime | `three`, `@react-three/fiber` | Renderer, scene graph, frame loop, React integration |
| 3D helpers | `@react-three/drei` | Only specific helpers that earn their bytes: asset loading, instancing utilities, `PerformanceMonitor` reference. Avoid barrel imports |
| Post-processing | `@react-three/postprocessing`, `postprocessing` | Per-world `EffectComposer` graphs: SMAA, bloom, grain, vignette, optional depth of field |
| Cinematic animation | `gsap`, `@gsap/react` | Transition timelines, entry choreography, camera path progress, reveals. Use `useGSAP` and contexts for cleanup |
| UI animation | `framer-motion` | DOM chrome, overlays, index transitions, presence, reduced-motion variants |
| Styling | `tailwindcss` (v4, CSS-first tokens) | Utility layout and responsive behavior; design tokens via CSS variables and `@theme` |
| State | `zustand` | Small runtime stores with selectors; no context re-render cascades |
| Validation | `zod` | Validate world manifests at test/build time and persisted storage payloads at runtime |
| Math helpers | `maath` | Damping and easing utilities used inside the frame loop |
| Class utilities | `clsx`, `tailwind-merge` | Conditional class composition for primitives |
| Audio | Web Audio API (no library) | Small custom `AudioEngine`; procedural drones, filtered noise, synthesized reverb impulse, bus crossfades |

Deliberately excluded: physics engines, state machines libraries (the transition machine is small enough to own and test), icon packs, UI kits, analytics SDKs, smooth-scroll libraries, glTF loaders unless an asset requires them, and CSS-in-JS runtimes.

### 4.2 Development and quality tooling

| Tool | Purpose |
| --- | --- |
| ESLint, Prettier | Static quality and formatting |
| Vitest, React Testing Library | Unit tests for math, stores, manifest validation, state machine, discovery rules |
| Playwright, `@axe-core/playwright` | Navigation, keyboard, overlay, fallback, reduced-motion, and basic accessibility smoke tests |
| Lighthouse CI | Lab budgets for performance, accessibility, best practices, SEO |
| `size-limit`, `@next/bundle-analyzer` | Enforce shell and per-world JavaScript budgets |
| GitHub Actions | Typecheck, lint, unit, build, bundle budget, Playwright smoke, Lighthouse on preview |

### 4.3 Shader authoring

GLSL lives in typed string modules (`.glsl.ts`) with shared chunks composed by small template functions. This avoids bundler-specific raw loader configuration and keeps shaders type-checked and testable. Shared chunks cover noise, fbm, curl noise, fresnel, fog, and volumetric helpers. If shader volume grows substantially in Phase 4, a build-time `.glsl` loader can be added behind a single import boundary without touching world code.

---

## 5. Project folder structure

```text
infinite-dimensions/
├─ src/
│  ├─ app/
│  │  ├─ layout.tsx                 # fonts, metadata, providers, persistent canvas + chrome
│  │  ├─ page.tsx                   # Threshold (homepage) metadata + semantic content
│  │  ├─ nexus/page.tsx             # Nexus metadata + semantic content
│  │  ├─ worlds/[world]/page.tsx    # generateStaticParams, metadata, semantic content
│  │  ├─ archive/page.tsx           # discovered fragments and epilogue status
│  │  ├─ not-found.tsx
│  │  ├─ globals.css                # Tailwind import, design tokens, base layer
│  │  └─ opengraph-image.tsx        # generated share image
│  ├─ design-system/
│  │  ├─ tokens.ts                  # palette, type scale, spacing, motion constants for TS/WebGL
│  │  ├─ tokens.css                 # same tokens as CSS custom properties and @theme mapping
│  │  ├─ typography.tsx             # Display, Body, Label, Kicker components
│  │  ├─ motion.ts                  # shared easings, durations, Framer variants
│  │  └─ primitives/                # Button, Rule, Panel, VisuallyHidden, FocusRing
│  ├─ experience/
│  │  ├─ ExperienceRoot.tsx         # client boundary: providers, canvas, persistent chrome
│  │  ├─ canvas/
│  │  │  ├─ UniverseCanvas.tsx      # single R3F Canvas, context-loss handling, fallback
│  │  │  └─ rendererSettings.ts     # gl flags, tone mapping, color space, DPR policy
│  │  ├─ director/
│  │  │  ├─ SceneDirector.tsx       # selects active world, Suspense boundary, preload hooks
│  │  │  ├─ transitionMachine.ts    # pure state machine and event types
│  │  │  ├─ TransitionOrchestrator.ts # GSAP timelines, route sync, cancellation tokens
│  │  │  └─ preloadQueue.ts         # idle/hover scene preloading and warm-up
│  │  └─ quality/
│  │     ├─ QualityDirector.tsx     # frame-time sampling, tier changes with hysteresis
│  │     └─ tiers.ts                # high / balanced / low capability table
│  ├─ worlds/
│  │  ├─ registry.ts                # typed world registry and lazy scene imports
│  │  ├─ types.ts                   # WorldManifest, WorldSceneProps, InteractionSpec, etc.
│  │  ├─ shared/                    # WorldRoot, WorldPortal, DiscoveryTrigger, WorldEffects
│  │  ├─ threshold/                 # scene + manifest for the homepage
│  │  ├─ nexus/                     # six-gate navigation environment
│  │  ├─ void/
│  │  ├─ geometria/
│  │  ├─ fractal-worlds/
│  │  ├─ hyperspace/
│  │  ├─ temporal/
│  │  └─ beyond/
│  ├─ three/
│  │  ├─ core/                      # CameraRig, SceneBoundary, DisposalRegistry, frame priorities
│  │  ├─ input/                     # InputManager and pointer/drag/wheel/keyboard hooks
│  │  ├─ systems/                   # ParticleField, VolumetricCone, PortalMembrane, InstancedLattice
│  │  ├─ materials/                 # shader material wrappers and uniform helpers
│  │  ├─ shaders/
│  │  │  ├─ chunks/                 # noise, fbm, fresnel, fog, volumetric helpers
│  │  │  └─ worlds/                 # world-specific vertex/fragment modules
│  │  └─ utils/                     # seeded random, curves, geometry builders, math
│  ├─ audio/
│  │  ├─ AudioEngine.ts             # context lifecycle, buses, crossfades, suspend/resume
│  │  ├─ profiles.ts                # procedural soundscape definitions per world
│  │  └─ useAudioDirector.ts        # store/event subscriptions, no React re-renders in audio graph
│  ├─ state/
│  │  ├─ universeStore.ts           # displayedWorld, targetWorld, transition, chrome visibility
│  │  ├─ settingsStore.ts           # quality, audio, Reading Mode, reduced-motion override
│  │  └─ discoveryStore.ts          # fragments, epilogue unlock, persistence
│  ├─ ui/
│  │  ├─ chrome/                    # TopBar, WorldTitle, InteractionHint, SoundToggle, QualityMenu
│  │  ├─ overlays/                  # EntryGate, IndexOverlay, ArchiveOverlay, TransitionVeil
│  │  ├─ fallback/                  # ReadingMode, NoWebGLNotice, ContextLostNotice
│  │  └─ providers/                 # client providers, reduced-motion sync, storage hydration
│  ├─ content/
│  │  ├─ site.ts                    # site title, statements, credits, metadata defaults
│  │  └─ fragments.ts               # fragment copy, hints, archive entries
│  ├─ lib/
│  │  ├─ storage.ts                 # versioned, Zod-validated localStorage adapter
│  │  ├─ analytics.ts               # optional privacy-first event facade, disabled by default
│  │  └─ cn.ts
│  └─ types/
├─ public/
│  ├─ fonts/                        # self-hosted woff2 subsets
│  ├─ audio/                        # empty for v1 unless optional stems are approved
│  └─ textures/                     # only if a justified KTX2 texture is added
├─ tests/
│  ├─ unit/                         # state machine, stores, manifest, math, discovery
│  ├─ e2e/                          # navigation, keyboard, fallback, reduced motion
│  └─ visual/                       # fixed-seed/fixed-time snapshots where WebGL is available
├─ docs/
│  ├─ architecture-proposal.md
│  ├─ world-bible.md                # Phase 1 onward: canonical art direction per world
│  ├─ performance.md                # budgets, profiles, device results
│  └─ qa-matrix.md                  # browsers, devices, tiers, known issues
├─ next.config.ts
├─ tsconfig.json
├─ eslint.config.mjs
├─ package.json
└─ README.md
```

### 5.1 Import boundaries

- `worlds/*` may import from `three/*`, `worlds/shared`, `state/*` selectors, `audio/*` event types, and `design-system/tokens`. A world never imports another world.
- `three/*` never imports from `ui/*` or `worlds/*`. It is a reusable engine layer.
- `ui/*` never imports Three.js or R3F. DOM chrome communicates through stores and the navigation API.
- `experience/*` is the only layer that connects the canvas, the director, the router, and the UI.
- `app/*` stays server-first. Only `ExperienceRoot` and explicit client controls are client components.

These rules are enforced by review and, where practical, ESLint import restrictions.

---

## 6. Design system

### 6.1 Visual thesis

The interface is an architectural publication wrapped around a monumental 3D space. Surfaces are nearly black, typography is precise and editorial, and almost the entire frame is given to negative space and scale. Accent colors appear as light, wayfinding, and discovery signals, never as decoration.

**Guardrails**

- At least half of any world frame should read as deep negative space.
- One dominant focal structure per world; supporting elements are subordinate in scale and contrast.
- One conceptual light source per world, with volumetric atmosphere built from additive cones, shader fog, and particle depth fade.
- No stock nebula imagery, neon grids, lens flares, cyberpunk HUDs, glassmorphism card stacks, gradient buttons, or generic sci-fi display fonts.
- Bloom is restricted to thin emissive seams and portal membranes; the threshold is set high enough that ordinary surfaces stay crisp.
- Motion is slow, weighty, and deliberate. Ambient loops run over 20 to 60 seconds. No bounce, rubber-band, or confetti-style easing.

### 6.2 Color tokens

| Token | Hex | Role |
| --- | --- | --- |
| Obsidian | `#050608` | Primary background, deepest void |
| Graphite 900 | `#101216` | Panel and atmospheric base |
| Graphite 700 | `#1B1F26` | Raised surfaces, hairline separation |
| Silver white | `#ECEAE4` | Primary type, key light, brightest geometry |
| Silver muted | `#A6AAB3` | Secondary text and metadata; accessible on obsidian |
| Muted blue | `#6C8CA6` | Distance, cold atmosphere, The Void and Fractal Worlds |
| Amethyst | `#7E6BB3` | Hyperspace, Fractal Worlds, Beyond shadows |
| Pale jade | `#A9C6B6` | Geometria, Temporal, subtle life and growth signals |
| Champagne | `#C9B58C` | Rare accent: focus, discovery, Threshold seam, Temporal and Beyond highlights |

Usage ratio: roughly 70% obsidian and graphite, 20% silver family, 10% accents combined. Accent text is only used on obsidian where contrast passes WCAG AA; body copy uses silver white or silver muted.

CSS variables in `tokens.css` and constants in `tokens.ts` are kept in parity by a unit test. WebGL reads the TS constants; DOM reads CSS variables.

### 6.3 Typography

| Role | Typeface | Usage |
| --- | --- | --- |
| Display | Instrument Serif (regular, italic) | Monumental titles, world names, curatorial pull quotes. Sizes from `clamp(3.25rem, 9vw, 9.5rem)`, line-height 0.88 to 0.95, tracking -0.02em |
| Body and UI | Manrope variable | Paragraphs, controls, hints, navigation. Body 16 to 18px, line-height 1.6, max 58ch; UI 12 to 14px |
| Metadata | IBM Plex Mono (400, 500) | Index numbers, coordinates, interaction hints, status labels. 11 to 12px, tracking 0.16em to 0.2em |

All three are open-license and self-hosted as woff2 subsets in `public/fonts` through `next/font/local`. No runtime request is made to a third-party font service. Display and body fonts are preloaded; metadata is not. World names may appear as uppercase wordmarks, as in the brief; body copy never uses all caps.

### 6.4 Layout and spacing

- 12-column grid, 8px baseline unit.
- Desktop: max content width 1440px, side margins `clamp(24px, 4vw, 64px)`, 24px gutters. Mobile: 20px margins, 16px gutters.
- HUD occupies the edges and corners. The central 60% of the frame is reserved for the world.
- Overlays use hairline borders (`1px` at 12 to 18% silver), flat graphite surfaces, and no backdrop blur except a single functional dim layer. Mobile safe-area insets are respected.
- Z-index order: canvas (0), atmosphere overlays (10), HUD (20), index and archive overlays (30), entry gate (40), transition veil (50). No arbitrary z-index values outside these layers.

### 6.5 Motion tokens

| Token | Value | Use |
| --- | --- | --- |
| `ease-out-expo` | `cubic-bezier(0.16, 1, 0.3, 1)` | Reveals, overlays, entry text |
| `ease-in-out-arch` | `cubic-bezier(0.76, 0, 0.24, 1)` | Camera travel, veils, exits |
| `duration-micro` | 180ms | Hover, focus, toggle feedback |
| `duration-ui` | 420ms | Menus and panels |
| `duration-reveal` | 900ms | Title and text reveals |
| `duration-cinematic` | 1800 to 2800ms | Full world transition, including exit, swap, and entry |
| `duration-reduced` | 300 to 500ms | Crossfade replacement under reduced motion |

Rules: GSAP owns cinematic sequences, Framer Motion owns DOM presence and overlay transitions, and CSS owns simple hover and focus states. No property is animated by two systems at once. Under `prefers-reduced-motion`, camera travel, parallax, auto-orbit, and hold-to-collapse animations are replaced by crossfades and static final states.

### 6.6 Core UI components

- **EntryGate:** real preload progress, title, sound-on confirmation, Enter action. No fake percentage.
- **TopBar:** wordmark, current location, Index trigger, sound toggle, quality menu. Minimal on mobile, collapsible into a single control.
- **WorldTitle:** index, name, epithet, one-line thesis. Animated on entry, never blocks the focal structure.
- **InteractionHint:** one concise hint per world, fades after first successful interaction, can be recalled from the Index.
- **IndexOverlay:** persistent, keyboard-navigable list of Threshold, Nexus, six worlds, Archive. Works as the accessible alternative to spatial navigation.
- **ArchiveOverlay / Archive page:** found fragments with full text; undiscovered fragments appear as honest "signal unresolved" entries, not fake content.
- **TransitionVeil:** DOM and shader veil driven by the transition state machine.
- **QualityMenu:** Auto, High, Balanced, Low, Reading Mode.
- **ReadingMode:** static editorial rendering of the same world content, with no canvas required.

---

## 7. Universe architecture

### 7.1 Experience map

```text
  /                  /nexus                    /worlds/[world]                 /archive
  Threshold  ──────►  The Nexus  ─────────────►  01 The Void        ─────┐
  (entry)             six gates                02 Geometria             │
                          ▲                    03 Fractal Worlds        ├──► six fragments
                          │                    04 Hyperspace            │    + epilogue gate
                          └──────────────────── 05 Temporal             │
                                               06 Beyond           ─────┘
                                                    │
                                                    ▼ (6 of 6 fragments)
                                              The Between
                                        (epilogue chamber, not a seventh world)
```

Routes: `/`, `/nexus`, `/worlds/void`, `/worlds/geometria`, `/worlds/fractal-worlds`, `/worlds/hyperspace`, `/worlds/temporal`, `/worlds/beyond`, `/archive`. All are statically generated.

### 7.2 The worlds

Each world is a complete spatial composition with its own camera behavior, geometry system, material logic, interaction verb, hidden discovery, and sound profile.

#### Threshold — homepage

- **Identity:** a vast obsidian horizon with a single vertical seam of silver light, a suspended ring, and drifting dust. Monumental title set into the negative space. Palette: obsidian, silver, a trace of champagne.
- **Scene:** one hero composition, low geometry count, shader-driven haze, GPU particle field, additive light seam.
- **Interaction:** pointer parallax shifts the camera by a few tenths of a unit; hold or scroll pushes toward the seam; Enter button triggers the same camera push. EntryGate progress reflects actual font, scene module, shader compile, and audio-engine readiness.
- **Exit:** camera passes through the seam; Nexus assembles out of the same light. Audio starts only after the Enter gesture.

#### The Nexus — navigation environment

- **Identity:** a circular amphitheatre of six suspended monolith gates around a central oculus. Each gate carries a membrane shader seeded from its world's palette and a single engraved numeral. Palette: obsidian and silver with restrained world accents; champagne for the core.
- **Scene:** six portal assemblies, shared ring architecture, ambient dust, per-gate shader uniforms, audio zones.
- **Interaction:** drag to orbit, wheel or pinch to move between gates, hover or focus to raise a gate's membrane and reveal its label, click or Enter to navigate. Keys 1 to 6 select a gate, arrows move focus, Esc opens the Index.
- **Navigation:** all navigation routes through one `navigateTo` API, so portals, Index links, pager controls, and keyboard shortcuts share the same transition behavior.
- **Hidden layer:** when all six fragments are found, a seventh aperture, The Between, becomes visible at the center. Before that, it is genuinely absent, not a locked button.

#### 01. The Void

- **Thesis:** what remains when form, light, and distance are removed.
- **Visual identity:** an obsidian plane meeting a faint horizon; a tall black monolith with a thin silver rim; a suspended ring that reads as an eclipse; slow dust. Palette: obsidian, graphite, muted blue, silver.
- **Scene architecture:** low-poly monolith and ring, fresnel rim material, 24k to 30k GPU points, additive horizon haze, no post effects beyond SMAA, grain, and a restrained vignette.
- **Core interaction:** pointer movement acts as a gravity lens on the dust field; hold collapses the ring into a horizon line while the dust accelerates inward; release restores it. Drag drifts the camera laterally within a narrow arc.
- **Discovery:** hold the collapse for three seconds; the seam opens and reveals Fragment 01, "The First Silence."
- **Audio:** sub drone, filtered noise bed, sparse metallic resonance; filter opens as the ring collapses.

#### 02. Geometria

- **Thesis:** order as a physical weight; architecture as a instrument that measures light.
- **Visual identity:** a colossal receding colonnade of stacked slabs and arches, pale jade light shafts crossing a graphite floor, three suspended silver rings in front of the arcade. Palette: graphite, silver, pale jade, champagne.
- **Scene architecture:** merged and instanced slabs and arches, procedural floor reflections faked in shader, additive volumetric cones with depth fade, three rotating ring assemblies with index marks. No shadow maps.
- **Core interaction:** drag rotates the three rings around the central axis; wheel or vertical drag dollies the camera along the colonnade; the rings emit soft tones as their index marks pass the light seam.
- **Discovery:** align all three index marks with the seam; a slab slides aside to reveal a light-filled aperture and Fragment 02, "The Measured Light."
- **Audio:** low stone-like pulses, a sine-based choral pad, mechanical resonance tied to ring angle.

#### 03. Fractal Worlds

- **Thesis:** the infinite repeating inside the finite; depth as a place.
- **Visual identity:** a bottomless recursive crystalline corridor, shifting between blue shadow and amethyst interior light. Palette: obsidian, muted blue, amethyst, silver.
- **Scene architecture:** two render paths behind one interaction contract. High tier uses a full-screen raymarched fractal fold (Mandelbox/Kleinian family) rendered to a 0.5 to 0.75 resolution target and upscaled, with iteration and step counts set by quality tier. Balanced uses reduced steps and resolution. Low tier uses an instanced recursive crystal lattice with the same depth and fold parameters. Both paths produce the same discovery state.
- **Core interaction:** drag orbits the fold; wheel dives through depth levels 0 to 8; click or Space toggles the fold mode; depth changes drive geometry scale, released particles, and audio voices.
- **Discovery:** reach depth 7 and hold to crystallize the view, revealing Fragment 03, "The Smaller Infinite."
- **Audio:** a harmonic stack that adds one voice per depth; no sample loops.

#### 04. Hyperspace

- **Thesis:** a dimension perceived only through its shadow.
- **Visual identity:** a suspended four-dimensional polytope rendered as silver wireframe, translucent amethyst membranes, and projection beams descending to a coordinate lattice below. Palette: obsidian, amethyst, silver, muted blue.
- **Scene architecture:** procedural polytope builders for tesseract, 16-cell, and 600-cell wireframes; custom line shader with distance fade; instanced vertex nodes; membrane shader with fresnel and subtle refraction tint; 4D rotation matrices projected to 3D.
- **Core interaction:** horizontal drag rotates the XW plane, vertical drag rotates YZ; wheel changes projection distance; keys 1 to 3 or an on-screen control switch polytopes; click triggers a projection pulse.
- **Discovery:** collapse the projection to near-orthographic, then hold; the polytope unfolds into a flat silver lattice and reveals Fragment 04, "The Fourth Direction."
- **Audio:** shimmering high partials, slow four-way panning, harmonic glides tied to rotation speed.

#### 05. Temporal

- **Thesis:** time is not a line but a stratum you can stand inside.
- **Visual identity:** concentric stone-and-glass rings suspended at different heights around a still core; frozen particle trails and faint ghost echoes of the core at earlier and later moments. Palette: graphite, silver, champagne, pale jade.
- **Scene architecture:** instanced ring segments, ribbon-like trail meshes, ghost monoliths driven by a single normalized time parameter, volumetric haze. World state is a pure function of `time ∈ [-1, 1]` plus a freeze flag, which makes scrubbing deterministic and testable.
- **Core interaction:** horizontal drag or arrow keys scrub time from -07:13 to +07:13; the rings, light, dust, and echoes all respond; hold freezes the moment; `R` returns to now.
- **Discovery:** settle at -07:13 and hold; the ghost echo resolves into a solid object and reveals Fragment 05, "The Borrowed Moment."
- **Audio:** pulse-based bed with granular echoes; scrub pitch-bends the bed, freeze reduces it to one sustained tone.

#### 06. Beyond

- **Thesis:** the horizon is not an edge; it is an invitation to continue.
- **Visual identity:** a colossal aperture set into a suspended wall at the edge of a mirrored plane; the wall's monolith fragments lift and orbit into a bridge of light. Palette: obsidian, silver, champagne, pale jade, amethyst shadow.
- **Scene architecture:** hero aperture with layered membrane shader, instanced wall fragments with deterministic orbits, mirror-plane reflection faked with a second camera-less pass, volumetric light cones, optional half-resolution raymarch god rays on high tier only.
- **Core interaction:** scroll, drag upward, or hold to ascend toward the aperture; fragments assemble into a bridge as progress increases; crossing triggers the closing sequence.
- **Discovery:** crossing the aperture reveals Fragment 06, "The Open Horizon," and completes the archive. With all six fragments, the closing sequence reveals the way back to The Between.
- **Audio:** the fullest harmonic bed of the six worlds, resolving toward near-silence after crossing.

#### The Between — epilogue

- **Thesis:** the space between worlds is also a world.
- **Identity:** a quiet, weightless archive: six floating fragments arranged as a constellation around a pale core, with the six world gates visible only as faint reflections. Palette: obsidian, silver, champagne, faint world accents.
- **Interaction:** drag to orbit, hover a fragment to read its full text in the DOM overlay, Return to Nexus. No combat, no timer, no fake reward.
- **Entry condition:** unlocked persistently when all six fragments are found; reachable only through the Nexus center aperture or a direct link after unlock.

### 7.3 World manifest contract

Content and configuration are separated from rendering. Each world folder exports a manifest and a lazily loaded scene.

```ts
export type WorldId =
  | 'void'
  | 'geometria'
  | 'fractal-worlds'
  | 'hyperspace'
  | 'temporal'
  | 'beyond';

export interface WorldManifest {
  id: WorldId;
  index: 1 | 2 | 3 | 4 | 5 | 6;
  name: string;
  slug: WorldId;
  epithet: string;
  thesis: string;
  palette: {
    base: string;
    surface: string;
    light: string;
    accent: string;
    signal: string;
  };
  camera: {
    defaultPreset: string;
    fov: number;
    near: number;
    far: number;
  };
  audioProfile: string;
  interactions: readonly InteractionSpec[];
  fragment: FragmentSpec;
  quality: QualityBudget;
  transition: {
    enterDuration: number;
    exitDuration: number;
    veilColor: string;
    reducedMotionVariant: 'crossfade';
  };
}

export interface WorldEntry {
  manifest: WorldManifest;
  loadScene: () => Promise<{ default: React.ComponentType<WorldSceneProps> }>;
}
```

`WorldSceneProps` carries the current quality tier, a mutable transition handle, an `onReady` callback, and a `discover` callback. World components never import the router or the audio engine directly; they emit intents through these callbacks and shared systems.

The registry is validated by a unit test: unique ids, indexes 1 to 6, valid slugs, all six worlds present, every world's fragment id unique, and every `loadScene` resolving to a component in test builds.

---

## 8. 3D rendering architecture

### 8.1 Canvas and renderer

- One `<Canvas>` mounted in `ExperienceRoot`, inside the root layout, so it survives route changes.
- Renderer settings: `antialias: false` (post-chain anti-aliasing instead), `alpha: false`, `stencil: false`, `depth: true`, `powerPreference: 'high-performance'`.
- Color pipeline: `SRGBColorSpace` output, `ACESFilmicToneMapping`, per-world exposure. All color constants are defined in linear or converted at material creation.
- DPR: adaptive, capped per quality tier. High up to 1.75, balanced up to 1.5, low 1.0 to 1.25. DPR changes are applied through the quality director, not per frame.
- Shadow maps are disabled. Form is communicated through rim lighting, gradient shading, contact haze, and additive light volumes.
- `frameloop="always"` while visible. The loop pauses on `document.hidden`; no separate timers drive animation.

### 8.2 Scene composition and lifecycle

```text
<Canvas>
  <SceneDirector>
    <SceneBoundary>                  ← catches render errors, triggers fallback
      <Suspense fallback={null}>
        <WorldRoot key={displayedWorld}>
          <CameraRig />              ← single owner of camera transform
          <WorldContent />           ← geometry, lights, particles, portals
          <WorldEffects />           ← per-world EffectComposer
          <WorldAudioBindings />     ← emits audio cues, no direct engine access
        </WorldRoot>
      </Suspense>
    </SceneBoundary>
    <QualityProbe />                 ← samples frame time, no visual output
  </SceneDirector>
</Canvas>
```

Frame priority contract (R3F `useFrame` priority):

| Priority | System | Responsibility |
| --- | --- | --- |
| -2 | CameraRig | Consume input and GSAP parameter objects; write camera position, target, fov |
| -1 | World simulation | Update world parameters, uniforms, instance matrices |
| 0 | Secondary systems | Shared particle and atmosphere systems |
| 1 | Effects | Post-processing composer, if not handled internally |

One system writes each property. No world component writes `camera.position` directly.

### 8.3 Shader and material strategy

- Shared GLSL chunks: hash and gradient noise, fbm, curl noise, fresnel, exponential fog, depth fade, volumetric cone helpers, and tone-safe color helpers.
- Materials are custom `ShaderMaterial` instances created through factory functions with explicit uniform types. Each factory documents which uniforms change per frame and which are static.
- Shader compilation is warmed with `renderer.compileAsync(scene, camera)` during the veil period, before the entering world is revealed. On hover or keyboard focus in the Nexus, the next scene module is imported and its assets are prepared; shader compilation itself is kept inside the hidden swap window.
- Uniform updates are grouped in a single world-level update function to minimize redundant GPU state changes.

### 8.4 Procedural geometry and assets

- Geometry builders: slabs, arches, rings, colonnades, polytopes, ribbon trails, portal frames, crystal lattices. Builders return `BufferGeometry` and are unit-tested for vertex counts and bounding boxes.
- Repeated elements use `InstancedMesh`. Static groups are merged when they share a material. Animated instances update matrices once per frame from a deterministic function.
- No model downloads are planned. If a world later needs a sculpted asset, the gate is: compressed GLB (Draco or Meshopt) under 1.5 MB, KTX2 textures only, and a measured frame-time improvement over a procedural alternative.
- All randomness is seeded. A world visit uses a deterministic seed stored in session state, so layouts are consistent during a session and reproducible in tests.

### 8.5 Post-processing per world

| Effect | High | Balanced | Low | Notes |
| --- | --- | --- | --- | --- |
| SMAA or FXAA | Yes | Yes | Yes | Cheaper than MSAA on the full composer chain |
| Bloom | Yes, half-res, high threshold | Optional, half-res | No | Only thin emissive seams and membranes exceed threshold |
| Film grain | Subtle | Subtle | Optional | Shared shader pass, low cost |
| Vignette | Yes | Yes | Yes | Keeps focus away from frame edges |
| Chromatic aberration | Transition only | Transition only | No | Maximum offset 0.0015, never constant |
| Depth of field | Threshold and Beyond only | No | No | High tier only, half-res |
| Volumetric raymarch | Beyond only | No | No | Replaced by additive cones on lower tiers |

Each world composes only the passes it needs. There is no always-on "cinematic" stack.

### 8.6 Transitions

```text
  idle ──NAVIGATE──► exiting ──EXIT_DONE──► swapping ──SCENE_READY──► entering ──ENTER_DONE──► idle
                        │                      │                         │
                        └────── cancel/route sync ───────────────────────┘
```

1. **Request.** Any portal, link, key, or history event calls `navigateTo(destination)`. If a transition is active, the latest intent is stored as pending; older pending intents are discarded.
2. **Route update.** The URL updates immediately, so the address bar and shareable link are correct before the animation ends. The director keeps `displayedWorld` on the old world.
3. **Exiting.** Chrome fades out through Framer Motion. The world plays its exit choreography: a GSAP timeline animates a plain progress object, a portal membrane uniform opens, and the camera moves toward the exit anchor. Duration is world-defined, typically 700 to 1100ms.
4. **Swapping.** At full veil coverage, `displayedWorld` changes. The next scene module was already imported by the preload queue. If not, Suspense holds inside the veil and the swap waits for readiness. The director calls `compileAsync`, renders one warm-up frame, and requires a minimum veil hold of about 200ms to avoid a flash.
5. **Entering.** The new world plays its entry choreography from the arrival anchor. The veil lifts, chrome fades in with the new world title, and audio crossfades to the new profile.
6. **Idle.** The transition token is cleared. If another intent arrived during the transition, it starts immediately.

Race safety: every transition has a monotonically increasing id. Async callbacks compare ids and abort if stale. GSAP timelines live in a context and are reverted on cancel. Browser back and forward are detected by comparing `pathname` with `targetWorld`; if they differ, the director starts a transition from the currently displayed world to the route world. Under reduced motion, exit and enter are replaced by a 300 to 500ms crossfade and the camera cuts to the arrival anchor.

### 8.7 Context loss, errors, and disposal

- `webglcontextlost` is intercepted, the loop pauses, and a DOM notice appears. On `webglcontextrestored`, the director rebuilds the active world. After two failures in one session, Reading Mode is offered and the canvas is left suspended.
- A `SceneBoundary` error boundary catches render errors and switches to Reading Mode with a non-technical message.
- Disposal contract: JSX-created objects are disposed by R3F; manually created render targets, materials, geometries, and textures register in `DisposalRegistry` and are released on world unmount. Shared caches are module-level and explicitly marked as persistent. Every listener and GSAP context is cleaned up.
- A memory soak test cycles through all worlds 20 times and checks that JS heap and renderer memory plateau rather than climb.

---

## 9. Interaction architecture

### 9.1 Input pipeline

A single `InputManager` (created once, outside React render) listens to pointer, wheel, touch, and keyboard events on the canvas and window. It normalizes coordinates to `[-1, 1]`, tracks drag deltas, wheel accumulation, pointer velocity, pinch distance, pressed keys, and focus state. It writes into a mutable input object and emits typed events for low-frequency changes such as hover enter/leave or portal activation.

React components do not re-render on pointer movement. Hooks read from the input object inside `useFrame` or subscribe to specific events. Pointer coordinates are damped with frame-rate-independent smoothing before use.

### 9.2 Behavior primitives

| Primitive | Used by | Behavior |
| --- | --- | --- |
| `useParallax` | Threshold, Void, Beyond | Camera offset from damped pointer position, clamped to a small range |
| `useDragOrbit` | Nexus, Geometria, Fractal, Temporal | Spherical orbit with inertia, constrained per world |
| `useDolly` | Threshold, Geometria, Beyond | Wheel or vertical drag drives progress along a camera curve |
| `useHold` | Void, Fractal, Hyperspace, Temporal, Beyond | Press-and-hold accumulates progress with visible and audible feedback; cancels on release or blur |
| `useScrub` | Temporal | Horizontal drag or arrow keys map to a bounded time value |
| `usePortal` | Nexus, Threshold, Beyond | Hover, focus, and activation with a low-poly hit proxy |
| `useHotkeys` | Global | Esc, M, Q, R, 1 to 6 where relevant, with input-focus guards |

Each primitive is a thin hook over pure math functions. The math functions are unit-tested without a WebGL context.

### 9.3 Interaction contract

Every interactive element must satisfy all five conditions before it is considered complete:

1. **Feedback:** visible or audible response within 100ms of input.
2. **State change:** the interaction changes a world parameter, camera state, discovery state, or navigation state.
3. **Keyboard equivalent:** all essential navigation, discovery-independent reading, and menu actions are available from the keyboard. World-specific gestures have a documented keyboard alternative.
4. **Reset:** the user can return to the world's resting composition without reloading (release, `R`, or Esc as appropriate).
5. **Reduced motion:** a non-moving equivalent exists for anything that moves the camera or repeats automatically.

### 9.4 Hover and raycasting

Only invisible low-poly proxies are raycastable. High-polygon visual meshes have pointer events disabled. Raycasting is limited to portals, rings, fragments, and a small number of interactive anchors. Hover state is written to the store only when the hovered id changes. World-specific drag interactions listen on the canvas surface, not on every mesh.

### 9.5 Discovery and persistence

- Six fragments, one per world. Each fragment has an id, world, title, body copy, hint, and a world-specific trigger.
- `discoveryStore` records found fragment ids in a versioned `localStorage` payload validated by Zod. Storage failure is caught and the experience continues without persistence.
- Unlocking a fragment triggers a restrained HUD confirmation, a live-region announcement, and an entry in the Archive. It never interrupts control with a modal.
- The Nexus center aperture and The Between unlock at six of six. Progress can be reset from the Archive with confirmation.
- Deep links do not auto-unlock anything. Discovery is always the result of a real interaction.

### 9.6 Audio architecture

- `AudioEngine` is a plain TypeScript class built on the Web Audio API, created lazily on the first user gesture (Enter, sound toggle, or any explicit activation). Nothing plays before that.
- Graph: source layers → per-layer gain and filter → world bus → master compressor → destination, with a synthesized convolution reverb send. No audio files are required for v1.
- Each world has a `SoundProfile`: drone oscillators, noise bed, pulse scheduler, event voices, filter ranges, and parameter mappings (for example, ring collapse opens a filter, fractal depth adds a harmonic voice).
- World changes crossfade buses over 2 to 3 seconds. Transitions duck the master bus slightly at the veil peak.
- Mute and volume persist in settings. The engine suspends when the tab is hidden and resumes on return if sound is enabled.
- Audio is never required for comprehension or discovery feedback; every audio cue has a visual counterpart.

### 9.7 Navigation and accessibility

- `navigateTo(worldId)` is the only navigation entry point for spatial interactions. DOM links use the same API; plain anchor behavior remains for open-in-new-tab and no-JavaScript cases.
- The Index overlay lists every destination as real links and is reachable by keyboard from the TopBar and by Esc.
- Focus is trapped only in modal overlays and restored on close. Focus rings use champagne or silver with at least 2px offset and strong contrast.
- A visually hidden live region announces world entry, hint availability, and fragment discovery. Canvas content is `aria-hidden` and described by nearby DOM text.
- Reading Mode renders each world's full essay, interaction description, and fragment state as a conventional page with no canvas. It is reachable from the quality menu and automatically offered on unsupported or failed WebGL.
- Color is never the only indicator: selected gates use scale, line weight, and label, not just accent color.

---

## 10. State and data architecture

| State type | Location | Examples | Rule |
| --- | --- | --- | --- |
| Location | URL / Next.js router | `/worlds/void`, `/archive` | Single source of truth for where the user is; shareable |
| Runtime UI state | `universeStore` (Zustand) | `displayedWorld`, `targetWorld`, transition phase, chrome visibility, entry complete | Low-frequency only; components subscribe with narrow selectors |
| Settings | `settingsStore` + localStorage | quality mode, audio enabled, volume, Reading Mode | Persisted and validated |
| Discovery | `discoveryStore` + localStorage | found fragments, epilogue unlocked | Persisted and validated; reset with confirmation |
| Per-frame state | Mutable refs / plain objects | pointer, camera parameters, shader uniforms, world progress | Never stored in React state or Zustand; updated in `useFrame` |
| Content | World manifests and `content/*` | names, theses, hints, fragment copy, palettes | Typed, validated, no runtime fetching |

The transition machine is a pure reducer: `(state, event) => nextState`, with side effects isolated in `TransitionOrchestrator`. This allows unit tests for every path, including rapid double navigation, browser back mid-transition, preload failure, and reduced motion.

Server/client boundary: `app/layout.tsx` stays a server component that imports fonts, sets metadata, and renders `ExperienceRoot` as a client island with server-rendered page children for metadata and Reading Mode content. The canvas and persistent chrome are client components. No Three.js code is imported into server components.

---

## 11. Performance strategy and budgets

### 11.1 Targets

| Metric | Target |
| --- | --- |
| Frame rate, desktop reference | 60 fps target; p95 frame time at or below 20ms |
| Frame rate, mobile reference | 30 fps minimum; p95 frame time at or below 33ms |
| Draw calls | High: 120 or fewer per world. Low: 60 or fewer |
| Triangles | High: 1.2M or fewer. Low: 350k or fewer |
| Particles | High: up to 30k. Balanced: up to 10k. Low: up to 3k, shader-animated points |
| JavaScript, shell plus first scene | 550 KB gzipped or less, including framework and 3D runtime |
| JavaScript, each additional world | 150 KB gzipped or less, loaded on demand |
| First-load transfer | 3 MB or less excluding fonts; no large media on first load |
| Fonts | Three self-hosted woff2 families, subsets only |
| LCP / CLS / INP (lab, desktop) | LCP under 2.5s, CLS under 0.05, INP under 200ms |
| Memory | JS heap under 150 MB on desktop; renderer memory plateaus across 20 world switches |
| Transition | No blank frame; total transition 1.6 to 2.8s desktop, under 600ms reduced motion |

These are budgets to verify, not measured results. Device results are recorded in `docs/performance.md` as each phase closes.

### 11.2 Adaptive quality

- **Tiers:** High, Balanced, Low, plus Reading Mode. Auto starts at Balanced on desktop and Balanced or Low on mobile depending on capability signals (`deviceMemory`, hardware concurrency, Save-Data).
- **Detection:** capability signals only choose the starting tier. Actual frame times decide adjustments. `QualityDirector` samples a rolling frame-time window and downgrades after two consecutive slow windows. Upgrades require a longer stable window to prevent oscillation. There is a cooldown between changes.
- **Degradation order:** DPR first, then post effects, then particle counts and raymarch resolution or steps, then simplified geometry paths (for example, the Fractal low-tier lattice). Navigation and core interactions never degrade.
- **Manual override:** the user can pin a tier in the Quality menu. Auto remains the default and is persisted.
- **Reduced motion:** system preference removes camera travel, parallax, auto-orbit, and long reveals; it does not remove content. Reading Mode is always available.

### 11.3 Reference test matrix

- Desktop: Apple silicon MacBook Pro (Chrome and Safari), Windows laptop with discrete GPU, Windows laptop with integrated graphics.
- Mobile: iPhone 13 or newer (Safari), Pixel 7 or equivalent (Chrome), one lower-end Android device to validate the Low tier.
- Browsers: latest two stable versions of Chrome, Edge, Firefox, and Safari. WebGL2 required for the full experience; Reading Mode for everything else.
- Each release candidate is profiled with the browser performance panel for frame time, long tasks, and GPU memory, not only Lighthouse scores.

---

## 12. Risks and constraints

| Risk | Impact | Mitigation |
| --- | --- | --- |
| GPU cost of full-screen raymarching and volumetric effects | High: frame drops, thermal throttling, mobile crashes | Half-resolution targets, step and iteration caps, additive cone geometry instead of raymarch by default, distinct Fractal low-tier path, device profiling at each gate |
| Shader compile stalls during world changes | High: visible hitch at the worst moment | Preload next world on hover or idle, warm up with `compileAsync` under the veil, keep shader variants limited, measure swap time |
| Memory growth across scene switches | High: crashes on mobile after several worlds | Disposal registry, shared resource cache, explicit cleanup contract, 20-cycle soak test, renderer memory inspection |
| Transition race conditions and history edge cases | Medium: wrong world shown or stuck chrome | Pure state machine, transition ids, cancellation, pending-intent rule, unit and E2E tests for back/forward and rapid input |
| Mobile Safari limits and touch conflicts | High: unusable on a major audience | `touch-action: none` only on canvas, capped DPR and render targets, no heavy post, low-tier paths, real-device testing from Phase 2 |
| WebGL unsupported or context lost | Medium: blank screen and lost content | Reading Mode, context-loss handling, error boundary, automatic fallback notice, no essential content inside WebGL |
| Motion sensitivity and accessibility | High: excludes users and fails quality review | Reduced-motion variants, keyboard equivalents, real DOM controls, live region announcements, Reading Mode, axe checks |
| Audio autoplay restrictions and asset weight | Medium: broken sound or heavy downloads | Gesture-gated AudioContext, procedural synthesis, no required audio files, mute by default until gesture, suspend when hidden |
| Framework and 3D library version drift | Medium: build breakage or React reconciler mismatch | Compatibility spike in Phase 1, pinned versions and lockfile, minimal plugin surface, isolated client boundary |
| Scope creep across six worlds | High: unfinished or inconsistent worlds | Typed manifest and world contract, vertical slice gate, per-world definition of done, no new mechanics without removing or deferring something |
| Art direction drifting toward generic sci-fi | High: loses the premium identity | World bible, palette limits, explicit visual guardrails, review of every world against the same composition checklist |
| Bundle bloat from helpers and effects | Medium: slow entry | Direct imports, bundle analyzer, size-limit in CI, no barrel imports from large packages, per-world code splitting |
| SEO and shareability of a canvas experience | Medium: weak discovery and link previews | Server-rendered metadata and semantic content per route, generated OG images, static routes, Reading Mode as crawlable content |

---

## 13. Phased implementation plan

Indicative schedule assumes one senior creative developer. Weeks are relative to kickoff.

| Phase | Duration | Scope | Exit gate |
| --- | --- | --- | --- |
| **1. Foundation and design system** | 1 week | Repository, strict TypeScript, lint, test harness, CI; tokens and fonts; typography and primitives; persistent canvas shell; renderer settings; input manager skeleton; store and transition-machine contracts; Reading Mode shell; WebGL fallback; internal design specimen | `verify` pipeline green; shell renders and disposes cleanly; tokens pass parity test; fallback and Reading Mode reachable; no placeholder public routes |
| **2. Homepage and Threshold** | 1.5 weeks | Threshold composition, camera parallax, dust field, light seam, title choreography, EntryGate with real preload progress, initial audio unlock, mobile and low-tier paths, reduced-motion variant | 60 fps desktop and 30 fps mobile targets on reference devices; EntryGate progress reflects real assets and compile; no layout shift; reduced-motion crossfade works |
| **3. The Nexus and world navigation** | 1.5 weeks | Six-gate amphitheatre, orbit and focus controls, DOM labels, Index overlay, `navigateTo`, transition orchestrator, deep links, browser history, keyboard navigation, audio bus crossfade, portal warm-up | Transition tests pass including rapid navigation and back/forward; all destinations reachable by keyboard; no blank frame; memory stable across 20 Nexus round trips |
| **4. The six worlds** | 4.5 weeks | **4A The Void vertical slice (1 week)**, gate review, then Geometria, Fractal Worlds, Hyperspace, Temporal, Beyond in order. Each world includes manifest, scene, interaction, discovery, audio profile, quality paths, reduced motion, tests | Each world meets the world definition of done below. The remaining worlds do not begin until The Void passes visual, performance, interaction, and memory review |
| **5. Advanced interaction and procedural generation** | 2 weeks | Archive page and overlay, persistent discoveries, The Between epilogue, Nexus seventh aperture, refined hidden exploration states, procedural per-visit variation with deterministic seeds, audio reactivity and final mix, interaction audit | All six fragments and epilogue work from real interactions and persist; archive states are honest; keyboard, reduced motion, and audio-off paths verified; no decorative-only control remains |
| **6. Performance, hardening, and deployment** | 1.5 weeks | Device profiling and tier tuning, bundle and load budgets, accessibility audit, cross-browser fixes, SEO and OG images, production deployment pipeline, privacy-first analytics if approved, documentation and handover | All launch budgets met or explicitly waived; axe and Lighthouse gates pass; Playwright smoke suite green on Chromium, WebKit, and Firefox where supported; rollback plan documented |

### 13.1 World definition of done

A world is complete only when:

- Its manifest is valid and its copy is final.
- Its hero composition, palette, typography, and lighting match the world bible.
- Its core interaction works with pointer, touch, and keyboard equivalents.
- Its hidden fragment is discoverable through the intended real trigger and persists.
- High, Balanced, and Low paths work; the Low path keeps the core interaction.
- Reduced motion and Reading Mode describe and expose the same content.
- It meets frame-time, draw-call, triangle, particle, and memory budgets on reference devices.
- It disposes cleanly; 20 visits do not grow memory beyond the threshold.
- Unit tests cover its pure math and discovery logic; an E2E test covers entry, core interaction, discovery, and exit.
- No placeholder, disabled control, or decorative interaction remains in its shipped state.

### 13.2 Why the vertical slice comes first

The Void has the smallest geometry footprint but exercises the entire architecture: persistent canvas, manifest, world scene, pointer lens, hold interaction, discovery, audio profile, quality tiers, reduced motion, and transition anchors. If the world contract or performance approach is wrong, it is cheaper to correct after one world than after six.

---

## 14. Quality assurance and deployment

### 14.1 Automated checks

- **Typecheck and lint** on every pull request.
- **Unit tests:** transition reducer, preload queue, discovery logic, storage validation, world registry, procedural math, camera curves, quality tier hysteresis.
- **Component tests:** EntryGate progress states, Index overlay focus behavior, Archive states, Quality menu.
- **E2E smoke:** homepage entry, Nexus navigation, each world entry and exit, fragment unlock, archive persistence, browser back, keyboard-only path, audio toggle, Reading Mode, reduced-motion mode.
- **Accessibility:** axe checks on DOM overlays and Reading Mode; manual keyboard and screen-reader pass per phase.
- **Performance:** bundle size limits in CI; Lighthouse on preview; manual device profiling at each phase gate. Headless WebGL is used only for smoke coverage, never as the sole performance signal.
- **Visual regression:** fixed-seed and fixed-time captures where the CI GPU supports it; manual art review remains authoritative.

### 14.2 Deployment

- Next.js on Vercel by default, with all routes statically generated and no server runtime dependencies. The same build can run as a Node server or be exported to a CDN where routing permits.
- Immutable caching for hashed assets and fonts; HTML revalidated appropriately.
- Security headers including a restrictive Content Security Policy, `Referrer-Policy`, and `X-Content-Type-Options`. No third-party scripts at runtime by default.
- Analytics, if enabled, is privacy-first and event-level only: world entered, fragment found, quality tier selected, aggregate frame-health bucket. No cookies, no personal data, no canvas fingerprinting.
- Environments: local, preview per pull request, production. Production promotion requires the full CI gate and a completed device checklist.

---

## 15. Decisions requested before Phase 1

The defaults below are recommended. A change to any of them changes effort or scope.

| # | Decision | Recommended default |
| --- | --- | --- |
| 1 | Launch scope | Complete Threshold, Nexus, six worlds, Archive, and The Between before public launch; preview builds stay internal |
| 2 | Backend and persistence | No backend; static generation plus versioned local storage for fragments and settings |
| 3 | Audio approach | Procedural Web Audio soundscapes; no commissioned stems in v1 |
| 4 | Typography | Self-hosted Instrument Serif, Manrope, and IBM Plex Mono |
| 5 | Copy and language | English editorial voice written as part of Phases 2 and 4; no localization in v1 |
| 6 | Accessibility scope | Reading Mode, reduced-motion variants, keyboard equivalents, and screen-reader announcements included in v1 |
| 7 | Deployment target | Vercel, static-first, portable to another host |

If these defaults are acceptable, Phase 1 begins with the repository, design system, persistent canvas shell, and test harness. The first review point after that is a working foundation demo, not a mockup.
