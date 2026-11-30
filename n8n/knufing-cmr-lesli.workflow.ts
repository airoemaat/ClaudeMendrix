import { workflow, node, trigger, ifElse, sticky, expr } from '@n8n/workflow-sdk';

const OUTLOOK = { microsoftOutlookOAuth2Api: { id: '6Gbc6Q1sv6RN84OR', name: 'Microsoft Outlook account Syl' } };
const PDFCO = { pdfcoApi: { id: 'e4axMvy9iUilnfdN', name: 'PDF.co account 3' } };
const LOG_TABLE = { __rl: true, mode: 'id', value: 'tyej2pFf5DxQDZSC', cachedResultName: 'Knufing CMR log (live)' };

const handmatig = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Handmatig starten', position: [0, 0] } });

const schema = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.2,
  config: {
    name: '07-10-13-16-20 uur',
    position: [0, 200],
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: '15 7,10,13,16,20 * * *' }] } }
  }
});

const config = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Configuratie',
    position: [220, 100],
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'modus', name: 'modus', value: 'proef', type: 'string' },
          { id: 'mailbox', name: 'mailbox', value: 'pod@roemaat.nl', type: 'string' },
          { id: 'map', name: 'mapId', value: 'AAMkADczMTA5ZGU0LWJlNGUtNDk5MC1hNmFkLWE3YzBhZDNiODNiNgAuAAAAAAA9F9Vmetq8Tp2eZlEvQA1fAQBH-Fmk9fSOS7ivQccbASoiAAjQ7IFeAAA=', type: 'string' },
          { id: 'max', name: 'maxMails', value: 10, type: 'number' },
          { id: 'rest', name: 'restBaseUrl', value: 'http://connection.roemaat.nl:38000/api', type: 'string' },
          { id: 'tok', name: 'apiToken', value: 'VUL_IN_MENDRIX_API_TOKEN', type: 'string' },
          { id: 'soap', name: 'soapUrl', value: 'http://connection.roemaat.nl:5564/soap/ICustomLinkSoap', type: 'string' },
          { id: 'su', name: 'soapUser', value: 'VUL_IN_SOAP_GEBRUIKERSNAAM', type: 'string' },
          { id: 'sp', name: 'soapPwd', value: 'VUL_IN_SOAP_WACHTWOORD', type: 'string' },
          { id: 'cl', name: 'clientNo', value: '108', type: 'string' },
          { id: 'pb', name: 'periodBegin', value: expr("{{ $now.minus(2, 'months').startOf('day').toFormat(\"yyyy-MM-dd'T'HH:mm:ss\") }}"), type: 'string' },
          { id: 'pe', name: 'periodEnd', value: expr("{{ $now.plus(1, 'year').endOf('day').toFormat(\"yyyy-MM-dd'T'HH:mm:ss\") }}"), type: 'string' },
          { id: 'run', name: 'runId', value: expr('{{ $execution.id }}'), type: 'string' }
        ]
      }
    }
  }
});

const login = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'Inloggen MendriX',
    position: [440, 0],
    parameters: {
      method: 'POST',
      url: expr('{{ $json.restBaseUrl }}/account/login-api-token'),
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr('{{ JSON.stringify({ token: $json.apiToken }) }}'),
      options: { timeout: 30000 }
    }
  }
});

const eerder = node({
  type: 'n8n-nodes-base.dataTable',
  version: 1.1,
  config: {
    name: 'Eerder geüpload',
    position: [660, 0],
    executeOnce: true,
    alwaysOutputData: true,
    parameters: {
      operation: 'get',
      dataTableId: LOG_TABLE,
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'status', keyValue: 'in dossier gezet' }] },
      returnAll: true
    }
  }
});

const mails = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'Mails uit Knufing CMR',
    position: [880, 0],
    executeOnce: true,
    credentials: OUTLOOK,
    parameters: {
      method: 'GET',
      url: expr("https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/mailFolders/{{ encodeURIComponent($('Configuratie').first().json.mapId) }}/messages"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'microsoftOutlookOAuth2Api',
      sendQuery: true,
      queryParameters: {
        parameters: [
          { name: '$top', value: '50' },
          { name: '$select', value: 'id,subject,from,receivedDateTime,bodyPreview,hasAttachments,categories' },
          { name: '$orderby', value: 'receivedDateTime asc' }
        ]
      },
      options: { timeout: 60000 }
    }
  }
});

const nieuweMails = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Nieuwe mails', position: [1100, 0], parameters: { mode: 'runOnceForAllItems', jsCode: "// Mails uit de map 'Knufing CMR' van pod@roemaat.nl die nog geen label succesvol/twijfel/error hebben.\nconst cfg = $('Configuratie').first().json;\nconst klaar = ['succesvol', 'twijfel', 'error'];\nconst mails = ($input.first().json.value || [])\n  .filter(m => m.hasAttachments)\n  .filter(m => !(m.categories || []).some(c => klaar.includes(String(c).toLowerCase())))\n  .slice(0, Number(cfg.maxMails) || 20);\nreturn mails.map(m => ({ json: {\n  mailId: m.id,\n  onderwerp: m.subject || '',\n  afzender: (m.from && m.from.emailAddress && m.from.emailAddress.address) || '',\n  ontvangen: m.receivedDateTime || '',\n  mailtekst: String(m.bodyPreview || '').slice(0, 1500)\n} }));\n" } }
});

