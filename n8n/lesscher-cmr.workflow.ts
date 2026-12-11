import { workflow, node, trigger, ifElse, sticky, expr } from '@n8n/workflow-sdk';

// POD - Lesscher CMR's naar MendriX-dossier
// Map "Lesscher" in pod@roemaat.nl: per mail 1 factuur van Transportbedrijf Lesscher + losse CMR's.
// Factuur: bij de eerste regel "lesscher <nr>" = orderkenmerk in MendriX (klant Lesli). Per factuurregel
// Dossiernr + loslocatie; de CMR-bestandsnaam bevat hetzelfde Dossiernr (CMR_367238_87930-78.pdf = 87930/78).
// Order = MendriX-order met kenmerk <nr> waarvan de losplaats overeenkomt met "Naar" op de factuurregel.

const outlook = { microsoftOutlookOAuth2Api: { id: '6Gbc6Q1sv6RN84OR', name: 'Microsoft Outlook account Syl' } };
const LOG_TABLE = { __rl: true, mode: 'id', value: '6NdglW6CZpnIGIFa', cachedResultName: 'Lesscher CMR log (live)' };

const handmatig = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Handmatig starten', position: [0, 200] } });

const schema = trigger({
  type: 'n8n-nodes-base.scheduleTrigger', version: 1.2,
  config: { name: '07-10-13-16-20 uur', position: [0, 0], parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 7,10,13,16,20 * * *' }] } } }
});

const configuratie = node({
  type: 'n8n-nodes-base.set', version: 3.4,
  config: {
    name: 'Configuratie', position: [220, 100],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'modus', name: 'modus', value: 'proef', type: 'string' },
        { id: 'mailbox', name: 'mailbox', value: 'pod@roemaat.nl', type: 'string' },
        { id: 'map', name: 'mapId', value: 'AAMkADczMTA5ZGU0LWJlNGUtNDk5MC1hNmFkLWE3YzBhZDNiODNiNgAuAAAAAAA9F9Vmetq8Tp2eZlEvQA1fAQBH-Fmk9fSOS7ivQccbASoiAAjUx1uYAAA=', type: 'string' },
        { id: 'max', name: 'maxMails', value: 5, type: 'number' },
        { id: 'rest', name: 'restBaseUrl', value: 'http://connection.roemaat.nl:38000/api', type: 'string' },
        { id: 'tok', name: 'apiToken', value: 'VUL-IN', type: 'string' },
        { id: 'soap', name: 'soapUrl', value: 'http://connection.roemaat.nl:5564/soap/ICustomLinkSoap', type: 'string' },
        { id: 'su', name: 'soapUser', value: 'VUL-IN', type: 'string' },
        { id: 'sp', name: 'soapPwd', value: 'VUL-IN', type: 'string' },
        { id: 'cl', name: 'clientNo', value: '108,110', type: 'string' },
        { id: 'pb', name: 'periodBegin', value: "={{ $now.minus(2, 'months').startOf('day').toFormat(\"yyyy-MM-dd'T'HH:mm:ss\") }}", type: 'string' },
        { id: 'pe', name: 'periodEnd', value: "={{ $now.plus(1, 'year').endOf('day').toFormat(\"yyyy-MM-dd'T'HH:mm:ss\") }}", type: 'string' },
        { id: 'naar', name: 'mailNaar', value: 'pod@roemaat.nl', type: 'string' },
        { id: 'verwerkt', name: 'mapVerwerktId', value: 'AAMkADczMTA5ZGU0LWJlNGUtNDk5MC1hNmFkLWE3YzBhZDNiODNiNgAuAAAAAAA9F9Vmetq8Tp2eZlEvQA1fAQBH-Fmk9fSOS7ivQccbASoiAANHoFH8AAA=', type: 'string' },
        { id: 'run', name: 'runId', value: '={{ $execution.id }}', type: 'string' }
      ] }
    }
  }
});

const inloggen = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Inloggen MendriX', position: [440, 0],
    parameters: { method: 'POST', url: '={{ $json.restBaseUrl }}/account/login-api-token', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ token: $json.apiToken }) }}', options: { timeout: 30000 } }
  }
});

const eerder = node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: {
    name: 'Eerder geüpload', position: [660, 0], alwaysOutputData: true,
    parameters: { operation: 'get', dataTableId: LOG_TABLE, matchType: 'allConditions', filters: { conditions: [{ keyName: 'status', keyValue: 'in dossier gezet' }] }, returnAll: true }
  }
});

const mailsOphalen = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Mails uit Lesscher', position: [880, 0], credentials: outlook, executeOnce: true,
    parameters: {
      method: 'GET',
      url: "=https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/mailFolders/{{ encodeURIComponent($('Configuratie').first().json.mapId) }}/messages",
      authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftOutlookOAuth2Api',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: '$top', value: '50' },
        { name: '$select', value: 'id,subject,from,receivedDateTime,hasAttachments,categories' },
        { name: '$orderby', value: 'receivedDateTime asc' }
      ] },
      options: { timeout: 60000 }
    }
  }
});

