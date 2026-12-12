# DEAD DISTRICT

**Isometrischer 3D-Zombie-Arcade-Survival-Shooter für Smartphones, Tablets und Desktop-Browser.**
Version **0.2.0-alpha** (Phase 02 – Combat & Progression) – Alpha-Testversion.

> **Hinweis:** 0.2.0-alpha ist noch **nicht veröffentlicht**. Unter dem Spiel-Link läuft bis zur Freigabe
> durch die Projektleitung weiterhin **0.1.2-alpha**.

**▶ Spielen:** https://jurian2023-eng.github.io/dead-district/ (Querformat; Desktop oder Smartphone/Tablet)

![Gegnertypen, Loot und HUD](docs/screenshots/10-enemies-loot-hud.jpg)
![THE BUTCHER – Charge-Telegraph](docs/screenshots/13-boss-charge-telegraph.jpg)

Verdeckende Gebäude werden automatisch ausgeblendet (seit 0.1.2, vorher/nachher):
![Gebäude-Occlusion vorher/nachher](docs/screenshots/07-occlusion-single-building.jpg)

Halte fünf Minuten lang die Kreuzung im gefallenen Quarantäne-Bezirk. Die Stadt ist dunkel, deine
Taschenlampe ist deine wichtigste Waffe – und jede Minute rollt eine neue Welle heran. Danach kommt
**THE BUTCHER**: Die Runde ist erst gewonnen, wenn der Boss fällt (Zeitlimit 2:30).

**Neu in 0.2.0-alpha:**
- **XP und Level:** Gegner lassen XP-Kugeln fallen. Jeder Level-up pausiert das Spiel und bietet
  3 von 14 Upgrades (common/rare/epic, mit Maximalstufen).
- **Waffen:** M-19 Sidearm, Breacher (Schrot), Viper (SMG), Sentinel (Sturmgewehr), alle mit
  Reservemunition. Die Sidearm hat unbegrenzte Munition.
- **Loot:** kleine und große Heilung, Munition, Schaden- und Tempo-Boost, Waffenfunde, Versorgungsabwürfe.
- **Gegner:** Runner (schnell, ab 0:45) und Brute (Tank mit sichtbar angekündigtem Schlag, ab 2:00).
- **Boss THE BUTCHER:** angekündigte Slam- und Charge-Angriffe mit Bodenmarkierung, Roar ruft Runner,
  Wutphase unter 30 % HP.
- **Ergebnisbildschirm:** Level, XP, Kills pro Typ, genutzte Waffen, gewählte Upgrades, Boss besiegt, Punkte.

Startwerte: [docs/BALANCING.md](docs/BALANCING.md).

## Schnellstart

Voraussetzung: Node.js ≥ 20 (getestet mit 22).

```bash
npm install
npm run dev        # Entwicklungsserver: http://localhost:5173 (im LAN für Handytests erreichbar)
npm run build      # Typecheck + Produktionsbuild nach dist/
npm run preview    # Produktionsbuild lokal: http://localhost:4173
```

Zum Testen auf einem echten Smartphone: `npm run dev` starten und die angezeigte *Network*-URL im
selben WLAN auf dem Gerät öffnen (Querformat).

## Steuerung

| | Desktop | Touch |
|---|---|---|
| Bewegen | WASD / Pfeiltasten | linker Daumen (virtueller Joystick, freie Position) |
| Zielen | Maus | rechter Daumen |
| Schießen | linke Maustaste / Leertaste | rechten Stick über ~35 % auslenken |
| Auto-Fire | Einstellungen | **AUTO**-Taste oben rechts (zielt automatisch auf den nächsten Zombie) |
| Nachladen | R (automatisch bei leerem Magazin) | automatisch |
| Waffe wechseln | Q / Mausrad / Klick auf die Waffenanzeige | Waffenanzeige unten Mitte antippen |
| Upgrade wählen (Level-up) | Karte anklicken oder 1 / 2 / 3 | Karte antippen |
| Pause | P / Esc | **II**-Taste |
| Performance-Overlay | F3 | Einstellungen → „Show FPS“ |
| Diagnosebericht | Einstellungen → DIAGNOSTICS | Einstellungen → DIAGNOSTICS → COPY REPORT |

