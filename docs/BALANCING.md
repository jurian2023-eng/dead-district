# DEAD DISTRICT – Balancing (Startwerte 0.2.0-alpha)

Alle Werte sind **Ausgangswerte** für Spieltests, keine finale Abstimmung. Quelle ist immer der Code;
diese Tabelle beschreibt den Stand 0.2.0-alpha.

| Datei | Inhalt |
|---|---|
| `src/progression/Xp.ts` | XP-Kurve |
| `src/progression/Upgrades.ts` | Upgrades, Seltenheiten, Modifikator-Grenzen |
| `src/combat/Weapons.ts` | Waffen |
| `src/entities/EnemyTypes.ts` | Gegner, Boss (`BOSS`) |
| `src/loot/Pickups.ts` | Loot (`LOOT`) |
| `src/config.ts` + `src/spawn/SpawnDirector.ts` | Spawning, Schwierigkeitskurve |

## Rundenablauf
1. **Survival-Phase:** 5:00 Minuten (`ROUND.durationSec = 300`).
2. **Boss-Ankündigung:** 3,5 s (`BOSS.introSec`), Toast „THE BUTCHER IS COMING“ und Sound.
3. **Bosskampf:** höchstens **150 s** (`BOSS.timeLimit`). Der Timer oben zählt diese Zeit herunter.
4. **Ergebnis:**
   - Boss tot → nach 2,5 s **Sieg** (+5000 Punkte Boss-Belohnung).
   - Zeit abgelaufen → Niederlage „THE BUTCHER PREVAILS“ (`timeout`).
   - Tod → „YOU DIED“.

Die Runde ist nur durch das Töten des Bosses gewinnbar.

## XP und Level
- Benötigte XP für Level n → n+1: `2 + 3·(n−1) + floor(0,35·(n−1)²)`.
  Das ergibt 2, 5, 9, 14, 19, 25, 32, … Maximales Level ist 60.
- Mehrere Level-ups aus einem großen XP-Gewinn werden nacheinander als eigene Kartenwahl abgearbeitet.

XP pro Gegner:

| Walker | Runner | Brute | Butcher |
|---|---|---|---|
| 1 | 2 | 8 | 0 (eigene Belohnung) |

XP-Orbs:
- Kugeln im Umkreis von 18 m treiben langsam zum Spieler (2,4 m/s).
- Ab 4,2 m Magnet-Radius werden sie angezogen (12 m/s); eingesammelt wird bei 0,85 m.
- Scavenger erweitert Magnet- und Sammelradius.
- Höchstens **90** Orbs. Neue Orbs verschmelzen im Umkreis von 1,3 m bzw. am Limit mit dem nächsten Orb, es geht also keine XP verloren.

## Upgrades (14, datengetrieben)

Gewichtung der Seltenheit: common 10 · rare 5 · epic 2.
- Maximierte Upgrades werden nicht mehr angeboten.
- Sind weniger als 3 verfügbar, füllt „Field Rations“ (heilt 25 %, unbegrenzt) auf.

| Upgrade | Seltenheit | Max | pro Stufe |
|---|---|---|---|
| Hollow Points | common | 5 | +12 % Schaden |
| Hair Trigger | common | 5 | +10 % Feuerrate |
| Speed Loader | common | 4 | −12 % Nachladezeit |
| Extended Mags | common | 4 | +20 % Magazin |
| Dead Eye | rare | 4 | +6 % Krit-Chance |
| Executioner | rare | 3 | +35 % Krit-Schaden |
| Sprinter | common | 4 | +7 % Laufgeschwindigkeit |
| Thick Skin | common | 5 | +20 max. HP (heilt 20) |
| Field Medic | common | 6 | sofort 40 % heilen |
| Kevlar Vest | rare | 4 | −8 % erlittener Schaden |
| Scavenger | common | 3 | +35 % Sammel-/Magnetradius |
| Long Barrel | common | 3 | +12 % Reichweite |
| Stopping Power | common | 3 | +35 % Rückstoß |
| Penetrator | epic | 2 | Kugeln durchschlagen +1 Gegner |

