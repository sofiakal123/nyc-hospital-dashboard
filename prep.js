// HOW TO RUN: open https://health.data.ny.gov, press F12, click "Console",
// paste this whole file, press Enter, and wait about a minute.

// 1. DOWNLOAD ---------------------------------------------------------------
const get = async (dataset, query) => {
  const url = `/resource/${dataset}.json?` + new URLSearchParams({ $limit: 50000, ...query });
  const res = await fetch(url);
  if (!res.ok) throw new Error(dataset + ': ' + (await res.text()));
  return res.json();
};
const inNYC = "hospital_county in ('Bronx','Kings','Manhattan','Queens','Richmond')";
const PATIENTS = { 2016: ['gnzp-ekau', 'facility_id'], 2021: ['tg3i-cinn', 'permanent_facility_id'] };

async function download(year) {
  const [set, idCol] = PATIENTS[year];
  // one row per hospital + admission type + patient ZIP area
  const origin = await get(set, { $select: `hospital_county as boro,${idCol} as id,type_of_admission as type,zip_code_3_digits as zip,count(*) as n`, $where: inNYC, $group: `hospital_county,${idCol},type_of_admission,zip_code_3_digits` });
  const payer = await get(set, { $select: `${idCol} as id,payment_typology_1 as payer,count(*) as n`, $where: inNYC, $group: `${idCol},payment_typology_1` });
  const ids = [...new Set(origin.map((r) => String(+r.id)))];
  const list = '(' + ids.map((i) => `'${i}'`).join(',') + ')';
  // one row per hospital + diagnosis group (drg) + how sick the patients were (sev)
  const cost = await get('7dtz-qxmr', { $select: 'pfi as id,apr_drg_code as drg,apr_severity_of_illness_code as sev,discharges as n,mean_cost as cost,mean_charge as charge', $where: `year=${year} and pfi in ${list}` });
  return { origin, payer, cost, list };
}

// 2. MAKE COSTS FAIR TO COMPARE ----------------------------------------------
// A hospital that treats sicker people costs more. So for each hospital we ask:
// what did it spend, divided by what the SAME patients would cost at the city average?
function fairPrices(rows) {
  const city = {}, hosp = {};
  let n = 0, cost = 0, charge = 0;
  for (const r of rows) {
    const c = (city[+r.drg + '|' + r.sev] ??= { n: 0, cost: 0, charge: 0 });
    c.n += +r.n; c.cost += r.n * r.cost; c.charge += r.n * r.charge;
    n += +r.n; cost += r.n * r.cost; charge += r.n * r.charge;
  }
  for (const r of rows) {
    const c = city[+r.drg + '|' + r.sev];
    const h = (hosp[r.id] ??= { n: 0, cost: 0, charge: 0, expCost: 0, expCharge: 0 });
    h.n += +r.n; h.cost += r.n * r.cost; h.charge += r.n * r.charge;
    h.expCost += (r.n * c.cost) / c.n; h.expCharge += (r.n * c.charge) / c.n;
  }
  return Object.entries(hosp).map(([id, h]) => ({
    id, n: h.n,
    cost: Math.round((h.cost / h.expCost) * (cost / n)),
    charge: Math.round((h.charge / h.expCharge) * (charge / n)),
  }));
}

// 3. WHO COMES, AND FROM WHERE -----------------------------------------------
const HOME_ZIPS = { Manhattan: ['100', '101', '102'], Richmond: ['103'], Bronx: ['104'], Kings: ['112'], Queens: ['111', '113', '114', '116'] };
function patients({ origin, payer }, id) {
  // "Elective" = planned in advance, so the patient had time to choose a hospital
  const planned = origin.filter((r) => String(+r.id) === id && r.type === 'Elective' && r.zip);
  const total = d3sum(planned), away = d3sum(planned.filter((r) => !HOME_ZIPS[r.boro].includes(r.zip)));
  const pay = payer.filter((r) => String(+r.id) === id);
  return {
    boro: origin.find((r) => String(+r.id) === id)?.boro,
    planned: total,
    outside: total >= 100 ? +((100 * away) / total).toFixed(1) : '',
    medicaid: +((100 * d3sum(pay.filter((r) => r.payer === 'Medicaid'))) / d3sum(pay)).toFixed(1),
  };
}
function d3sum(rows) { return rows.reduce((t, r) => t + +r.n, 0); }

// 4. JOIN IT ALL ON THE HOSPITAL ID -------------------------------------------
const SPECIALTY = ['1175', '1453']; // Calvary (end-of-life care), Memorial (cancer only)
const PROCEDURES = { birth: 560, csection: 540, knee: 326, appendix: 234, chestpain: 203, heartfailure: 194 };
async function build() {
  const out = {};
  for (const year of [2016, 2021]) {
    const d = await download(year);
    const hf = {}; // general hospitals = treated at least 30 heart failure patients
    for (const r of d.cost) if (+r.drg === 194) hf[r.id] = (hf[r.id] || 0) + +r.n;
    const rows = fairPrices(d.cost.filter((r) => hf[r.id] >= 30 && !SPECIALTY.includes(r.id)));
    if (year === 2016) {
      const readmit = await get('amqp-cz9w', { $where: `discharge_year=2016 and pfi in ${d.list}` });
      out.y2016 = rows.map((h) => ({ ...h, readmit: +readmit.find((r) => r.pfi === h.id)?.risk_adjusted_ppr_rate, ...patients(d, h.id) }));
    } else {
      const death = await get('ba3n-bkk4', { $where: `year=2021 and iqi_code='IQI91'` });
      const safety = await get('jjir-cuty', { $where: `year=2021 and psi_code='PSI90'` });
      const pick = (set, id) => { const r = set.find((x) => String(+x.facility_id) === id) || {}; return [+r.composite_measure, +r.lower_95ci, +r.upper_95ci, r.compare_to_state]; };
      out.y2021 = rows.map((h) => ({ ...h, death: pick(death, h.id), safety: pick(safety, h.id), ...patients(d, h.id) }));
      out.prices = Object.fromEntries(Object.entries(PROCEDURES).map(([name, drg]) => [name, fairPrices(d.cost.filter((r) => +r.drg === drg)).filter((h) => h.n >= 20)]));
    }
  }
  return out;
}
window.result = 'working...';
build().then((r) => { window.result = r; console.log(r); }, (e) => { window.result = String(e); console.error(e); });
