# DEAD DISTRICT – Architektur

## 1. Technologieentscheidung

| Bereich | Wahl | Begründung |
|---|---|---|
| Sprache | **TypeScript 5** (strict) | Typsicherheit für ein langfristig wachsendes Projekt, gute Tooling-Unterstützung |
| 3D | **Three.js r187** (WebGL2, Fallback WebGL1) | Reif, MIT-Lizenz, große Community, keine Engine-Lizenzkosten, läuft in Safari |
| Build | **Vite 8** | Schnelle Dev-Builds, statischer Output, `base: './'` → direkt GitHub-Pages-tauglich |
| Unit-Tests | **Vitest 5** (Node) | Gleiche Toolchain wie Vite, testet die komplette Simulation headless |
| Browser-Tests | **Playwright 1.63** (Chromium + WebKit) | Chromium vorinstalliert, WebKit nachinstalliert; Device-Emulation + CDP-Touch für Multitouch |
| UI | **HTML/CSS-Overlay** | Scharfe Schrift auf allen DPIs, Safe Areas über `env()`, kein UI-Framework nötig |
| Audio | **WebAudio, prozedural** | Keine Audiodateien/Lizenzen, sehr klein |

**Abweichungen von der Vorgabe:** keine. Bewusst *nicht* verwendet: Physik-Engine (eigene, deutlich
billigere 2D-Kollision auf der XZ-Ebene reicht für Top-Down), UI-Frameworks (React o. Ä.), ECS-Bibliothek
(einfache, datengetriebene Klassen sind für den aktuellen Umfang übersichtlicher). Laufzeit-Abhängigkeit
ist ausschließlich `three`.

**WebGPU** wurde nicht gewählt: Safari/iOS-Verfügbarkeit und Treiberstabilität auf älteren Geräten sind
für „Mobile First“ noch nicht ausreichend; WebGL2 ist der sichere gemeinsame Nenner.

## 2. Schichten

```
┌─────────────────────────────── Browser (Game.ts = Composition Root) ───────────────────────────────┐
│  Input (InputManager, VirtualJoystick)   UI (UIManager, DOM/CSS)   Audio   Save   PerfMonitor        │
│  Rendering: Renderer · CameraRig · MaterialLibrary · CityBuilder+StaticBatcher · PlayerView ·        │
│             ZombieRenderer (instanced) · Effects (instanced)                                         │
└───────────────▲──────────────────────────────── liest Zustand / hört Events ─────────────────────────┘
                │
┌───────────────┴──────────── Headless-Simulation (GameSession, KEIN DOM/WebGL) ─────────────────────────┐
│  GameStateMachine · RoundStats · EventBus                                                            │
│  Player · Weapon · ProjectileSystem · Damage · EnemyManager/Zombie/EnemyTypes · SpawnDirector         │
│  WorldLayout (Daten) → CollisionWorld (OBB/Kreise + Grid) → NavField (Flow-Field)                     │
│  core: GameLoop (fixed step) · ObjectPool · SpatialHash · math/Rng                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Grundprinzip: **Die gesamte Spiellogik läuft ohne Browser.** Das Rendering liest nur Zustand
(Positionen, Animationsphasen, Zustände) und reagiert auf Events (`weaponFired`, `zombieHit`, …).
Dadurch ist der komplette Gameplay-Loop (Spawn → Verfolgung → Kampf → Tod → Neustart) in Unit-Tests
deterministisch prüfbar (Seed-basierter RNG).

## 3. Verzeichnisstruktur

```
src/
  main.ts                 Einstieg, WebGL-Check, Fehlerbildschirm
  config.ts               Balancing-Konstanten (Runde, Spieler, Kamera, Spawn)
  core/                   GameLoop, EventBus, ObjectPool, SpatialHash, math (Rng)
  state/                  GameStateMachine, RoundStats
  game/                   GameSession (Simulation), Game (Browser-Verdrahtung)
  entities/               Player, Zombie, EnemyManager, EnemyTypes (datengetrieben)
  combat/                 Weapons (datengetrieben), ProjectileSystem, Damage (pure Funktionen)
  spawn/                  SpawnDirector, difficultyAt()
  world/                  WorldLayout (Daten), buildCollision, CollisionWorld, NavField, CityBuilder
  render/                 Renderer, CameraRig, Quality, materials, textures, StaticBatcher,
                          PlayerView, ZombieRenderer, Effects
  input/                  InputManager, VirtualJoystick
  ui/                     UIManager, styles.css
  save/                   SaveSystem (versioniert, validierend)
  perf/                   PerfMonitor (FPS, p95, adaptive Auflösung)
  audio/                  AudioSystem (prozedural)
