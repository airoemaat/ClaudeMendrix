# ClaudeMendrix: bestanden uit MendriX-orderdossiers halen

Vul een **ordernummer** in en download alle bestanden uit het orderdossier via de
[MendriX REST API](https://developers.mendrix.nl/rest-api/reference/).

Gebruikte endpoints (MendriX REST API):

```
POST {base}/account/login-api-token        body {"token": "<API-token>"}  -> data.items[0].access
GET  {base}/dossier/dossiers/orders/{id}/zipped   Authorization: Bearer <access>
```

Stap 1 wisselt het API-token uit de TMS in voor een kortlevend access-JWT; stap 2
geeft het hele orderdossier terug als zip. `{id}` is het order-id.

| Variant | Wat je krijgt |
|---|---|
| n8n-workflow **"MendriX - Bestanden uit orderdossier (formulier)"** | Formulier waarin je een ordernummer invult; je krijgt de zip direct als download. Export: `n8n/mendrix-order-bestanden.json` |
| `mendrix_files.py` | Python-script zonder dependencies: CLI en een klein webformulier. Slaat de zip op en pakt hem uit |

## Status

- Werkend getest op 2 oktober 2026 met order 1402685 (zip van 113 kB) vanuit n8n Cloud
  tegen `http://test.roemaat.nl:38000/api`. Het uitgaande IP van n8n Cloud
  (20.218.174.14) staat op de whitelist.
- **Zoeken op orderreferentie** zit er nog niet in; daarvoor is het order-zoekendpoint
  uit de API-referentie nodig.
- Poort 38000 is onversleuteld (http): het API-token en het access-JWT gaan leesbaar
  over internet. Gebruik bij voorkeur https.

## Konimpex: dossiers op Ship ID

n8n-workflow **"MendriX - Konimpex dossiers op Ship ID (formulier)"**
(bron: `n8n/konimpex-shipid.workflow.ts`, n8n Workflow SDK):

1. Formulier: Ship ID (staat bij laden/lossen in "Uw kenmerk") en optioneel een startdatum
   (standaard 60 dagen terug; einddatum 30 dagen vooruit).
2. SOAP Custom Link: order-IDs van Konimpex B.V. binnen de periode
   (`RequestOrdersNormalIds`, `ClientNo=736`, `IgnShowAlways=True`), daarna de volledige
   orders per 50 (`RequestOrdersNormal`, `Nested=True`). Let op: `ClientNo` is de interne
   klant-sleutel (736), niet het relatienummer (56190). Booleans zijn `True`/`False`.
3. Orders waarvan een taak `ReferenceYour` gelijk aan het Ship ID heeft, worden geselecteerd.
4. REST: per order `GET /dossier/dossiers/orders/{id}` (bestandslijst); alleen bestanden
   waarvan de naam met `CMR` begint (ook in submappen) worden opgehaald via
   `GET /dossier/dossiers/orders/{id}/contents/{pad}`.
5. Alle losse CMR's samen in `Konimpex_CMR_ShipID_<id>.zip`, als `<order-id>_<bestandsnaam>`.

De workflow in n8n heet nu **"MendriX - Konimpex CMR's op Ship ID (formulier)"**.
`n8n/konimpex-shipid.workflow.ts` bevat nog de eerdere variant (hele dossiers); de CMR-stappen
zijn daarna in n8n toegevoegd.

Vul in de node **Configuratie** het API-token en de SOAP-gebruikersnaam/-wachtwoord in.

Getest op 5 oktober 2026: Ship ID 2026704 → order 1397193, Ship ID 2026731 → order 1397199,
Ship ID 123456 → 3 orders, 3 CMR's in één zip (335 kB).
Een te ruime periode laat n8n Cloud vastlopen op geheugen (elke order is ~50 kB XML).

## Konimpex CMR-API voor een eigen app

n8n-workflow **"MendriX - Konimpex CMR's op Ship ID (API voor app)"**
(bron: `n8n/konimpex-cmr-api.workflow.ts`). Zelfde stappen als hierboven, maar met een
webhook in plaats van een formulier:

```
POST https://roemaat.app.n8n.cloud/webhook/konimpex-cmr
Header: X-Api-Key: <sleutel uit n8n-credential "Konimpex CMR app - API-sleutel">
Body:   {"shipId": "123456", "vanaf": "2026-08-01"}   (vanaf is optioneel)
```

| Status | Inhoud |
|---|---|
| 200 | `application/zip` met de CMR's; headers `Content-Disposition`, `X-Cmr-Count`, `X-Cmr-Orders` |
| 400 | `{"error": "Vul een Ship ID in."}` |
| 404 | `{"error": "..."}`: geen orders of geen CMR gevonden |
| 502 | `{"error": "..."}`: fout bij MendriX |

## n8n

1. Open de workflow in n8n, of importeer `n8n/mendrix-order-bestanden.json`.
2. Vul in de node **Configuratie** het MendriX API-token in bij `apiToken`.
3. Zet de workflow actief en open de productie-URL van het formulier
   (pad `mendrix-dossier`).

## Python-script

Vereist Python 3.8+.

```bash
cp .env.example .env      # en vul MENDRIX_TOKEN in
python mendrix_files.py get --order 1402685
python mendrix_files.py serve                 # webformulier op http://localhost:8080
python mendrix_files.py discover              # order/document-endpoints uit de OpenAPI-spec
```

De zip komt in `downloads/dossier_order_<nr>.zip`, de uitgepakte bestanden in
`downloads/<nr>/`. Gebruikt de testomgeving een self-signed certificaat? Zet dan
`MENDRIX_VERIFY_TLS=false`.

## Beveiliging

- Zet tokens nooit in code of in git. `.env` staat in `.gitignore`; in n8n staat het
  token in een credential.
- Let op: in de bestaande n8n-workflows "Download Dossier Zipped" en "Order Intake"
  staan gebruikersnaam en wachtwoord als platte tekst in een Set-node. Verplaats die
  naar een credential.

## Europallet-portaal (intern, semi-realtime)

Intern portaal voor de europallet-emballage van alle klanten. Frontend wordt gebouwd in
Google AI Studio met de prompt in `n8n/europallet-portaal-ai-studio-prompt.md`.

| Onderdeel | Wat het doet |
|---|---|
| **Firestore** (Firebase-project `europalletportaal`, database `(default)`, europe-west4) | Hoofdopslag. Collecties `transacties/{transId}` (één document per emballagetransactie), `cacheWeken/{jjjj-Www}_{n}` (compacte weekcache die de API leest, max. 2500 regels per document), `evouchers/{voucherNr}`, `cacheEvouchers/alle_{n}` en `meta/sync` (laatste run). Alles staat onder een geheim pad `p/{geheim}/…`; de beveiligingsregels weigeren elk ander pad. Het geheim staat alleen in n8n-datatabel **"Firestore-instellingen (geheim)"** (rij `naam = firestore`) en wordt door de node "Firestore-geheim" gelezen; het staat niet in de repo. Gratis Spark-tarief (geen facturering): 50k leesacties/20k schrijfacties per dag. |
| n8n-datatabel **"Europallet emballage (MendriX LIVE)"** | Reserve: wordt nog steeds bijgewerkt, maar het portaal leest Firestore. Eén regel per emballagetransactie (laad- of lostaak) met klant, uitvoerder, in/uit en status. Sleutel: `transId`. |
| n8n-workflow **"MendriX LIVE - Europallet-emballage synchroniseren (elke 12 uur)"** (bron: `n8n/europallet-sync.workflow.ts`) | Elke dag om 00:00 en 12:00 (Europe/Amsterdam) de orders met een taak van gisteren t/m morgen; via het formulier "Handmatig inlezen" een eigen periode van maximaal 8 dagen. Alleen lezen in MendriX (SOAP `Request…`-commando's). |
| n8n-workflow **"Europallet portaal - API voor app (MendriX LIVE)"** (bron: `n8n/europallet-portaal-api.workflow.ts`) | `POST /webhook/europallet-portaal` met `X-Api-Key`. Acties `overzicht`, `transacties`, `afwijkingen` (per order en per rit: geladen pallets op laadtaken ≠ geloste pallets op lostaken; ritnummer = `TaskRideInfo/RideId` per taak, kolom `ritId`; uit de datatabel) en `cmr` (nieuwste CMR-pdf uit het MendriX-orderdossier via de REST API; token in de repo als `VUL_IN_MENDRIX_API_TOKEN`). Acties `evoucherUpload` en `evouchers`: e-voucher-export (CSV) van Konimpex B.V. (klant 736) en Trendeaux B.V. (klant 3475) opslaan in Firestore (en als reserve in datatabel **"E-vouchers Konimpex/Trendeaux"**) en de referentie (kolom G) koppelen aan de laad- of losreferentie van hun orders (MendriX `ReferenceYour` per taak, kolom `taakRef`); status per order "geclaimd" of "open", plus de lijst met niet-gevonden vouchers. App-wijziging: `n8n/wijzigingsprompt-evouchers.md`. De sleutel wordt in de node "Verzoek controleren" gecontroleerd (in de repo: `VUL_IN_API_SLEUTEL`); verkeerde of ontbrekende sleutel geeft 401. Leest alleen Firestore (een handvol cachedocumenten per verzoek), dus geen belasting op MendriX per bezoeker. |

Werkwijze van de synchronisatie (licht voor MendriX):

1. `RequestOrdersNormalIds` voor de periode (alleen ID's).
2. `RequestPackagingTransactions` met `Filter Type="TEoFilterPackagingTransactions"` en
   `OrderIdsAsCsv` (per 250 orders); orders zonder Europallet of Euro VUURWERK vallen af.
3. Alleen voor de overgebleven orders `RequestOrdersNormal` met `Nested=False` (klant, taken,
   voertuig, uitvoerder), daarna `RequestEmployees` en `RequestClients` voor de namen.
4. Node "Opslaan in Firestore": alleen nieuwe of gewijzigde transacties schrijven, verwijderde transacties weghalen en de weekcache van gewijzigde weken herschrijven. Daarna (reserve) upsert in de datatabel op `transId`.

Indeling "uitgevoerd door" per taak: voertuig 99999 (intern Id 133) = *99999 uitbesteed* (naam =
gekozen vervoerder); uitvoerder met kenmerk eigenrijder = *eigen uitbesteder*; geen uitvoerder of
een dummy-uitvoerder ("--…", "- Rit …") = *niet ingepland*; overige = *eigen chauffeur*.

MendriX maakt bij een gewijzigde order (bijvoorbeeld een ander aantal pallets) nieuwe
emballagetransacties aan en verwijdert de oude. Elke run verwijdert daarom uit Firestore (en uit de
reserve-datatabel) de regels van gelezen orders die MendriX niet meer teruggeeft.

Eenmalige overzetting van datatabel naar Firestore: workflow "Europallet - eenmalig overzetten naar
Firestore" (8 december 2026: 9.944 transacties, 137 e-vouchers).

De periode in het portaal is de geplande datum van de taak. Actie `transacties` stuurt van elke
order ook de laad- of lostaak buiten de periode of het filter mee (`inSelectie: false`). In `n8n/europallet-sync.workflow.ts`
staan de SOAP-gegevens als `VUL_IN_…`; in n8n staan ze (net als in de andere LIVE-workflows)
nog in de Code-nodes en horen ze naar een credential.

## Offerte-app: staffelprijs naast de MendriX-prijs

n8n-workflow **"MendriX LIVE - Offerte-orders (API voor app)"** (`POST /webhook/offerte-orders`, alleen lezen in MendriX) geeft per offerte-order nu ook `land`, `postcode` (van het losadres; bij import het laadadres) en een object `staffel` met de verkoopstaffelprijs uit *Verkooptarieven export 2026 per postcode (9-12-2026)*.

- Staffels staan in Firestore (`europalletportaal`, collectie `tarieven/{land}` en `tarieven/_meta`, onder hetzelfde geheime pad als het europallet-portaal). 19 landen; Benelux en Duitsland vallen erbuiten.
- Opzoeken (`n8n/offerte-staffeltarief.js`, ook in de node "Staffelprijs bepalen"): land → postcodekolom (langste prefix van 4 tot 1 tekens, voorloopnullen hersteld; Britse district-reeksen zoals "IV40-51, 55-56"; Monaco, Andorra en Gibraltar) → eerste staffelregel met t/m laadmeter ≥ LDM en t/m kilogram ≥ gewicht (1.750 kg per laadmeter). Leeg = op aanvraag.
- `prijsExclDot` is de staffelprijs, `prijsInclDot` = × (1 + DOT 39,16 %). `verschilVracht` = MendriX-laadmeterregel − staffelprijs excl. DOT.
- App-wijziging: `n8n/wijzigingsprompt-offerte-staffel.md`.
