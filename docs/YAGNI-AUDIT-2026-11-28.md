# Corevo Home jämfört med Garage Home

Granskning och genomförd kodrensning, 28 november 2026.

## Vad projektet gör och vad som granskats

Corevo Home är en Samsung/Tizen-launcher byggd vidare på Garage Home. Appen körs på TV:n. Repot innehåller dessutom separata tillval för TV-tjänst, native Home-knapp, webbkontroll, companion-server, MCP, media och en separat Live-app. Granskningen utgår från en TV per installation och valfria tjänster för ett hushåll, inte en stor publik molntjänst.

Jämförda, fasta källversioner:

- [Corevo Home 0643c5d](https://github.com/ZivarMahmod/Corevo-Home/tree/0643c5d284003c2b4c16aabbdf6156f8c6a71477), version 1.14.0.
- [Garage Home 7d7548f](https://github.com/zerodevb/garage-home/tree/7d7548f7e34a956a6c2d74ed077d94d5960556a5), launcher 1.2.0.

Fyra agenter delade på launcherlogik, CSS/HTML/assets, arkitektur/runtime och integration/byggmätning. Borttagningar kontrollerades mot imports, HTML, dynamiskt skapad DOM, konfiguration, tester, byggskript och CI. Två agenter korsgranskade varandras ändringar. Bevarade originalkällor användes för före/efter-kontroller.

[Ponytails originalmetod](https://github.com/DietrichGebert/ponytail/tree/ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10/skills) användes: minsta fullständiga ändring, bevis före borttagning och bevarade säkerhetsgränser. Pluginen var inte ansluten i arbetsmiljön. Ingen separat `sanitizecodebase`-färdighet fanns tillgänglig. Ingen ny loader, UI-ramverk eller serverarkitektur har införts.

**Bedömning:** källan gick att förenkla tydligt genom att ta bort dubbla och övergivna implementationer. Den aktiva launcherns stora fil består till stor del av verkliga funktioner. Rensningen ger en större underhållsvinst än en stor minskning av TV-paketet. Fysisk TV-prestanda har inte mätts.

## Resultat i siffror

Följande källmått gäller ändringsuppsättningen före tillägg av denna rapport. Fysiska rader inkluderar kommentarer och blankrader. Flyttade tester räknas på båda sidor, så en flytt redovisas inte som en borttagen funktion.

| Mått | Före | Efter | Skillnad |
| --- | ---: | ---: | ---: |
| Filer i källträdet, utan Git och ignorerade byggfiler | 433 | 415 | −18 |
| Samtliga källfiler, byte | 9 830 666 | 9 593 645 | −237 021 |
| Fysiska rader, hela ändringen inklusive tester och lockfil | — | — | −4 680 netto |
| Fysiska rader i berörda produktionsfiler, exklusive tester/lockfil/dokumentation | — | — | −3 231 netto |
| Byte i samma produktionsfiler | — | — | −171 545 netto |
| Direkta npm-utvecklingsberoenden | 4 | 3 | −1 |
| Låsta paketposter, inklusive rotpost och valfria plattformsbinärer | 71 | 44 | −27 |
| Home-WGT, komprimerad och osignerad | 218 945 byte | 216 652 byte | −2 293 byte, cirka 1,05 % |
| Home-WGT, uppackat innehåll | 659 713 byte | 652 273 byte | −7 440 byte |
| JavaScript som Home-HTML laddar, inklusive neutral konfiguration | 476 872 byte | 474 214 byte | −2 658 byte |
| Launcher-CSS | 66 109 byte | 63 533 byte | −2 576 byte |
| Launcher-HTML | 7 179 byte | 7 120 byte | −59 byte |

WGT-jämförelsen använder samma byggare, neutrala inställningar och ingen inbäddad revisionsfil på någon sida. Testfiler, serverkod och utvecklingsberoenden ingår inte i Home-WGT. Därför går det inte att översätta de 3 231 borttagna källraderna till lika stor besparing på TV:n. Varken starttid, RAM eller CPU har uppskattats från filstorleken.

### Vad som faktiskt är gemensamt med Garage

28 av Garages 39 versionshanterade filer har motsvarande sökväg under Corevos `source/home`. **21 av dessa 28 är byteidentiska**. Hela Player-trädets elva filer är oförändrade. Där ingår också tredjepartsbibliotek, som behåller sina egna rättighetshavare.

| Launcherfil | Garage | Corevo före | Corevo efter |
| --- | ---: | ---: | ---: |
| `app.js` | 64 816 byte | 280 361 byte | 280 253 byte |
| `style.css` | 18 363 byte | 66 109 byte | 63 533 byte |
| `index.html` | 3 059 byte | 7 179 byte | 7 120 byte |

En exakt radjämförelse hittar 672 gemensamma rader i `app.js`, 188 i CSS och 52 i HTML vid baslinjerna. Detta visar konkret släktskap; det mäter inte juridiskt författarskap eller en procentandel ”egen kod”. Omformaterad eller omarbetad ärvd kod blir inte automatiskt självständigt upphov.

## Vad Garage gör bättre

**Ett smalare och mer sammanhållet huvudprogram.** Garage har färre funktioner, ett enklare lokalt Vetro-kontrakt och färre successiva CSS-överlagringar. Det är lättare att följa inventering, fokus, appstart och små dialoger. Corevo har flera generationer av tjänstegränssnitt och fler inställningsytor. Lärdomen är en tydlig ägare per beteende; den används här genom att avskaffa dubbla runtime-moduler och den oanvända policyn.

**Mindre inläsning från början.** Garage laddar två funktionella script med totalt 121 510 källbyte. Corevo laddar tio med 476 765 byte före denna ändring; konfiguration och preview-fixture är undantagna i båda måtten. Corevos tre kartmoduler utgör 105 841 byte av detta. Kartans stora canvas skapas först när den behövs, men scriptkoden läses fortfarande även när kartan är avstängd. En framtida optimering bör därför börja med faktisk kallstartsmätning på TV:n, innan ytterligare laddningsmekanik införs.

**Mer konsekvent äldre CSS.** Garage använder marginaler och fysiska positioner som passar den angivna Chromium 76-motorn. Senare Corevo-stilar använder vissa nyare CSS-funktioner. Det är ett konkret kompatibilitetsfynd nedan, inte en slutsats att hela Corevo är långsammare.

**Tydligare separation från extern Vetro.** Garage hänvisar till Vetro som ett separat projekt. Corevos repo innehåller en större Vetro-källa, egna tjänster och tidigare runtime-varianter. De nåbara delarna behövs för befintliga byggvägar; den övergivna runtime-katalogen behövdes inte och har tagits bort.

## Vad Corevo gör bättre och bör behålla

**Bakgrundsarbetets livscykel.** Garage registrerar bland annat klocka var 15:e sekund, nyhetsrotation var 10:e sekund, väder var 20:e minut och Today var 30:e minut. Flera intervaller finns kvar när appen döljs. Corevo har `startHomeTasks`/`stopHomeTasks`, generationskontroller och avbrott vid `blur`, `visibilitychange` och `pagehide`. Kartans resurser och bilders blob-URL:er frigörs. Detta är aktiv och nyttig kod.

**Säkrare hantering av appar.** Corevo skiljer mellan SDK-fel och en verifierat tom applista, har validerad cache och bevarar fokus. Den aktiva R4-stoppvägen kontrollerar revision och processinstans, kräver relevant bekräftelse och läser tillbaka resultatet. Garages launcher kan visa ”closed” efter ett accepterat stoppsvar utan motsvarande verifiering. Att ersätta Corevos kontroller med den kortare varianten skulle försämra beteendet.

**Ambient och lokala inställningar.** Corevo kontrollerar aktuell vy, synlighet, media/casting och generation efter asynkront arbete innan skärmsläckaren tar över. Lokala vektormotiv fungerar utan en extern bildtjänst. Garage hämtar Peapix när bildcache saknas. Corevo har dessutom ingen obligatorisk 1,8-sekunders splashkedja.

**Neutral offentlig installation.** Garage har automatiska val för bland annat IP-plats, nyheter, albanska helgdagar och valutakurser. Corevos standardkonfiguration har ingen plats, buss, GPS eller companion-server. Det är en bra egenskap för en annan installation. Återanvändbara säkerhetskontroller, större text, fokusåterställning och tydliga tom-/felläge är också funktioner att bevara.

**Bilderna är redan små.** Corevos bilder, SVG och font är tillsammans 53 248 byte, jämfört med 67 466 byte för Garages två launcher-PNG-filer. De tre ambient-SVG:erna används via dynamiska filnamn. Att ta bort dem efter en enkel filnamnssökning hade varit fel.

## Fynd, åtgärder och kvarvarande gränser

### Behöver lösas före ett brett löfte om TV-kompatibilitet

**1. Vissa CSS-regler förutsätter nyare motor än det angivna målet — kvarstår.**

`style.css` har bland annat flex-gap i `.app-tools`, `inset:0` utan fysiska offsets i `.feature-art::after`, och `clamp()`-bredder utan enklare breddfallback i `.am-dial`. Samsung anger Chromium M76 för Tizen 6.0. Googles dokumentation anger flex-gap från Chrome 84, min/max/clamp från 79 och inset från 87. Följden kan bli uteblivna mellanrum eller fel dimensioner på målmotorn även när moderna browsertester är gröna. Nästa avgränsade kontroll bör använda riktig mål-TV/motor och ersätta eller komplettera just de saknade fallbacks. Befintliga äldre fallbackdeklarationer har bevarats.

**2. Äldre Vetro-dashboard och inställningstjänsten har olika kontrakt — kvarstår.**

`Vetro-kallkod/app/service/dashboard.js` skickar fortfarande `POST /tv-settings`. `service/main.js` avslår samma metod med 409 och hänvisar till revisionsbundna inställningar. Ett senare handler-uttryck för samma POST är oåtkomligt. Dashboardens test simulerar däremot 200. Detta behöver ett gemensamt, verkligt test av UI och auktoriserad route. Avslaget är avsiktligt; det ska inte tas bort för att göra den äldre knappen fungerande. Denna rensning ändrar inte tjänstens rättigheter.

### Underhålls- och beteendefynd som har åtgärdats

**3. Tester körde mot dubbla implementationer — åtgärdat.**

Sex moduler var byteidentiska mellan `source/runtime` och den aktiva `Vetro-kallkod/app/service`: `corevo-r3-settings`, `r4-app-policy`, `r4-native-queue`, `r4-operations`, `r4-runtime` och `resources`. Kopiorna tog 65 443 byte och 1 228 rader. Vetro byggde servicefilerna, medan tester importerade de andra kopiorna. Kopiorna är borttagna. R3/R4/resources-tester importerar nu produktionsfilerna och körs av CI. De sex kvarvarande produktionsmodulerna är oförändrade byte för byte.

**4. Övergivna alternativa runtime-delar skapade falska ägare — åtgärdat.**

`giada_lifecycle.py` och `tv_settings_r3.py` hade bara egna tester som konsumenter. Companion, MCP, TV-byggare och CLI använde dem inte. `r4-vetro-patch.py` saknade anropare och krävde dessutom en fil som inte fanns. Den äldre bridge/lifecycle/router-kedjan byggdes inte och krävde saknad konfiguration och en saknad remote-katalog. Dessa implementationer och deras enbart egna tester är borttagna.

Två äldre browserharnessar krävde borttagna element, bland annat `salesCard`, och kunde inte längre verifiera nuvarande Home. Deras fortfarande relevanta kontroller av delad ordning, TizenTube-låsalias, PIN-sekretess, inputGuard samt parning/återkallning har flyttats till två tester i den underhållna `r6-dom`-harnessen. Resurstestet ligger hos Vetro och monitor-testet hos launchern. Katalogen `source/runtime` behövs därmed inte längre.

Klientens befintliga `/corevo/api`-kompatibilitet är bevarad och testad. Borttagning av en obrukbar källkatalog tar inte bort en redan installerad extern tjänst. Ett valt runtime-namn installerar heller inte dess tjänst.

**5. Oanvänd app-policy och alternativ stoppväg följde med launchern — åtgärdat.**

`launcher/app-policy.js` laddades inte av HTML och saknade produktions-/testanropare; policyn ägs av `app.js`. Filen är borta. `monitor-adapter.close()` anropades bara av ett gammalt test. Produktionen använder adaptern för läsning, och UI ger fallbacken `canClose:false` och `canAuto:false`. Den oanropade muterande vägen, dess options/outcomes och exklusiva retry är borta. Aktiva R4-stopp, processidentitet, cache, skydd och PIN-väg är kvar. Nio oberoende differentialfall jämförde läsbeteendet före och efter utan funna regressionsskillnader.

**6. Dubbelt minutarbete och en övergiven nyhetstimer — åtgärdat.**

Med transitdialogen öppen gav ett minutvarv två transit-renderanrop, sex GPS-textberäkningar för två etiketter och två temaberäkningar. Samma kontrollerade VM-körning ger nu ett, två respektive ett. Ett tillståndsdatum som aldrig lästes har också tagits bort.

Nyhetspanelen tappade sin refresh vid tomt/felaktigt svar. Vid feedbyte följt av nätfel kunde en timer fortsätta uppdatera en frånkopplad rubrik. Panelen städar nu befintliga timers och sitt pågående anrop vid byte/stängning och behåller sin tidigare 130-sekundersrytm även efter tomt/fel/hängande svar. Fem fokuserade testfall var först röda mot originalfunktionen och gröna efter fixen. Ingen generell retry-motor har lagts till.

**7. Döda CSS-regler och oanvänd HTML — åtgärdat.**

38 selektorfragment, motsvarande 25 hela toppnivåregler plus delar av selektorlistor, saknade aktiva användare. Det gällde bland annat tidigare väderpopup, nyhetskort, försäljningsgraf, iframe-busstavla och gamla snabbkort. Två oanvända CSS-variabelnamn och det permanent dolda `amSales`-elementet togs också bort. Dynamiska motiv, vädermetadata som signage använder och fallbackstorlekar för äldre motor behölls. Vid låst tid och samma testdata är sex jämförda vyer bildidentiska före/efter.

**8. Busskort utan karta och oläsbar motivrubrik — åtgärdat.**

När kartan var av fortsatte avgångskortet ligga i gridkolumn 2. Chromium skapade en tom extra kolumn: kortet blev 429 px brett trots 1 792 px tillgängligt. Den befintliga regeln anger nu kolumn 1 och kortet fyller 1 792 px. Det befintliga browsertestet kontrollerar detta med helt mockad trafik efter den ursprungliga kontrollen att neutral Home inte gör externa anrop.

Motivgalleriets rubrik ärvde mörk text i ljust tema på en permanent mörk panel. En enda ljus färgdeklaration rättar det. Kontrastberäkning från browserns färger, med konservativ vit bakgrund bakom panelens transparens, ändras från 1,16:1 till 13,01:1. Dessa är browser-/färgkontroller, inte mätning av fysisk TV-panel.

**9. Oanvänt byggberoende — åtgärdat.**

Ingen byggare, CI, script eller produktionsmodul använde `esbuild`; paketeringen använder redan vanliga fil-/ZIP-verktyg. Det direkta beroendet och dess 26 valfria plattformspaket är borttagna ur lockfilen. Övriga paketversioner är oförändrade. `npm ci --ignore-scripts` och berörda byggvägar fungerar. Testverktygen och formatteraren har kvar sina roller; transitive Python-beroenden har inte felaktigt kallats döda bara för att projektet inte importerar dem direkt.

### Fortsatt förenkling som kräver ett verkligt produkt- eller mätbeslut

**10. Flera runtime-kontrakt och stora tillval — behållna med dokumenterad gräns.**

Aktiva R3/R4-, monitor- och `/corevo/api`-klienter, `virtualView`, karta/transit och separata companion-funktioner gör produkten större. De är inte samma sak som de borttagna, oanslutna kopiorna. `virtualView` har tester och integrationskod men ingen värdsida i detta repo; en eventuell avveckling måste ta hänsyn till externa privata värdar. Full Vetro-appbyggnad och den separata native-pluginvägen representerar dessutom olika distributionsgenerationer. Vanliga `npm run build` bygger endast Home; instruktionerna för native varnar redan för att ersätta fungerande Vetro med en historisk hel-app.

Kvarvarande CSS-överlagringar och äldre data-attribut är mindre kandidater för fortsatt granskning. De har inte slagits ihop automatiskt eftersom äldre motorers fallbackvärden kan se ut som överflödiga deklarationer i modern CSSOM. Att minska den aktiva huvudfilen kraftigt kräver att funktioner väljs bort eller att mätt inläsningskostnad motiverar ett annat upplägg.

## Var delarna körs

| Del | Bygg-/startpunkt | Körplats och behov |
| --- | --- | --- |
| Home-launcher | `npm run build`, `tools/build_widgets.py --home-only` | Installerad WGT på TV:n. Ingen maintainer-server är ett grundkrav. Valda datakällor behöver sin vanliga internetanslutning. |
| TV-tjänst/R3/R4 | `Vetro-kallkod/app/service/main.js` och separat kompatibel installation | TV-lokal runtime för de funktioner som kräver den. Den är inte en Lenovo-server. |
| Native Home-knapp/snabbval | `tools/build_native.py --home-only`, `tools/tv-home-router/build.cjs` | Separat TV-native komponent och plugin; fysisk Home/standby är egen acceptans. |
| Companion och webbkontroll | `python -m server`, `server/app.py`, `web/` | Valfri tillgänglig host. Sessioner, roller, CSRF, leases och parkoppling ska vara kvar. |
| MCP och media | `corevo_mcp/__main__.py`, `media/producer.py`, compose-profiler | Valfria separata tjänster; inte del av Home-WGT. |
| Corevo Live | `Corevo-Home-R2/source/live/` | Separat widgetkälla. Den offentliga kopplingen är oansluten; den bevisar inte en fungerande privat kioskanslutning. |
| Garage Player | `tools/build_player.py` | Separat valfri WGT, oförändrad ärvd spelarkod. |
| Tester och utvecklingsverktyg | npm/Python/CI | Byggdatorn. De laddas inte av TV-launchern. |

## Verifiering av den integrerade ändringen

Baslinjen kördes före ändring. Den slutliga källan kontrollerades med:

| Kontroll | Resultat |
| --- | --- |
| `npm ci --ignore-scripts` | Godkänt, paket och lockfil överens |
| `npm test` | 128 Home/DOM/Canvas/monitor-tester och 2 plugin/supervision-tester godkända |
| `npm run test:home:browser` | Godkänt i Chromium 158: karta, 2D/3D, fullscreen, fokus, resursfrisläppning, neutral nätgräns och transit utan karta |
| Python server-tester | 90 godkända |
| Webbtester mot DOM och riktig lokal server/SQLite | 19 godkända |
| Python verktygs-/setup-/bygg-/audit-/karttester | 64 godkända |
| Kanonisk R3-suite | Godkänd |
| Kanonisk R4 + resources | 5 godkända |
| Vetro Node 4-kontroll och auth-suite | Godkända |
| Kartregenerering | Samma genererade modell som baslinjen |
| Home-WGT, Player-WGT och textplugin | Byggda; inga TV-installationer utförda |
| Käll-/paketkontroll av offentlig konfiguration, filer och licenser | Godkänt: 416 källfiler, 4 byggfiler, 48 arkivmedlemmar, inga fynd; licens- och notice-byte verifierade separat |
| `git diff --check` | Godkänt |

Playwrights vanliga browsernedladdning blockerades av testmiljön. Browserkörningen använde därför en separat Chromium 158-binär via den redan stödda `COREVO_CHROMIUM_PATH`; inget browserpaket lades till i projektets beroenden. Inledande miljöfel skiljs från kodfel i testloggen.

**Inte verifierat:** fysisk TV, installerad privat version/konfiguration, verklig fjärrkontroll, Home från annan app, standby/återstart, Tizen/Chromium 76-rendering, verkliga leverantörssvar eller fysisk CPU/RAM. Ingen .NET-SDK fanns för full native-kompilering; paketeringens befintliga fixturetester kördes, och inga native-källfiler ändrades. Full historisk Vetro-WGT har inte byggts; dess native-prerequisiter saknades. Detta är källrensning med verifierade mjukvarutester, inte hårdvaruacceptans.

## Licens och källor

Garage Homes `LICENSE`, Home-kopian, `NOTICE.md` och tillämpliga komponentlicenser har bevarats. Huvudlicensen är fortfarande PolyForm Noncommercial 1.0.0. MIT-, BSD-, Apache-, OFL- och eventuella datalicenser för självständiga delar ersätts inte av den. Upphovsrättsnotisen till The Garage Devs finns kvar i källan och i byggda Home-paket.

Primära källor för externa påståenden:

- [Samsung: webbmotor per Tizen-generation](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html).
- [Google/web.dev: stöd för flex-gap](https://web.dev/articles/bridging-the-gap).
- [Google/web.dev: min, max och clamp](https://web.dev/articles/min-max-clamp).
- [Google/web.dev: inset och nya shorthands](https://web.dev/articles/logical-property-shorthands).
- [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0).
- Respektive fast Git-commit ovan samt projektets byggfiler, produktionsmoduler och tester. Kodjämförelser avser dessa versioner, inte ospecificerade framtida upstream-versioner.

**Slutomdöme:** den bevisat övergivna koden och duplicerade ägarskapen är rensade, relevanta tester kör nu mot rätt implementation, och tre användarsynliga fel/livscykelfel har rättats. Nästa stora förbättring bör prioriteras efter faktisk TV-kompatibilitet och mätning, inte efter hur många ytterligare rader som går att radera.
