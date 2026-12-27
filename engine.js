/* Planning engine: pure functions, no page access. Money in rupees, rates as fractions. */
{
const R = globalThis.RULES || require('./rules.js');
const PATHS = 1000, MAX_MONTHS = 900;

/* ---------- Income tax ---------- */
const slabTax = (x, slabs) => { let t = 0, lo = 0; for (const [hi, r] of slabs) { if (x > lo) t += (Math.min(x, hi) - lo) * r; lo = hi; } return t; };
const slabRate = (x, slabs) => slabs.find(([hi]) => x <= hi)[1];

function taxOn(taxable, reg, slabs) {
  const base = x => {
    const t = slabTax(x, slabs);
    if (x <= reg.rebateUpTo) return 0;
    return reg.marginalRelief ? Math.min(t, x - reg.rebateUpTo) : t;
  };
  let t = base(taxable), sur = 0;
  for (let i = 0; i < reg.surcharge.length; i++) {
    const [from, rate] = reg.surcharge[i];
    if (taxable <= from) break;
    const before = i ? reg.surcharge[i - 1][1] : 0;
    sur = rate;
    t = Math.min(base(taxable) * (1 + rate), base(from) * (1 + before) + taxable - from);
  }
  const marginal = taxable <= reg.rebateUpTo ? 0 : slabRate(taxable, slabs) * (1 + sur) * (1 + R.cess);
  return { taxable, tax: Math.round(t * (1 + R.cess)), marginal };
}

function incomeTax(p) {
  const std = p.work === 'self' ? 0 : 1, o = R.oldRegime;
  const slabs = p.age >= 80 ? o.slabs.superSenior : p.age >= 60 ? o.slabs.senior : o.slabs.base;
  const ded = Math.min(p.c80, o.caps.c80) + Math.min(p.nps, o.caps.nps) + p.health80d + p.hra + Math.min(p.homeLoan, o.caps.homeLoan);
  const nw = taxOn(Math.max(0, p.gross - std * R.newRegime.standardDeduction), R.newRegime, R.newRegime.slabs);
  const oldAt = d => taxOn(Math.max(0, p.gross - std * o.standardDeduction - d), o, slabs);
  const old = oldAt(ded);
  let breakEven = null;                       // deductions at which the old regime matches the new
  for (let d = 0; d <= 15e5; d += 5000) if (oldAt(d).tax <= nw.tax) { breakEven = d; break; }
  const better = old.tax < nw.tax ? 'old' : 'new';
  return { new: nw, old, better, saving: Math.abs(old.tax - nw.tax), deductions: ded, breakEven, marginal: (better === 'old' ? old : nw).marginal };
}

/* ---------- After-tax returns ---------- */
const gainNet = (r, years) => Math.pow((Math.pow(1 + r, years) - 1) * (1 - R.ltcg.rate * (1 + R.cess)) + 1, 1 / years) - 1;

function products(p, a, marginal) {
  const ok = { girl: p.girl, salaried: p.work === 'salaried', senior: p.age >= 60 };
  return R.products.map(x => {
    const gross = x.kind ? a[{ eq: 'equity', gold: 'gold', debt: 'debt' }[x.kind]] / 100 : x.rate;
    const net = x.tax === 'free' ? gross : x.tax === 'slab' ? gross * (1 - marginal) : gainNet(gross, 10);
    return { ...x, gross, net, real: (1 + net) / (1 + a.inflation / 100) - 1, open: x.only ? !!ok[x.only] : true };
  }).sort((m, n) => n.net - m.net);
}

/* ---------- Asset mix ---------- */
const CURVE = [[3, 0], [5, 25], [7, 45], [10, 65], [15, 80]];
const lerp = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return pts.at(-1)[1]; };
const riskCap = p => Math.max(20, { sell: 30, some: 50, hold: 70, buy: 80 }[p.risk] - (p.work === 'self' ? 10 : 0));

function mixAt(yearsLeft, cap, retire) {
  let eq = Math.min(cap, lerp(CURVE, yearsLeft));
  if (retire) eq = Math.max(eq, Math.min(cap, 35));       // retirement money must last decades after the date
  const gold = Math.min(100 - eq, retire ? 10 : lerp([[5, 0], [7, 10]], yearsLeft));
  return { eq, gold, debt: 100 - eq - gold };
}

