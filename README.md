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

## Tamigo: planning, geklokte uren en medewerkers

`tamigo.py` haalt gegevens uit de [Tamigo API](https://api.tamigo.com) (gebaseerd op de
Postman-collectie). Alleen Python-standaardbibliotheek. Zet `TAMIGO_APP_NAME` en
`TAMIGO_APP_KEY` in `.env` (zie `.env.example`); het script logt zelf in via
`POST /login/application` en stuurt het `SessionToken` mee als header `x-tamigo-token`.

```
python tamigo.py departments --csv -o afdelingen.csv
python tamigo.py employees -o medewerkers.json
python tamigo.py employee-details --include-deleted --csv -o medewerkerdetails.csv
python tamigo.py shifts --from 2026-11-23 --to 2026-11-30 --csv -o planning.csv
python tamigo.py shifts --from 2026-11-23 --to 2026-11-30 --department e2175d06-6a13-48f4-b51a-95aa85756609
python tamigo.py attendance --from 2026-10-01 --to 2026-11-01 --csv -o geklokte_uren.csv
python tamigo.py login-overview --from 2026-11-01
python tamigo.py leave --from 2026-11-01 --to 2026-11-30 --department "Administratie" --csv -o verlof.csv
python tamigo.py raw "/departments/application/?includeParents=includeParentDepartments"
```

- Datums als `2026-11-25` of `25-11-2026`; het script zet ze om naar het formaat dat elk
  endpoint wil. De einddatum is **exclusief** (`--from 2026-10-01 --to 2026-10-01` geeft niets).
- `/Date(…)/`-waarden worden ISO-tijden; CSV is puntkomma-gescheiden met decimale komma (Excel NL).
- `shifts` gebruikt standaard `/v2/shifts/` (met namen van medewerker, afdeling, activiteit);
  `--v1` voor het oude endpoint.
- Tamigo wil een `/` vóór de querystring (anders 307 + HTML); het script voegt die toe.

Getest op 27 november 2026 met het applicatie-account `PowerBI` (claims: Absence,
AbsenceBalance, Attendance, Shifts, Kpi, HrData, Departments, Payroll):

| Commando | Endpoint | Resultaat |
|---|---|---|
| `departments` | `GET /departments/application/` | werkt |
| `employees` | `GET /employees/` | werkt |
| `employee-details` | `GET /v2/employees/getemployeedetails/` | werkt (102 medewerkers, 1 pagina) |
| `shifts` | `GET /v2/shifts/` en `/shifts/` | werkt |
| `attendance` | `GET /attendance/CheckInOutOverview/` | werkt |
| `login-overview` | `GET /employees/LoginOverview/` | werkt |
| `actual-shifts` | `GET /actualshifts/past/{dd-mm-jjjj}/` | 401 met applicatielogin |
| `leave` | `GET /LeaveRequests/All/?startdate=&enddate=` | werkt; afdelingsfilter (ID, key of naam) doet het script |
| `activities` | `GET /ShiftActivities/` | 403: rol ontbreekt voor dit account |

`leave`: ook afwezigheden die vóór de periode begonnen of erna doorlopen komen mee; `Sum` zijn
de uren van de héle afwezigheid. `LeaveEndDate` is exclusief (26-11 t/m 28-11 = 26 en 27 november).

## Tamigo: verlofplanning per afdeling (n8n, elke 24 uur)

n8n-workflow **"Tamigo - Verlofplanning per afdeling (elke 24 uur)"** (id `sSmEUXwAz8dSu9vt`):

1. **Elke dag 05:00**: inloggen bij Tamigo, dan afdelingen, alle actieve medewerkers
   (`GET /employees/`) en verlof van de vorige maand t/m 3 maanden vooruit
   (`GET /LeaveRequests/All/`). De Code node *Diensten ophalen* haalt het rooster
   (`GET /v2/shifts/`) per maand op (Tamigo weigert meer dan ~2 maanden per aanvraag) en maakt
   er per medewerker per werkdag de dienst-tijden of "roostervrij" van. *Gegevens opslaan*
   bewaart alles in de workflow-static-data.
2. **`GET /webhook/verlofplanning?token=…`** toont het weekoverzicht: per afdeling alle
   medewerkers, ook zonder verlof, met per werkdag verlof/ziekte, de geplande diensttijden,
   "roostervrij" of **niet ingepland** (geen dienst en geen verlof), plus een filter
   "Alleen niet ingeplanden". Zijn de gegevens ouder dan
   26 uur (of nog leeg), of roep je de pagina aan met `?verversen=1`, dan haalt de workflow
   eerst opnieuw op.

Live sinds 27 november 2026. Geen losse n8n-credentials: de Tamigo-login (Name/Key) staat in de
body van *Tamigo inloggen*, en beide webhooks controleren een token (`?token=…`,
`Authorization: Bearer …` of `x-api-key`); bij een fout token antwoorden ze 401. De token staat
niet in deze repo. Let op: de HTML-pagina weigert bots (dus ook `curl` zonder browser-User-Agent).

`n8n/tamigo-verlofplanning.workflow.ts` is de eerste versie; daarna zijn in n8n de token-controle,
het JSON-endpoint en de tijdzone Europe/Amsterdam toegevoegd. Op 4 december 2026 kwam
*Diensten ophalen* (rooster) erbij.

Bronbestanden: `n8n/tamigo-verlofplanning.html` (pagina), `n8n/tamigo-diensten-ophalen.js` en
`n8n/tamigo-verlof-opslaan.js` (Code nodes), `n8n/build_tamigo_verlof.py` bouwt daaruit `n8n/tamigo-verlofplanning.workflow.ts`.

**JSON voor apps**: `GET /webhook/verlofplanning/data` (token als `Authorization: Bearer`, CORS `*`; ververst ook zelf als de data ouder dan 26 uur is) geeft de bewaarde
gegevens als JSON (`deps`, `employees`, `rows`, `updated`, en het rooster: `planFrom`, `planTo`,
`plan[EmployeeId][jjjj-mm-dd]` = `"08:15-17:00"` of `"rv"`; een werkdag zonder waarde binnen
`planFrom`–`planTo` en zonder verlof is niet ingepland). De prompt voor een Google AI Studio-app
die dit visueel toont staat in `docs/google-ai-studio-prompt.md`.