const nieuweMails = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Nieuwe mails', position: [1100, 0],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Mails uit map 'Lesscher' van pod@roemaat.nl met bijlagen en nog zonder label succesvol/twijfel/error.
const cfg = $('Configuratie').first().json;
const klaar = ['succesvol', 'twijfel', 'error'];
const mails = ($input.first().json.value || [])
  .filter(m => m.hasAttachments)
  .filter(m => !(m.categories || []).some(c => klaar.includes(String(c).toLowerCase())))
  .slice(0, Number(cfg.maxMails) || 5);
return mails.map(m => ({ json: {
  mailId: m.id,
  onderwerp: m.subject || '',
  afzender: (m.from && m.from.emailAddress && m.from.emailAddress.address) || '',
  ontvangen: m.receivedDateTime || ''
} }));
` }
  }
});

const bijlagen = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Bijlagen ophalen', position: [1320, 0], credentials: outlook,
    parameters: {
      method: 'GET',
      url: "=https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/messages/{{ encodeURIComponent($json.mailId) }}/attachments",
      authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftOutlookOAuth2Api',
      options: { timeout: 120000, batching: { batch: { batchSize: 1, batchInterval: 1500 } } }
    }
  }
});

const klaarzetten = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: "Factuur en CMR's klaarzetten", position: [1540, 0],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Per mail: de factuur-PDF als binary 'factuur', elke andere PDF als CMR (cmr_0, cmr_1, ...).
// Het Lesscher-dossiernummer staat in de CMR-bestandsnaam: CMR_367238_87930-78.pdf -> 87930/78.
const mails = $('Nieuwe mails').all();
const out = [];
const items = $input.all();
for (let i = 0; i < items.length; i++) {
  const mail = mails[i].json;
  const pdfs = (items[i].json.value || []).filter(a =>
    String(a['@odata.type'] || '').includes('fileAttachment') && !a.isInline && a.contentBytes &&
    (/\\.pdf$/i.test(a.name || '') || String(a.contentType || '').toLowerCase().includes('pdf')));
  const isCmr = a => /^cmr/i.test(a.name || '');
  const factuur = pdfs.find(a => !isCmr(a) && /factuur|invoice|rechnung/i.test(a.name || '')) || pdfs.find(a => !isCmr(a));
  const binary = {};
  const cmrs = [];
  if (factuur) binary.factuur = await this.helpers.prepareBinaryData(Buffer.from(factuur.contentBytes, 'base64'), factuur.name || 'factuur.pdf', 'application/pdf');
  for (const a of pdfs) {
    if (a === factuur) continue;
    const sleutel = 'cmr_' + cmrs.length;
    const naam = a.name || (sleutel + '.pdf');
    binary[sleutel] = await this.helpers.prepareBinaryData(Buffer.from(a.contentBytes, 'base64'), naam, 'application/pdf');
    const m = naam.match(/(\\d{3,})[-_](\\d{1,5})\\.pdf$/i);
    cmrs.push({ sleutel, bestandsnaam: naam, dossiernr: m ? m[1] + '/' + m[2] : '' });
  }
  out.push({
    json: Object.assign({}, mail, { heeftFactuur: !!factuur, factuurNaam: factuur ? factuur.name : '', cmrs }),
    binary,
    pairedItem: { item: i }
  });
}
return out;
` }
  }
});

const heeftFactuur = ifElse({
  version: 2.2,
  config: {
    name: 'Heeft factuur?', position: [1760, 0],
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 1 }, conditions: [{ leftValue: '={{ $json.heeftFactuur }}', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } }
  }
});

const claude = node({
  type: '@n8n/n8n-nodes-langchain.anthropic', version: 1,
  config: {
    name: 'Claude: factuur lezen', position: [1980, -100], credentials: { anthropicApi: { id: 'SZyI8HBRr0RhlcK9', name: 'Anthropic account' } },
    onError: 'continueRegularOutput',
    parameters: {
      resource: 'document',
      modelId: { __rl: true, mode: 'id', value: 'claude-sonnet-5-5' },
      text: `=Dit is een factuur van Transportbedrijf Lesscher b.v. aan A. Roemaat Transport B.V. Lesscher rijdt zendingen (meestal van Lesli in Freren) naar filialen (meestal Action).

OPDRACHT
Lees de factuur en geef:
- factuurnummer
- lesscherNr: bij de eerste factuurregel staat een referentie zoals "referentie: ritnummer 253945 / lesscher 5580". Het nummer direct NA het woord "lesscher" is het Lesscher-nummer (in dit voorbeeld 5580). NIET het ritnummer.
- per factuurregel (elke regel met een Dossiernr, bijv. "87930/7"): datum, dossiernr, omschrijving, "Van :" (postcode, plaats, naam) en "Naar :" (postcode, plaats, naam). Voorbeeld: "Naar : 46446 Emmerich am Rhein, Action" -> naarPostcode "46446", naarPlaats "Emmerich am Rhein", naarNaam "Action". Staat er bij een regel een eigen referentie, zet die in referentie.
Regels zonder Dossiernr (zoals Dieseltoeslag) laat je weg. Lees cijfers zorgvuldig.

ANTWOORD: alleen geldige JSON, zonder uitleg, in exact dit formaat:
{"factuurnummer":"2606723","lesscherNr":"5580","regels":[{"datum":"8-12-2026","dossiernr":"87930/7","omschrijving":"2 Rolco","vanPostcode":"49832","vanPlaats":"Freren","vanNaam":"Lesli","naarPostcode":"48683","naarPlaats":"Ahaus","naarNaam":"Action","referentie":"ritnummer 253945 / lesscher 5580"}]}
Gebruik null als iets ontbreekt.`,
      inputType: 'binary',
      binaryPropertyName: 'factuur',
      options: { maxTokens: 4096 }
    }
  }
});

