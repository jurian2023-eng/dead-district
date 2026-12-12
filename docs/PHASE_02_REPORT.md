# DEAD DISTRICT – Phase 02 Report (0.2.0-alpha)

Stand: 2026-12-12 · Branch `claude/dead-district-phase-02` · **nicht veröffentlicht**.
Die öffentliche Version auf GitHub Pages bleibt 0.1.2-alpha, bis die Projektleitung Phase 02 freigibt.

## Legende

| Status | Bedeutung |
|---|---|
| **I** | implementiert |
| **A** | automatisiert getestet (Unit-Test oder Browser-Test) |
| **V** | visuell geprüft (Screenshot aus dem echten Build angesehen) |
| **–** | nicht geprüft |

Browser-Tests laufen in Chromium und Playwright-WebKit auf Linux mit Software-WebGL (SwiftShader).
Die Phone-Projekte sind **Emulation**, keine echten Geräte. Ein echtes iPhone oder Android-Gerät wurde **nicht** getestet.

## Features und Prüfstatus

| Feature | I | A | V | Anmerkung |
|---|---|---|---|---|
| XP-Kugeln, Drift, Magnet, Verschmelzen, Limit 90 | ✓ | ✓ | ✓ | Unit: Limit, Verschmelzen, Magnet. Screenshot 10 |
| Level-Kurve, mehrfache Level-ups, Reset bei Neustart | ✓ | ✓ | – | Unit |
| Level-up-Menü (3 Karten, Pause) | ✓ | ✓ | ✓ | Maus, Tasten 1–3, Touch-Tippen (iPhone-Emulation, WebKit-iPhone). Screenshots 11, 16 |
| Keine Schüsse oder Bewegung durch Menü-Eingaben | ✓ | ✓ | – | Unit plus Browser (Maus, Tastatur, Touch) |
| App-Wechsel während der Kartenwahl | ✓ | ✓ | – | Browser (simuliertes `visibilitychange`) |
| 14 Upgrades, Seltenheit, Maximalstufen, Grenzen, Fallback | ✓ | ✓ | ✓ | Unit: Grenzen, NaN, Maximierung, Fallback |
| 4 Waffen mit Werten, Modell, Mündungsfeuer, Sound | ✓ | ✓ (Werte, Reserve) | ✓ (Modelle) | Sounds **nur synthetisiert, nicht angehört** |
| Waffenwechsel Q, Mausrad, Waffenknopf | ✓ | ✓ (Q, Knopf) | ✓ | Mausrad nicht automatisiert getestet |
| Reservemunition und Wechsel zur Sidearm bei leerer Waffe | ✓ | ✓ | – | Unit |
| Loot: Heilung klein/groß, Munition, Waffe, Schaden-/Tempo-Boost | ✓ | ✓ | ✓ | Unit plus Browser (Loot/HUD-Test) |
| Runner und Brute | ✓ | ✓ (Spawn-Mix, Werte) | ✓ | Brute-Ausholen mit Bodenring visuell geprüft |
| Boss THE BUTCHER mit Ankündigung und Bossleiste | ✓ | ✓ | ✓ | Screenshots 12, 13 |
| Boss-Slam und -Charge (Telegraph, Ausweichen) | ✓ | ✓ | ✓ | Unit: Treffer im Telegraph, Ausweichen ohne Schaden |
| Boss spawnt nie in Gebäuden, auch bei vollem Pool | ✓ | ✓ | – | Unit |
| Zeitlimit, Sieg nur durch Boss-Kill, Boss-Belohnung | ✓ | ✓ | ✓ | Screenshot 14 |
| Ergebnisbildschirm (Ausgang, Kills pro Typ, Waffen, Upgrades) | ✓ | ✓ | ✓ | Phone-Querformat mit kompaktem Raster |
| Neue Sounds (XP, Pickup, Level-up, Boss) | ✓ | – | – | Web Audio, synthetisiert; nicht angehört |
| Gebäude-Occlusion unverändert | ✓ | ✓ | ✓ | Alle Occlusion-Tests grün (Chromium, iPhone-Emulation, WebKit-iPhone) |
| Mobile Steuerung unverändert | ✓ | ✓ | – | Alle alten Mobile-Tests grün |

## Vollständige Spielrunde (automatisiert im Browser)

