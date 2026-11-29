# Resultat av rensningen

Rensningen fortsätter från `ad7a53a234ae166e9890e896b0c8f8e412a61e1b`, huvudet på [audit-PR #1](https://github.com/ZivarMahmod/Corevo-Home/pull/1) vid start. GitHub `main` låg på `0643c5d284003c2b4c16aabbdf6156f8c6a71477`. Arbetsgrenen `codex/corevo-home-cleanup` är byggd direkt på audit-committen. [Den första auditens rapport](YAGNI-AUDIT-2026-11-28.md) beskriver borttagningarna som ärvdes från den.

Den granskade implementationen slutar i `542d4ba0ed5e54e8de7e6d4944b4f9e3b920b0d1`. Jämfört med auditbasen ändrar den 27 filer, inklusive en ny kontraktssvit. Koden har 376 tillagda och 173 borttagna rader. Tester har 1 225 tillagda och 143 borttagna. CI och Vetro-dokumentation har åtta tillagda och en borttagen. Inga produktionsfiler flyttades eller raderades i den här omgången. `package.json`, låsfilen och Python-beroendena är oförändrade.

## Borttaget och ersatt

| Det som försvann | Kvarvarande ägare |
| --- | --- |
| Den senare, oåtkomliga POST-grenen för `/tv-settings` | Vetros tidiga HTTP 409 för äldre POST. R3 tar emot bildändringar. |
| `Store.write`, dess lokala läs/skriv/återställningsfunktioner, `busy` och `confirmed` | `tv-settings.js` äger läsning, nät och metodprober. `corevo-r3-settings.js` äger skrivning och återläsning. |
| Dashboardens äldre POST, bool- och enum-skrivning och `settingNote`-påstående om skrivstöd | En aktuell R3-snapshot för dashboardens redigering. Befintlig separat volymkontroll finns kvar. |
| Diagnosexportens legacyklassning `implemented` | Observerad lässtatus i diagnosen och separat R3-kapabilitet. |
| Skriv-ID:n `localDimming`, `filmmakerAuto`, `blurReduction`, `judderReduction`, `ledClearMotion`, `hdmiBlackLevel` | `corevo_mcp/__init__.py` äger den delade skrivlistan. Övriga observerade värden kan läsas. |
| Fyra `data-accent`-regler för `blue` och `amber` i ljust och mörkt tema | `normalizeUi` migrerar gamla val. `data-preset` styr paletten. |
| Fyra regler för Ambient-lägena `color` och `clock`, inklusive klocka och märke | `normalizeAmbient` migrerar till `information` eller `still` med `solid`. Aktuella layoutregler ligger i `style.css`. |
| Inkompatibla storleks-, positionerings- och flexavståndsdeklarationer i berörda vyer samt den oanvända klassen på `#appTools` | Komponentreglerna anger mått, kanter och marginaler. Appbibliotekets interna fokusrad finns kvar. |
| Implicit suffixinsamling och en separat partiell lista över obligatoriska paketfiler | `HOME_INPUTS` i `build_widgets.py` äger de 25 launcherindata. Byggaren kontrollerar valda JavaScript-bytes. |
| Den implicita fulla Vetro-byggningen och den fasta revisionsetiketten `R6-rc.1` | Home som standard. `--legacy-vetro` väljer historisk byggväg. Manifestet anger `sourceRevision` bara efter verifiering mot ren HEAD. |

De aktiva Home-funktionerna för PIN, fokus, appcache, synlighetsstyrd karta och trafik, lokala bilder, Ambient och externa virtuella vyer har fortfarande sina konsumenter. Nativeväljaren, valfri signerare, Player, Live, media, companion och MCP har egna körvägar. Den fiktiva kartan återskapades byteidentiskt. Licenser, upphovsrättsnotiser och byggda licensbytes är oförändrade.

## Kontrakt

| Flöde | Beteende |
| --- | --- |
| Legacyinställningar | `GET /tv-settings` rapporterar läsvärden och nätmetadata. POST svarar med HTTP 409. |
| R3-bild | `backlight`, `contrast` och `color` har heltalsintervall 0–50. `sharpness` har 0–20. Alla använder steg 1. Serverägda profil- och identitetskontroller är skrivauktoritet. |
| Home, Dashboard och companion | Skrivning använder en färsk läsning, inställningsrevisionen och det observerade värdet. Framgång kräver verifierad återläsning i samma kontext. Konflikt eller okänt utfall kräver en ny läsning. |
| Companion och MCP | Den publika epoch-bundna revisionen kontrolleras som tidigare. Den interna R3-kontexten följer den enskilda operationen. Journalen skiljer mellan avvisat och okänt utfall. Reservationer hanteras i sitt separata lease-flöde. |
| Home mot äldre extern runtime | En 404 vid R3-läsning lämnar den befintliga `/corevo/api`-kompatibiliteten tillgänglig. Home läser ConnMans `Address`, äldre `address` och direkta strängvärden. |

## Bygg och innehåll

```sh
npm ci --ignore-scripts
python tools/setup_home.py
python tools/build_widgets.py --destination dist --source-revision FULL_COMMIT
python tools/build_player.py --destination dist
python tools/build_native.py
python tools/package_native.py --destination dist
python tools/check_public.py --artifacts dist --json
```

Ange ren HEAD som `FULL_COMMIT`. Home-WGT kör på TV:n och levereras osignerad. Player har egen osignerad WGT. Native-ZIP och plugin-JSON är separata artefakter för kompatibla installationer. Vetros service/dashboard och Python-companion uppdateras genom sina egna installationsvägar. Den historiska fulla Vetro-vägen kräver `--legacy-vetro` i båda byggarna.

## Mätning och verifiering

Windows, Python 3.12.14, Node 24.15.0, neutral konfiguration och samma ZIP-byggning utan Git-revisionsfält användes i jämförelsen.

| Mått | Auditbas | Rensning |
| --- | ---: | ---: |
| Home WGT | 216 652 B | 216 847 B |
| Uppackat innehåll | 652 273 B | 652 487 B |
| Arkivmedlemmar | 33 | 33 |
| Startens 11 JavaScript-filer, inklusive 107 B konfiguration | 474 214 B | 475 653 B |
| `style.css` | 63 533 B | 62 326 B |

Ändrade medlemmar är `app.js`, `index.html` och `style.css`. Browserpreviewns fixture ligger utanför Home-WGT. Båda Home-licensfilerna och paketets licens har SHA-256 `18c32aea2728c7f4af86158dc9fe0ad4443de43bbcb2e1827e7250f4709a46cd`. Mätningen anger byggstorlek. Kallstartstid och minne på TV är ännu omätta.

- Home passerade 156 testfall inklusive Canvas i Chromium 151.0.7922.34. Den integrerade webbläsarsviten passerade 10 fall inklusive åtta kombinationer av TV-upplösning, tema och textstorlek. IPv4-testet fångar fel som reproducerades i auditbasen.
- Vetros tio valda sviter passerade med produktionsmodulerna, inklusive faktisk HTTP-route för R3, dashboardfixturen, äldre 409 och avvisning med offentlig standardprofil. De nya companion/MCP-inställningstesterna passerade.
- Byggsviterna gav 69 godkända fall, tre hoppade och två miljöfel i befintliga native-tester där Windows nekade skapande av testsymlänkar. Native byggdes med SDK 10.0.404 till det befintliga målet `netcoreapp3.1`. Home, Player, native-ZIP och plugin klarade den offentliga käll- och arkivkontrollen.
- Den lokala Windows-körningen körde 16 webbfunktionstester. De tre riktiga Python-serverfallen behöver POSIX-signalhantering och statiska `dir_fd`-vägar. Native-supervisionens fixture behöver POSIX-sökvägar. De befintliga Linux-jobben kör de vägarna.

Samsung anger Chromium M76 för Tizen 6.0. Browserverifieringen kördes på Chromium 151. Det fysiska acceptansprovet återstår på mål-TV:n för första och andra Hem-trycket från annan app, väntan, standby och uppstart. [Samsung Web Engine Specifications](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html)