Grenzen (`MOD_LIMITS`, werden nach jeder Berechnung erzwungen; ungültige Werte wie NaN oder negative
Stufen werden ignoriert):

| Modifikator | Grenzen |
|---|---|
| Schaden | ×0,1 – ×2,5 |
| Feuerrate | ×0,1 – ×2,0 |
| Nachladezeit | ×0,4 – ×1,5 |
| Magazin | ×0,5 – ×2,0 |
| Krit-Chance | +0 – 40 % |
| Krit-Schaden | +0 – 150 % |
| Tempo | ×0,5 – ×1,35 |
| max. HP | +0 – 120 |
| Schadensreduktion | 0 – 40 % |
| Sammelradius | ×1 – ×2,5 |
| Reichweite | ×0,5 – ×1,4 |
| Rückstoß | ×0,5 – ×2,2 |
| Durchschlag | 0 – 2 |

## Waffen

| Waffe | Schaden | Schuss/s | Magazin | Nachladen | Reichweite | Streuung | Projektile | Durchschlag | Reserve Start/Max |
|---|---|---|---|---|---|---|---|---|---|
| M-19 Sidearm | 16 | 4,5 | 14 | 1,15 s | 26 m | 0,035 | 1 | 0 | ∞ |
| Breacher (Schrot) | 11 × 7 | 1,25 | 6 | 2,1 s | 13 m | 0,20 | 7 | 0 | 24 / 48 |
| Viper (SMG) | 8 | 12 | 32 | 1,5 s | 19 m | 0,085 | 1 | 0 | 96 / 192 |
| Sentinel (Sturmgewehr) | 17 | 5,5 | 24 | 1,9 s | 34 m | 0,018 | 1 | 1 | 72 / 144 |

- Zwei Plätze: die Sidearm (immer vorhanden, unbegrenzte Reserve) und **eine** Spezialwaffe.
- Hebt man die gleiche Spezialwaffe noch einmal auf, gibt das Reserve; eine andere ersetzt den Platz.
- Ist die Spezialwaffe leer, wechselt das Spiel automatisch zur Sidearm. Der Spieler ist also nie handlungsunfähig.
- Auto-Aim-Reichweite je Waffe: 17 / 10 / 16 / 22 m.
- Im Bosskampf bevorzugt Auto-Aim den Boss, solange kein anderer Zombie näher als 3,5 m ist.

## Gegner

| Typ | HP | Tempo (m/s) | Schaden | Ausholen | Größe | XP | ab |
|---|---|---|---|---|---|---|---|
| Walker | 42 | 1,55–2,45 | 11 | 0,42 s | 0,92–1,10 | 1 | 0 s |
| Runner | 24 | 3,8–4,4 | 7 | 0,30 s | 0,88–0,98 | 2 | 45 s |
| Brute | 260 | 1,25–1,5 | 26 | 0,95 s (rote Bodenmarkierung, Arme über Kopf) | 1,45–1,55 | 8 | 120 s |

Schwierigkeit über die Zeit (`difficultyAt`, p = t/300):
- HP ×(1 + 0,7p), Tempo ×(1 + 0,18p).
- Runner-Anteil 8 % → 32 % (ab 45 s).
- Brute-Anteil 3 % → 8 % (ab 120 s), gleichzeitig höchstens 1–4 Brutes.

Spawns:
- 19–36 m vom Spieler entfernt, bevorzugt außerhalb des Sichtfelds; Surge-Mitglieder mindestens 15 m.
- Alle 60 s ein Surge; ab dem 2. Surge sind 30 % davon Runner.
- Im Bosskampf: keine Surges, höchstens 10 Begleiter, keine Brutes.

## THE BUTCHER (Boss)

- **Werte:** 2800 HP, Tempo 2,3 m/s, Kontakt-Schlag 22.
- **Spawn:** 14–22 m entfernt auf einer begehbaren Zelle, also nie in Gebäuden. Ist der Gegner-Pool voll, wird ein Platz recycelt.
- **Spezialangriffe:** alle 4,2–6,0 s. Bei weniger als 30 % HP ist er **wütend**: Tempo ×1,25, Abklingzeit ×0,75.

