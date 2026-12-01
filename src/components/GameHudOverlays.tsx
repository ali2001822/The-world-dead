import React, { useState } from 'react';
import {
  Backpack,
  Car,
  Crosshair,
  Hammer,
  Home,
  MessageSquare,
  Network,
  Pause,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CRAFTING_RECIPES,
  ITEM_DEFINITIONS,
  type ItemId,
  type WeaponId,
} from '../shared/staticCatalog';
import type { GeneratedBuilding } from '../shared/worldGenerator';
import type { SelfPlayerState, ServerMetricsSnapshot, WorldDeltasState } from '../shared/protocol';
import type { LocalAssetCacheReport } from '../client/assetCache';
import type { LiveBandwidthStats } from '../client/multiplayerClient';
import type { ProjectedLabel } from '../client/babylonWorld';
import { TouchJoystick } from './TouchJoystick';

export type ActiveModal = 'none' | 'inventory' | 'craft' | 'chat' | 'network';

export interface ChatEntry {
  sender: string;
  channel: 'global' | 'local';
  text: string;
  ts: number;
}

export interface NoticeToast {
  level: 'info' | 'warn' | 'success';
  textAr: string;
  textEn: string;
}

interface GameHudOverlaysProps {
  mode: 'title' | 'playing' | 'paused' | 'gameover';
  lang: 'ar' | 'en';
  onToggleLang: () => void;
  survivorName: string;
  onChangeSurvivorName: (name: string) => void;
  onStartGame: () => void;
  onResume: () => void;
  onPause: () => void;
  onReturnTitle: () => void;
  onRespawn: () => void;
  onResync: () => void;
  muted: boolean;
  onToggleMute: () => void;
  activeModal: ActiveModal;
  onSetActiveModal: (m: ActiveModal) => void;
  self: SelfPlayerState | null;
  deltas: WorldDeltasState | null;
  currentBuilding: GeneratedBuilding | null;
  projectedLabels: ProjectedLabel[];
  notice: NoticeToast | null;
  chatLog: ChatEntry[];
  onSendChat: (channel: 'global' | 'local', text: string) => void;
  onJoystickVector: (dx: number, dz: number) => void;
  onAttack: () => void;
  onSelectWeapon: (w: WeaponId) => void;
  onUseItem: (id: ItemId) => void;
  onCraft: (recipeId: string) => void;
  onToggleVehicle: () => void;
  onSecureHouse: (buildingId: string) => void;
  cacheReport: LocalAssetCacheReport | null;
  bandwidth: LiveBandwidthStats;
  serverMetrics: ServerMetricsSnapshot | null;
  fps: number;
  isSoftwareGl: boolean;
  worldInfo: { seed: string; generatorVersion: string; manifestHash: string };
}

function getItemCount(self: SelfPlayerState | null, itemId: ItemId): number {
  if (!self) return 0;
  return self.inventory.reduce((sum, s) => (s.itemId === itemId ? sum + s.count : sum), 0);
}

