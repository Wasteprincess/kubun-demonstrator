# Kubun Demonstrator

Kubun (区分) ist ein Werkzeug zum Stöbern in Datenbanken: Ein Film steht in der Mitte, ähnliche Filme liegen um ihn herum. Nähe ist Ähnlichkeit.

**Ausprobieren:** https://wasteprincess.github.io/kubun-demonstrator/

## So funktioniert es

- Film antippen: Details in der Seitenleiste. Doppelklick oder Zielscheiben-Button: Film wird zur Mitte.
- In der Seitenleiste einen Wert antippen, dann gewichten (≈ = ✓, zieht ähnliche Filme heran) oder filtern (< > ≠ ✕, schließt aus).
- Gewichte wirken abgestuft: Ein Film von 1996 erfüllt „Jahr ≈ 1995“ fast ganz, einer von 2005 nur zu 37 %. Die Sterne am Gewicht (antippen) setzen die Stärke 1 bis 3.
- Lupe: Suche nach Titel, Regie oder Besetzung. Herz: Favoriten. Zahnrad: Farbthema, Gewichtungsmodell, Abenteuerlust, Anzahl der Filme.
- Seitenleiste eines Films: „Näher wegen“ nennt die drei größten Anteile an der Ähnlichkeit, „Skelett“ legt die ganze Rechnung offen (Gewicht, τ bzw. α/β, Distanz, Anteil je Facette).
- „Verwandt gezählt“: Verwandte Genres zählen teilweise (Krimi ≈ Thriller 60 %). Abschaltbar in den Einstellungen unter „Weiche Treffer (Genre)“.
- Gestrichelte Kreise mit „Abstecher“: Filme, die eigentlich weit weg liegen, aber etwas Seltenes mit der Mitte teilen (etwa dieselbe Schauspielerin oder ein seltenes Thema). Sie werden an den Rand der Nachbarschaft geholt.

## Ähnlichkeit (kubun-core v2)

Grundlage ist das Konzept „Kubun Ähnlichkeitsalgorithmus Konzept v1“ (Dezember 2026), Schritte 1 bis 6:

- **Schemadatei je Kubun** (`schemas/filme.yaml`, Aufbau wie in kubun-kosmos): Typen, Schwellen τ, Facettengruppen mit Gewichten, Tversky-Parameter. Die Startgewichte sind vorläufig.
- **Gower-Mittel** über die Facetten, die bei beiden Filmen belegt sind. Fehlende Werte fallen heraus, statt als 0,5 geschätzt zu werden; die Abdeckung zeigt „wenig Daten“ an.
- **Zahlen über τ** statt Min-Max: zehn Jahre Abstand ergeben bei τ = 10 die Distanz 0,63.
- **Listen gerichtet** (Tversky): Wer „Drama“ sucht, ist mit „Drama und Krimi“ gut bedient (0,71), umgekehrt weniger (0,38). Seltene gemeinsame Werte zählen mehr (Regie vor Drama).
- **Karte symmetrisch**: Mittel beider Richtungen.
- **Magnete abgestuft**: Rang = Distanz + 0,5 · Σ Stärke · (1 − Erfüllung) / Anzahl.
- **Begründung und Skelett**: Anteil einer Facette an der Nähe = w · (1 − δ) / Σ w · (1 − δ), exakt aus dem Modell.
- **Gegen Klone (MMR)**: Die beschrifteten Filme werden nach Maximal Marginal Relevance gewählt (λr = 0,8). Um „Inception“ stehen so unter den ersten acht vier statt sechs Nolan-Filme.
- **Abstecher**: 10 % der Plätze (vorläufig), Regler „Abenteuerlust“ 0 bis 30 %; er senkt zugleich λr von 1 auf 0,4. Abstecher liegen außerhalb der 4 · k nächsten Filme und teilen einen seltenen Wert (höchstens 5 % der Filme) oder fast dasselbe Jahr.
- **Erstes Meta-Kubun Genre** (`schemas/meta/genre.yaml`, Schritt 6): kleine, von Hand kuratierte Tabelle (31 Paare, vorläufig). Ein Genre des Zentrums, das der Film nicht hat, zählt mit dem Wert des verwandtesten Genres als gemeinsam; der gemeinsame Anteil wiegt die Seltenheit des häufigeren der beiden Genres, damit „Western ≈ Abenteuer“ nicht mehr zählt als ein exakter Abenteuer-Treffer. Drama hat bewusst kaum Verwandte. Wirkung am Testdatensatz: Bei 197 von 336 Filmen ändern sich im Schnitt 1,3 der acht nächsten.

Der Kern `core/kubun-core.js` ist dieselbe Datei wie im Repo kubun-kosmos.

