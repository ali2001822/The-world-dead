# Portable Database & Persistence Architecture

## 1. Repository Abstraction
All persistent state flows through `server/persistence/WorldRepository.ts` so gameplay logic never depends on a specific storage engine:
- **Current Zero-Cost Dev Adapter:** `JsonFileWorldRepository` (atomic temp-file + rename writes to `data/world-deltas.json`). Survives server restarts with zero external database fees.
- **Production PostgreSQL Adapter (Ready for VPS Deployment):** Swap `JsonFileWorldRepository` with a `PostgresWorldRepository` using `pg` and `DATABASE_URL` without modifying `server/worldSimulation.ts`.

## 2. Core Design Rule: Store Deltas, Never Base Maps
The deterministic world generator (`CAIRO-GIZA-SECTOR-01`, v`1.0.0`) reconstructs all roads, terrain, and base buildings from seed. The database stores **only**:
- World seed & generator version metadata
- Depleted resource node timestamps (`respawn_at`)
- Secured property ownership records
- Player-constructed structures (barricades, walls, auto-turrets)
- Future phases: accounts, characters, inventories, colonies, wars, barter trades, audit logs (matching GDD Section 18).

## 3. Target PostgreSQL Schema (Phase 02–05 Migration)

```sql
CREATE TABLE world_regions (
  region_id TEXT PRIMARY KEY,
  world_seed TEXT NOT NULL,
  generator_version TEXT NOT NULL,
  delta_version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE world_resource_deltas (
  region_id TEXT NOT NULL REFERENCES world_regions(region_id),
  node_id TEXT NOT NULL,
  respawn_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (region_id, node_id)
);

CREATE TABLE secured_properties (
  region_id TEXT NOT NULL REFERENCES world_regions(region_id),
  building_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  secured_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (region_id, building_id)
);

CREATE TABLE player_structures (
  structure_id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL REFERENCES world_regions(region_id),
  kind TEXT NOT NULL,
  pos_x DOUBLE PRECISION NOT NULL,
  pos_z DOUBLE PRECISION NOT NULL,
  yaw DOUBLE PRECISION NOT NULL,
  hp INTEGER NOT NULL,
  max_hp INTEGER NOT NULL,
  owner_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
