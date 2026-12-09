import { workflow, node, trigger } from '@n8n/workflow-sdk';

// Formulier (alleen lezen): orders in MendriX LIVE met voertuig 99999 UITBESTEDEN (intern Id 133)
// binnen een periode, met per order de uitvoerder (plan-uitvoerder op de taken met dat voertuig).
// MendriX-filter: TEoFilterOrdersNormal.VehicleId (niet in de openbare documentatie, wel werkend).

const formulier = trigger({
  type: 'n8n-nodes-base.formTrigger',
  version: 2.3,
  config: {
    name: 'Periode kiezen',
    parameters: {
      authentication: 'n8nUserAuth',
      formTitle: 'MendriX LIVE: orders UITBESTEDEN (99999)',
      formDescription: 'Alleen lezen. Zoekt orders met een taak op voertuig 99999 UITBESTEDEN in de periode, met de uitvoerder. Leeg = vandaag.',
      formFields: {
        values: [
          { fieldLabel: 'Van', fieldName: 'van', fieldType: 'date', requiredField: false },
          { fieldLabel: 'Tot en met', fieldName: 'tot', fieldType: 'date', requiredField: false },
        ],
      },
      responseMode: 'lastNode',
      options: { appendAttribution: false, buttonLabel: 'Zoeken', path: 'mendrix-uitbesteden' },
    },
  },
});

const configuratie = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Configuratie',
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'vid', name: 'voertuigId', value: '133', type: 'string' },
          { id: 'soap', name: 'soapUrl', value: 'http://connection.roemaat.nl:5564/soap/ICustomLinkSoap', type: 'string' },
          { id: 'su', name: 'soapUser', value: 'VUL_IN', type: 'string' },
          { id: 'sp', name: 'soapPwd', value: 'VUL_IN', type: 'string' },
          { id: 'van', name: 'van', value: "={{ ($json.van || $now.setZone('Europe/Amsterdam').toFormat('yyyy-MM-dd')).slice(0, 10) }}", type: 'string' },
          { id: 'tot', name: 'tot', value: "={{ ($json.tot || $json.van || $now.setZone('Europe/Amsterdam').toFormat('yyyy-MM-dd')).slice(0, 10) }}", type: 'string' },
        ],
      },
    },
  },
});

const zoeken = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Orders UITBESTEDEN zoeken',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// Alleen lezen: order-IDs op voertuig 99999 (VehicleId-filter), volledige orders, uitvoerders met naam.
const c = $('Configuratie').first().json;
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const call = async inner => {
  const envelope = '<?xml version="1.0" encoding="utf-8"?>' +
    '<SOAP-ENV:Envelope xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" SOAP-ENV:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    '<SOAP-ENV:Header><h:TAuthenticationHeader xmlns:h="urn:UCoSoapDispatcherBase">' +
    '<UserName>' + esc(c.soapUser) + '</UserName><Password>' + esc(c.soapPwd) + '</Password>' +
    '</h:TAuthenticationHeader></SOAP-ENV:Header>' +
    '<SOAP-ENV:Body><m:ExecuteRequest xmlns:m="urn:UCoSoapDispatcherCustomLink-ICustomLinkSoap">' +
    '<ARequest xsi:type="xsd:string">' + esc('<?xml version="1.0" encoding="windows-1252"?>' + inner) + '</ARequest>' +
    '</m:ExecuteRequest></SOAP-ENV:Body></SOAP-ENV:Envelope>';
  const raw = String(await this.helpers.httpRequest({
    method: 'POST', url: c.soapUrl, body: envelope, timeout: 60000,
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '"urn:UCoSoapDispatcherCustomLink-ICustomLinkSoap#ExecuteRequest"' }
  }));
  const ret = raw.match(/<return[^>]*>([\\s\\S]*?)<\\/return>/);
  if (!ret) {
    const fault = raw.match(/<faultstring[^>]*>([\\s\\S]*?)<\\/faultstring>/);
    throw new Error(fault ? 'SOAP fault: ' + fault[1] : 'Geen geldig SOAP-antwoord: ' + raw.slice(0, 300));
  }
  const payload = unescapeXml(ret[1]);
  if (payload.includes('TEoCustomLinkException')) {
    throw new Error('MendriX: ' + unescapeXml((payload.match(/<ExceptionMessage>([\\s\\S]*?)<\\/ExceptionMessage>/) || [])[1] || payload.slice(0, 300)));
  }
  return payload;
};
const tag = (block, name) => unescapeXml((String(block ?? '').match(new RegExp('<' + name + '(?:\\\\s[^>]*)?>([^<]*)</' + name + '>')) || [])[1] || '').trim();
const section = (block, name) => (String(block ?? '').match(new RegExp('<' + name + '[\\\\s>][\\\\s\\\\S]*?</' + name + '>')) || [])[0] || '';
const keyId = (block, name) => tag(section(block, name), 'Id') || tag(block, name);
const geldig = d => d && !d.startsWith('1899');

// 1. Order-IDs met een taak op het uitbestedingsvoertuig in de periode.
const idsP = await call('<EoCustomLinkRequestOrdersNormalIds Type="TEoCustomLinkRequestOrdersNormalIds"><Nested>False</Nested>' +
  '<Filter Type="TEoFilterOrdersNormal"><PeriodBegin>' + c.van + 'T00:00:00</PeriodBegin><PeriodEnd>' + c.tot + 'T23:59:59</PeriodEnd>' +
  '<ClientNo>-1</ClientNo><OperatorId>-1</OperatorId><IgnShowAlways>True</IgnShowAlways><OrderPrdSet>fsopTaskAll</OrderPrdSet>' +
  '<VehicleId>' + esc(c.voertuigId) + '</VehicleId></Filter></EoCustomLinkRequestOrdersNormalIds>');
