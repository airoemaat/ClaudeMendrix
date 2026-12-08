# Prompt voor Google AI Studio: Europallet-portaal

Plak de tekst hieronder (vanaf "Bouw een interne webapp") in Google AI Studio (Build).

Voeg vóór of na het plakken in AI Studio een secret toe: **Settings → Secrets**, naam
`EUROPALLET_API_KEY`, waarde = de API-sleutel van de n8n-workflow (node "Verzoek controleren").
De app gebruikt die sleutel alleen in het server-onderdeel; hij komt nooit in de browser.

---

Bouw een interne webapp "Europallet-portaal" voor A. Roemaat Transport (planning en administratie). De app toont de europallet-emballage (pallets in en uit) uit ons TMS MendriX, per klant en per uitvoerder. Taal van de app: Nederlands. De app leest alleen; er wordt nooit iets gewijzigd.

## Databron (enige bron, geen andere API's of AI-aanroepen)

Maak een full-stack app: een frontend en een klein server-onderdeel (Node.js).

**Server (proxy).** Het server-onderdeel heeft één endpoint `POST /api/europallet`. Dat stuurt de JSON-body ongewijzigd door naar

`POST https://roemaat.app.n8n.cloud/webhook/europallet-portaal`

met de headers:
- `Content-Type: application/json`
- `X-Api-Key`: de waarde van het secret `EUROPALLET_API_KEY` (uit de Secrets in AI Studio, server-side gelezen als omgevingsvariabele).

Geef de statuscode en de JSON van n8n ongewijzigd terug aan de frontend. Geef bij een netwerkfout 502 met `{ "error": "n8n is niet bereikbaar" }`. Ontbreekt het secret, geef dan 500 met `{ "error": "Secret EUROPALLET_API_KEY ontbreekt in de app-instellingen" }`. Laat alleen de velden `actie`, `van`, `tot`, `groep`, `status`, `klantId`, `uitvoerder` en `zoek` door.

**Frontend.** De frontend roept alleen `/api/europallet` aan, nooit de n8n-URL rechtstreeks. Zet de sleutel nergens in de frontend-code, in `localStorage` of in de netwerkverzoeken van de browser. Er is geen instellingenscherm voor een sleutel.

De gegevens worden twee keer per dag ververst, om 00:00 en 12:00 (de synchronisatie duurt ongeveer 2 minuten). Het veld `bijgewerkt` in elk antwoord geeft het tijdstip van de laatste synchronisatie. Toon dat rechtsboven als "Bijgewerkt: 18-11-2026 10:02". Laad de gegevens automatisch opnieuw als de pagina 15 minuten openstaat, en bied een knop "Vernieuwen".

### Body: overzicht

```json
{ "actie": "overzicht", "van": "2026-10-01", "tot": "2026-10-31", "groep": "alle", "status": "alle", "zoek": "" }
```

Alle velden behalve `actie` zijn optioneel.
- `van` en `tot`: `jjjj-mm-dd`. Standaard de laatste 30 dagen.
- `groep`: `alle`, `roemaat`, `uitbesteed` of `niet`.
- `status`: `alle`, `afgemeld` of `open`.
- `klantId`: alleen deze klant.
- `uitvoerder`: alleen deze uitvoerder (exacte naam).
- `zoek`: vrije tekst; zoekt in klant, klantnummer, order, referentie, uitvoerder, adres en plaats.

Antwoord (ingekort):

