import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GENERATOR_VERSION, WORLD_SEED, generateDeterministicWorld, type GeneratedBuilding } from './shared/worldGenerator';
import type { ItemId, WeaponId } from './shared/staticCatalog';
import type { SelfPlayerState, ServerMetricsSnapshot, WorldDeltasState } from './shared/protocol';
import { initializeLocalAssetCache, type LocalAssetCacheReport } from './client/assetCache';
import { ProceduralSoundEngine } from './client/soundEngine';
import { MultiplayerClient, type LiveBandwidthStats } from './client/multiplayerClient';
import { BabylonWorldController, type ProjectedLabel } from './client/babylonWorld';
import { GameHudOverlays, type ActiveModal, type ChatEntry, type NoticeToast } from './components/GameHudOverlays';

const INITIAL_BANDWIDTH: LiveBandwidthStats = {
  connected: false,
  rxKbPerSec: 0,
  txKbPerSec: 0,
  avgTotalKbPerSec: 0,
  peakTotalKbPerSec: 0,
  totalRxBytes: 0,
  totalTxBytes: 0,
  aoiEntitiesCount: 0,
  lastServerTick: 0,
};

export const App: React.FC = () => {
  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [mode, setMode] = useState<'title' | 'playing' | 'paused' | 'gameover'>(autostart ? 'playing' : 'title');
  const [survivorName, setSurvivorName] = useState('طارق_الجيزة');
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [muted, setMuted] = useState(false);

  const [selfState, setSelfState] = useState<SelfPlayerState | null>(null);
  const [deltas, setDeltas] = useState<WorldDeltasState | null>(null);
  const [currentBuilding, setCurrentBuilding] = useState<GeneratedBuilding | null>(null);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const [notice, setNotice] = useState<NoticeToast | null>(null);
  const [chatLog, setChatLog] = useState<ChatEntry[]>([]);
  const [cacheReport, setCacheReport] = useState<LocalAssetCacheReport | null>(null);
  const [bandwidth, setBandwidth] = useState<LiveBandwidthStats>(INITIAL_BANDWIDTH);
  const [serverMetrics, setServerMetrics] = useState<ServerMetricsSnapshot | null>(null);
  const [fps, setFps] = useState(60);
  const [isSoftwareGl, setIsSoftwareGl] = useState(false);
  const [worldInfo, setWorldInfo] = useState({
    seed: WORLD_SEED,
    generatorVersion: GENERATOR_VERSION,
    manifestHash: 'pending',
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const babylonRef = useRef<BabylonWorldController | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const soundRef = useRef<ProceduralSoundEngine>(new ProceduralSoundEngine());
  const keysRef = useRef<Set<string>>(new Set());
  const joystickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const modeRef = useRef(mode);
  const activeModalRef = useRef(activeModal);
  const langRef = useRef(lang);
  const survivorNameRef = useRef(survivorName);
  const selfRef = useRef<SelfPlayerState | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  modeRef.current = mode;
  activeModalRef.current = activeModal;
  langRef.current = lang;
  survivorNameRef.current = survivorName;

  // Sync HTML dir/lang for Arabic RTL / English LTR
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Mirror game state to document.body.dataset.state for deterministic accessibility & automation
  useEffect(() => {
    document.body.dataset.state = mode;
    babylonRef.current?.setMode(mode);
  }, [mode]);

  const showNotice = useCallback((level: 'info' | 'warn' | 'success', textAr: string, textEn: string) => {
    setNotice({ level, textAr, textEn });
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3400);
  }, []);

  const connectMultiplayer = useCallback(
    (playerName: string) => {
      const world = generateDeterministicWorld(WORLD_SEED, GENERATOR_VERSION);
      mpRef.current?.connect(playerName, langRef.current, world.manifestHash);
    },
    []
  );

  const handleStartGame = useCallback(() => {
    setMode('playing');
    setActiveModal('none');
    keysRef.current.clear();
    joystickRef.current = { x: 0, y: 0 };
    connectMultiplayer(survivorNameRef.current);
    canvasRef.current?.focus();
  }, [connectMultiplayer]);

  // Initialize Local IndexedDB Asset Cache + Babylon.js 3D Engine + Authoritative WebSocket Client ONCE
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const deterministicWorld = generateDeterministicWorld(WORLD_SEED, GENERATOR_VERSION);
    setWorldInfo({
      seed: deterministicWorld.seed,
      generatorVersion: deterministicWorld.generatorVersion,
      manifestHash: deterministicWorld.manifestHash,
    });

    initializeLocalAssetCache().then((report) => {
      setCacheReport(report);
    });

    const mp = new MultiplayerClient({
      onWelcome: (self, initialDeltas, metas, metrics, info) => {
        selfRef.current = self;
        setSelfState(self);
        setDeltas(initialDeltas);
        setServerMetrics(metrics);
        setWorldInfo(info);
        babylonRef.current?.setSelfIdentity(self.numericId, self.x, self.z, self.weapon, self.maxSlots, Boolean(self.inVehicleId));
        babylonRef.current?.upsertEntityMetas(metas);
        babylonRef.current?.applyWorldDeltas(initialDeltas);
        if (self.dead) setMode('gameover');
      },
      onSelfState: (self) => {
        const prevHp = selfRef.current?.hp ?? self.hp;
        if (self.hp < prevHp) {
          soundRef.current.playDamage();
        }
        selfRef.current = self;
        setSelfState(self);
        babylonRef.current?.updateSelfGear(self.weapon, self.maxSlots, Boolean(self.inVehicleId));
        babylonRef.current?.setWaypointMarker(self.autoTravelTarget);
        if (self.dead && modeRef.current === 'playing') {
          setMode('gameover');
        } else if (!self.dead && modeRef.current === 'gameover') {
          setMode('playing');
        }
      },
      onWorldDelta: (nextDeltas) => {
        setDeltas(nextDeltas);
        babylonRef.current?.applyWorldDeltas(nextDeltas);
      },
      onEntityMeta: (metas) => {
        babylonRef.current?.upsertEntityMetas(metas);
      },
      onEntityBatch: (_tick, _ack, entities) => {
        babylonRef.current?.applyBinaryEntityBatch(entities);
      },
      onCombatFx: (fx) => {
        babylonRef.current?.spawnImpactBurst(fx.x, fx.z, fx.killed ? 14 : 7, fx.killed);
        soundRef.current.playWeapon(fx.weapon, fx.damage > 0);
      },
      onNotice: (level, textAr, textEn) => {
        if (level === 'success') soundRef.current.playPickup();
        showNotice(level, textAr, textEn);
      },
      onChat: (msg) => {
        setChatLog((prev) => [...prev.slice(-39), msg]);
      },
      onMetrics: (metrics) => {
        setServerMetrics(metrics);
      },
      onConnectionChange: (connected) => {
        if (!connected && modeRef.current === 'playing') {
          showNotice('warn', 'انقطع الاتصال — جارٍ إعادة الاتصال بالسيرفر...', 'Disconnected — reconnecting to server...');
        }
      },
    });
    mpRef.current = mp;

    const babylon = new BabylonWorldController(canvas, deterministicWorld, {
      onTapGround: (x, z) => {
        mp.sendControl({ type: 'auto_travel', x, z });
      },
      onTapZombie: (numericId) => {
        const pos = babylon.getLocalPosition();
        mp.sendControl({ type: 'attack', targetNumericId: numericId, yaw: pos.yaw });
      },
      onTapResource: (nodeId) => {
        mp.sendControl({ type: 'loot_node', nodeId });
      },
      onTapVehicle: (vehicleId) => {
        mp.sendControl({ type: 'toggle_vehicle', vehicleId });
      },
      onLocalStepSound: () => {
        soundRef.current.playFootstep();
      },
    });
    babylonRef.current = babylon;
    setIsSoftwareGl(babylon.isSoftwareGl);
    babylon.setMode(autostart ? 'playing' : 'title');

    if (autostart) {
      mp.connect(survivorNameRef.current, langRef.current, deterministicWorld.manifestHash);
    }

    // 15 Hz Input Prediction + Compact Binary Move Transmission (drops to 0 bytes/sec when idle!)
    let wasMoving = false;
    let lastInputTime = performance.now();
    const inputTimer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastInputTime) / 1000);
      lastInputTime = now;

      if (modeRef.current !== 'playing' || activeModalRef.current === 'chat') {
        if (wasMoving) {
          wasMoving = false;
          const pos = babylon.getLocalPosition();
          mp.sendMoveInput(0, 0, pos.yaw, false);
        }
        return;
      }

      const keys = keysRef.current;
      let screenX = joystickRef.current.x;
      let screenY = joystickRef.current.y;

      if (keys.has('KeyA') || keys.has('ArrowLeft')) screenX -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) screenX += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) screenY -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) screenY += 1;

      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const mag = Math.hypot(screenX, screenY);

      if (mag > 0.08) {
        const nx = screenX / Math.max(1, mag);
        const ny = screenY / Math.max(1, mag);
        // Rotate screen input into isometric camera angle (alpha = -3*PI/4 -> forward is (+0.707, +0.707))
        const worldDx = (nx - ny) * 0.7071;
        const worldDz = (-nx - ny) * 0.7071;

        const predicted = babylon.predictLocalMovement(worldDx, worldDz, sprint, dt);
        mp.sendMoveInput(worldDx, worldDz, predicted.yaw, sprint);
        wasMoving = true;
      } else if (wasMoving) {
        wasMoving = false;
        const pos = babylon.getLocalPosition();
        mp.sendMoveInput(0, 0, pos.yaw, false);
      }
    }, 66);

    // Throttled 5 Hz HUD Sync (Labels, Current Building, Real Bandwidth & FPS) — zero 60Hz React churn!
    const hudTimer = window.setInterval(() => {
      if (modeRef.current === 'playing') {
        setProjectedLabels(babylon.getProjectedLabels());
        setCurrentBuilding(babylon.getCurrentBuildingForPlayer());
      }
      setBandwidth(mp.getBandwidthStats());
      setFps(babylon.fps);
    }, 200);

    return () => {
      window.clearInterval(inputTimer);
      window.clearInterval(hudTimer);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      mp.disconnect();
      babylon.dispose();
      mpRef.current = null;
      babylonRef.current = null;
    };
  }, [autostart, showNotice]);

  // Unified Window Keyboard Controls + Focus-Loss Hygiene
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (modeRef.current === 'title') {
        if ((e.key === 'Enter' || e.key === ' ') && !inInput) {
          e.preventDefault();
          handleStartGame();
        }
        return;
      }

      if (inInput) {
        if (e.key === 'Escape') setActiveModal('none');
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (activeModalRef.current !== 'none') {
          setActiveModal('none');
        } else if (modeRef.current === 'playing') {
          setMode('paused');
        } else if (modeRef.current === 'paused') {
          setMode('playing');
        }
        return;
      }

      if (modeRef.current !== 'playing') return;

      keysRef.current.add(e.code);

      if (e.repeat) return;

      if (e.code === 'Space') {
        e.preventDefault();
        const pos = babylonRef.current?.getLocalPosition();
        mpRef.current?.sendControl({
          type: 'attack',
          targetNumericId: babylonRef.current?.getSelectedZombieId() ?? undefined,
          yaw: pos?.yaw ?? 0,
        });
      } else if (e.code === 'Digit1') {
        mpRef.current?.sendControl({ type: 'select_weapon', weapon: 'crowbar' });
      } else if (e.code === 'Digit2') {
        mpRef.current?.sendControl({ type: 'select_weapon', weapon: 'pistol_9mm' });
      } else if (e.code === 'Digit3') {
        mpRef.current?.sendControl({ type: 'select_weapon', weapon: 'shotgun' });
      } else if (e.code === 'Digit4') {
        mpRef.current?.sendControl({ type: 'use_item', itemId: 'medkit' });
      } else if (e.code === 'Digit5') {
        mpRef.current?.sendControl({ type: 'use_item', itemId: 'water' });
      } else if (e.code === 'KeyE') {
        mpRef.current?.sendControl({ type: 'toggle_vehicle' });
      } else if (e.code === 'KeyF') {
        const b = babylonRef.current?.getCurrentBuildingForPlayer();
        if (b && b.claimable) {
          mpRef.current?.sendControl({ type: 'secure_house', buildingId: b.id });
        }
      } else if (e.code === 'KeyI') {
        setActiveModal((prev) => (prev === 'inventory' ? 'none' : 'inventory'));
      } else if (e.code === 'KeyC') {
        setActiveModal((prev) => (prev === 'craft' ? 'none' : 'craft'));
      } else if (e.code === 'KeyT') {
        e.preventDefault();
        setActiveModal((prev) => (prev === 'chat' ? 'none' : 'chat'));
      } else if (e.code === 'KeyN') {
        setActiveModal((prev) => (prev === 'network' ? 'none' : 'network'));
      } else if (e.code === 'KeyM') {
        setMuted(soundRef.current.toggleMute());
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const clearInputs = () => {
      keysRef.current.clear();
      joystickRef.current = { x: 0, y: 0 };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
    };
  }, [handleStartGame]);

  const handleAttack = useCallback(() => {
    const pos = babylonRef.current?.getLocalPosition();
    mpRef.current?.sendControl({
      type: 'attack',
      targetNumericId: babylonRef.current?.getSelectedZombieId() ?? undefined,
      yaw: pos?.yaw ?? 0,
    });
  }, []);

  const handleSelectWeapon = useCallback((weapon: WeaponId) => {
    mpRef.current?.sendControl({ type: 'select_weapon', weapon });
  }, []);

  const handleUseItem = useCallback((itemId: ItemId) => {
    mpRef.current?.sendControl({ type: 'use_item', itemId });
  }, []);

  const handleCraft = useCallback((recipeId: string) => {
    const pos = babylonRef.current?.getLocalPosition();
    mpRef.current?.sendControl({
      type: 'craft',
      recipeId,
      placeX: pos ? pos.x + Math.sin(pos.yaw) * 2.5 : undefined,
      placeZ: pos ? pos.z + Math.cos(pos.yaw) * 2.5 : undefined,
      placeYaw: pos?.yaw ?? 0,
    });
  }, []);

  const handleToggleVehicle = useCallback(() => {
    mpRef.current?.sendControl({ type: 'toggle_vehicle' });
  }, []);

  const handleSecureHouse = useCallback((buildingId: string) => {
    mpRef.current?.sendControl({ type: 'secure_house', buildingId });
  }, []);

  const handleSendChat = useCallback((channel: 'global' | 'local', text: string) => {
    mpRef.current?.sendControl({ type: 'chat', channel, text });
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#111315]">
      {/* Dedicated Isolated Full-Viewport Babylon.js 3D WebGL Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="babylon-canvas"
        tabIndex={0}
        className="block w-full h-full outline-none"
      />

      {/* World-Matched Game Shell HUD & Modals */}
      <GameHudOverlays
        mode={mode}
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        survivorName={survivorName}
        onChangeSurvivorName={setSurvivorName}
        onStartGame={handleStartGame}
        onResume={() => {
          setMode('playing');
          canvasRef.current?.focus();
        }}
        onPause={() => setMode('paused')}
        onReturnTitle={() => {
          setActiveModal('none');
          setMode('title');
        }}
        onRespawn={() => mpRef.current?.sendControl({ type: 'respawn' })}
        onResync={() => mpRef.current?.sendControl({ type: 'resync_request' })}
        muted={muted}
        onToggleMute={() => setMuted(soundRef.current.toggleMute())}
        activeModal={activeModal}
        onSetActiveModal={setActiveModal}
        self={selfState}
        deltas={deltas}
        currentBuilding={currentBuilding}
        projectedLabels={projectedLabels}
        notice={notice}
        chatLog={chatLog}
        onSendChat={handleSendChat}
        onJoystickVector={(x, y) => {
          joystickRef.current = { x, y };
        }}
        onAttack={handleAttack}
        onSelectWeapon={handleSelectWeapon}
        onUseItem={handleUseItem}
        onCraft={handleCraft}
        onToggleVehicle={handleToggleVehicle}
        onSecureHouse={handleSecureHouse}
        cacheReport={cacheReport}
        bandwidth={bandwidth}
        serverMetrics={serverMetrics}
        fps={fps}
        isSoftwareGl={isSoftwareGl}
        worldInfo={worldInfo}
      />
    </main>
  );
};

export default App;