const bijlagen = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'Bijlagen ophalen',
    position: [1320, 0],
    credentials: OUTLOOK,
    parameters: {
      method: 'GET',
      url: expr("https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/messages/{{ encodeURIComponent($json.mailId) }}/attachments"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'microsoftOutlookOAuth2Api',
      options: { timeout: 120000 }
    }
  }
});

const pdfKlaar = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'PDF-bijlagen klaarzetten', position: [1540, 0], parameters: { mode: 'runOnceForAllItems', jsCode: "// Alleen de PDF-bijlagen van elke mail als binary klaarzetten (pdf_0, pdf_1, ...).\nconst mails = $('Nieuwe mails').all();\nconst out = [];\nconst items = $input.all();\nfor (let i = 0; i < items.length; i++) {\n  const mail = mails[i].json;\n  const bijlagen = (items[i].json.value || []).filter(a =>\n    String(a['@odata.type'] || '').includes('fileAttachment') && !a.isInline && a.contentBytes &&\n    (/\\.pdf$/i.test(a.name || '') || String(a.contentType || '').toLowerCase().includes('pdf')));\n  const binary = {};\n  const pdfs = [];\n  for (const a of bijlagen) {\n    const sleutel = 'pdf_' + pdfs.length;\n    binary[sleutel] = await this.helpers.prepareBinaryData(Buffer.from(a.contentBytes, 'base64'), a.name || (sleutel + '.pdf'), 'application/pdf');\n    pdfs.push({ nr: pdfs.length + 1, sleutel, bestandsnaam: a.name || (sleutel + '.pdf') });\n  }\n  out.push({\n    json: Object.assign({}, mail, {\n      heeftPdf: pdfs.length > 0,\n      pdfs,\n      pdfSleutels: pdfs.map(p => p.sleutel).join(','),\n      documentLijst: pdfs.map(p => 'Document ' + p.nr + ': ' + p.bestandsnaam).join('\\n')\n    }),\n    binary,\n    pairedItem: { item: i }\n  });\n}\nreturn out;\n" } }
});

const heeftPdf = ifElse({
  version: 2.2,
  config: {
    name: 'Heeft PDF?',
    position: [1760, 0],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 1 },
        conditions: [{ leftValue: expr('{{ $json.heeftPdf }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and'
      }
    }
  }
});

const geenPdf = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Mail zonder PDF',
    position: [1980, 200],
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'g1', name: 'ontvangen', value: expr('{{ $json.ontvangen }}'), type: 'string' },
          { id: 'g2', name: 'onderwerp', value: expr('{{ $json.onderwerp }}'), type: 'string' },
          { id: 'g3', name: 'mail_id', value: expr('{{ $json.mailId }}'), type: 'string' },
          { id: 'g4', name: 'status', value: 'geen PDF', type: 'string' },
          { id: 'g5', name: 'melding', value: 'Mail heeft geen PDF-bijlage', type: 'string' },
          { id: 'g6', name: 'modus', value: expr("{{ $('Configuratie').first().json.modus }}"), type: 'string' },
          { id: 'g7', name: 'run_id', value: expr("{{ $('Configuratie').first().json.runId }}"), type: 'string' },
          { id: 'g8', name: 'verwerkt_op', value: expr('{{ $now.toISO() }}'), type: 'string' }
        ]
      }
    }
  }
});