```json
{
  "periode": { "van": "2026-10-01", "tot": "2026-10-07" },
  "bijgewerkt": "2026-11-18T09:27:33.245+01:00",
  "totaal": { "laadIn": 3615, "laadUit": 215, "losIn": 323, "losUit": 5829, "saldo": -2106, "orders": 400, "transacties": 628, "afgemeld": 621 },
  "perGroep": [
    { "groep": "roemaat", "naam": "A. Roemaat Transport", "laadIn": 1268, "laadUit": 14, "losIn": 323, "losUit": 1439, "saldo": 138, "orders": 305, "transacties": 492, "afgemeld": 492 },
    { "groep": "uitbesteed", "naam": "99999 uitbesteed", "...": "..." },
    { "groep": "niet", "naam": "Niet ingepland", "...": "..." }
  ],
  "perKlant": [
    { "klantId": "3481", "klantNr": "58341", "klant": "Gamp E-fulfilment", "laadIn": 10, "laadUit": 0, "losIn": 5, "losUit": 5, "saldo": 10, "orders": 2, "transacties": 3, "afgemeld": 3,
      "saldoPerGroep": { "roemaat": 10, "uitbesteed": 0, "niet": 0 } }
  ],
  "perUitvoerder": [
    { "groep": "roemaat", "soort": "Eigen uitbesteder", "uitvoerder": "WJJ, Toon", "laadIn": 5, "laadUit": 0, "losIn": 2, "losUit": 13, "saldo": -6, "orders": 8, "transacties": 8, "afgemeld": 8 }
  ]
}
```

### Body: transacties (de losse regels)

```json
{ "actie": "transacties", "van": "2026-10-01", "tot": "2026-10-31", "klantId": "3481" }
```

Dezelfde filters als bij `overzicht`. Antwoord: `{ "aantal": 3, "afgekapt": false, "bijgewerkt": "...", "transacties": [ ... ] }`, met per regel:

```json
{ "transId": "2264501", "orderId": "1428391", "referentie": "4003188329", "klantId": "736", "klantNr": "56190", "klant": "Konimpex B.V",
  "taak": "Laden", "afgemeld": true, "status": "1800", "verpakking": "Europallet", "in": 22, "uit": 0,
  "adres": "A. Roemaat transport Groenlo", "plaats": "Groenlo NL", "gepland": "2026-11-10T08:00",
  "groep": "uitbesteed", "soort": "99999 uitbesteed", "uitvoerder": "Logicall Transport Venlo B.V.", "inSelectie": true }
```

Van elke order die in de selectie valt, komen altijd alle laad- en lostaken mee: regels buiten de periode of het filter hebben `"inSelectie": false`. Toon die regels in het detail van een order (lichter, met het label "buiten periode"), maar tel ze niet mee in totalen. Maximaal 5000 regels per antwoord. Is `afgekapt` true, toon dan "Meer dan 5000 regels; verklein de periode of filter".

Bij een fout komt `{ "error": "..." }` terug, met status 400 (fout in het verzoek) of 401 (verkeerde of ontbrekende sleutel). Toon de foutmelding. Bij 401 of 500: toon "De API-sleutel in de app-instellingen (Secrets: EUROPALLET_API_KEY) ontbreekt of klopt niet."

### Body: afwijkingen (automatische check geladen = gelost)

```json
{ "actie": "afwijkingen", "van": "2026-11-01", "tot": "2026-11-30", "status": "alle" }
```

Per order (rit): geladen pallets (In op de laadtaken) tegen geloste pallets (Uit op de lostaken), over alle taken van de order. Een order is een afwijking bij "minder gelost dan geladen", "meer gelost dan geladen", "geen lostransactie" of "geen laadtransactie". Dezelfde filters als bij `overzicht`; `status: "afgemeld"` geeft alleen afgeronde orders (definitieve afwijkingen), `"open"` alleen orders die nog lopen. Antwoord:

```json
{ "aantal": 22, "aantalAfgerond": 22, "afwijkingen": [
  { "orderId": "1428069", "referentie": "...", "klantId": "191", "klantNr": "17268", "klant": "Rehms Druck GmbH",
    "soort": "minder gelost dan geladen", "geladen": 8, "gelost": 3, "verschil": 5, "afgerond": true, "definitief": true,
    "laadDatum": "2026-11-03T09:00", "losDatum": "2026-11-04T11:00", "uitvoerders": "Peulers, R.J.J. (Robbin), ...", "groepen": ["roemaat"] } ] }
```

Alleen een afwijking als geladen en gelost verschillen; een order met alleen een palletretour (0 geladen, 0 gelost) telt niet. Elke afwijking heeft ook `laadRitten` en `losRitten` (ritnummers).

Ritcheck: hetzelfde antwoord bevat `aantalRitten`, `aantalRittenAfgerond` en `ritten`: per rit (ritnummer van een laad- of lostaak in MendriX) alle orders in die rit opgeteld:

```json
{ "ritId": "249093", "soort": "meer gelost dan geladen", "geladen": 3, "gelost": 363, "verschil": -360, "afgerond": true, "definitief": true,
  "aantalOrders": 4, "datum": "2026-11-11T10:15", "uitvoerders": "Pardijs, P. (Patrick)", "geladenInRit": 3, "gelostInRit": 360,
  "orders": [ { "orderId": "1432493", "referentie": "", "klant": "Lesli Living B.V.", "geladen": 0, "gelost": 360, "verschil": -360, "afgerond": true, "afwijking": "geen laadtransactie" },
              { "orderId": "1433247", "referentie": "1067827", "klant": "Lesli Living B.V.", "geladen": 1, "gelost": 1, "verschil": 0, "afgerond": true, "afwijking": null } ] }
```

`geladenInRit`/`gelostInRit` zijn alleen de laad-/lostaken die in die rit zelf zitten (laden en lossen van één order zitten vaak in verschillende ritten). Uitbestede taken (99999) hebben geen rit.

Daarnaast bevat `overzicht` nu `totaal.afwijkingen`, `totaal.afwijkingenAfgerond`, `totaal.ritAfwijkingen`, `totaal.ritAfwijkingenAfgerond` en per klant `afwijkingen` (aantal), en heeft elke regel bij `transacties` de velden `ritId` en `afwijking` (de soort, of null).

### Body: evoucherUpload (e-voucher-export van Konimpex/Trendeaux uploaden)

```json
{ "actie": "evoucherUpload", "bestandsnaam": "evoucher_export_20261207.csv", "csv": "<volledige inhoud van het CSV-bestand als tekst>" }
```

Het bestand is de e-voucher-export (puntkomma-gescheiden, eerste regel kolomnamen; kolom C = e-Voucher nummer, kolom G = Referentie). n8n slaat elke voucher op (op voucher-nummer, opnieuw uploaden overschrijft) en zoekt de referentie op bij de laad- en losreferentie van de MendriX-orders van Konimpex B.V. en Trendeaux B.V. Antwoord:

```json
{ "bestand": "evoucher_export_20261207.csv", "aantal": 137, "gevonden": 120, "nietGevonden": 17, "totaalVouchersInPortaal": 137, "totaalNietGevonden": 17,
  "nietGevondenRegels": [ { "voucherNr": "2612-4925-2361-8506", "offlineNr": "", "voucherStatus": "Uitgegeven", "redenAnnuleren": "", "referentie": "2148061",
    "datumUitgifte": "2026-12-07", "uitgever": "Action Deutschland GmbH", "uitgeverStad": "Wallersdorf", "uitgeverLand": "Duitsland", "ladingdrager": "UIC/EUR-Europallet",
    "aantal": 35, "versie": "3.0", "kenteken": "", "aflossingscontract": "", "vervaldatum": "2027-03-07", "inwisseldatum": "", "ontvanger": "Konimpex & Trendeaux BV" } ] }
```

### Body: evouchers (status en niet-gevonden vouchers)

```json
{ "actie": "evouchers", "van": "2026-11-01", "tot": "2026-12-31" }
```

Antwoord: `aantalVouchers`, `aantalGevonden`, `aantalNietGevonden`, `nietGevonden` (alle niet-gevonden vouchers, niet gefilterd op periode, velden als hierboven), `vouchers` (alle vouchers met `gevonden` en `orderIds`), en de orders van Konimpex/Trendeaux in de periode met hun status:

```json
{ "aantalOrders": 98, "aantalGeclaimd": 80, "aantalOpen": 18, "orders": [
  { "orderId": "1452255", "referentie": "4003237169", "klant": "Konimpex B.V", "taakRefs": ["2153606"], "laadDatum": "2026-12-07T08:00", "losDatum": "2026-12-08T15:00",
    "losAdres": "Action Service & Distributie B.V. (EC)", "geladen": 33, "gelost": 33, "afgerond": false, "evoucher": "geclaimd",
    "vouchers": [ { "voucherNr": "2612-…", "aantal": 33, "datumUitgifte": "2026-12-08", "uitgever": "Action Service & Distributie B.V.", "voucherStatus": "Uitgegeven" } ],
    "voucherAantal": 33, "verschilMetGelost": 0 } ] }
```

