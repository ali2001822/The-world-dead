# Asset & License Ledger

Per `Zombie-MMO-Master-GDD.md` Section 15 & Section 19, no paid, pirated, or unlicensed external assets are used in this repository.

| Asset ID | Type | Source | License | Commercial Use | Notes |
| --- | --- | --- | --- | --- | --- |
| `proc-world-cairo-01` | 3D Modular Buildings, Props, Vehicles, Characters, Zombies | Procedurally generated in-code via Babylon.js `MeshBuilder` (`src/client/babylonWorld.ts`) | Project Owner Exclusive Copyright | Yes | 100% original code, zero third-party binary meshes |
| `proc-tex-cairo-01` | Sand, Asphalt, Limestone Plaster PBR Diffuse Textures | Procedurally drawn at runtime via `DynamicTexture` | Project Owner Exclusive Copyright | Yes | Cached locally, zero external network downloads |
| `proc-sfx-01` | Footsteps, Melee, Gunshots, Pickups, Damage Audio | Procedural Web Audio synthesis (`src/client/soundEngine.ts`) | Project Owner Exclusive Copyright | Yes | No background music per GDD Section 13 |
| `ui-icons-lucide` | Vector HUD Icons | `lucide-react` npm package | ISC License | Yes | Standard open-source SVG icons |
| `engine-babylonjs` | 3D WebGL Engine | `@babylonjs/core` | Apache-2.0 License | Yes | Commercial-friendly permissive license |
| `fonts-google-ibm-plex` | Arabic & Latin Typography | IBM Plex Sans Arabic, Plus Jakarta Sans, IBM Plex Mono | SIL Open Font License (OFL-1.1) | Yes | Full RTL Arabic support |
