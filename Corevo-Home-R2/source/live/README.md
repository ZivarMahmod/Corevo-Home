# Corevo Live

Skrivskyddad Tizen TV-webbapp med egna källfiler och app-ID `COREVOLIVE.Live`. De fyra vyerna är Översikt, Kiosker, Lager och Kalender. Piltangenter flyttar fokus, OK väljer, och Tillbaka döljer öppna affärsvyer före utgång. Appen startar med affärsdata dold och tar bort den från minnet och gränssnittet när appen döljs.

Kör `node --test Corevo-Home-R2/source/live/reader.test.cjs` från arbetsytans rot. Produktionspaketet behöver endast `config.xml`, `index.html`, `style.css`, `reader.js`, `connection.js` och `app.js`. Det finns inga paketberoenden.

## Källa och behörighet

`connection.js` innehåller ingen konfiguration i denna revision. Samtliga datavyer visar **Inte ansluten**. Appens innehållspolicy tillåter ingen extern anslutning. Befintliga POS-rapportvägar använder adminsession, den granskade lagerbehörigheten gäller Corevo Agent och ingen lämplig kalenderkälla har identifierats. Dessa vägar har inte godkänts för en TV-session. Ingen affärsdata lästes för att kontrollera kontraktet.

En framtida aktivering kräver en verifierad, redan godkänd HTTPS-origin och befintlig serverkontrollerad lässession för rätt tenant och kiosker. Backend måste hålla råa kund-, betalnings- och orderposter utanför TV-svaret. Anpassningen begränsar appens nätåtkomst till den godkända originen i CSP och Tizen-manifestet. Anslutningsobjektet har `origin`, fasta URL:er i `endpoints` och en `getSession()` som returnerar tillfällig `{accessToken, scope, expiresAt}` från den befintliga autentiseringen. `scope` byts vid byte av principal, tenant eller behörighet, och `expiresAt` är UTC epoch-ms. Adaptern läser token tillfälligt i minnet. Det finns ingen konto-, login-, order-, lagerskriv- eller kalenderbokningsfunktion.

## Oaktiverat läskontrakt

Alla konfigurerade resurser svarar med strikt JSON på `GET`. HTTP-svaret har en övre läsgräns på 64 KiB, utan omdirigeringar. Rotobjektet är `{source, sourceUpdatedAt, day, timezone, data}`. `sourceUpdatedAt` är källans verkliga uppdateringstid, `day` är aktuell Stockholmsdag, `timezone` är `Europe/Stockholm` och tider är RFC 3339 med UTC eller offset. Senast lyckad hämtning mäts separat i appen. Prisbelopp är en kanonisk heltalssträng i minor units med `currency` och `scale`. Källan beräknar belopp och antal. Klienten formaterar varje valuta för sig.

| Resurs | Fält i `data` |
| --- | --- |
| `overview` | `sales` per valuta, `completedPurchases`, `alerts`. Kassarapporten måste före anslutning bekräfta behandling av genomförda köp, återbetalningar, makulering, dubbletter, rabatter och moms. |
| `kiosks` | Lista med `name`, `sales`, `technical`, `opening`, `heartbeatAt`. Tekniskt läge kräver en riktig heartbeatkälla, öppettid en egen auktoritativ källa. |
| `stock` | Lista med `article`, `variant`, `location`, `unit`, `physical`, `available`, `reserved`, `low`. Exakta kvantiteter är decimalsträngar, `null` står för okänt. |
| `calendar` | Lista med `title`, `start`, `end`, `allDay`, `recurring`, `status`. Källan levererar dagens och kommande relevanta förekomster. Heldag använder datum och exklusivt slutdatum. |

Hämtning sker i vald synlig vy, med 30 s för försäljning/status, 60 s för lager och 5 min för kalender. Samma kö hanterar manuella försök. Timeout är 7 s. Tillfälliga fel behåller senaste tillåtna värden med Föråldrat och ålder, medan avvisad, förfallen eller ändrad lässession rensar cachad data. Tizen får behålla appens UI-instans för appväxling. Dold app har ingen polling, telemetri eller tjänst.

Företagsanvändning med den Garage-baserade launchern kräver separat verifierad rätt enligt [PolyForm Noncommercial](https://github.com/zerodevb/garage-home/blob/main/LICENSE). Corevo Live importerar ingen Garage- eller Vetro-kod. Den oberoende appen och dess läskontrakt innebär ingen ny rätt att använda en Garage-baserad launcher i företaget.
