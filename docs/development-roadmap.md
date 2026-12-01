# Development Roadmap & Implementation Status

All 12 phases from `Zombie-MMO-Master-GDD.md` (Section 20) remain preserved in full scope, adapted to Babylon.js + TypeScript + Node.js + WebSocket + PostgreSQL:

| Phase | Scope | Status | Honest Evidence / Notes |
| --- | --- | --- | --- |
| **00 Pre-production** | Architecture adaptation, Client-Heavy/Server-Light docs, repo setup | **Completed** | `README.md`, `docs/*`, `.gitignore`, verified Vite + Express + WebSocket build on port 3000. |
| **01 Core Prototype** | 3D Babylon.js Cairo/Giza urban block, isometric camera, roof cutaway, touch joystick, 3 zombie archetypes, combat, tap-to-loot, slot inventory, vehicles | **Completed (Vertical Slice)** | Verified via `npm test`, `npm run lint`, `npm run build`, and headless Chromium Playwright inspection. Real Android touch testing pending external device export. |
| **02 Multiplayer** | Server-authoritative WebSocket sync, binary AOI snapshots, double-loot prevention, chat | **In Progress (Core Sync Done)** | Live `/ws` binary sync, AOI grid, chat, and authoritative validation implemented & unit tested. Email/Google/Phone auth & concurrent-session account lock still pending. |
| **03 Persistent World** | Deterministic chunks, seed parity, World Delta persistence, 24h cycle | **Partial** | Single Cairo/Giza sector (`140m × 140m`) deterministic parity + World Delta persistence across restarts implemented. Multi-chunk streaming & real 24h day/night lighting pending. |
| **04 Survival** | Hunger/thirst, practice-based skills, slot inventory, death rules | **Partial** | Online needs decay, 5 practice skills -> Level, 10/20 slot backpack, and death respawn keeping home ownership implemented. Offline hunger/thirst decay & skill decay pending. |
| **05 Property** | House clearing/securing, manual placement building, Auto-Turret defense | **Partial** | Claimable house clearing/securing + Wooden Barricade, Concrete Wall, and Auto-Turret placement persisted as World Deltas. Multi-floor interiors, storage raids & doors pending. |
| **06 Economy** | Farming chains, livestock, water/power utilities, blueprints, barter market | **Pending** | Petrol Jerrycan item & Turret Blueprint prerequisite exist; full farming/factory/barter market systems not yet built. |
| **07 Colonies** | 5–100 members, elections, 2/3 impeachment, 14-day absence, roles & taxes | **Pending** | Not yet implemented. |
| **08 Warfare** | Alliances, war notice + 3-day war, 1/3 surrender, offline auto-travel defense | **Pending** | Online Conquer-style auto-travel & vehicles implemented; full war state machine & offline auto-defense pending. |
| **09 Living World** | Zombie migrations, world bosses, player contracts, titles, history, voice | **Pending** | Not yet implemented. |
| **10 Readiness** | Admin panel, push notifications, rewarded ads, security & load tests (50–500 bots) | **Pending** | Not yet implemented. |
| **11 Release** | Full Cairo & Giza region launch, Capacitor Android build | **Pending** | Requires Capacitor Android build environment & verified VPS hosting budget. |

## Open Decisions (`OD-01` – `OD-18`)
All 18 open rulings from GDD Section 24 remain open for owner confirmation before locking final balance formulas in Phases 03–10.