## Smartphone-Test (Alpha)

1. Link oben auf dem Gerät öffnen, Gerät **quer** halten. Optional „Zum Home-Bildschirm“ für Vollbild.
2. **START** tippen. Linker Daumen bewegt, rechter Daumen zielt und schießt (Stick weit auslenken).
   **AUTO** schaltet automatisches Zielen/Feuern um. **II** pausiert.
3. Eine Runde spielen, dabei auf Ruckeln, Ton, Steuerung und Lesbarkeit achten.
4. Während einer Runde **II → SETTINGS → DIAGNOSTICS** öffnen, **COPY REPORT** tippen und den Text
   weitergeben (Gerätemodell + Browser + subjektiver Eindruck dazuschreiben). Der Bericht enthält nur
   Geräte-/Leistungswerte und wird nicht automatisch gesendet.
5. Optional: App wechseln und zurückkehren (Spiel muss pausieren), Gerät hochkant drehen (Hinweis muss
   erscheinen), nach Game Over **PLAY AGAIN**.
6. Ab 0.2.0: Level-up-Karten antippen (es darf dabei weder geschossen noch gelaufen werden), Waffe über die
   Waffenanzeige wechseln, auf Lesbarkeit der Boss-Markierungen achten.

## Tests

```bash
npm test             # Vitest – Unit-Tests (headless Simulation)
npm run build        # öffentlicher Build (ohne Debug-Hook) → dist/
npm run check:public # prüft dist/: kein Debug-Hook, relative Asset-Pfade
npm run test:e2e     # baut dist-e2e/ (mit Test-Hook) und startet alle Playwright-Tests
npm run test:all     # alles zusammen
```

WebKit lokal einmalig installieren: `npx playwright install --with-deps webkit`.

Testkategorien – bitte nicht verwechseln:
- `chromium-*`: Chromium Desktop bzw. öffentlicher Build unter `/dead-district/`
- `emulated-*`: **Chromium-Geräteemulation** (Viewport, Touch, DPR, User-Agent) – kein echtes Gerät
- `webkit-*`: **Playwright-WebKit** (Linux-Build der Safari-Engine) – nicht identisch mit iOS-Safari
- Echte Geräte: nur manuell (siehe „Smartphone-Test“)
In Container-/CI-Umgebungen ohne GPU rendert Chromium per Software (SwiftShader); dort gemessene FPS
sind nicht repräsentativ.

## Projektstruktur & Dokumentation

- [PROJECT_VISION.md](PROJECT_VISION.md) – Vision und eigene Identität
- [ARCHITECTURE.md](ARCHITECTURE.md) – Technische Architektur und Entscheidungen
- [ROADMAP.md](ROADMAP.md) – Phasen 01–08
- [CHANGELOG.md](CHANGELOG.md) – Änderungen
- [docs/PHASE_01_REPORT.md](docs/PHASE_01_REPORT.md) – Abschlussbericht Phase 01 (Tests, Messungen, offene Punkte)
- [docs/PHASE_02_REPORT.md](docs/PHASE_02_REPORT.md) – Bericht Phase 02 (Systeme, Tests, Performance, offene Punkte)
- [docs/BALANCING.md](docs/BALANCING.md) – Balancing-Startwerte (XP, Upgrades, Waffen, Gegner, Boss, Loot)
- `docs/screenshots/` – echte Screenshots aus dem laufenden Build

## Technik in Kürze

TypeScript · Three.js (WebGL2) · Vite · Vitest · Playwright. Einzige Laufzeitabhängigkeit: `three`.
Alle Grafiken, Texturen und Sounds werden prozedural im Code erzeugt – keine externen Assets.
Der Build ist relativ verlinkt (`base: './'`) und läuft dadurch unverändert unter dem
GitHub-Pages-Unterpfad. Deployment: `.github/workflows/pages.yml` (bei Push auf `main`).

## Lizenz / Assets

Code und prozedural erzeugte Inhalte: Eigenentwicklung dieses Projekts. Abhängigkeit Three.js: MIT-Lizenz.
Es werden keine fremden, urheberrechtlich geschützten Spielassets verwendet.
