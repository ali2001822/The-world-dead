# Technical Design & AI Studio Stack Validation

**Last Updated:** 2026-12-01  
**Authoritative Design Reference:** `Zombie-MMO-Master-GDD.md` (v1.0)

## 1. Stack Validation Against Google AI Studio Build Mode

The Master GDD originally proposed Godot 4.x + ASP.NET Core for local Windows development. Because the owner cannot currently use Godot, Unity, or a local desktop environment, the stack has been adapted to **Google AI Studio Build Mode** while preserving 100% of approved gameplay mechanics and full source-code portability:

| Component | Proposed Stack | AI Studio Validation Result | Adopted Implementation |
| --- | --- | --- | --- |
| **3D Renderer** | Babylon.js + TypeScript + WebGL | **Supported & Verified** (`@babylonjs/core` v9.x bundles cleanly via Vite; requires software-WebGL detection for headless testing). | Babylon.js 3D engine (`src/client/babylonWorld.ts`) with GPU shadows + SwiftShader fallback pacing. |
| **Backend Server** | Node.js + TypeScript | **Supported & Verified** (`tsx server.ts` runs Express + WebSocket on port `3000`). | Authoritative 20 Hz simulation loop in `server/worldSimulation.ts`. |
| **Multiplayer Transport** | Colyseus / WebSocket | **Validated:** Native `ws` with custom compact `ArrayBuffer` binary frames provides lower per-byte overhead, deterministic AOI control, and zero decorator/framework lock-in compared to Colyseus for Phase 01–02. | Native `ws` WebSocket server on `/ws` + compact 11B/14B binary codec (`src/shared/protocol.ts`). Colyseus remains optional for later room orchestration. |
| **Persistence** | PostgreSQL (portable) | **Constraint:** No free local PostgreSQL daemon runs inside AI Studio without paid Cloud SQL. | Portable `WorldRepository` interface (`server/persistence/WorldRepository.ts`): atomic `JsonFileWorldRepository` runs immediately with zero paid dependencies; PostgreSQL schema is ready in `docs/database-design.md`. |
| **Mobile Packaging** | Capacitor (Android/iOS) | **Compatible (External Build Step):** Vite outputs a standard static `dist/` SPA compatible with Capacitor (`npx cap add android`), though native APK compilation still requires Android SDK/CI outside AI Studio. | Mobile-first landscape viewport, touch joystick, pinch zoom, and PUBG-style quick-slots implemented now. |

---

## 2. Mandatory Architecture: Client-Heavy, Server-Light

This architecture is a non-negotiable engineering baseline across all phases to minimize recurring server bandwidth, CPU, RAM, and storage costs under the 200 EGP/month budget:

1. **Local Persistent Asset Storage (`src/client/assetCache.ts`):**
   - Static item catalogs, crafting recipes, weapon tables, and region manifests are stored locally in **IndexedDB** and **Cache Storage**.
   - Clients verify only a lightweight hash via `GET /api/manifest` instead of redownloading static definitions.
2. **Deterministic Procedural World (`src/shared/worldGenerator.ts`):**
   - Client and server execute the exact same Mulberry32 seed generator (`CAIRO-GIZA-SECTOR-01`, v`1.0.0`).
   - Both sides produce identical building footprints, doorway openings, collision walls, resource node IDs, vehicle spawns, and manifest hashes.
   - Base world geometry is **never** stored in the database or sent over WebSockets.
3. **World Delta Synchronization:**
   - Only player-caused mutations (`depletedNodeIds`, `securedBuildings`, player-built `structures`) are persisted and transmitted with a monotonic `deltaVersion`.
   - Clients can trigger `resync_request` at any time to recover cleanly from state drift or reconnects.
4. **Tiered Lightweight Server Simulation:**
   - Server runs zero graphics and imports zero Babylon.js modules.
   - Zombies only execute 20 Hz AI when inside an active player's `60m × 60m` AOI; distant sectors remain idle until players approach.
   - Survival decay and resource respawns execute on a low-frequency 1 Hz / timestamp basis.
5. **Strict Server Authority:**
   - Server validates every movement vector against shared collision bounds, every melee/ranged attack cooldown/range/ammo count, every tap-to-loot distance & atomic claim, every crafting material deduction, and every safe-house clearance check.
