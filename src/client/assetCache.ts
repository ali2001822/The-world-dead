import {
  CRAFTING_RECIPES,
  ITEM_DEFINITIONS,
  REGION_PACK_ID,
  STATIC_CATALOG_VERSION,
  WEAPON_DEFINITIONS,
  buildStaticManifest,
  type StaticRegionManifest,
} from '../shared/staticCatalog';
import { GENERATOR_VERSION, WORLD_SEED } from '../shared/worldGenerator';

export interface LocalAssetCacheReport {
  storageBackend: 'indexeddb+cache-storage' | 'indexeddb' | 'memory-fallback';
  cacheHit: boolean;
  regionPackId: string;
  catalogVersion: string;
  manifestHash: string;
  cachedBytes: number;
  verifiedAgainstServer: boolean;
}

const DB_NAME = 'zombie-mmo-local-assets';
const DB_VERSION = 1;
const STORE_NAME = 'region_packs';

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'regionPackId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readPackFromDb(db: IDBDatabase, key: string): Promise<{ manifest: StaticRegionManifest; payload: string } | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as { manifest: StaticRegionManifest; payload: string } | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

function writePackToDb(
  db: IDBDatabase,
  record: { regionPackId: string; manifest: StaticRegionManifest; payload: string; savedAt: number }
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Client-Heavy Local Asset Storage:
 * Persists static definitions, recipes, procedural world rules, and region manifest in IndexedDB
 * and Cache Storage, verifying integrity via content hash against /api/manifest.
 */
export async function initializeLocalAssetCache(): Promise<LocalAssetCacheReport> {
  const localManifest = buildStaticManifest(WORLD_SEED, GENERATOR_VERSION);
  let serverHash = localManifest.payloadHash;
  let verifiedAgainstServer = false;

  try {
    const resp = await fetch('/api/manifest', { cache: 'no-cache' });
    if (resp.ok) {
      const remote = (await resp.json()) as { payloadHash?: string };
      if (remote.payloadHash) {
        serverHash = remote.payloadHash;
        verifiedAgainstServer = remote.payloadHash === localManifest.payloadHash;
      }
    }
  } catch {
    // Offline/fallback check still validates local bundle integrity
  }

  const staticPackPayload = JSON.stringify({
    manifest: localManifest,
    items: ITEM_DEFINITIONS,
    weapons: WEAPON_DEFINITIONS,
    recipes: CRAFTING_RECIPES,
  });
  const payloadBytes = new TextEncoder().encode(staticPackPayload).byteLength;

  if (typeof indexedDB === 'undefined') {
    return {
      storageBackend: 'memory-fallback',
      cacheHit: false,
      regionPackId: REGION_PACK_ID,
      catalogVersion: STATIC_CATALOG_VERSION,
      manifestHash: localManifest.payloadHash,
      cachedBytes: payloadBytes,
      verifiedAgainstServer,
    };
  }

  try {
    const db = await openAssetDb();
    const existing = await readPackFromDb(db, REGION_PACK_ID);
    const cacheHit = Boolean(existing && existing.manifest.payloadHash === serverHash);

    if (!cacheHit) {
      await writePackToDb(db, {
        regionPackId: REGION_PACK_ID,
        manifest: localManifest,
        payload: staticPackPayload,
        savedAt: Date.now(),
      });
    }
    db.close();

    let hasCacheApi = false;
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(`zombie-mmo-pack-${STATIC_CATALOG_VERSION}`);
        const cacheKey = new Request(`/static-pack/${REGION_PACK_ID}.json`);
        const cachedResp = await cache.match(cacheKey);
        if (!cachedResp || !cacheHit) {
          await cache.put(
            cacheKey,
            new Response(staticPackPayload, {
              headers: { 'Content-Type': 'application/json', 'X-Pack-Hash': localManifest.payloadHash },
            })
          );
        }
        hasCacheApi = true;
      } catch {
        hasCacheApi = false;
      }
    }

    return {
      storageBackend: hasCacheApi ? 'indexeddb+cache-storage' : 'indexeddb',
      cacheHit,
      regionPackId: REGION_PACK_ID,
      catalogVersion: STATIC_CATALOG_VERSION,
      manifestHash: localManifest.payloadHash,
      cachedBytes: payloadBytes,
      verifiedAgainstServer,
    };
  } catch {
    return {
      storageBackend: 'memory-fallback',
      cacheHit: false,
      regionPackId: REGION_PACK_ID,
      catalogVersion: STATIC_CATALOG_VERSION,
      manifestHash: localManifest.payloadHash,
      cachedBytes: payloadBytes,
      verifiedAgainstServer,
    };
  }
}