const koppelen = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: "MendriX-orders zoeken en CMR's koppelen", position: [2200, -100],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Per mail: MendriX-orders met orderkenmerk = Lesscher-nummer zoeken (klanten uit Configuratie.clientNo),
// en elke CMR via zijn Dossiernr -> factuurregel -> loslocatie ("Naar") aan precies één order koppelen. Alleen lezen.
const c = $('Configuratie').first().json;
const live = String(c.modus).toLowerCase() === 'live';
const bronItems = $('Heeft factuur?').all(0);
const nu = new Date().toISOString();
const s = v => v == null ? '' : String(v);
const esc = v => s(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = x => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const call = async inner => {
  const env = '<?xml version="1.0" encoding="utf-8"?><SOAP-ENV:Envelope xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" SOAP-ENV:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><SOAP-ENV:Header><h:TAuthenticationHeader xmlns:h="urn:UCoSoapDispatcherBase"><UserName>' + esc(c.soapUser) + '</UserName><Password>' + esc(c.soapPwd) + '</Password></h:TAuthenticationHeader></SOAP-ENV:Header><SOAP-ENV:Body><m:ExecuteRequest xmlns:m="urn:UCoSoapDispatcherCustomLink-ICustomLinkSoap"><ARequest xsi:type="xsd:string">' + esc('<?xml version="1.0" encoding="windows-1252"?>' + inner) + '</ARequest></m:ExecuteRequest></SOAP-ENV:Body></SOAP-ENV:Envelope>';
  const raw = s(await this.helpers.httpRequest({ method: 'POST', url: c.soapUrl, body: env, timeout: 60000, headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '"urn:UCoSoapDispatcherCustomLink-ICustomLinkSoap#ExecuteRequest"' } }));
  const ret = raw.match(/<return[^>]*>([\\s\\S]*?)<\\/return>/);
  if (!ret) throw new Error('MendriX SOAP gaf geen geldig antwoord: ' + raw.slice(0, 200));
  const payload = unesc(ret[1]);
  if (payload.includes('TEoCustomLinkException')) throw new Error('MendriX: ' + unesc((payload.match(/<ExceptionMessage>([\\s\\S]*?)<\\/ExceptionMessage>/) || [])[1] || payload.slice(0, 200)));
  return payload;
};
const veld = (x, n) => unesc((x.match(new RegExp('<' + n + '>([^<]*)</' + n + '>')) || [])[1] || '');
const pauze = ms => typeof setTimeout === 'function' ? new Promise(r => setTimeout(r, ms)) : Promise.resolve();
const klanten = s(c.clientNo).split(/[,; ]+/).filter(Boolean);

// Orders met het Lesscher-nummer als orderkenmerk. Voorkeur: kenmerk is precies het nummer (of "lesscher <nr>");
// anders het nummer als los getal in het kenmerk. Voorlopige orders (markering P) vallen af als er echte zijn.
const zoekOrders = async nr => {
  const alle = [];
  for (const klant of klanten) {
    const p = await call('<EoCustomLinkRequestOrdersNormalIds Type="TEoCustomLinkRequestOrdersNormalIds"><Nested>False</Nested><Filter Type="TEoFilterOrdersNormal">' +
      '<PeriodBegin>' + esc(c.periodBegin) + '</PeriodBegin><PeriodEnd>' + esc(c.periodEnd) + '</PeriodEnd>' +
      '<ClientNo>' + esc(klant) + '</ClientNo><OperatorId>-1</OperatorId><IgnShowAlways>True</IgnShowAlways>' +
      '<Search>' + esc(nr) + '</Search></Filter></EoCustomLinkRequestOrdersNormalIds>');
    alle.push(...[...p.matchAll(/<EoKeyInt[^>]*>\\s*<Id>(-?\\d+)<\\/Id>/g)].map(m => m[1]));
    await pauze(200);
  }
  const ids = [...new Set(alle)].slice(0, 100);
  let kandidaten = [];
  for (let i = 0; i < ids.length; i += 25) {
    const b = await call('<EoCustomLinkRequestOrdersNormal Type="TEoCustomLinkRequestOrdersNormal"><Nested>False</Nested><Filter Type="TEoFilterOrdersNormal"><KeysExplicitAsCsv>' + ids.slice(i, i + 25).join(',') + '</KeysExplicitAsCsv></Filter></EoCustomLinkRequestOrdersNormal>');
    kandidaten.push(...(b.match(/<EoOrderMx[\\s>][\\s\\S]*?<\\/EoOrderMx>/g) || []).map(x => ({ id: (x.match(/<OrderId[^>]*>\\s*<Id>(-?\\d+)<\\/Id>/) || [])[1], ref: veld(x, 'Reference').trim(), markering: veld(x, 'MarkChars') })));
  }
  const exact = kandidaten.filter(o => o.ref === nr || new RegExp('lesscher\\\\D{0,3}' + nr + '(\\\\D|$)', 'i').test(o.ref));
  let orders = exact.length ? exact : kandidaten.filter(o => new RegExp('(^|\\\\D)' + nr + '(\\\\D|$)').test(o.ref));
  const echt = orders.filter(o => String(o.markering).toUpperCase() !== 'P');
  if (echt.length && echt.length < orders.length) orders = echt;
  orders = orders.filter(o => o.id);
  // Losadressen ophalen (geneste orders: taken met adres).
  for (let i = 0; i < orders.length; i += 10) {
    const deel = orders.slice(i, i + 10);
    const b = await call('<EoCustomLinkRequestOrdersNormal Type="TEoCustomLinkRequestOrdersNormal"><Nested>True</Nested><Filter Type="TEoFilterOrdersNormal"><KeysExplicitAsCsv>' + deel.map(o => o.id).join(',') + '</KeysExplicitAsCsv></Filter></EoCustomLinkRequestOrdersNormal>');
    for (const x of (b.match(/<EoOrderMx[\\s>][\\s\\S]*?<\\/EoOrderMx>/g) || [])) {
      const id = (x.match(/<OrderId[^>]*>\\s*<Id>(-?\\d+)<\\/Id>/) || [])[1];
      const o = deel.find(d => d.id === id);
      if (!o) continue;
      const taken = (x.match(/<EoTaskMx[\\s>][\\s\\S]*?<\\/EoTaskMx>/g) || []).map(t => {
        const a = (t.match(/<Address[\\s>][\\s\\S]*?<\\/Address>/) || [''])[0];
        return { naam: veld(a, 'Name'), postcode: veld(a, 'PostalCode'), plaats: veld(a, 'Place'), land: veld(a, 'CountryCode') };
      });
      // Eerste taak = laden; de rest = lossen. Eén taak: die gebruiken.
      o.los = taken.length > 1 ? taken.slice(1) : taken;
    }
  }
  return orders;
};

