# Licenser, ursprung och vidare spridning

Corevo Home använder samma huvudlicens som Garage Home:
**PolyForm Noncommercial 1.0.0**. Den fullständiga texten och Garage-utvecklarnas
obligatoriska upphovsrättsrad finns i [LICENSE](../LICENSE). Källan får
användas, ändras och delas enligt villkoren för icke-kommersiella ändamål.
Ett publikt GitHub-repo gör inte Home fritt för kommersiell användning.
Den bevarade licenstexten styr villkoren.

## Licens per komponent

| Sökväg / del | Bevarad licens |
|---|---|
| `Corevo-Home-R2/source/home/launcher/` och `player/`, utom biblioteken/datan nedan | PolyForm Noncommercial 1.0.0 och Garage Homes obligatoriska notice |
| Projektägd områdesritmotor och Home-integrationer | Home-licensen ovan; tredjepartsdelar undantas |
| `server/`, `web/` utom `vendor/`, `corevo_mcp/`, `media/`, självständiga R5/R6-verktyg och berörda Dockerfiler | Befintlig MIT, exakt avgränsad i [LICENSE-R5-MIT.txt](../LICENSE-R5-MIT.txt) |
| `Vetro-kallkod/` och anpassade service-/native-delar | [Vetro MIT](../licenses/Vetro-MIT.txt), [övriga notices](../Vetro-kallkod/THIRD_PARTY_NOTICES.md) |
| Phosphor-glyfer och Dock-ikoner byggda från dem | [Phosphor MIT](../licenses/Phosphor-MIT.txt) |
| `qrcode.js` i Home och Player | [Kazuhiko Arase MIT](../licenses/qrcode-generator-MIT.txt) |
| `player/js/pako_inflate.es5.min.js` | [pako MIT](../licenses/pako-MIT.txt) och [Zlib](../licenses/pako-Zlib.txt) |
| `web/vendor/hls.min.js` | [Apache-2.0](../licenses/Apache-2.0.txt), [Dailymotion/Brightcove-notice](../licenses/hls.js-NOTICE.txt) |
| `outfit.woff2` om fonten ingår | [SIL OFL 1.1](../licenses/Outfit-OFL-1.1.txt) |
| Solberäkningshjälparna i `daylight.js` | [SunCalc BSD-2-Clause](../licenses/SunCalc-BSD-2-Clause.txt) |
| Den fiktiva områdesmodellen i `map-source/` och genererad `naromrade-data.js` | Projektets Home-licens ovan; modellen innehåller inga verkliga OSM-konturer |

Huvudlicensen ersätter inte MIT, Apache, BSD, OFL eller ODbL för dessa delar.
Home-programmets icke-kommersiella villkor inskränker inte rättigheter från
de separata komponenternas licenser.

## Fiktiv modell och egna kartdata

Standardmodellen i [map-source/](../map-source/) är helt påhittad och innehåller
inga verkliga områdeskonturer, koordinatregistreringar eller OSM-snapshots.
[tools/regenerate_map.py](../tools/regenerate_map.py) bygger den utan nätanrop.
Samma verktyg kan validera en egen lokal modell enligt kartguidens kontrakt.

Om du importerar data från en tredje part gäller dess licens för dessa data.
För OSM gäller exempelvis ODbL: visa **© OpenStreetMap contributors**, länka
till [OpenStreetMaps licenssida](https://www.openstreetmap.org/copyright),
och bevara licens, attribution och tillgång till relevanta källor/transformer
vid spridning enligt villkoren. Home-programmets huvudlicens märker inte om
en importerad OSM-databas. ODbL-text och datanotis finns kvar som stöd för
sådana frivilliga importer, inte som uppgift om att verklig områdesdata följer med.

## Notices i byggda paket

- Home-WGT: Garage-licensen och tillämpliga notices för QR-kod, solberäkning,
  eventuell Outfit-font och den valda modellen. Egna importer ska även bära
  sina tillämpliga datalicenser och notices.
- Player-WGT: Garage-licensen, QR-kodens MIT-text samt pako- och Zlib-notiserna.
- Home-routertilläggets JSON eller distributionsarkiv: MIT-koden från Vetro
  ska bära MIT-texten. En lös JSON-fil får inte behandlas som om repots
  licens automatiskt följde med.
- Native-Dock-arkiv: Vetro MIT, Phosphor MIT och relevanta ursprungsnotiser
  tillsammans med de byggda filerna.
- Källkodsarkiv: ta med `LICENSE`, `NOTICE.md`, `licenses/`,
  `LICENSE-R5-MIT.txt` och relevanta komponentnotiser.
- Webbens HLS-bibliotek: behåll Apache-texten och ursprungsnotisen.

`reisxd/tizen.js` är en separat GPL-3.0-komponent som hämtas lokalt som
signeringsverktyg. Dess kod ingår inte i Home-WGT och får inte märkas om till
Home-licensen. TizenBrew/TizenTube är separata projekt med egna licenser.
Att Home startar en installerad app betyder inte att dess kod eller paket
sprids här. Övriga byggberoenden behåller sina respektive licenser.

## Ursprung och kontroll

[NOTICE.md](../NOTICE.md) samlar credits och källor.
[licenses/sources.json](../licenses/sources.json) anger licenstexternas källor
och SHA-256. Huvudlicensen har jämförts med
[Garage Homes upstream-licens](https://github.com/zerodevb/garage-home/blob/main/LICENSE).
Vetro MIT har kontrollerats mot
[den använda native-ägarens upstream-revision](https://github.com/andrearicci93/vetro/blob/42bceac690aed4c3ac42cfd2c85f20054fc8c81b/LICENSE).

Fullständiga licenstexter och respektive rättighetshavares villkor gäller.
SDK:er, certifikat, privata nycklar, konton och användarens media ingår inte
i licensöverlåtelsen. Varumärken tillhör sina respektive ägare.