const claude = node({
  type: '@n8n/n8n-nodes-langchain.anthropic',
  version: 1,
  config: {
    name: 'Claude: Lesli-nummers lezen',
    position: [1980, 0],
    credentials: { anthropicApi: { id: 'SZyI8HBRr0RhlcK9', name: 'Anthropic account' } },
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 5000,
    parameters: {
      resource: 'document',
      modelId: { __rl: true, mode: 'id', value: 'claude-sonnet-5-5' },
      text: expr("Je verwerkt CMR-vrachtbrieven van vervoerder Knufing Transport B.V. Knufing rijdt voor A. Roemaat Transport B.V. zendingen van Lesli Silvesterzauber (vuurwerk) naar filialen (meestal Norma). De bijlagen bevatten gescande, getekende CMR's (meestal één CMR per pagina, soms met een achterkant) en soms een factuur.\n\nMAILGEGEVENS\nOnderwerp: {{ $json.onderwerp }}\nAfzender: {{ $json.afzender }}\n\nBIJGEVOEGDE DOCUMENTEN (in deze volgorde aangeleverd):\n{{ $json.documentLijst }}\n\nOPDRACHT\n1. Bepaal voor ELKE pagina van ELK document het type: \"cmr\" (vrachtbrief/Frachtbrief, ook achterkant of vervolgpagina), \"factuur\" of \"overig\".\n2. Lees per CMR in vak 5 (Lieferschein / Pakbon) het veld \"Auftrags-Nr / Ordenr\". Dat is het Lesli-ordernummer, meestal 5 cijfers (bijv. 79277). Lees ook het Lieferschein/Pakbon-nummer (meestal 6 cijfers), de ontvanger uit vak 2 (bijv. \"Norma Filiale N2058, Camburg\") en of vak 24 (goederen ontvangen) een handtekening of stempel heeft.\n   - Verwar het Auftrags-Nr NIET met het Lieferschein-/Pakbonnummer.\n   - Negeer handgeschreven nummers onderaan de pagina (zoals \"(120) 33208/364\"): dat zijn ritnummers van Knufing.\n   - Lees de cijfers heel zorgvuldig. Is een cijfer onleesbaar of twijfelachtig, geef dan zekerheid \"laag\".\n3. Een vervolgpagina of achterkant van dezelfde CMR hoort bij dezelfde CMR (zelfde Auftrags-Nr). Elk ander Auftrags-Nr is een nieuwe CMR.\n\nANTWOORD: alleen geldige JSON, zonder uitleg eromheen, in exact dit formaat:\n{\"documenten\":[{\"nr\":1,\"bestandsnaam\":\"...\",\"aantalPaginas\":25,\"paginas\":[{\"pagina\":1,\"type\":\"cmr\"}]}],\"cmrs\":[{\"document\":1,\"paginas\":[1],\"lesliOrdernr\":\"79316\",\"lieferschein\":\"434293\",\"ontvanger\":\"Norma Filiale N2286, Erfurt-Bindersleben\",\"getekend\":true,\"zekerheid\":\"hoog\",\"toelichting\":\"\"}]}\nzekerheid is \"hoog\", \"middel\" of \"laag\". Paginanummers beginnen bij 1 en tellen per document. Gebruik null als je geen Auftrags-Nr kunt vinden. Controleer vóór je antwoordt dat het geldige JSON is.\n"),
      inputType: 'binary',
      binaryPropertyName: expr('{{ $json.pdfSleutels }}'),
      options: { maxTokens: 8192 }
    }
  }
});

const cmrsBepalen = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: "CMR's bepalen", position: [2200, 0], parameters: { mode: 'runOnceForAllItems', jsCode: "// Claude-antwoord lezen en per CMR één item maken met het Lesli-ordernummer (Auftrags-Nr / Ordenr).\nconst cfg = $('Configuratie').first().json;\nconst bronItems = $('Heeft PDF?').all(0);\nconst nu = new Date().toISOString();\n\nfunction tekstUit(j) {\n  if (typeof j.text === 'string') return j.text;\n  if (typeof j.content === 'string') return j.content;\n  if (Array.isArray(j.content)) return j.content.map(c => (c && c.type !== 'thinking' && c.text) || '').join('');\n  if (j.message && typeof j.message.content === 'string') return j.message.content;\n  return '';\n}\nfunction lees(tekst) {\n  const s = String(tekst || '').replace(/```json|```/g, '');\n  const a = s.indexOf('{');\n  const b = s.lastIndexOf('}');\n  if (a < 0 || b <= a) throw new Error('geen JSON gevonden in AI-antwoord');\n  const d = JSON.parse(s.slice(a, b + 1).replace(/,\\s*([}\\]])/g, '$1'));\n  if (!d || !Array.isArray(d.cmrs)) throw new Error('AI-antwoord mist de lijst cmrs');\n  return d;\n}\nfunction bereik(p) {\n  const r = [...new Set(p.map(Number).filter(n => n > 0))].sort((x, y) => x - y);\n  if (!r.length) return '';\n  return r.length === 1 ? String(r[0]) : r[0] + '-' + r[r.length - 1];\n}\nfunction aaneengesloten(p) {\n  const r = [...new Set(p.map(Number).filter(n => n > 0))].sort((x, y) => x - y);\n  return r.length > 0 && r[r.length - 1] - r[0] === r.length - 1;\n}\n\nconst out = [];\n$input.all().forEach((item, i) => {\n  const bron = bronItems[i] || { json: {}, binary: {} };\n  const m = bron.json;\n  const basis = { ontvangen: m.ontvangen, onderwerp: m.onderwerp, mail_id: m.mailId, run_id: String(cfg.runId), modus: cfg.modus, verwerkt_op: nu };\n  let data;\n  try { data = lees(tekstUit(item.json || {})); }\n  catch (e) {\n    out.push({ json: Object.assign({}, basis, { actie: 'log', bronbestand: (m.pdfs || []).map(p => p.bestandsnaam).join(', '), status: 'fout', melding: 'AI-antwoord niet leesbaar: ' + e.message }) });\n    return;\n  }\n  const docs = data.documenten || [];\n  for (const d of docs) {\n    if ((data.cmrs || []).some(c => Number(c.document) === Number(d.nr))) continue;\n    out.push({ json: Object.assign({}, basis, { actie: 'log', bronbestand: d.bestandsnaam || '', paginas: '1-' + (d.aantalPaginas || ''), status: 'overgeslagen', melding: 'Geen CMR in dit document (' + [...new Set((d.paginas || []).map(p => p.type))].join('+') + ')' }) });\n  }\n  // Opeenvolgende CMR's met hetzelfde Lesli-nummer in hetzelfde document samenvoegen (voor- en achterkant).\n  const cmrs = [];\n  for (const c of (data.cmrs || []).slice().sort((x, y) => (x.document - y.document) || (Math.min(...(x.paginas || [0])) - Math.min(...(y.paginas || [0]))))) {\n    const nr = String(c.lesliOrdernr == null ? '' : c.lesliOrdernr).replace(/\\D/g, '');\n    const vorige = cmrs[cmrs.length - 1];\n    if (vorige && nr && vorige.nr === nr && vorige.document === Number(c.document) && Math.min(...c.paginas) === Math.max(...vorige.paginas) + 1) {\n      vorige.paginas.push(...c.paginas);\n      continue;\n    }\n    cmrs.push(Object.assign({}, c, { nr, document: Number(c.document), paginas: (c.paginas || []).map(Number) }));\n  }\n  for (const c of cmrs) {\n    const pdf = (m.pdfs || []).find(p => p.nr === c.document);\n    const r = Object.assign({}, basis, {\n      bronbestand: pdf ? pdf.bestandsnaam : 'document ' + c.document,\n      paginas: bereik(c.paginas),\n      lesli_nr: c.nr,\n      lieferschein: String(c.lieferschein || ''),\n      ontvanger: String(c.ontvanger || ''),\n      melding: [c.toelichting, c.getekend === false ? 'Geen handtekening/stempel van de ontvanger gezien' : ''].filter(Boolean).join(' | ')\n    });\n    if (!pdf || !bron.binary || !bron.binary[pdf.sleutel]) { out.push({ json: Object.assign(r, { actie: 'log', status: 'fout', melding: 'Document ' + c.document + ' niet gevonden in de bijlagen' }) }); continue; }\n    if (!/^\\d{5,6}$/.test(c.nr)) { out.push({ json: Object.assign(r, { actie: 'log', status: 'geen Lesli-nummer', melding: [r.melding, 'Auftrags-Nr niet (goed) gelezen: ' + (c.lesliOrdernr || 'leeg')].filter(Boolean).join(' | ') }) }); continue; }\n    if (!aaneengesloten(c.paginas)) { out.push({ json: Object.assign(r, { actie: 'log', status: 'twijfel', paginas: c.paginas.join(','), melding: [r.melding, 'CMR-pagina\\'s liggen niet aaneen'].filter(Boolean).join(' | ') }) }); continue; }\n    if (String(c.zekerheid) === 'laag') { out.push({ json: Object.assign(r, { actie: 'log', status: 'twijfel', melding: [r.melding, 'AI twijfelt over het Lesli-nummer'].filter(Boolean).join(' | ') }) }); continue; }\n    out.push({ json: Object.assign(r, { actie: 'zoeken', status: '' }), binary: { bron: bron.binary[pdf.sleutel] } });\n  }\n});\nreturn out;\n" } }
});