const norm = v => s(v).toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const pc = v => s(v).replace(/\\s/g, '').toUpperCase();
// Score van een losadres t.o.v. de factuurregel: postcode gelijk = 2, plaats gelijk/bevat = 1, postcode anders = 0.
const score = (a, r) => {
  const pa = pc(a.postcode), pr = pc(r.naarPostcode);
  if (pa && pr) return pa === pr ? 2 : 0;
  const np = norm(r.naarPlaats);
  if (!np) return 0;
  return [a.plaats, a.naam].map(norm).filter(Boolean).some(x => x === np || x.includes(np) || np.includes(x)) ? 1 : 0;
};

function tekstUit(j) {
  if (typeof j.text === 'string') return j.text;
  if (typeof j.content === 'string') return j.content;
  if (Array.isArray(j.content)) return j.content.map(x => (x && x.type !== 'thinking' && x.text) || '').join('');
  if (j.message && typeof j.message.content === 'string') return j.message.content;
  return '';
}
function lees(tekst) {
  const t = s(tekst).replace(/\`\`\`json|\`\`\`/g, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('geen JSON gevonden in AI-antwoord');
  const d = JSON.parse(t.slice(a, b + 1).replace(/,\\s*([}\\]])/g, '$1'));
  if (!d || !Array.isArray(d.regels)) throw new Error('AI-antwoord mist de lijst regels');
  return d;
}
const dnr = v => s(v).replace(/\\s/g, '').replace(/[-_]/g, '/');
const plaatsTekst = r => r ? [s(r.naarPostcode), s(r.naarPlaats)].filter(Boolean).join(' ') + (r.naarNaam ? ', ' + r.naarNaam : '') : '';

const eerder = new Set($('Eerder geüpload').all().filter(i => i.json.order_nr).map(i => s(i.json.order_nr) + '|' + s(i.json.dossiernr)));
const out = [];
const items = $input.all();
for (let i = 0; i < items.length; i++) {
  const bron = bronItems[i] || { json: {}, binary: {} };
  const m = bron.json;
  const basis = { ontvangen: m.ontvangen, onderwerp: m.onderwerp, mail_id: m.mailId, factuur: m.factuurNaam, run_id: s(c.runId), modus: c.modus, verwerkt_op: nu };
  const cmrs = m.cmrs || [];
  const metPdf = (cmr, extra) => ({ json: Object.assign({}, basis, { cmr_bestand: cmr.bestandsnaam, dossiernr: cmr.dossiernr }, extra), binary: bron.binary && bron.binary[cmr.sleutel] ? { cmr: bron.binary[cmr.sleutel] } : undefined });
  const allesNaarMail = (status, melding, extra) => {
    if (!cmrs.length) out.push({ json: Object.assign({}, basis, { actie: 'log', status, melding: melding + ' | Mail bevat geen CMR-bijlagen' }, extra) });
    for (const cmr of cmrs) out.push(metPdf(cmr, Object.assign({ actie: 'log', status, melding }, extra)));
  };
  let data;
  try { data = lees(tekstUit(items[i].json || {})); }
  catch (e) { allesNaarMail('fout', 'Factuur niet leesbaar: ' + e.message); continue; }
  const regels = data.regels.filter(r => r && r.dossiernr);
  const nrs = [...new Set([data.lesscherNr, ...regels.map(r => (s(r.referentie).match(/lesscher\\D{0,3}(\\d{3,})/i) || [])[1])].map(v => s(v).replace(/\\D/g, '')).filter(Boolean))];
  const extra = { lesscher_nr: nrs.join(',') };
  if (!nrs.length) { allesNaarMail('geen Lesscher-nummer', 'Geen "lesscher <nummer>" op de factuur gevonden', extra); continue; }
  if (!cmrs.length) { out.push({ json: Object.assign({}, basis, extra, { actie: 'log', status: 'twijfel', melding: 'Mail bevat geen CMR-bijlagen' }) }); continue; }

  let orders = [];
  try {
    for (const nr of nrs) orders.push(...(await zoekOrders(nr)).map(o => Object.assign(o, { nr })));
  } catch (e) {
    if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT/.test(s(e.message))) throw new Error('MendriX SOAP onbereikbaar (' + s(e.message) + '); run gestopt, opnieuw draaien is veilig.');
    allesNaarMail('fout', 'Zoeken in MendriX mislukt: ' + s(e.message).slice(0, 300), extra);
    continue;
  }
  if (!orders.length) { allesNaarMail('niet gevonden', 'Geen MendriX-order met orderkenmerk ' + nrs.join(' of ') + ' (klant ' + c.clientNo + ') tussen ' + s(c.periodBegin).slice(0, 10) + ' en ' + s(c.periodEnd).slice(0, 10), extra); continue; }

  // Eerst per CMR de kandidaat-orders bepalen, daarna controleren dat geen order twee keer gekozen wordt.
  const keuzes = cmrs.map(cmr => {
    const regel = regels.find(r => dnr(r.dossiernr) === dnr(cmr.dossiernr));
    const regelNr = regel ? ((s(regel.referentie).match(/lesscher\\D{0,3}(\\d{3,})/i) || [])[1] || '') : '';
    const kandidaten = regelNr ? orders.filter(o => o.nr === regelNr) : orders;
    if (!cmr.dossiernr) return { cmr, status: 'twijfel', melding: 'Geen Dossiernr in de bestandsnaam van de CMR' };
    if (!regel) return { cmr, status: 'twijfel', melding: 'Dossiernr ' + cmr.dossiernr + ' staat niet op de factuur' };
    const scores = kandidaten.map(o => ({ o, sc: Math.max(0, ...(o.los || []).map(a => score(a, regel))) }));
    const best = Math.max(0, ...scores.map(x => x.sc));
    const top = best > 0 ? scores.filter(x => x.sc === best).map(x => x.o) : [];
    const los = plaatsTekst(regel);
    if (!top.length) return { cmr, regel, status: 'niet gevonden', melding: 'Geen order met kenmerk ' + nrs.join('/') + ' en losplaats ' + los + ' (wel: ' + orders.map(o => o.id + ' ' + (o.los || []).map(a => a.plaats || a.naam).join('/')).join(', ') + ')' };
    if (top.length > 1) return { cmr, regel, status: 'twijfel', melding: 'Meerdere orders met losplaats ' + los + ': ' + top.map(o => o.id).join(', ') };
    return { cmr, regel, order: top[0] };
  });
  const telling = {};
  keuzes.filter(k => k.order).forEach(k => { telling[k.order.id] = (telling[k.order.id] || 0) + 1; });

  for (const k of keuzes) {
    const r = { dossiernr: k.cmr.dossiernr, losplaats: plaatsTekst(k.regel), lesscher_nr: k.order ? k.order.nr : extra.lesscher_nr };
    if (!k.order) { out.push(metPdf(k.cmr, Object.assign(r, { actie: 'log', status: k.status, melding: k.melding }))); continue; }
    r.order_nr = k.order.id;
    if (telling[k.order.id] > 1) { out.push(metPdf(k.cmr, Object.assign(r, { actie: 'log', status: 'twijfel', melding: 'Meerdere CMR\\'s wijzen naar order ' + k.order.id + ' (' + r.losplaats + ')' }))); continue; }
    r.nieuw_bestand = 'CMR_' + k.order.id + '_Lesscher' + k.order.nr + '_' + k.cmr.dossiernr.replace('/', '-') + '.pdf';
    if (eerder.has(k.order.id + '|' + k.cmr.dossiernr)) { out.push({ json: Object.assign({}, basis, { cmr_bestand: k.cmr.bestandsnaam }, r, { actie: 'log', status: 'al eerder geüpload', melding: 'Deze CMR staat al in het dossier van order ' + k.order.id }) }); continue; }
    const item = metPdf(k.cmr, Object.assign(r, { actie: live ? 'upload' : 'log', status: live ? '' : 'proef: zou in dossier gezet worden', melding: live ? '' : 'Proefrun: niet geüpload. Zou ' + r.nieuw_bestand + ' in dossier van order ' + k.order.id + ' zetten' }));
    if (item.binary) item.binary.cmr = Object.assign({}, item.binary.cmr, { fileName: r.nieuw_bestand, mimeType: 'application/pdf', fileExtension: 'pdf' });
    out.push(item);
  }
  // Factuurregels zonder CMR melden.
  for (const regel of regels) {
    if (cmrs.some(x => dnr(x.dossiernr) === dnr(regel.dossiernr))) continue;
    out.push({ json: Object.assign({}, basis, extra, { actie: 'log', dossiernr: dnr(regel.dossiernr), losplaats: plaatsTekst(regel), status: 'twijfel', melding: 'Geen CMR bij factuurregel ' + regel.dossiernr }) });
  }
}
return out;
` }
  }
});

