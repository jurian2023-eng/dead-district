# Abschlussbericht – Phase 01: Foundation & Core Gameplay

**Version:** 0.1.0-alpha · **Datum:** 2026-12-12
**Repository:** `jurian2023-eng/dead-district` · **Branch:** `claude/dead-district-phase-01-7f0pjo`
**Status:** Kontrollpunkt Phase 01 erreicht – spielbarer technischer Prototyp. Nicht veröffentlicht.

## 1. Entwicklungsumgebung (geprüft)
- Linux-Container, Node.js 22.23, npm 10.9, 4 CPU-Kerne, keine GPU
- Chromium + Playwright 1.63 vorinstalliert; WebGL2 nur über **SwiftShader (Software-Rendering)**
- npm-Registry erreichbar → TypeScript/Three.js/Vite/Vitest wie bevorzugt einsetzbar, keine Abweichung nötig

## 2. Implementierte Funktionen
| Bereich | Umfang |
|---|---|
| Welt | Kreuzung zweier 4-spuriger Straßen, Bürgersteige mit Bordstein, Zebrastreifen/Markierungen, 20 bespielbare Gebäude (4 Stile, Dachaufbauten, Wassertanks, Feuertreppen, Ladenfronten mit Markisen), Hintergrundbebauung bis in den Nebel, 15 Fahrzeuge (Limousine, SUV, Polizei mit blinkendem Lichtbalken, Brandwracks), 46 Laternen (an/aus/flackernd, Lichtkegel am Boden), Betonbarrieren, Sägeböcke, Sandsäcke, Container, Bus, Fässer, Müllcontainer, Schutt, Müllsäcke, Hydranten, Papier, Pfützen, Blut- und Brandspuren, Parkplatz, Gassen/Hinterhöfe |
| Atmosphäre | Nacht, Mondlicht mit Schatten, Taschenlampe als Hauptlicht, exponentieller Nebel, ACES-Tonemapping, beleuchtete Fenster (Emissive-Maps) |
| Kamera | Schräg-isometrische Perspektivkamera, gedämpftes Folgen, Blickrichtungs-Vorlauf, Screen-Shake, Gebäude-Cutout um den Spieler |
| Steuerung | WASD/Pfeile + Maus + Klick/Leertaste; Touch-Twin-Stick (frei positionierbar, Multitouch), Auto-Fire mit Auto-Aim, Gestenblockade, Hochformat-Hinweis, Safe Areas |
| Spieler | Bewegung mit Beschleunigung, Rotation zur Zielrichtung, 100 LP, Unverwundbarkeitsfenster, Geh-/Rückstoß-/Treffer-/Todesanimation, Startwaffe „M-19 Sidearm“ (14 Schuss, Nachladen) |
| Zombies | Typ „Walker“: Spawn außerhalb der Sicht, Flow-Field-Verfolgung um Hindernisse, Separation, Angriff mit Ausholphase, LP, Treffer-Blitz + Stagger + Knockback, Umfallen/Einsinken, Pooling; datengetrieben erweiterbar |
| Kampf | Projektile mit Swept-Kollision, Wände stoppen Kugeln, Distanzabfall, Krits, Blut/Funken/Decals/Leuchtspuren/Mündungsfeuer, prozedurale Sounds |
| Runde | Startmenü, 5:00-Countdown, LP-Leiste, Abschusszähler, Munition, steigende Schwierigkeit + Surges (jede Minute), Pause, Einstellungen, Game Over / Sieg, Ergebnis (Zeit, Kills, Trefferquote, Schaden, Score), Bestwerte, Neustart |
| Technik | Fixed-Step-Loop, Object Pools, Spatial Hash, Static Batching, Instancing, Qualitätsstufen, adaptive Auflösung, FPS-Overlay, WebGL-Kontextverlust, App-Wechsel-Pause, localStorage mit Validierung |

## 3. Screenshots (echte Renderings aus dem Produktionsbuild, Chromium/SwiftShader, Qualität „High“)
| | |
|---|---|
| ![Menü](screenshots/01-menu.jpg) | ![Straße](screenshots/02-street.jpg) |
| ![Kampf](screenshots/03-combat.jpg) | ![Parkplatz](screenshots/04-parking-lot.jpg) |
| ![Game Over](screenshots/05-game-over.jpg) | ![Mobil (emuliert)](screenshots/06-mobile-landscape.jpg) |

## 4. Tests
| Suite | Anzahl | Ergebnis |
|---|---|---|
| Unit (Vitest, Node) | 65 | 65 bestanden |
| E2E Desktop (Chromium 1280×720 + 1920×1080/1024×768/800×450) | 14 | 14 bestanden |
| E2E emuliert iPhone 13 quer / iPad (7. Gen.) quer / Pixel 7 quer | 3 × 5 = 15 | 15 bestanden |