tests/unit/               Vitest – Simulation, Kollision, Navigation, Kampf, Input, Speicherung, Perf
tests/e2e/                Playwright – Desktop, emulierte Mobilgeräte, Screenshots, Rendering-Perf
```

## 4. Systeme im Detail

### Game Loop
`GameLoop` – feste Simulationsschrittweite 1/60 s mit Akkumulator; Rendering mit variabler Rate und
Interpolation (`px/pz` → `x/z`). Frame-Deltas werden auf 100 ms begrenzt, maximal 5 Schritte pro Frame
(kein „Spiral of Death“ nach Tab-Wechsel oder auf langsamen Geräten).

### Spielzustand
`GameStateMachine` mit expliziter Übergangstabelle
(`boot → menu → playing ⇄ paused`, `playing → gameover|victory → playing|menu`). Ungültige Übergänge
werden abgelehnt (getestet).

### Welt, Kollision, Navigation
- `WorldLayout` ist reine Daten (Gebäude, Fahrzeuge, Laternen, Requisiten). Neue Bezirke = neue
  Layout-Module.
- `CollisionWorld`: statische Hindernisse als **orientierte Boxen** und **Kreise** auf der XZ-Ebene,
  Broad-Phase über 4-m-Gitter. Spieler/Zombies sind Kreise; Auflösung über minimalen Trennvektor.
  Raycasts (Kugeln, Sichtlinie) über Slab-Test; einzelne Hindernisse blockieren Kugeln nicht (z. B.
  Sägeböcke, Laternenmasten).
- `NavField`: **Flow-Field** (Dijkstra auf 1-m-Raster, 8-Nachbarschaft, keine Ecken-Abkürzung) vom
  Spieler aus. Nur neu berechnet, wenn der Spieler die Zelle wechselt (max. alle 0,2 s). Jeder Zombie
  liest O(1) die Richtung seiner Zelle → hunderte Agenten umlaufen Hindernisse ohne Einzel-Pathfinding.
  In Nahdistanz mit Sichtlinie verfolgen Zombies direkt.

### Gegner
`EnemyManager` mit `ObjectPool<Zombie>` und `SpatialHash` (2-m-Zellen) für Separation und
Kugel-Treffer. Zustände: `chase → attack (Ausholphase) → chase`, `stagger` bei Treffer, `dying`
(Umfallen, Einsinken, dann Rückgabe an den Pool). Gegnertypen sind Datensätze (`EnemyTypes.ts`) –
Bosse/Spezialtypen werden über neue Einträge plus optionale Verhaltens-Hooks ergänzt.

### Kampf
- `Weapon` (Feuerrate, Magazin, Nachladen) aus `WEAPONS`-Daten.
- `ProjectileSystem`: gepoolte Projektile mit **Swept-Segment-Kollision** (kein Durchtunneln).
- `computeDamage()` ist eine pure Funktion (Distanzabfall, Krit, Multiplikatoren für spätere Upgrades).

### Spawning & Schwierigkeit
`difficultyAt(t)` ist eine pure Kurve (max. lebende Zombies, Intervall, LP- und Tempo-Multiplikator).
`SpawnDirector` wählt Punkte im Distanzband 19–36 m, die begehbar, per Flow-Field erreichbar und
möglichst **außerhalb des Kamera-Frustums** sind; jede Minute eine „Surge“ aus einer Richtung.
Obergrenze abhängig von der Qualitätsstufe (70/110/150).

### Rendering
- **MaterialLibrary:** geteilte Materialien; auf *Low* Lambert statt PBR (billigere Fragment-Shader).
- **StaticBatcher:** alle statischen Weltteile werden pro (Material × Schattenflags [× optional
  räumlicher Chunk]) zu einem Mesh zusammengeführt → aus ~1000 Einzelobjekten werden **68 Meshes**.
  Gemessen: Chunking (64 m) ergab mehr Draw Calls als es durch Culling sparte (Low: 132 vs. 86–93),
  daher aktuell ein einziger Chunk. Bei größeren Karten wird Chunking wieder aktiviert.
- **ZombieRenderer:** ein `InstancedMesh` pro Körperteil (6) + Blob-Schatten → 7 Draw Calls für die
  gesamte Horde; Animation (Gehen, Ausholen, Zuschlagen, Stagger, Umfallen) wird pro Instanz auf der CPU
  als Matrix berechnet; Farbe pro Instanz (Varianten, Treffer-Blitz).
- **Effects:** Partikel, Blut-Decals, Leuchtspuren als feste `InstancedMesh`-Puffer (Ringpuffer).
- **Dynamische Gebäude-Occlusion (`render/Occlusion.ts`, seit 0.1.2):** ersetzt das frühere lokale
  Kreis-Cutout. Jedes Gebäude (20 spielbare + 48 Kulisse) bekommt eine ID, die der `StaticBatcher` als
  Vertex-Attribut `aOcc` in die zusammengeführte Geometrie schreibt – Batching und Draw Calls bleiben
  unverändert. Ein Uniform-Array (`vec4[32]`, 128 IDs) hält pro Gebäude einen Fade-Wert; die Materialien
  der Gebäude-Batches verwerfen per `onBeforeCompile` gedithert Fragmente (Screen-Door). Alles bleibt
  opak: keine Transparenz-Sortierung, korrekter Depth Buffer, kein Post-Processing. Die untersten 0,95 m
  bleiben als Grundriss sichtbar. Ein eigenes `customDepthMaterial` blendet auch den Schatten aus.
  `OcclusionController` entscheidet auf der CPU (~40 µs/Frame): Strahlen vom Spieler, von zwei Punkt-
  ringen (4,5 m / 9 m) und von bis zu 16 Zombies (≤ 18 m) zur Kamera gegen die Gebäude-Boxen (+0,6 m
  Rand). Ringpunkte dürfen nur Gebäude ausblenden, die vor dem Spieler liegen. 0,35 s Haltezeit und
  weiche Übergänge (0,18 s aus / 0,32 s ein) verhindern Flackern. Rein visuell: Kollision, Wegfindung
  und Schüsse nutzen weiterhin die unveränderten Layout-Daten.
- **Beleuchtung:** Hemisphere + Mond (Directional, Schattenkamera folgt dem Spieler, Texel-Snapping),
  Taschenlampe (SpotLight, auf *High* mit Schatten), Mündungsfeuer-PointLight. Laternen nutzen
  additive „Lichtpfützen“ statt echter Lichter (konstante Shaderkosten). Exponentieller Nebel.

### Qualität & Performance
`Quality.ts`: Low/Medium/High (+ Auto-Heuristik aus Touch, Kernen, `deviceMemory`). Steuert
Pixel-Ratio-Obergrenze, Schatten, Schattenauflösung, Zombie-Schatten, Partikelbudget, Zombie-Limit,
Antialiasing. `PerfMonitor` misst gleitend FPS/p95 und senkt bei anhaltend < 45 FPS die Renderauflösung
schrittweise (bis 0,6), erhöht sie bei Reserve wieder (Hysterese).

### Plattform-Robustheit
- WebGL-Kontextverlust: `preventDefault`, Spiel pausiert, Overlay; nach `webglcontextrestored`
  automatische Wiederherstellung (Three.js lädt Ressourcen neu).
- App-Wechsel: `visibilitychange` → Pause, AudioContext suspend, Loop stoppt; bei Rückkehr kein
  Zeitsprung (Clock-Reset).
- Gesten: `touch-action: none`, `overscroll-behavior: none`, `touchstart/move` `preventDefault`,
  `gesturestart` (iOS-Pinch), Kontextmenü und Doppeltipp-Zoom unterdrückt; `user-scalable=no`.
- Safe Areas: `viewport-fit=cover` + `env(safe-area-inset-*)` für HUD und Menüs.
- Hochformat auf Touch-Geräten → Hinweis „Gerät drehen“ + Pause.
- Speicherung über `localStorage` mit Validierung; Ausfälle (Safari Private Mode, Quota) werden
  abgefangen.

### Debug-/Test-Schnittstelle und Builds
| Build | Befehl | Ausgabe | `window.__DD__` |
|---|---|---|---|
| Öffentlich (GitHub Pages) | `npm run build` | `dist/` | **nein** (statisch entfernt, geprüft durch `npm run check:public`) |
| Browser-Tests | `npm run build:e2e` (`--mode e2e`, `.env.e2e`) | `dist-e2e/` | ja |
| Entwicklung | `npm run dev` | – | ja |

`window.__DD__` zeigt auf die `Game`-Instanz; die Browser-Tests nutzen sie für Zustandsabfragen sowie
`session.debugSpawn()` / `debugKillPlayer()`. Spieler erreichen ohne Hook: F3 bzw. „Show FPS“
(Overlay) und **Einstellungen → DIAGNOSTICS** (`perf/Diagnostics.ts`, rein lokaler Bericht mit
Kopierfunktion, keine Telemetrie).

### Test-Infrastruktur
`scripts/serve-static.mjs` (abhängigkeitsfreier Static-Server) liefert `dist-e2e/` auf :4173 und den
öffentlichen Build unter `/dead-district/` auf :4174 – identisch zur GitHub-Pages-Struktur.
Playwright-Projekte: `chromium-*`, `emulated-*` (Chromium-Geräteemulation), `webkit-*` (Playwright-WebKit).

## 5. Erweiterungspunkte
| Vorhaben | Ort |
|---|---|
| Neue Waffe | Eintrag in `WEAPONS`, ggf. Pellets/Spread nutzen |
| Neuer Gegnertyp / Boss | Eintrag in `ENEMY_TYPES`, Verhalten in `EnemyManager.think` per Typ-Hook |
| Neuer Bezirk | Neues Layout-Modul (`WorldLayout`), `CityBuilder` baut automatisch |
| Upgrades/Perks | `computeDamage({ multiplier })`, Spieler-Stats in `config.ts` → Run-Modifikatoren |
| Neue Effekte | `Effects.burst()` / Events auf dem `EventBus` |

## 6. Bekannte technische Schulden
- Draw Calls (gemessen: Low 86–93, Medium 137–144, High 172–191 inkl. Schatten-Pässe) sind auf
  Medium/High noch höher als ideal; weitere Material-Konsolidierung (Texturatlas, Vertex-Farben für
  Fahrzeuglacke) geplant.
- Animationen sind prozedural (keine Skelett-Animation).
- Kein Asset-/Textur-Streaming; alle Texturen werden beim Start erzeugt (~10–15 MB GPU-Speicher).