const ids = [...new Set([...idsP.matchAll(/<EoKeyInt[^>]*>\\s*<Id>(-?\\d+)<\\/Id>/g)].map(m => m[1]))];
if (!ids.length) return [{ json: { van: c.van, tot: c.tot, aantal: 0, orders: [] } }];

// 2. Volledige orders (per 10) en taken op voertuig 133 uitlezen.
const batches = [];
for (let i = 0; i < ids.length; i += 10) batches.push(ids.slice(i, i + 10));
const antwoorden = [];
for (let i = 0; i < batches.length; i += 4) {
  antwoorden.push(...await Promise.all(batches.slice(i, i + 4).map(b => call('<EoCustomLinkRequestOrdersNormal Type="TEoCustomLinkRequestOrdersNormal"><Nested>False</Nested>' +
    '<Filter Type="TEoFilterOrdersNormal"><KeysExplicitAsCsv>' + b.join(',') + '</KeysExplicitAsCsv></Filter></EoCustomLinkRequestOrdersNormal>'))));
}
const orders = [];
for (const p of antwoorden) {
  for (const o of p.match(/<EoOrderMx[\\s>][\\s\\S]*?<\\/EoOrderMx>/g) || []) {
    const taken = (o.match(/<EoTaskMx[\\s>][\\s\\S]*?<\\/EoTaskMx>/g) || []).map(raw => {
      const t = raw.replace(/<(Address|Connectivity|Completion|GoodsToTasks)[\\s>][\\s\\S]*?<\\/\\1>/g, '');
      const adres = section(raw, 'Address');
      const venster = geldig(tag(section(t, 'Planned'), 'DateTimeBegin')) ? section(t, 'Planned') : section(t, 'Requested');
      return {
        type: tag(t, 'TaskTypeIdEx') || tag(t, 'TaskTypeId'),
        voertuig: keyId(t, 'VehicleId'),
        uitvoerderId: keyId(t, 'OperatorId'),
        datum: tag(venster, 'DateTimeBegin').slice(0, 16).replace('T', ' '),
        plaats: [tag(adres, 'Name'), tag(adres, 'Place')].filter(Boolean).join(', ')
      };
    });
    const uit = taken.filter(t => t.voertuig === String(c.voertuigId));
    if (!uit.length) continue;
    orders.push({
      orderId: keyId(o, 'OrderId'),
      referentie: tag(o, 'Reference'),
      uitvoerderIds: [...new Set(uit.map(t => t.uitvoerderId).filter(v => v && v !== '0' && v !== '-1'))],
      laden: (taken.find(t => t.type === '1') || taken[0] || {}).plaats || '',
      lossen: (taken.filter(t => t.type === '2').pop() || taken[taken.length - 1] || {}).plaats || '',
      datum: uit[0].datum
    });
  }
}

// 3. Namen van de uitvoerders. In MendriX zijn uitvoerders medewerkers (categorie "u"): RequestEmployees.
const namen = {};
let namenFout = '';
const alleIds = [...new Set(orders.flatMap(o => o.uitvoerderIds))];
try {
  for (let i = 0; i < alleIds.length; i += 50) {
    const p = await call('<EoCustomLinkRequestEmployees Type="TEoCustomLinkRequestEmployees"><Nested>False</Nested>' +
      '<Filter Type="TEoFilterEmployees"><Active>fsActiveBoth</Active><Administration>-2</Administration>' +
      '<KeysExplicitAsCsv>' + alleIds.slice(i, i + 50).join(',') + '</KeysExplicitAsCsv></Filter></EoCustomLinkRequestEmployees>');
    for (const b of p.match(/<EoEmployeeMx[\\s>][\\s\\S]*?<\\/EoEmployeeMx>/g) || []) {
      const kop = b.replace(/<(AddressHome|ConnectivityHome|ConnectivityWork|Permissions)[\\s>][\\s\\S]*?<\\/\\1>/g, '');
      const id = keyId(kop, 'EmployeeId');
      if (id) namen[id] = { nummer: tag(kop, 'Number'), naam: tag(kop, 'Name') || tag(kop, 'Notes') };
    }
  }
} catch (e) { namenFout = 'Namen niet opgehaald: ' + e.message; }

for (const o of orders) {
  o.uitvoerder = o.uitvoerderIds.map(id => namen[id] ? namen[id].naam + (namen[id].nummer ? ' (' + namen[id].nummer + ')' : '') : 'Id ' + id).join(', ') || '(geen uitvoerder gepland)';
}
orders.sort((a, b) => a.datum.localeCompare(b.datum));
return [{ json: { van: c.van, tot: c.tot, aantal: orders.length, orders, namenFout } }];`,
    },
  },
});

const resultaat = node({
  type: 'n8n-nodes-base.form',
  version: 2.3,
  config: {
    name: 'Resultaat tonen',
    parameters: {
      operation: 'completion',
      respondWith: 'text',
      completionTitle: 'Orders UITBESTEDEN',
      completionMessage: "={{ $json.aantal + ' order(s) van ' + $json.van + ' t/m ' + $json.tot + '\\n\\n' + $json.orders.map(o => o.orderId + ' | ' + o.datum + ' | ' + (o.referentie || '-') + ' | ' + o.laden + ' -> ' + o.lossen + ' | ' + o.uitvoerder).join('\\n') }}",
    },
  },
});

export default workflow('mendrix-orders-uitbesteden', 'MendriX LIVE - Orders UITBESTEDEN (99999) zoeken (formulier, alleen lezen)')
  .add(formulier)
  .to(configuratie)
  .to(zoeken)
  .to(resultaat);