/* Yearly raises in savings run at the chosen rate for 15 years, then only keep pace with prices.
   Compounding a big raise for a whole career would make distant goals look far too easy. */
const RAISE_YEARS = 15;
const raiser = (step, inf) => y => Math.pow(1 + step, Math.min(y, RAISE_YEARS)) * Math.pow(1 + Math.min(step, inf), Math.max(0, y - RAISE_YEARS));

/* ---------- Simulation ---------- */
let Z = null;
function shocks() {
  if (Z) return Z;
  let s = 20261227;
  const u = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Z = [0, 1, 2].map(() => new Float32Array(PATHS * MAX_MONTHS));
  for (const z of Z) for (let i = 0; i < z.length; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - u())), th = 2 * Math.PI * u(); z[i] = r * Math.cos(th); z[i + 1] = r * Math.sin(th); }
  return Z;
}

/* G = value of ₹1 invested today; B = value of ₹1 a month from month `start`, raised by `step` a year.
   Final wealth is linear in both, so one run answers "what is the chance" and "how much a month". */
function simulate({ years, mix, ret, a, start = 0, step = 0, raise = y => Math.pow(1 + step, y) }) {
  const [ze, zd, zg] = shocks(), n = Math.min(MAX_MONTHS, Math.round(years * 12));
  const mu = [ret.eq, ret.debt, ret.gold].map(r => Math.log(1 + r) / 12), sd = [a.volEquity, a.volDebt, a.volGold].map(v => v / 100 / Math.sqrt(12));
  let g = new Float64Array(PATHS).fill(1), b = new Float64Array(PATHS);
  const G = [g.slice()], B = [b.slice()];
  for (let m = 0; m < n; m++) {
    const w = mix((n - m) / 12), c = m >= start ? raise(Math.floor((m - start) / 12)) : 0, o = m * PATHS;
    for (let i = 0; i < PATHS; i++) {
      const r = (w.eq * Math.exp(mu[0] + sd[0] * ze[o + i]) + w.debt * Math.exp(mu[1] + sd[1] * zd[o + i]) + w.gold * Math.exp(mu[2] + sd[2] * zg[o + i])) / 100;
      g[i] *= r; b[i] = (b[i] + c) * r;
    }
    if ((m + 1) % 12 === 0 || m === n - 1) { G.push(g.slice()); B.push(b.slice()); }
  }
  return { G, B, g, b };
}
const quantile = (arr, q) => { const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };

/* Plain compounding at the assumed returns, for "what does this habit cost" figures */
function steady({ years, mix, ret, start = 0, step = 0, raise = y => Math.pow(1 + step, y) }) {
  let v = 0; const n = Math.round(years * 12);
  for (let m = 0; m < n; m++) { const w = mix((n - m) / 12); v = (v + (m >= start ? raise(Math.floor((m - start) / 12)) : 0)) * Math.pow(1 + (w.eq * ret.eq + w.debt * ret.debt + w.gold * ret.gold) / 100, 1 / 12); }
  return v;
}

/* ---------- Foundations: starter buffer, costly debt, full buffer ---------- */
function foundations(p, netEquity) {
  const surplus = Math.max(0, p.takeHome - p.spend), months = p.age >= p.retireAge ? 12 : p.work === 'self' ? 9 : 6;
  const payFirst = p.debt > 0 && p.debtRate / 100 >= netEquity;
  let cash = p.cash, debt = payFirst ? p.debt : 0, m = 0, interest = 0;
  const starter = p.spend, full = p.spend * months;
  const keep = Math.min(cash, starter), pay = Math.min(cash - keep, debt);
  debt -= pay; cash -= pay;
  const out = { surplus, months, payFirst, full, starter, cashNow: p.cash, paidNow: pay, debtMonths: 0, starterMonths: 0, bufferMonths: 0, lump: 0, excess: 0, stuck: false };
  const run = (done, act) => { let k = 0; while (!done()) { if (m >= 360 || surplus <= 0) { out.stuck = true; break; } act(); m++; k++; } return k; };
  const accrue = () => { const i = debt * p.debtRate / 1200; interest += i; debt += i; };
  out.starterMonths = run(() => cash >= starter - 1, () => { accrue(); cash += surplus; });
  if (debt > 0 && cash > starter) { const x = Math.min(debt, cash - starter); debt -= x; cash -= x; }
  out.debtMonths = run(() => debt <= 1, () => { accrue(); const x = Math.min(debt, surplus); debt -= x; cash += surplus - x; });
  out.bufferMonths = run(() => cash >= full - 1, () => { cash += surplus; });
  out.start = m; out.interest = interest; out.debtLeft = debt; out.bufferLeft = Math.max(0, full - cash);
  if (m === 0) out.lump = Math.max(0, cash - full); else out.excess = Math.max(0, cash - full);
  return out;
}