const orderZoeken = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'MendriX-order zoeken (Lesli)', position: [2420, 0], parameters: { mode: 'runOnceForAllItems', jsCode: "// Per Lesli-nummer de MendriX-order zoeken: klant Lesli (ClientNo 108, relatienr 23326), orderkenmerk = Lesli-nummer,\n// orders van de afgelopen 2 maanden en de toekomst. Alleen lezen (SOAP RequestOrdersNormalIds met Reference-filter).\nconst c = $('Configuratie').first().json;\nconst s = v => v == null ? '' : String(v);\nconst esc = v => s(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');\nconst unesc = x => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '\"').replace(/&apos;/g, \"'\").replace(/&amp;/g, '&');\nconst call = async inner => {\n  const env = '<?xml version=\"1.0\" encoding=\"utf-8\"?><SOAP-ENV:Envelope xmlns:SOAP-ENV=\"http://schemas.xmlsoap.org/soap/envelope/\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" SOAP-ENV:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><SOAP-ENV:Header><h:TAuthenticationHeader xmlns:h=\"urn:UCoSoapDispatcherBase\"><UserName>' + esc(c.soapUser) + '</UserName><Password>' + esc(c.soapPwd) + '</Password></h:TAuthenticationHeader></SOAP-ENV:Header><SOAP-ENV:Body><m:ExecuteRequest xmlns:m=\"urn:UCoSoapDispatcherCustomLink-ICustomLinkSoap\"><ARequest xsi:type=\"xsd:string\">' + esc('<?xml version=\"1.0\" encoding=\"windows-1252\"?>' + inner) + '</ARequest></m:ExecuteRequest></SOAP-ENV:Body></SOAP-ENV:Envelope>';\n  const raw = s(await this.helpers.httpRequest({ method: 'POST', url: c.soapUrl, body: env, timeout: 30000, headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '\"urn:UCoSoapDispatcherCustomLink-ICustomLinkSoap#ExecuteRequest\"' } }));\n  const ret = raw.match(/<return[^>]*>([\\s\\S]*?)<\\/return>/);\n  if (!ret) throw new Error('MendriX SOAP gaf geen geldig antwoord: ' + raw.slice(0, 200));\n  const payload = unesc(ret[1]);\n  if (payload.includes('TEoCustomLinkException')) throw new Error('MendriX: ' + unesc((payload.match(/<ExceptionMessage>([\\s\\S]*?)<\\/ExceptionMessage>/) || [])[1] || payload.slice(0, 200)));\n  return payload;\n};\nconst zoek = async nr => {\n  const p = await call('<EoCustomLinkRequestOrdersNormalIds Type=\"TEoCustomLinkRequestOrdersNormalIds\"><Nested>False</Nested><Filter Type=\"TEoFilterOrdersNormal\">' +\n    '<PeriodBegin>' + esc(c.periodBegin) + '</PeriodBegin><PeriodEnd>' + esc(c.periodEnd) + '</PeriodEnd>' +\n    '<ClientNo>' + esc(c.clientNo) + '</ClientNo><OperatorId>-1</OperatorId><IgnShowAlways>True</IgnShowAlways>' +\n    '<Reference>' + esc(nr) + '</Reference></Filter></EoCustomLinkRequestOrdersNormalIds>');\n  return [...new Set([...p.matchAll(/<EoKeyInt[^>]*>\\s*<Id>(-?\\d+)<\\/Id>/g)].map(m => m[1]))];\n};\nconst pauze = ms => typeof setTimeout === 'function' ? new Promise(r => setTimeout(r, ms)) : Promise.resolve();\n\n// CMR's die al eerder in een dossier zijn gezet (uit de logtabel) niet nog eens uploaden.\nconst eerder = new Set($('Eerder geüpload').all().map(i => s(i.json.order_nr) + '|' + s(i.json.lesli_nr)).filter(k => k !== '|'));\nconst cache = {};\nconst dezeRun = new Set();\nconst out = [];\nfor (const item of $input.all()) {\n  const j = Object.assign({}, item.json);\n  if (j.actie !== 'zoeken') { out.push({ json: j, binary: item.binary }); continue; }\n  try {\n    if (!cache[j.lesli_nr]) { cache[j.lesli_nr] = await zoek(j.lesli_nr); await pauze(300); }\n    const ids = cache[j.lesli_nr];\n    if (ids.length === 0) {\n      Object.assign(j, { actie: 'log', status: 'niet gevonden', melding: [j.melding, 'Geen Lesli-order met orderkenmerk ' + j.lesli_nr + ' tussen ' + s(c.periodBegin).slice(0, 10) + ' en ' + s(c.periodEnd).slice(0, 10)].filter(Boolean).join(' | ') });\n    } else if (ids.length > 1) {\n      Object.assign(j, { actie: 'log', status: 'twijfel', order_nr: ids.join(', '), melding: [j.melding, 'Meerdere orders met orderkenmerk ' + j.lesli_nr].filter(Boolean).join(' | ') });\n    } else {\n      j.order_nr = ids[0];\n      const sleutel = j.order_nr + '|' + j.lesli_nr;\n      if (eerder.has(sleutel)) {\n        Object.assign(j, { actie: 'log', status: 'al eerder geüpload', melding: [j.melding, 'Deze CMR staat al in het dossier van order ' + j.order_nr].filter(Boolean).join(' | ') });\n      } else if (dezeRun.has(sleutel)) {\n        Object.assign(j, { actie: 'log', status: 'dubbel overgeslagen', melding: [j.melding, 'Zelfde Lesli-nummer komt vaker voor in deze run'].filter(Boolean).join(' | ') });\n      } else {\n        dezeRun.add(sleutel);\n        j.actie = 'knippen';\n        j.nieuw_bestand = 'CMR_' + j.order_nr + '_Lesli' + j.lesli_nr + '.pdf';\n      }\n    }\n  } catch (e) {\n    if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT/.test(s(e.message))) throw new Error('MendriX SOAP onbereikbaar (' + s(e.message) + '); run gestopt, opnieuw draaien is veilig.');\n    Object.assign(j, { actie: 'log', status: 'fout', melding: [j.melding, 'Zoeken in MendriX mislukt: ' + s(e.message).slice(0, 300)].filter(Boolean).join(' | ') });\n  }\n  out.push({ json: j, binary: j.actie === 'knippen' ? item.binary : undefined });\n}\nreturn out;\n" } }
});