`evoucher` is `"geclaimd"` als er een voucher met die laad- of losreferentie is, anders `"open"`. Bij `transacties` heeft elke regel nu ook `taakRef` (laad- of losreferentie), `evoucher` (`"geclaimd"`, `"open"`, of `null` voor andere klanten) en `evoucherNrs`; `overzicht` heeft `totaal.evoucherGeclaimd`, `totaal.evoucherOpen`, `totaal.evoucherNietGevonden` en `totaal.evouchers`, en bij Konimpex/Trendeaux in `perKlant` ook `evoucherGeclaimd` en `evoucherOpen`. Een voucher die nu niet gevonden wordt, kan later alsnog gekoppeld worden (na de volgende synchronisatie); de app hoeft dan niets opnieuw te uploaden.

### Body: cmr (CMR van een order openen)

```json
{ "actie": "cmr", "orderId": "1426497" }
```

Antwoord: de nieuwste CMR uit het MendriX-orderdossier als pdf (`Content-Type: application/pdf`), met de headers `X-Cmr-Naam`, `X-Cmr-Gewijzigd` en `X-Cmr-Aantal` (aantal CMR's in het dossier). Geen CMR in het dossier: 404 met `{ "error": "Geen CMR gevonden in het dossier van order …" }`.

Het server-onderdeel heeft hiervoor een extra endpoint `GET /api/europallet/cmr/:orderId`. Dat roept n8n aan met `{ "actie": "cmr", "orderId": ":orderId" }` en de sleutel uit het secret, en stuurt de pdf door met `Content-Type: application/pdf` en `Content-Disposition: inline`. Fouten geeft het door als JSON met dezelfde statuscode.

## Begrippen (gebruik deze woorden in de app)

- **Klant**: de relatie in MendriX op wiens naam de order staat.
- **Laadadres / losadres**: transacties op de laadtaak en op de lostaak van de order. Elk heeft "In" (pallets ontvangen) en "Uit" (pallets afgegeven).
- **Saldo** = alle In min alle Uit (laad- en losadres samen). Positief is groen, negatief is rood, 0 is grijs.
- **Uitgevoerd door** (`groep`):
  - `roemaat` = "A. Roemaat Transport", met `soort` "Eigen chauffeur" of "Eigen uitbesteder" (eigen uitbesteders met naam, zoals WJJ Toon en de Hesselink-chauffeurs).
  - `uitbesteed` = "99999 uitbesteed": voertuig 99999; `uitvoerder` is de vervoerder.
  - `niet` = "Niet ingepland": geen voertuig of uitvoerder, of een dummy-uitvoerder.
- **Afgemeld**: taakstatus 1800. Bij open taken zijn het nog geplande aantallen; toon die met een label "Open".
- **Periode**: op de geplande datum van de laad- of lostaak.

## Schermen

1. **Kopregel**: titel "Europallet-portaal", periodekeuze met snelknoppen (Vandaag, Deze week, Vorige week, Deze maand, Vorige maand, Vanaf 1 oktober) plus eigen van/tot, filter "Uitgevoerd door" (Alle / A. Roemaat / 99999 uitbesteed / Niet ingepland), filter Status (Alle / Afgemeld / Open), zoekveld, "Bijgewerkt"-tijd en de knop Vernieuwen.
2. **Samenvatting**: zes tegels (Klanten, Orders, Transacties met aantal afgemeld, Laadadres in/uit, Losadres in/uit, Saldo) en drie kaarten per soort uitvoerder (A. Roemaat Transport, 99999 uitbesteed, Niet ingepland). Elke kaart heeft een mini-tabel laadadres / losadres / totaal met In, Uit en Saldo.
3. **Tab "Per klant"** (standaard): tabel met de kolommen Klant (naam + klantnummer), Orders, Laadadres In, Laadadres Uit, Losadres In, Losadres Uit, Saldo, en "Saldo per uitvoerder" (drie gekleurde stipjes met het saldo per groep). Sorteerbaar op elke kolom, standaard op klantnaam. Klik op een klant: rechts schuift een paneel open met de transacties van die klant (actie `transacties` met `klantId`), gegroepeerd per order, met laad- en lostaak onder elkaar.
4. **Tab "Per uitvoerder"**: dezelfde kolommen, gegroepeerd onder kopregels "A. Roemaat Transport · eigen uitbesteders", "A. Roemaat Transport · eigen chauffeurs", "99999 uitbesteed" en "Niet ingepland". Klik op een uitvoerder: transacties van die uitvoerder.
5. **Tab "Transacties"**: alle regels in de periode als tabel (Gepland, Order, Referentie, Klant, Taak, Uitgevoerd door, Adres, Status, In, Uit), met paginering per 100.
6. **Tab "Afwijkingen"**: tabel uit actie `afwijkingen` met Order, Referentie, Klant, Soort, Geladen, Gelost, Verschil, Laden, Lossen, Uitgevoerd door en Status. Toon een rode badge met het aantal afgeronde afwijkingen op de tab en een waarschuwingstegel "Afwijkingen" in de samenvatting. Open orders met een afwijking toon je als "voorlopig" (oranje), afgeronde als "definitief" (rood). Een klik opent het orderdetail. Toon in de klanttabel het aantal afwijkingen per klant, en markeer in het orderdetail en de transactietabel orders met een afwijking met een waarschuwingsicoon.
7. **CMR**: bij elke order waarvan alle taken afgemeld zijn (`afgemeld: true`) staat in het orderdetail en in de transactietabel een knop "CMR". Die opent `/api/europallet/cmr/<orderId>` in een nieuw tabblad. Toon tijdens het laden "CMR ophalen…". Bij 404 toon je "Geen CMR in het dossier". Bij orders die nog niet volledig afgemeld zijn, staat de knop er niet.
8. **Tab "E-vouchers"** (Konimpex/Trendeaux): bovenaan een uploadvak "E-voucher-export uploaden (CSV)" (slepen of kiezen; lees het bestand als tekst en stuur het met actie `evoucherUpload`). Toon na de upload "137 vouchers verwerkt: 120 gekoppeld, 17 niet gevonden". Daaronder twee subtabs: "Orders" (uit actie `evouchers`: Order, Referentie, Laad-/losreferentie, Klant, Lossen, Losadres, Gelost, Voucher(s), Aantal voucher, Verschil, Status met een groen label "E-voucher geclaimd" of een oranje label "E-voucher open", filter Alle/Geclaimd/Open) en "Niet gevonden" (kolommen C t/m S van de export: e-Voucher nummer, Offline e-Voucher nr., Status, Reden annuleren, Referentie, Datum van uitgifte, Naam uitgevende instelling, Uitgevende stad, Land van uitgifte, Ladingdrager, Aantal ladingdragers, Versie, Kentekenplaat, Aflossingscontract, Vervaldatum, Inwisseldatum, Naam van de ontvanger), met een oranje badge met het aantal en de export naar CSV. Toon het label "E-voucher geclaimd/open" ook in het orderdetail en de transactietabel bij orders van Konimpex en Trendeaux.
9. **Export**: knop "Exporteren naar CSV" voor de tabel die open staat (scheidingsteken `;`, decimalen met komma, UTF-8 met BOM, zodat Excel het goed opent).

## Vormgeving

Zakelijk en rustig. Lichte achtergrond met een donkergroen accent (#2f6b4f) voor A. Roemaat, blauw (#2f5f8f) voor 99999 uitbesteed en grijs voor Niet ingepland. Getallen rechts uitgelijnd met tabulaire cijfers en Nederlandse notatie (1.234). Datums als dd-mm-jjjj uu:mm. Ook bruikbaar op een tablet. Maak een donkere modus die de systeeminstelling volgt.

## Technisch

React + TypeScript + Tailwind voor de frontend, Node.js voor het server-onderdeel (de proxy hierboven). Alle fetch-aanroepen van de frontend in één module `api.ts` (naar `/api/europallet`) met de types uit de voorbeelden hierboven. Vraag bij elke filterwijziging het overzicht opnieuw op (met een debounce van 300 ms op het zoekveld). Toon tijdens het laden een skeleton.