Test: `tests/e2e/phase02.spec.ts` › „complete round …“ (`@fullround`), in Chromium und WebKit (Desktop).

**Testaufbau (Testhilfe, ausdrücklich nicht normales Spielen):**
- Seed 7, Qualität low.
- Auto-Aim über den echten AUTO-Knopf eingeschaltet.
- Spieler unverwundbar.
- Simulation 6× beschleunigt, im Bosskampf 3×.

**Echte Eingaben im Test:**
- Mausklicks auf die Upgrade-Karten.
- Q-Taste für den Waffenwechsel.
- Manuelles Zielen mit der Maus auf den Boss (Bildschirmposition des Bosses über `worldToScreen`).

Ein Sentinel-Pickup wird nach 15 s beim Spieler erzeugt und über den normalen Pickup-Weg eingesammelt.

**Geprüft wird:**
- Ausgang „victory“, Boss besiegt, genau 1 Butcher-Kill.
- Survival-Phase mindestens 300 s.
- Mindestens 3 gewählte Karten, Level mindestens 4.
- Wechsel Sentinel → Sidearm → Sentinel.
- Beide Waffen in der Ergebnisliste.
- Titel „DISTRICT CLEARED“.
- Keine JS-Fehler.

Letzte gemessene Läufe:

| Engine | Wall-Zeit | Sim-Zeit | Bosskampf | Level | Karten | Kills (W/R/B/Boss) |
|---|---|---|---|---|---|---|
| Chromium | 96 s | 407 s | 103 s | 14 | 13 | 286 / 106 / 3 / 1 |
| WebKit | 85 s | 382 s | 78 s | 14 | 13 | 285 / 130 / 1 / 1 |

Dabei wurde eine **Wettlaufsituation im Test** gefunden und behoben:
- Erschien ein Level-up genau zwischen Tastendruck Q und Prüfung, war die Eingabe gesperrt und die Prüfung lief in ein Timeout.
- Der Waffenwechsel-Schritt wiederholt sich jetzt nach der Kartenwahl.
- Das Spielverhalten ist korrekt: Eingaben im Menü sollen gesperrt sein.

## Balancing

Alle Startwerte stehen in [BALANCING.md](BALANCING.md). Messungen mit einem einfachen Headless-Bot (läuft weg, schießt mit Auto-Aim):

| Szenario | Ergebnis |
|---|---|
| Seeds 1–4, normal | Erste Level-ups bei ≈ 12 s / 25 s / 40 s; der Bot stirbt nach 147–184 s |
| Seeds 5–7, unverwundbar | Sieg; Bosskampf 67–106 s von 150 s |
| Unverwundbar, stehend, Sentinel | 4 von 6 Siegen |

Der Bot ist **kein** Ersatz für echte Spieler. Wie schwer es sich mit echten Händen auf dem Telefon anfühlt, ist **nicht geprüft**.

## Testergebnisse (letzter vollständiger Lauf)

| Prüfung | Ergebnis |
|---|---|
| `npm run build` (Typecheck + öffentlicher Build) | ✓ |
| `npm run check:public` (kein Debug-Hook, relative Pfade) | ✓ |
| Unit-Tests (Vitest) | **122 / 122** in 11 Dateien (39 neu in `phase02.test.ts`) |
| Browser-Tests (Playwright, ohne `@docs`/`@perf`) | **62 / 62**, 8 Projekte, 8,2 min |

Browser-Projekte:
- Chromium Desktop
- Chromium Public Build
- iPhone-, iPad- und Android-Emulation (Chromium)
- WebKit Desktop
- WebKit iPhone
- WebKit Public Build

Die alten Tests (Phase 01 bis 01.2) laufen alle unverändert mit.

Eine Ausnahme: Ein Unit-Test hatte bisher „Sieg nach 5 Minuten“ erwartet. Er prüft jetzt den Übergang in den Bosskampf, weil das Phase-02-Design diesen Ablauf ersetzt.

## Performance (SwiftShader, Software-Rendering)

> **Achtung:** Gemessen in Chromium mit CPU-Software-WebGL auf einem Cloud-Container.
> Das sind **keine** Smartphone-FPS. Aussagekräftig ist nur der relative Vergleich 0.1.2 ↔ 0.2.0 im gleichen Lauf.

