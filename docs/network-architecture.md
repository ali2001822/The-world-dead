# Network Architecture & Bandwidth Discipline

## 1. Transport Separation
- **Static Manifest & Asset Distribution:** HTTP `GET /api/manifest` (`Cache-Control: public, max-age=3600`) paired with client IndexedDB + Cache Storage. Static assets can later be moved to any static file host/CDN without touching the simulation server.
- **Real-Time Simulation:** Single WebSocket endpoint (`/ws`) using binary `ArrayBuffer` frames for frequent updates and JSON frames strictly for discrete control/delta events.

## 2. Spatial Partitioning & Area of Interest (AOI)
- Implemented in `server/spatialGrid.ts` with `20m × 20m` cells.
- Each connected player subscribes strictly to their `3 × 3` cell neighborhood (`60m × 60m`).
- Entities outside a player's AOI are **never** serialized or transmitted to that player.
- Entity metadata (`name`, `level`, `tier`) is transmitted **once** via `entity_meta` when an entity enters AOI rather than repeated on every tick.

## 3. Compact Binary Wire Format (`src/shared/protocol.ts`)

### Client -> Server Movement Input (`0x01`, 11 bytes fixed)
| Offset | Type | Field | Notes |
| --- | --- | --- | --- |
| 0 | `Uint8` | `opcode` | `0x01` |
| 1 | `Uint32` | `seq` | Client prediction sequence number |
| 5 | `Int16` | `dx` | Normalized `[-1000, 1000]` |
| 7 | `Int16` | `dz` | Normalized `[-1000, 1000]` |
| 9 | `Uint8` | `yaw` | Quantized `[0..255]` (`0..2π`) |
| 10 | `Uint8` | `flags` | Bit 0: sprint |

*Idle Optimization:* When the player is stationary, client sends **0 bytes/sec** of movement input.

### Server -> Client AOI Entity Batch (`0x02`, `11 + 14 × N` bytes)
- Header (11 bytes): `opcode (1B)`, `serverTick (4B)`, `ackSeq (4B)`, `entityCount (2B)`.
- Per Entity (14 bytes): `numericId (2B)`, `kind+tier (1B)`, `x Int16 @ 0.02m (2B)`, `z Int16 @ 0.02m (2B)`, `yaw (1B)`, `hp (2B)`, `maxHp (2B)`, `animState (1B)`, `flags (1B)`.
- Example: 10 AOI entities at 12 Hz = `(11 + 140) × 12 = 1,812 bytes/sec (~1.81 KB/s)` — far below the GDD Section 17 illustrative 10 KB/s baseline!

## 4. Client Prediction, Reconciliation & Interpolation
- Local player predicts movement at 15 Hz using the identical `resolveWorldCollision()` function (`src/shared/worldGenerator.ts`).
- Server broadcasts authoritative positions; minor drift (`0.08m–2.2m`) reconciles smoothly (`22%` per snapshot) while major discrepancies (`> 2.2m`) snap authoritatively.
- Remote players, zombies, and vehicles use exponential visual interpolation (`1 - exp(-12 * dt)`).

## 5. Performance Targets & Measurement Policy
- Live RX/TX KB/s, average/peak per-player KB/s, AOI entity count, server heap MB, tick time, and client FPS are measured live in the in-game **Network & Architecture (`[N]`)** panel.
- **Unverified Targets:** Multi-user load tests (10 / 50 / 100 / 500 concurrent players) and crowded combat benchmarks have **not** yet been run on production VPS hardware and remain unverified until measured.