/* ---------- The plan ---------- */
function plan(s) {
  const p = s.profile, a = { ...R.assume, ...s.assume }, conf = a.confidence / 100, inf = a.inflation / 100, step = p.stepUp / 100, raise = raiser(step, inf);
  const tax = incomeTax(p), cap = riskCap(p), f = foundations(p, gainNet(a.equity / 100, 10));
  const retired = p.age >= p.retireAge, fdNet = a.debt / 100 * (1 - tax.marginal), pf = 1 + a.pf / 100;
  const rets = (years, retire) => { const n = Math.max(1, years); return { eq: gainNet(a.equity / 100, n), gold: gainNet(a.gold / 100, n), debt: retire ? (.071 + fdNet) / 2 : fdNet }; };

  const corpusAt = retireAge => {                      // rupees needed on the first day of retirement
    const y = Math.max(0, retireAge - p.age), n = Math.max(10, a.planToAge - retireAge), r = rets(n, false), w = mixAt(0, cap, true);
    const net = (w.eq * r.eq + w.debt * r.debt + w.gold * r.gold) / 100, j = (1 + net) / (1 + inf) - 1;
    const first = p.spend * 12 * p.retirePct / 100 * Math.pow(1 + inf, y);
    return first * (Math.abs(j) < 1e-6 ? n : (1 - Math.pow(1 + j, -n)) / j * (1 + j));
  };
  const setup = (g, extra = 0) => {
    const retire = g.type === 'retire', years = Math.max(1, (retire ? p.retireAge - p.age : g.years) + extra);
    const mix = y => mixAt(y, cap, retire), ret = rets(years, retire);
    const target = retire ? corpusAt(p.retireAge + extra) : g.cost * Math.pow(1 + g.inflation / 100, years);
    let fixed = 0;
    if (retire) for (let m = 0; m < years * 12; m++) fixed += p.pfMonthly * raise(Math.floor(m / 12)) * Math.pow(pf, (years * 12 - m) / 12);
    const sim = simulate({ years, mix, ret, a, start: f.start, raise });
    return { retire, years, mix, ret, target, fixed, sim };
  };
  const needFor = (x, saved) => {                     // monthly amount that reaches the target in `conf` of the runs
    if (x.years * 12 <= f.start) return quantile(x.sim.g, 1 - conf) * saved + x.fixed >= x.target ? 0 : Infinity;
    const need = new Float64Array(PATHS);
    for (let i = 0; i < PATHS; i++) need[i] = Math.max(0, (x.target - x.fixed - saved * x.sim.g[i]) / x.sim.b[i]);
    return quantile(need, conf);
  };

  let left = f.stuck ? 0 : f.surplus, lump = f.lump;
  const goals = [];
  for (const g of s.goals) {
    if (g.type === 'retire' && retired) continue;
    const x = setup(g), had = g.type === 'retire' ? p.retireSaved : g.saved;
    const lumpNeed = Math.max(0, (x.target - x.fixed) / quantile(x.sim.g, 1 - conf) - had), add = Math.min(lump, lumpNeed);
    lump -= add;
    const saved = had + add, need = needFor(x, saved), avail = left, give = Number.isFinite(need) ? Math.min(avail, need) : 0;
    left -= give;
    const final = Float64Array.from(x.sim.g, (v, i) => v * saved + x.sim.b[i] * give + x.fixed);
    const chance = final.reduce((n, v) => n + (v >= x.target), 0) / PATHS, short = need > give + 1;
    let later = null;
    if (short) for (let k = 1; k <= 12; k++) { const y = setup(g, k); if (needFor(y, saved) <= avail + 1) { later = k; break; } }
    const fixedAt = y => { if (!x.fixed) return 0; let v = 0; for (let m = 0; m < y * 12; m++) v = (v + p.pfMonthly * raise(Math.floor(m / 12))) * Math.pow(pf, 1 / 12); return v; };
    const path = x.sim.G.map((G, y) => { const w = Float64Array.from(G, (v, i) => v * saved + x.sim.B[y][i] * give), e = fixedAt(y); return { year: y, lo: quantile(w, .1) + e, mid: quantile(w, .5) + e, hi: quantile(w, .9) + e }; });
    const today = quantile(final, 1 - conf) / Math.pow(1 + (x.retire ? inf : g.inflation / 100), x.years);
    goals.push({ id: g.id, name: g.name, type: g.type, years: x.years, target: x.target, targetToday: x.target / Math.pow(1 + (x.retire ? inf : g.inflation / 100), x.years),
      saved, added: add, need, give, chance, short, later, affordToday: today, path, mix: x.mix(Math.max(0, x.years - f.start / 12)), ret: x.ret, mixFn: x.mix });
  }

  /* Retired: spending rises with prices; pension and rent rise too only if the user says so.
     Any costly debt left, and any gap in the safety fund, is paid from the retirement money first. */
  let drawdown = null;
  if (retired) {
    const toAge = Math.max(a.planToAge, p.age + 10), years = toAge - p.age, w = mixAt(0, cap, true), ret = rets(years, false);
    const money = p.retireSaved + lump, paidDebt = Math.min(money, f.debtLeft), toBuffer = Math.min(money - paidDebt, f.bufferLeft), corpus = money - paidDebt - toBuffer;
    lump = 0;
    const grow = y => Math.pow(1 + inf, y), income = y => p.takeHome * (p.incomeRises ? grow(y) : 1), flow = y => Math.max(0, p.spend * grow(y) - income(y));
    const run = raise => simulate({ years, mix: () => w, ret, a, raise }), sim = run(flow), up = run(grow), inc = run(income), gap = Math.max(0, p.spend - p.takeHome);
    const safe = Math.max(p.takeHome, quantile(Float64Array.from(sim.g, (g, i) => (corpus * g + inc.b[i]) / up.b[i]), 1 - conf));   // total monthly spending, today's rupees
    const chance = sim.g.reduce((n, g, i) => n + (corpus * g >= sim.b[i]), 0) / PATHS;
    const path = sim.G.map((G, y) => { const v = Float64Array.from(G, (g, i) => Math.max(0, corpus * g - sim.B[y][i])); return { year: y, lo: quantile(v, .1), mid: quantile(v, .5), hi: quantile(v, .9) }; });
    const near = Math.min(corpus, (flow(0) + flow(1)) * 12), growth = Math.min(corpus - near, corpus * (w.eq + w.gold) / 100), steadyPot = corpus - near - growth;
    drawdown = { years, toAge, gap, corpus, paidDebt, toBuffer, safe, chance, path, mix: w, buckets: { near, steady: steadyPot, scss: p.age >= 60 ? Math.min(R.scssLimit, steadyPot) : 0, growth } };
  }

  const invest = goals.reduce((t, g) => { for (const k of ['eq', 'debt', 'gold']) t[k] += g.give * g.mix[k] / 100; t.total += g.give; return t; }, { eq: 0, debt: 0, gold: 0, total: 0 });
  const prod = products(p, a, tax.marginal);
  const multiple = Math.max(0, Math.min(p.age < 45 ? 12 : 8, p.retireAge - p.age));   // never more than the working years left
  const need = { multiple, term: p.dependants > 0 && !retired ? Math.max(0, p.gross * multiple + p.debt - p.termCover) : 0, health: Math.max(0, 10e5 - p.healthCover) };
  return { profile: p, assume: a, tax, cap, foundations: f, retired, goals, drawdown, invest, spare: left, idle: lump, products: prod, cover: need, overspend: Math.max(0, p.spend - p.takeHome), step, raise };
}

const api = { plan, incomeTax, taxOn, products, foundations, mixAt, riskCap, simulate, steady, quantile, gainNet, raiser };
globalThis.ENGINE = api;
if (typeof module !== 'undefined') module.exports = api;
}
