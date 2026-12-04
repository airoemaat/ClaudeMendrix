// n8n Code node "Diensten ophalen" (Run once for all items).
// Haalt de geplande diensten uit Tamigo (GET /v2/shifts/) per maand op, omdat
// Tamigo maximaal ~2 maanden per aanvraag toestaat, en maakt er per medewerker
// per werkdag één regel van:
//   plan[EmployeeId][yyyy-MM-dd] = "07:00-15:30"   ingepland (eerste begin – laatste eind)
//   plan[EmployeeId][yyyy-MM-dd] = "rv"            alleen 'Roostervrij' ingepland
// Afwezigheidsdiensten (Verlof, Ziek, …; IsProductive = false) tellen niet als ingepland:
// die staan al in het verlof. Wie op een werkdag niets heeft, is niet ingepland.

const token = $('Tamigo inloggen').first().json.SessionToken;
const start = $today.minus({ months: 1 }).startOf('month');
const end = $today.plus({ months: 3 }).endOf('month');

const ranges = [];
for (let m = start; m <= end; m = m.plus({ months: 1 })) {
  const last = m.endOf('month') < end ? m.endOf('month') : end;
  ranges.push([m.toFormat('dd-MM-yyyy'), last.toFormat('dd-MM-yyyy')]);
}

const fetchRange = async ([from, to]) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await this.helpers.httpRequest({
        method: 'GET',
        url: 'https://api.tamigo.com/v2/shifts/',
        qs: { from, to, departmentId: '' },
        headers: { 'x-tamigo-token': token, Accept: 'application/json' },
        json: true,
        timeout: 120000,
      });
      return Array.isArray(res) ? res : [];
    } catch (e) {
      if (attempt >= 3) throw new Error(`Diensten ${from} t/m ${to} ophalen mislukt: ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
};

const lists = await Promise.all(ranges.map(fetchRange));

const hm = (s) => String(s || '').slice(11, 16); // "2026-12-04T07:00:00" -> "07:00"
const tmp = {}; // id -> date -> {b, e, rv}
let count = 0;
for (const list of lists) {
  for (const x of list) {
    if (!x || !x.EmployeeId || !x.StartDateTime) continue;
    if (x.IsProductive === false) continue; // verlof/ziek-dienst: staat al in het verlof
    const day = String(x.StartDateTime).slice(0, 10);
    const wd = new Date(day + 'T12:00:00Z').getUTCDay();
    if (wd === 0 || wd === 6) continue; // overzicht toont ma t/m vr
    count++;
    const p = ((tmp[x.EmployeeId] ||= {})[day] ||= { b: null, e: null, rv: false, work: false });
    const act = String(x.ShiftActivityName || '').trim().toLowerCase();
    if (act === 'roostervrij') { p.rv = true; continue; }
    p.work = true;
    const b = hm(x.StartDateTime), e = hm(x.EndDateTime);
    if (b && (!p.b || b < p.b)) p.b = b;
    const nextDay = String(x.EndDateTime || '').slice(0, 10) > day; // dienst loopt door na middernacht
    if (e && (!p.e || nextDay || e > p.e)) p.e = e;
  }
}

const plan = {};
for (const [id, days] of Object.entries(tmp)) {
  plan[id] = {};
  for (const [day, p] of Object.entries(days)) {
    plan[id][day] = p.work ? `${p.b || ''}-${p.e || ''}` : 'rv';
  }
}

return [{
  json: {
    planFrom: start.toFormat('yyyy-MM-dd'),
    planTo: end.toFormat('yyyy-MM-dd'),
    diensten: count,
    medewerkersIngepland: Object.keys(plan).length,
    plan,
  },
}];
