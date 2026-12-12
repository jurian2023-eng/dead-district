# DEAD DISTRICT

**Isometrischer 3D-Zombie-Arcade-Survival-Shooter für Smartphones, Tablets und Desktop-Browser.**
Version **0.1.0-alpha** – Phase 01 „Foundation & Core Gameplay“ (technischer Prototyp).

![Kampf an der Kreuzung](docs/screenshots/03-combat.jpg)

Halte fünf Minuten lang die Kreuzung im gefallenen Quarantäne-Bezirk. Die Stadt ist dunkel, deine
Taschenlampe ist deine wichtigste Waffe – und jede Minute rollt eine neue Welle heran.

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
| Pause | P / Esc | **II**-Taste |
| Performance-Overlay | F3 | Einstellungen → „Show FPS“ |

## Tests

```bash
npm test           # Vitest – 65 Unit-Tests (headless Simulation)
npm run test:e2e   # Playwright – 29 Browser-Tests gegen den Produktionsbuild (vorher npm run build)
npm run test:all   # Build + Unit + E2E
```

Die E2E-Tests laufen in Chromium. Die Projekte `emulated-*` sind **Geräte-Emulationen**
(Viewport, Touch, DPR, User-Agent) – sie ersetzen keine Tests auf echten iPhones/iPads/Android-Geräten.
In Container-/CI-Umgebungen ohne GPU rendert Chromium per Software (SwiftShader); dort gemessene FPS
sind nicht repräsentativ.

## Projektstruktur & Dokumentation

- [PROJECT_VISION.md](PROJECT_VISION.md) – Vision und eigene Identität
- [ARCHITECTURE.md](ARCHITECTURE.md) – Technische Architektur und Entscheidungen
- [ROADMAP.md](ROADMAP.md) – Phasen 01–08
- [CHANGELOG.md](CHANGELOG.md) – Änderungen
- [docs/PHASE_01_REPORT.md](docs/PHASE_01_REPORT.md) – Abschlussbericht Phase 01 (Tests, Messungen, offene Punkte)
- `docs/screenshots/` – echte Screenshots aus dem laufenden Build

## Technik in Kürze

TypeScript · Three.js (WebGL2) · Vite · Vitest · Playwright. Einzige Laufzeitabhängigkeit: `three`.
Alle Grafiken, Texturen und Sounds werden prozedural im Code erzeugt – keine externen Assets.
Der Build ist relativ verlinkt (`base: './'`) und kann unverändert auf GitHub Pages betrieben werden;
eine Veröffentlichung ist **bewusst noch nicht** eingerichtet.

## Lizenz / Assets

Code und prozedural erzeugte Inhalte: Eigenentwicklung dieses Projekts. Abhängigkeit Three.js: MIT-Lizenz.
Es werden keine fremden, urheberrechtlich geschützten Spielassets verwendet.
