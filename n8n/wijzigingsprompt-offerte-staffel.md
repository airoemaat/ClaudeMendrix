# Wijzigingsprompt offerte-app: staffelprijs naast de MendriX-prijs

Plak onderstaande tekst in Google AI Studio bij de offerte-app (de app die `POST /webhook/offerte-orders` aanroept).

---

Pas de offerte-app aan. De API (`POST /webhook/offerte-orders`, header `X-Api-Key`, ongewijzigd) geeft per order nu extra velden terug. Verander niets aan het ophalen, de sleutel of de bestaande kolommen; voeg alleen het volgende toe.

**Nieuwe velden per order (`orders[]`)**
- `land` (string, bv. "FR") en `postcode` (string, bv. "69007"): land en postcode waarop de staffelprijs is bepaald (normaal het losadres).
- `van.postcode` en `naar.postcode`: postcode van laad- en losadres.
- `staffel` (object):
  - `status`: "ok", "op aanvraag", "geen staffel voor dit land", "postcode niet in staffel", "boven hoogste staffel (13,2 ldm / 23.100 kg)", "geen laadmeter of gewicht" of "Staffeltarieven niet beschikbaar: …".
  - `prijsExclDot` (getal, EUR): staffelprijs exclusief DOT (dieseltoeslag). Alleen bij status "ok".
  - `prijsInclDot` (getal, EUR): staffelprijs inclusief DOT. Alleen bij status "ok".
  - `dotPct` (getal, bv. 39.16).
  - `pcKolom` (string): de postcodekolom uit de staffel (bv. "69", "IV40-51, 55-56", "98 MONACO").
  - `staffelLdm`, `staffelKg` (getallen): de staffelregel die gebruikt is (t/m laadmeter, t/m kilogram).
  - `opBasisVan`: "laadmeter" of "gewicht" (gewicht telt als 1.750 kg per laadmeter).
  - `richting`: "export: losadres" of "import: laadadres, exporttarief als indicatie".
  - `mendrixVracht` (getal): het MendriX-bedrag van de laadmeterregel (excl. diesel).
  - `verschilVracht` (getal): `mendrixVracht − prijsExclDot` (positief = MendriX hoger dan staffel).
  - `verschilBedrag` (getal): MendriX-totaalbedrag − `prijsInclDot`.
- Op het hoogste niveau: `staffelBron` met `bron`, `dotPct`, `kgPerLdm` en `uitleg`.

**Tabel met offerte-orders**
1. Voeg direct na de kolom met de MendriX-prijs deze kolommen toe:
   - **Land** (`land`) en **Postcode** (`postcode`).
   - **Staffelprijs (excl. DOT)**: `staffel.prijsExclDot` als bedrag in euro (nl-NL, 2 decimalen). Bij een andere status dan "ok" de status in grijze, kleine tekst tonen (bijv. "op aanvraag", "geen staffel voor dit land").
   - **Verschil**: `staffel.verschilVracht` in euro; groen als MendriX hoger of gelijk is (≥ 0), rood als MendriX lager is (< 0). Leeg als er geen staffelprijs is.
2. Tooltip of uitklapregel bij de staffelprijs: postcodekolom (`pcKolom`), staffelregel (`staffelLdm` ldm / `staffelKg` kg), `opBasisVan`, `richting` en de prijs incl. DOT (`prijsInclDot`, met `dotPct` %).
3. Toon bij een import-order (richting begint met "import") een klein label "indicatie" naast de staffelprijs.
4. Zet onder de tabel een korte toelichting uit `staffelBron.uitleg` en `staffelBron.bron`.
5. Neem Land, Postcode, Staffelprijs (excl. DOT), Staffelprijs (incl. DOT) en Verschil mee in een eventuele export (CSV/Excel).

Houd alle bestaande functies en opmaak hetzelfde.