| Angriff | Telegraph | Wirkung | Ausweichen |
|---|---|---|---|
| **Slam** | 1,1 s: roter Bodenkreis mit 4 m Radius füllt sich, Arme gehen hoch | 32 Schaden im Kreis | Kreis verlassen; danach 0,7 s Erholung |
| **Charge** | 0,9 s: rote Bahn, 3,4 m breit und bis 16 m lang; die Richtung folgt dem Spieler nur in den ersten 60 % | Sprint mit 12 m/s, 28 Schaden bei Kontakt | Seitlich aus der Bahn; danach 1,0 s Erholung |
| **Roar** | 0,9 s, nur unter 50 % HP, jeder 3. Angriff | Ruft 4 Runner herbei | – |

Weitere Regeln im Bosskampf:
- Die Bahnbreite entspricht exakt der Trefferbreite, die Markierung ist also ehrlich.
- Leine: Ist der Boss länger als 6 s weiter als 28 m entfernt, wird er wieder in 14–20 m Entfernung gesetzt.

## Loot

| | Wert |
|---|---|
| Drop-Chance | Walker 6 % · Runner 7 % · Brute 45 % · Boss 0 % |
| Normale Tabelle | Kleine Heilung 34 · Munition 26 · Schaden-Boost 14 · Tempo-Boost 14 · Waffe 12 |
| Brute-Tabelle | Große Heilung 30 · Waffe 30 · Munition 20 · Schaden-Boost 10 · Tempo-Boost 10 |
| Effekte | Kleine Heilung 20 HP · große Heilung 50 HP · Munition 50 % der Max-Reserve · Schaden ×1,5 für 12 s · Tempo ×1,3 für 10 s |
| Lebensdauer | Items 22 s, Waffen 30 s (blinken die letzten 5 s) |
| Limit | Höchstens 10 Items, am Limit verschwindet das älteste |
| Versorgungsabwurf | Erste Waffe nach 35 s, dann alle 70 s, 5–10 m vom Spieler entfernt |

Regeln der Drop-Tabelle:
- Ohne Spezialwaffe wird keine Munition gewürfelt.
- Unter 35 % HP zählt Heilung doppelt.

Platzierung und Aufsammeln:
- Drops liegen nur auf begehbaren Zellen, nie in Hindernissen.
- Volle HP oder volle Reserve → das Item bleibt liegen.

## Feste Seeds und Testläufe
- Unit-Tests nutzen feste Seeds (`new GameSession({ seed })`). Im Dev- und E2E-Build legt `?seed=N` den Seed im Browser fest.
- Normale Runden im öffentlichen Build nutzen einen zufälligen Seed.
- **Balancing-Probe** (headless, nicht im Repository): Ein einfacher Bot weicht aus, nutzt Auto-Fire und wählt immer die erste Karte.

Ergebnisse der Probe:

| Lauf | Level-ups | Ergebnis |
|---|---|---|
| Normal, Seeds 1–4 | Erste Level-ups bei ≈12 s, 25 s und 40 s | Bot stirbt nach 150–200 s. Er weicht nur primitiv aus und wählt die Karten nicht sinnvoll, daher nicht repräsentativ für menschliche Spieler. |
| Unverwundbar, Seeds 5–7 | – | Boss in 67–106 s besiegt (Limit 150 s) |
| Stationär + unverwundbar mit Sentinel | – | 4 von 6 Bosskämpfen gewonnen. Hier binden Begleiter, die am Spieler kleben, die Auto-Aim-Prioritär; menschliche Spieler müssten diese ohnehin selbst bekämpfen. |

**Offene Abstimmung (nach echten Spieltests):**
- Überlebensdauer durchschnittlicher Spieler.
- Boss-HP.
- Runner-Druck nach 3 Minuten.
- Häufigkeit der Waffenfunde.