## Vorschau v3: Welt, Sichtbarkeit und Seeking

**Vorschau:** https://wasteprincess.github.io/kubun-demonstrator/v3/ (die Seite oben bleibt zum Vergleich live)

Konzept Abschnitt 14, Schritte 7 bis 10 (05.12.2026):

- **Welt mit Physik** (`core/kubun-world.js`): Lage aus der Ähnlichkeit (Nachbarschafts-Einbettung, Start aus der klassischen MDS), Federn halten jeden Knoten an seinem Platz, ähnliche Nachbarn ziehen sich leicht an, gleich große Knoten stoßen sich als Kreise ab wie Murmeln (Rechtecke ergaben ein Raster), bis Ruhe einkehrt. Im Gleichgewicht überlappt nichts. Knoten schweben im Gleichgewicht ganz leicht (Einstellungen „Schweben“, bei „Bewegung reduzieren“ aus).
- **Sphären**: zwei Höfe um das Zentrum, innen „sehr ähnlich“ (höchstens 0,06 unähnlicher als der Ähnlichste), außen „ähnlich“ (0,15), ihr Rand folgt den Knoten, die dort liegen.
- **Gleich große, beschriftete Knoten**, nur das Zentrum ist hervorgehoben. Was man sieht, hängt nur vom Ort ab. Beim Standardzoom sind am Handy etwa Zentrum plus drei bis vier Einträge im Bild; beim Herauszoomen schrumpft alles gleichmäßig, ab einer Stufe verschwinden alle Namen zugleich.
- **Die Welt ordnet sich um das Zentrum**: Federn vom Zentrum zu seinen zwölf ähnlichsten Einträgen, Ruhelänge in der Reihenfolge der Ähnlichkeit; Fremde weichen aus der Nachbarschaft. Das Zentrum bleibt stehen, bis ein neues gesetzt wird.
- **Gewichte formen die Geometrie**: Jedes Gewicht wird eine eigene Facette „Gewicht: X“ (Erfüllungsgrad, das Zentrum ist Wunschpunkt) und hebt seine Facette und seine Facettengruppe. Arrival plus Fantasy ★/★★/★★★ holt 5/7/8 Fantasy-Filme unter die acht nächsten.
- **Mutant und Ghost**: Geänderte Ausprägungen werden automatisch Gewichte mit einem Stern (gestrichelte Chips, M bzw. G), verstärkbar und entfernbar.
- **Kontinuität und Spur der Welten**: Neue Welten werden aus der bisherigen weitergerechnet und auf sie ausgerichtet, die Knoten gleiten hinüber. Die Spur unter der Gewichtsleiste führt zu jeder früheren Welt zurück, „Alle löschen“ zur kuratierten Ausgangswelt.
- **Abstecher als Wegweiser**, MMR entfällt: Der Eintrag bleibt an seinem Ort, am Rand zeigt ein gestricheltes Schild hin („Harvey Keitel, Besetzung, weit draußen“); antippen reist hin. Der Regler „Abenteuerlust“ steuert nur die Zahl der Schilder (0 bis 6, Start 2).
- **Seltenheit für Land, Sprache und Format** als Schalter in den Einstellungen (Standard aus): Eine Übereinstimmung zählt mit 1 − p².

Gemessen am Testdatensatz (Node, `npm test`): Trefferquote der vier ähnlichsten unter den vier nächsten auf der Karte um das jeweilige Zentrum 0,85 (Live-Fassung 0,05), über die ganze Welt 0,44 (Live 0,05); Überlappungen im Gleichgewicht 0; Anteil der Nachbarrichtungen genau waagerecht oder senkrecht 8 % (Rechtecke 31 %, Zufall etwa 22 %).

## Entwickeln

```
npm install      # einmal (js-yaml)
npm run build    # bettet core/kubun-core.js, schemas/filme.yaml und schemas/meta/*.yaml in index.html und v3/index.html ein (v3 zusätzlich core/kubun-world.js)
npm test         # Node-Tests (Rechenbeispiele aus dem Konzept, Schema, index.html aktuell)
```

`index.html` bleibt eine einzige Datei ohne Server und ohne Tracking. Kern und Schema dort nicht direkt bearbeiten, sondern in `core/` und `schemas/` und danach `npm run build`.

## Hinweise

- Testdaten: 336 Filme, aus dem Gedächtnis zusammengestellt und nicht geprüft. Noch ohne Filmbilder.
- Ähnlichkeitsberechnung ursprünglich nach R. Martin, Masterarbeit KIT 2019; v2 nach Gower (1971) und Tversky (1977). Design: Greta Hoffmann.

© Greta Hoffmann. Alle Rechte vorbehalten.
