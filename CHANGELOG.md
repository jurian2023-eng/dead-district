# Changelog

Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach SemVer.

## [0.1.2-alpha] – 2026-12-12 – Phase 01.2: Dynamic Building Occlusion & Visibility Fix
### Geändert
- **Dynamische Gebäude-Occlusion ersetzt das lokale Cutout.** Gebäude, die zwischen Kamera und
  Spieler, seiner näheren Umgebung (Ringe 4,5 m / 9 m) oder nahen Zombies (≤ 18 m) liegen, werden
  nahezu vollständig ausgeblendet; nur ein ~1 m hoher Grundriss bleibt als Hindernis-Umriss sichtbar.
  Weiche Übergänge (0,18 s aus / 0,32 s ein), 0,35 s Haltezeit und Randtoleranz gegen Flackern.
  Mehrere Gebäude gleichzeitig möglich; Gebäude außerhalb des relevanten Bereichs bleiben sichtbar.
- Schatten ausgeblendeter Gebäude werden mit ausgeblendet (eigenes Depth-Material).
- Funktioniert innerhalb des Static Batchings (Gebäude-ID als Vertex-Attribut): **gleiche Draw Calls
  und Dreiecke** wie zuvor, kein Post-Processing, keine transparente Sortierung.
- Diagnosebericht zeigt die Anzahl ausgeblendeter Gebäude.

### Unverändert
- Rein visuell: Kollision, Wegfindung, Kartenstruktur und Kampfsystem (Schüsse werden weiterhin von
  Wänden gestoppt – per Browser-Test geprüft).

### Entfernt
- Bildschirmkreis-Cutout-Shader (`applyCutout`, `cutoutUniforms`).

### Behoben
- Spieler hinter hohen Gebäuden war fast vollständig verdeckt (Rückmeldung vom ersten iPhone-Test).

## [0.1.1-alpha] – 2026-12-12 – Phase 01.1: Deployment, Stabilisierung & Mobile Validation
### Hinzugefügt
- **Diagnoseansicht** (Einstellungen → DIAGNOSTICS): Version, aktuelle/durchschnittliche FPS, Frame-Time
  (Ø/p95), Draw Calls, Dreiecke, Zombies, Grafikqualität (inkl. Begründung der Auto-Wahl),
  Render-Skalierung, Pixel-Ratio, Viewport-/Puffer-/Bildschirmauflösung, WebGL-Version, GPU,
  Gerätekennzahlen. **COPY REPORT** kopiert einen kompakten Textbericht (Clipboard-API mit Fallback).
  Rein lokal – keine Telemetrie, keine Übertragung.
- Verständliche Fehlermeldung, wenn WebGL 2 fehlt (unterscheidet „nur WebGL 1“ und „kein WebGL“).
- Playwright-**WebKit**-Tests (Desktop + iPhone-Emulation) und Tests des **öffentlichen Builds** unter dem
  GitHub-Pages-Unterpfad `/dead-district/` (Chromium + WebKit).
- GitHub-Actions-CI (Build, Public-Build-Prüfung, Unit-Tests, Browser-Tests Chromium + WebKit) und
  Pages-Deployment-Workflow.
- `npm run build:e2e` (Test-Build mit Debug-Hook) und `npm run check:public` (Prüfung des öffentlichen Builds).

### Geändert
- Spieler-Beine folgen der Laufrichtung: **Seitwärtslaufen** (Hüfte dreht mit) und **Rückwärtslaufen**
  (Rückwärtsschritt) bei weiterhin zielendem Oberkörper.
- Helligkeit/Kontrast moderat erhöht (Belichtung, Umgebungslicht, Laternen-Lichtkegel, weniger Nebel).
- Bessere Erkennbarkeit: hellere Zombie-Farben + schwaches Eigenleuchten, hellerer Spieler, deutlicherer
  Spielerring; auf kleinen Displays (< 600 px kurze Seite) rückt die Kamera bis zu 16 % näher.
- Kamerawinkel geringfügig flacher (~49° statt ~54°) nach Screenshot-Vergleich.
- Audio-Freischaltung zusätzlich über `touchend`/`click` inkl. stillem Puffer (iOS-Safari-Verhalten).

### Entfernt / Sicherheit
- `window.__DD__` ist im öffentlichen Produktionsbuild **nicht mehr enthalten** (nur Dev-Server und
  Test-Build). Der FPS-Overlay bleibt über die Einstellungen zugänglich.

## [0.1.0-alpha] – 2026-12-12 – Phase 01: Foundation & Core Gameplay
### Hinzugefügt
- Projektgrundlage: TypeScript 5, Three.js r187, Vite 8, Vitest 5, Playwright 1.63
- Headless-Gameplay-Simulation (`GameSession`) mit fester Schrittweite (60 Hz)
- Stadtbezirk aus echten 3D-Objekten: Straßenkreuzung, Bürgersteige, 20 Gebäude + Hintergrundbebauung,
  15 Fahrzeuge (inkl. Polizei mit Lichtbalken, ausgebrannte Wracks), 46 Laternen (an/aus/flackernd),
  Absperrungen (Betonbarrieren, Sägeböcke, Sandsäcke, Container, Bus), Trümmer, Pfützen, Blutspuren
- Prozedurale Texturen (Asphalt, Gehweg, Fassaden mit beleuchteten Fenstern, Ladenfronten) und Sounds
- Static Batching mit räumlichen Chunks, instanziertes Zombie-Rendering
- Gebäude-Cutout-Shader (Spieler bleibt hinter Gebäuden sichtbar)
- Spieler: Bewegung, Rotation, LP, Unverwundbarkeitsfenster, Animationen, Taschenlampe, Tod
- Startwaffe „M-19 Sidearm“ (Magazin, Nachladen, Streuung, Distanzabfall, kritische Treffer, Rückstoß)
- Zombie „Walker“: Flow-Field-Wegfindung, Separation, Angriff mit Ausholphase, Stagger, Knockback, Tod
- Spawn-Director: Spawns außerhalb des Sichtfelds, Schwierigkeitskurve, Surges jede Minute
- 5-Minuten-Runde, Menü, Pause, Einstellungen, Game Over / Sieg, Ergebnis, Bestwerte (localStorage)
- Touch-Twin-Stick (Multitouch), Auto-Fire, WASD + Maus, Gestenunterdrückung, Hochformat-Hinweis
- Qualitätsstufen Low/Medium/High/Auto, adaptive Auflösung, FPS-Overlay (F3)
- WebGL-Kontextverlust- und App-Wechsel-Behandlung
- 65 Unit-Tests, 29 Browser-E2E-Tests (Desktop + emulierte Mobilgeräte), Screenshots
### Behoben (während Phase 01)
- Menü-Buttons auf Touch-Geräten nicht antippbar (touchstart-preventDefault)
- `wrapAngle`-Grenzfall bei ±π
- Static-Batching-Chunks bei negativen Koordinaten (206 → 68 Meshes, ~35 % weniger Draw Calls)
- Dokumentation: README, PROJECT_VISION, ARCHITECTURE, ROADMAP, CHANGELOG
