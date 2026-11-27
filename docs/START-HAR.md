# Börja här – din egen Corevo Home

**Corevo Home 1.14.0** är en nedladdningsbar och ändringsbar launcher för Samsung Tizen, byggd vidare på Garage Home. Du väljer själv TV, utseende och tillägg. Områdesvyn är **avstängd som standard**. Du kan välja en helt påhittad mock eller egen modell; inga verkliga kvarter eller adresser följer med. Ingen plats, hållplats, TV eller server är förvald.

## Steg 1: välj färdigt paket eller källkod

Vill du bara installera launchern? Hämta Home-WGT från [Releases](https://github.com/ZivarMahmod/Corevo-Home/releases/latest), kontrollera dess kontrollsumma och följ [Apps2Samsung-stegen](INSTALL.md#7-use-apps2samsung-for-your-own-wgt). Du behöver inte Node/Python för ett färdigt paket. Paketet är osignerat och har neutrala inställningar; vanlig appordning och utseende kan sedan ändras i launchern. Egna kart-/datainställningar eller kodändringar görs via källkodsbygget.

Vill du prova på datorn eller bygga själv? Installera **Python 3.12 eller senare**. Hämta repot via GitHub: **Code → Download ZIP**, packa upp och öppna mappen. Med Git:

```sh
git clone https://github.com/ZivarMahmod/Corevo-Home.git
cd Corevo-Home
```

På Windows: dubbelklicka **START-WINDOWS.cmd**. På Linux: kör `sh START-LINUX.sh`. Öppna **http://127.0.0.1:9082/** och låt terminalen vara öppen. Ctrl+C avslutar.

Det är Home-vyn med märkta exempelappar. Områdesvyn är av tills du väljer en valfri fiktiv 2D/3D-miljö eller egen modell. Testytan har ingen TV-styrning. Väder och trafik är av tills du väljer att konfigurera dem.

## Steg 2: välj din installation

Börja gärna med launcher och appar. [Valguiden](SETUP-CHOICES.md) visar vad varje tillägg behöver:

- **Områdesvyn:** låt den vara av, välj den påhittade mocken eller importera en egen modell enligt [kartguiden](../map-source/README.md). Den kan visas i 2D, 3D eller helskärm.
- **Väder och solfärger:** ange en egen valfri ort och koordinater. En exakt bostadsadress behövs inte.
- **Avgångar:** ange egna hållplatser hos den stödda leverantören.
- **Bussarnas GPS:** kräver rätt leverantör, linje, geografiska gränser och egen karta med korrekt koordinatkoppling. GPS läggs inte över den fiktiva kartan.
- **TV-kontroller och Hem-snabbval:** kräver kompatibel TV/runtime och separat installation.
- **Webbfjärr, hubb och media:** kräver en egen server eller källa om du väljer dessa delar.

## Steg 3: kör lokal installationsguide

Installera även **Node.js 20 eller senare**. Kör:

```sh
npm ci --ignore-scripts
python3 tools/setup_home.py --wizard
npm run build
```

På Windows används `py -3 tools/setup_home.py --wizard`. Guiden frågar om preview/TV, valfri plats, mock/dold/egen karta, egna hållplatser och valfria egna tjänsteadresser. Avancerad GPS-konfiguration förbereds i en egen JSON-fil enligt [konfigurationsguiden](../config/README.md). Guiden kan läsa in den när en egen karta har valts.

Guiden sparar **config/home.local.json** och genererar Home-inställningarna lokalt. Dessa är ignorerade av Git. För en helt neutral byggning använder du `npm run setup` i stället. Befintliga filer ersätts bara när du uttryckligen väljer det.

Lägg aldrig lösenord, Vetro-nycklar, hubbnycklar eller certifikat i Home-konfigurationen. Guiden signerar inga paket, installerar inte root och parkopplar inga enheter.

## Steg 4: anpassa till just din TV

Ta reda på exakt modell, Tizen/firmware, befintlig launcher/Vetro och signeringsprofil. Följ [A–Z-guiden med Apps2Samsung](INSTALL.md) för installation och återställning. Vid uppdatering ska appidentitet och ursprunglig signeringsprofil bevaras.

Vill du ha hjälp av en AI? Låt den läsa [AI-INSTALLER.md](AI-INSTALLER.md) och repots [AGENTS.md](../AGENTS.md). Den ska fråga om din utrustning och önskade moduler, kontrollera aktuell dokumentation från Garage Home och installationsverktygen, och anpassa stegen. Ingen TV-modell eller nätverksadress från projektägaren ska antas.

Bygget skapar **dist/corevo-home-1.14.0.unsigned.wgt**. Det är osignerat och behöver rätt egen signering före installation. Tizen 6.0 är deklarerat minimum; det bevisar inte stöd på alla TV-apparater.

## Steg 5: verifiera innan du förlitar dig på den

Prova appstart, navigering, Back, sparade val och varje tillägg på den riktiga TV:n. **Den fysiska Hem-knappen och standby/uppvakning är inte verifierade som fungerande för den publika utgåvan.** Ett tryck från en annan app ska öppna snabbval, nästa hela Home; upprepa efter väntan, omstart och standby.

[Native-guiden](INSTALL-NATIVE.md) beskriver avancerad Hem-hantering. DIRIGERA finns som backend-API; TV-vyn saknar färdiga lampknappar. Ingen hubb, prenumeration, media eller tredjepartsapp levereras konfigurerad.

Den installerade launchern kräver inte att byggdatorn står på. En separat server eller mediakälla måste vara tillgänglig när den används. Se [felsökningen](TROUBLESHOOTING.md).

Home har samma **PolyForm Noncommercial 1.0.0** som Garage Home. Läs [licensguiden](LICENSES.md) före vidare spridning eller kommersiell användning.