const uploaden = ifElse({
  version: 2.2,
  config: {
    name: 'Uploaden?', position: [2420, -100],
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 1 }, conditions: [{ leftValue: '={{ $json.actie }}', rightValue: 'upload', operator: { type: 'string', operation: 'equals' } }], combinator: 'and' } }
  }
});

const naarDossier = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'CMR naar MendriX-dossier', position: [2640, -200], onError: 'continueRegularOutput',
    parameters: {
      method: 'POST',
      url: "={{ $('Configuratie').first().json.restBaseUrl }}/dossier/dossiers/orders/{{ encodeURIComponent($json.order_nr) }}/contents/{{ encodeURIComponent($json.nieuw_bestand) }}",
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'Authorization', value: "=Bearer {{ $('Inloggen MendriX').first().json.data.items[0].access }}" },
        { name: 'Content-Type', value: 'application/octet-stream' }
      ] },
      sendBody: true, contentType: 'binaryData', inputDataFieldName: 'cmr',
      options: { timeout: 180000, batching: { batch: { batchSize: 1, batchInterval: 3000 } } }
    }
  }
});

const uploadresultaat = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Uploadresultaat', position: [2860, -200],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Resultaat van de upload naar het MendriX-dossier vastleggen.
const bronnen = $('Uploaden?').all(0);
return $input.all().map((item, i) => {
  const j = Object.assign({}, bronnen[i].json);
  const r = item.json || {};
  const fout = r.error ? (r.error.message || JSON.stringify(r.error)) : '';
  if (fout) {
    j.status = 'fout';
    j.melding = [j.melding, 'Upload naar MendriX mislukt (order ' + j.order_nr + '): ' + String(fout).slice(0, 300)].filter(Boolean).join(' | ');
  } else {
    j.status = 'in dossier gezet';
    j.melding = [j.melding, 'Geüpload als ' + j.nieuw_bestand + ' in dossier van order ' + j.order_nr].filter(Boolean).join(' | ');
  }
  return { json: j, binary: bronnen[i].binary };
});
` }
  }
});

const mailZonderFactuur = node({
  type: 'n8n-nodes-base.set', version: 3.4,
  config: {
    name: 'Mail zonder factuur', position: [1980, 150],
    parameters: {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: [
        { id: 'g1', name: 'ontvangen', value: '={{ $json.ontvangen }}', type: 'string' },
        { id: 'g2', name: 'onderwerp', value: '={{ $json.onderwerp }}', type: 'string' },
        { id: 'g3', name: 'mail_id', value: '={{ $json.mailId }}', type: 'string' },
        { id: 'g4', name: 'status', value: 'geen factuur', type: 'string' },
        { id: 'g5', name: 'melding', value: 'Mail heeft geen factuur-PDF (alleen CMR\'s of geen PDF)', type: 'string' },
        { id: 'g6', name: 'modus', value: "={{ $('Configuratie').first().json.modus }}", type: 'string' },
        { id: 'g7', name: 'run_id', value: "={{ $('Configuratie').first().json.runId }}", type: 'string' },
        { id: 'g8', name: 'verwerkt_op', value: '={{ $now.toISO() }}', type: 'string' }
      ] }
    }
  }
});

const logtabel = node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: {
    name: 'Resultaat in logtabel', position: [3080, 0],
    parameters: {
      dataTableId: LOG_TABLE,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          ontvangen: '={{ $json.ontvangen ?? "" }}',
          onderwerp: '={{ $json.onderwerp ?? "" }}',
          mail_id: '={{ $json.mail_id ?? "" }}',
          factuur: '={{ $json.factuur ?? "" }}',
          lesscher_nr: '={{ $json.lesscher_nr ?? "" }}',
          dossiernr: '={{ $json.dossiernr ?? "" }}',
          cmr_bestand: '={{ $json.cmr_bestand ?? "" }}',
          losplaats: '={{ $json.losplaats ?? "" }}',
          order_nr: '={{ $json.order_nr ?? "" }}',
          status: '={{ $json.status ?? "" }}',
          melding: '={{ $json.melding ?? "" }}',
          nieuw_bestand: '={{ $json.nieuw_bestand ?? "" }}',
          modus: '={{ $json.modus ?? "" }}',
          run_id: '={{ $json.run_id ?? "" }}',
          verwerkt_op: '={{ $json.verwerkt_op ?? $now.toISO() }}'
        },
        matchingColumns: [],
        schema: [
          { id: 'ontvangen', displayName: 'ontvangen', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'onderwerp', displayName: 'onderwerp', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'mail_id', displayName: 'mail_id', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'factuur', displayName: 'factuur', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'lesscher_nr', displayName: 'lesscher_nr', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'dossiernr', displayName: 'dossiernr', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'cmr_bestand', displayName: 'cmr_bestand', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'losplaats', displayName: 'losplaats', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'order_nr', displayName: 'order_nr', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'status', displayName: 'status', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'melding', displayName: 'melding', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'nieuw_bestand', displayName: 'nieuw_bestand', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'modus', displayName: 'modus', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'run_id', displayName: 'run_id', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false },
          { id: 'verwerkt_op', displayName: 'verwerkt_op', required: false, defaultMatch: false, display: true, type: 'string', readOnly: false, removed: false }
        ],
        attemptToConvertTypes: false, convertFieldsToString: false
      },
      options: {}
    }
  }
});

// Labels per mail (alleen live) — loopt na de hoofdketen (lager op het canvas).
const labelen = ifElse({
  version: 2.2,
  config: {
    name: 'Labelen? (alleen live)', position: [440, 500],
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 1 }, conditions: [{ leftValue: '={{ String($json.modus).toLowerCase() }}', rightValue: 'live', operator: { type: 'string', operation: 'equals' } }], combinator: 'and' } }
  }
});

const resultaten = node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: {
    name: 'Resultaten deze run', position: [660, 500],
    parameters: { operation: 'get', dataTableId: LOG_TABLE, matchType: 'allConditions', filters: { conditions: [{ keyName: 'run_id', keyValue: "={{ $('Configuratie').first().json.runId }}" }] }, returnAll: true }
  }
});

const labelBepalen = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Label per mail bepalen', position: [880, 500],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Per mail één label: error (iets mislukt), twijfel (iets niet automatisch te koppelen) of succesvol.
// Bij succesvol: extra labels met de MendriX-ordernummers en daarna verplaatsen naar map POD Verwerkt.
const ok = ['in dossier gezet', 'al eerder geüpload'];
const perMail = {};
for (const item of $input.all()) {
  const r = item.json;
  if (!r.mail_id) continue;
  const m = perMail[r.mail_id] || (perMail[r.mail_id] = { fout: false, twijfel: false, cmr: false, orders: new Set() });
  if (r.status === 'fout') m.fout = true;
  else if (!ok.includes(r.status)) m.twijfel = true;
  if (ok.includes(r.status)) { m.cmr = true; if (r.order_nr) m.orders.add(String(r.order_nr)); }
}
return Object.entries(perMail).map(([mailId, m]) => {
  const label = m.fout ? 'error' : (m.twijfel || !m.cmr ? 'twijfel' : 'succesvol');
  const orders = [...m.orders].sort();
  return { json: { mailId, label, orders: orders.join(', '), categories: [label, ...orders], verplaatsen: label === 'succesvol' } };
});
` }
  }
});

