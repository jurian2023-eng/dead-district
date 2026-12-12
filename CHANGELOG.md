# Changelog

Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach SemVer.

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