const knippen = ifElse({
  version: 2.2,
  config: {
    name: 'Knippen?',
    position: [2640, 0],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 1 },
        conditions: [{ leftValue: expr('{{ $json.actie }}'), rightValue: 'knippen', operator: { type: 'string', operation: 'equals' } }],
        combinator: 'and'
      }
    }
  }
});

const groeperen = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Per bron-PDF groeperen', position: [2860, -100], parameters: { mode: 'runOnceForAllItems', jsCode: "// Alle te knippen CMR's per bron-PDF bundelen: één PDF.co-upload en één splitsing per bron-PDF.\nconst groepen = new Map();\nfor (const item of $input.all()) {\n  const j = item.json;\n  const sleutel = j.mail_id + '|' + j.bronbestand;\n  if (!groepen.has(sleutel)) groepen.set(sleutel, { json: { bronbestand: j.bronbestand, cmrs: [] }, binary: { bron: item.binary.bron } });\n  groepen.get(sleutel).json.cmrs.push(j);\n}\nreturn [...groepen.values()].map(g => {\n  g.json.cmrs.sort((a, b) => parseInt(a.paginas) - parseInt(b.paginas));\n  g.json.paginaReeks = g.json.cmrs.map(c => c.paginas).join(',');\n  g.json.aantal = g.json.cmrs.length;\n  return g;\n});\n" } }
});

