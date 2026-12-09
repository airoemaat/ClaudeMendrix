// ---- Staffeltarief (verkooptarieven export 2026): land -> postcodekolom -> staffel op laadmeter en gewicht.
const LANDALIAS = { UK: 'GB', MC: 'FR', AD: 'ES', GI: 'ES' };
const SPECIAAL = { MC: 'MONACO', AD: 'ANDORRA', GI: 'GIBRALTAR' };
// Lengte van numerieke postcodes, om weggevallen voorloopnullen terug te zetten (8940 -> 08940).
const PCLEN = { FR: 5, IT: 5, ES: 5, FI: 5, SE: 5, EE: 5, LT: 5, PL: 5, SK: 5, RO: 6, PT: 7, DK: 4, NO: 4, AT: 4, CH: 4, HU: 4, BG: 4, LV: 4 };
function landCode(c) { const x = String(c || '').toUpperCase().trim(); return LANDALIAS[x] || x; }
// Kolom zoeken: speciale gebieden, Britse district-reeksen ("IV40-51, 55-56"), anders langste prefix (4..1 tekens).
function zoekKolom(T, landOrig, postcode) {
  const kol = T.kolommen;
  const sp = SPECIAAL[String(landOrig || '').toUpperCase()];
  if (sp) { const i = kol.findIndex(k => k.toUpperCase().includes(sp)); if (i >= 0) return i; }
  const pc = String(postcode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!pc) return -1;
  if (T.land === 'GB') {
    const m = pc.match(/^([A-Z]{1,2})(\d{1,2})/);
    if (!m) return -1;
    const [, gebied, districtTxt] = m; const district = Number(districtTxt);
    // Britse postcode: binnenste deel is altijd cijfer + 2 letters; district = cijfers vóór dat binnenste deel.
    const zonderBinnen = pc.length > 4 ? pc.slice(0, -3) : pc;
    const d2 = Number((zonderBinnen.match(/^[A-Z]{1,2}(\d{1,2})/) || [])[1] ?? district);
    for (let i = 0; i < kol.length; i++) {
      const k = kol[i].toUpperCase(); const mk = k.match(/^([A-Z]{1,2})(\d.*)$/);
      if (!mk || mk[1] !== gebied) continue;
      for (const deel of mk[2].split(',')) { const [a, b] = deel.trim().split('-').map(Number); if (d2 >= a && d2 <= (b ?? a)) return i; }
    }
    return kol.findIndex(k => k.toUpperCase() === gebied);
  }
  // Numerieke landen: landprefix (LV-1010, SE-123 45) weg, alleen cijfers.
  let cijfers = pc.replace(/^[A-Z]+/, '').replace(/\D/g, '');
  const len = PCLEN[T.land]; if (len && cijfers.length < len && T.land !== 'PT') cijfers = cijfers.padStart(len, '0');
  const sleutels = kol.map(k => (k.match(/^\d+/) || [k.toUpperCase()])[0]);
  for (let n = Math.min(4, cijfers.length); n >= 1; n--) { const i = sleutels.indexOf(cijfers.slice(0, n)); if (i >= 0) return i; }
  return -1;
}
function staffelTarief(TAR, adres, ldm, kg) {
  const lo = String(adres.land || '').toUpperCase(); const land = landCode(lo);
  const T = TAR[land];
  const basis = { land: lo, postcode: adres.postcode || '' };
  if (!T) return { ...basis, status: 'geen staffel voor dit land' };
  const i = zoekKolom(T, lo, adres.postcode);
  if (i < 0) return { ...basis, status: 'postcode niet in staffel' };
  const l = Number(ldm) > 0 ? Number(ldm) : 0, g = Number(kg) > 0 ? Number(kg) : 0;
  if (!l && !g) return { ...basis, pcKolom: T.kolommen[i], status: 'geen laadmeter of gewicht' };
  const st = T.staffels.find(s => s.ldm >= l - 1e-9 && s.kg >= g);
  if (!st) return { ...basis, pcKolom: T.kolommen[i], status: 'boven hoogste staffel (13,2 ldm / 23.100 kg)' };
  const prijs = st.p[i];
  const uit = { ...basis, pcKolom: T.kolommen[i], staffelLdm: st.ldm, staffelKg: st.kg, opBasisVan: (g / T.kgPerLdm > l + 1e-9) ? 'gewicht' : 'laadmeter' };
  if (prijs == null) return { ...uit, status: 'op aanvraag' };
  return { ...uit, status: 'ok', prijsExclDot: prijs, prijsInclDot: Math.round(prijs * (1 + T.dotPct / 100) * 100) / 100, dotPct: T.dotPct };
}
// ---- einde staffeltarief