export const GameHudOverlays: React.FC<GameHudOverlaysProps> = ({
  mode,
  lang,
  onToggleLang,
  survivorName,
  onChangeSurvivorName,
  onStartGame,
  onResume,
  onPause,
  onReturnTitle,
  onRespawn,
  onResync,
  muted,
  onToggleMute,
  activeModal,
  onSetActiveModal,
  self,
  deltas,
  currentBuilding,
  projectedLabels,
  notice,
  chatLog,
  onSendChat,
  onJoystickVector,
  onAttack,
  onSelectWeapon,
  onUseItem,
  onCraft,
  onToggleVehicle,
  onSecureHouse,
  cacheReport,
  bandwidth,
  serverMetrics,
  fps,
  isSoftwareGl,
  worldInfo,
}) => {
  const isAr = lang === 'ar';
  const [chatInput, setChatInput] = useState('');
  const [chatChannel, setChatChannel] = useState<'global' | 'local'>('global');

  const ammo9mm = getItemCount(self, 'ammo_9mm');
  const ammoShell = getItemCount(self, 'ammo_shell');
  const medkitCount = getItemCount(self, 'medkit') + getItemCount(self, 'bandage');
  const rationsCount = getItemCount(self, 'water') + getItemCount(self, 'food');
  const petrolCount = getItemCount(self, 'petrol');

  const canSecureBuilding =
    currentBuilding &&
    currentBuilding.claimable &&
    !(deltas?.securedBuildings && deltas.securedBuildings[currentBuilding.id]);

  // --- TITLE SCREEN OVERLAY (Over Live 3D Babylon.js Cairo/Giza Flyover) ---
  if (mode === 'title') {
    return (
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 sm:p-10">
        {/* Top Row: Minimal Language Toggle only */}
        <div className="flex items-center justify-end pointer-events-auto">
          <button
            type="button"
            onClick={onToggleLang}
            className="px-3.5 py-2 text-xs font-medium bg-[#15181C]/85 text-[#F2EFE9] border border-[#C9A46C]/40 rounded-md hover:bg-[#1E2228] cursor-pointer whitespace-nowrap"
          >
            {isAr ? 'English (LTR)' : 'العربية (RTL)'}
          </button>
        </div>

        {/* Focal Title Lockup anchored cleanly on the start-side third */}
        <div className="max-w-md pointer-events-auto space-y-5 bg-[#121518]/84 border border-[#C9A46C]/35 rounded-lg p-6 shadow-2xl">
          <div className="flex items-center gap-3.5">
            {/* Bespoke Cairo/Giza Urban Survival Crest SVG */}
            <svg viewBox="0 0 48 48" className="w-12 h-12 shrink-0" aria-hidden="true">
              <rect x="2" y="2" width="44" height="44" rx="8" fill="#1D2227" stroke="#C9A46C" strokeWidth="2" />
              <path d="M8 35 L18 17 L28 35 Z" fill="#A6824E" opacity="0.9" />
              <path d="M22 35 L31 20 L40 35 Z" fill="#C9A46C" />
              <rect x="11" y="34" width="26" height="3" fill="#E8DCC8" />
              <circle cx="34" cy="14" r="3.5" fill="#B83B2A" />
            </svg>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F6F1E7] leading-tight">
                {isAr ? 'قطاع القاهرة والجيزة' : 'Cairo & Giza Sector'}
              </h1>
              <p className="text-xs text-[#C9A46C] mt-0.5">
                {isAr ? 'نموذج بقاء جماعي ثلاثي الأبعاد — المرحلة 01' : '3D Open-World Survival MMORPG — Phase 01'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="survivor-name" className="block text-xs text-[#D6CFC3]">
              {isAr ? 'اسم الناجي (شخصية واحدة للحساب)' : 'Survivor Callsign'}
            </label>
            <input
              id="survivor-name"
              type="text"
              maxLength={18}
              value={survivorName}
              onChange={(e) => onChangeSurvivorName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onStartGame();
              }}
              placeholder={isAr ? 'أدخل اسمك...' : 'Enter callsign...'}
              className="w-full px-3.5 py-2.5 text-sm bg-[#1B1F24] text-[#F6F1E7] border border-[#3B424B] rounded-md focus:outline-none focus:border-[#C9A46C]"
            />
          </div>

          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartGame();
            }}
            className="w-full py-3 px-5 bg-[#B83B2A] hover:bg-[#9E3122] text-white font-semibold text-sm rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{isAr ? 'دخول الحي والبدء' : 'Enter Sector'}</span>
          </button>

          {cacheReport && (
            <div className="text-[11px] font-mono tabular-nums text-[#A6A29A] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{cacheReport.regionPackId}</span>
              <span aria-hidden="true">·</span>
              <span>{cacheReport.cacheHit ? (isAr ? 'ذاكرة محلية: مخزّن' : 'Local Cache: HIT') : isAr ? 'ذاكرة محلية: تم التهيئة' : 'Local Cache: PRIMED'}</span>
              <span aria-hidden="true">·</span>
              <span>{(cacheReport.cachedBytes / 1024).toFixed(1)} KB</span>
            </div>
          )}
        </div>

        {/* Flat Borderless Control Hint Line */}
        <div className="flex justify-center">
          <div className="px-4 py-1.5 rounded-sm bg-[#121518]/80 text-center text-xs text-[#F2EFE9]">
            {isAr
              ? 'WASD أو العصا للحركة · اضغط الأرض للتنقل التلقائي · اضغط المورد للجمع · Space للهجوم · 1-5 تبديل سريع · E مركبة'
              : 'WASD / Joystick Move · Tap Ground Auto-Travel · Tap Crate Loot · Space Attack · 1-5 Quick Slots · E Vehicle'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Projected World Labels (Zombies show HP bars; Players show Name + Level ONLY per Section 13) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {projectedLabels.map((lbl) => {
          if (lbl.kind === 'zombie' && typeof lbl.hp === 'number' && typeof lbl.maxHp === 'number') {
            const pct = Math.max(0, Math.min(100, (lbl.hp / lbl.maxHp) * 100));
            return (
              <div
                key={lbl.id}
                style={{ transform: `translate(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px) translate(-50%, -100%)` }}
                className="absolute top-0 left-0 flex flex-col items-center"
              >
                <span className="text-[10px] font-mono font-semibold text-[#FDE8E8] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                  {lbl.label}
                </span>
                <div className="w-12 h-1.5 bg-[#15181C]/90 border border-black/70 rounded-xs overflow-hidden mt-0.5">
                  <div
                    className={`h-full ${lbl.tier === 'alpha' ? 'bg-[#DC2626]' : lbl.tier === 'beta' ? 'bg-[#EA580C]' : 'bg-[#CA8A04]'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          }
          if (lbl.kind === 'player') {
            return (
              <div
                key={lbl.id}
                style={{ transform: `translate(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px) translate(-50%, -100%)` }}
                className="absolute top-0 left-0 text-center"
              >
                <div className="px-2 py-0.5 rounded-xs bg-[#121518]/78 text-[11px] font-medium text-[#F6F1E7] whitespace-nowrap">
                  <span>{lbl.label}</span>
                  <span className="text-[#C9A46C] font-mono tabular-nums ms-1.5">{lbl.sublabel}</span>
                </div>
              </div>
            );
          }
          return null;
        })}
      </div>

      {/* Top Perimeter HUD Bar (Compact Corners — >= 85% viewport clear) */}
      <div className="absolute top-3 inset-x-3 flex items-start justify-between gap-3">
        {/* Top-Start: Survivor Vitals & Core Stats */}
        <div className="pointer-events-auto bg-[#14171B]/88 border border-[#C9A46C]/35 rounded-md px-3.5 py-2.5 min-w-[210px] shadow-lg">
          <div className="flex items-center justify-between gap-3 text-xs mb-2">
            <span className="font-semibold text-[#F6F1E7] truncate max-w-[125px]">{self?.name ?? survivorName}</span>
            <span className="font-mono tabular-nums text-[#C9A46C]">Lv.{self?.level ?? 1}</span>
          </div>

          {/* HP / Hunger / Thirst */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-[#D6CFC3] w-8">{isAr ? 'صحة' : 'HP'}</span>
              <div className="flex-1 h-2 bg-[#252A30] rounded-xs overflow-hidden">
                <div
                  className="h-full bg-[#C43E32] transition-[width] duration-150"
                  style={{ width: `${Math.max(0, Math.min(100, self?.hp ?? 100))}%` }}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#F2EFE9] w-7 text-end">
                {Math.round(self?.hp ?? 100)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-[#D6CFC3] w-8">{isAr ? 'جوع' : 'FOOD'}</span>
              <div className="flex-1 h-1.5 bg-[#252A30] rounded-xs overflow-hidden">
                <div
                  className="h-full bg-[#C98432]"
                  style={{ width: `${Math.max(0, Math.min(100, self?.hunger ?? 90))}%` }}
                />
              </div>
              <span className="text-[10px] font-mono tabular-nums text-[#C7C2B8] w-7 text-end">
                {Math.round(self?.hunger ?? 90)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-[#D6CFC3] w-8">{isAr ? 'عطش' : 'H2O'}</span>
              <div className="flex-1 h-1.5 bg-[#252A30] rounded-xs overflow-hidden">
                <div
                  className="h-full bg-[#2E86AB]"
                  style={{ width: `${Math.max(0, Math.min(100, self?.thirst ?? 88))}%` }}
                />
              </div>
              <span className="text-[10px] font-mono tabular-nums text-[#C7C2B8] w-7 text-end">
                {Math.round(self?.thirst ?? 88)}
              </span>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#D6CFC3]">
            <span>{isAr ? `بترول ${petrolCount}` : `FUEL ${petrolCount}`}</span>
            <span aria-hidden="true">·</span>
            <span>{isAr ? `قتلى ${self?.kills ?? 0}` : `KO ${self?.kills ?? 0}`}</span>
            <span aria-hidden="true">·</span>
            <span>
              {self?.inventory.length ?? 0}/{self?.maxSlots ?? 10}
            </span>
          </div>
        </div>

        {/* Center Transient Building Indicator / Authoritative Notice */}
        <div className="hidden md:flex flex-col items-center gap-1.5 max-w-md text-center">
          {currentBuilding && (
            <div className="px-3.5 py-1.5 rounded-md bg-[#14171B]/88 border border-[#C9A46C]/45 text-xs text-[#F6F1E7]">
              <span className="font-semibold">{isAr ? currentBuilding.nameAr : currentBuilding.nameEn}</span>
              {deltas?.securedBuildings[currentBuilding.id] && (
                <span className="text-[#4ADE80] ms-2">
                  · {isAr ? 'منزل مؤمّن' : 'Safe House'}
                </span>
              )}
            </div>
          )}
          {notice && (
            <div
              role="status"
              className={`px-3.5 py-1.5 rounded-md text-xs border ${
                notice.level === 'warn'
                  ? 'bg-[#3A1B17]/92 border-[#B83B2A] text-[#FDE8E8]'
                  : notice.level === 'success'
                    ? 'bg-[#142D20]/92 border-[#2E7D57] text-[#DCFCE7]'
                    : 'bg-[#14171B]/90 border-[#4A5058] text-[#F2EFE9]'
              }`}
            >
              {isAr ? notice.textAr : notice.textEn}
            </div>
          )}
        </div>

        {/* Top-End: Utility Action Dock */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-[#14171B]/88 border border-[#C9A46C]/35 rounded-md p-1.5 shadow-lg">
          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'الحقيبة والمخزون' : 'Backpack & Inventory'}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetActiveModal(activeModal === 'inventory' ? 'none' : 'inventory');
            }}
            className={`p-2 rounded-sm transition-colors cursor-pointer ${
              activeModal === 'inventory' ? 'bg-[#C9A46C] text-[#14171B]' : 'text-[#F2EFE9] hover:bg-white/10'
            }`}
          >
            <Backpack className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'التصنيع والبناء' : 'Craft & Build'}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetActiveModal(activeModal === 'craft' ? 'none' : 'craft');
            }}
            className={`p-2 rounded-sm transition-colors cursor-pointer ${
              activeModal === 'craft' ? 'bg-[#C9A46C] text-[#14171B]' : 'text-[#F2EFE9] hover:bg-white/10'
            }`}
          >
            <Hammer className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'الشات' : 'World Chat'}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetActiveModal(activeModal === 'chat' ? 'none' : 'chat');
            }}
            className={`p-2 rounded-sm transition-colors cursor-pointer ${
              activeModal === 'chat' ? 'bg-[#C9A46C] text-[#14171B]' : 'text-[#F2EFE9] hover:bg-white/10'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'قياسات الشبكة والذاكرة' : 'Network & Architecture Metrics'}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetActiveModal(activeModal === 'network' ? 'none' : 'network');
            }}
            className={`p-2 rounded-sm transition-colors cursor-pointer ${
              activeModal === 'network' ? 'bg-[#C9A46C] text-[#14171B]' : 'text-[#F2EFE9] hover:bg-white/10'
            }`}
          >
            <Network className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'تبديل اللغة' : 'Switch Language'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleLang();
            }}
            className="px-2 py-1.5 text-[11px] font-mono text-[#F2EFE9] hover:bg-white/10 rounded-sm cursor-pointer"
          >
            {isAr ? 'EN' : 'AR'}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? (isAr ? 'تفعيل الصوت' : 'Unmute Audio') : isAr ? 'كتم الصوت' : 'Mute Audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="p-2 text-[#F2EFE9] hover:bg-white/10 rounded-sm cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#C43E32]" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'إيقاف مؤقت' : 'Pause'}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="p-2 text-[#F2EFE9] hover:bg-white/10 rounded-sm cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Perimeter Controls: Mobile Landscape Joystick + PUBG Quick Slots + Action Cluster */}
      <div className="absolute bottom-4 inset-x-4 flex items-end justify-between gap-3">
        {/* Left/Start Thumb: Virtual Joystick */}
        <div className="shrink-0">
          <TouchJoystick
            onVectorChange={onJoystickVector}
            ariaLabel={isAr ? 'عصا الحركة الافتراضية' : 'Virtual Movement Joystick'}
          />
        </div>

        {/* Center: PUBG-Style Quick Slots (Switch Weapons / Heal / Eat without opening Backpack) */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-[#14171B]/90 border border-[#C9A46C]/35 rounded-md p-1.5 shadow-lg overflow-x-auto max-w-[52vw]">
          {(
            [
              { key: '1', weapon: 'crowbar' as WeaponId, labelAr: 'عتلة', labelEn: 'Crowbar', stock: '∞' },
              { key: '2', weapon: 'pistol_9mm' as WeaponId, labelAr: 'مسدس', labelEn: '9mm', stock: String(ammo9mm) },
              { key: '3', weapon: 'shotgun' as WeaponId, labelAr: 'خرطوش', labelEn: 'Shotgun', stock: String(ammoShell) },
            ] as const
          ).map((slot) => {
            const active = self?.weapon === slot.weapon;
            return (
              <button
                key={slot.key}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectWeapon(slot.weapon);
                }}
                className={`min-w-[68px] px-2.5 py-1.5 rounded-sm text-start border transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-[#C9A46C] text-[#14171B] border-[#F6F1E7]'
                    : 'bg-[#1D2127] text-[#F2EFE9] border-white/10 hover:border-[#C9A46C]/60'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-80">
                  <span>[{slot.key}]</span>
                  <span>{slot.stock}</span>
                </div>
                <div className="text-xs font-semibold truncate">{isAr ? slot.labelAr : slot.labelEn}</div>
              </button>
            );
          })}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              if (getItemCount(self, 'medkit') > 0) onUseItem('medkit');
              else onUseItem('bandage');
            }}
            className="min-w-[66px] px-2.5 py-1.5 rounded-sm text-start bg-[#172820] text-[#DCFCE7] border border-[#2E7D57]/60 hover:bg-[#1F3A2D] cursor-pointer shrink-0"
          >
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-80">
              <span>[4]</span>
              <span>{medkitCount}</span>
            </div>
            <div className="text-xs font-semibold truncate">{isAr ? 'علاج' : 'Heal'}</div>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              if ((self?.thirst ?? 100) <= (self?.hunger ?? 100) && getItemCount(self, 'water') > 0) {
                onUseItem('water');
              } else if (getItemCount(self, 'food') > 0) {
                onUseItem('food');
              } else {
                onUseItem('water');
              }
            }}
            className="min-w-[66px] px-2.5 py-1.5 rounded-sm text-start bg-[#17232E] text-[#E0F2FE] border border-[#2E86AB]/60 hover:bg-[#1F3242] cursor-pointer shrink-0"
          >
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-80">
              <span>[5]</span>
              <span>{rationsCount}</span>
            </div>
            <div className="text-xs font-semibold truncate">{isAr ? 'ماء/أكل' : 'Ration'}</div>
          </button>
        </div>

        {/* Right/End Thumb: Primary Attack, Vehicle, Secure House */}
        <div className="pointer-events-auto flex items-end gap-2 shrink-0">
          {canSecureBuilding && currentBuilding && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onSecureHouse(currentBuilding.id);
              }}
              className="px-3.5 py-2.5 rounded-md bg-[#1E6B45] hover:bg-[#185838] text-white border border-[#86EFAC]/50 text-xs font-semibold flex items-center gap-1.5 shadow-lg cursor-pointer whitespace-nowrap"
            >
              <Home className="w-4 h-4" />
              <span>{isAr ? 'تأمين المنزل [F]' : 'Secure House [F]'}</span>
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            aria-label={self?.inVehicleId ? (isAr ? 'نزول من المركبة' : 'Exit Vehicle') : isAr ? 'ركوب مركبة' : 'Board Vehicle'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleVehicle();
            }}
            className={`w-12 h-12 rounded-full border flex items-center justify-center shadow-lg cursor-pointer ${
              self?.inVehicleId
                ? 'bg-[#C9A46C] text-[#14171B] border-white'
                : 'bg-[#1A1E24]/90 text-[#F2EFE9] border-[#C9A46C]/50 hover:bg-[#252B33]'
            }`}
          >
            <Car className="w-5 h-5" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={isAr ? 'هجوم' : 'Attack'}
            onClick={(e) => {
              e.currentTarget.blur();
              onAttack();
            }}
            className="w-16 h-16 rounded-full bg-[#B83B2A] hover:bg-[#9E3122] active:scale-95 text-white border-2 border-[#FDE8E8]/60 shadow-xl flex flex-col items-center justify-center cursor-pointer transition-transform"
          >
            <Crosshair className="w-6 h-6" />
            <span className="text-[10px] font-semibold mt-0.5">{isAr ? 'هجوم' : 'ATK'}</span>
          </button>
        </div>
      </div>

      {/* --- FOCUSED GAME MODALS --- */}

      {/* 1. Inventory & Practice Skills Modal */}
      {activeModal === 'inventory' && self && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[#161A1F] border border-[#C9A46C]/45 rounded-lg p-5 space-y-5 shadow-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base font-semibold text-[#F6F1E7]">
                  {isAr ? 'المخزون بالخانات والمهارات' : 'Slot Inventory & Practice Skills'}
                </h2>
                <p className="text-xs text-[#A6A29A] font-mono tabular-nums mt-0.5">
                  {self.inventory.length} / {self.maxSlots} {isAr ? 'خانة مستخدمة' : 'slots used'} · Lv.{self.level}
                </p>
              </div>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => onSetActiveModal('none')}
                className="p-1.5 text-[#D6CFC3] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {Array.from({ length: self.maxSlots }).map((_, idx) => {
                const slot = self.inventory[idx];
                if (!slot) {
                  return (
                    <div
                      key={idx}
                      className="h-16 rounded-sm bg-[#101317] border border-white/10 flex items-center justify-center text-[10px] font-mono text-[#525860]"
                    >
                      {idx + 1}
                    </div>
                  );
                }
                const def = ITEM_DEFINITIONS[slot.itemId];
                const isUsable = def.category === 'consumable';
                return (
                  <button
                    key={`${slot.itemId}-${idx}`}
                    type="button"
                    disabled={!isUsable}
                    onClick={() => isUsable && onUseItem(slot.itemId)}
                    className={`h-16 p-2 rounded-sm border text-start flex flex-col justify-between ${
                      isUsable
                        ? 'bg-[#1D2429] border-[#C9A46C]/50 hover:bg-[#263038] cursor-pointer'
                        : 'bg-[#1B1F24] border-white/15 cursor-default'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: def.colorHex }} />
                      <span className="text-[#F6F1E7] font-semibold">×{slot.count}</span>
                    </div>
                    <div className="text-[11px] text-[#E6E1D8] leading-tight truncate">
                      {isAr ? def.nameAr : def.nameEn}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-white/10 space-y-2">
              <h3 className="text-xs font-semibold text-[#C9A46C]">
                {isAr ? 'المهارات المكتسبة بالممارسة (القسم 3)' : 'Practice-Based Skills (Section 3)'}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                {(
                  [
                    ['combat', isAr ? 'قتال' : 'Combat', self.skills.combat],
                    ['scavenging', isAr ? 'استكشاف' : 'Scavenge', self.skills.scavenging],
                    ['medicine', isAr ? 'طب' : 'Medicine', self.skills.medicine],
                    ['building', isAr ? 'بناء' : 'Building', self.skills.building],
                    ['driving', isAr ? 'قيادة' : 'Driving', self.skills.driving],
                  ] as const
                ).map(([key, label, xp]) => (
                  <div key={key} className="bg-[#111418] border border-white/10 rounded-sm p-2.5">
                    <div className="text-[#A6A29A]">{label}</div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-[#F6F1E7] mt-0.5">
                      {Math.floor(xp)} XP
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Crafting & World-Delta Construction Modal */}
      {activeModal === 'craft' && self && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[#161A1F] border border-[#C9A46C]/45 rounded-lg p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base font-semibold text-[#F6F1E7]">
                  {isAr ? 'التصنيع والبناء الدائم (World Deltas)' : 'Crafting & Persistent Building'}
                </h2>
                <p className="text-xs text-[#A6A29A] mt-0.5">
                  {isAr
                    ? 'السيرفر يتحقق من الموارد ويحفظ المباني الجديدة كـ World Delta لكل اللاعبين.'
                    : 'Server validates materials atomically and persists built structures as World Deltas.'}
                </p>
              </div>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => onSetActiveModal('none')}
                className="p-1.5 text-[#D6CFC3] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {CRAFTING_RECIPES.map((recipe) => {
                const hasAll =
                  recipe.ingredients.every((ing) => getItemCount(self, ing.itemId) >= ing.count) &&
                  (!recipe.requiredBlueprint || getItemCount(self, recipe.requiredBlueprint) >= 1);

                return (
                  <div
                    key={recipe.id}
                    className="bg-[#111418] border border-white/10 rounded-md p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-[#F6F1E7]">
                        {isAr ? recipe.nameAr : recipe.nameEn}
                      </div>
                      <div className="text-xs text-[#A6A29A]">
                        {isAr ? recipe.descriptionAr : recipe.descriptionEn}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#D6CFC3] flex flex-wrap gap-x-2">
                        {recipe.ingredients.map((ing) => {
                          const have = getItemCount(self, ing.itemId);
                          const def = ITEM_DEFINITIONS[ing.itemId];
                          return (
                            <span key={ing.itemId} className={have >= ing.count ? 'text-[#4ADE80]' : 'text-[#F87171]'}>
                              {isAr ? def.nameAr : def.nameEn} ({have}/{ing.count})
                            </span>
                          );
                        })}
                        {recipe.requiredBlueprint && (
                          <span
                            className={
                              getItemCount(self, recipe.requiredBlueprint) >= 1 ? 'text-[#60A5FA]' : 'text-[#F87171]'
                            }
                          >
                            + {isAr ? ITEM_DEFINITIONS[recipe.requiredBlueprint].nameAr : ITEM_DEFINITIONS[recipe.requiredBlueprint].nameEn}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!hasAll}
                      onClick={() => onCraft(recipe.id)}
                      className="px-4 py-2 text-xs font-semibold rounded-sm bg-[#C9A46C] text-[#14171B] hover:bg-[#DAB982] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {recipe.resultType === 'structure'
                        ? isAr
                          ? 'بناء هنا'
                          : 'Build Here'
                        : isAr
                          ? 'تصنيع'
                          : 'Craft'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3. Real-Time Global & Local AOI Chat Modal */}
      {activeModal === 'chat' && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#161A1F] border border-[#C9A46C]/45 rounded-lg p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F6F1E7]">{isAr ? 'التواصل والشات' : 'Survivor Chat'}</h2>
                <div className="flex items-center gap-1 bg-[#101317] p-0.5 rounded-sm">
                  {(['global', 'local'] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChatChannel(ch)}
                      className={`px-2 py-0.5 text-[11px] rounded-xs cursor-pointer ${
                        chatChannel === ch ? 'bg-[#C9A46C] text-[#14171B] font-semibold' : 'text-[#A6A29A]'
                      }`}
                    >
                      {ch === 'global' ? (isAr ? 'عالمي' : 'Global') : isAr ? 'قريب (AOI)' : 'Local AOI'}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => onSetActiveModal('none')}
                className="p-1 text-[#D6CFC3] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-48 overflow-y-auto space-y-1.5 bg-[#101317] rounded-sm p-2.5 text-xs">
              {chatLog.length === 0 ? (
                <div className="text-[#787E87] text-center pt-14">
                  {isAr ? 'لا توجد رسائل بعد. ابدأ التواصل مع الناجين القريبين.' : 'No messages yet. Say hello to nearby survivors.'}
                </div>
              ) : (
                chatLog.map((m, i) => (
                  <div key={i} className="leading-relaxed">
                    <span className="font-mono text-[10px] text-[#C9A46C] me-1.5">[{m.channel.toUpperCase()}]</span>
                    <span className="font-semibold text-[#F6F1E7] me-1.5">{m.sender}:</span>
                    <span className="text-[#D6CFC3]">{m.text}</span>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim()) return;
                onSendChat(chatChannel, chatInput.trim());
                setChatInput('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={isAr ? 'اكتب رسالة...' : 'Type message...'}
                className="flex-1 bg-[#101317] border border-white/15 rounded-sm px-3 py-2 text-xs text-[#F6F1E7] focus:outline-none focus:border-[#C9A46C]"
              />
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-semibold bg-[#C9A46C] text-[#14171B] rounded-sm cursor-pointer"
              >
                {isAr ? 'إرسال' : 'Send'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 4. Live Measured Client-Heavy / Server-Light Diagnostics Modal */}
      {activeModal === 'network' && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#161A1F] border border-[#C9A46C]/45 rounded-lg p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base font-semibold text-[#F6F1E7]">
                  {isAr ? 'قياسات المعمارية (Client-Heavy / Server-Light)' : 'Measured Architecture Metrics'}
                </h2>
                <p className="text-xs text-[#A6A29A] mt-0.5">
                  {isAr ? 'أرقام مقاسة فعليًا من الجلسة الحالية بدون قيم وهمية.' : 'Live session measurements from WebSocket binary frames and IndexedDB.'}
                </p>
              </div>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => onSetActiveModal('none')}
                className="p-1.5 text-[#D6CFC3] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
              <div className="bg-[#111418] border border-white/10 rounded-sm p-3">
                <div className="text-[#A6A29A]">{isAr ? 'معدل البيانات الآن (RX/TX)' : 'Live Traffic (RX / TX)'}</div>
                <div className="text-sm text-[#F6F1E7] mt-1">
                  {bandwidth.rxKbPerSec.toFixed(2)} / {bandwidth.txKbPerSec.toFixed(2)} KB/s
                </div>
              </div>
              <div className="bg-[#111418] border border-white/10 rounded-sm p-3">
                <div className="text-[#A6A29A]">{isAr ? 'متوسط / ذروة اللاعب' : 'Avg / Peak per Player'}</div>
                <div className="text-sm text-[#4ADE80] mt-1">
                  {bandwidth.avgTotalKbPerSec.toFixed(2)} / {bandwidth.peakTotalKbPerSec.toFixed(2)} KB/s
                </div>
              </div>
              <div className="bg-[#111418] border border-white/10 rounded-sm p-3">
                <div className="text-[#A6A29A]">{isAr ? 'الكيانات داخل AOI' : 'AOI Synced Entities'}</div>
                <div className="text-sm text-[#F6F1E7] mt-1">
                  {bandwidth.aoiEntitiesCount} / {serverMetrics?.totalEntities ?? '-'} total
                </div>
              </div>
              <div className="bg-[#111418] border border-white/10 rounded-sm p-3">
                <div className="text-[#A6A29A]">{isAr ? 'ذاكرة وأداء السيرفر' : 'Server Heap / Tick'}</div>
                <div className="text-sm text-[#F6F1E7] mt-1">
                  {serverMetrics ? `${serverMetrics.serverHeapMb} MB · ${serverMetrics.tickMsAvg} ms` : '—'}
                </div>
              </div>
              <div className="bg-[#111418] border border-white/10 rounded-sm p-3">
                <div className="text-[#A6A29A]">{isAr ? 'التخزين المحلي (IndexedDB)' : 'Local Asset Cache'}</div>
                <div className="text-sm text-[#F6F1E7] mt-1">
                  {cacheReport
                    ? `${cacheReport.cacheHit ? 'HIT' : 'PRIMED'} · ${(cacheReport.cachedBytes / 1024).toFixed(1)} KB`
                    : '—'}
                </div>
              </div>
              <div className="bg-[#111418] border border-white/10 rounded-sm p-3">
                <div className="text-[#A6A29A]">{isAr ? 'إصدار التغييرات / FPS' : 'World Delta / Client FPS'}</div>
                <div className="text-sm text-[#F6F1E7] mt-1">
                  v{deltas?.deltaVersion ?? 1} · {fps} FPS {isSoftwareGl ? '(SW-GL)' : '(GPU)'}
                </div>
              </div>
            </div>

            <div className="bg-[#111418] border border-white/10 rounded-sm p-3 text-[11px] font-mono text-[#C7C2B8] space-y-1">
              <div>Seed: {worldInfo.seed} (v{worldInfo.generatorVersion})</div>
              <div>Parity Hash: {worldInfo.manifestHash}</div>
              <div>
                Session Totals: RX {(bandwidth.totalRxBytes / 1024).toFixed(1)} KB · TX{' '}
                {(bandwidth.totalTxBytes / 1024).toFixed(1)} KB · Players: {serverMetrics?.connectedPlayers ?? 1}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onResync}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1F252C] hover:bg-[#2A323B] text-[#F6F1E7] border border-white/15 rounded-sm cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة مزامنة الحالة الكاملة' : 'Force Full Resync'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Pause Modal */}
      {mode === 'paused' && (
        <div className="fixed inset-0 z-40 pointer-events-auto bg-black/65 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#161A1F] border border-[#C9A46C]/45 rounded-lg p-6 space-y-4 text-center shadow-2xl">
            <h2 className="text-xl font-bold text-[#F6F1E7]">{isAr ? 'إيقاف مؤقت' : 'Paused'}</h2>
            <p className="text-xs text-[#A6A29A]">
              {isAr
                ? 'تنبيه: العالم الدائم مستمر على السيرفر — استخدم منزلاً مؤمّناً للخروج الآمن.'
                : 'Note: The persistent world continues server-side — secure a house for safe logout.'}
            </p>
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={onResume}
                className="w-full py-2.5 px-4 bg-[#C9A46C] text-[#14171B] font-semibold text-sm rounded-sm hover:bg-[#DAB982] cursor-pointer"
              >
                {isAr ? 'متابعة اللعب' : 'Resume'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onResync();
                  onResume();
                }}
                className="w-full py-2.5 px-4 bg-[#22272E] text-[#F6F1E7] text-sm rounded-sm hover:bg-[#2D343D] cursor-pointer"
              >
                {isAr ? 'إعادة مزامنة العالم' : 'Resync World State'}
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="w-full py-2.5 px-4 border border-white/15 text-[#D6CFC3] text-sm rounded-sm hover:bg-white/5 cursor-pointer"
              >
                {isAr ? 'العودة للشاشة الرئيسية' : 'Return to Title'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Defeat / Respawn Modal (Preserves Secured Home per Section 3) */}
      {mode === 'gameover' && (
        <div className="fixed inset-0 z-40 pointer-events-auto bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1A1516] border border-[#B83B2A] rounded-lg p-6 space-y-4 text-center shadow-2xl">
            <h2 className="text-xl font-bold text-[#FDE8E8]">
              {isAr ? 'سقطت في الحي' : 'Survivor Down'}
            </h2>
            <p className="text-xs text-[#D6CFC3] leading-relaxed">
              {isAr
                ? 'فقدت المعدات المحمولة وجزءًا بسيطًا من المهارات، لكن شخصيتك وملكية منزلك المؤمّن تظل محفوظة.'
                : 'Carried items and minor skill progress were lost, while your character and secured home ownership remain intact.'}
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
              <div className="bg-black/35 rounded-sm p-2.5">
                <div className="text-[#A6A29A]">{isAr ? 'المستوى' : 'Level'}</div>
                <div className="text-base font-bold text-[#F6F1E7]">Lv.{self?.level ?? 1}</div>
              </div>
              <div className="bg-black/35 rounded-sm p-2.5">
                <div className="text-[#A6A29A]">{isAr ? 'الزومبي المقضي عليهم' : 'Zombies Cleared'}</div>
                <div className="text-base font-bold text-[#F6F1E7]">{self?.kills ?? 0}</div>
              </div>
            </div>
            <button
              type="button"
              data-start="true"
              onClick={onRespawn}
              className="w-full py-3 px-4 bg-[#B83B2A] hover:bg-[#9E3122] text-white font-semibold text-sm rounded-sm cursor-pointer"
            >
              {isAr ? 'إعادة الانتشار في القطاع' : 'Respawn in Sector'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