const pdfcoUpload = node({
  type: 'n8n-nodes-pdfco.PDFco Api',
  version: 1.1,
  config: {
    name: 'Bron-PDF naar PDF.co',
    position: [3080, -100],
    credentials: PDFCO,
    parameters: {
      authentication: 'apiKey',
      operation: 'Upload File to PDF.co',
      binaryData: true,
      binaryPropertyName: 'bron',
      name: expr('{{ $json.bronbestand }}')
    }
  }
});

const pdfcoSplit = node({
  type: 'n8n-nodes-pdfco.PDFco Api',
  version: 1.1,
  config: {
    name: "CMR's knippen",
    position: [3300, -100],
    credentials: PDFCO,
    onError: 'continueRegularOutput',
    parameters: {
      authentication: 'apiKey',
      operation: 'Split PDF',
      url: expr('{{ $json.url }}'),
      splitBy: 'pageNumber',
      pages: expr("{{ $('Per bron-PDF groeperen').all()[$itemIndex].json.paginaReeks }}")
    }
  }
});

const delenKoppelen = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Delen koppelen', position: [3520, -100], parameters: { mode: 'runOnceForAllItems', jsCode: "// PDF.co geeft per paginabereik een losse PDF terug (zelfde volgorde als paginaReeks); koppel elk deel aan zijn CMR.\nconst groepen = $('Per bron-PDF groeperen').all();\nconst urlsUit = j => {\n  const urls = [];\n  const loop = v => {\n    if (typeof v === 'string') { if (/^https?:\\/\\//.test(v) && /\\.pdf(\\?|$)/i.test(v)) urls.push(v); }\n    else if (Array.isArray(v)) v.forEach(loop);\n    else if (v && typeof v === 'object') for (const k of Object.keys(v)) loop(v[k]);\n  };\n  loop(Array.isArray(j.body) || j.urls ? (j.body || j.urls) : j);\n  return [...new Set(urls)];\n};\nconst out = [];\n$input.all().forEach((item, i) => {\n  const g = groepen[i].json;\n  const urls = urlsUit(item.json || {});\n  const fout = item.json && item.json.error ? (item.json.error.message || JSON.stringify(item.json.error)) : '';\n  g.cmrs.forEach((c, k) => {\n    const ok = !fout && urls.length === g.cmrs.length;\n    out.push({ json: Object.assign({}, c, ok ? { deelUrl: urls[k] } : {\n      deelUrl: '', actie: 'log', status: 'fout',\n      melding: [c.melding, 'Knippen via PDF.co mislukt' + (fout ? ': ' + fout : ' (' + urls.length + ' delen terug, ' + g.cmrs.length + ' verwacht)')].filter(Boolean).join(' | ')\n    }) });\n  });\n});\nreturn out;\n" } }
});

const geknipt = ifElse({
  version: 2.2,
  config: {
    name: 'Geknipt?',
    position: [3740, -100],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 1 },
        conditions: [{ leftValue: expr('{{ $json.deelUrl }}'), operator: { type: 'string', operation: 'notEmpty', singleValue: true } }],
        combinator: 'and'
      }
    }
  }
});

const download = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'Geknipte CMR downloaden',
    position: [3960, -200],
    onError: 'continueRegularOutput',
    parameters: {
      method: 'GET',
      url: expr('{{ $json.deelUrl }}'),
      options: { timeout: 60000, response: { response: { responseFormat: 'file', outputPropertyName: 'cmr' } } }
    }
  }
});

const cmrKlaar = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'CMR klaarzetten', position: [4180, -200], parameters: { mode: 'runOnceForAllItems', jsCode: "// Gedownloade CMR-PDF hernoemen naar CMR_<order>_Lesli<nr>.pdf; in proefmodus niet uploaden.\nconst cfg = $('Configuratie').first().json;\nconst live = String(cfg.modus).toLowerCase() === 'live';\nconst bronnen = $('Geknipt?').all(0);\nreturn $input.all().map((item, i) => {\n  const j = Object.assign({}, bronnen[i].json);\n  const b = item.binary && item.binary.cmr;\n  const isPdf = b && (String(b.mimeType || '').includes('pdf') || String(b.fileExtension || '').toLowerCase() === 'pdf' || /\\.pdf$/i.test(b.fileName || ''));\n  if (!isPdf || (item.json && item.json.error)) {\n    return { json: Object.assign(j, { upload: false, status: 'fout', melding: [j.melding, 'Downloaden van geknipte CMR mislukt'].filter(Boolean).join(' | ') }) };\n  }\n  b.fileName = j.nieuw_bestand;\n  b.mimeType = 'application/pdf';\n  b.fileExtension = 'pdf';\n  j.upload = live;\n  if (!live) {\n    j.status = 'proef: zou in dossier gezet worden';\n    j.melding = [j.melding, 'Proefrun: niet geüpload. Zou ' + j.nieuw_bestand + ' in dossier van order ' + j.order_nr + ' zetten'].filter(Boolean).join(' | ');\n  }\n  return { json: j, binary: { cmr: b } };\n});\n" } }
});