Abgedeckt: Bewegung, Kollision (AABB/OBB/Kreis, Bounds, Raycast), Flow-Field-Navigation inkl.
Umlaufen von Wänden, Gegnerverhalten (Verfolgen, Angriff, Cooldown, Stagger, Tod, Separation),
Schadensberechnung, Waffe (Feuerrate, Magazin, Nachladen), Projektile (Treffer, kein Tunneling,
Wände), Spawn-System (Distanzband, begehbar, erreichbar, außerhalb der Sicht, Obergrenzen, Surges),
Spielzustände (FSM, Pause, Sieg nach 5 Min., Game Over, Neustart, Menü), Touch-Eingaben (Joystick-Logik,
Multitouch-Zuordnung, CDP-Multitouch im Browser), Gestenblockade (kein Scroll/Zoom), Displaygrößen
(HUD innerhalb des Viewports), Kontextverlust, App-Wechsel, Persistenz, Produktionsbuild,
Performance bei 0/25/50/75/150 Zombies.

### 4.1 Ergebnis des finalen Komplettlaufs
Finaler Lauf auf dem committeten Stand (`npm run build && npm test && npm run test:e2e`):
**Unit 65/65 bestanden, E2E 29/29 bestanden** (Desktop 14, emuliert iPhone 5, iPad 5, Pixel 5;
Laufzeit E2E ≈ 5 min wegen Software-Rendering). Keine übersprungenen oder instabilen Tests.

**Während der Entwicklung durch Tests gefundene und behobene Fehler:**
1. `touchstart`-`preventDefault` auf dem App-Container unterdrückte Klicks → START-Button auf echten
   Touch-Geräten nicht antippbar. Behoben (Gestenblockade nur außerhalb von UI-Elementen).
2. `wrapAngle` lieferte an der Grenze ±π den falschen Wert. Behoben.
3. Static-Batching-Chunks wurden bei negativen Koordinaten falsch berechnet (206 statt 68 Meshes). Behoben.

## 5. Gemessene Performance
**Wichtig:** Alle Browser-Messungen erfolgten mit **Software-Rendering (SwiftShader, CPU)** in einem
Container ohne GPU. Absolute FPS sind daher **nicht** auf echte Geräte übertragbar; aussagekräftig sind
Draw Calls, Dreiecke und relative Trends.

| Qualität | Zombies | FPS (SwiftShader) | Ø Frame | p95 Frame | Draw Calls | Dreiecke |
|---|---|---|---|---|---|---|
| Low | 0 / 50 / 150 | 10.6 / 9.6 / 8.3 | 95 / 104 / 121 ms | 128 / 119 / 146 ms | 86 / 93 / 93 | 29k / 36k / 51k |
| Medium | 0 / 50 / 150 | 7.8 / 7.3 / 6.7 | 128 / 137 / 150 ms | 187 / 167 / 205 ms | 137 / 144 / 144 | 48k / 55k / 69k |
| High | 0 / 50 / 150 | 7.3 / 6.8 / 5.8 | 137 / 147 / 173 ms | 178 / 169 / 228 ms | 172 / 191 / 191 | 64k / 86k / 128k |

Viewport 1280×720, Pixel-Ratio 1. Zombie-Zahl erhöht die Draw Calls dank Instancing nur um 7
(Low/Medium) bzw. 19 (High, inkl. Schatten-Pass).

**Simulation (CPU, Node, ohne Rendering):** 0,14 ms (25 Zombies), 0,15 ms (75), 0,24 ms (150) pro
60-Hz-Schritt. Selbst bei 4–5× langsameren Mobil-CPUs bleibt die Logik deutlich unter 2 ms/Frame.

**Download:** ~176 KB gzip (Three.js 145 KB + Spiel 31 KB + CSS 2 KB), keine Asset-Dateien.

## 6. Mobile-Kompatibilität – ehrliche Einordnung
- ✅ **Emuliert getestet** (Chromium-Device-Emulation): iPhone 13 quer, iPad 7. Gen. quer, Pixel 7 quer –
  Touch-Steuerung, Multitouch, Auto-Fire, Gestenblockade, HUD-Platzierung, Hochformat-Hinweis.
- ❌ **Nicht getestet:** echtes iOS Safari (WebKit), echte iPhones/iPads/Android-Geräte, echte mobile GPUs,
  thermisches Drosseln, Akkuverbrauch. Es wird **keine** reale Gerätekompatibilität oder FPS-Zahl
  behauptet. WebKit-Tests waren in der Umgebung nicht verfügbar (nur Chromium installiert).
