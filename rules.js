/* Every rate, slab and limit the planner uses. Update this file, not the engine.
   Small savings rates reset each quarter; tax rules change with the Budget (1 February). */
{
const RULES = {
  asOf: [2026, 11, 27]              /* year, month counted from 0, day */,
  smallSavingsTo: [2026, 11, 31],     /* last day the PPF, SCSS, Sukanya and NSC rates below apply */
  taxTo: [2027, 2, 31],               /* last day of tax year 2026-27 */
  cess: 0.04,
  newRegime: {
    slabs: [[4e5, 0], [8e5, .05], [12e5, .10], [16e5, .15], [20e5, .20], [24e5, .25], [Infinity, .30]],
    standardDeduction: 75000, rebateUpTo: 12e5, marginalRelief: true,
    surcharge: [[50e5, .10], [1e7, .15], [2e7, .25]]
  },
  oldRegime: {
    slabs: { base: [[2.5e5, 0], [5e5, .05], [10e5, .20], [Infinity, .30]],
             senior: [[3e5, 0], [5e5, .05], [10e5, .20], [Infinity, .30]],
             superSenior: [[5e5, 0], [10e5, .20], [Infinity, .30]] },
    standardDeduction: 50000, rebateUpTo: 5e5, marginalRelief: false,
    surcharge: [[50e5, .10], [1e7, .15], [2e7, .25], [5e7, .37]],
    caps: { c80: 1.5e5, nps: 50000, homeLoan: 2e5 }
  },
  ltcg: { rate: .125, exempt: 1.25e5 },
  employerNps: .14,
  scssLimit: 30e5,
  ppfLimit: 1.5e5,
  /* tax: slab = interest taxed yearly at your slab; free = exempt; gain = 12.5% on the gain at sale */
  products: [                                  // name and what: [English, Hindi]
    { id: 'eq',   name: ['Share funds', 'शेयर फंड'],                kind: 'eq',   tax: 'gain', what: ['Big companies; keep for 7+ years', 'बड़ी कंपनियाँ; 7+ साल रखें'] },
    { id: 'ssy',  name: ['Sukanya Samriddhi', 'सुकन्या समृद्धि'],      rate: .082,   tax: 'free', what: ['For a daughter under 10; 21 years', '10 साल से छोटी बेटी के लिए; 21 साल'], only: 'girl' },
    { id: 'epf',  name: ['EPF and VPF', 'EPF और VPF'],            rate: .0825,  tax: 'free', what: ['From your salary; till you retire', 'तनख़्वाह से; रिटायरमेंट तक'], only: 'salaried' },
    { id: 'scss', name: ['Senior Citizens Scheme', 'सीनियर सिटीज़न स्कीम'], rate: .082, tax: 'slab', what: ['Age 60+; 5 years; up to ₹30 lakh', '60+ उम्र; 5 साल; ₹30 लाख तक'], only: 'senior' },
    { id: 'ppf',  name: ['PPF', 'PPF'],                            rate: .071,   tax: 'free', what: ['Tax-free; 15 years; ₹1.5 lakh a year', 'टैक्स-मुक्त; 15 साल; साल में ₹1.5 लाख'] },
    { id: 'gold', name: ['Gold ETF', 'गोल्ड ETF'],                  kind: 'gold', tax: 'gain', what: ['Gold held like a share, not jewellery', 'शेयर की तरह रखा सोना, गहने नहीं'] },
    { id: 'nsc',  name: ['Post office NSC', 'पोस्ट ऑफ़िस NSC'],      rate: .077,   tax: 'slab', what: ['Government certificate; 5 years', 'सरकारी सर्टिफ़िकेट; 5 साल'] },
    { id: 'fd',   name: ['a bank FD', 'बैंक FD'],                   kind: 'debt', tax: 'slab', what: ['Fixed rate; 1 year', 'तय ब्याज; 1 साल'] }
  ],
  /* Planning assumptions. Users can change the first four on the page. */
  assume: { equity: 11, debt: 6.5, gold: 8, pf: 7.5, inflation: 5.5, volEquity: 20, volDebt: 2, volGold: 16, planToAge: 90, confidence: 70 }
};
globalThis.RULES = RULES;
if (typeof module !== 'undefined') module.exports = RULES;
}