const uploaden = ifElse({
  version: 2.2,
  config: {
    name: 'Uploaden?',
    position: [4400, -200],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 1 },
        conditions: [{ leftValue: expr('{{ $json.upload }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and'
      }
    }
  }
});

const uploadMendrix = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'CMR naar MendriX-dossier',
    position: [4620, -300],
    onError: 'continueRegularOutput',
    notes: 'Timeout 180 s en 3 s tussen uploads (MendriX LIVE kan traag zijn).',
    parameters: {
      method: 'POST',
      url: expr("{{ $('Configuratie').first().json.restBaseUrl }}/dossier/dossiers/orders/{{ encodeURIComponent($json.order_nr) }}/contents/{{ encodeURIComponent($json.nieuw_bestand) }}"),
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: 'Authorization', value: expr("Bearer {{ $('Inloggen MendriX').first().json.data.items[0].access }}") },
          { name: 'Content-Type', value: 'application/octet-stream' }
        ]
      },
      sendBody: true,
      contentType: 'binaryData',
      inputDataFieldName: 'cmr',
      options: { timeout: 180000, batching: { batch: { batchSize: 1, batchInterval: 3000 } } }
    }
  }
});

const uploadResultaat = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Uploadresultaat', position: [4840, -300], parameters: { mode: 'runOnceForAllItems', jsCode: "// Resultaat van de upload naar het MendriX-dossier vastleggen.\nconst bronnen = $('Uploaden?').all(0);\nreturn $input.all().map((item, i) => {\n  const j = Object.assign({}, bronnen[i].json);\n  const r = item.json || {};\n  const fout = r.error ? (r.error.message || JSON.stringify(r.error)) : '';\n  if (fout) {\n    j.status = 'fout';\n    j.melding = [j.melding, 'Upload naar MendriX mislukt (order ' + j.order_nr + '): ' + String(fout).slice(0, 300)].filter(Boolean).join(' | ');\n  } else {\n    j.status = 'in dossier gezet';\n    j.melding = [j.melding, 'Geüpload als ' + j.nieuw_bestand + ' in dossier van order ' + j.order_nr].filter(Boolean).join(' | ');\n  }\n  return { json: j };\n});\n" } }
});

const logResultaat = node({
  type: 'n8n-nodes-base.dataTable',
  version: 1.1,
  config: {
    name: 'Resultaat in logtabel',
    position: [5060, 100],
    parameters: {
      dataTableId: LOG_TABLE,
      columns: {
        mappingMode: 'defineBelow',
        value: {
          ontvangen: expr('{{ $json.ontvangen ?? "" }}'),
          onderwerp: expr('{{ $json.onderwerp ?? "" }}'),
          mail_id: expr('{{ $json.mail_id ?? "" }}'),
          bronbestand: expr('{{ $json.bronbestand ?? "" }}'),
          paginas: expr('{{ $json.paginas ?? "" }}'),
          lesli_nr: expr('{{ $json.lesli_nr ?? "" }}'),
          lieferschein: expr('{{ $json.lieferschein ?? "" }}'),
          ontvanger: expr('{{ $json.ontvanger ?? "" }}'),
          order_nr: expr('{{ $json.order_nr ?? "" }}'),
          status: expr('{{ $json.status ?? "" }}'),
          melding: expr('{{ $json.melding ?? "" }}'),
          nieuw_bestand: expr('{{ $json.nieuw_bestand ?? "" }}'),
          modus: expr('{{ $json.modus ?? "" }}'),
          run_id: expr('{{ $json.run_id ?? "" }}'),
          verwerkt_op: expr('{{ $json.verwerkt_op ?? $now.toISO() }}')
        },
        matchingColumns: [],
        schema: [{"id": "ontvangen", "displayName": "ontvangen", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "onderwerp", "displayName": "onderwerp", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "mail_id", "displayName": "mail_id", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "bronbestand", "displayName": "bronbestand", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "paginas", "displayName": "paginas", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "lesli_nr", "displayName": "lesli_nr", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "lieferschein", "displayName": "lieferschein", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "ontvanger", "displayName": "ontvanger", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "order_nr", "displayName": "order_nr", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "status", "displayName": "status", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "melding", "displayName": "melding", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "nieuw_bestand", "displayName": "nieuw_bestand", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "modus", "displayName": "modus", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "run_id", "displayName": "run_id", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}, {"id": "verwerkt_op", "displayName": "verwerkt_op", "required": false, "defaultMatch": false, "display": true, "type": "string", "readOnly": false, "removed": false}],
        attemptToConvertTypes: false,
        convertFieldsToString: false
      },
      options: {}
    }
  }
});


const labelenLive = ifElse({
  version: 2.2,
  config: {
    name: 'Labelen? (alleen live)',
    position: [440, 700],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 1 },
        conditions: [{ leftValue: expr('{{ String($json.modus).toLowerCase() }}'), rightValue: 'live', operator: { type: 'string', operation: 'equals' } }],
        combinator: 'and'
      }
    }
  }
});

