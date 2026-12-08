Voeg aan het Europallet-portaal een tab "E-vouchers" toe voor Konimpex B.V. en Trendeaux B.V. Gebruik dezelfde proxy `POST /api/europallet` (met het secret EUROPALLET_API_KEY); verhoog in het server-onderdeel de limiet voor de JSON-body naar 10 MB, want de upload stuurt een heel CSV-bestand mee.

1. Upload. Bovenaan de tab een uploadvak "E-voucher-export uploaden (CSV)" (slepen of bestand kiezen, alleen .csv). Lees het bestand in de browser als tekst (UTF-8) en stuur:
   `{ "actie": "evoucherUpload", "bestandsnaam": "<naam>", "csv": "<inhoud van het bestand>" }`
   Antwoord: `{ bestand, aantal, gevonden, nietGevonden, nietGevondenRegels: [...], totaalVouchersInPortaal, totaalNietGevonden }`. Toon daarna een melding als "137 vouchers verwerkt: 120 gekoppeld, 17 niet gevonden" en ververs de tab. Fouten (`{ error }`) toon je in rood. Opnieuw hetzelfde bestand uploaden is veilig (vouchers worden op nummer bijgewerkt).

2. Gegevens van de tab: `{ "actie": "evouchers", "van", "tot" }` (dezelfde periode als de rest van het portaal). Antwoord:
   - `aantalVouchers`, `aantalGevonden`, `aantalNietGevonden`
   - `orders`: per order van Konimpex/Trendeaux in de periode `{ orderId, referentie, klant, taakRefs[], laadDatum, losDatum, losAdres, geladen, gelost, afgerond, evoucher: "geclaimd" | "open", vouchers: [{ voucherNr, aantal, datumUitgifte, uitgever, voucherStatus }], voucherAantal, verschilMetGelost }`
   - `nietGevonden`: alle vouchers waarvan de referentie bij geen enkele laad- of losreferentie van Konimpex/Trendeaux te vinden is (niet gefilterd op periode), met de velden `voucherNr, offlineNr, voucherStatus, redenAnnuleren, referentie, datumUitgifte, uitgever, uitgeverStad, uitgeverLand, ladingdrager, aantal, versie, kenteken, aflossingscontract, vervaldatum, inwisseldatum, ontvanger`.

3. Subtab "Orders": tabel Order, Referentie, Laad-/losreferentie (`taakRefs`), Klant, Lossen (datum), Losadres, Gelost, Voucher(s), Aantal voucher, Verschil (`verschilMetGelost`, rood als niet 0), Status. Status is een groen label "E-voucher geclaimd" of een oranje label "E-voucher open". Filterknoppen Alle / Geclaimd / Open met aantallen. Een klik opent het bestaande orderdetail.

4. Subtab "Niet gevonden": tabel met precies de kolommen C t/m S van de export, met de oorspronkelijke kolomnamen: e-Voucher nummer, Offline e-Voucher nr., Status, Reden annuleren, Referentie, Datum van uitgifte, Naam uitgevende instelling, Uitgevende stad, Land van uitgifte, Ladingdrager, Aantal ladingdragers, Versie, Kentekenplaat, Aflossingscontract, Vervaldatum, Inwisseldatum, Naam van de ontvanger. Datums als dd-mm-jjjj. Met de knop "Exporteren naar CSV" (zelfde opmaak als de andere exports).

5. Badges: op de tab "E-vouchers" een oranje badge met `totaal.evoucherNietGevonden` uit `overzicht`; in de subtab "Niet gevonden" hetzelfde aantal.

6. Elders: bij `transacties` heeft elke regel nu `taakRef`, `evoucher` ("geclaimd", "open" of null) en `evoucherNrs`. Toon in de transactietabel en het orderdetail bij orders van Konimpex en Trendeaux het label "E-voucher geclaimd" (groen) of "E-voucher open" (oranje), en toon de laad-/losreferentie (`taakRef`) als kolom "Laad-/losref.". `overzicht` heeft `totaal.evoucherGeclaimd`, `totaal.evoucherOpen`, `totaal.evoucherNietGevonden`; in de klanttabel hebben Konimpex en Trendeaux `evoucherGeclaimd` en `evoucherOpen`, toon die als klein label naast de klantnaam ("12 open").

Verander verder niets aan de bestaande tabs.