const labelZetten = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Label op mail zetten', position: [1100, 500], credentials: outlook,
    parameters: {
      method: 'PATCH',
      url: "=https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/messages/{{ encodeURIComponent($json.mailId) }}",
      authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftOutlookOAuth2Api',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ categories: $json.categories }) }}',
      options: { batching: { batch: { batchSize: 1, batchInterval: 700 } } }
    }
  }
});

const verplaatsen = ifElse({
  version: 2.2,
  config: {
    name: 'Succesvol? verplaatsen', position: [1320, 500],
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 1 }, conditions: [{ leftValue: "={{ $('Label per mail bepalen').item.json.verplaatsen }}", operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } }
  }
});

const naarVerwerkt = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Naar POD Verwerkt', position: [1540, 400], credentials: outlook,
    parameters: {
      method: 'POST',
      url: "=https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/messages/{{ encodeURIComponent($('Label per mail bepalen').item.json.mailId) }}/move",
      authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftOutlookOAuth2Api',
      sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify({ destinationId: $('Configuratie').first().json.mapVerwerktId }) }}",
      options: { batching: { batch: { batchSize: 1, batchInterval: 700 } } }
    }
  }
});

// Foutenmail met de niet-verwerkte CMR's als bijlage — loopt als laatste.
const mislukt = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: "Mislukte CMR's verzamelen", position: [440, 750],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Na de run: alle CMR's die NIET in een dossier zijn gezet verzamelen, met hun PDF.
const cfg = $('Configuratie').first().json;
const ok = ['in dossier gezet', 'al eerder geüpload', 'proef: zou in dossier gezet worden'];
const uit = (naam, idx) => { try { return idx == null ? $(naam).all() : $(naam).all(idx); } catch (e) { return []; } };
const rijen = [...uit('Uploadresultaat'), ...uit('Uploaden?', 1), ...uit('Mail zonder factuur')];
const misluktRijen = rijen.filter(i => !ok.includes(String(i.json.status || '')));
if (!misluktRijen.length) return [];
const binary = {};
const regels = misluktRijen.map((i, n) => {
  const j = i.json;
  const pdf = i.binary && i.binary.cmr;
  let bijlage = '';
  if (pdf) {
    const sleutel = 'cmr_' + n;
    binary[sleutel] = Object.assign({}, pdf, { fileName: 'NIET_VERWERKT_' + (j.cmr_bestand || pdf.fileName), mimeType: 'application/pdf' });
    bijlage = binary[sleutel].fileName;
  }
  return { dossiernr: j.dossiernr || '', lesscher_nr: j.lesscher_nr || '', losplaats: j.losplaats || '', order_nr: j.order_nr || '', status: j.status || '', melding: j.melding || '', onderwerp: j.onderwerp || '', factuur: j.factuur || '', bijlage };
});
const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const kop = ['Dossiernr', 'Lesscher-nr', 'Losplaats', 'Order', 'Status', 'Toelichting', 'Bijlage'];
const html = '<p>De workflow "Lesscher CMR\\'s naar MendriX-dossier" kon onderstaande CMR\\'s niet automatisch in een MendriX-dossier zetten (run ' + esc(cfg.runId) + ', modus ' + esc(cfg.modus) + ').</p>' +
  '<p>De CMR\\'s zitten als bijlage bij deze mail, zodat je ze handmatig in het juiste dossier kunt zetten.</p>' +
  '<table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse;font-family:Arial;font-size:12px"><tr>' + kop.map(k => '<th>' + k + '</th>').join('') + '</tr>' +
  regels.map(r => '<tr><td>' + esc(r.dossiernr) + '</td><td>' + esc(r.lesscher_nr) + '</td><td>' + esc(r.losplaats) + '</td><td>' + esc(r.order_nr) + '</td><td>' + esc(r.status) + '</td><td>' + esc(r.melding) + '</td><td>' + esc(r.bijlage || 'geen PDF') + '</td></tr>').join('') +
  '</table><p>Bron: ' + esc([...new Set(regels.map(r => r.onderwerp + (r.factuur ? ' – ' + r.factuur : '')))].join('; ')) + '</p>';