const resultatenRun = node({
  type: 'n8n-nodes-base.dataTable',
  version: 1.1,
  config: {
    name: 'Resultaten deze run',
    position: [660, 700],
    executeOnce: true,
    parameters: {
      operation: 'get',
      dataTableId: LOG_TABLE,
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'run_id', keyValue: expr("{{ $('Configuratie').first().json.runId }}") }] },
      returnAll: true
    }
  }
});

const labelBepalen = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Label per mail bepalen', position: [880, 700], parameters: { mode: 'runOnceForAllItems', jsCode: "// Per mail één label: error (iets mislukt), twijfel (iets niet automatisch te koppelen) of succesvol.\nconst ok = ['in dossier gezet', 'al eerder geüpload', 'overgeslagen', 'dubbel overgeslagen'];\nconst perMail = {};\nfor (const item of $input.all()) {\n  const r = item.json;\n  if (!r.mail_id) continue;\n  const m = perMail[r.mail_id] || (perMail[r.mail_id] = { fout: false, twijfel: false, cmr: false });\n  if (r.status === 'fout') m.fout = true;\n  else if (!ok.includes(r.status)) m.twijfel = true;\n  if (r.status === 'in dossier gezet' || r.status === 'al eerder geüpload') m.cmr = true;\n}\nreturn Object.entries(perMail).map(([mailId, m]) => ({ json: { mailId, label: m.fout ? 'error' : (m.twijfel || !m.cmr ? 'twijfel' : 'succesvol') } }));\n" } }
});

const labelZetten = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.2,
  config: {
    name: 'Label op mail zetten',
    position: [1100, 700],
    credentials: OUTLOOK,
    onError: 'continueRegularOutput',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      method: 'PATCH',
      url: expr("https://graph.microsoft.com/v1.0/users/{{ $('Configuratie').first().json.mailbox }}/messages/{{ encodeURIComponent($json.mailId) }}"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'microsoftOutlookOAuth2Api',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr('{{ JSON.stringify({ categories: [$json.label] }) }}'),
      options: { batching: { batch: { batchSize: 1, batchInterval: 700 } } }
    }
  }
});

const uitleg = sticky(
  "## Knufing CMR's → MendriX-dossier (Lesli)\nLeest mails met PDF-bijlagen uit map **Knufing CMR** van **pod@roemaat.nl**. Claude leest per CMR het **Auftrags-Nr / Ordenr** van Lesli. Per nummer wordt de MendriX-order gezocht: klant Lesli (ClientNo 108, relatienr 23326), orderkenmerk = Lesli-nummer, orders van 2 maanden terug t/m 1 jaar vooruit. Elke CMR wordt via PDF.co losgeknipt en als `CMR_<order>_Lesli<nr>.pdf` in het dossier van die order gezet.\n\n**modus** in Configuratie: `proef` = alles behalve uploaden en labelen; `live` = uploaden + label succesvol/twijfel/error op de mail.\n\n**Log:** data table \"Knufing CMR log (live)\". Een CMR die al in een dossier staat, wordt niet opnieuw geüpload. Label verwijderen = mail opnieuw laten verwerken.",
  [handmatig, schema, config],
  { color: 4 }
);

export default workflow('knufing-cmr-lesli', "POD - Knufing CMR's Lesli naar MendriX-dossier (LIVE)")
  .add(handmatig)
  .to(config)
  .add(schema)
  .to(config)
  .add(config)
  .to(login
    .to(eerder)
    .to(mails)
    .to(nieuweMails)
    .to(bijlagen)
    .to(pdfKlaar)
    .to(heeftPdf
      .onTrue(claude
        .to(cmrsBepalen)
        .to(orderZoeken)
        .to(knippen
          .onTrue(groeperen
            .to(pdfcoUpload)
            .to(pdfcoSplit)
            .to(delenKoppelen)
            .to(geknipt
              .onTrue(download
                .to(cmrKlaar)
                .to(uploaden
                  .onTrue(uploadMendrix.to(uploadResultaat).to(logResultaat))
                  .onFalse(logResultaat)))
              .onFalse(logResultaat)))
          .onFalse(logResultaat)))
      .onFalse(geenPdf.to(logResultaat))))
  .add(config)
  .to(labelenLive.onTrue(resultatenRun.to(labelBepalen).to(labelZetten)))
  .add(uitleg)
  .group('Mails en bijlagen', [eerder, mails, nieuweMails, bijlagen, pdfKlaar], { description: 'Nieuwe mails met PDF uit map Knufing CMR (pod@) ophalen' })
  .group('Herkennen en order zoeken', [claude, cmrsBepalen, orderZoeken], { description: 'Claude leest het Lesli-nummer per CMR; SOAP zoekt de MendriX-order met dat orderkenmerk' })
  .group('Knippen', [groeperen, pdfcoUpload, pdfcoSplit, delenKoppelen], { description: 'Per bron-PDF alle CMR-pagina\'s in één keer via PDF.co losknippen' })
  .group('Labelen (alleen live)', [resultatenRun, labelBepalen, labelZetten], { description: 'Label succesvol/twijfel/error op de mail zetten' });