**Gleiches Szenario wie 0.1.2** (nur Walker), Werte als avg ms / p95 ms / Draw Calls:

| Qualität | Zombies | 0.1.2 | 0.2.0 |
|---|---|---|---|
| low | 0 | 69,6 / 119 / 86 | 66,3 / 70,3 / 87 |
| low | 50 | 73,6 / 77,7 / 93 | 74,3 / 79,3 / 94 |
| low | 150 | 86,6 / 92,8 / 93 | 87,6 / 98,6 / 94 |
| medium | 0 | 90,8 / 96,8 / 137 | 92,2 / 103,3 / 138 |
| medium | 50 | 98,3 / 109,1 / 144 | 98,4 / 106,2 / 145 |
| medium | 150 | 110,8 / 118,3 / 144 | 108,9 / 116 / 145 |
| high | 0 | 106,8 / 116 / 172 | 109,9 / 122,4 / 173 |
| high | 50 | 117,7 / 135,3 / 191 | 112,9 / 120,9 / 192 |
| high | 150 | 135,9 / 150,7 / 191 | 130,4 / 140,9 / 192 |

Das Ergebnis: **+1 Draw Call** (Waffenmodelle) und +768 Dreiecke. Die Frame-Zeit liegt im Rauschen der Messung.

**Phase-02-Last:** 150 gemischte Gegner, Boss, 10 Items und XP-Kugeln.

| Qualität | Draw Calls (nur Walker → gemischt) | avg ms (nur Walker → gemischt) |
|---|---|---|
| low | 94 → 120 | 88,1 → 98,7 |
| medium | 145 → 177 | 114,7 → 127,2 |
| high | 192 → 226 | 137,2 → 147,5 |

- Vor der Optimierung waren es 148 / 206 / 255 Draw Calls.
- Optimiert wurden: Boss-Meshes pro Material zusammengeführt, Loot vollständig instanziert.

## Bekannte Fehler und Grenzen

- Auto-Aim plus Stehenbleiben reicht im Bosskampf nicht immer: Begleiter binden das Feuer. Das ist gewollt, Bewegung ist nötig.
- Loot kann hinter Autos verdeckt sein, weil Fahrzeuge keine Occlusion haben.
- Die Waffenwechsel-Taste blockt während der Kartenwahl. Das ist beabsichtigt, aber nirgends angezeigt.
- Die Sounds sind nur synthetisiert und wurden nicht angehört. Lautstärke und Klang sind ungeprüft.
- Das Balancing ist nur mit Bot-Simulation und nicht mit echten Spielern gemacht.

## Nicht umgesetzt (bewusst verschoben)

- Spitter und andere Fernkampfgegner.
- Nahkampf.
- Kopftreffer.
- Schadenszahlen.
- Kombo- und Multiplikator-System.
- Gamepad.
- Weitere Bosse und Phasen.
- Meta-Progression zwischen Runden (außer Bestwerten).

## Visuelle Schwächen

- Der Butcher ist blockhaft (Primitive) und wirkt eher wie ein Spielzeug.
- Die Charge-Bahn ist sehr groß und hell. Das ist gut lesbar, aber dominant.
- Runner und Brute unterscheiden sich vor allem in Farbe, Haltung und Größe. Eigene Modelle gibt es nicht.
- Der Waffenknopf ist im Phone-Querformat recht groß.
- Die Item-Symbole sind Canvas-Grafiken und bei niedriger Auflösung etwas unscharf.

## Screenshots

Erzeugt mit `npx playwright test tests/e2e/screenshots.spec.ts --project=chromium-desktop` (nach `npm run build:e2e`) aus dem echten E2E-Build, abgelegt in `docs/screenshots/`:

| Datei | Inhalt |
|---|---|
| `10-enemies-loot-hud.jpg` | Gegner, Loot und HUD |
| `11-level-up.jpg` | Level-up-Menü |
| `12-boss-slam-telegraph.jpg` | Boss-Slam mit Telegraph |
| `13-boss-charge-telegraph.jpg` | Boss-Charge mit Telegraph |
| `14-victory-result.jpg` | Siegbildschirm |
| `15-phone-hud.jpg` | HUD, Phone-Querformat (Emulation) |
| `16-phone-level-up.jpg` | Level-up-Menü, Phone-Querformat (Emulation) |