return [{ json: { aantal: regels.length, html, regels }, binary }];
` }
  }
});

const foutenmailOpbouwen = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Foutenmail opbouwen', position: [660, 750],
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Graph-sendMail-berichten; bijlagen per mail samen max. ca. 3 MB (Graph-limiet), anders meerdere mails.
const cfg = $('Configuratie').first().json;
const item = $input.first();
const bijlagen = [];
for (const k of Object.keys(item.binary || {})) {
  const buf = await this.helpers.getBinaryDataBuffer(0, k);
  bijlagen.push({ '@odata.type': '#microsoft.graph.fileAttachment', name: item.binary[k].fileName || (k + '.pdf'), contentType: 'application/pdf', contentBytes: buf.toString('base64'), grootte: buf.length });
}
const delen = [];
let huidig = [], totaal = 0;
for (const b of bijlagen) {
  if (huidig.length && totaal + b.grootte > 3000000) { delen.push(huidig); huidig = []; totaal = 0; }
  huidig.push(b); totaal += b.grootte;
}
if (huidig.length || !delen.length) delen.push(huidig);
const proef = String(cfg.modus).toLowerCase() !== 'live';
const naar = String(cfg.mailNaar || 'pod@roemaat.nl');
return delen.map((deel, n) => ({ json: {
  message: {
    subject: (proef ? '[PROEF] ' : '') + "Lesscher CMR's niet verwerkt: " + item.json.aantal + ' stuk(s)' + (delen.length > 1 ? ' (deel ' + (n + 1) + '/' + delen.length + ')' : ''),
    body: { contentType: 'HTML', content: item.json.html },
    toRecipients: naar.split(/[;,]/).map(a => a.trim()).filter(Boolean).map(address => ({ emailAddress: { address } })),
    attachments: deel.map(({ grootte, ...b }) => b)
  },
  saveToSentItems: true
} }));
` }
  }
});

