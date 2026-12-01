# Zombie MMO — Cairo & Giza 3D Survival Prototype (Phase 01–02 Vertical Slice)

A real-time **Babylon.js 3D isometric open-world survival sandbox MMORPG** prototype implementing the approved gameplay design in [`Zombie-MMO-Master-GDD.md`](./Zombie-MMO-Master-GDD.md), adapted to run directly inside **Google AI Studio Build Mode** and deploy portably to any Node.js/Linux VPS with a **Client-Heavy, Server-Light Multiplayer Architecture**.

> **Honest Status Notice:** This repository delivers the playable **Phase 01–02 vertical slice** (3D Babylon.js urban Cairo & Giza sector, authoritative Node.js WebSocket server, deterministic world parity, compact binary AOI sync, IndexedDB local caching, tap-to-loot, combat, vehicles, crafting, persistent World Deltas, and safe house securing). Later roadmap phases (colonies, wars, farming chains, barter market, accounts/SMS, and mobile packaging) remain scheduled in [`docs/development-roadmap.md`](./docs/development-roadmap.md) and [`docs/implementation-status.md`](./docs/implementation-status.md).

---

## Core Architecture Highlights

- **Real-Time 3D Engine:** Babylon.js (`@babylonjs/core`) + TypeScript + WebGL with tilted fixed-angle isometric camera, pinch/wheel zoom, and indoor roof cutaway.
- **Client-Heavy, Server-Light Multiplayer:**
  - **Deterministic Seed-Based World (`src/shared/worldGenerator.ts`):** Client and server generate the identical Cairo & Giza district (`CAIRO-GIZA-SECTOR-01`, v`1.0.0`) locally with verified manifest hash parity. Zero base map geometry is transmitted over the network.
  - **Local Persistent Asset Storage (`src/client/assetCache.ts`):** Static catalogs, recipes, and region manifests are cached locally in **IndexedDB + Cache Storage** and validated against `/api/manifest`.
  - **Spatial Partitioning & AOI (`server/spatialGrid.ts`):** 20m × 20m grid cells; players only receive updates for their 3×3 (`60m × 60m`) area of interest.
  - **Compact Binary Protocol (`src/shared/protocol.ts`):** Hot-path movement inputs are **11 bytes**; AOI entity snapshots use Int16 quantized coordinates (**14 bytes/entity**).
  - **World Delta Synchronization:** Only changed state (depleted resource nodes, secured houses, placed barricades/walls/turrets) is synced via `deltaVersion` and persisted via the portable `WorldRepository`.
- **Zero Paid Services & Zero Runtime AI Calls:** Runs completely offline from external AI/cloud APIs.

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20` (tested on Node `22.x`)
- npm `>= 10`

### 1. Install Dependencies
```bash
npm install
```

### 2. Run Unit Tests
```bash
npm test
```

### 3. Start Full-Stack Dev Server (Express + WebSocket + Vite on Port 3000)
```bash
npm run dev
```
Open `http://localhost:3000` in your browser (open a second tab to verify real-time server-authoritative multiplayer sync!).

### 4. Production Build & Start
```bash
npm run build
npm start
```

---

## GitHub Synchronization

```bash
git init
git add .
git commit -m "Phase 01-02: Babylon.js 3D Cairo/Giza prototype & Client-Heavy Server-Light architecture"
git branch -M main
git remote add origin <YOUR_GITHUB_REPO_URL>
git push -u origin main
```

Never commit `.env`, API keys, or `data/world-deltas.json` (already excluded in `.gitignore`).

---

## Repository Structure

```text
.
├── Zombie-MMO-Master-GDD.md         # Authoritative Master GDD (Arabic)
├── server.ts                        # Express + WebSocket (/ws) + Vite/Static entrypoint
├── server/
│   ├── spatialGrid.ts               # 20m AOI spatial partitioning grid
│   ├── worldSimulation.ts           # Authoritative 20Hz simulation & tiered zombie AI
│   ├── worldSimulation.test.ts      # Server authority, AOI, delta persistence tests
│   └── persistence/
│       └── WorldRepository.ts       # Portable persistence interface (JSON now, PostgreSQL ready)
├── src/
│   ├── shared/
│   │   ├── staticCatalog.ts         # 15 items, 5 weapons, 5 recipes, manifest hashing
│   │   ├── worldGenerator.ts        # Deterministic Cairo/Giza sector & shared collision
│   │   ├── protocol.ts              # 11B move / 14B entity compact binary + delta protocol
│   │   └── worldAndProtocol.test.ts # Deterministic parity & binary codec tests
│   ├── client/
│   │   ├── assetCache.ts            # IndexedDB + Cache Storage region pack manager
│   │   ├── babylonWorld.ts          # Babylon.js 3D scene, roof cutaway, composite rigs
│   │   ├── multiplayerClient.ts     # Binary WebSocket client + real bandwidth meter
│   │   └── soundEngine.ts           # Procedural Web Audio effects (no background music)
│   └── components/
│       ├── TouchJoystick.tsx        # Mobile-first landscape virtual joystick
│       └── GameHudOverlays.tsx      # World-matched HUD, PUBG quick-slots, modals
└── docs/
    ├── technical-design.md          # Stack validation & Client-Heavy/Server-Light design
    ├── network-architecture.md      # Binary wire format, AOI, delta sync, bandwidth metrics
    ├── database-design.md           # Portable persistence & PostgreSQL migration SQL
    ├── development-roadmap.md       # Full 12-phase roadmap adapted for Babylon.js/Node.js
    ├── implementation-status.md     # Honest completed vs. unbuilt feature ledger
    ├── decisions.md                 # Open Decisions (OD-01..OD-18) tracking
    └── asset-licenses.md            # Free/procedural asset provenance & license ledger
```
