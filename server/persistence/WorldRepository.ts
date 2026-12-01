import fs from 'node:fs';
import path from 'node:path';
import type { PlacedStructureDelta } from '../../src/shared/protocol';

export interface PersistedWorldDeltaRecord {
  worldSeed: string;
  generatorVersion: string;
  deltaVersion: number;
  depletedNodes: Record<string, number>; // nodeId -> respawnAtEpochMs
  securedBuildings: Record<string, { ownerName: string; securedAt: number }>;
  structures: PlacedStructureDelta[];
  updatedAt: number;
}

/**
 * Portable Persistence Interface (PostgreSQL-ready).
 * Production deployments swap JsonFileWorldRepository for PostgresWorldRepository
 * using the SQL schema in docs/database-design.md without changing simulation code.
 */
export interface WorldRepository {
  load(worldSeed: string, generatorVersion: string): PersistedWorldDeltaRecord | null;
  save(record: PersistedWorldDeltaRecord): void;
}

export class InMemoryWorldRepository implements WorldRepository {
  private snapshot: PersistedWorldDeltaRecord | null = null;

  load(worldSeed: string, generatorVersion: string): PersistedWorldDeltaRecord | null {
    if (!this.snapshot) return null;
    if (this.snapshot.worldSeed !== worldSeed || this.snapshot.generatorVersion !== generatorVersion) {
      return null;
    }
    return structuredClone(this.snapshot);
  }

  save(record: PersistedWorldDeltaRecord): void {
    this.snapshot = structuredClone(record);
  }
}

export class JsonFileWorldRepository implements WorldRepository {
  private readonly filePath: string;

  constructor(filePath = path.resolve(process.cwd(), 'data', 'world-deltas.json')) {
    this.filePath = filePath;
  }

  load(worldSeed: string, generatorVersion: string): PersistedWorldDeltaRecord | null {
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedWorldDeltaRecord;
      if (parsed.worldSeed !== worldSeed || parsed.generatorVersion !== generatorVersion) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  save(record: PersistedWorldDeltaRecord): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(record, null, 2), 'utf8');
      fs.renameSync(tempPath, this.filePath);
    } catch {
      // Non-fatal in read-only sandboxes; simulation continues in memory
    }
  }
}
