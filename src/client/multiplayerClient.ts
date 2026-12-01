import {
  decodeEntityBatch,
  encodeMoveInput,
  type BinaryEntitySnapshot,
  type ClientControlMessage,
  type EntityMetaEntry,
  type SelfPlayerState,
  type ServerControlMessage,
  type ServerMetricsSnapshot,
  type WorldDeltasState,
} from '../shared/protocol';

export interface LiveBandwidthStats {
  connected: boolean;
  rxKbPerSec: number;
  txKbPerSec: number;
  avgTotalKbPerSec: number;
  peakTotalKbPerSec: number;
  totalRxBytes: number;
  totalTxBytes: number;
  aoiEntitiesCount: number;
  lastServerTick: number;
}

export interface MultiplayerClientHandlers {
  onWelcome: (
    self: SelfPlayerState,
    deltas: WorldDeltasState,
    metas: EntityMetaEntry[],
    metrics: ServerMetricsSnapshot,
    worldInfo: { seed: string; generatorVersion: string; manifestHash: string }
  ) => void;
  onSelfState: (self: SelfPlayerState) => void;
  onWorldDelta: (deltas: WorldDeltasState, reasonAr: string, reasonEn: string) => void;
  onEntityMeta: (metas: EntityMetaEntry[]) => void;
  onEntityBatch: (tick: number, ackSeq: number, entities: BinaryEntitySnapshot[]) => void;
  onCombatFx: (fx: Extract<ServerControlMessage, { type: 'combat_fx' }>) => void;
  onNotice: (level: 'info' | 'warn' | 'success', textAr: string, textEn: string) => void;
  onChat: (msg: { sender: string; channel: 'global' | 'local'; text: string; ts: number }) => void;
  onMetrics: (metrics: ServerMetricsSnapshot) => void;
  onConnectionChange: (connected: boolean) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private handlers: MultiplayerClientHandlers;
  private moveSeq = 0;
  private reconnectTimer: number | null = null;
  private shouldReconnect = true;
  private joinPayload: { name: string; lang: 'ar' | 'en'; manifestHash: string } | null = null;

  // Real measured bandwidth counters (no simulated telemetry!)
  private windowRxBytes = 0;
  private windowTxBytes = 0;
  private totalRxBytes = 0;
  private totalTxBytes = 0;
  private rxKbPerSec = 0;
  private txKbPerSec = 0;
  private peakTotalKbPerSec = 0;
  private sampleSeconds = 0;
  private sumTotalKbPerSec = 0;
  private aoiEntitiesCount = 0;
  private lastServerTick = 0;
  private meterInterval: number | null = null;

  constructor(handlers: MultiplayerClientHandlers) {
    this.handlers = handlers;
    this.meterInterval = window.setInterval(() => {
      this.rxKbPerSec = this.windowRxBytes / 1000;
      this.txKbPerSec = this.windowTxBytes / 1000;
      const total = this.rxKbPerSec + this.txKbPerSec;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.sampleSeconds++;
        this.sumTotalKbPerSec += total;
        if (total > this.peakTotalKbPerSec) this.peakTotalKbPerSec = total;
      }
      this.windowRxBytes = 0;
      this.windowTxBytes = 0;
    }, 1000);
  }

  public connect(name: string, lang: 'ar' | 'en', manifestHash: string): void {
    this.shouldReconnect = true;
    this.joinPayload = { name, lang, manifestHash };
    this.openSocket();
  }

  private openSocket(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      this.handlers.onConnectionChange(true);
      if (this.joinPayload) {
        this.sendControl({
          type: 'join',
          name: this.joinPayload.name,
          lang: this.joinPayload.lang,
          clientManifestHash: this.joinPayload.manifestHash,
        });
      }
    };

    ws.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        this.windowRxBytes += ev.data.byteLength;
        this.totalRxBytes += ev.data.byteLength;
        const batch = decodeEntityBatch(ev.data);
        if (batch) {
          this.aoiEntitiesCount = batch.entities.length;
          this.lastServerTick = batch.serverTick;
          this.handlers.onEntityBatch(batch.serverTick, batch.ackSeq, batch.entities);
        }
        return;
      }
      if (typeof ev.data === 'string') {
        this.windowRxBytes += ev.data.length;
        this.totalRxBytes += ev.data.length;
        try {
          const msg = JSON.parse(ev.data) as ServerControlMessage;
          switch (msg.type) {
            case 'welcome':
              this.handlers.onWelcome(msg.self, msg.deltas, msg.entityMetas, msg.metrics, {
                seed: msg.worldSeed,
                generatorVersion: msg.generatorVersion,
                manifestHash: msg.manifestHash,
              });
              break;
            case 'self_state':
              this.handlers.onSelfState(msg.self);
              break;
            case 'world_delta':
              this.handlers.onWorldDelta(msg.deltas, msg.reasonAr, msg.reasonEn);
              break;
            case 'entity_meta':
              this.handlers.onEntityMeta(msg.metas);
              break;
            case 'combat_fx':
              this.handlers.onCombatFx(msg);
              break;
            case 'notice':
              this.handlers.onNotice(msg.level, msg.textAr, msg.textEn);
              break;
            case 'chat':
              this.handlers.onChat(msg);
              break;
            case 'metrics':
              this.handlers.onMetrics(msg.metrics);
              break;
          }
        } catch {
          // Ignore malformed JSON frames
        }
      }
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      if (!this.shouldReconnect) return;
      this.handlers.onConnectionChange(false);
      this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1500);
    };

    ws.onerror = () => {
      // Closed handler triggers reconnect cleanly
    };
  }

  public sendMoveInput(dx: number, dz: number, yaw: number, sprint: boolean): number {
    this.moveSeq++;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return this.moveSeq;
    const bin = encodeMoveInput({ seq: this.moveSeq, dx, dz, yaw, sprint });
    this.ws.send(bin);
    this.windowTxBytes += bin.byteLength;
    this.totalTxBytes += bin.byteLength;
    return this.moveSeq;
  }

  public sendControl(msg: ClientControlMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const str = JSON.stringify(msg);
    this.ws.send(str);
    this.windowTxBytes += str.length;
    this.totalTxBytes += str.length;
  }

  public getBandwidthStats(): LiveBandwidthStats {
    return {
      connected: Boolean(this.ws && this.ws.readyState === WebSocket.OPEN),
      rxKbPerSec: Math.round(this.rxKbPerSec * 100) / 100,
      txKbPerSec: Math.round(this.txKbPerSec * 100) / 100,
      avgTotalKbPerSec:
        this.sampleSeconds > 0 ? Math.round((this.sumTotalKbPerSec / this.sampleSeconds) * 100) / 100 : 0,
      peakTotalKbPerSec: Math.round(this.peakTotalKbPerSec * 100) / 100,
      totalRxBytes: this.totalRxBytes,
      totalTxBytes: this.totalTxBytes,
      aoiEntitiesCount: this.aoiEntitiesCount,
      lastServerTick: this.lastServerTick,
    };
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.meterInterval !== null) {
      clearInterval(this.meterInterval);
      this.meterInterval = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