const foutenmail = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Foutenmail naar pod@', position: [880, 750], credentials: outlook,
    parameters: {
      method: 'POST', url: 'https://graph.microsoft.com/v1.0/me/sendMail',
      authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftOutlookOAuth2Api',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json) }}',
      options: { timeout: 120000, batching: { batch: { batchSize: 1, batchInterval: 2000 } } }
    }
  }
});

const notitie = sticky(`## Lesscher CMR's → MendriX-dossier
Leest mails uit map **Lesscher** van **pod@roemaat.nl** (1 factuur + losse CMR's). Claude leest de factuur: het **Lesscher-nummer** (bij de eerste regel: "lesscher 5580") en per regel Dossiernr + loslocatie ("Naar").

MendriX: orders van Lesli (ClientNo 108/110) met **orderkenmerk = Lesscher-nummer**. Per CMR: Dossiernr uit de bestandsnaam (CMR_367238_87930-78.pdf → 87930/78) → factuurregel → losplaats → de order met die losplaats. De CMR (niet de factuur) gaat als \`CMR_<order>_Lesscher<nr>_<dossiernr>.pdf\` in het orderdossier.

**modus**: \`proef\` = alles behalve uploaden/labelen; \`live\` = uploaden + label succesvol/twijfel/error op de mail; bij succesvol ook de MendriX-ordernummers als label en gaat de mail naar map **POD Verwerkt**. Niet te koppelen CMR's gaan als bijlage in een foutenmail naar pod@. Log: data table "Lesscher CMR log (live)". Label verwijderen = mail opnieuw laten verwerken.`, [], { color: 4, width: 420, height: 460, position: [-480, -100] });

export default workflow('lesscher-cmr', "POD - Lesscher CMR's naar MendriX-dossier")
  .add(notitie)
  .add(schema).to(configuratie)
  .add(handmatig).to(configuratie)
  .add(configuratie)
  .to(inloggen.to(eerder.to(mailsOphalen.to(nieuweMails.to(bijlagen.to(klaarzetten.to(
    heeftFactuur
      .onTrue(claude.to(koppelen.to(uploaden
        .onTrue(naarDossier.to(uploadresultaat.to(logtabel)))
        .onFalse(logtabel))))
      .onFalse(mailZonderFactuur.to(logtabel))
  )))))))
  .add(configuratie).to(labelen.onTrue(resultaten.to(labelBepalen.to(labelZetten.to(verplaatsen.onTrue(naarVerwerkt))))))
  .add(configuratie).to(mislukt.to(foutenmailOpbouwen.to(foutenmail)));