- Für iOS berücksichtigt (ungeprüft): `viewport-fit=cover`, Safe Areas, `gesturestart`-Blockade,
  WebAudio-Unlock bei erster Geste, `webkitAudioContext`, kein Element-Fullscreen auf iPhone (abgefangen).

## 7. Bekannte Fehler / Einschränkungen
- Auf echter Hardware ungemessen (siehe oben). Die Auto-Qualitätsheuristik ist eine Schätzung.
- Der Spieler-Laufzyklus richtet die Beine an der Blickrichtung aus, nicht an der Laufrichtung
  (Rückwärtslaufen sieht aus wie Vorwärtslaufen).
- Zombies können sich in engen Gassen gelegentlich kurz stauen (Stuck-Nudge löst das nach ~0,8 s).
- Fullscreen wird beim Start auf Touch-Geräten angefordert; auf iPhone-Safari nicht möglich (Browser-Limit).
- Qualitätswechsel von/zu „Low“ wechselt den Materialtyp erst nach Neuladen (Hinweis in den Einstellungen).
- Bei Kontextverlust wird nach der Wiederherstellung nicht automatisch fortgesetzt (bewusst: Spieler
  entscheidet per „Resume“).
- `window.__DD__` ist im Produktionsbuild als Debug-/Test-Schnittstelle zugänglich (Einzelspieler,
  ermöglicht aber Schummeln über die Konsole).

## 8. Visuelle Schwachstellen
- Figuren bestehen aus Primitiven (Boxen/Kapseln) ohne Skelett-Animation – wirkt „Low-Poly-Prototyp“,
  Arme der Zombies sind schwebende Boxen.
- Gesamtbild sehr dunkel; Laternen-Lichtkegel auf dem Boden eher schwach, Gebäudefassaden aus der
  Draufsicht kaum sichtbar (Dächer dominieren).
- Fahrzeuge erkennbar, aber kantig; keine Reifenprofile, keine Detailtexturen.
- Fassadenmuster wiederholt sich alle 16 m; nur 2 Varianten pro Stil.
- Keine Post-Effekte (Bloom/Color-Grading), keine weichen Schatten auf Low.
- Blut-Decals verschwinden nicht weich (Ringpuffer).

## 9. Nicht umgesetzte Anforderungen
- Tests auf echten Smartphones/Tablets und echtem Safari (Umgebung erlaubt es nicht).
- Echte FPS-Messung auf GPU-Hardware (60/30-FPS-Ziele daher **unbestätigt**).
- Öffentliche Veröffentlichung (bewusst nicht erfolgt; Build ist GitHub-Pages-fähig).
Alle übrigen Punkte der Phase-01-Spezifikation sind umgesetzt und automatisiert geprüft.

## 10. Verbesserungsvorschläge
1. Gerätetest-Session: `npm run dev` im WLAN, F3-Overlay auf 2–3 echten Geräten ablesen
   (älteres iPhone, iPad, Android-Mittelklasse) und Qualitätsheuristik kalibrieren.
2. Draw Calls weiter senken (Texturatlas für Fassaden/Ladenfronten, Vertex-Farben für Lacke).
3. Laufrichtungs-abhängige Beinanimation (Strafing) und eigenes, glTF-basiertes Charaktermodell.
4. Helligkeit/Kontrast-Pass und optionaler Bloom auf „High“.
5. Debug-Schnittstelle hinter Query-Parameter (`?debug`) verstecken, sobald Ranglisten o. Ä. kommen.
6. WebKit-Playwright in CI ergänzen (bessere Safari-Annäherung).

## 11. Starten und Testen
```bash
npm install
npm run dev          # http://localhost:5173  (Handy: Network-URL im selben WLAN)
npm run build && npm run preview   # Produktionsbuild auf http://localhost:4173
npm test             # 65 Unit-Tests
npm run test:e2e     # Browser-Tests (benötigt vorher npm run build)
```
Im Spiel: F3 bzw. Einstellungen → „Show FPS“ zeigt FPS, p95, Draw Calls, Dreiecke und Render-Skalierung.

## 12. Empfehlung für Phase 02
Zuerst **ein kurzer Realgeräte-Check** (Punkt 10.1), da er Balancing und Qualitätsstufen beeinflusst.
Danach Phase 02 „Combat & Progression“ in dieser Reihenfolge: (1) In-Run-Levelups mit Upgrade-Auswahl
(größter Motivationshebel des Genres), (2) 2–3 weitere Waffen + Pickups, (3) Gegnertypen Runner und
Brute, (4) erster Boss zum Rundenende, (5) Gamepad. Die bestehende datengetriebene Struktur
(`WEAPONS`, `ENEMY_TYPES`, `computeDamage({multiplier})`, EventBus) ist dafür vorbereitet.
