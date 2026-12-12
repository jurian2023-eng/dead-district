# DEAD DISTRICT – Roadmap

Status-Legende: ✅ erledigt · 🟡 teilweise · ⬜ offen

## Phase 01 – Foundation & Core Gameplay (v0.1.0-alpha) ✅ Kontrollpunkt erreicht
- ✅ Projekt-Setup (TypeScript, Three.js, Vite, Vitest, Playwright)
- ✅ Modulare Architektur (Simulation getrennt von Rendering)
- ✅ Spielbarer Stadtbezirk (Kreuzung, Gebäude, Fahrzeuge, Laternen, Absperrungen, Trümmer)
- ✅ Isometrische Folgekamera, Twin-Stick-Touch, WASD + Maus
- ✅ Spieler, Startwaffe, Zombie-Typ „Walker“, Flow-Field-Navigation
- ✅ 5-Minuten-Survival-Runde mit Menü, Pause, Game Over, Neustart, Ergebnis
- ✅ Qualitätsstufen, adaptive Auflösung, Kontextverlust, App-Wechsel
- ✅ Unit- und Browser-Tests, Screenshots, Dokumentation
- ⬜ Messung auf echten Smartphones/Tablets (siehe Bericht)

## Phase 01.1 – Deployment, Stabilisierung & Mobile Validation (v0.1.1-alpha)
- ✅ Lauf-Animation (seitwärts/rückwärts), Helligkeit, Erkennbarkeit, Kamerawinkel
- ✅ Debug-Hook aus öffentlichem Build entfernt, Diagnoseansicht mit Kopierfunktion
- ✅ WebKit-Tests, Public-Build-Tests, CI, GitHub-Pages-Workflow
- ⬜ Rückmeldungen echter Smartphone-Tests (Diagnoseberichte) auswerten

## Phase 01.2 – Dynamic Building Occlusion & Visibility Fix (v0.1.2-alpha)
- ✅ Dynamisches Ausblenden verdeckender Gebäude (Grundriss bleibt), weiche Übergänge, kein Flackern
- ✅ Schatten ausgeblendeter Gebäude, gleiche Draw Calls, alle Qualitätsstufen, Chromium + WebKit
- ⬜ Bestätigung auf echtem iPhone/Android

## Phase 02 – Combat & Progression (v0.2.0-alpha) 🟡 Kontrollpunkt – wartet auf Freigabe
- ✅ XP-Drops (Pooling, Verschmelzen, Limit 90), Level-Kurve, XP-Leiste und Level-Anzeige
- ✅ Level-up-Menü: 3 Karten pro Level, Touch, Maus und Tasten 1–3, pausiert und blockiert Spiel-Eingaben
- ✅ 14 datengetriebene Upgrades: Seltenheiten, Maximalstufen, Grenzen, Ersatzkarte
- ✅ Waffen Breacher, Viper und Sentinel plus Sidearm; Reservemunition, Waffenwechsel, Waffenfunde
- ✅ Loot: Heilung klein/groß, Munition, Schaden- und Tempo-Boost; Lebensdauer, Limits, keine Drops in Hindernissen
- ✅ Runner und Brute (eigene Optik und Animation, Brute-Telegraph), dynamischer Gegnermix
- ✅ Boss THE BUTCHER: Slam, Charge und Roar mit Telegraph, Wutphase, Bossleiste, Zeitlimit, Sieg nur durch Boss-Kill
- ✅ Ergebnisbildschirm (Level, XP, Kills pro Typ, Waffen, Upgrades, Boss, Punkte)
- ✅ Unit- und Browser-Tests inkl. vollständiger Runde (Chromium + WebKit), Screenshots, Performance-Vergleich
- ⬜ Balancing mit echten Spielern und auf echten Smartphones bestätigen
- ➡ verschoben: Spitter (Fernkampf-Gegner), Nahkampfwaffe, Trefferzonen/Headshots,
  Schadenszahlen, Kill-Combos, Gamepad – nicht Teil des Phase-02-Auftrags, Kandidaten für spätere Phasen

## Phase 03 – World & Missions
- Mehrere Bezirke als Module (Tankstelle, Krankenhaus-Vorplatz, Park, U-Bahn-Eingang)
- Missionsziele (Generator aktivieren, Funkspruch absetzen, Evakuierung erreichen)
- Interaktive Objekte (Türen, explodierende Fässer, Autoalarme als Köder)

## Phase 04 – Survival & Content
- Ressourcen (Batterie der Taschenlampe, Medkits, Barrikaden bauen)
- Tag/Nacht- bzw. Wettervarianten (Regen, dichter Nebel)
- Endlosmodus, tägliche Herausforderungen (lokal, Seed-basiert)

## Phase 05 – Long-Term Progression
- Meta-Progression zwischen Runden (Charaktere, Perks, Freischaltungen)
- Erfolge, Statistiken, Speicherstand-Export/Import

## Phase 06 – Visual & Audio Quality
- Charaktermodelle mit Skelett-Animation (eigene, prozedural oder selbst modelliert, glTF)
- Post-Processing (Bloom, Farbkorrektur) – nur auf „High“
- Dekal-System, bessere Gebäudevielfalt, Innenräume sichtbar durch Fenster
- Musik (prozedural/eigene Komposition), Raumklang

## Phase 07 – Mobile Optimization
- Messungen auf echter Hardware (ältere iPhones, iPads, Android-Mittelklasse)
- Texturkompression (KTX2/Basis), Geometrie-LOD, Shader-Varianten
- Thermal-Throttling-Erkennung, Akkusparmodus (30-FPS-Lock)
- PWA-Offlinefähigkeit (Service Worker)

## Phase 08 – Release
- GitHub-Pages-Deployment (nach Freigabe), Versionierung, Release-Notes
- Barrierefreiheit (Farbenblind-Modus, Steuerungsanpassung), Lokalisierung (DE/EN)
- Datenschutzprüfung (keine Tracker), Abschluss-QA

## Optionale spätere Erweiterung
- Multiplayer (Koop) – ausdrücklich nicht Teil der Phasen 01–08-Pflichtumfänge
