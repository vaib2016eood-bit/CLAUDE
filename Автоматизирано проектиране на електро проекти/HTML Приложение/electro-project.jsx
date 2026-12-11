import React, { useState, useMemo, useRef, useEffect } from "react";

/* ============================================================
   ЕЛЕКТРО-ПРОЕКТ · автоматизация на проектиране част "Електрическа"
   Модул 1: Кабелно оразмеряване (IEC 60364 / БДС HD 60364)
   Архитектурата е модулна — нови дейности се добавят като
   отделни записи в MODULES без промяна по съществуващите.
   ============================================================ */

/* ---------- Справочни данни (индикативни, за проверка спрямо ------
   действащите таблици на стандарта преди реално приложение) -------- */

// Продължителна токова обременимост, мед, метод на полагане C
// (открито върху стена/скара), A. [insulation][брой натоварени жила]
// ─── Обременимост по IEC 60364-5-52 Табл. B.52.2-B.52.5 ────────────────
// Метод на полагане: A1=тръба в изолирана стена, A2=тръба в зидария,
//   B1=тръба на стена/таван, B2=под мазилка, C=открито, D1=изкоп, E/F=въздух
// Медни жила — 2 натоварени жила (Ω) и 3 натоварени жила (φ)
const AMPACITY = {
  PVC: {
    // 2 натоварени жила — метод B2 (под мазилка), база за корекции
    2: { 1.5: 19.5, 2.5: 27, 4: 36, 6: 46, 10: 63, 16: 85, 25: 112, 35: 138, 50: 168, 70: 213, 95: 258, 120: 299, 150: 344, 185: 392, 240: 461 },
    // 3 натоварени жила — метод B2
    3: { 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101, 35: 125, 50: 151, 70: 192, 95: 232, 120: 269, 150: 309, 185: 353, 240: 415 },
  },
  XLPE: {
    2: { 1.5: 26, 2.5: 36, 4: 49, 6: 63, 10: 86, 16: 115, 25: 149, 35: 185, 50: 225, 70: 289, 95: 352, 120: 410, 150: 473, 185: 542, 240: 641 },
    3: { 1.5: 23, 2.5: 32, 4: 42, 6: 54, 10: 75, 16: 100, 25: 127, 35: 158, 50: 192, 70: 246, 95: 298, 120: 346, 150: 395, 185: 450, 240: 538 },
  },
};

// Корекционни фактори за начин на полагане (Cf) — IEC 60364-5-52 Табл. B.52.20
// Умножава базовата обременимост (B2). >1 = по-добро охлаждане, <1 = по-лошо
const K_METHOD = {
  "A1": 0.77, // тръба в изолирана стена
  "A2": 0.77, // многожично в тръба в изолирана стена
  "B1": 0.87, // тръба на стена/таван
  "B2": 1.00, // под мазилка (базов метод)
  "C":  1.15, // директно на стена/таван
  "D1": 1.08, // изкоп (единична кабелна линия)
  "D2": 0.96, // изкоп (многожично в тръба)
  "E":  1.22, // многожично във въздух (свободно)
  "F":  1.31, // едножично във въздух
};

// Al жила — обременимост (≈79% от Cu)
const AMPACITY_AL = {
  PVC: {
    2: { 16: 68, 25: 89, 35: 110, 50: 134, 70: 171, 95: 207, 120: 239, 150: 275, 185: 314, 240: 370 },
    3: { 16: 61, 25: 81, 35: 100, 50: 121, 70: 154, 95: 188, 120: 216, 150: 249, 185: 285, 240: 336 },
  },
  XLPE: {
    2: { 16: 92, 25: 120, 35: 148, 50: 180, 70: 232, 95: 282, 120: 328, 150: 379, 185: 434, 240: 514 },
    3: { 16: 80, 25: 103, 35: 127, 50: 154, 70: 198, 95: 241, 120: 278, 150: 318, 185: 362, 240: 432 },
  },
};

// Съпротивление — Cu (горещо), Al (горещо), Ω/km
const R_OHM_KM    = { 1.5: 14.48, 2.5: 8.71, 4: 5.45, 6: 3.63, 10: 2.16, 16: 1.36, 25: 0.863, 35: 0.627, 50: 0.463, 70: 0.321, 95: 0.232, 120: 0.184, 150: 0.150, 185: 0.121, 240: 0.0929 };
const R_OHM_KM_AL = { 16: 2.22, 25: 1.41, 35: 1.02, 50: 0.754, 70: 0.524, 95: 0.379, 120: 0.300, 150: 0.247, 185: 0.200, 240: 0.153 };
const X_OHM_KM = 0.08; // приблизително реактивно — по-точно: 0.07 изкоп, 0.10 въздух

const SECTIONS    = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240];
const SECTIONS_AL = [16, 25, 35, 50, 70, 95, 120, 150, 185, 240];

// Коефициент за температура на околната среда (въздух) — IEC 60364-5-52 Табл. B.52.14
const K_TEMP = {
  PVC:  { 10: 1.22, 15: 1.17, 20: 1.12, 25: 1.06, 30: 1.0, 35: 0.94, 40: 0.87, 45: 0.79, 50: 0.71, 55: 0.61, 60: 0.50 },
  XLPE: { 10: 1.15, 15: 1.12, 20: 1.08, 25: 1.04, 30: 1.0, 35: 0.96, 40: 0.91, 45: 0.87, 50: 0.82, 55: 0.76, 60: 0.71, 65: 0.65, 70: 0.58 },
};

// Коефициент за групиране — IEC 60364-5-52 Табл. B.52.17 (един слой, допиращи се)
const K_GROUP = { 1: 1.0, 2: 0.85, 3: 0.79, 4: 0.75, 5: 0.73, 6: 0.72, 7: 0.72, 8: 0.71, 9: 0.70 };
// Много групи — допълнителна редукция
const kGroupExtra = (n) => n <= 9 ? (K_GROUP[n] || 0.70) : Math.max(0.50, 0.70 - (n - 9) * 0.01);

// Стандартен ред номинални токове на защитния апарат (In), A
const DEVICE_RATINGS = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000];

/* ------------------------- Помощни функции ------------------------- */

function interp(table, x) {
  const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (x <= keys[0]) return table[keys[0]];
  if (x >= keys[keys.length - 1]) return table[keys[keys.length - 1]];
  for (let i = 0; i < keys.length - 1; i++) {
    if (x >= keys[i] && x <= keys[i + 1]) {
      const t = (x - keys[i]) / (keys[i + 1] - keys[i]);
      return table[keys[i]] + t * (table[keys[i + 1]] - table[keys[i]]);
    }
  }
  return table[keys[keys.length - 1]];
}

// M5 — Числови формати: BG (1 234,56) или INT (1,234.56)
let _numLocale = "bg-BG";
let _decSep = ",";
function setNumLocale(locale) { _numLocale = locale; _decSep = locale === "bg-BG" ? "," : "."; }

function fmt(n, d = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return Number(n).toLocaleString(_numLocale, { minimumFractionDigits: d, maximumFractionDigits: d });
}

/* ─── Toast / Confirm система (замества window.alert + window.confirm) ─── *
 * Глобален singleton: toast(msg, type, dur) и appConfirm(msg) → Promise<bool>
 * Типове: "ok" | "err" | "warn" | "info"
 * Рендира се в <ToastContainer /> монтиран в App.
 * ─────────────────────────────────────────────────────────────────────────*/
let _toastSetFn = null;
let _confirmSetFn = null;

function toast(msg, type = "info", dur = 4000) {
  if (!_toastSetFn) { console.warn("toast:", msg); return; }
  const id = Date.now() + Math.random();
  _toastSetFn((prev) => [...prev, { id, msg, type }]);
  if (dur > 0) setTimeout(() => _toastSetFn((prev) => prev.filter((t) => t.id !== id)), dur);
}

function appConfirm(msg) {
  return new Promise((resolve) => {
    if (!_confirmSetFn) { resolve(window.confirm(msg)); return; }
    _confirmSetFn({ msg, resolve });
  });
}

const TOAST_COLORS = {
  ok:   { bg: "bg-emerald-50 border-emerald-300", icon: "✓", text: "text-emerald-800" },
  err:  { bg: "bg-rose-50 border-rose-300",       icon: "✕", text: "text-rose-800" },
  warn: { bg: "bg-amber-50 border-amber-300",      icon: "⚠", text: "text-amber-800" },
  info: { bg: "bg-blue-50 border-blue-300",        icon: "ℹ", text: "text-blue-800" },
};

function ToastContainer() {
  const [toasts, setToasts] = useState([]);
  const [confirm, setConfirm] = useState(null);
  useEffect(() => { _toastSetFn = setToasts; _confirmSetFn = setConfirm; return () => { _toastSetFn = null; _confirmSetFn = null; }; }, []);
  const dismiss = (id) => setToasts((p) => p.filter((t) => t.id !== id));
  return (
    <>
      {/* Toast stack — горен десен ъгъл */}
      <div className="fixed top-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none" style={{ maxWidth: 380 }}>
        {toasts.map((t) => {
          const c = TOAST_COLORS[t.type] || TOAST_COLORS.info;
          return (
            <div key={t.id} className={`pointer-events-auto flex items-start gap-3 rounded-lg border px-4 py-3 shadow-lg text-sm ${c.bg}`}
              style={{ animation: "toastIn 0.18s ease" }}>
              <span className={`text-base font-bold shrink-0 ${c.text}`}>{c.icon}</span>
              <span className={`flex-1 leading-snug ${c.text}`}>{t.msg}</span>
              <button onClick={() => dismiss(t.id)} className={`shrink-0 text-base leading-none opacity-50 hover:opacity-100 ${c.text}`}>×</button>
            </div>
          );
        })}
      </div>
      {/* Confirm диалог — центриран overlay */}
      {confirm && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => { confirm.resolve(false); setConfirm(null); }}>
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap mb-5">{confirm.msg}</p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => { confirm.resolve(false); setConfirm(null); }}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">Отмени</button>
              <button onClick={() => { confirm.resolve(true); setConfirm(null); }}
                className="rounded-md bg-teal-600 px-5 py-2 text-sm font-medium text-white hover:bg-teal-700">Продължи</button>
            </div>
          </div>
        </div>
      )}
      <style>{`
        @keyframes toastIn{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:none}}
        @media print {
          aside, nav, .no-print, button, input[type=button], input[type=submit] { display: none !important; }
          .print-section { page-break-inside: avoid; }
          body { background: white !important; }
          table { border-collapse: collapse; font-size: 9pt; }
          th, td { border: 0.5pt solid #888; padding: 3pt 5pt; }
          @page { size: A4 landscape; margin: 15mm; }
        }
      `}</style>
    </>
  );
}

/* --------------------- Основно изчисление (ядро) -------------------- */

function calcCable(inp) {
  const {
    mode, power, currentInput, phases, voltage, cosphi,
    insulation = "PVC", ambient = 30, groups = 1, length = 20, duMax = 4,
    material = "Cu",          // "Cu" | "Al"
    method = "B2",            // начин на полагане IEC 60364-5-52
    harmonics3 = 0,           // % 3-та хармоника (за неутрал)
    ik3 = 0, tClear = 0.1,   // за термична проверка на PE
    parallel = 1,             // брой паралелни кабели (разделя Ib)
    flexible = false,         // гъвкав кабел (+15% за съпр.)
  } = inp;
  // Реактивно X по метод на полагане (Ω/km)
  // D1/D2: в земя ≈0.07, въздух E/F: ≈0.10, останало ≈0.08
  const xByMethod = { D1: 0.07, D2: 0.07, E: 0.10, F: 0.10 };
  const X_CABLE = (xByMethod[method] ?? 0.08);

  const cores   = phases === 3 ? 3 : 2;
  const sinphi  = Math.sqrt(Math.max(0, 1 - Math.min(1, cosphi) ** 2));
  const warnings = [];
  const isAl    = material === "Al";

  // 1) Изчислителен ток Ib
  let Ib;
  if (mode === "current") { Ib = currentInput; }
  else if (phases === 3)  { Ib = (power * 1000) / (Math.sqrt(3) * voltage * Math.max(0.1, cosphi)); }
  else                    { Ib = (power * 1000) / (voltage * Math.max(0.1, cosphi)); }
  if (!Ib || Ib <= 0) return { error: "Въведи валидна мощност или ток." };
  const IbPerCable = Ib / Math.max(1, parallel); // ток на един кабел при паралелно

  // 2) Защитен апарат In ≥ IbPerCable (апаратът е за 1 кабел)
  const In = DEVICE_RATINGS.find((r) => r >= IbPerCable) ?? null;
  if (!In) return { error: "Токът надхвърля обхвата на стандартните апарати (>4000 A)." };

  // 3) Корекционни коефициенти — IEC 60364-5-52
  const kTemp   = interp(K_TEMP[insulation], ambient);
  const kGroup  = kGroupExtra(Math.max(1, Math.round(groups)));
  const kMeth   = K_METHOD[method] ?? 1.0;
  const kTotal  = kTemp * kGroup * kMeth;
  const flexFactor = flexible ? 0.85 : 1.0; // гъвкав кабел — по-малко сечение
  if (kTotal < 0.5) warnings.push("Много ниски корекционни коефициенти (k=" + kTotal.toFixed(2) + ") — провери условията на полагане.");

  // 4) Необходима таблична обременимост
  const Ireq = In / (kTotal * flexFactor);

  // 5) Обременимост по материал
  const sections  = isAl ? SECTIONS_AL : SECTIONS;
  const ampTable  = isAl ? AMPACITY_AL[insulation][cores] : AMPACITY[insulation][cores];
  const rTable    = isAl ? R_OHM_KM_AL : R_OHM_KM;

  let chosen = null;
  for (const s of sections) {
    const Ibase = ampTable[s];
    if (Ibase === undefined) continue;
    const Iz = Ibase * kTotal;
    // Координация: Ib ≤ In ≤ Iz (IEC 60364-4-43 §433.1)
    if (Iz < In) continue;
    // ΔU проверка
    const R = (rTable[s] ?? 0.1) / 1000;
    const X = X_CABLE / 1000;
    const factor = cores === 3 ? Math.sqrt(3) : 2;
    const dU     = factor * Ib * length * (R * cosphi + X * sinphi);
    const dUpct  = (dU / voltage) * 100;
    if (dUpct <= duMax) { chosen = { s, Ibase, Iz, dU, dUpct }; break; }
    else warnings.push("S=" + s + " mm²: ΔU=" + dUpct.toFixed(2) + "% > " + duMax + "%");
  }
  if (!chosen) return { error: "Няма сечение ≤240 mm² за едновременно обременимост и ΔU. Раздели трасето или намали дължината." };

  // 6) Координация апарат-кабел Ib ≤ In ≤ Iz (чл. 433)
  const okCoord   = In >= Ib && In <= chosen.Iz;
  const okProtect = In <= chosen.Iz;
  const okDevice  = In >= Ib;
  const okDrop    = chosen.dUpct <= duMax;

  if (!okCoord) warnings.push("Координация: Ib=" + Ib.toFixed(1) + "A, In=" + In + "A, Iz=" + chosen.Iz.toFixed(1) + "A — провери (Ib ≤ In ≤ Iz).");

  // 7) Термична проверка за PE проводник при к.с. (IEC 60364-5-54 §543.1)
  const kPE   = K_THERMAL[isAl ? "Al" : "Cu"][insulation] ?? 115;
  const sPE   = chosen.s <= 16 ? chosen.s : chosen.s <= 35 ? 16 : chosen.s / 2; // PE сечение табл. 54.2
  let okPEThermal = true, sPE_min = 0;
  if (ik3 > 0 && tClear > 0) {
    sPE_min     = (ik3 * Math.sqrt(tClear)) / kPE;
    okPEThermal = sPE >= sPE_min;
    if (!okPEThermal) warnings.push("PE: S_PE=" + sPE + " mm² < S_min=" + sPE_min.toFixed(1) + " mm² при Ik3=" + (ik3/1000).toFixed(1) + "kA, t=" + tClear + "s — увеличи PE сечение.");
  }

  // 8) Неутрален проводник при 3-та хармоника
  let sN = chosen.s, warnN = "";
  if (harmonics3 > 0 && phases === 3) {
    const IN_ratio = 3 * harmonics3 / 100; // IN/IL
    if (IN_ratio > 1.35) { sN = chosen.s * 1.5; warnN = "N сечение: 1,5× фазово (хармоника 3-та " + harmonics3 + "% → IN=" + (IN_ratio*100).toFixed(0) + "% от IL) — IEC 60364-5-52 §524.3"; }
    else if (IN_ratio > 1.0) { sN = chosen.s; warnN = "N = фазово сечение (IN=" + (IN_ratio*100).toFixed(0) + "% от IL при 3-та харм. " + harmonics3 + "%)"; }
    if (warnN) warnings.push(warnN);
  }

  if (chosen.dUpct > duMax * 0.9) warnings.push("ΔU е близо до лимита (" + chosen.dUpct.toFixed(2) + "% ≈ " + duMax + "%).");

  return {
    Ib, IbPerCable, parallel, In, kTemp, kGroup, kMeth, kTotal, Ireq, cores, sinphi, material,
    section: chosen.s, Ibase: chosen.Ibase, Iz: chosen.Iz, dU: chosen.dU, dUpct: chosen.dUpct,
    sPE, sPE_min, okPEThermal, sN,
    okCoord, okProtect, okDevice, okDrop: chosen.dUpct <= duMax,
    warnings,
  };
}

/* ----------------------------- UI дялове ---------------------------- */

const PHASE_COLORS = ["#7A4A21", "#1E1E1E", "#8A8A8A", "#2563EB"]; // L1 L2 L3 N

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-slate-700">{label}</span>
      {hint && <span className="block text-[11px] text-slate-400 mb-1">{hint}</span>}
      <div className={hint ? "" : "mt-1"}>{children}</div>
    </label>
  );
}

const inputCls =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

function Badge({ ok, children }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-rose-500"}`} />
      {children}
    </span>
  );
}

function Readout({ label, value, unit, big }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`font-mono tabular-nums text-slate-900 ${big ? "text-2xl" : "text-base"}`}>
        {value} {unit && <span className="text-slate-400 text-sm">{unit}</span>}
      </div>
    </div>
  );
}

/* ------------------------- Модул: Кабели ---------------------------- */

// ─── Системи на заземяване и последствия ────────────────────────────────
const EARTH_SYSTEMS = {
  "TN-C":   { label: "TN-C (PEN проводник)", peMin: "=фаз.", nRequired: false, rcd: false,  desc: "Едножилен PEN, забранено за нови инсталации при S<10mm² Cu" },
  "TN-C-S": { label: "TN-C-S (разделен след гл. шина)", peMin: "=фаз.", nRequired: true,  rcd: true,   desc: "Стандарт за жилищни/обществени, PEN до ГРТ, PE+N разделени след" },
  "TN-S":   { label: "TN-S (отделен PE)", peMin: "≥50%",  nRequired: true,  rcd: true,   desc: "Оптимална защита, задължително за медицински/взривоопасни обекти" },
  "TT":     { label: "TT (собствено заземяване)", peMin: "≥50%", nRequired: true, rcd: true, desc: "Задължителна ДТЗ, RA·IA ≤ 50V, RA = съпротивление на заземлението" },
  "IT":     { label: "IT (изолирана мрежа)", peMin: "=фаз.", nRequired: true, rcd: false,  desc: "Медицински и промишлени, при 1-ва грешка нняма изключване" },
};

const EARTH_FULL_DEF = { rho: 100, target: 10, lpl: "III", roofL: 20, roofW: 12, roofH: 10, lpsMode: "mesh", mastH: 5, eseDT: 30, mastX: 10, mastY: 6, sepKm: 1, sepL: 0, rodLen: 3, rodDia: 20, rodCount: 4, eta: 0.75, stripLen: 0, stripW: 30, stripDepth: 0.7, rodHeight: 5 };

const DEFAULT_SOURCE = { srcMode: "trafo", Sr: 630, uk: 4, Pcu: 6.5, Sk: 250, IkOrigin: 20, xr: 3, tClear: 0.1, trip: "C" };

// Сечение за трасе: използва зададеното, иначе го изчислява
function routeSection(node, Ib, phases, cosphi) {
  if (node.section) { const m = node.section.match(/×([\d.]+)/); if (m) return +m[1]; }
  const nC = node.nCab || 1;
  const r = calcCable({ mode: "current", currentInput: Ib / nC, phases, voltage: phases === 3 ? 400 : 230, cosphi, insulation: "PVC", ambient: 30, groups: nC, length: node.length || 20, duMax: 4 });
  return r.error ? 6 : r.section;
}

// Каскаден импеданс: токове на к.с. във всеки възел на дървото
function computeIkTree(tree, source) {
  const s0 = source || DEFAULT_SOURCE;
  const useTrafo = tree && tree.trafo && tree.srcType !== "grid";
  const nPar = (useTrafo && tree.nTrafo && tree.parallel !== false) ? Math.max(1, tree.nTrafo) : 1;
  const nT = nPar;
  const s = useTrafo ? { ...s0, srcMode: "trafo", Sr: tree.trafo.Sr, uk: tree.trafo.uk, Pcu: tree.trafo.Pcu, Sk: tree.trafo.Sk ?? s0.Sk } : s0;
  const cMax = 1.05, cMin = 0.95, Ull = 400, Uph = 230, Xkm = 0.08e-3, rhoC = 0.01851, rhoH = 0.02314;
  let R0 = 0, X0 = 0;
  if (s.srcMode === "ik") {
    const IkA = (s.IkOrigin || 20) * 1000;
    const Z = (cMax * Ull) / (Math.sqrt(3) * IkA);
    const xr = s.xr > 0 ? s.xr : 3;
    R0 = Z / Math.sqrt(1 + xr * xr); X0 = R0 * xr;
  } else {
    const Sr = (s.Sr || 630) * 1000, Pcu = (s.Pcu || 6.5) * 1000;
    const Zt = ((s.uk || 4) / 100) * ((Ull * Ull) / Sr);
    const Rt = (Pcu * Ull * Ull) / (Sr * Sr);
    const Xt = Math.sqrt(Math.max(0, Zt * Zt - Rt * Rt));
    let Rq = 0, Xq = 0;
    if (s.Sk > 0) { const Zq = (cMax * Ull * Ull) / (s.Sk * 1e6); Xq = 0.995 * Zq; Rq = 0.0995 * Zq; }
    R0 = Rt / nT + Rq; X0 = Xt / nT + Xq;
  }
  const nodes = [];
  const walk = (node, Rin, Xin, fromName, depth) => {
    for (const c of node.children || []) {
      const isF = c.type === "panel";
      const threePh = isF || c.phase === "3ph";
      const Ib = nodeIb(c);
      let cosphi = 0.9;
      if (c.type === "load") cosphi = +c.cosphi || 0.9;
      else { const a = aggregate(c); const S = Math.hypot(a.Pdem, a.Qdem); cosphi = S > 0 ? a.Pdem / S : 0.9; }
      const S = routeSection(c, Ib, threePh ? 3 : 1, cosphi);
      const L = c.length || 20;
      const nC = Math.max(1, c.nCab || 1);
      const RcCold = (rhoC * L) / (S * nC), RcHot = (rhoH * L) / (S * nC), Xc = (Xkm * L) / nC;
      const R = Rin + RcCold, X = Xin + Xc;
      const Ik3 = (cMax * Ull) / (Math.sqrt(3) * Math.hypot(R, X));
      const Rl = Rin + 2 * RcHot, Xl = Xin + 2 * Xc;
      const Ik1 = (cMin * Uph) / Math.hypot(Rl, Xl);
      const In = c.In ?? (DEVICE_RATINGS.find((x) => x >= Ib) ?? 4000);
      const kappa = Math.min(1.8, 1.02 + 0.98 * Math.exp(-3 * R / Math.max(0.0001, X))); // IEC 60909-0 §4.3.1.1
      nodes.push({ id: c.id, name: c.name, from: fromName, depth, isFeeder: isF, threePh, Ib, S, L, In, char: c.char || "C", lsi: In >= 630 ? lsiOf(c) : null, icu: c.icu || (isF ? 25 : 6), motor: !!c.motor, Ik3, Ik1, R, X, kappa });
      if (isF) walk(c, R, X, c.name, depth + 1);
    }
  };
  walk(tree, R0, X0, tree.name, 0);
  const Ik3root = (cMax * Ull) / (Math.sqrt(3) * Math.hypot(R0, X0));
  return { rootName: tree.name, rootIk3: Ik3root, rootIn: DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 100, nodes };
}

// Натоварване на всички съоръжения в % (трафо, апарати, кабели)
function computeLoadings(tree) {
  const out = { trafo: null, items: [] };
  if (tree.type === "source" && tree.trafo && tree.srcType !== "grid") {
    const a = aggregate(tree);
    const S = Math.hypot(a.Pdem, a.Qdem);
    const nT = Math.max(1, tree.nTrafo || 1);
    out.trafo = { name: tree.name, S, cap: nT * tree.trafo.Sr, pct: (S / (nT * tree.trafo.Sr)) * 100, nT, Sr: tree.trafo.Sr };
  }
  const walk = (node, fromName, depth) => {
    for (const c of node.children || []) {
      const isF = c.type === "panel";
      const threePh = isF || c.phase === "3ph";
      const Ib = nodeIb(c);
      const In = c.In ?? (DEVICE_RATINGS.find((x) => x >= Ib) ?? 4000);
      const pctDev = (Ib / In) * 100;
      let pctCab = null, secNum = null, Iz = null;
      const m = (c.section || "").match(/×([\d.]+)/);
      if (m) {
        secNum = +m[1];
        const cores = threePh ? 3 : 2;
        const nC = Math.max(1, c.nCab || 1);
        const Iz1 = (AMPACITY.PVC[cores] || {})[secNum] || null;
        if (Iz1) { Iz = Iz1 * nC; pctCab = (Ib / Iz) * 100; }
      }
      out.items.push({ id: c.id, name: c.name, from: fromName, depth, isFeeder: isF, Ib, In, pctDev, section: c.section || null, Iz, pctCab });
      if (isF) walk(c, c.name, depth + 1);
    }
  };
  walk(tree, tree.name, 0);
  return out;
}

function enumRoutes(tree) {
  const out = [];
  const walk = (node, fromName, duUpstream) => {
    for (const c of node.children || []) {
      const isFeeder = c.type === "panel";
      const threePh = isFeeder || c.phase === "3ph";
      const Ib = nodeIb(c);
      let cosphi = 0.9;
      if (c.type === "load") cosphi = +c.cosphi || 0.9;
      else { const a = aggregate(c); const S = Math.hypot(a.Pdem, a.Qdem); cosphi = S > 0 ? a.Pdem / S : 0.9; }
      out.push({ id: c.id, from: fromName, to: c.name, isFeeder, Ib, phases: threePh ? 3 : 1, voltage: threePh ? 400 : 230, cosphi, duUpstream });
      if (isFeeder) walk(c, c.name, duUpstream); // накрая се обновява след изчисление
    }
  };
  if (tree) walk(tree, tree.name, 0);
  return out;
}

function CableModule({ ctx }) {
  const bus = ctx?.bus;
  // Партидно оразмеряване по трасета от дървото на товаровите изчисления
  const tree = bus?.tree || null;

  // P1 — Зареди от bus.cableSettings при първо рендиране
  const cs = bus?.cableSettings || {};
  const [batch, setBatchRaw] = useState(() => ({ insulation: "PVC", ambient: 30, groups: 1, duMax: 4, defLen: 20, cableType: "NYY", material: "Cu", method: "B2", ...(cs.batch || {}) }));
  const [lengths, setLengthsRaw] = useState(() => cs.lengths || {});
  const [ncabs, setNcabsRaw] = useState(() => cs.ncabs || {});

  // Запис в bus.cableSettings при всяка промяна (debounce за lengths/ncabs)
  const saveRef = useRef(null);
  const saveToBus = (b, l, n) => {
    clearTimeout(saveRef.current);
    saveRef.current = setTimeout(() => {
      ctx?.setBus?.((prev) => ({ ...prev, cableSettings: { batch: b, lengths: l, ncabs: n } }));
    }, 400);
  };

  const setBatch = (fn) => setBatchRaw((prev) => {
    const next = typeof fn === "function" ? fn(prev) : fn;
    saveToBus(next, lengths, ncabs);
    return next;
  });
  const setLengths = (fn) => setLengthsRaw((prev) => {
    const next = typeof fn === "function" ? fn(prev) : fn;
    saveToBus(batch, next, ncabs);
    return next;
  });
  const setNcabs = (fn) => setNcabsRaw((prev) => {
    const next = typeof fn === "function" ? fn(prev) : fn;
    saveToBus(batch, lengths, next);
    return next;
  });

  const setLen  = (id, v) => setLengths((s) => ({ ...s, [id]: v }));
  const setNcab = (id, v) => setNcabs((s) => ({ ...s, [id]: v }));
  const setB    = (k, v)  => setBatch((s) => ({ ...s, [k]: v }));
  const routes = useMemo(() => enumRoutes(tree), [tree]);
  const instLens = (ctx && ctx.bus && ctx.bus.instLens) || {};
  const treeNcab = useMemo(() => { const m = {}; const walk = (n) => { for (const c of n.children || []) { if (c.nCab) m[c.id] = c.nCab; if (c.type === "panel") walk(c); } }; if (tree) walk(tree); return m; }, [tree]);

  // PE сечение по IEC 60364-5-54 таблица 54.2
  const peSec = (s) => s <= 16 ? s : s <= 35 ? 16 : s / 2;
  // N сечение: = фазово при небалансирани товари, 50% при балансирани 3ф
  const nSec = (s, phases, isFeeder) => (phases === 3 && isFeeder) ? Math.max(s / 2, 16) : s;

  const sized = useMemo(() => {
    // Изчисляваме ΔU натрупано по пътя ГРТ→фидер→извод
    const duByTo = {}; // from → dU на фидера до него
    return routes.map((rt) => {
      const length = lengths[rt.id] ?? batch.defLen;
      const nCab = ncabs[rt.id] ?? treeNcab[rt.id] ?? 1;
      const rr = calcCable({ mode: "current", currentInput: rt.Ib / nCab, phases: rt.phases, voltage: rt.voltage, cosphi: rt.cosphi, insulation: batch.insulation, ambient: batch.ambient, groups: Math.max(batch.groups, nCab), length, duMax: batch.duMax, material: batch.material || "Cu", method: batch.method || "B2" });
      const duThis = rr.error ? 0 : (rr.dUpct || 0);
      const duUp = duByTo[rt.from] || 0;
      const duTotal = duUp + duThis;
      if (rt.isFeeder) duByTo[rt.to] = duTotal; // предай надолу
      // Кабелно означение по БДС: тип×жила×сечение
      const cores = rt.phases === 3 ? 5 : 3;
      const sec = rr.error ? null : rr.section;
      const pe = sec ? peSec(sec) : null;
      const label = sec ? `${batch.cableType} ${cores}×${sec}${pe !== sec ? "+1×" + pe : ""} mm²` : "—";
      return { ...rt, length, nCab, rr, duTotal, label };
    });
  }, [routes, lengths, ncabs, treeNcab, batch]);

  const summary = useMemo(() => {
    const m = {};
    for (const s of sized) if (!s.rr.error) { const key = `${s.rr.section} mm²`; m[key] = (m[key] || 0) + (+s.length || 0) * (s.nCab || 1); }
    return Object.entries(m).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
  }, [sized]);
  const exportJournal = () => {
    const cn = circuitNumbers(tree);
    const rows = ["№;Верига;От;До;Тип кабел;Сечение;Дължина (m);Начин на полагане",
      ...sized.map((r, i) => {
        const q = cn[r.id] ? "Q" + cn[r.id].num : String(i + 1);
        const lay = r.isFeeder ? "кабелна скара / изкоп" : "гофр. тръба в мазилка / скара";
        const sec = r.rr.error ? "-" : `${r.nCab > 1 ? r.nCab + "II " : ""}${r.phases === 3 ? 5 : 3}x${r.rr.section}`;
        return `${q};${r.to};${r.from};${r.to};СВТ/NYY;${sec};${r.length};${lay}`;
      })];
    downloadFile("kabelen_jurnal.csv", "\uFEFF" + rows.join("\n"), "text/csv;charset=utf-8");
  };
  const exportRoutes = () => {
    const rows = ["От;Към;Тип;Ib(A);Дължина(m);Паралел;In(A);Сечение(mm²);ΔU(%);Статус",
      ...sized.map((s) => `${s.from};${s.to};${s.isFeeder ? "фидер" : "извод"};${fmt(s.Ib, 1)};${s.length};${s.nCab}×;${s.rr.error ? "" : s.rr.In};${s.rr.error ? "-" : s.rr.section};${s.rr.error ? "-" : fmt(s.rr.dUpct, 2)};${s.rr.error ? "ГРЕШКА" : (s.rr.okDrop ? "OK" : "ΔU")}`)];
    downloadFile("kabelni_traseta.csv", "\uFEFF" + rows.join("\n"), "text/csv;charset=utf-8");
  };
  const applySections = () => {
    if (!tree) return;
    const map = {};
    for (const s of sized) if (!s.rr.error) {
      const cores = s.phases === 3 ? 5 : 3; // 3ф: 5 жила (3L+N+PE), 1ф: 3 жила
      map[s.id] = { section: `${s.nCab > 1 ? s.nCab + "∥" : ""}${cores}×${s.rr.section}`, In: DEVICE_RATINGS.find((x) => x >= s.Ib) ?? 400, length: s.length, nCab: s.nCab };
    }
    const decorate = (node) => {
      const nn = { ...node };
      if (map[node.id]) { nn.section = map[node.id].section; nn.In = map[node.id].In; nn.length = map[node.id].length; nn.nCab = map[node.id].nCab; }
      if (node.children) nn.children = node.children.map(decorate);
      return nn;
    };
    const newTree = decorate(tree);
    // клоновете на ГРТ → таблично за КСС/схема
    const circuits = (newTree.children || []).map((c) => {
      const threePh = c.type === "panel" || c.phase === "3ph";
      return { name: c.name, poles: threePh ? "3P" : "1P", phase: threePh ? "L1" : c.phase, In: c.In ?? (DEVICE_RATINGS.find((x) => x >= nodeIb(c)) ?? 4000), char: c.char || "C", device: c.device || "mcb", idn: c.idn || 30, Ib: Math.round(nodeIb(c) * 10) / 10, section: c.section || "" };
    });
    ctx?.setBus?.((prev) => ({ ...prev, tree: newTree, circuits }));
    toast("Сеченията и дължините са записани в проекта — КСС и ОЗ са актуализирани.", "ok");
  };
  const bcell = "rounded border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-teal-500";

  return (
    <div className="space-y-4">
      {routes.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Оразмеряване по трасета</h3>
              <p className="text-[11px] text-slate-400">от товаровите изчисления · {routes.length} трасета · задай дължините</p>
            </div>
            <div className="flex gap-2">
              <button onClick={applySections} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">Приложи сеченията</button>
              <button onClick={exportJournal} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Кабелен журнал</button>
          <button onClick={exportRoutes} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Свали CSV</button>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 mb-4">
            <label className="text-xs text-slate-600">Изолация<br /><select className={bcell + " mt-1"} value={batch.insulation} onChange={(e) => setB("insulation", e.target.value)}><option value="PVC">PVC</option><option value="XLPE">XLPE</option></select></label>
            <label className="text-xs text-slate-600">Тип кабел<br /><select className={bcell + " mt-1"} value={batch.cableType} onChange={(e) => setB("cableType", e.target.value)}><option value="NYY">NYY (Cu)</option><option value="СВТ">СВТ (Cu)</option><option value="NAYY">NAYY (Al)</option><option value="NA2XY">NA2XY (Al XLPE)</option><option value="PV1-F">PV1-F</option></select></label>
            <label className="text-xs text-slate-600">Материал<br /><select className={bcell + " mt-1"} value={batch.material || "Cu"} onChange={(e) => setB("material", e.target.value)}><option value="Cu">Cu (мед)</option><option value="Al">Al (алуминий)</option></select></label>
            <label className="text-xs text-slate-600">Начин на полагане<br /><select className={bcell + " mt-1"} title="IEC 60364-5-52" value={batch.method || "B2"} onChange={(e) => setB("method", e.target.value)}>{Object.entries(K_METHOD).map(([k,v]) => <option key={k} value={k}>{k} (k={v})</option>)}</select></label>
            <label className="text-xs text-slate-600">Темп. °C<br /><input type="number" className={bcell + " w-20 mt-1"} value={batch.ambient} onChange={(e) => setB("ambient", +e.target.value)} /></label>
            <label className="text-xs text-slate-600">Групиране<br /><input type="number" min="1" className={bcell + " w-20 mt-1"} value={batch.groups} onChange={(e) => setB("groups", +e.target.value)} /></label>
            <label className="text-xs text-slate-600">Макс. ΔU %<br /><input type="number" step="0.5" className={bcell + " w-20 mt-1"} value={batch.duMax} onChange={(e) => setB("duMax", +e.target.value)} /></label>
            <label className="text-xs text-slate-600">Дълж. по подр. m<br /><input type="number" className={bcell + " w-24 mt-1"} value={batch.defLen} onChange={(e) => setB("defLen", +e.target.value)} /></label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Трасе</th>
                  <th className="pb-2 font-medium w-14">Тип</th>
                  <th className="pb-2 font-medium w-14 text-right">Ib (A)</th>
                  <th className="pb-2 font-medium w-20 text-right">Дължина</th>
                  <th className="pb-2 font-medium w-14">Пар.</th>
                  <th className="pb-2 font-medium w-14 text-right">In (A)</th>
                  <th className="pb-2 font-medium">Кабел (жила×мм²)</th>
                  <th className="pb-2 font-medium w-12 text-right">ΔU %</th>
                  <th className="pb-2 font-medium w-14 text-right" title="Верижно ΔU от трафото">Σ ΔU</th>
                  <th className="pb-2 font-medium w-8"></th>
                </tr>
              </thead>
              <tbody>
                {sized.map((s) => {
                  const duOk = s.duTotal <= 5;
                  return (
                    <tr key={s.id} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2 text-slate-700 text-xs"><span className="text-slate-400">{s.from}</span> → {s.to}</td>
                      <td className="py-1.5 text-[11px] text-slate-500">{s.isFeeder ? "фидер" : "извод"}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-600 text-xs">{fmt(s.Ib, 1)}</td>
                      <td className="py-1.5 text-right"><div className="flex items-center justify-end gap-1">
                        {Object.keys(instLens).length > 0 && (
                          <select title="дължина от инсталационния план" className={bcell + " w-14 text-[10px]"} value="" onChange={(e) => { if (e.target.value) setLen(s.id, instLens[e.target.value]); }}>
                            <option value="">⌀план</option>
                            {Object.entries(instLens).map(([c, l]) => <option key={c} value={c}>Изв.{c}·{l}m</option>)}
                          </select>
                        )}
                        <input type="number" className={bcell + " w-16 text-right"} value={lengths[s.id] ?? batch.defLen} onChange={(e) => setLen(s.id, +e.target.value)} />
                      </div></td>
                      <td className="py-1.5"><select className={bcell + " w-14"} value={s.nCab} onChange={(e) => setNcab(s.id, +e.target.value)}><option value={1}>1×</option><option value={2}>2×</option><option value={3}>3×</option></select></td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-600 text-xs">{s.rr.error ? "—" : (DEVICE_RATINGS.find((x) => x >= s.Ib) ?? 4000)}</td>
                      <td className="py-1.5 font-mono text-xs font-semibold text-slate-900">{s.label}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-600 text-xs">{s.rr.error ? "—" : fmt(s.rr.dUpct, 2)}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-xs">
                        <span className={s.rr.error ? "text-slate-400" : duOk ? "text-emerald-600" : "text-rose-600"}>
                          {s.rr.error ? "—" : fmt(s.duTotal, 2)}
                        </span>
                      </td>
                      <td className="py-1.5 text-center">
                        {s.rr.error
                          ? <span title={s.rr.error} className="inline-block h-2 w-2 rounded-full bg-rose-500" />
                          : <span className={`inline-block h-2 w-2 rounded-full ${s.rr.okDrop && duOk ? "bg-emerald-500" : "bg-amber-500"}`} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {summary.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-700 mb-1.5">Общо по сечение ({batch.insulation}) — за КСС</div>
              <div className="flex flex-wrap gap-2">
                {summary.map(([sec, m]) => (
                  <span key={sec} className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-mono text-slate-700">{sec}: {fmt(m, 0)} m</span>
                ))}
              </div>
            </div>
          )}
          <p className="text-[11px] text-slate-400 leading-relaxed mt-3">Всяко трасе се оразмерява по ток и пад на напрежение с общите настройки по-горе. Зелено = OK, жълто = падът на напрежение е на предела, червено = няма подходящо сечение (раздели трасето). Точката за фидери приема 3-фазно захранване.</p>
        </section>
      )}

    </div>
  );
}

/* ------------------- Модул: Товарови изчисления --------------------- */
/* Йерархия: главно табло → подтабла (неограничени нива) → консуматори.
   Всяко табло има свой коефициент на едновременност Ко; товарът се
   сумира рекурсивно нагоре. */


// Стандартен ред трансформаторни мощности (kVA) и автоматичен избор
const TRAFO_SIZES = [50, 100, 160, 250, 400, 630, 800, 1000, 1250, 1600, 2000, 2500];
// Избор: Sr / (n × кф. натоварване 0.8) → следващ стандартен
function autoTrafoSize(Sr_kVA, nTrafo = 1, maxLoadPct = 80) {
  const needed = Sr_kVA / (nTrafo * (maxLoadPct / 100));
  const size = TRAFO_SIZES.find(s => s >= needed) ?? TRAFO_SIZES[TRAFO_SIZES.length - 1];
  const loadPct = (Sr_kVA / (nTrafo * size)) * 100;
  // N-1 резервираност при 2+ трафо
  const n1Pct = nTrafo > 1 ? (Sr_kVA / ((nTrafo - 1) * size)) * 100 : null;
  return { size, loadPct, n1Pct, needed };
}

function aggregate(node) {
  if (node.type === "load") {
    const Pinst = (+node.qty || 0) * (+node.p || 0);
    const Pdem = Pinst * (+node.ku || 0);
    const cph = Math.min(1, Math.max(0.05, +node.cosphi || 0.9));
    const Qdem = Pdem * Math.tan(Math.acos(cph));
    const phase = { L1: 0, L2: 0, L3: 0 };
    if (node.phase === "3ph") { phase.L1 = Pdem / 3; phase.L2 = Pdem / 3; phase.L3 = Pdem / 3; }
    else if (phase[node.phase] !== undefined) phase[node.phase] = Pdem;
    return { Pinst, Pdem, Qdem, phase };
  }
  let Pinst = 0, sPdem = 0, sQdem = 0;
  const phase = { L1: 0, L2: 0, L3: 0 };
  for (const c of node.children || []) {
    const a = aggregate(c);
    Pinst += a.Pinst; sPdem += a.Pdem; sQdem += a.Qdem;
    phase.L1 += a.phase.L1; phase.L2 += a.phase.L2; phase.L3 += a.phase.L3;
  }
  const ko = +node.ko || 1;
  return { Pinst, Pdem: sPdem * ko, Qdem: sQdem * ko, phase: { L1: phase.L1 * ko, L2: phase.L2 * ko, L3: phase.L3 * ko } };
}

function nodeIb(node) {
  const a = aggregate(node);
  if (node.type === "load" && node.phase !== "3ph") {
    const cph = Math.min(1, Math.max(0.05, +node.cosphi || 0.9));
    return (a.Pdem * 1000) / (230 * cph);
  }
  const S = Math.hypot(a.Pdem, a.Qdem);
  return (S * 1000) / (Math.sqrt(3) * 400);
}

function updateNode(t, id, patch) {
  if (t.id === id) return { ...t, ...patch };
  if (t.children) return { ...t, children: t.children.map((c) => updateNode(c, id, patch)) };
  return t;
}
function addChild(t, pid, child) {
  if (t.id === pid) return { ...t, children: [...(t.children || []), child] };
  if (t.children) return { ...t, children: t.children.map((c) => addChild(c, pid, child)) };
  return t;
}
function removeNode(t, id) {
  if (t.children) return { ...t, children: t.children.filter((c) => c.id !== id).map((c) => removeNode(c, id)) };
  return t;
}
// moveNode: премести srcId преди/след dstId или като последно дете на dstId
function moveNode(t, srcId, dstId, pos) {
  // 1. Извади source node
  let srcNode = null;
  const extract = (n) => {
    if (!n.children) return n;
    const idx = n.children.findIndex((c) => c.id === srcId);
    if (idx >= 0) { srcNode = n.children[idx]; return { ...n, children: n.children.filter((_, i) => i !== idx).map(extract) }; }
    return { ...n, children: n.children.map(extract) };
  };
  let tree2 = extract(t);
  if (!srcNode) return t; // не е намерен
  // 2. Вмъкни на новото място
  const insert = (n) => {
    if (!n.children) return n;
    if (pos === "inside" && n.id === dstId) return { ...n, children: [...n.children, srcNode] };
    const idx = n.children.findIndex((c) => c.id === dstId);
    if (idx >= 0) {
      const ch = [...n.children.map(insert)];
      const at = pos === "before" ? idx : idx + 1;
      ch.splice(at, 0, srcNode);
      return { ...n, children: ch };
    }
    return { ...n, children: n.children.map(insert) };
  };
  return insert(tree2);
}

// Стандартна гама маслени разпределителни трансформатори 20/0,4 kV, Dyn5
// (типови данни по EN 50464-1 / Ecodesign Tier 2: uk и загуби на късо съединение Pk)
const TRAFO_CATALOG = [
  { Sr: 50, uk: 4, Pcu: 0.75 }, { Sr: 100, uk: 4, Pcu: 1.25 }, { Sr: 160, uk: 4, Pcu: 1.75 },
  { Sr: 250, uk: 4, Pcu: 2.35 }, { Sr: 400, uk: 4, Pcu: 3.25 }, { Sr: 630, uk: 4, Pcu: 4.6 },
  { Sr: 800, uk: 6, Pcu: 6.0 }, { Sr: 1000, uk: 6, Pcu: 7.6 }, { Sr: 1250, uk: 6, Pcu: 9.5 },
  { Sr: 1600, uk: 6, Pcu: 12.0 }, { Sr: 2000, uk: 6, Pcu: 15.0 }, { Sr: 2500, uk: 6, Pcu: 18.5 },
];

// Шаблони на типови обекти — готови дървета за бърз старт
const LOAD_TEMPLATES = {
  "Апартамент (2-стаен)": { srcType: "grid", rooms: [["Дневна", [["Осветление", 0.3, 0.95, 0.9, "L1", "B"], ["Контакти", 2.0, 0.9, 0.4, "L1", "C"], ["Климатик", 1.5, 0.88, 0.7, "L2", "C"]]], ["Спалня", [["Осветление", 0.2, 0.95, 0.9, "L2", "B"], ["Контакти", 1.5, 0.9, 0.4, "L2", "C"]]], ["Кухня", [["Осветление", 0.2, 0.95, 0.9, "L3", "B"], ["Готв. печка", 7.0, 1.0, 0.7, "3ph", "C"], ["Контакти плот", 2.5, 0.9, 0.5, "L3", "C"], ["Хладилник", 0.25, 0.9, 0.9, "L1", "C"], ["Съдомиялна", 2.0, 0.95, 0.5, "L2", "C"]]], ["Баня", [["Осветление", 0.1, 0.95, 0.9, "L1", "B"], ["Бойлер", 3.0, 1.0, 0.6, "L3", "C"], ["Пералня", 2.2, 0.95, 0.5, "L1", "C"]]]] },
  "Еднофамилна къща": { srcType: "grid", rooms: [["Партер", [["Осветление", 0.6, 0.95, 0.9, "L1", "B"], ["Контакти", 3.0, 0.9, 0.4, "L2", "C"], ["Кухня печка", 7.5, 1.0, 0.7, "3ph", "C"], ["Съдомиялна", 2.0, 0.95, 0.5, "L3", "C"]]], ["Етаж", [["Осветление", 0.5, 0.95, 0.9, "L2", "B"], ["Контакти", 2.5, 0.9, 0.4, "L3", "C"], ["Климатици", 4.5, 0.88, 0.7, "3ph", "C"]]], ["Сервизни", [["Бойлер", 3.0, 1.0, 0.6, "L1", "C"], ["Пералня+сушилня", 4.0, 0.95, 0.5, "L2", "C"], ["Гараж/двор", 1.5, 0.9, 0.4, "L3", "C"], ["Котел/помпи", 1.2, 0.85, 0.8, "L1", "C"]]]] },
  "Офис етаж (~200 m²)": { srcType: "grid", rooms: [["Работни зони", [["Осветление LED", 1.8, 0.95, 0.9, "3ph", "B"], ["Контакти раб. места", 8.0, 0.9, 0.5, "3ph", "C"], ["Климатизация VRF", 12.0, 0.85, 0.75, "3ph", "C"]]], ["Сървърно", [["IT шкаф + UPS", 3.0, 0.9, 0.9, "3ph", "C"], ["Климатик сървърно", 2.5, 0.88, 0.9, "L1", "C"]]], ["Общи части", [["Осветление коридори", 0.5, 0.95, 0.8, "L2", "B"], ["Кухненски бокс", 3.5, 0.95, 0.5, "L3", "C"]]]] },
  "Магазин (~150 m²)": { srcType: "grid", rooms: [["Търговска зала", [["Осветление зала", 2.0, 0.95, 0.95, "3ph", "B"], ["Витрини осветл.", 0.8, 0.95, 0.95, "L1", "B"], ["Контакти", 2.0, 0.9, 0.4, "L2", "C"], ["Климатизация", 6.0, 0.85, 0.75, "3ph", "C"]]], ["Хладилно", [["Хлад. витрини", 4.5, 0.85, 0.9, "3ph", "C"], ["Хлад. камера", 2.2, 0.85, 0.85, "3ph", "C"]]], ["Склад/сервиз", [["Осветление склад", 0.4, 0.95, 0.7, "L3", "B"], ["Каси и техника", 1.0, 0.9, 0.8, "L1", "C"]]]] },
  "Малък цех": { srcType: "trafo", rooms: [["Машини", [["Машина 1", 7.5, 0.85, 0.7, "3ph", "D", 1], ["Машина 2", 11.0, 0.85, 0.7, "3ph", "D", 1], ["Компресор", 5.5, 0.85, 0.6, "3ph", "D", 1], ["Вентилация", 3.0, 0.85, 0.8, "3ph", "C", 1]]], ["Осветление и общи", [["Осветление халe", 2.4, 0.95, 0.9, "3ph", "B"], ["Контакти монофазни", 3.0, 0.9, 0.4, "3ph", "C"], ["Контакти CEE 16A", 5.0, 0.85, 0.4, "3ph", "C"]]], ["Битовка", [["Осветление", 0.3, 0.95, 0.8, "L1", "B"], ["Бойлер", 3.0, 1.0, 0.6, "L2", "C"], ["Отопление", 4.0, 1.0, 0.7, "3ph", "C"]]]] },

  "Апартамент (3-стаен)": { srcType: "grid", rooms: [["Дневна + трапезария", [["Осветление", 0.4, 0.95, 0.9, "L1", "B"], ["Контакти", 2.5, 0.9, 0.4, "L1", "C"], ["Климатик", 2.0, 0.88, 0.7, "L2", "C"], ["Телевизор/AV", 0.6, 0.9, 0.6, "L3", "C"]]], ["Спалня 1", [["Осветление", 0.2, 0.95, 0.9, "L2", "B"], ["Контакти", 1.5, 0.9, 0.4, "L2", "C"], ["Климатик", 1.2, 0.88, 0.7, "L3", "C"]]], ["Спалня 2", [["Осветление", 0.2, 0.95, 0.9, "L3", "B"], ["Контакти", 1.5, 0.9, 0.4, "L3", "C"]]], ["Кухня", [["Осветление", 0.2, 0.95, 0.9, "L1", "B"], ["Готв. печка", 7.0, 1.0, 0.7, "3ph", "C"], ["Контакти плот", 2.5, 0.9, 0.5, "L2", "C"], ["Хладилник", 0.25, 0.9, 0.9, "L1", "C"], ["Аспиратор", 0.3, 0.9, 0.7, "L3", "C"]]], ["Баня / WC", [["Осветление", 0.1, 0.95, 0.9, "L1", "B"], ["Бойлер", 3.0, 1.0, 0.6, "L2", "C"], ["Пералня", 2.2, 0.95, 0.5, "L3", "C"]]], ["Антре / коридор", [["Осветление", 0.15, 0.95, 0.9, "L2", "B"], ["Контакти", 0.5, 0.9, 0.4, "L3", "C"]]]] },

  "Жилищна сграда — стълбище + общи части": { srcType: "grid", rooms: [["Стълбищно осветление", [["Осветл. стълбище авт.", 0.6, 0.95, 0.85, "L1", "B"], ["Авариен блок 1ч", 0.3, 0.95, 1.0, "L2", "B"], ["Осветл. входове", 0.3, 0.95, 0.8, "L3", "B"]]], ["Асансьор", [["Двигател асансьор", 7.5, 0.85, 0.7, "3ph", "D", 1], ["Осветление кабина", 0.1, 0.95, 1.0, "L1", "B"], ["Контакт сервизен", 0.5, 0.9, 0.5, "L2", "C"]]], ["Технически помещения", [["Помпи ВиК", 4.0, 0.85, 0.8, "3ph", "D", 1], ["Вентилация мазе", 1.5, 0.85, 0.7, "3ph", "C", 1], ["Осветление мазе", 0.2, 0.95, 0.7, "L3", "B"]]], ["Видеонаблюдение / контрол", [["СОТ / видеонабл.", 0.5, 0.9, 0.9, "L1", "C"], ["Домофон", 0.1, 0.9, 0.9, "L2", "C"]]]] },

  "Ресторант / кафе (~120 m²)": { srcType: "grid", rooms: [["Кухня (професионална)", [["Осветление кухня", 0.6, 0.95, 0.9, "L1", "B"], ["Готварска печка ел.", 12.0, 1.0, 0.7, "3ph", "C"], ["Фурна конвектомат", 8.0, 1.0, 0.7, "3ph", "C"], ["Миялна машина", 5.0, 0.95, 0.6, "3ph", "C"], ["Хладилна техника", 3.5, 0.85, 0.9, "3ph", "C"], ["Контакти кухня", 3.0, 0.9, 0.5, "3ph", "C"]]], ["Зала", [["Осветление зала", 2.0, 0.95, 0.95, "3ph", "B"], ["Климатизация зала", 10.0, 0.85, 0.75, "3ph", "C"], ["Контакти / музика", 2.0, 0.9, 0.5, "L1", "C"]]], ["Бар", [["Осветление бар", 0.5, 0.95, 0.9, "L2", "B"], ["Кафе машина", 3.5, 1.0, 0.8, "L3", "C"], ["Витрина хладилна", 1.2, 0.85, 0.9, "L1", "C"]]], ["Санитарни", [["Осветление WC", 0.2, 0.95, 0.9, "L2", "B"], ["Бойлер", 3.0, 1.0, 0.6, "L3", "C"]]]] },

  "Хотел — типов етаж (10 стаи)": { srcType: "grid", rooms: [["Хотелски стаи (общо)", [["Осветление стаи", 2.0, 0.95, 0.7, "3ph", "B"], ["Контакти стаи", 5.0, 0.9, 0.4, "3ph", "C"], ["Климатици стаи", 15.0, 0.88, 0.6, "3ph", "C"], ["Бойлери стаи", 10.0, 1.0, 0.5, "3ph", "C"]]], ["Коридор / общи", [["Осветление коридор", 0.6, 0.95, 0.9, "L1", "B"], ["Аварийно осветл.", 0.3, 0.95, 1.0, "L2", "B"], ["Контакти коридор", 0.5, 0.9, 0.3, "L3", "C"]]], ["Рецепция / офис", [["Осветление", 0.4, 0.95, 0.9, "L1", "B"], ["Компютри / POS", 2.0, 0.9, 0.8, "L2", "C"], ["Климатик", 2.0, 0.88, 0.7, "L3", "C"]]]] },

  "Склад / логистичен център": { srcType: "trafo", rooms: [["Складово хале", [["Осветление LED highbay", 8.0, 0.95, 0.9, "3ph", "B"], ["Аварийно осветление", 1.2, 0.95, 1.0, "3ph", "B"], ["Контакти CEE 16A", 6.0, 0.85, 0.4, "3ph", "C"], ["Контакти CEE 32A", 8.0, 0.85, 0.4, "3ph", "C"]]], ["Товаро-разтоварна зона", [["Рампи / докинг", 4.0, 0.9, 0.6, "3ph", "C"], ["Осветление рампи", 1.5, 0.95, 0.9, "3ph", "B"], ["Врати секц. автом.", 2.0, 0.9, 0.5, "3ph", "C"]]], ["Зарядна станция ел. карове", [["Зарядни 48V/80A ×6", 12.0, 0.9, 0.7, "3ph", "C"]]], ["Битовка / офис", [["Осветление", 0.4, 0.95, 0.9, "L1", "B"], ["Контакти", 2.0, 0.9, 0.4, "L2", "C"], ["Климатик", 2.0, 0.88, 0.7, "L3", "C"], ["Бойлер", 3.0, 1.0, 0.6, "L1", "C"]]]] },

  "Производствен цех (среден, 1×400kVA)": { srcType: "trafo", rooms: [["Технологично оборудване", [["Производствена линия 1", 45.0, 0.85, 0.7, "3ph", "D", 1], ["Производствена линия 2", 30.0, 0.85, 0.7, "3ph", "D", 1], ["Компресорна станция", 18.5, 0.85, 0.6, "3ph", "D", 1], ["Хидравлична централа", 11.0, 0.85, 0.65, "3ph", "D", 1]]], ["Спомагателно", [["Вентилация приточна", 7.5, 0.85, 0.8, "3ph", "C", 1], ["Вентилация смукателна", 5.5, 0.85, 0.8, "3ph", "C", 1], ["Мостов кран 5t", 15.0, 0.85, 0.4, "3ph", "D", 1]]], ["Осветление и общи", [["Осветление хале LED", 6.0, 0.95, 0.9, "3ph", "B"], ["Аварийно осветление", 1.5, 0.95, 1.0, "3ph", "B"], ["Контакти CEE 16A", 6.0, 0.85, 0.4, "3ph", "C"], ["Контакти CEE 32A", 10.0, 0.85, 0.4, "3ph", "C"]]], ["Битовка", [["Осветление", 0.4, 0.95, 0.8, "L1", "B"], ["Бойлер", 5.0, 1.0, 0.6, "L2", "C"], ["Отопление", 6.0, 1.0, 0.7, "3ph", "C"], ["Контакти", 2.0, 0.9, 0.4, "L3", "C"]]]] },

  "Бензиностанция / автомивка": { srcType: "grid", rooms: [["Колонки и навес", [["Осветление навес LED", 2.0, 0.95, 0.9, "3ph", "B"], ["Горивни колонки ×4", 4.0, 0.9, 0.8, "3ph", "C"], ["Знаци / реклама", 0.8, 0.9, 0.9, "L1", "C"]]], ["Автомивка", [["Помпа вода вис. нал.", 5.5, 0.85, 0.7, "3ph", "D", 1], ["Осушител / фен", 7.5, 0.85, 0.7, "3ph", "C", 1], ["Осветление мивка", 0.8, 0.95, 0.9, "L2", "B"], ["Контакти пистолети", 2.0, 0.9, 0.5, "L3", "C"]]], ["Магазин", [["Осветление магазин", 1.2, 0.95, 0.9, "L1", "B"], ["Хладилни стелажи", 3.5, 0.85, 0.9, "3ph", "C"], ["Каси / POS", 1.0, 0.9, 0.9, "L2", "C"], ["Климатик", 3.0, 0.88, 0.75, "L3", "C"]]], ["Технически", [["Помпи резервоари", 3.0, 0.85, 0.7, "3ph", "D", 1], ["Вентилация изкоп", 1.5, 0.85, 0.8, "3ph", "C", 1], ["Зарядна станция EV", 22.0, 0.95, 0.9, "3ph", "C"]]]] },

  "Болница / амбулатория — ниво 2": { srcType: "trafo", rooms: [["Операционен блок", [["Осветление операционна", 2.0, 0.95, 0.95, "3ph", "B"], ["Мед. апаратура 1Ф", 8.0, 0.9, 0.8, "3ph", "C"], ["Климатизация ОБ", 12.0, 0.85, 0.85, "3ph", "C"]]], ["Интензивно / реанимация", [["Осветление", 1.0, 0.95, 0.95, "L1", "B"], ["Мед. апаратура", 6.0, 0.9, 0.9, "L2", "C"], ["UPS критични товари", 5.0, 0.9, 1.0, "3ph", "C"]]], ["Стационар (общи отделения)", [["Осветление стаи", 3.0, 0.95, 0.8, "3ph", "B"], ["Контакти мед.", 6.0, 0.9, 0.5, "3ph", "C"], ["Климатизация", 15.0, 0.85, 0.75, "3ph", "C"]]], ["Спешно приемане", [["Осветление", 1.5, 0.95, 0.95, "L1", "B"], ["Мед. апаратура", 4.0, 0.9, 0.85, "L2", "C"], ["Контакти", 2.0, 0.9, 0.5, "L3", "C"]]], ["Технически", [["Асансьор болничен", 11.0, 0.85, 0.6, "3ph", "D", 1], ["Помпи ВиК", 5.5, 0.85, 0.8, "3ph", "D", 1], ["Вентилация", 15.0, 0.85, 0.8, "3ph", "C", 1], ["Аварийни осветл. ДГА", 2.0, 0.95, 1.0, "3ph", "B"]]]] },

  "Учебна сграда (училище / ДГ)": { srcType: "grid", rooms: [["Класни стаи / групи", [["Осветление UGR<19", 4.0, 0.95, 0.9, "3ph", "B"], ["Контакти мултимедия", 3.0, 0.9, 0.6, "3ph", "C"], ["Климатизация", 12.0, 0.85, 0.7, "3ph", "C"]]], ["Коридори и фоайета", [["Осветление коридор", 1.5, 0.95, 0.85, "L1", "B"], ["Аварийно / евакуац.", 0.8, 0.95, 1.0, "L2", "B"]]], ["Физкулт. салон", [["Осветление зала", 2.0, 0.95, 0.9, "3ph", "B"], ["Контакти", 1.0, 0.9, 0.4, "L3", "C"]]], ["Кухня / стол", [["Готварска техника", 18.0, 1.0, 0.65, "3ph", "C"], ["Хладилна техника", 4.0, 0.85, 0.9, "3ph", "C"], ["Осветление", 0.8, 0.95, 0.9, "L1", "B"]]], ["Административни", [["Осветление", 0.8, 0.95, 0.9, "L2", "B"], ["Контакти / компютри", 4.0, 0.9, 0.7, "L3", "C"], ["Сървърно / мрежа", 2.0, 0.9, 0.9, "L1", "C"]]], ["Технически", [["Помпи отопление", 3.0, 0.85, 0.8, "3ph", "D", 1], ["Асансьор", 4.0, 0.85, 0.5, "3ph", "D", 1]]]] },

  "Промишлен цех / производство": { srcType: "trafo", rooms: [
    ["Производствена зала", [
      ["Конвейер (двиг.)", 22, 0.85, 0.85, "3ph", "D", true],
      ["Компресор (двиг.)", 15, 0.87, 0.9, "3ph", "D", true],
      ["Заваръчен апарат", 20, 0.7, 0.6, "3ph", "C"],
      ["Обдухване (двиг.)", 5.5, 0.86, 0.9, "3ph", "D", true],
      ["Осветление LED (халогени)", 4.8, 0.95, 0.9, "3ph", "B"],
    ]],
    ["Компресорно", [
      ["Компресор 1 (двиг.)", 30, 0.87, 0.9, "3ph", "D", true],
      ["Компресор 2 (двиг.)", 30, 0.87, 0.9, "3ph", "D", true],
      ["Охладителна уредба", 7.5, 0.88, 0.8, "3ph", "C"],
    ]],
    ["Административна", [
      ["Осветление", 1.5, 0.95, 0.9, "L1", "B"],
      ["Контакти IT", 3.0, 0.9, 0.4, "L2", "C"],
      ["Климатик", 2.5, 0.88, 0.7, "3ph", "C"],
    ]],
  ]},
  "Хотел (типов етаж)": { srcType: "grid", rooms: [
    ["Рецепция", [
      ["Осветление", 1.2, 0.95, 0.9, "L1", "B"],
      ["Контакти", 2.0, 0.9, 0.4, "L2", "C"],
      ["Касов апарат/IT", 1.0, 0.9, 0.7, "L3", "C"],
    ]],
    ["Стаи 1-10", [
      ["Осветление стаи", 2.5, 0.95, 0.85, "L1", "B"],
      ["Контакти стаи", 5.0, 0.9, 0.3, "L2", "C"],
      ["Климатици стаи", 12, 0.88, 0.6, "3ph", "C"],
      ["Бойлери стаи", 9.0, 1.0, 0.4, "L3", "C"],
    ]],
    ["Коридор / общи части", [
      ["Осветление коридори", 0.8, 0.95, 0.9, "L3", "B"],
      ["Аварийно осветление", 0.3, 0.95, 1.0, "L1", "B"],
      ["Асансьор (двиг.)", 7.5, 0.88, 0.7, "3ph", "D", true],
    ]],
  ]},
  "Болница / медицинско заведение": { srcType: "trafo", rooms: [
    ["Операционна зала (IT мрежа)", [
      ["Медицинско оборудване", 8.0, 0.9, 0.7, "3ph", "C"],
      ["Осветление операционна", 1.5, 0.95, 0.9, "3ph", "B"],
      ["Климатична система", 15, 0.88, 0.9, "3ph", "C"],
    ]],
    ["Болнични стаи", [
      ["Осветление стаи", 2.0, 0.95, 0.9, "L1", "B"],
      ["Контакти (медицински)", 3.0, 0.9, 0.4, "L2", "C"],
      ["Медицинска апаратура", 5.0, 0.9, 0.6, "3ph", "C"],
    ]],
    ["Спешно отделение (AVR)", [
      ["Критична апаратура", 10, 0.9, 0.8, "3ph", "C"],
      ["Осветление", 1.0, 0.95, 0.9, "L1", "B"],
    ]],
  ]},
  "EV зарядна станция": { srcType: "trafo", rooms: [
    ["Зарядни точки AC (Mode 3)", [
      ["AC зарядна 11kW × 4", 44, 0.95, 0.9, "3ph", "C"],
      ["AC зарядна 22kW × 2", 44, 0.95, 0.9, "3ph", "C"],
    ]],
    ["DC Fast Charge", [
      ["DC зарядна 50kW", 50, 0.95, 0.9, "3ph", "C"],
      ["DC зарядна 150kW", 150, 0.95, 0.9, "3ph", "C"],
    ]],
    ["Инфраструктура", [
      ["Осветление паркинг", 3.0, 0.95, 0.9, "3ph", "B"],
      ["Контрол достъп / CCTV", 1.5, 0.9, 0.8, "L1", "C"],
    ]],
  ]},
  "Фотоволтаична централа (ФЕЦ) — СН": { srcType: "trafo", rooms: [["РТ ФЕЦ — инвертори DC/AC", [["Инвертор 1 (110 kW)", 110.0, 1.0, 0.9, "3ph", "C"], ["Инвертор 2 (110 kW)", 110.0, 1.0, 0.9, "3ph", "C"], ["Инвертор 3 (110 kW)", 110.0, 1.0, 0.9, "3ph", "C"], ["Инвертор 4 (110 kW)", 110.0, 1.0, 0.9, "3ph", "C"]]], ["Собствени нужди", [["Осветление площадка", 1.5, 0.95, 0.9, "3ph", "B"], ["Контакти 220V обслужв.", 2.0, 0.9, 0.4, "L1", "C"], ["Мониторинг / SCADA", 0.5, 0.9, 0.9, "L2", "C"], ["Климатик РТ ФЕЦ", 2.0, 0.88, 0.8, "L3", "C"]]], ["Мълниезащита / заземяване", [["Тестово оборудване", 0.5, 0.9, 0.5, "L1", "C"]]]] },
};
function buildTemplateTree(name) {
  const t = LOAD_TEMPLATES[name]; if (!t) return null;
  let id = 1000;
  const grt = { id: ++id, type: "panel", name: "ГРТ", ko: 0.8, children: t.rooms.map(([rn, loads]) => ({
    id: ++id, type: "panel", name: "Подтабло " + rn, ko: 0.9,
    children: loads.map(([nm, p, cf, ku, ph, ch, mot]) => ({ id: ++id, type: "load", name: nm, qty: 1, p, cosphi: cf, ku, phase: ph, char: ch || "C", device: "mcb", motor: !!mot, h: 8 })),
  })) };
  return { id: 100, type: "source", name: "Трафопост / Захранване", srcType: t.srcType, trafo: { Sr: 400, uk: 4, Pcu: 3.25 }, nTrafo: 1, ko: 1, children: [grt] };
}

const DEFAULT_TREE = {
  id: 100, type: "source", name: "Трафопост / Захранване", trafo: { Sr: 630, uk: 4, Pcu: 6.5, Sk: 250 }, ko: 1, children: [
    { id: 1, type: "panel", name: "ГРТ-1 (главно табло)", ko: 0.8, children: [
      { id: 2, type: "panel", name: "Подтабло Етаж 1", ko: 0.9, children: [
        { id: 3, type: "load", name: "Осветление", qty: 1, p: 3.5, cosphi: 0.95, ku: 0.9, phase: "L1" },
        { id: 4, type: "load", name: "Контакти", qty: 1, p: 6.0, cosphi: 0.9, ku: 0.5, phase: "L2" },
        { id: 5, type: "panel", name: "Подтабло Кухня", ko: 0.95, children: [
          { id: 6, type: "load", name: "Готварска печка", qty: 1, p: 7.0, cosphi: 1.0, ku: 0.7, phase: "3ph" },
          { id: 7, type: "load", name: "Аспиратор", qty: 1, p: 0.3, cosphi: 0.9, ku: 0.5, phase: "L3" },
        ] },
      ] },
      { id: 8, type: "panel", name: "Подтабло Етаж 2", ko: 0.9, children: [
        { id: 9, type: "load", name: "Климатици", qty: 3, p: 2.5, cosphi: 0.88, ku: 0.7, phase: "3ph" },
        { id: 10, type: "load", name: "Бойлер", qty: 1, p: 3.0, cosphi: 1.0, ku: 0.6, phase: "L3" },
      ] },
    ] },
  ],
};

// ─── Детюниращ реактор за хармонична защита ─────────────────────────────
// p = степен на детюниране (7% за 4-та харм., 14% за 3-та харм.)
// fr = резонансна честота на LC верига: fr = f0 / sqrt(p/100)
// Избор: p=7% → fr=189 Hz (между 5-та=250Hz и 3-та=150Hz хармоника)
//        p=14% → fr=134 Hz (под 3-та=150Hz)
function calcDetuningReactor(Qc_kvar, p_pct, U = 400) {
  const p = p_pct / 100;
  const omega = 2 * Math.PI * 50;
  // Токът на кондензаторната батерия
  const Ic = (Qc_kvar * 1000) / (Math.sqrt(3) * U);
  // Реактивна мощност на реактора (поглъща p% от Qc)
  const QL_kvar = Qc_kvar * p;
  // Реактивна мощност на кондензаторите при детюниране (увеличена с 1/(1-p))
  const Qc_actual = Qc_kvar / (1 - p);
  // Индуктивност на реактора
  const XL = p * (U * U) / (Qc_kvar * 1000); // Ω (при 50 Hz)
  const L_mH = (XL / omega) * 1000;
  // Резонансна честота
  const fr = 50 / Math.sqrt(p);
  return { Ic, QL_kvar, Qc_actual, XL, L_mH, fr: fr.toFixed(1), p_pct };
}

/* ─── C2: Автоматичен избор на IΔn и device по вид верига ───────────────
 * Логика по Наредба №1/2010 §411.3.3 и IEC 60364-4-41:
 *   - Контакти / влажни помещения / битова техника → rcbo 30 mA
 *   - Двигатели / машини / компресори → rcbo 100 mA
 *   - Осветление в сухи помещения → mcb (без ДТЗ)
 *   - Фидери / табла → без промяна
 *   Ако вече е rcbo/rccb — само актуализира idn.
 * ─────────────────────────────────────────────────────────────────────── */
function autoIdnForNode(node) {
  if (node.type !== "load") return null; // само консуматори
  const nm = (node.name || "").toLowerCase();
  // Ключови думи за групи
  const isSocket   = /контакт|socket|шуко|cee/i.test(nm);
  const isWet      = /баня|душ|wc|тоал|кухн|пералн|съдомиял|бойлер|pool|басей/i.test(nm);
  const isAppliance = /хладилн|фризер|микровл|печк|готварск|бойлер|пералн|съдомиял|климат|aircon|сушилн/i.test(nm);
  const isMotor    = /двигател|мотор|помпа|вентилат|компресор|конвейер|асансьор|motor|pump|fan|compress/i.test(nm) || !!node.motor;
  const isLight    = /осветл|лампа|light|fluor|led|прожект|авар|евакуац/i.test(nm);
  const isHeating  = /отоплен|конвектор|радиат|подово|инфрачервен|heat|boiler|котел/i.test(nm);

  let device = node.device || "mcb";
  let idn    = node.idn    || 30;

  if (isMotor) {
    // Двигатели: 100 mA — моторите имат пускови токове, 30mA ще изключи
    device = "rcbo"; idn = 100;
  } else if (isSocket || isWet || isAppliance) {
    // Контакти и влажни зони: 30 mA директна защита
    device = "rcbo"; idn = 30;
  } else if (isHeating) {
    // Отопление с метален корпус: 100 mA (индиректен допир)
    device = "rcbo"; idn = 100;
  } else if (isLight) {
    // Осветление в сухи помещения: mcb е допустим
    device = "mcb"; idn = node.idn || 30;
  }
  // Ако вече е rcbo/rccb и не попадна в нито един клон — запази
  if (device === "mcb" && ["rcbo", "rccb"].includes(node.device)) {
    device = node.device; // не разграждаме съществуваща ДТЗ
  }

  return { device, idn };
}

// ─── UPS и дизелгенератор — резервно захранване ─────────────────────────
// UPS: оразмеряване по товар + автономност; батерии
function calcUPS(inp) {
  const { pLoad = 5, cosphi = 0.9, autonomyMin = 15, batteryV = 192, effInv = 0.92, agingF = 1.25 } = inp;
  const S_kVA = pLoad / cosphi;                       // необходима привидна мощност
  const S_ups = S_kVA * 1.2;                           // +20% резерв
  const stdUPS = [1, 2, 3, 6, 10, 15, 20, 30, 40, 60, 80, 100, 120, 160, 200, 250, 300, 400, 500];
  const S_sel = stdUPS.find(s => s >= S_ups) ?? 500;
  // Батерии: E = P × t / (η × U) → Ah
  const E_Wh = (pLoad * 1000 * autonomyMin / 60) / effInv * agingF;
  const Ah = E_Wh / batteryV;
  const nBat12 = Math.ceil(batteryV / 12);            // брой 12V блока
  const AhPerBat = Math.ceil(Ah / 5) * 5;             // закръгли до 5 Ah
  return { S_kVA, S_ups, S_sel, E_Wh, Ah, nBat12, AhPerBat, chargeI: Ah / 10 };
}

// Дизелгенератор: оразмеряване с пускови токове и стъпаловидно натоварване
function calcGenset(inp) {
  const { pTotal = 50, cosphi = 0.8, largestMotorKw = 0, startType = "DOL", altitude = 0, temp = 40 } = inp;
  const S_base = pTotal / cosphi;
  // Пусков удар на най-големия двигател (kVA при пуск)
  const startMult = { DOL: 6, "Y-D": 2, VFD: 1.5, Soft: 3 }[startType] ?? 6;
  const S_start = largestMotorKw > 0 ? (largestMotorKw / 0.85) * startMult * 0.35 : 0; // генераторът търпи ~35% от пусковия
  const S_req = Math.max(S_base * 1.1, S_base - largestMotorKw / cosphi + S_start);
  // Дерейтинг: -1%/100m над 1000m, -1%/°C над 40°C
  const deratAlt = altitude > 1000 ? (altitude - 1000) / 100 * 0.01 : 0;
  const deratTemp = temp > 40 ? (temp - 40) * 0.01 : 0;
  const S_derated = S_req / (1 - deratAlt - deratTemp);
  const stdGen = [10, 16, 20, 30, 45, 60, 80, 100, 135, 165, 200, 250, 300, 400, 500, 630, 800, 1000, 1250, 1600, 2000];
  const S_sel = stdGen.find(s => s >= S_derated) ?? 2000;
  // Разход на гориво (l/h при 75% товар, ~0.21 l/kWh)
  const fuel75 = S_sel * cosphi * 0.75 * 0.21;
  return { S_base, S_start, S_req, S_derated, S_sel, fuel75, deratPct: (deratAlt + deratTemp) * 100 };
}

// ─── Слаботокови системи — СОТ, CCTV, LAN, пожароизвестяване ────────────
// Изчисления на консумация, кабели и оразмеряване на захранващи блокове
function calcWeakCurrent(counts) {
  const { pir = 0, mag = 0, cam = 0, sirena = 0, smoke = 0, lan = 0, intercom = 0 } = counts;
  // Консумация (mA @ 12V DC, типови)
  const iPIR = pir * 25, iMag = mag * 5, iSiren = sirena * 350, iSmoke = smoke * 0.1;
  const iSOT = iPIR + iMag + iSiren + iSmoke + 120; // + централа ~120 mA
  // Акумулатор СОТ: 12h автономност по EN 50131-6
  const AhSOT = Math.ceil((iSOT / 1000) * 12 * 1.25);
  // CCTV: камери PoE ~8W или 12V ~500mA
  const pCCTV_W = cam * 8 + (cam > 0 ? 15 : 0); // + NVR ~15W
  // LAN: PoE бюджет
  const poeW = lan * 0 + cam * 8; // само камерите теглят PoE
  // Кабели
  const cables = [];
  if (pir + mag) cables.push({ name: "СОТ кабел (6×0,22 екраниран)", qty: (pir + mag) * 12, unit: "м" });
  if (sirena) cables.push({ name: "Кабел сирена (2×0,75)", qty: sirena * 10, unit: "м" });
  if (cam) cables.push({ name: "FTP cat.6 (камери)", qty: cam * 18, unit: "м" });
  if (lan) cables.push({ name: "FTP cat.6 (розетки)", qty: lan * 15, unit: "м" });
  if (smoke) cables.push({ name: "JY(St)Y 1×2×0,8 (пожар)", qty: smoke * 10, unit: "м" });
  if (intercom) cables.push({ name: "Домофонен кабел (4×0,5)", qty: intercom * 20, unit: "м" });
  return { iSOT, AhSOT, pCCTV_W, poeW, cables,
    psu: iSOT > 1000 ? "12V/3A + акум " + AhSOT + "Ah" : "12V/1,5A + акум " + AhSOT + "Ah",
    switchPoE: cam > 0 ? (cam <= 4 ? "4-портов PoE 60W" : cam <= 8 ? "8-портов PoE 120W" : "16-портов PoE 250W") : null };
}

// ─── Моторен старт — DOL / Y-Δ / VFD / мек старт ──────────────────────
// По IEC 60947-4-1, IEC 60034-12, NEMA MG 1
// inp: { Pn, poles, U=400, efficiency=0.92, pf=0.85, startType, icu=25 }
function calcMotorStart(inp) {
  const { Pn = 5.5, U = 400, efficiency = 0.92, pf = 0.85, startType = "DOL", icu = 25 } = inp;
  // Номинален ток на двигателя
  const In_m = (Pn * 1000) / (Math.sqrt(3) * U * efficiency * pf);
  // Пусков ток по тип пуск
  const startMult = { DOL: 7.0, "Y-D": 2.33, VFD: 1.5, Soft: 3.5 };
  const Ist_mult = startMult[startType] ?? 7.0;
  const Ist = In_m * Ist_mult;
  // Избор на предпазител/прекъсвач — за DOL: тип D (мотор)
  const protChar = startType === "DOL" ? "D" : "C";
  const InProt = DEVICE_RATINGS.find(r => r >= In_m * (startType === "DOL" ? 1.25 : 1.1)) ?? 4000;
  // Проверка дали Ia > Ist (при DOL с D хар. Ia = 20×InProt)
  const IaTrip = (protChar === "D" ? 20 : 10) * InProt;
  const okStart = Ist < IaTrip;
  // Кабел
  const Ib_cable = In_m * 1.0; // нормален работен ток
  // Термична памет (t за достигане на 2×In)
  const tThermal = 30; // s типово при DOL
  // Икономия при VFD
  const savingVFD = startType === "VFD" ? Math.round((1 - 0.7) * Pn * 0.85 * 8000 * 0.15) : 0; // lv/год
  return {
    In_m, Ist, Ist_mult, InProt, protChar, IaTrip, okStart,
    Ib_cable, tThermal, savingVFD,
    label: { DOL: "Директен пуск (DOL)", "Y-D": "Звезда-триъгълник (Y-Δ)", VFD: "Честотен задвижвач (VFD)", Soft: "Мек старт" }[startType] ?? startType,
  };
}

function LoadModule({ ctx }) {
  const U = 400;
  const nextId = useRef(0);
  if (nextId.current === 0) { let mx = 1000; const scan = (n) => { mx = Math.max(mx, n.id || 0); (n.children || []).forEach(scan); }; scan(ctx?.bus?.tree || DEFAULT_TREE); nextId.current = mx + 1; }
  const tree = ctx?.bus?.tree || DEFAULT_TREE;
  const setTreeRaw = (fn) => ctx?.setBus?.((prev) => ({ ...prev, tree: fn(prev.tree || DEFAULT_TREE) }));
  const hist = useRef({ past: [], future: [] });
  const setTree = (fn) => { hist.current.past.push(JSON.stringify(tree)); if (hist.current.past.length > 50) hist.current.past.shift(); hist.current.future = []; setTreeRaw(fn); };
  const undo = () => { const p = hist.current.past.pop(); if (!p) return; hist.current.future.push(JSON.stringify(tree)); setTreeRaw(() => JSON.parse(p)); };
  const redo = () => { const f = hist.current.future.pop(); if (!f) return; hist.current.past.push(JSON.stringify(tree)); setTreeRaw(() => JSON.parse(f)); };

  const upd = (id, patch) => setTree((t) => updateNode(t, id, patch));
  const addLoad = (pid) => setTree((t) => addChild(t, pid, { id: nextId.current++, type: "load", name: "Нов консуматор", qty: 1, p: 1, cosphi: 0.9, ku: 0.8, phase: "3ph" }));
  const addPanel = (pid) => setTree((t) => addChild(t, pid, { id: nextId.current++, type: "panel", name: "Ново подтабло", ko: 0.9, children: [] }));
  const del = (id) => setTree((t) => removeNode(t, id));
  const dup = (id) => setTree((t) => {
    const clone = (n) => ({ ...n, id: nextId.current++, name: n.name + " (копие)", children: n.children ? n.children.map((c) => ({ ...clone(c), name: c.name })) : undefined });
    const walk = (node) => {
      if (!node.children) return node;
      const idx = node.children.findIndex((c) => c.id === id);
      if (idx >= 0) { const cp = clone(node.children[idx]); const ch = node.children.slice(); ch.splice(idx + 1, 0, cp); return { ...node, children: ch }; }
      return { ...node, children: node.children.map(walk) };
    };
    return walk(t);
  });
  // U2 — Keyboard shortcuts
  // Намери parent ID на даден node (за Enter → добавя ред след текущия)
  const parentOf = (id) => {
    let found = null;
    const walk = (n) => {
      for (const c of n.children || []) {
        if (c.id === id) { found = n.id; return; }
        walk(c);
      }
    };
    walk(tree);
    return found;
  };

  // Global keydown: Ctrl+Z = undo, Ctrl+Y/Ctrl+Shift+Z = redo, Delete = изтрий bulk
  // useRef за стабилни референции — избягва пре-регистрация на handler при всеки render
  const undoRef   = useRef(undo);
  const redoRef   = useRef(redo);

  useEffect(() => {
    const handler = (e) => {
      const tag = (e.target && e.target.tagName) || "";
      const inInput = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
      if (e.ctrlKey && e.key === "z" && !inInput) { e.preventDefault(); undoRef.current(); return; }
      if (e.ctrlKey && (e.key === "y" || (e.key === "Z" && e.shiftKey)) && !inInput) { e.preventDefault(); redoRef.current(); return; }
      if (e.key === "Delete" && !inInput && bulkRef.current.size > 0) {
        e.preventDefault();
        const toDelete = new Set(bulkRef.current);
        setTree((t) => { let tt = t; for (const id of toDelete) tt = removeNode(tt, id); return tt; });
        setBulkSel(new Set());
        toast(toDelete.size + " вериги изтрити.", "ok");
      }
      if (e.key === "Escape") { setBulkSel(new Set()); setBulkEdit(false); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []); // регистрира се веднъж

  const autoBalance = () => setTree((t) => {
    const sums = { L1: 0, L2: 0, L3: 0 };
    const loads = [];
    const collect = (n) => { for (const c of n.children || []) { if (c.type === "load" && c.phase !== "3ph") loads.push(c.id); else if (c.type === "panel") collect(c); if (c.type === "panel") {} } };
    const collectAll = (n) => { for (const c of n.children || []) { if (c.type === "load" && c.phase !== "3ph") { const a = aggregate(c); loads.push({ id: c.id, P: a.Pdem }); } if (c.type === "panel") collectAll(c); } };
    loads.length = 0; collectAll(t);
    loads.sort((a, b) => b.P - a.P);
    const assign = {};
    for (const l of loads) { const ph = Object.keys(sums).reduce((m, k) => (sums[k] < sums[m] ? k : m), "L1"); sums[ph] += l.P; assign[l.id] = ph; }
    const apply = (n) => ({ ...n, children: n.children ? n.children.map((c) => { const nn = assign[c.id] ? { ...c, phase: assign[c.id] } : c; return nn.children ? apply(nn) : nn; }) : undefined });
    return apply(t);
  });

  // C2 — Автоматичен IΔn по вид верига
  const applyAutoIdn = () => {
    let changed = 0;
    setTree((t) => {
      const walk = (n) => {
        const newChildren = (n.children || []).map((c) => {
          const updated = walk(c);
          if (c.type === "load") {
            const patch = autoIdnForNode(c);
            if (patch && (patch.device !== (c.device || "mcb") || patch.idn !== (c.idn || 30))) {
              changed++;
              return { ...c, ...patch };
            }
          }
          return updated;
        });
        return { ...n, children: newChildren };
      };
      return walk(t);
    });
    // Toast след next tick (setTree е async)
    setTimeout(() => {
      if (changed > 0) toast("ДТЗ актуализирани: " + changed + " вериги — rcbo/rccb и IΔn по Наредба №1/2010.", "ok");
      else toast("Всички вериги вече имат подходяща защита — нищо не е променено.", "info");
    }, 50);
  };

  const agg = useMemo(() => aggregate(tree), [tree]);

  // C3 — Компенсация на реактивна мощност
  const [compTarget, setCompTarget] = useState(0.95);  // целеви cos φ
  const [compHarm, setCompHarm]     = useState(false);  // с дроселни филтри (при хармоници)

  // B2 — Bulk edit
  const [bulkSel, setBulkSel] = useState(new Set());
  // M6 — Collapse/expand табла
  const [collapsed, setCollapsed] = useState(new Set());
  const toggleCollapse = (id) => setCollapsed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const collapseAll = () => setCollapsed(new Set((() => { const ids = []; const w = (n) => { if (n.type === "panel" || n.type === "source") { if ((n.children||[]).length) ids.push(n.id); (n.children||[]).forEach(w); } }; w(tree); return ids; })()));
  const expandAll  = () => setCollapsed(new Set());

  // U4 — Search/filter в дървото
  const [treeSearch, setTreeSearch] = useState("");
  const searchMatch = (node) => {
    if (!treeSearch.trim()) return true;
    const q = treeSearch.toLowerCase();
    const nm = (node.name || "").toLowerCase();
    return nm.includes(q);
  };

  // U1 — Drag-and-drop пренареждане
  const [dragId, setDragId]         = useState(null);
  const [dropTarget, setDropTarget] = useState(null); // { id, pos: "before"|"after" }
  const onDragStart = (e, id) => { setDragId(id); e.dataTransfer.effectAllowed = "move"; };
  const onDragEnd   = ()      => { setDragId(null); setDropTarget(null); };
  const onDragOver  = (e, id, pos) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDropTarget({ id, pos }); };
  const onDrop      = (e, id, pos) => {
    e.preventDefault();
    if (dragId && dragId !== id) setTree((t) => moveNode(t, dragId, id, pos));
    setDragId(null); setDropTarget(null);
  };
  const [bulkEdit, setBulkEdit] = useState(false);
  const [bulkPatch, setBulkPatch] = useState({ char: "C", device: "mcb", ku: 0.8, phase: "L1", icu: 6 });
  // useRef за keydown handler — трябва да са след useState декларациите
  const bulkRef  = useRef(bulkSel);
  const beditRef = useRef(bulkEdit);
  useEffect(() => { bulkRef.current  = bulkSel;  }, [bulkSel]);
  useEffect(() => { beditRef.current = bulkEdit; }, [bulkEdit]);
  const toggleBulk = (id) => setBulkSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const applyBulk = () => {
    const patch = {};
    if (bulkPatch._char)   patch.char   = bulkPatch.char;
    if (bulkPatch._device) patch.device = bulkPatch.device;
    if (bulkPatch._ku)     patch.ku     = bulkPatch.ku;
    if (bulkPatch._phase)  patch.phase  = bulkPatch.phase;
    if (bulkPatch._icu)    patch.icu    = bulkPatch.icu;
    if (!Object.keys(patch).length) return;
    setTree(t => { let tt = t; for (const id of bulkSel) tt = updateNode(tt, id, patch); return tt; });
    setBulkSel(new Set()); setBulkEdit(false);
  };

  // B3 — CSV paste
  const [showCsvPaste, setShowCsvPaste] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvTarget, setCsvTarget] = useState("");
  const applyCsv = () => {
    const lines = csvText.trim().split(/\r?\n/).filter(l => l.trim() && !l.startsWith("#"));
    const nodes = [];
    for (const line of lines) {
      const cols = line.split(/[\t;,]/).map(s => s.trim());
      const [name, p, cosphi, ku, phase, char_, device] = cols;
      if (!name) continue;
      nodes.push({ id: nextId.current++, type: "load", name, qty: 1, p: parseFloat(p) || 1, cosphi: parseFloat(cosphi) || 0.9, ku: parseFloat(ku) || 0.8, phase: phase || "3ph", char: char_ || "C", device: device || "mcb", idn: 30, icu: 6, motor: false, h: 8 });
    }
    if (!nodes.length) return;
    setTree(t => { let tt = t; const pid = csvTarget ? +csvTarget : (t.children && t.children[0] && t.children[0].id) || t.id; for (const n of nodes) tt = addChild(tt, pid, n); return tt; });
    setCsvText(""); setShowCsvPaste(false);
    toast("Импортирани " + nodes.length + " реда от CSV.", "ok");
  };
  const Pr = agg.Pdem, Qr = agg.Qdem;
  const Sr = Math.hypot(Pr, Qr);
  const cosAvg = Sr > 0 ? Pr / Sr : 1;
  const Ir = Sr > 0 ? (Sr * 1000) / (Math.sqrt(3) * U) : 0;
  const iL = agg.phase;
  const maxP = Math.max(iL.L1, iL.L2, iL.L3, 0.001);
  const avgP = (iL.L1 + iL.L2 + iL.L3) / 3;
  const imbalance = avgP > 0 ? ((maxP - avgP) / avgP) * 100 : 0;

  const sendToCable = () => {
    ctx?.setBus?.((prev) => ({ ...prev, tree }));
    ctx?.goTo?.("cable");
  };
  const sendToCableRoutes = () => {
    ctx?.setBus?.((prev) => ({ ...prev, tree }));
    ctx?.goTo?.("cable");
  };
  const sendToPanel = () => {
    const circuits = (tree.children || []).map((c) => {
      const Ib = nodeIb(c);
      const threePh = c.type === "panel" || c.phase === "3ph";
      const In = DEVICE_RATINGS.find((x) => x >= Ib) ?? 400;
      return { name: c.name, poles: threePh ? "3P" : "1P", phase: threePh ? "L1" : c.phase, In, char: c.char || "C", device: c.device || "mcb", idn: c.idn || 30, Ib: Math.round(Ib * 10) / 10, section: "" };
    });
    ctx?.setBus?.((prev) => ({ ...prev, circuits, tree }));
    ctx?.goTo?.("panel");
  };
  const sendToSld = () => {
    ctx?.setBus?.((prev) => ({ ...prev, tree }));
    ctx?.goTo?.("sld");
  };

  // B1 — AI попълване на консуматори
  const [aiText, setAiText] = useState("");
  const [aiTarget, setAiTarget] = useState(""); // id на таблото
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [showAi, setShowAi] = useState(false);
  const runAiFill = async (pid) => {
    if (!aiText.trim()) return;
    setAiLoading(true); setAiError("");
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6", max_tokens: 1500,
          system: "Ти си инженер-електротехник. Потребителят описва консуматори на свободен език (BG или EN). Върни САМО валиден JSON масив от обекти без никакъв друг текст. Всеки обект: {\"name\":\"string\",\"qty\":int,\"p\":float_kW,\"cosphi\":float,\"ku\":float,\"phase\":\"L1\"|\"L2\"|\"L3\"|\"3ph\",\"char\":\"B\"|\"C\"|\"D\",\"device\":\"mcb\"|\"rcbo\",\"motor\":bool,\"h\":int}. p е мощността в kW на един брой. ku е коефициент на използване 0.4-1.0. За двигатели: char=D, motor=true. За осветление: char=B, ku=0.9. cosphi: осветл 0.95, контакти 0.9, двигатели 0.85, отопление 1.0. Ако не знаеш нещо — предполагай разумна типова стойност.",
          messages: [{ role: "user", content: aiText }]
        })
      });
      const d = await res.json();
      const raw = (d.content || []).map(x => x.text || "").join("");
      const clean = raw.replace(/```[a-z]*|```/g, "").trim();
      const arr = JSON.parse(clean);
      if (!Array.isArray(arr)) throw new Error("Не е масив");
      setTree((t) => {
        let tt = t;
        for (const item of arr) {
          const node = { id: nextId.current++, type: "load", name: item.name || "Консуматор", qty: +item.qty || 1, p: +item.p || 1, cosphi: +item.cosphi || 0.9, ku: +item.ku || 0.8, phase: item.phase || "3ph", char: item.char || "C", device: item.device || "mcb", idn: 30, icu: 6, motor: !!item.motor, h: +item.h || 8 };
          tt = addChild(tt, pid || (t.children && t.children[0] && t.children[0].id) || t.id, node);
        }
        return tt;
      });
      setAiText(""); setShowAi(false);
      toast("AI добави " + arr.length + " консуматора успешно.", "ok");
    } catch (e) { setAiError("Грешка: " + e.message); }
    setAiLoading(false);
  };

  const cell = "rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 outline-none focus:border-teal-500";

  const cnums = useMemo(() => circuitNumbers(tree), [tree]);
  const renderLoad = (node, depth) => {
    const isDragging  = dragId === node.id;
    const isDropBefore = dropTarget?.id === node.id && dropTarget?.pos === "before";
    const isDropAfter  = dropTarget?.id === node.id && dropTarget?.pos === "after";
    return (
    <div key={node.id}>
      {/* Drop zone — ПРЕДИ реда */}
      <div
        className={`h-0.5 transition-all mx-2 rounded ${isDropBefore ? "bg-teal-400 h-1" : "bg-transparent"}`}
        onDragOver={(e) => onDragOver(e, node.id, "before")}
        onDrop={(e) => onDrop(e, node.id, "before")}
      />
      <div
        className={`flex items-center gap-2 py-1 border-t border-slate-100 transition-opacity ${isDragging ? "opacity-30" : ""}`}
        style={{ paddingLeft: 12 + depth * 20 }}
        onDragOver={(e) => onDragOver(e, node.id, "after")}
        onDrop={(e) => onDrop(e, node.id, "after")}
      >
      {/* U1: drag handle */}
      <span
        draggable
        onDragStart={(e) => onDragStart(e, node.id)}
        onDragEnd={onDragEnd}
        className="cursor-grab active:cursor-grabbing text-slate-300 hover:text-slate-500 shrink-0 select-none text-base leading-none px-0.5"
        title="Влачи за пренареждане"
      >⠿</span>
      <span className="text-[10px] font-mono text-teal-600 w-8 shrink-0">{cnums[node.id] ? "Q" + cnums[node.id].num : "└"}</span>
      {treeSearch && searchMatch(node) && <span className="text-[9px] bg-amber-200 text-amber-900 rounded px-1 shrink-0">✓</span>}
      <input className={cell + " flex-1 min-w-[120px]"} value={node.name} onChange={(e) => upd(node.id, { name: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const pid = parentOf(node.id);
            if (pid != null) {
              addLoad(pid);
              // focus ще се случи автоматично при DOM update
            }
          }
        }}
      />
      <input type="number" min="1" title="брой" className={cell + " w-12"} value={node.qty} onChange={(e) => upd(node.id, { qty: +e.target.value })} />
      <input type="number" step="0.1" title="P, kW" className={cell + " w-16"} value={node.p} onChange={(e) => upd(node.id, { p: +e.target.value })} />
      <input type="number" step="0.01" title="cos φ" className={cell + " w-16"} value={node.cosphi} onChange={(e) => upd(node.id, { cosphi: +e.target.value })} />
      <input type="number" step="0.05" title="Ки" className={cell + " w-14"} value={node.ku} onChange={(e) => upd(node.id, { ku: +e.target.value })} />
      <select className={cell + " w-20"} value={node.phase} onChange={(e) => upd(node.id, { phase: e.target.value })}>
        <option value="L1">L1</option><option value="L2">L2</option><option value="L3">L3</option><option value="3ph">3ф</option>
      </select>
      <select title="характеристика" className={cell + " w-14"} value={node.char || "C"} onChange={(e) => upd(node.id, { char: e.target.value })}>
        <option value="B">B</option><option value="C">C</option><option value="D">D</option>
      </select>
      <select title="тип апарат" className={cell + " w-16"} value={node.device || "mcb"} onChange={(e) => upd(node.id, { device: e.target.value })}>
        {DEVICE_OPTS.map(([v, l]) => <option key={v} value={v}>{DEVICE_LABEL[v]}</option>)}
      </select>
      {["rcbo", "rccb"].includes(node.device) && (
        <select title="IΔn (mA)" className={cell + " w-16"} value={node.idn || 30} onChange={(e) => upd(node.id, { idn: +e.target.value })}>
          <option value={10}>10mA</option><option value={30}>30mA</option><option value={100}>100mA</option><option value={300}>300mA</option>
        </select>
      )}
      {/* C2: Предложение за ДТЗ ако апаратът е mcb но изглежда трябва rcbo */}
      {(() => {
        const sug = autoIdnForNode(node);
        if (!sug) return null;
        const curDev = node.device || "mcb";
        if (sug.device === "rcbo" && curDev === "mcb") {
          return (
            <button
              title={"Предложение по Наредба №1/2010: смени на rcbo " + sug.idn + "mA"}
              onClick={() => upd(node.id, { device: sug.device, idn: sug.idn })}
              className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-100 whitespace-nowrap"
            >rcbo {sug.idn}mA?</button>
          );
        }
        return null;
      })()}
      <select title="изключвателна способност Icu, kA" className={cell + " w-16"} value={node.icu || 6} onChange={(e) => upd(node.id, { icu: +e.target.value })}>
        {[6, 10, 16, 25, 36, 50, 70].map((v) => <option key={v} value={v}>{v}kA</option>)}
      </select>
      <label title="двигател (пусков ток ≈7×Ib)" className="flex items-center gap-0.5 text-[11px] text-slate-500 whitespace-nowrap"><input type="checkbox" checked={!!node.motor} onChange={(e) => upd(node.id, { motor: e.target.checked })} className="rounded" />⚙</label>
      <input type="number" min="0" max="24" title="часове работа на ден (за енергиен разчет)" className={cell + " w-14"} value={node.h ?? 8} onChange={(e) => upd(node.id, { h: +e.target.value })} />
      <button title="дублирай" onClick={() => dup(node.id)} className="text-slate-400 hover:text-teal-600 text-sm px-0.5">⧉</button>
      <button onClick={() => del(node.id)} className="text-slate-300 hover:text-rose-500 text-lg leading-none px-1">×</button>
      </div>
      {/* Drop zone — СЛЕД реда */}
      <div
        className={`h-0.5 transition-all mx-2 rounded ${isDropAfter ? "bg-teal-400 h-1" : "bg-transparent"}`}
        onDragOver={(e) => onDragOver(e, node.id, "after")}
        onDrop={(e) => onDrop(e, node.id, "after")}
      />
    </div>
    );
  }

  const renderNode = (node, depth, isRoot) => {
    if (node.type === "load") return renderLoad(node, depth);
    const a = aggregate(node);
    const isSource = node.type === "source";
    const hasChildren = (node.children || []).length > 0;
    const isCollapsed = collapsed.has(node.id);
    const setTrafo = (k, v) => upd(node.id, { trafo: { ...(node.trafo || {}), [k]: v } });
    return (
      <div key={node.id}>
        <div className={`flex flex-wrap items-center gap-2 py-2 border-t border-slate-100 ${isSource ? "bg-amber-50/70" : "bg-slate-50/60"}`} style={{ paddingLeft: 12 + depth * 20 }}>
          {/* M6: collapse toggle */}
          {hasChildren ? (
            <button
              onClick={() => toggleCollapse(node.id)}
              title={isCollapsed ? "разгъни" : "сгъни"}
              className={`text-xs font-bold w-4 shrink-0 leading-none ${isSource ? "text-amber-600" : "text-teal-600"} hover:opacity-60`}
            >{isCollapsed ? "▶" : "▼"}</button>
          ) : (
            <span className={`text-xs font-bold w-4 shrink-0 ${isSource ? "text-amber-600" : "text-teal-600"}`}>{isSource ? "⌁" : "—"}</span>
          )}
          <input className={cell + " font-medium min-w-[150px] flex-1"} value={node.name} onChange={(e) => upd(node.id, { name: e.target.value })} />
          {isSource ? (
            <>
              <select title="вид захранване" className={cell + " w-32"} value={node.srcType === "grid" ? "grid" : "trafo"} onChange={(e) => upd(node.id, { srcType: e.target.value })}>
                <option value="trafo">Трансформатор</option>
                <option value="grid">Мрежа НН (ТНН)</option>
              </select>
              {node.srcType !== "grid" ? (
                <>
                  <select title="стандартна гама 20/0,4 kV" className={cell + " w-40"} value={TRAFO_CATALOG.some((t) => t.Sr === (node.trafo?.Sr) && t.uk === (node.trafo?.uk)) ? node.trafo.Sr + "|" + node.trafo.uk : "custom"}
                    onChange={(e) => { if (e.target.value === "custom") return; const [Sr, uk] = e.target.value.split("|").map(Number); const t = TRAFO_CATALOG.find((x) => x.Sr === Sr && x.uk === uk); if (t) upd(node.id, { trafo: { ...(node.trafo || {}), Sr: t.Sr, uk: t.uk, Pcu: t.Pcu } }); }}>
                    <option value="custom">— по избор —</option>
                    {TRAFO_CATALOG.map((t) => <option key={t.Sr + "|" + t.uk} value={t.Sr + "|" + t.uk}>{t.Sr} kVA · uk {t.uk}% · Pk {t.Pcu} kW</option>)}
                  </select>
                  <span className="text-[11px] text-slate-500">Брой</span>
                  <select title="брой машини" className={cell + " w-14"} value={node.nTrafo || 1} onChange={(e) => upd(node.id, { nTrafo: +e.target.value })}>
                    <option value={1}>×1</option><option value={2}>×2</option><option value={3}>×3</option>
                  </select>
                  {(node.nTrafo || 1) > 1 && (
                    <select title="режим на работа" className={cell + " w-32"} value={node.parallel === false ? "solo" : "par"} onChange={(e) => upd(node.id, { parallel: e.target.value === "par" })}>
                      <option value="par">в паралел</option>
                      <option value="solo">самостоятелно</option>
                    </select>
                  )}
                  <span className="text-[11px] text-slate-500">Sr</span>
                  <input type="number" title="kVA" className={cell + " w-20"} value={node.trafo?.Sr ?? 630} onChange={(e) => setTrafo("Sr", +e.target.value)} />
                  <span className="text-[11px] text-slate-500">kVA · uk</span>
                  <input type="number" step="0.1" title="%" className={cell + " w-16"} value={node.trafo?.uk ?? 4} onChange={(e) => setTrafo("uk", +e.target.value)} />
                  <span className="text-[11px] text-slate-500">% · Pk</span>
                  <input type="number" step="0.1" title="kW" className={cell + " w-16"} value={node.trafo?.Pcu ?? 6.5} onChange={(e) => setTrafo("Pcu", +e.target.value)} />
                  <span className="text-[11px] text-slate-500">kW</span>
                  <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">Pр {fmt(a.Pdem, 1)} kW · {fmt((Math.hypot(a.Pdem, a.Qdem) / (((node.nTrafo || 1)) * (node.trafo?.Sr || 630))) * 100, 0)}% натов.</span>
                </>
              ) : (
                <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">3~400/230 V от ТНН · Pр {fmt(a.Pdem, 1)} kW · Ik в началото се задава в модул „Токове на к.с."</span>
              )}
              <button onClick={() => addPanel(node.id)} className="rounded border border-teal-600 px-2 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50">+ ГРТ (главно табло)</button>
            </>
          ) : (
            <>
              <span className="text-[11px] text-slate-500">Ко</span>
              <input type="number" step="0.05" min="0.1" max="1" className={cell + " w-16"} value={node.ko} onChange={(e) => upd(node.id, { ko: +e.target.value })} />
              <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">Pр {fmt(a.Pdem, 1)} kW</span>
              {!isRoot && (() => {
                const InF = node.In ?? (DEVICE_RATINGS.find((x) => x >= nodeIb(node)) ?? 4000);
                const isBig = InF >= 630;
                const L = lsiOf(node);
                const setL = (k, v) => upd(node.id, { lsi: { ...L, [k]: +v } });
                return (
                  <>
                    {!isBig && (<><span className="text-[11px] text-slate-500">хар.</span>
                    <select className={cell + " w-14"} value={node.char || "C"} onChange={(e) => upd(node.id, { char: e.target.value })}>
                      <option value="B">B</option><option value="C">C</option><option value="D">D</option>
                    </select></>)}
                    <select title="тип апарат" className={cell + " w-16"} value={node.device || "mcb"} onChange={(e) => upd(node.id, { device: e.target.value })}>
                      {DEVICE_OPTS.map(([v, l]) => <option key={v} value={v}>{DEVICE_LABEL[v]}</option>)}
                    </select>
                    {["rcbo", "rccb"].includes(node.device) && (
                      <select title="IΔn (mA)" className={cell + " w-16"} value={node.idn || 30} onChange={(e) => upd(node.id, { idn: +e.target.value })}>
                        <option value={10}>10mA</option><option value={30}>30mA</option><option value={100}>100mA</option><option value={300}>300mA</option>
                      </select>
                    )}
                    {isBig && (
                      <span className="flex items-center gap-1 rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5">
                        <span className="text-[10px] font-semibold text-indigo-600">LSI {InF}A</span>
                        <select title="Ir (×In)" className={cell + " w-16 text-[11px]"} value={L.ir} onChange={(e) => setL("ir", e.target.value)}>
                          {[0.7, 0.8, 0.9, 1.0].map((v) => <option key={v} value={v}>Ir {v}</option>)}
                        </select>
                        <select title="tr, s (при 6×Ir)" className={cell + " w-14 text-[11px]"} value={L.tr} onChange={(e) => setL("tr", e.target.value)}>
                          {[4, 8, 12, 16].map((v) => <option key={v} value={v}>tr {v}</option>)}
                        </select>
                        <select title="Isd (×Ir)" className={cell + " w-16 text-[11px]"} value={L.isd} onChange={(e) => setL("isd", e.target.value)}>
                          {[2, 4, 6, 8, 10].map((v) => <option key={v} value={v}>Isd {v}</option>)}
                        </select>
                        <select title="tsd, s" className={cell + " w-16 text-[11px]"} value={L.tsd} onChange={(e) => setL("tsd", e.target.value)}>
                          {[0, 0.1, 0.2, 0.3, 0.4].map((v) => <option key={v} value={v}>tsd {v}</option>)}
                        </select>
                      </span>
                    )}
                  </>
                );
              })()}
              <button onClick={() => addLoad(node.id)} className="rounded bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-700">+ консуматор</button>
              <button onClick={() => addPanel(node.id)} className="rounded border border-teal-600 px-2 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50">+ подтабло</button>
              {!isRoot && (<>
                <select title="изключвателна способност Icu, kA" className={cell + " w-16"} value={node.icu || 25} onChange={(e) => upd(node.id, { icu: +e.target.value })}>
                  {[6, 10, 16, 25, 36, 50, 70].map((v) => <option key={v} value={v}>{v}kA</option>)}
                </select>
                <button title="дублирай с цялото съдържание" onClick={() => dup(node.id)} className="text-slate-400 hover:text-teal-600 text-sm px-0.5">⧉</button>
                <button onClick={() => del(node.id)} className="text-slate-300 hover:text-rose-500 text-lg leading-none px-1">×</button>
              </>)}
            </>
          )}
        </div>
        {/* M6: скрий децата когато е сгънато */}
        {!isCollapsed && (node.children || []).map((ch) => renderNode(ch, depth + 1, false))}
        {/* M6: summary badge при сгъната секция */}
        {isCollapsed && hasChildren && (
          <div className="border-t border-slate-100 py-1.5" style={{ paddingLeft: 28 + depth * 20 }}>
            <span className="text-[11px] text-slate-400 italic">
              {(node.children || []).filter(c => c.type === "load").length} консуматора
              {(node.children || []).filter(c => c.type === "panel").length > 0 && ` + ${(node.children || []).filter(c => c.type === "panel").length} подтабла`}
              {" · "}{fmt(a.Pdem, 1)} kW · {fmt((Math.hypot(a.Pdem, a.Qdem) / (node.type === "source" && node.trafo ? ((node.nTrafo||1)*node.trafo.Sr) : Math.hypot(a.Pdem,a.Qdem)||1)) * 100, 0)}% натов.
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-800">Йерархия на таблата</h3>
          <div className="flex items-center gap-2">
            <select title="зареди типов обект" className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600" value="" onChange={(e) => { if (!e.target.value) return; const t = buildTemplateTree(e.target.value); const n2 = e.target.value; e.target.value = ""; if (t) appConfirm("Зареждане на шаблон: " + n2 + ". Текущото дърво ще бъде заменено. Продължавам?").then((ok) => { if (ok) setTree(() => t); }); }}>
              <option value="">📋 Шаблон…</option>
              {Object.keys(LOAD_TEMPLATES).map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <button onClick={undo} title="отмени (undo)" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">↶ Отмени</button>
            <button onClick={redo} title="възстанови (redo)" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">↷ Върни</button>
            <button onClick={() => setBulkEdit(v => !v)} title="маркирай няколко реда и промени наведнъж" className={`rounded-md border px-2.5 py-1 text-xs font-medium ${bulkEdit ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}>☑ Bulk edit{bulkSel.size > 0 ? ` (${bulkSel.size})` : ""}</button>
            <button onClick={() => setShowCsvPaste(v => !v)} title="paste от Excel / CSV файл" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">📋 CSV paste</button>
            <button onClick={collapseAll} title="сгъни всички табла" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">▶ Сгъни</button>
            {/* U4: Search */}
            <div className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1">
              <span className="text-slate-400 text-xs">🔍</span>
              <input type="text" className="w-32 text-xs outline-none bg-transparent" placeholder="Търси консуматор…"
                value={treeSearch} onChange={e => setTreeSearch(e.target.value)} />
              {treeSearch && <button onClick={() => setTreeSearch("")} className="text-slate-400 hover:text-slate-600 text-xs">×</button>}
            </div>
            <button onClick={expandAll}   title="разгъни всички табла" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">▼ Разгъни</button>
            <button onClick={undo} title="Отмени (Ctrl+Z)" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">↩</button>
            <button onClick={redo} title="Върни (Ctrl+Y)" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">↪</button>
            <span className="text-[11px] text-slate-400">⧉ дублира · ⚙ двигател · <kbd className="rounded bg-slate-200 px-1 text-[10px]">Enter</kbd> нов ред · <kbd className="rounded bg-slate-200 px-1 text-[10px]">Del</kbd> изтрий · <kbd className="rounded bg-slate-200 px-1 text-[10px]">Ctrl+Z</kbd> отмени</span>
          </div>
        </div>
        {/* Bulk edit toolbar */}
        {bulkEdit && bulkSel.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-5 py-2 bg-indigo-50 border-b border-indigo-100 text-xs">
            <span className="font-medium text-indigo-700">{bulkSel.size} маркирани →</span>
            <label className="flex items-center gap-1"><input type="checkbox" onChange={e => setBulkPatch(p => ({...p, _char: e.target.checked}))} />Характ.
              <select className="rounded border border-slate-300 bg-white px-1 py-0.5" value={bulkPatch.char} onChange={e => setBulkPatch(p => ({...p, char: e.target.value, _char: true}))}>
                <option>B</option><option>C</option><option>D</option>
              </select>
            </label>
            <label className="flex items-center gap-1"><input type="checkbox" onChange={e => setBulkPatch(p => ({...p, _device: e.target.checked}))} />Тип
              <select className="rounded border border-slate-300 bg-white px-1 py-0.5" value={bulkPatch.device} onChange={e => setBulkPatch(p => ({...p, device: e.target.value, _device: true}))}>
                {DEVICE_OPTS.map(([v]) => <option key={v} value={v}>{DEVICE_LABEL[v]}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1"><input type="checkbox" onChange={e => setBulkPatch(p => ({...p, _phase: e.target.checked}))} />Фаза
              <select className="rounded border border-slate-300 bg-white px-1 py-0.5" value={bulkPatch.phase} onChange={e => setBulkPatch(p => ({...p, phase: e.target.value, _phase: true}))}>
                <option value="L1">L1</option><option value="L2">L2</option><option value="L3">L3</option><option value="3ph">3ф</option>
              </select>
            </label>
            <label className="flex items-center gap-1"><input type="checkbox" onChange={e => setBulkPatch(p => ({...p, _ku: e.target.checked}))} />Ки
              <input type="number" step="0.05" min="0.1" max="1" className="rounded border border-slate-300 bg-white w-14 px-1 py-0.5" value={bulkPatch.ku} onChange={e => setBulkPatch(p => ({...p, ku: +e.target.value, _ku: true}))} />
            </label>
            <button onClick={applyBulk} className="rounded-md bg-indigo-600 px-3 py-1 text-white hover:bg-indigo-700">Приложи</button>
            <button onClick={() => { setBulkSel(new Set()); setBulkEdit(false); }} className="text-slate-500 hover:text-slate-700">✕</button>
          </div>
        )}
        {/* CSV paste panel */}
        {showCsvPaste && (
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 space-y-2">
            <p className="text-[11px] text-slate-500">Paste от Excel (Tab/; разделени): <b>Наименование · P kW · cosφ · Ки · Фаза · Характ. · Тип</b></p>
            <textarea className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono outline-none focus:border-teal-400" rows={4}
              placeholder={"Осветление\t2.4\t0.95\t0.9\t3ph\tB\tmcb\nКлиматик\t3.5\t0.88\t0.7\tL1\tC\tmcb"}
              value={csvText} onChange={e => setCsvText(e.target.value)} />
            <div className="flex items-center gap-2">
              <select className="rounded border border-slate-300 bg-white px-2 py-1 text-xs outline-none" value={csvTarget} onChange={e => setCsvTarget(e.target.value)}>
                <option value="">→ в първото табло</option>
                {(() => { const opts = []; const w = (n) => { if (n.type === "panel") { opts.push(<option key={n.id} value={n.id}>{n.name}</option>); (n.children||[]).forEach(w); } }; (tree.children||[]).forEach(w); return opts; })()}
              </select>
              <button onClick={applyCsv} disabled={!csvText.trim()} className="rounded-md bg-teal-600 px-4 py-1 text-xs text-white hover:bg-teal-700 disabled:opacity-40">Импортирай</button>
              <button onClick={() => setShowCsvPaste(false)} className="text-xs text-slate-500 hover:text-slate-700">Отмени</button>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <div className="min-w-[640px] border-b border-slate-100">
            {renderNode(tree, 0, true)}
          </div>
        </div>
        <p className="text-[11px] text-slate-400 mt-3">Всяко табло сумира децата си и прилага своя Ко. Ки и cos φ се задават на ниво консуматор. Колоните на консуматора са: наименование · брой · P(kW) · cos φ · Ки · фаза.</p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-800 mb-4">Изчислителни резултати (главно табло)</h3>
          <div className="rounded-xl bg-slate-900 p-5 text-center mb-4">
            <div className="text-[11px] uppercase tracking-widest text-teal-300/80">Изчислителен ток Iр</div>
            <div className="font-mono text-4xl font-semibold text-white mt-1">{fmt(Ir, 1)} <span className="text-lg text-slate-400">A</span></div>
            <div className="text-xs text-slate-400 mt-1">3-фазна · {U} V · cos φ {fmt(cosAvg, 2)}</div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Readout label="Инст. мощност Pинст" value={fmt(agg.Pinst, 1)} unit="kW" />
            <Readout label="Изчисл. мощност Pр" value={fmt(Pr, 1)} unit="kW" />
            <Readout label="Реактивна Qр" value={fmt(Qr, 1)} unit="kVAr" />
            <Readout label="Пълна Sр" value={fmt(Sr, 1)} unit="kVA" />
            {(() => { let kwh = 0; const walk = (n) => { for (const c of n.children || []) { if (c.type === "load") kwh += (c.qty || 0) * (c.p || 0) * (c.ku || 0) * (c.h ?? 8); else walk(c); } }; walk(tree); return (<>
              <Readout label="Енергия / ден" value={fmt(kwh, 0)} unit="kWh" />
              <Readout label="Енергия / година" value={fmt(kwh * 365 / 1000, 1)} unit="MWh" />
            </>); })()}
          </div>
          <button onClick={sendToCable} className="mt-4 w-full rounded-md bg-teal-600 py-2.5 text-sm font-medium text-white hover:bg-teal-700">
            Използвай Iр в кабелния модул →
          </button>
          <button onClick={sendToCableRoutes} className="mt-2 w-full rounded-md border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Оразмери кабелите по трасета →
          </button>
          <button onClick={sendToPanel} className="mt-2 w-full rounded-md border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Прати клоновете на ГРТ към таблото →
          </button>
          <button onClick={sendToSld} className="mt-2 w-full rounded-md border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Виж йерархичната еднолинейна схема →
          </button>
        </section>

        {/* B1 — AI попълване на консуматори */}
        <section className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
          <div className="flex items-center justify-between mb-2">
            <div>
              <span className="text-sm font-semibold text-slate-800">AI попълване на консуматори</span>
              <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-medium text-indigo-600">claude-sonnet</span>
            </div>
            <button onClick={() => setShowAi(v => !v)} className="text-xs text-indigo-600 hover:underline">{showAi ? "▲ скрий" : "▼ разгъни"}</button>
          </div>
          {showAi && (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-500">Опиши консуматорите на свободен език — AI ще генерира редове в дървото автоматично.</p>
              <textarea
                className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
                rows={3} placeholder={"3 климатика Daikin 3.5kW, компресор 7.5kW, осветление LED 2.4kW, 6 шприц машини по 11kW с двигатели..."}
                value={aiText} onChange={e => setAiText(e.target.value)}
              />
              <div className="flex items-center gap-2">
                <select className="rounded border border-slate-300 bg-white px-2 py-1 text-xs outline-none"
                  value={aiTarget} onChange={e => setAiTarget(e.target.value)}>
                  <option value="">→ в първото табло</option>
                  {(() => { const opts = []; const w = (n) => { if (n.type === "panel") { opts.push(<option key={n.id} value={n.id}>{n.name}</option>); (n.children||[]).forEach(w); } }; (tree.children||[]).forEach(w); return opts; })()}
                </select>
                <button onClick={() => runAiFill(aiTarget ? +aiTarget : null)}
                  disabled={aiLoading || !aiText.trim()}
                  className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40">
                  {aiLoading ? "⟳ генерира..." : "⚡ Добави консуматори"}
                </button>
              </div>
              {aiError && <p className="text-[11px] text-rose-600">{aiError}</p>}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-800">Баланс по фази (цял обект)</h3>
            <div className="flex gap-2">
              <button onClick={applyAutoIdn}
                title="Автоматично задава rcbo + IΔn на всяка верига по Наредба №1/2010 (контакти→30mA, двигатели→100mA, осветление→mcb)"
                className="rounded-md border border-indigo-400 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100">
                ⚡ Авт. ДТЗ
              </button>
              <button onClick={autoBalance} className="rounded-md border border-teal-600 px-3 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50">Разпредели оптимално</button>
            </div>
          </div>
          <div className="space-y-3">
            {["L1", "L2", "L3"].map((ph, i) => {
              const val = iL[ph];
              const pct = (val / maxP) * 100;
              return (
                <div key={ph} className="flex items-center gap-3">
                  <span className="w-7 text-xs font-mono font-semibold" style={{ color: PHASE_COLORS[i] }}>{ph}</span>
                  <div className="flex-1 h-6 rounded bg-slate-100 overflow-hidden">
                    <div className="h-full rounded transition-all" style={{ width: `${pct}%`, background: PHASE_COLORS[i] }} />
                  </div>
                  <span className="w-20 text-right text-xs font-mono tabular-nums text-slate-700">{fmt(val, 1)} kW</span>
                </div>
              );
            })}
          </div>
          <div className={`mt-4 rounded-lg p-3 text-sm ${imbalance > 15 ? "bg-amber-50 text-amber-800 border border-amber-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"}`}>
            Небаланс между фазите: <span className="font-mono font-semibold">{fmt(imbalance, 0)}%</span>
            {imbalance > 15 ? " — препоръчва се преразпределение на еднофазни консуматори." : " — в допустими граници."}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed mt-3">
            Балансът обхваща всички консуматори в дървото; 3-фазните се разпределят
            поравно. Коефициентите на всяко ниво се прилагат каскадно.
          </p>
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-sm font-semibold text-slate-800">Натоварване на съоръженията</h3>
          {(() => { const ld = computeLoadings(tree); const over = (ld.trafo && ld.trafo.pct > 90 ? 1 : 0) + ld.items.filter((x) => x.pctDev > 90 || (x.pctCab != null && x.pctCab > 90)).length; return over > 0
            ? <span className="rounded-md bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700">⚠ {over} съоръжения над 90%</span>
            : <span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">всички ≤ 90% ✓</span>; })()}
        </div>
        <p className="text-[11px] text-slate-400 mb-4">Апарат: Ib/In · Кабел: Ib/Iz (PVC, без корекции — виж кабелния модул за точните). Над 90% свети червено — превишено натоварване.</p>
        {(() => {
          const ld = computeLoadings(tree);
          const Bar = ({ pct }) => {
            if (pct == null) return <span className="text-slate-300">—</span>;
            const col = pct > 90 ? "#e11d48" : pct > 80 ? "#d97706" : "#0d9488";
            return (
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-20 rounded bg-slate-100 overflow-hidden"><div className="h-full rounded" style={{ width: Math.min(100, pct) + "%", background: col }} /></div>
                <span className={`text-xs font-mono tabular-nums ${pct > 90 ? "text-rose-600 font-semibold" : pct > 80 ? "text-amber-600" : "text-slate-600"}`}>{fmt(pct, 0)}%{pct > 90 ? " ⚠" : ""}</span>
              </div>
            );
          };
          return (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                    <th className="pb-2 font-medium">Съоръжение</th>
                    <th className="pb-2 font-medium w-24 text-right">Ib / In (A)</th>
                    <th className="pb-2 font-medium w-32">Апарат</th>
                    <th className="pb-2 font-medium w-24 text-right">Сечение / Iz</th>
                    <th className="pb-2 font-medium w-32">Кабел</th>
                  </tr>
                </thead>
                <tbody>
                  {ld.trafo && (() => {
                    const rec = autoTrafoSize(ld.trafo.S, ld.trafo.nT);
                    const isOK = ld.trafo.Sr >= rec.size;
                    return (
                    <tr className="border-t border-slate-100 bg-amber-50/40">
                      <td className="py-1.5 pr-2 font-semibold text-slate-800">⌁ {ld.trafo.name} ({ld.trafo.nT}× {ld.trafo.Sr} kVA)
                        {!isOK && <span className="ml-2 rounded bg-rose-100 text-rose-700 px-1.5 py-0.5 text-[10px]" title={"При макс. 80% натоварване: препоръчителна мощност " + rec.size + " kVA" + (rec.n1Pct ? "; N-1 режим: " + fmt(rec.n1Pct,0) + "%" : "")}>препоръка: {rec.size} kVA</span>}
                        {isOK && rec.size < ld.trafo.Sr && <span className="ml-2 rounded bg-emerald-50 text-emerald-700 px-1.5 py-0.5 text-[10px]" title="Трансформаторът може да е преоразмерен — по-малък стандартен би стигнал">може: {rec.size} kVA</span>}
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{fmt(ld.trafo.S, 0)} / {ld.trafo.cap} kVA</td>
                      <td className="py-1.5"><Bar pct={ld.trafo.pct} /></td>
                      <td className="py-1.5 text-right text-slate-300">—</td>
                      <td className="py-1.5 text-slate-300">—</td>
                    </tr>
                    );
                  })()}
                  {ld.items.map((x) => (
                    <tr key={x.id} className={`border-t border-slate-100 ${x.pctDev > 90 || (x.pctCab != null && x.pctCab > 90) ? "bg-rose-50/50" : ""}`}>
                      <td className="py-1.5 pr-2" style={{ paddingLeft: x.depth * 14 }}>
                        <span className={x.isFeeder ? "font-semibold text-slate-800" : "text-slate-600"}>{x.isFeeder ? "▸ " : "· "}{x.name}</span>
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{fmt(x.Ib, 1)} / {x.In}</td>
                      <td className="py-1.5"><Bar pct={x.pctDev} /></td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-500">{x.section ? `${x.section}${x.Iz ? " / " + x.Iz + "A" : ""}` : "—"}</td>
                      <td className="py-1.5"><Bar pct={x.pctCab} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })()}
        <div className="flex items-center gap-4 text-[11px] text-slate-500 mt-3">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: "#0d9488" }} /> ≤80% нормално</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: "#d97706" }} /> 80–90% внимание</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: "#e11d48" }} /> &gt;90% превишено ⚠</span>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-3">Компенсация на реактивна мощност (cos φ)</h3>
        {(() => {
          const cosNow = cosAvg;
          const Qc = cosNow < compTarget
            ? Pr * (Math.tan(Math.acos(Math.min(0.9999, cosNow))) - Math.tan(Math.acos(compTarget)))
            : 0;

          // Стандартни стъпала на кондензаторни батерии (kvar)
          const STEPS = [2.5, 5, 7.5, 10, 12.5, 15, 20, 25, 30, 40, 50, 60, 75, 100];
          const step = Qc > 0 ? (STEPS.find((s) => s >= Qc / 8) ?? 100) : 10;
          const nSteps = Qc > 0 ? Math.max(1, Math.ceil(Qc / step)) : 0;
          const Qinst = nSteps * step;

          // Ток и защита
          const Ic  = Qinst > 0 ? (Qinst * 1000) / (Math.sqrt(3) * 400) : 0;
          const Inc = Ic > 0 ? (DEVICE_RATINGS.find((x) => x >= 1.5 * Ic) ?? 4000) : 0;
          const secC = Ic > 0 ? (() => { const s = calcCable({ mode:"current", currentInput: 1.5*Ic/1, phases:3, voltage:400, cosphi:1, insulation:"PVC", ambient:30, groups:1, length:5, duMax:4 }); return s.error ? "—" : s.section + " mm²"; })() : "—";

          // Детюниране при хармоници: p=7% (4-та харм.) или p=14% (3-та харм.)
          const pDetuning = compHarm ? "7%" : null;
        
          const cell2 = "rounded border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-teal-500";
          return (
            <div className="space-y-4">
              {/* Входни параметри */}
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <div className="text-[11px] text-slate-500 mb-1">Текущ cos φ (изчислен)</div>
                  <div className="rounded bg-slate-100 px-3 py-1.5 text-sm font-mono font-semibold text-slate-800 w-20 text-center">{fmt(cosNow, 3)}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 mb-1">Целеви cos φ</div>
                  <input type="number" min="0.85" max="1" step="0.01" className={cell2 + " w-20"}
                    value={compTarget} onChange={(e) => setCompTarget(Math.min(1, Math.max(0.7, +e.target.value)))} />
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 mb-1">Активна мощност P</div>
                  <div className="rounded bg-slate-100 px-3 py-1.5 text-sm font-mono text-slate-700 w-24">{fmt(Pr, 1)} kW</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 mb-1">Реактивна Q</div>
                  <div className="rounded bg-slate-100 px-3 py-1.5 text-sm font-mono text-slate-700 w-24">{fmt(agg.Qdem, 1)} kvar</div>
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={compHarm} onChange={(e) => setCompHarm(e.target.checked)} className="rounded" />
                  Детюниране p=7% (при хармоници — честотни задвижвания)
                </label>
              </div>

              {/* Резултат */}
              {Qc <= 0.5 ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-700">
                  cos φ = {fmt(cosNow, 3)} ≥ {compTarget} — компенсация не е необходима.
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Резултатна карта */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {[
                      ["Необходима Qc", fmt(Qc, 1) + " kvar"],
                      ["Батерия", Qinst + (compHarm ? " kvar (дроселна)" : " kvar")],
                      ["Стъпала", nSteps + "× " + step + " kvar"],
                      ["Ток Ic", fmt(Ic, 1) + " A"],
                    ].map(([l, v]) => (
                      <div key={l} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                        <div className="text-[10px] text-slate-400 uppercase tracking-wide">{l}</div>
                        <div className="text-sm font-semibold font-mono text-slate-800 mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>

                  {/* Текстово предложение */}
                  <div className="rounded-lg bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-800 space-y-1">
                    <p>
                      <b>Кондензаторна батерия {Qinst} kvar</b>
                      {compHarm ? <span className="ml-1 text-[12px]">с детюниращи дроселни филтри p=7% (защита при 4-та хармоника, ω₀=131 Hz)</span> : null}
                      {" "}— {nSteps} стъпала × {step} kvar, автоматичен регулатор.
                    </p>
                    <p>
                      Захранващ апарат: <b>{Inc} A</b> (≥1,5×Ic за хармоници и пускови токове),
                      кабел 3×{secC}, полагане при батерията.
                    </p>
                    {compHarm && (() => {
                        const r7 = calcDetuningReactor(Qinst, 7);
                        const r14 = calcDetuningReactor(Qinst, 14);
                        return (
                          <div className="text-[11px] text-blue-600 space-y-0.5">
                            <p>p=7% (блокира ≥4-та харм.): fr = {r7.fr} Hz · Qc реална = {fmt(r7.Qc_actual, 1)} kvar · L = {fmt(r7.L_mH, 2)} mH · IL = {fmt(r7.Ic, 1)} A</p>
                            <p>p=14% (блокира ≥3-та харм.): fr = {r14.fr} Hz · Qc реална = {fmt(r14.Qc_actual, 1)} kvar · L = {fmt(r14.L_mH, 2)} mH</p>
                          </div>
                        );
                      })()}
                    <p className="text-[11px] text-blue-600">
                      След компенсация: cos φ ≈ {compTarget}, S ≈ {fmt(Pr / compTarget, 1)} kVA, I ≈ {fmt((Pr / compTarget * 1000) / (Math.sqrt(3) * 400), 1)} A — спестяване {fmt(Sr - Pr / compTarget, 1)} kVA трансформаторен товар.
                    </p>
                  </div>

                  {/* Бутон: добави в ОЗ/КСС */}
                  <button
                    onClick={() => {
                      const desc = `Кондензаторна батерия ${Qinst} kvar, ${nSteps}×${step} kvar${compHarm ? ", детюниращи дроселни филтри p=7%" : ""}, автоматичен регулатор`;
                      toast("Компенсационната уредба е записана в bus.compData — ОЗ и КСС ще я включат.", "ok");
                      ctx?.setBus?.((prev) => ({ ...prev, compData: { Qinst, nSteps, step, Ic, Inc, secC, compHarm, desc } }));
                    }}
                    className="rounded-md bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700"
                  >Запиши в проекта (ОЗ + КСС)</button>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* C4 — Хармоници и THD */}
      {(() => {
        // Класифицираме товарите по тип хармонично натоварване
        const harmLoads = [];
        const walk4 = (n) => {
          for (const c of n.children || []) {
            const nm = (c.name || "").toLowerCase();
            const a4 = aggregate(c);
            // Нелинейни товари: честотни задвижвания, UPS, LED захранвания, компютри
            const isDrive  = /задвижван|честотн|инвертор|vfd|vsd|drive|честотен/i.test(nm);
            const isUPS    = /ups|ups\b|безпрекъсваем/i.test(nm);
            const isLED    = /led|осветл/i.test(nm) && c.type === "load";
            const isPC     = /компютър|сървър|it\b|офис|pc\b|computer/i.test(nm);
            const isWeld   = /заварк|заварявач|weld/i.test(nm);
            // Типово THD за всеки клас (% от основната)
            let thd = 0, h3pct = 0, h5pct = 0, h7pct = 0;
            if (isDrive)  { thd = 45; h3pct = 5;  h5pct = 35; h7pct = 20; }
            else if (isUPS)   { thd = 30; h3pct = 5;  h5pct = 25; h7pct = 15; }
            else if (isLED)   { thd = 20; h3pct = 15; h5pct = 10; h7pct =  5; }
            else if (isPC)    { thd = 70; h3pct = 60; h5pct = 25; h7pct = 10; }
            else if (isWeld)  { thd = 50; h3pct = 10; h5pct = 40; h7pct = 25; }
            if (thd > 0) harmLoads.push({ id: c.id, name: c.name, P: a4.Pdem, thd, h3pct, h5pct, h7pct, type: isDrive?"VFD":isUPS?"UPS":isLED?"LED":isPC?"IT":"Weld" });
            if (c.type === "panel") walk4(c);
          }
        };
        walk4(tree);

        if (!harmLoads.length && Pr < 1) return null;

        // Претеглено THD на цялата инсталация (по мощност)
        const Ptotal = harmLoads.reduce((s, l) => s + l.P, 0) || 1;
        const thdAvg = harmLoads.reduce((s, l) => s + l.thd * l.P, 0) / Ptotal;
        // k-фактор по IEEE C57.110: kF = Σ Ih²·h² / Σ Ih² (нормализирано)
        // Опростено: kF = 1 + Σ(P_nonlin/P_total) × THD²_h×h² за h=3,5,7
        let kF = 1;
        for (const l of harmLoads) {
          const w = l.P / Ptotal;
          kF += w * ((l.h3pct/100)**2 * 9 + (l.h5pct/100)**2 * 25 + (l.h7pct/100)**2 * 49);
        }

        // Ток на 3-та хармоника в неутрала (нулева последователност — сумира се в N)
        const Ir1 = Sr > 0 ? (Sr * 1000) / (Math.sqrt(3) * 400) : 0; // основна
        const h3weighted = harmLoads.reduce((s, l) => s + l.h3pct * l.P, 0) / Ptotal;
        const I_N3 = Ir1 * (h3weighted / 100) * 3; // × 3 фази
        const IN_pct = Ir1 > 0 ? (I_N3 / Ir1) * 100 : 0;

        // Препоръка за неутрал
        let neutralRec = "", neutralCls = "text-emerald-700";
        if (IN_pct > 135) {
          neutralRec = "Неутралният проводник трябва да е 1.5× фазовото сечение (IEC 60364-5-52 §524.3).";
          neutralCls = "text-rose-700";
        } else if (IN_pct > 100) {
          neutralRec = "Неутралният проводник = фазово сечение (нулева последователност превишава фазовия ток).";
          neutralCls = "text-amber-700";
        } else {
          neutralRec = "Неутралният проводник = стандартно (≥50% от фазовото).";
        }

        // Препоръка за трансформатор
        let trafoRec = "", trafoCls = "text-slate-600";
        if (kF > 4) { trafoRec = `k-factor ${fmt(kF,1)} > 4 — необходим K-rated трансформатор (K4 или K13).`; trafoCls = "text-rose-700"; }
        else if (kF > 2) { trafoRec = `k-factor ${fmt(kF,1)} — препоръчително K-rated трансформатор (K4).`; trafoCls = "text-amber-700"; }
        else { trafoRec = `k-factor ${fmt(kF,1)} ≤ 2 — стандартен трансформатор е подходящ.`; }

        const cellH = "rounded bg-slate-50 border border-slate-200 px-3 py-2";
        return (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-800 mb-3">Хармоници и качество на електроенергията</h3>
            {harmLoads.length === 0 ? (
              <p className="text-xs text-slate-500">Няма открити нелинейни товари (VFD, UPS, LED, IT). Назови консуматорите по-конкретно за автоматична оценка.</p>
            ) : (<>
              {/* Карти с резултати */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                {[
                  ["Нелинейни товари", harmLoads.length + " бр. / " + fmt(Ptotal, 1) + " kW"],
                  ["THD(I) среден", fmt(thdAvg, 0) + " %"],
                  ["k-фактор (IEEE C57.110)", fmt(kF, 2)],
                  ["Ток в неутрала IN", fmt(I_N3, 1) + " A (" + fmt(IN_pct, 0) + "% от IL)"],
                ].map(([l, v]) => (
                  <div key={l} className={cellH}>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wide">{l}</div>
                    <div className="text-sm font-semibold font-mono text-slate-800 mt-0.5">{v}</div>
                  </div>
                ))}
              </div>

              {/* Таблица нелинейни товари */}
              <div className="overflow-x-auto mb-4">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-[10px] uppercase text-slate-400 bg-slate-50">
                    <th className="py-1.5 px-2">Консуматор</th>
                    <th className="py-1.5 px-2">Тип</th>
                    <th className="py-1.5 px-2 text-right">P (kW)</th>
                    <th className="py-1.5 px-2 text-right">THD(I) %</th>
                    <th className="py-1.5 px-2 text-right">3-та харм. %</th>
                    <th className="py-1.5 px-2 text-right">5-та харм. %</th>
                    <th className="py-1.5 px-2 text-right">7-ма харм. %</th>
                  </tr></thead>
                  <tbody>{harmLoads.map((l) => (
                    <tr key={l.id} className="border-t border-slate-100">
                      <td className="py-1 px-2">{l.name}</td>
                      <td className="py-1 px-2"><span className="rounded bg-indigo-50 text-indigo-700 px-1.5 py-0.5 text-[10px] font-medium">{l.type}</span></td>
                      <td className="py-1 px-2 text-right font-mono">{fmt(l.P, 1)}</td>
                      <td className="py-1 px-2 text-right font-mono">{l.thd}</td>
                      <td className="py-1 px-2 text-right font-mono">{l.h3pct}</td>
                      <td className="py-1 px-2 text-right font-mono">{l.h5pct}</td>
                      <td className="py-1 px-2 text-right font-mono">{l.h7pct}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>

              {/* Препоръки */}
              <div className="space-y-2">
                <div className={"rounded-lg px-3 py-2 text-sm " + (IN_pct > 135 ? "bg-rose-50 border border-rose-200" : IN_pct > 100 ? "bg-amber-50 border border-amber-200" : "bg-emerald-50 border border-emerald-200")}>
                  <span className="font-medium">Неутрален проводник:</span>{" "}
                  <span className={neutralCls}>{neutralRec}</span>
                  {IN_pct > 100 && <span className="text-[11px] text-slate-500 block mt-0.5">IN ≈ {fmt(I_N3,1)} A (3-та хармоника от 3 фази се сумира в N) — при IL = {fmt(Ir1,1)} A</span>}
                </div>
                <div className={"rounded-lg px-3 py-2 text-sm " + (kF > 4 ? "bg-rose-50 border border-rose-200" : kF > 2 ? "bg-amber-50 border border-amber-200" : "bg-slate-50 border border-slate-200")}>
                  <span className="font-medium">Трансформатор:</span>{" "}
                  <span className={trafoCls}>{trafoRec}</span>
                </div>
                {thdAvg > 15 && (
                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-sm text-indigo-800">
                    <span className="font-medium">Филтрация:</span> THD(I) = {fmt(thdAvg,0)}% &gt; 15% — препоръчителни пасивни хармонични филтри или активен хармоничен компенсатор (AHF). При кондензаторна батерия — задължително детюниране p=7%.
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-3">THD и k-фактор са изчислени от типовите характеристики на нелинейните товари. За прецизни стойности се изисква измерване на място с анализатор на качество на мрежата (клас A по IEC 61000-4-30).</p>
            </>)}
          </section>
        );
      })()}

      {/* Моторен пуск — секция при наличие на двигатели */}
      {(() => {
        const motors = [];
        const wmot = (n) => {
          for (const ch of n.children || []) {
            if (ch.type === "load" && ch.motor) {
              const Pn = aggregate(ch).Pdem || ch.p || 1;
              motors.push({ id: ch.id, name: ch.name, Pn, In: DEVICE_RATINGS.find(r2 => r2 >= nodeIb(ch)) ?? 100 });
            }
            if (ch.type === "panel") wmot(ch);
          }
        };
        wmot(tree);
        if (!motors.length) return null;
        return (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-800 mb-3">Моторни вериги — пускови токове</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-[10px] uppercase text-slate-400 bg-slate-50">
                  <th className="py-1.5 px-2">Двигател</th>
                  <th className="py-1.5 px-2 text-right">Pн (kW)</th>
                  <th className="py-1.5 px-2 text-right">Iн (A)</th>
                  <th className="py-1.5 px-2">Тип пуск</th>
                  <th className="py-1.5 px-2 text-right">Iпуск (A)</th>
                  <th className="py-1.5 px-2">Апарат</th>
                  <th className="py-1.5 px-2 text-center">OK</th>
                </tr></thead>
                <tbody>{motors.map((m) => {
                  const startType = m.In <= 16 ? "DOL" : m.In <= 63 ? "DOL" : "Y-D";
                  const r2 = calcMotorStart({ Pn: m.Pn, startType });
                  return (
                    <tr key={m.id} className="border-t border-slate-100">
                      <td className="py-1 px-2">{m.name}</td>
                      <td className="py-1 px-2 text-right font-mono">{fmt(m.Pn, 1)}</td>
                      <td className="py-1 px-2 text-right font-mono">{fmt(r2.In_m, 1)}</td>
                      <td className="py-1 px-2"><span className="rounded bg-indigo-50 text-indigo-700 px-1.5 py-0.5 text-[10px]">{r2.label}</span></td>
                      <td className="py-1 px-2 text-right font-mono">{fmt(r2.Ist, 0)} ({r2.Ist_mult}×)</td>
                      <td className="py-1 px-2 font-mono">{r2.protChar}{r2.InProt} A</td>
                      <td className="py-1 px-2 text-center">{r2.okStart ? "✓" : <span className="text-rose-600">⚠ Ia={fmt(r2.IaTrip,0)}A &lt; Iпуск</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-400 mt-2">IEC 60947-4-1 · при VFD пусков ток ≈1,5×Iн, при Y-Δ ≈2,33×Iн (⅓ от DOL)</p>
          </section>
        );
      })()}

      {/* Резервно захранване — UPS + Генератор оразмеряване */}
      {(() => {
        const a = aggregate(tree);
        if (a.Pdem < 3) return null;
        // Най-голям двигател
        let maxMotor = 0;
        const wm2 = (n2) => { for (const ch of n2.children || []) { if (ch.type === "load" && ch.motor) maxMotor = Math.max(maxMotor, aggregate(ch).Pdem || ch.p || 0); if (ch.type === "panel") wm2(ch); } };
        wm2(tree);
        const ups = calcUPS({ pLoad: Math.min(a.Pdem * 0.3, 100), cosphi: 0.9, autonomyMin: 15 });
        const gen = calcGenset({ pTotal: a.Pdem, cosphi: 0.8, largestMotorKw: maxMotor, startType: maxMotor > 30 ? "Y-D" : "DOL" });
        return (
          <details className="rounded-xl border border-slate-200 bg-white p-5">
            <summary className="text-sm font-semibold text-slate-800 cursor-pointer select-none">Резервно захранване — ориентировъчно оразмеряване (UPS / дизелгенератор)</summary>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs font-semibold text-slate-700 mb-2">UPS за критични товари (~30% от Pр, 15 min)</div>
                <table className="w-full text-xs">
                  <tbody>
                    <tr><td className="py-0.5 text-slate-500">Необходима мощност</td><td className="text-right font-mono">{fmt(ups.S_ups, 1)} kVA</td></tr>
                    <tr><td className="py-0.5 text-slate-500">Избран UPS</td><td className="text-right font-mono font-semibold">{ups.S_sel} kVA</td></tr>
                    <tr><td className="py-0.5 text-slate-500">Батерии</td><td className="text-right font-mono">{ups.nBat12}× 12V {ups.AhPerBat}Ah</td></tr>
                    <tr><td className="py-0.5 text-slate-500">Ток на зареждане</td><td className="text-right font-mono">{fmt(ups.chargeI, 1)} A</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs font-semibold text-slate-700 mb-2">Дизелгенератор за целия обект (100% Pр{maxMotor > 0 ? ", двигател " + fmt(maxMotor,0) + " kW" : ""})</div>
                <table className="w-full text-xs">
                  <tbody>
                    <tr><td className="py-0.5 text-slate-500">Базова мощност</td><td className="text-right font-mono">{fmt(gen.S_base, 1)} kVA</td></tr>
                    {gen.S_start > 0 && <tr><td className="py-0.5 text-slate-500">Пусков резерв</td><td className="text-right font-mono">+{fmt(gen.S_start, 1)} kVA</td></tr>}
                    <tr><td className="py-0.5 text-slate-500">Избран генератор</td><td className="text-right font-mono font-semibold">{gen.S_sel} kVA</td></tr>
                    <tr><td className="py-0.5 text-slate-500">Разход при 75% товар</td><td className="text-right font-mono">{fmt(gen.fuel75, 1)} l/h</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-2">АВР (автоматично включване на резервата): контактори с механична+електрическа блокировка, време на превключване 5–15 s за генератор, 0 ms (online UPS). Генераторът поема пусковия удар на най-големия двигател при стъпаловидно включване на товарите.</p>
          </details>
        );
      })()}

    </div>
  );
}

/* ------------------ Модул: Токове на късо съединение ---------------- */

const K_THERMAL = { Cu: { PVC: 115, XLPE: 143 }, Al: { PVC: 76, XLPE: 94 } };
const TRIP_MULT = { B: 5, C: 10, D: 20 };
const LSI_DEF = { ir: 1.0, tr: 16, isd: 6, tsd: 0.1 };
const lsiOf = (n) => ({ ...LSI_DEF, ...(n && n.lsi ? n.lsi : {}) });


function SCModule({ ctx }) {
  const bus = ctx?.bus;
  const [inp, setInp] = useState({
    srcMode: "trafo", Sr: 630, uk: 4, Pcu: 6.5, Sk: 250,
    IkOrigin: 20, xr: 3,
    material: "Cu", insulation: "PVC", S: 25, L: 30, parallel: 1, neutral: "full",
    In: 63, trip: "C", Icu: 10, tClear: 0.1,
  });
  const set = (k, v) => setInp((s) => ({ ...s, [k]: v }));
  const kA = (a) => fmt(a / 1000, 2);

  // Токове на к.с. за цялото дърво (каскаден импеданс)
  const treeIk = useMemo(() => bus?.tree ? computeIkTree(bus.tree, inp) : null, [bus?.tree, inp]);
  useEffect(() => {
    ctx?.setBus?.((prev) => ({ ...prev, scSource: { srcMode: inp.srcMode, Sr: inp.Sr, uk: inp.uk, Pcu: inp.Pcu, Sk: inp.Sk, IkOrigin: inp.IkOrigin, xr: inp.xr, tClear: inp.tClear, trip: inp.trip } }));
    // eslint-disable-next-line
  }, [inp.srcMode, inp.Sr, inp.uk, inp.Pcu, inp.Sk, inp.IkOrigin, inp.xr, inp.tClear, inp.trip]);

  const kMat = 115; // Cu/PVC
  const treeRows = useMemo(() => {
    if (!treeIk) return [];
    return treeIk.nodes.map((n) => {
      const Smin = (n.Ik3 * Math.sqrt(inp.tClear)) / kMat;
      const trip = n.lsi ? n.lsi.isd * n.lsi.ir * n.In : (TRIP_MULT[n.char] || 10) * n.In;
      const Zs = 230 / n.Ik1; // импеданс на контура фаза–PE (опростено, от Ik1 min)
      const okIcu = (n.icu || 6) * 1000 >= n.Ik3;
      const okStart = !n.motor || (7 * n.Ib < trip); // пусков ток ≈7×Ib да не отключва мигновената степен
      return { ...n, Smin, Zs, okThermal: n.S >= Smin, okTrip: n.Ik1 >= trip, okIcu, okStart };
    });
  }, [treeIk, inp.tClear, inp.trip]);

  return (
    <div className="space-y-4">
      {treeIk && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-sm font-semibold text-slate-800">Токове на к.с. за цялото дърво</h3>
            <span className="text-[11px] text-slate-400">каскаден импеданс от източника</span>
          </div>
          <p className="text-[11px] text-slate-400 mb-4">Източникът и времето за изключване се задават в панела по-долу. Секциите идват от кабелния модул (иначе се изчисляват автоматично).</p>
          <div className="rounded-lg bg-slate-900 px-4 py-3 mb-4 flex items-center justify-between">
            <span className="text-xs text-slate-400">Ik3 на шината на {treeIk.rootName}</span>
            <span className="font-mono text-2xl font-semibold text-white">{kA(treeIk.rootIk3)} <span className="text-sm text-slate-400">kA</span></span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Точка</th>
                  <th className="pb-2 font-medium w-16 text-right">Ik3 (kA)</th>
                  <th className="pb-2 font-medium w-14 text-right" title="Пик ток ip=κ√2·Ik3">ip (kA)</th>
                  <th className="pb-2 font-medium w-20 text-right">Ik1 min (kA)</th>
                  <th className="pb-2 font-medium w-16 text-right">S (mm²)</th>
                  <th className="pb-2 font-medium w-14 text-right">In (A)</th>
                  <th className="pb-2 font-medium w-20 text-right">S min</th>
                  <th className="pb-2 font-medium w-20 text-right">Zs (Ω)</th>
                  <th className="pb-2 font-medium w-16 text-right">Icu (kA)</th>
                  <th className="pb-2 font-medium w-28">Проверки</th>
                </tr>
              </thead>
              <tbody>
                {treeRows.map((n) => (
                  <tr key={n.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2" style={{ paddingLeft: n.depth * 14 }}>
                      <span className={n.isFeeder ? "font-semibold text-slate-800" : "text-slate-600"}>{n.isFeeder ? "▸ " : "· "}{n.name}{n.motor ? " ⚙" : ""}</span>
                    </td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-800">{kA(n.Ik3)}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-500" title="пик ток ip = κ√2·Ik3, κ≈1.02+0.98e^(-3R/X)">{kA(n.Ik3 * 1.41 * (n.kappa || 1.3))}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{kA(n.Ik1)}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{n.S}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{n.In}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-500">{fmt(n.Smin, 1)}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-500">{fmt(n.Zs, 3)}</td>
                    <td className={`py-1.5 text-right font-mono tabular-nums ${n.okIcu ? "text-slate-600" : "text-rose-600 font-semibold"}`}>{n.icu}</td>
                    <td className="py-1.5">
                      <div className="flex gap-1">
                        <span title="термична устойчивост" className={`inline-block h-2 w-2 rounded-full ${n.okThermal ? "bg-emerald-500" : "bg-rose-500"}`} />
                        <span title="изключване при к.с. (Ik1 ≥ праг) — контур Zs по HD 60364-4-41" className={`inline-block h-2 w-2 rounded-full ${n.okTrip ? "bg-emerald-500" : "bg-amber-500"}`} />
                        <span title="изключвателна способност Icu ≥ Ik3" className={`inline-block h-2 w-2 rounded-full ${n.okIcu ? "bg-emerald-500" : "bg-rose-500"}`} />
                        {n.motor && <span title="пусков ток (7×Ib) не изключва апарата" className={`inline-block h-2 w-2 rounded-full ${n.okStart ? "bg-emerald-500" : "bg-amber-500"}`} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-500 mt-3">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> ОК</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> изключване на предела</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-500" /> сечението не издържа</span>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-800">Захранващ източник</h3>
          {bus?.tree && bus.tree.srcType !== "grid" ? (
            <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-800">
              От „Входни данни": трансформатор <b>{bus.tree.trafo?.Sr ?? "—"} kVA</b> · uk {bus.tree.trafo?.uk ?? "—"}% · Pcu {bus.tree.trafo?.Pcu ?? "—"} kW{(bus.tree.nTrafo || 1) > 1 ? " · " + bus.tree.nTrafo + " бр." : ""}
              <div className="text-[11px] text-teal-700 mt-0.5">Промяна — само в модул „Входни данни". Дървесната таблица използва тези стойности.</div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ik на входа" hint="kA"><input type="number" step="0.1" className={inputCls} value={inp.IkOrigin} onChange={(e) => set("IkOrigin", +e.target.value)} /></Field>
              <Field label="X/R" hint="съотношение"><input type="number" step="0.1" className={inputCls} value={inp.xr} onChange={(e) => set("xr", +e.target.value)} /></Field>
              <Field label="Sk мрежа" hint="MVA (0 = без)"><input type="number" className={inputCls} value={inp.Sk} onChange={(e) => set("Sk", +e.target.value)} /></Field>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Време на изключване" hint="s (за термична проверка)"><input type="number" step="0.01" className={inputCls} value={inp.tClear} onChange={(e) => set("tClear", +e.target.value)} /></Field>
          </div>

        </section>
      </div>
    </div>
  );
}

/* -------------------- Модул: Селективност -------------------------- */

const TRIP_BAND = { B: [3, 5], C: [5, 10], D: [10, 20] }; // [долна, горна] граница на мигновено изключване ×In

function calcSel(inp) {
  const { InDown, tDown, InUp, tUp, Ik } = inp;
  if (InDown <= 0 || InUp <= 0) return { error: "Задай номинални токове на двата апарата." };
  const bandUp = TRIP_BAND[tUp] || [8, 12], bandDown = TRIP_BAND[tDown] || [8, 12];
  const ordering = InUp >= InDown;
  const overloadOK = InUp >= 1.6 * InDown;
  const ImDownHigh = bandDown[1] * InDown;   // горна граница на мигновеното на долния
  const ImUpLow = bandUp[0] * InUp;          // долна граница на мигновеното на горния
  const Is = ImUpLow;                        // граница на токова селективност
  const window = ImUpLow > ImDownHigh;       // има ли диапазон, в който изключва само долният
  const scTotal = Ik <= Is;

  let verdict, level;
  if (!ordering) { verdict = "Разместена подредба — горното ниво трябва да е с ≥ ток от долното."; level = "bad"; }
  else if (overloadOK && scTotal) { verdict = "Пълна селективност в изчисления диапазон."; level = "ok"; }
  else if (scTotal && !overloadOK) { verdict = "Селективна при к.с., но нивата са близки при претоварване (препоръка In горно / In долно ≥ 1,6)."; level = "warn"; }
  else { verdict = "Частична селективност — само до Is; над него и горният апарат може да изключи."; level = "warn"; }

  return { Is, ImDownHigh, ImUpLow, overloadOK, scTotal, window, verdict, level, ordering };
}

function lsiCurve(In, xmax) { // LSI: L (обр. I²t) → S (0.1 s стъпало от 8·In) → I (мигновено 12·In)
  const pts = [];
  for (let r = 1.15; r < 8; r *= 1.18) {
    const cI = r * In; if (cI > xmax) break;
    let t = 60 / (r * r - 1); t = Math.min(3600, Math.max(0.12, t));
    pts.push([cI, t]);
  }
  const Isd = 8 * In, Ii = 12 * In;
  pts.push([Isd, 0.12], [Isd, 0.1], [Math.min(Ii, xmax), 0.1]);
  if (Ii < xmax) pts.push([Ii, 0.01], [xmax, 0.01]); else pts[pts.length - 1][1] = 0.1;
  return pts;
}
function tripCurve(In, mult, xmax) {
  const pts = [];
  const pickup = mult * In;
  for (let r = 1.15; r < mult; r *= 1.18) {
    const c = r * In; if (c > xmax) break;
    let t = 40 / (r * r - 1); t = Math.min(3600, Math.max(0.02, t));
    pts.push([c, t]);
  }
  let tp = 40 / (mult * mult - 1); tp = Math.min(3600, Math.max(0.02, tp));
  pts.push([pickup, tp], [pickup, 0.01], [xmax, 0.01]);
  return pts;
}

function SelModule({ ctx }) {
  const bus = ctx?.bus;
  const [inp, setInp] = useState({ InDown: 25, tDown: "C", InUp: 63, tUp: "C", Ik: 3600 });
  const [selPair, setSelPair] = useState(() => ctx?.bus?.selPair ?? 0);
  const r = useMemo(() => calcSel(inp), [inp]);

  const chart = useMemo(() => {
    const xmin = Math.min(inp.InDown, inp.InUp) * 1.05;
    const xmax = Math.max(inp.Ik * 1.3, TRIP_BAND[inp.tUp][1] * inp.InUp * 1.3, xmin * 10);
    return { xmin, xmax, down: inp.tDown === "LSI" ? lsiCurve(inp.InDown, xmax) : tripCurve(inp.InDown, (TRIP_BAND[inp.tDown] || [8, 12])[1], xmax), up: inp.tUp === "LSI" ? lsiCurve(inp.InUp, xmax) : tripCurve(inp.InUp, (TRIP_BAND[inp.tUp] || [8, 12])[0], xmax) };
  }, [inp]);

  const W = 440, H = 280, padL = 46, padR = 14, padT = 12, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const lx0 = Math.log10(chart.xmin), lx1 = Math.log10(chart.xmax);
  const ly0 = Math.log10(0.01), ly1 = Math.log10(3600);
  const sx = (c) => padL + ((Math.log10(c) - lx0) / (lx1 - lx0)) * plotW;
  const sy = (t) => padT + ((ly1 - Math.log10(t)) / (ly1 - ly0)) * plotH;
  const poly = (pts) => pts.map(([c, t]) => `${sx(c).toFixed(1)},${sy(t).toFixed(1)}`).join(" ");
  const levelCls = { ok: "bg-emerald-50 border-emerald-200 text-emerald-800", warn: "bg-amber-50 border-amber-200 text-amber-800", bad: "bg-rose-50 border-rose-200 text-rose-800" }[r.level] || "bg-slate-50 border-slate-200 text-slate-800";
  const dot = { ok: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-rose-500" };

  // Селективност за всяка двойка апарати в дървото
  const treeIk = useMemo(() => bus?.tree ? computeIkTree(bus.tree, bus?.scSource || DEFAULT_SOURCE) : null, [bus?.tree, bus?.scSource]);
  const pairs = useMemo(() => {
    if (!treeIk || !bus?.tree) return [];
    const byId = Object.fromEntries(treeIk.nodes.map((n) => [n.id, n]));
    const out = [];
    const walk = (node, parentIn, parentChar, parentLsi, parentName) => {
      for (const c of node.children || []) {
        const info = byId[c.id];
        const childIn = info ? info.In : (DEVICE_RATINGS.find((x) => x >= nodeIb(c)) ?? 4000);
        const childChar = (info ? info.char : c.char) || "C";
        const Ik = info ? info.Ik3 : 0;
        let res;
        if (parentLsi) {
          const Is = parentLsi.isd * parentLsi.ir * parentIn; // праг на краткозакъснителната степен
          const timeSel = parentLsi.tsd >= 0.1; // времева селективност спрямо мигновено изключващ долен апарат
          const scTotal = Ik <= Is || timeSel;
          res = { Is, scTotal, level: scTotal ? "ok" : "warn", lsiUp: true };
        } else {
          res = calcSel({ InDown: childIn, tDown: childChar, InUp: parentIn, tUp: parentChar, Ik });
        }
        const childLsi = info && info.lsi ? info.lsi : (childIn >= 630 ? lsiOf(c) : null);
        out.push({ id: c.id, from: parentName, to: c.name, InUp: parentIn, tUp: parentLsi ? "LSI" : parentChar, InDown: childIn, tDown: childLsi ? "LSI" : childChar, Ik, res });
        if (c.type === "panel") walk(c, childIn, childChar, childLsi, c.name);
      }
    };
    const rootLsi = treeIk.rootIn >= 630 ? { ...LSI_DEF } : null;
    walk(bus.tree, treeIk.rootIn, "C", rootLsi, bus.tree.name);
    return out;
  }, [treeIk, bus?.tree]);

  const pickPair = (i) => {
    setSelPair(i);
    ctx?.setBus?.((prev) => ({ ...prev, selPair: i }));
    const p2 = pairs[i]; if (!p2) return;
    setInp({ InDown: p2.InDown, tDown: p2.tDown, InUp: p2.InUp, tUp: p2.tUp, Ik: Math.max(100, Math.round(p2.Ik || 3600)) });
  };
  useEffect(() => { if (pairs.length) pickPair(Math.min(selPair, pairs.length - 1)); /* eslint-disable-next-line */ }, [pairs.length]);

  return (
    <div className="space-y-4">
      {pairs.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-sm font-semibold text-slate-800">Селективност по цялото дърво</h3>
            <span className="text-[11px] text-slate-400">{pairs.length} двойки апарати</span>
          </div>
          <p className="text-[11px] text-slate-400 mb-4">Всяка връзка родител→дете се проверява с тока на к.с. в точката и характеристиката (B/C/D), зададена на всеки апарат в товаровите изчисления. За детайлен анализ на конкретна двойка ползвай панела по-долу.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Двойка (горе → долу)</th>
                  <th className="pb-2 font-medium w-20 text-right">In горе/долу</th>
                  <th className="pb-2 font-medium w-16 text-right">Ik (kA)</th>
                  <th className="pb-2 font-medium w-16 text-right">Is (A)</th>
                  <th className="pb-2 font-medium">Оценка</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2 text-slate-700"><span className="text-slate-400">{p.from}</span> → {p.to}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{p.tUp}{p.InUp}/{p.tDown}{p.InDown}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{fmt(p.Ik / 1000, 2)}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-600">{fmt(p.res.Is, 0)}</td>
                    <td className="py-1.5">
                      <span className="flex items-center gap-1.5 text-xs text-slate-600">
                        <span className={`inline-block h-2 w-2 rounded-full ${dot[p.res.level] || "bg-slate-400"}`} />
                        {p.res.scTotal ? "селективно до Ik" : "частично до Is"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-800">Крива-диаграма на двойка апарати</h3>
          <p className="text-[11px] text-slate-400 -mt-2">избери двойка от дървото — данните (In, характеристика, Ik) се зареждат автоматично от изчисленията</p>
          <select className={inputCls} value={selPair} onChange={(e) => pickPair(+e.target.value)}>
            {pairs.map((p2, i) => <option key={i} value={i}>{p2.from} ({p2.InUp}A {p2.tUp}) → {p2.to} ({p2.InDown}A {p2.tDown})</option>)}
          </select>
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2"><div className="text-[10px] uppercase text-slate-400">Горен апарат</div><div className="font-mono">{inp.InUp} A · {inp.tUp}</div></div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2"><div className="text-[10px] uppercase text-slate-400">Долен апарат</div><div className="font-mono">{inp.InDown} A · {inp.tDown}</div></div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2"><div className="text-[10px] uppercase text-slate-400">Ik при долния</div><div className="font-mono">{fmt(inp.Ik / 1000, 2)} kA</div></div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-800 mb-4">Оценка</h3>
          {r.error ? (
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-700">{r.error}</div>
          ) : (
            <div className="space-y-4">
              <div className={`rounded-xl p-4 text-sm border ${levelCls}`}>
                <div className="font-semibold mb-0.5">{r.level === "ok" ? "✓ " : "⚠ "}{r.scTotal ? "Селективно до Ik" : "Селективно до Is"}</div>
                {r.verdict}
              </div>

              <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ background: "#fff" }}>
                {[0.01, 0.1, 1, 10, 100, 1000].map((t) => (
                  <g key={t}>
                    <line x1={padL} y1={sy(t)} x2={W - padR} y2={sy(t)} stroke="#eef2f6" />
                    <text x={padL - 5} y={sy(t) + 3} textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="monospace">{t < 1 ? t : t + "s"}</text>
                  </g>
                ))}
                {[inp.InDown, inp.InUp].map((c, i) => (
                  <text key={i} x={sx(c)} y={H - padB + 12} textAnchor="middle" fontSize="9" fill="#64748b" fontFamily="monospace">{c}A</text>
                ))}
                {/* граница на селективност Is */}
                <line x1={sx(r.Is)} y1={padT} x2={sx(r.Is)} y2={H - padB} stroke="#10b981" strokeWidth="1.5" strokeDasharray="4 3" />
                <text x={sx(r.Is)} y={padT + 9} fontSize="9" fill="#059669" textAnchor="middle" fontFamily="monospace">Is</text>
                {/* очакван ток на к.с. */}
                <line x1={sx(inp.Ik)} y1={padT} x2={sx(inp.Ik)} y2={H - padB} stroke="#f43f5e" strokeWidth="1.5" strokeDasharray="4 3" />
                <text x={sx(inp.Ik)} y={H - padB - 3} fontSize="9" fill="#e11d48" textAnchor="middle" fontFamily="monospace">Ik</text>
                {/* криви */}
                <polyline points={poly(chart.up)} fill="none" stroke="#64748b" strokeWidth="2" />
                <polyline points={poly(chart.down)} fill="none" stroke="#0d9488" strokeWidth="2" />
                {/* оси */}
                <line x1={padL} y1={padT} x2={padL} y2={H - padB} stroke="#cbd5e1" />
                <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="#cbd5e1" />
                <text x={W - padR} y={H - padB + 20} textAnchor="end" fontSize="9" fill="#94a3b8">ток (A, log)</text>
              </svg>

              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded" style={{ background: "#0d9488" }} />долен апарат</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded" style={{ background: "#64748b" }} />горен апарат</span>
              </div>

              <div className="flex flex-wrap gap-2">
                <Badge ok={r.ordering}>Правилна подредба</Badge>
                <Badge ok={r.overloadOK}>Претоварване (≥1,6×)</Badge>
                <Badge ok={r.scTotal}>К.с. под Is</Badge>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                Кривите са индикативни (термична част по опростен модел, мигновена — по границите на характеристиките B/C/D). За гарантирана селективност при високи токове се ползват таблиците за селективност на конкретния производител.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* --------------- Модул: Разпределително табло + схема -------------- */

const PHASE_KEYS = ["L1", "L2", "L3"];

function DeviceSVG({ type = "mcb", cx, yTop, yBot, color = "#0f172a", width = 1.4 }) {
  return <g>{devicePrims(type, cx, yTop, yBot).map((p, i) => {
    if (p.t === "line") return <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={color} strokeWidth={width} strokeLinecap="round" />;
    if (p.t === "circle") return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill="none" stroke={color} strokeWidth={width} />;
    if (p.t === "rect") return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill="none" stroke={color} strokeWidth={width} />;
    if (p.t === "poly") return <polyline key={i} points={p.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={color} strokeWidth={width} />;
    return null;
  })}</g>;
}


function SingleLineDiagram({ main, rows }) {
  const n = rows.length;
  const colW = 104, x0 = 96, busY = 88;
  const svgW = Math.max(480, x0 + Math.max(0, n - 1) * colW + 60);
  const svgH = 248;
  const mainX = 40;
  const busX1 = x0 + Math.max(0, n - 1) * colW + 30;
  const phasesOf = (c) => (c.poles === "3P" ? PHASE_KEYS : [c.phase]);

  return (
    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full" style={{ minWidth: svgW > 640 ? "640px" : undefined }}>
      {/* захранване */}
      <line x1={mainX} y1={12} x2={mainX} y2={30} stroke="#334155" strokeWidth="1.5" />
      <polygon points={`${mainX - 5},14 ${mainX + 5},14 ${mainX},22`} fill="#334155" />
      <text x={mainX + 10} y={18} fontSize="9" fill="#64748b">3P+N · 400 V</text>
      {/* главен апарат (символ IEC 60617) */}
      <DeviceSVG type="mcb" cx={mainX} yTop={30} yBot={busY} color="#0f172a" width={1.6} />
      <text x={mainX + 9} y={54} fontSize="9" fill="#0f172a" fontFamily="monospace">Q0 {main.In}A</text>
      {/* шина */}
      <line x1={mainX} y1={busY} x2={busX1} y2={busY} stroke="#0f172a" strokeWidth="3" />
      {/* изходящи групи */}
      {rows.map((c, i) => {
        const cx = x0 + i * colW;
        const phs = phasesOf(c);
        return (
          <g key={c.id ?? i}>
            <DeviceSVG type={c.device || "mcb"} cx={cx} yTop={busY} yBot={busY + 40} color="#0d9488" width={1.4} />
            <text x={cx} y={busY + 53} fontSize="8" fill="#0f172a" textAnchor="middle" fontFamily="monospace">{c.poles}·{c.char || ""}{c.In}A</text>
            <line x1={cx} y1={busY + 40} x2={cx} y2={busY + 62} stroke="#334155" strokeWidth="1.2" />
            {/* фазни маркери */}
            {phs.map((p, k) => (
              <circle key={k} cx={cx - (phs.length - 1) * 4 + k * 8} cy={busY + 70} r="3" fill={PHASE_COLORS[PHASE_KEYS.indexOf(p)] || "#94a3b8"} />
            ))}
            <text x={cx} y={busY + 90} fontSize="8.5" fill="#0f172a" textAnchor="middle" fontFamily="monospace">{c.qnum != null ? "Q" + c.qnum : "Q" + (i + 1)}</text>
            <text x={cx} y={busY + 102} fontSize="8" fill="#475569" textAnchor="middle">{c.section ? c.section : "—"}</text>
            <text x={cx} y={busY + 116} fontSize="8" fill="#64748b" textAnchor="middle">{(c.name || "").slice(0, 13)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ============================================================
   АВТОМАТИЗАЦИЯ 1 — DXF подложка → bus.tree
   Чист client-side парсър (без зависимости).
   ============================================================ */

// Геометрични помощни функции за DXF парсъра (точки като [x,y] масиви)
// Разграничават се от polyArea/pointInPoly в LuxModule, които ползват {x,y} обекти.
function dxfPolyArea(pts) {
  let a = 0, n = pts.length;
  for (let i = 0; i < n; i++) { const j2 = (i + 1) % n; a += pts[i][0] * pts[j2][1] - pts[j2][0] * pts[i][1]; }
  return Math.abs(a) / 2;
}
function dxfCentroid(pts) {
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}
function dxfPtInPoly(px, py, poly) {
  let inside = false, n = poly.length, j2 = n - 1;
  for (let i = 0; i < n; i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j2][0], yj = poly[j2][1];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
    j2 = i;
  }
  return inside;
}
function dxfDist(a, b) { return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2); }

const DXF_ROOM_DEFAULTS = {
  bathroom:        [["Осветление","LAMP","3x1.5"],["Контакти WP","SOCKET_WP","3x2.5"]],
  kitchen:         [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET2","3x2.5"],["Битова техника","SOCKET","3x4.0"]],
  living:          [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET2","3x2.5"],["TV/LAN","SOCKET2","3x1.5"]],
  bedroom:         [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET2","3x2.5"]],
  corridor:        [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET","3x2.5"]],
  office:          [["Осветление","FLUOR","3x1.5"],["Контакти","SOCKET2","3x2.5"],["LAN","SOCKET","3x1.5"]],
  storage:         [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET","3x2.5"]],
  technical:       [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET_WP","3x2.5"]],
  stairs:          [["Осветление авар.","LAMP_EM","3x1.5"]],
  hall_industrial: [["Осветление хале","HIGHBAY","3x2.5"],["Аварийно","LAMP_EM","3x1.5"],["Контакти CEE","SOCKET_CEE32","5x4.0"]],
  retail:          [["Осветление","FLUOR","3x1.5"],["Контакти","SOCKET2","3x2.5"]],
  conference:      [["Осветление","FLUOR","3x1.5"],["Контакти","SOCKET2","3x2.5"],["LAN/TV","SOCKET2","3x1.5"]],
  garage:          [["Осветление","LAMP","3x1.5"],["Контакти WP","SOCKET_WP","3x2.5"],["Врата (двиг.)","SOCKET","3x2.5"]],
  terrace:         [["Осветление WP","LAMP","3x1.5"],["Контакт WP","SOCKET_WP","3x2.5"]],
  medical:         [["Осветление","FLUOR","3x1.5"],["Контакти мед.","SOCKET2","3x2.5"],["Апаратура","SOCKET2","3x2.5"]],
  classroom:       [["Осветление UGR<19","FLUOR","3x1.5"],["Контакти","SOCKET2","3x2.5"],["Проектор/LAN","SOCKET","3x1.5"]],
  restaurant:      [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET2","3x2.5"],["Кухн. оборудване","SOCKET","3x4.0"]],
  gym:             [["Осветление","FLUOR","3x1.5"],["Контакти","SOCKET2","3x2.5"],["Уреди","SOCKET","3x2.5"]],
  unknown:         [["Осветление","LAMP","3x1.5"],["Контакти","SOCKET2","3x2.5"]],
};

const DXF_ROOM_KW = {
  "баня":"bathroom","тоалетна":"bathroom","wc":"bathroom","тоал":"bathroom","мокро":"bathroom","san":"bathroom","bath":"bathroom","душ":"bathroom",
  "кухня":"kitchen","кух":"kitchen","kitchen":"kitchen","готварна":"kitchen",
  "хол":"living","всекидневна":"living","дневна":"living","living":"living","трапезария":"living",
  "спалня":"bedroom","спал":"bedroom","bedroom":"bedroom","детска":"bedroom",
  "коридор":"corridor","антре":"corridor","входно":"corridor","corridor":"corridor","фоайе":"corridor","hall":"corridor","преддверие":"corridor",
  "офис":"office","кабинет":"office","office":"office","работно":"office","стая за персонал":"office",
  "склад":"storage","архив":"storage","storage":"storage","мазе":"storage","килер":"storage","гардеробна":"storage",
  "техн":"technical","котелно":"technical","technical":"technical","ел.табло":"technical","сървър":"technical","абонатна":"technical","машинно":"technical",
  "стълб":"stairs","асан":"stairs","stairs":"stairs","евакуац":"stairs",
  "хале":"hall_industrial","цех":"hall_industrial","произв":"hall_industrial","workshop":"hall_industrial","монтаж":"hall_industrial","depo":"hall_industrial","депо":"hall_industrial",
  "магаз":"retail","шоурум":"retail","търговска":"retail","retail":"retail","shop":"retail",
  "заседат":"conference","конферентна":"conference","meeting":"conference","семинарна":"conference",
  "гараж":"garage","garage":"garage","паркинг":"garage","parking":"garage",
  "тераса":"terrace","балкон":"terrace","лоджия":"terrace","terrace":"terrace",
  "лекарски":"medical","манипулационна":"medical","операционна":"medical","болнична":"medical","превързочна":"medical",
  "класна":"classroom","учебна":"classroom","занималня":"classroom","класно":"classroom",
  "ресторант":"restaurant","заведение":"restaurant","бар":"restaurant","кафе":"restaurant","столова":"restaurant",
  "фитнес":"gym","салон":"gym","спортна":"gym","gym":"gym",
};

function classifyDxfRoom(name) {
  const nl = (name || "").toLowerCase();
  for (const [k, v] of Object.entries(DXF_ROOM_KW)) if (nl.includes(k)) return v;
  return "unknown";
}

const DXF_ROOM_TYPE_LABELS = {
  bathroom:"Баня/WC", kitchen:"Кухня", living:"Хол/Дневна", bedroom:"Спалня",
  corridor:"Коридор", office:"Офис", storage:"Склад", technical:"Техническо",
  stairs:"Стълбище", hall_industrial:"Хале/Цех", retail:"Магазин",
  conference:"Конферентна", garage:"Гараж", terrace:"Тераса/Балкон",
  medical:"Медицинско", classroom:"Класна стая", restaurant:"Ресторант/Кафе",
  gym:"Фитнес/Салон", unknown:"Неизвестен",
};

// Чист парсър: чете DXF текст, връща масив от rooms
function parseDxfForTree(text) {
  const entStart = text.indexOf("ENTITIES");
  if (entStart < 0) throw new Error("Невалиден DXF — няма секция ENTITIES");

  // Единици
  let insunits = 0;
  const hdrMatch = text.match(/\$INSUNITS[\s\S]{0,40}?70\s*\n\s*(\d+)/);
  if (hdrMatch) insunits = parseInt(hdrMatch[1]);

  const entText = text.slice(entStart);
  const lines = entText.split(/\r?\n/);

  const texts = [];
  const polys = [];
  let j = 0;

  while (j < lines.length - 1) {
    const code = parseInt(lines[j]);
    const val  = (lines[j + 1] || "").trim();
    j += 2;
    if (isNaN(code)) continue;

    if (code === 0 && (val === "TEXT" || val === "MTEXT")) {
      const isMTEXT = val === "MTEXT";
      let tx = "", x = 0, y = 0, h = 0;
      while (j < lines.length - 1) {
        const c2 = parseInt(lines[j]); const v2 = (lines[j + 1] || "").trim(); j += 2;
        if (c2 === 0) { j -= 2; break; }
        if (c2 === 10) x = parseFloat(v2) || 0;
        if (c2 === 20) y = parseFloat(v2) || 0;
        if (c2 === 40) h = parseFloat(v2) || 0;
        if (c2 === 1) tx = isMTEXT
          ? v2.replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, "").replace(/\\P/g, " ").trim()
          : v2;
      }
      if (tx.trim()) texts.push({ text: tx.trim(), x, y, h });

    } else if (code === 0 && val === "LWPOLYLINE") {
      let closed = false, pts = [];
      while (j < lines.length - 1) {
        const c2 = parseInt(lines[j]); const v2 = (lines[j + 1] || "").trim(); j += 2;
        if (c2 === 0) { j -= 2; break; }
        if (c2 === 70) closed = (parseInt(v2) & 1) === 1;
        if (c2 === 10) pts.push([parseFloat(v2) || 0, 0]);
        if (c2 === 20 && pts.length) pts[pts.length - 1][1] = parseFloat(v2) || 0;
      }
      if (closed && pts.length >= 3) polys.push(pts);
    }
  }

  // Масщаб mm→m
  let scale = (insunits === 4) ? 0.001 : (insunits === 5) ? 0.01 : (insunits === 6) ? 1.0
    : (texts.length && Math.max(...texts.map(t => Math.abs(t.x))) > 500) ? 0.001 : 1.0;

  // Ползваме топ-нивовите dxf* helpers (виж над DXF_ROOM_DEFAULTS)

  const rooms = [];
  const usedTxt = new Set();
  let rid = 2000;

  for (const poly of polys) {
    const scaled = poly.map(p => [p[0] * scale, p[1] * scale]);
    const area = dxfPolyArea(scaled);
    if (area < 0.5) continue;
    const [cx, cy] = dxfCentroid(scaled);
    const inner = [];
    for (let idx = 0; idx < texts.length; idx++) {
      if (!usedTxt.has(idx) && dxfPtInPoly(texts[idx].x * scale, texts[idx].y * scale, scaled)) inner.push(idx);
    }
    let label;
    if (inner.length) { label = texts[inner[0]].text; inner.forEach(i => usedTxt.add(i)); }
    else {
      let minD = Infinity, minI = -1;
      for (let idx = 0; idx < texts.length; idx++) {
        if (usedTxt.has(idx)) continue;
        const d = dxfDist([texts[idx].x * scale, texts[idx].y * scale], [cx, cy]);
        if (d < minD && d < 8) { minD = d; minI = idx; }
      }
      label = minI >= 0 ? texts[minI].text : ("Помещение " + (rooms.length + 1));
    }
    const rtype = classifyDxfRoom(label);
    rooms.push({ id: rid++, label, rtype, area_m2: Math.round(area * 100) / 100 });
  }

  // Fallback: само текстове
  if (!rooms.length) {
    const maxH = texts.length ? Math.max(...texts.map(t => t.h)) : 0;
    for (const tx of texts) {
      if (tx.h < maxH * 0.3 && texts.length > 3) continue;
      const rtype = classifyDxfRoom(tx.text);
      rooms.push({ id: rid++, label: tx.text, rtype, area_m2: null });
    }
  }

  return { rooms, scale, textCount: texts.length, polyCount: polys.length };
}

// Строи bus.tree-съвместимо дърво от масив от rooms
function buildTreeFromRooms(rooms, objectName) {
  let nextId = 3000;
  const panelChildren = rooms.map(room => {
    const defaults = DXF_ROOM_DEFAULTS[room.rtype] || DXF_ROOM_DEFAULTS.unknown;
    return {
      id: nextId++,
      type: "panel",
      name: room.label + (room.area_m2 ? " (" + room.area_m2 + " m²)" : ""),
      ko: 0.8,
      children: defaults.map(([name, , cable]) => ({
        id: nextId++,
        type: "load",
        name,
        qty: 1,
        p: cable.includes("1.5") ? 2.0 : cable.includes("2.5") ? 4.0 : cable.includes("4.0") ? 6.0 : 3.0,
        cosphi: 0.9,
        ku: 0.7,
        section: cable,
        phase: "L1",
        children: [],
      })),
    };
  });
  return {
    id: 100,
    type: "source",
    name: objectName || "Трафопост / Захранване",
    trafo: { Sr: 400, uk: 4, Pcu: 3.25, Sk: 250 },
    ko: 1,
    children: [{
      id: 1000,
      type: "panel",
      name: "ГРТ (от подложка)",
      ko: 0.8,
      children: panelChildren,
    }],
  };
}

function InputModule({ ctx }) {
  const bus = ctx?.bus || {};
  const tree = bus.tree;
  const meta = bus.noteMeta || NOTE_DEFAULTS;
  const setMeta = (k, v) => ctx?.setBus?.((p) => ({ ...p, noteMeta: { ...(p.noteMeta || NOTE_DEFAULTS), [k]: v } }));
  const setRoot = (patch) => ctx?.setBus?.((p) => ({ ...p, tree: { ...p.tree, ...patch } }));
  const setTrafo = (k, v) => ctx?.setBus?.((p) => ({ ...p, tree: { ...p.tree, trafo: { ...(p.tree.trafo || {}), [k]: v } } }));
  const cell = "rounded border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-teal-500";
  const lbl = "text-[11px] text-slate-500";

  // ── Автоматизация 1: DXF → дърво ──────────────────────────────
  const [dxfState, setDxfState] = useState("idle"); // idle|parsing|confirm|done|error
  const [dxfMsg, setDxfMsg]     = useState("");
  const [dxfRooms, setDxfRooms] = useState([]);     // [{id,label,rtype,area_m2}] — редактируеми
  const [dxfDrag, setDxfDrag]   = useState(false);
  const dxfFileRef              = useRef(null);

  const handleDxfFile = async (file) => {
    if (!file || !file.name.toLowerCase().endsWith(".dxf")) {
      setDxfState("error"); setDxfMsg("Само .dxf файлове се поддържат."); return;
    }
    setDxfState("parsing"); setDxfMsg("Анализирам подложката...");
    try {
      const text = await file.text();
      const { rooms, textCount, polyCount } = parseDxfForTree(text);
      setDxfRooms(rooms.map(r => ({ ...r }))); // копие за редакция
      setDxfState("confirm");
      setDxfMsg("Открити " + rooms.length + " помещения · " + polyCount + " полигона · " + textCount + " текста");
    } catch (e) {
      setDxfState("error"); setDxfMsg("Грешка: " + e.message);
    }
  };

  const applyDxfTree = async () => {
    const name = (meta.obekt || "").trim() || "Трафопост / Захранване";
    const newTree = buildTreeFromRooms(dxfRooms, name);
    const okDxf = await appConfirm("Зареждане на " + dxfRooms.length + " помещения като ново дърво. Текущата структура ще бъде заменена. Продължавам?"); if (!okDxf) return;
    ctx?.setBus?.((p) => ({ ...p, tree: newTree }));
    setDxfState("done");
    setDxfMsg("Дървото е заредено — " + dxfRooms.length + " помещения. Продължи в Товарови изчисления за корекции.");
  };

  const resetDxf = () => { setDxfState("idle"); setDxfMsg(""); setDxfRooms([]); };
  // ──────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-[12px] text-teal-800">
        <b>Поток на данните:</b> Входни данни (обект + захранване) → „Товарови изчисления" (структура: табла и консуматори) → всички останали модули са <b>само изходи</b> и се преизчисляват автоматично.
      </div>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-3">1 · Данни за обекта <span className="text-[11px] font-normal text-slate-400">(отиват в записката, щемпелите на всички DXF чертежи и протоколите)</span></h3>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block"><span className={lbl}>Обект</span><input className={cell + " w-full"} value={meta.obekt} onChange={(e) => setMeta("obekt", e.target.value)} /></label>
          <label className="block"><span className={lbl}>Местоположение</span><input className={cell + " w-full"} value={meta.mesto} onChange={(e) => setMeta("mesto", e.target.value)} /></label>
          <label className="block"><span className={lbl}>Възложител</span><input className={cell + " w-full"} value={meta.vazlojitel} onChange={(e) => setMeta("vazlojitel", e.target.value)} /></label>
          <label className="block"><span className={lbl}>Проектант</span><input className={cell + " w-full"} value={meta.proektant} onChange={(e) => setMeta("proektant", e.target.value)} /></label>
          <label className="block"><span className={lbl}>Фаза</span><input className={cell + " w-full"} value={meta.faza} onChange={(e) => setMeta("faza", e.target.value)} /></label>
          <label className="block"><span className={lbl}>Година</span><input className={cell + " w-32"} value={meta.godina} onChange={(e) => setMeta("godina", e.target.value)} /></label>
          <label className="block"><span className={lbl}>Чертеж № начало / общо листа</span><div className="flex gap-1"><input className={cell + " w-16"} value={meta.drawNo ?? "1"} onChange={(e) => setMeta("drawNo", e.target.value)} /><input className={cell + " w-16"} value={meta.drawTotal ?? ""} placeholder="общо" onChange={(e) => setMeta("drawTotal", e.target.value)} /></div></label>
        </div>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-3">2 · Захранващ източник <span className="text-[11px] font-normal text-slate-400">(влиза в токовете на к.с., оразмеряването и записката)</span></h3>
        {tree ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="block"><span className={lbl}>Тип</span><br />
              <select className={cell} value={tree.srcType || "trafo"} onChange={(e) => setRoot({ srcType: e.target.value })}>
                <option value="trafo">Собствен трансформатор</option>
                <option value="grid">Мрежа НН (от БКТП на ЕРД)</option>
              </select></label>
            {tree.srcType !== "grid" && (<>
              <label className="block"><span className={lbl}>Sр на трафо (kVA)</span><br /><input type="number" className={cell + " w-24"} value={tree.trafo?.Sr ?? 400} onChange={(e) => setTrafo("Sr", +e.target.value)} /></label>
              <label className="block"><span className={lbl}>uk (%)</span><br /><input type="number" step="0.1" className={cell + " w-20"} value={tree.trafo?.uk ?? 4} onChange={(e) => setTrafo("uk", +e.target.value)} /></label>
              <label className="block"><span className={lbl}>Pcu (kW)</span><br /><input type="number" step="0.05" className={cell + " w-20"} value={tree.trafo?.Pcu ?? 3.25} onChange={(e) => setTrafo("Pcu", +e.target.value)} /></label>
              <label className="block"><span className={lbl}>Брой трафа</span><br /><input type="number" min="1" max="4" className={cell + " w-16"} value={tree.nTrafo ?? 1} onChange={(e) => setRoot({ nTrafo: +e.target.value })} /></label>
            </>)}
            <label className="block"><span className={lbl}>Наименование на източника</span><br /><input className={cell + " w-64"} value={tree.name} onChange={(e) => setRoot({ name: e.target.value })} /></label>
          </div>
        ) : <p className="text-sm text-slate-500">Няма дърво — зареди шаблон по-долу.</p>}
      </section>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => { if (ctx?.saveProjectFile) ctx.saveProjectFile(); else { const d = JSON.stringify({ _app: "ЕЛЕКТРО·ПРОЕКТ", _v: APP_BUILD, _date: new Date().toISOString(), bus: ctx?.bus }, null, 1); downloadFile("proekt_" + ((meta.obekt || "obekt").slice(0, 30).replace(/[^\wа-яА-Я]+/g, "_")) + ".json", d, "application/json"); } }} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">💾 Запази проекта във файл (JSON)</button>
        <label className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50">📂 Зареди проект от файл<input type="file" accept=".json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { try { const d = JSON.parse(String(rd.result)); if (!d.bus || !d.bus.tree) { toast("Файлът не е валиден проект на ЕЛЕКТРО·ПРОЕКТ.", "err"); return; } (() => {
              const fileVer = d._v || "?";
              const verWarn = fileVer !== APP_BUILD ? " (v" + fileVer + " → текуща v" + APP_BUILD + ")" : "";
              appConfirm("Зареждане на проект от " + (d._date || "").slice(0, 10) + verWarn + ". Текущият проект ще бъде заменен?").then((ok) => {
                if (ok) { ctx?.setBus?.(() => d.bus); ctx?.markSavedWith?.(d.bus); if (verWarn) toast("Проектът е от по-стара версия" + verWarn + " — провери всички изчисления.", "warn"); }
              });
            })(); } catch (err) { toast("Грешка при четене: " + err.message, "err"); } }; rd.readAsText(f); e.target.value = ""; }} /></label>
        <span className="text-[11px] text-slate-400 self-center">пренос между компютри · архив · изпращане на колега</span>
      </div>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-3">3 · Архитектурна подложка <span className="text-[11px] font-normal text-slate-400">(обща за инсталационния план и осветеността)</span></h3>
        {bus.plan && (bus.plan.vec || []).length ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
            <span className="rounded-lg bg-teal-50 border border-teal-200 px-3 py-1.5 text-teal-800">✓ заредена: {bus.plan.vec.length} линии · {bus.plan.wM}×{bus.plan.hM} m · {(bus.plan.dxfRooms || []).length} помещения</span>
            <button onClick={() => ctx?.goTo?.("instplan")} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">→ редактирай / изрежи / мащаб</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-500">
            Няма качена подложка.
            <button onClick={() => ctx?.goTo?.("instplan")} className="rounded-md bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700">→ Качи DXF в „Инсталационен план"</button>
          </div>
        )}
      </section>
      {/* ── Автоматизация 1: DXF → дърво ─────────────────────────── */}
      <section className="rounded-xl border border-indigo-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-1">
          3б · Импорт на структура от DXF подложка
          <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-600">АВТОМАТИЗАЦИЯ 1</span>
        </h3>
        <p className="text-[11px] text-slate-400 mb-3">
          Качи архитектурна подложка → извличат се помещенията → генерира се начално дърво (ГРТ → табла по помещения → типови вериги). Коригирай в „Товарови изчисления".
        </p>

        {/* idle / error */}
        {(dxfState === "idle" || dxfState === "error") && (
          <div>
            <div
              className={"rounded-lg border-2 border-dashed p-6 text-center cursor-pointer transition-colors " + (dxfDrag ? "border-indigo-400 bg-indigo-50" : "border-slate-200 hover:border-indigo-300 hover:bg-slate-50")}
              onDragOver={(e) => { e.preventDefault(); setDxfDrag(true); }}
              onDragLeave={() => setDxfDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDxfDrag(false); handleDxfFile(e.dataTransfer.files[0]); }}
              onClick={() => dxfFileRef.current && dxfFileRef.current.click()}
            >
              <div className="text-3xl mb-2">📐</div>
              <div className="text-sm font-medium text-slate-700">Плъзни DXF файл или щракни за избор</div>
              <div className="text-[11px] text-slate-400 mt-1">само .dxf · AutoCAD R12 и по-нови</div>
              <input ref={dxfFileRef} type="file" accept=".dxf" style={{ display: "none" }}
                onChange={(e) => handleDxfFile(e.target.files && e.target.files[0])} />
            </div>
            {dxfState === "error" && (
              <div className="mt-2 rounded-md bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
                <span>⚠</span>{dxfMsg}
                <button onClick={resetDxf} className="ml-auto text-rose-400 hover:text-rose-700">× нов опит</button>
              </div>
            )}
          </div>
        )}

        {/* parsing */}
        {dxfState === "parsing" && (
          <div className="rounded-md bg-indigo-50 border border-indigo-200 px-4 py-3 text-sm text-indigo-700 flex items-center gap-2">
            <span className="inline-block animate-spin">⟳</span>
            {dxfMsg}
          </div>
        )}

        {/* confirm — редактируем списък */}
        {dxfState === "confirm" && (
          <div>
            <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700 flex items-center gap-2 mb-3">
              <span>✓</span>{dxfMsg}
              <button onClick={resetDxf} className="ml-auto text-emerald-500 hover:text-emerald-700 underline">отмени</button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1 mb-3 pr-1">
              {dxfRooms.map((room, idx) => (
                <div key={room.id} className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">
                  <input
                    className="flex-1 bg-transparent border-none outline-none text-sm text-slate-800 font-medium min-w-0"
                    value={room.label}
                    onChange={(e) => setDxfRooms(rs => rs.map((r, i) => i === idx ? { ...r, label: e.target.value, rtype: classifyDxfRoom(e.target.value) } : r))}
                  />
                  <select
                    className="rounded border border-slate-200 bg-white text-[11px] text-slate-600 px-1 py-0.5 outline-none"
                    value={room.rtype}
                    onChange={(e) => setDxfRooms(rs => rs.map((r, i) => i === idx ? { ...r, rtype: e.target.value } : r))}
                  >
                    {Object.entries(DXF_ROOM_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {room.area_m2 && <span className="text-[10px] text-slate-400 whitespace-nowrap">{room.area_m2} m²</span>}
                  <button
                    className="text-slate-300 hover:text-rose-500 text-base leading-none px-1"
                    onClick={() => setDxfRooms(rs => rs.filter((_, i) => i !== idx))}
                    title="Изтрий помещение"
                  >×</button>
                </div>
              ))}
              {dxfRooms.length === 0 && (
                <div className="text-xs text-slate-400 text-center py-4">Няма помещения — добави ги ръчно или отмени.</div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                className="rounded-md bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-200"
                onClick={() => setDxfRooms(rs => [...rs, { id: Date.now(), label: "Ново помещение", rtype: "unknown", area_m2: null }])}
              >+ помещение</button>
              <span className="flex-1" />
              <button
                disabled={!dxfRooms.length}
                className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                onClick={applyDxfTree}
              >⚡ Зареди дървото ({dxfRooms.length} помещения)</button>
            </div>
          </div>
        )}

        {/* done */}
        {dxfState === "done" && (
          <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700 flex items-center gap-2">
            <span>✓</span>{dxfMsg}
            <button onClick={() => ctx?.goTo?.("load")} className="ml-2 rounded-md bg-teal-600 px-3 py-1 text-white text-xs hover:bg-teal-700">→ Товарови изчисления</button>
            <button onClick={resetDxf} className="ml-auto text-emerald-500 hover:text-emerald-700 underline">нов импорт</button>
          </div>
        )}
      </section>
      {/* ────────────────────────────────────────────────────────────── */}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-3">4 · Структура на инсталацията</h3>
        <div className="flex flex-wrap items-center gap-3">
          <select className={cell} defaultValue="" onChange={(e) => { if (!e.target.value) return; const t = buildTemplateTree(e.target.value); const n2 = e.target.value; e.target.value = ""; if (t) appConfirm("Зареждане на шаблон: " + n2 + ". Текущата структура ще бъде заменена. Продължавам?").then((ok) => { if (ok) ctx?.setBus?.((p) => ({ ...p, tree: t })); }); }}>
            <option value="">📋 Започни от типов шаблон…</option>
            {Object.keys(LOAD_TEMPLATES).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <button onClick={() => ctx?.goTo?.("load")} className="rounded-md bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700">→ Редактирай таблата и консуматорите</button>
          <span className="text-[11px] text-slate-400">Дървото (ГРТ → табла → изводи) се въвежда в „Товарови изчисления" и е единственият източник за всички модули.</span>
        </div>
      </section>
    </div>
  );
}

function PanelModule({ ctx }) {
  const bus = ctx?.bus;
  const tree = bus?.tree || null;
  const schedules = useMemo(() => tree ? computePanelSchedules(tree, (DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 100)) : [], [tree]);
  const [selName, setSelName] = useState(null);
  const p = schedules.find((s) => s.name === selName) || schedules[0] || null;
  const phaseBalance = () => {
    if (!tree) return;
    const clone = JSON.parse(JSON.stringify(tree));
    const singles = [];
    const walk = (n2b) => { for (const ch of n2b.children || []) { if (ch.type === "load" && (ch.phases || 1) === 1) singles.push(ch); walk(ch); } };
    walk(clone);
    singles.sort((a, b) => (b.p || 0) - (a.p || 0));
    const sum = { L1: 0, L2: 0, L3: 0 };
    for (const ld of singles) { const ph = Object.keys(sum).reduce((m2, k2) => sum[k2] < sum[m2] ? k2 : m2, "L1"); ld.phase = ph; sum[ph] += ld.p || 0; }
    ctx?.setBus?.((p2) => ({ ...p2, tree: clone }));
    const mx2 = Math.max(sum.L1, sum.L2, sum.L3), mn2 = Math.min(sum.L1, sum.L2, sum.L3);
    toast("Баланс: L1 " + fmt(sum.L1, 1) + " / L2 " + fmt(sum.L2, 1) + " / L3 " + fmt(sum.L3, 1) + " kW · дисбаланс " + fmt(mx2 > 0 ? ((mx2 - mn2) / mx2) * 100 : 0, 0) + "%", "ok");
  };
  const exportPanelDxf2 = (pp) => downloadFile("shema_" + pp.name.replace(/\s+/g, "_") + ".dxf", panelSldDxf(pp, (bus && bus.noteMeta) || (typeof NOTE_DEFAULTS !== "undefined" ? NOTE_DEFAULTS : {})), "application/dxf");

  // D1 — Технически паспорт на таблото (Наредба №1/2010, Приложение 4)
  const exportPanelPassport = (pp) => {
    const meta = (bus && bus.noteMeta) || NOTE_DEFAULTS;
    const esc = (s) => String(s ?? "—").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const num = (v, d = 1) => (v == null || isNaN(+v)) ? "—" : Number(v).toLocaleString("bg-BG", { minimumFractionDigits: d, maximumFractionDigits: d });

    // DIN модули
    const MW = { "1P": 1, "2P": 2, "3P": 3, "4P": 4 };
    let mods = 4; // главен 4-полюсен
    for (const c of pp.rows) {
      let m = MW[c.poles] || 1;
      if (["rcbo"].includes(c.device)) m = Math.max(m, 2);
      if (c.device === "rccb") m = Math.max(m, 2);
      mods += m;
    }
    const modsReserve = Math.ceil(mods * 1.2);
    const boxSize = [12, 24, 36, 54, 72, 96, 144].find((b) => b >= modsReserve) || 144;

    // Намери Ik3 за таблото от computeIkTree
    let Ik3start = "—", Ik3end = "—";
    try {
      const ikData = computeIkTree(bus.tree, bus.scSource);
      // Намери панела по име
      const panelNode = (() => { let found = null; const w = (n) => { if (n.name === pp.name && n.type === "panel") found = n; (n.children||[]).forEach(w); }; w(bus.tree); return found; })();
      if (panelNode) {
        const panelIk = ikData.nodes.find((n) => n.name === pp.name);
        if (panelIk) Ik3start = num(panelIk.Ik3 / 1000, 2) + " kA";
        // Минималният ток в края — минимума от изводите
        const childIks = ikData.nodes.filter((n) => (panelNode.children||[]).some((c) => c.id === n.id));
        if (childIks.length) Ik3end = num(Math.min(...childIks.map((n) => n.Ik3)) / 1000, 2) + " kA";
      }
    } catch (e) { /* игнорирай */ }

    const h = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
body{font-family:Cambria,serif;font-size:10.5pt;max-width:21cm;margin:auto;padding:18px;color:#111}
h1{font-size:13pt;text-align:center;margin:0 0 4pt}
h2{font-size:11pt;color:#0b4f4a;border-bottom:1pt solid #0b4f4a;margin:12pt 0 4pt;padding-bottom:1pt}
table{border-collapse:collapse;width:100%;font-size:9.5pt;margin:4pt 0}
th,td{border:.5pt solid #888;padding:3pt 5pt;vertical-align:top;text-align:left}
th{background:#eef4f3;color:#0b4f4a;font-weight:600}
.meta td{border:none;padding:1.5pt 4pt}
.lbl{color:#555;width:5cm}
.center{text-align:center}
.mono{font-family:monospace}
.small{font-size:8.5pt;color:#666}
.sig{margin-top:28pt;display:flex;gap:60pt}
.sig div{flex:1;border-top:0.5pt solid #888;padding-top:4pt;font-size:9pt;color:#555}
@media print{body{padding:10px}}
</style></head><body>

<h1>ТЕХНИЧЕСКИ ПАСПОРТ НА ЕЛЕКТРИЧЕСКО ТАБЛО</h1>
<p class="center small">(Наредба №1/2010 за проектиране, изграждане и поддържане на ел. уредби за НН)</p>

<table class="meta">
  <tr><td class="lbl">Обект:</td><td><b>${esc(meta.obekt)}</b></td><td class="lbl">Фаза:</td><td>${esc(meta.faza)}</td></tr>
  <tr><td class="lbl">Местоположение:</td><td>${esc(meta.mesto)}</td><td class="lbl">Дата:</td><td>${esc(meta.godina)} г.</td></tr>
  <tr><td class="lbl">Възложител:</td><td>${esc(meta.vazlojitel)}</td><td class="lbl">Проектант:</td><td>${esc(meta.proektant)}</td></tr>
</table>

<h2>1. Идентификация на таблото</h2>
<table>
  <tr><th>Параметър</th><th>Стойност</th></tr>
  <tr><td>Наименование</td><td><b>${esc(pp.name)}</b></td></tr>
  <tr><td>Диспечерско наименование</td><td>${esc(pp.name)}</td></tr>
  <tr><td>Местоположение</td><td>……………………………………</td></tr>
  <tr><td>Вид монтаж</td><td>Повърхностен / Вграден / Полувграден <i>(подчертай)</i></td></tr>
  <tr><td>Степен на защита (IP)</td><td>IP 40 / IP 54 / IP 65 <i>(подчертай)</i></td></tr>
  <tr><td>Клас на защита</td><td>I (метален корпус с PE) / II (усилена изолация) <i>(подчертай)</i></td></tr>
  <tr><td>Материал на корпуса</td><td>Стоманен / Пластмасов <i>(подчертай)</i></td></tr>
</table>

<h2>2. Технически параметри</h2>
<table>
  <tr><th>Параметър</th><th>Стойност</th></tr>
  <tr><td>Номинално напрежение</td><td>230/400 V, 50 Hz</td></tr>
  <tr><td>Брой фази</td><td>3</td></tr>
  <tr><td>Главен апарат</td><td class="mono">${esc((DEVICE_LABEL["mcb"] || "АП") + " 3P " + pp.incomerIn + " A")}</td></tr>
  <tr><td>Изчислителен ток</td><td class="mono">${num(pp.rows.reduce((s,c) => s + (c.Ib||0), 0) / (pp.ko||1), 1)} A</td></tr>
  <tr><td>Ток на к.с. в началото (Ik3)</td><td class="mono">${Ik3start}</td></tr>
  <tr><td>Минимален ток на к.с. в края (Ik3,min)</td><td class="mono">${Ik3end}</td></tr>
  <tr><td>Захранващ кабел</td><td>……………………………………</td></tr>
  <tr><td>Брой DIN модули (изчислен)</td><td>${mods} мод. + 20% резерв → табло ≥ ${boxSize} мод.</td></tr>
  <tr><td>Брой изводи</td><td>${pp.rows.length}</td></tr>
</table>

<h2>3. Схема на изводите</h2>
<table>
  <tr>
    <th class="center">№</th>
    <th>Наименование на извода</th>
    <th>Апарат (тип/хар./In)</th>
    <th class="center">Полюси</th>
    <th class="center">IΔn</th>
    <th class="center">Iизч. (A)</th>
    <th class="center">Фаза</th>
    <th>Кабел (жила×мм²)</th>
    <th class="center">L (m)</th>
    <th class="center">ΔU (%)</th>
    <th class="center">Icu (kA)</th>
  </tr>
  ${pp.rows.map((c, i) => `<tr>
    <td class="center mono">Q${c.qnum ?? (i+1)}</td>
    <td>${esc(c.name)}</td>
    <td class="mono">${esc((DEVICE_LABEL[c.device]||"MCB") + " " + (["mcb","rcbo"].includes(c.device) ? (c.char||"C") : "") + c.In + "A")}</td>
    <td class="center">${esc(c.poles)}</td>
    <td class="center mono">${["rcbo","rccb"].includes(c.device) ? c.idn+"mA" : "—"}</td>
    <td class="center mono">${num(c.Ib, 1)}</td>
    <td class="center mono">${c.phase || (c.poles==="3P" ? "3ф" : "—")}</td>
    <td class="mono">${esc(c.section || "—")}</td>
    <td class="center mono">${c.length ?? "—"}</td>
    <td class="center mono">${c.dU == null ? "—" : num(c.dU, 2)}</td>
    <td class="center mono">≥${c.lsi ? "25" : "6"}</td>
  </tr>`).join("")}
</table>

<h2>4. Заземяване и защита</h2>
<table>
  <tr><th>Параметър</th><th>Стойност / Изискване</th><th>Измерено</th></tr>
  <tr><td>Система на заземяване</td><td>TN-C-S / TN-S / TT <i>(подчертай)</i></td><td></td></tr>
  <tr><td>Преходно съпротивление на PE шина</td><td>≤ 4 Ω</td><td></td></tr>
  <tr><td>Изолационно съпротивление (500 V DC)</td><td>≥ 1 MΩ</td><td></td></tr>
</table>

<h2>5. Пускане в експлоатация</h2>
<table>
  <tr><th>Проверка</th><th>Дата</th><th>Извършил</th><th>Подпис</th></tr>
  <tr><td>Визуална проверка на монтажа</td><td></td><td></td><td></td></tr>
  <tr><td>Измерване Rизол</td><td></td><td></td><td></td></tr>
  <tr><td>Проверка на Zs / изключване</td><td></td><td></td><td></td></tr>
  <tr><td>Тест на ДТЗ</td><td></td><td></td><td></td></tr>
  <tr><td>Въвеждане в експлоатация</td><td></td><td></td><td></td></tr>
</table>

<div class="sig">
  <div>Изготвил (проектант):<br><br>${esc(meta.proektant)}</div>
  <div>Монтирал:<br><br>……………………………</div>
  <div>Приел (възложител):<br><br>……………………………</div>
</div>

<p class="small" style="margin-top:16pt">Паспортът е генериран автоматично от ЕЛЕКТРО·ПРОЕКТ · ${esc(meta.obekt)} · ${esc(meta.godina)} г. Проверете данните преди предаване.</p>
</body></html>`;

    downloadFile("pasport_" + pp.name.replace(/[\s/]+/g, "_") + ".doc", h, "application/msword");
  };
  if (!p) return <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Няма дефинирани табла. Структурата на инсталацията се задава в „Товарови изчисления" — всичко тук се извлича автоматично от нея.</div>;
  const busY = 30, colW = 92, w = Math.max(560, 80 + p.rows.length * colW);
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-[12px] text-teal-800">Данните идват автоматично от дървото в „Товарови изчисления" — това е единственият източник. Промени там → всичко тук се обновява.</div>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <h3 className="text-sm font-semibold text-slate-800">Табло</h3>
          <select className="rounded border border-slate-300 px-2 py-1 text-sm" value={p.name} onChange={(e) => setSelName(e.target.value)}>
            {schedules.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
          <span className="text-[11px] text-slate-500 font-mono">главен {p.incomerIn} A · {p.rows.length} извода{p.ko != null ? " · Ко " + p.ko : ""}</span>
          {(() => { const MW = { "1P": 1, "1P+N": 2, "2P": 2, "3P": 3, "3P+N": 4, "4P": 4 }; let mods = 4; for (const cc of p.rows) { let m2 = MW[cc.poles] || 1; if (["rcbo"].includes(cc.device)) m2 = Math.max(m2, 2); if (cc.device === "rccb") m2 = Math.max(m2, 2); mods += m2; } const need = Math.ceil(mods * 1.2); const box = [12, 24, 36, 54, 72, 96, 144].find((b) => b >= need) || 144; return <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-600" title="сума DIN модули (главен 4) + 20% резерв">{mods} мод. → табло ≥ {box} мод.</span>; })()}
          <span className="flex-1" />
          <button onClick={phaseBalance} title="разпределя еднофазните товари по L1/L2/L3 за равен товар (greedy по мощност)" className="rounded-md border border-teal-600 text-teal-700 px-3 py-1.5 text-xs font-medium hover:bg-teal-50">⚖ Балансирай фазите</button>
          <button onClick={() => exportPanelDxf2(p)} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">DXF схема (таблична форма)</button>
          <button onClick={() => exportPanelPassport(p)} title="Технически паспорт по Наредба №1/2010 Приложение 4" className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">📋 Паспорт (.doc)</button>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
          <svg viewBox={"0 0 " + w + " 150"} style={{ width: Math.min(w * 1.1, 1100), maxWidth: "100%" }}>
            <line x1={20} y1={8} x2={20} y2={busY} stroke="#0f172a" strokeWidth={1.4} />
            <DeviceSVG type="mcb" cx={20} yTop={10} yBot={busY - 2} color="#0f172a" width={1.6} />
            <text x={26} y={16} fontSize={9} fill="#334155">Вход {p.incomerIn} A</text>
            <line x1={20} y1={busY} x2={w - 20} y2={busY} stroke="#0f172a" strokeWidth={2.2} />
            {p.rows.map((c, i) => { const cx = 60 + i * colW; return (
              <g key={i}>
                <line x1={cx} y1={busY} x2={cx} y2={118} stroke="#0d9488" strokeWidth={1.2} />
                <DeviceSVG type={c.device || "mcb"} cx={cx} yTop={busY + 6} yBot={100} color="#0d9488" width={1.4} />
                <path d={"M" + (cx - 4) + " 112 L" + cx + " 120 L" + (cx + 4) + " 112 Z"} fill="#0d9488" />
                <text x={cx + 5} y={busY + 16} fontSize={8} fill="#334155">{"Q" + (c.qnum ?? (i + 1)) + " " + (DEVICE_LABEL[c.device] || "MCB") + " " + (["mcb", "rcbo"].includes(c.device) ? (c.char || "C") : "") + c.In}</text>
                <text x={cx + 5} y={busY + 25} fontSize={7.5} fill="#64748b">{c.poles}{["rcbo", "rccb"].includes(c.device) ? " " + c.idn + "mA" : ""}</text>
                <text x={cx + 5} y={135} fontSize={8} fill="#334155">{c.name.length > 13 ? c.name.slice(0, 13) + "…" : c.name}</text>
                <text x={cx + 5} y={144} fontSize={7.5} fill="#64748b">{c.section || ""}</text>
              </g>); })}
          </svg>
        </div>
        <div className="overflow-x-auto mt-3"><table className="w-full text-xs">
          <thead><tr className="text-left text-[10px] uppercase text-slate-400 bg-slate-50"><th className="py-1.5 px-2">№</th><th className="py-1.5 px-2">Потребител</th><th className="py-1.5 px-2">Апарат</th><th className="py-1.5 px-2 text-right">Iизч (A)</th><th className="py-1.5 px-2">Фаза</th><th className="py-1.5 px-2">Кабел</th><th className="py-1.5 px-2 text-right">L (m)</th><th className="py-1.5 px-2 text-right">ΔU (%)</th></tr></thead>
          <tbody>{p.rows.map((c, i) => (
            <tr key={i} className="border-t border-slate-100">
              <td className="py-1 px-2 font-mono text-teal-700">Q{c.qnum ?? (i + 1)}</td>
              <td className="py-1 px-2">{c.name}</td>
              <td className="py-1 px-2 font-mono">{(DEVICE_LABEL[c.device] || "MCB")} {["mcb", "rcbo"].includes(c.device) ? (c.char || "C") : ""}{c.In} {c.poles}{["rcbo", "rccb"].includes(c.device) ? " " + c.idn + "mA" : ""}</td>
              <td className="py-1 px-2 text-right font-mono">{fmt(c.Ib, 1)}</td>
              <td className="py-1 px-2 font-mono">{c.phase || "—"}</td>
              <td className="py-1 px-2 font-mono">{c.section || "—"}</td>
              <td className="py-1 px-2 text-right font-mono">{c.length ?? "—"}</td>
              <td className="py-1 px-2 text-right font-mono">{c.dU == null ? "—" : fmt(c.dU, 2)}</td>
            </tr>))}</tbody>
        </table></div>
      </section>
    </div>
  );
}

/* --------------- Модули: КСС и износ DXF (Документация) ------------- */

function dxfEsc(s) {
  s = String(s ?? "").replace(/\u2116/g, "No");
  let out = "";
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    out += c < 128 ? ch : "\\U+" + c.toString(16).toUpperCase().padStart(4, "0");
  }
  return out;
}

function downloadFile(filename, text, type) {
  try {
    const blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  } catch (e) { console.error(e); }
}

function defPrice(it) {
  if (it.key.startsWith("panel")) return 250;
  if (it.key.startsWith("main")) { const In = +(it.name.match(/(\d+)A/)?.[1] || 100); return 40 + In * 0.4; }
  if (it.key.startsWith("brk")) { const p = it.name.includes("3P") ? 3 : 1; const In = +(it.name.match(/(\d+)A/)?.[1] || 16); return (p === 3 ? 28 : 7) + In * 0.1; }
  if (it.key.startsWith("cab")) { const cores = +(it.name.match(/(\d+)×/)?.[1] || 3); const sec = +(it.name.match(/×([\d.]+)/)?.[1] || 1.5); return 0.5 * cores * Math.sqrt(sec); }
  return 0;
}

function buildBoq(rows, main, lengths, prices) {
  const brk = {}, cab = {};
  for (const r of rows) { const k = r.poles + "|" + r.In; brk[k] = (brk[k] || 0) + 1; }
  for (const r of rows) { const L = +lengths[r.id] || 0; if (r.section) cab[r.section] = (cab[r.section] || 0) + L; }
  const items = [];
  items.push({ key: "panel", name: "Разпределително табло " + (main.name || ""), unit: "бр", qty: 1 });
  items.push({ key: "main", name: "Главен прекъсвач 3P " + main.In + "A", unit: "бр", qty: 1 });
  Object.entries(brk).forEach(([k, c]) => { const [p, In] = k.split("|"); items.push({ key: "brk|" + k, name: "Авт. прекъсвач " + p + " " + In + "A", unit: "бр", qty: c }); });
  Object.entries(cab).forEach(([s, m]) => items.push({ key: "cab|" + s, name: "Кабел " + s, unit: "м", qty: Math.round(m) }));
  let total = 0;
  const out = items.map((it) => { const up = prices[it.key] !== undefined ? +prices[it.key] : defPrice(it); const val = up * it.qty; total += val; return { ...it, up, val }; });
  return { rows: out, total };
}

function BoQModule({ ctx }) {
  const bus = ctx?.bus;
  const tree = bus?.tree || null;
  const flatten = (t) => {
    const out = [];
    const walk = (n) => {
      for (const c of n.children || []) {
        const isF = c.type === "panel";
        const threePh = isF || c.phase === "3ph";
        const In = c.In ?? (DEVICE_RATINGS.find((x) => x >= nodeIb(c)) ?? 4000);
        out.push({ id: c.id, name: c.name, poles: threePh ? "3P" : "1P", In, section: c.section || "", length: c.length });
        if (isF) walk(c);
      }
    };
    walk(t);
    return out;
  };
  const initial = tree ? flatten(tree) : ([
    { id: 1, name: "Осветление", poles: "1P", In: 10, section: "3×1.5" },
    { id: 2, name: "Контакти", poles: "1P", In: 16, section: "3×2.5" },
    { id: 3, name: "Климатици", poles: "3P", In: 16, section: "5×2.5" },
    { id: 4, name: "Кухня", poles: "3P", In: 25, section: "5×6" },
  ]);
  const main = tree ? { name: tree.name, In: DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 100 } : { name: "ГРТ-1", In: 100 };
  const [circuits] = useState(initial);
  const [lengths, setLengths] = useState(() => Object.fromEntries(initial.map((r) => [r.id, r.length ?? 15])));
  const [boqSearch, setBoqSearch] = useState("");
  const [boqSort, setBoqSort]     = useState("pos"); // "pos" | "val_desc" | "qty_desc"
  const [prices, setPricesRaw] = useState({});
  useEffect(() => { (async () => { try { const r = await window.storage.get("price_library"); if (r && r.value) setPricesRaw(JSON.parse(r.value)); } catch (e) { console.warn("storage.get error:", e); } })(); }, []);
  const setPrices = (fn) => setPricesRaw((prev) => { const next = typeof fn === "function" ? fn(prev) : fn; try { window.storage.set("price_library", JSON.stringify(next)); } catch (e) { console.warn("storage.set error:", e); } return next; });
  const boq = useMemo(() => buildBoq(circuits, main, lengths, prices), [circuits, lengths, prices]);
  const exportXls = () => {
    const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const row = (cells, bold) => "<Row>" + cells.map((c) => `<Cell><Data ss:Type="${typeof c === "number" ? "Number" : "String"}">${typeof c === "number" ? c : esc(c)}</Data></Cell>`).join("") + "</Row>";
    let x = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="КСС"><Table>';
    x += row(["№", "Позиция", "Мярка", "К-во", "Ед. цена (лв)", "Стойност (лв)"]);
    boq.rows.forEach((r, i) => { x += row([i + 1, r.name, r.unit, r.qty, +r.up.toFixed(2), +r.val.toFixed(2)]); });
    x += row(["", "ОБЩО", "", "", "", +boq.total.toFixed(2)]);
    x += "</Table></Worksheet></Workbook>";
    downloadFile("kss.xls", x, "application/vnd.ms-excel");
  };

  // B1: Auto-match цени от ценовата библиотека към апаратите в дървото
  const autoFillPrices = () => {
    if (!prices || Object.keys(prices).length === 0) {
      toast("Нямаш въведени цени в ценовата библиотека.", "info"); return;
    }
    const matched = {};
    let count = 0;
    for (const c2 of circuits) {
      // Търси по частично съвпадение на наименование
      const nm = c2.name.toLowerCase();
      for (const [key, price] of Object.entries(prices)) {
        if (key.toLowerCase().includes(nm.slice(0, 6)) || nm.includes(key.toLowerCase().slice(0, 6))) {
          matched[c2.id] = price; count++; break;
        }
      }
    }
    if (count > 0) { setPrices(p => ({ ...p, ...matched })); toast("Намерени " + count + " съвпадения в ценовата библиотека.", "ok"); }
    else toast("Няма съвпадения — въведи цените ръчно или добави в библиотеката.", "info");
  };

  const exportCsv = () => {
    const rows = ["Позиция;Мярка;К-во;Ед. цена;Стойност", ...boq.rows.map((r) => `${r.name};${r.unit};${r.qty};${r.up.toFixed(2)};${r.val.toFixed(2)}`), `Общо;;;;${boq.total.toFixed(2)}`];
    downloadFile("KSS.csv", "\uFEFF" + rows.join("\n"), "text/csv;charset=utf-8");
  };
  const cell = "rounded border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-teal-500";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-800 mb-4">Дължини на кабелите</h3>
          <div className="space-y-2">
            {circuits.map((c, i) => (
              <div key={c.id} className="flex items-center gap-2">
                <span className="w-8 font-mono text-xs text-slate-500">Q{c.qnum ?? (i + 1)}</span>
                <span className="flex-1 text-sm text-slate-700 truncate">{c.name} <span className="text-slate-400">· {c.section || "—"}</span></span>
                <input type="number" className={cell + " w-20"} value={lengths[c.id] ?? 0} onChange={(e) => setLengths((s) => ({ ...s, [c.id]: +e.target.value }))} />
                <span className="text-xs text-slate-400">м</span>
              </div>
            ))}
          </div>
          {/* DIN модули автоматично */}
      {(() => {
        const MW = { "1P":1, "1P+N":2, "2P":2, "3P":3, "3P+N":4, "4P":4 };
        let mods = 0;
        for (const c2 of circuits) {
          let m = MW[c2.poles] || 1;
          if (c2.device === "rcbo") m = Math.max(m, 2);
          mods += m;
        }
        const withRes = Math.ceil((mods + 4) * 1.2); // +4 за главен, +20% резерв
        const box = [12,24,36,54,72,96,144].find(b => b >= withRes) || 144;
        return (
          <div className="mt-3 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700 flex flex-wrap gap-4">
            <span>DIN модули изводи: <b>{mods}</b></span>
            <span>+ главен (4 мод.) + 20% резерв: <b>{withRes} мод.</b></span>
            <span className="font-semibold text-teal-700">Табло ≥ <b>{box} модула</b></span>
          </div>
        );
      })()}
      <p className="text-[11px] text-slate-400 mt-3">Прекъсвачите и кабелите се броят автоматично от групите на таблото. Задай само дължините.</p>
        </section>

        <section className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-800">Количествено-стойностна сметка</h3>
            <button onClick={autoFillPrices} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Auto-цени</button>
          <button onClick={exportXls} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">Excel (.xls)</button>
          <button onClick={exportCsv} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">Свали CSV</button>
          </div>
          <div className="flex flex-wrap gap-2 mb-2">
            <input type="text" placeholder="🔍 Търси позиция..." className="rounded border border-slate-300 px-2 py-1 text-xs flex-1 min-w-[140px]"
              value={boqSearch} onChange={e => setBoqSearch(e.target.value)} />
            <select className="rounded border border-slate-300 px-2 py-1 text-xs" value={boqSort} onChange={e => setBoqSort(e.target.value)}>
              <option value="pos">Ред</option>
              <option value="val_desc">Стойност ↓</option>
              <option value="qty_desc">К-во ↓</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Позиция</th>
                  <th className="pb-2 font-medium w-14">Мярка</th>
                  <th className="pb-2 font-medium w-16 text-right">К-во</th>
                  <th className="pb-2 font-medium w-24 text-right">Ед. цена</th>
                  <th className="pb-2 font-medium w-24 text-right">Стойност</th>
                </tr>
              </thead>
              <tbody>
                {boq.rows
                  .filter(r2 => !boqSearch || r2.name.toLowerCase().includes(boqSearch.toLowerCase()))
                  .sort((a2, b2) => boqSort === "val_desc" ? b2.val - a2.val : boqSort === "qty_desc" ? b2.qty - a2.qty : 0)
                  .map((r) => (
                  <tr key={r.key} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2 text-slate-700">{r.name}</td>
                    <td className="py-1.5 text-slate-500">{r.unit}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums">{r.qty}</td>
                    <td className="py-1.5 text-right">
                      <input type="number" step="0.01" className={cell + " w-20 text-right"} value={r.up.toFixed(2)} onChange={(e) => setPrices((s) => ({ ...s, [r.key]: +e.target.value }))} />
                    </td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-slate-900">{fmt(r.val, 2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200">
                  <td className="pt-2 font-semibold text-slate-800" colSpan={4}>Общо (без ДДС)</td>
                  <td className="pt-2 text-right font-mono font-semibold text-slate-900">{fmt(boq.total, 2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] text-slate-400 mt-3">Единичните цени са ориентировъчни (редактируеми). За оферта се ползват актуални цени и се добавят труд, дребен монтажен материал и ДДС.</p>
        </section>
      </div>
    </div>
  );
}



/* ------------- Модул: Заземяване и мълниезащита -------------------- */

// Ниво на мълниезащита (LPL) → радиус на въртящата се сфера r (m), БДС EN 62305
const LPL_RADIUS = { I: 20, II: 30, III: 45, IV: 60 };
// Пиков ток на мълнията за нивото (kA) — за информация
const LPL_CURRENT = { I: 3, II: 5, III: 10, IV: 16 };


// ─── Уравняване на потенциалите — ГУШ/ДУШ (IEC 60364-5-54 §544) ─────────
// Главна уравнителна шина: проводник ≥ 6 mm² Cu, ≥ ½ от най-голямото PE, макс 25 mm²
// Допълнително уравняване: ≥ ½ от PE на веригата, мин 2.5 mm² (защитен) / 4 mm² (незащитен)
function calcEquipotential(maxPE_mm2) {
  const gushMain = Math.min(25, Math.max(6, Math.ceil(maxPE_mm2 / 2)));
  // Стандартни сечения
  const std = [2.5, 4, 6, 10, 16, 25];
  const gush = std.find(s => s >= gushMain) ?? 25;
  return {
    gush,                      // ГУШ проводник до водопровод/газ/конструкция
    dush_protected: 2.5,       // ДУШ с механична защита
    dush_unprotected: 4,       // ДУШ без защита
    bathBond: 4,               // баня: локално уравняване (вана, тръби)
    note: "ГУШ свързва: PE шина на ГРТ, водопроводни тръби, газопровод (след изолационна вложка), отоплителна инсталация, метални конструкции, мълниезащитно заземяване.",
  };
}

function calcEarth(inp) {
  const rho = inp.rho;
  // Единичен вертикален заземител (прътов): R = ρ/(2πL)·ln(4L/d)
  const L = inp.rodLen, d = inp.rodDia / 1000;
  let Rrod = null;
  if (L > 0 && d > 0) Rrod = (rho / (2 * Math.PI * L)) * Math.log((4 * L) / d);
  // Група прътове с коефициент на използване
  const n = Math.max(1, Math.round(inp.rodCount));
  const eta = inp.eta > 0 ? inp.eta : 1;
  const Rgroup = Rrod !== null ? Rrod / (n * eta) : null;
  // Хоризонтален лентов заземител: R = ρ/(πL)·ln(2L²/(w·h))·... опростено ρ/(πL)·ln(L²/(w·h))
  let Rstrip = null;
  if (inp.stripLen > 0) {
    const Ls = inp.stripLen, w = inp.stripW / 1000, h = inp.stripDepth;
    Rstrip = (rho / (Math.PI * Ls)) * Math.log((Ls * Ls) / (w * h));
  }
  // Комбиниран (паралелно прътове+лента), груба оценка
  let Rtotal = Rgroup;
  if (Rstrip !== null && Rgroup !== null) Rtotal = 1 / (1 / Rgroup + 1 / Rstrip);
  else if (Rstrip !== null) Rtotal = Rstrip;

  const okEarth = Rtotal !== null && Rtotal <= inp.target;

  // Мълниезащита — метод на въртящата се сфера
  const r = LPL_RADIUS[inp.lpl];
  const h = inp.rodHeight;
  // Радиус на защитената зона на земята за единичен мълниеприемник (сфера търкаляща се):
  // ако h < r: Rp = √(2·r·h − h²)
  const Rp = h < r ? Math.sqrt(Math.max(0, 2 * r * h - h * h)) : Math.sqrt(Math.max(0, 2 * r * h - h * h));
  // Макс. разстояние между два мълниеприемника, така че сферата да не докосва покрива между тях
  // (на ниво на върховете): p = 2·√(r² − (r − h)²) при равни височини — при защитено ниво земя:
  const penetration = r - Math.sqrt(Math.max(0, r * r - Rp * Rp));

  return { Rrod, Rgroup, Rstrip, Rtotal, okEarth, r, Rp, penetration, Ipk: LPL_CURRENT[inp.lpl] };
}

// Параметри по ниво на мълниезащита (LPL) — мрежа, токоотводи, сфера
const LPL_LPS = { I: { mesh: 5, down: 10, r: 20 }, II: { mesh: 10, down: 10, r: 30 }, III: { mesh: 15, down: 15, r: 45 }, IV: { mesh: 20, down: 20, r: 60 } };

function perimeterPoint(d, L, W) {
  if (d <= L) return { x: d, y: 0 };
  d -= L; if (d <= W) return { x: L, y: d };
  d -= W; if (d <= L) return { x: L - d, y: W };
  d -= L; return { x: 0, y: Math.max(0, W - d) };
}

function computeLPS(inp) {
  const L = Math.max(1, inp.roofL), W = Math.max(1, inp.roofW);
  const p = LPL_LPS[inp.lpl] || LPL_LPS.III;
  const mode = inp.lpsMode;
  const meshX = [], meshY = [];
  for (let x = 0; x < L - 0.001; x += p.mesh) meshX.push(x);
  meshX.push(L);
  for (let y = 0; y < W - 0.001; y += p.mesh) meshY.push(y);
  meshY.push(W);
  const perim = 2 * (L + W);
  const nDown = Math.max(2, Math.ceil(perim / p.down));
  const down = [];
  const step = perim / nDown;
  for (let i = 0; i < nDown; i++) down.push(perimeterPoint(i * step, L, W));
  let mast = null, coverageOk = true;
  if (mode === "active") {
    const mx = inp.mastX ?? L / 2, my = inp.mastY ?? W / 2, h = Math.max(2, inp.mastH || 5);
    const dL = inp.eseDT || 30, r = p.r;
    let Rp = Math.sqrt(Math.max(0, 2 * r * h - h * h + dL * (2 * r + dL)));
    if (h < 5) Rp = Rp * (h / 5);
    mast = { x: mx, y: my, Rp, h };
    const far = Math.max(Math.hypot(mx, my), Math.hypot(L - mx, my), Math.hypot(mx, W - my), Math.hypot(L - mx, W - my));
    coverageOk = Rp >= far;
  }
  const d = 1;
  const ring = { x0: -d, y0: -d, x1: L + d, y1: W + d };
  const earthRods = mode === "active" ? [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }] : down.slice();
  const Lr = 2 * ((L + 2 * d) + (W + 2 * d));
  const rho = inp.rho, wStrip = 0.03, depth = 0.7;
  const Rstrip = (rho / (Math.PI * Lr)) * Math.log((Lr * Lr) / (wStrip * depth));
  const nr = Math.max(1, earthRods.length), rodLen = 3, rodDia = 0.02, eta = 0.7;
  const Rrod = (rho / (2 * Math.PI * rodLen)) * Math.log((4 * rodLen) / rodDia);
  const Rgroup = Rrod / (nr * eta);
  const Rearth = 1 / (1 / Rstrip + 1 / Rgroup);
  const okEarth = Rearth <= inp.target;
  // Разстояние за отделяне s = ki·(kc/km)·l  (БДС EN 62305-3)
  const KI = { I: 0.08, II: 0.06, III: 0.04, IV: 0.04 };
  const ki = KI[inp.lpl] || 0.04;
  const nd = mode === "active" ? 1 : nDown;
  const kc = nd <= 1 ? 1 : (nd === 2 ? 0.66 : 0.44); // опростено по брой токоотводи
  const km = inp.sepKm || 1; // 1 = въздух, 0.5 = бетон/тухла
  const lsep = inp.sepL || (inp.roofH || 10);
  const sSep = (ki * kc / km) * lsep;
  return { L, W, mode, p, lpl: inp.lpl, meshX, meshY, down, nDown, mast, coverageOk, ring, earthRods, Rstrip, Rgroup, Rearth, okEarth, Lr, ki, kc, km, lsep, sSep };
}

function lpsBBox(g) {
  let minX = g.ring.x0, minY = g.ring.y0, maxX = g.ring.x1, maxY = g.ring.y1;
  if (g.mast) { minX = Math.min(minX, g.mast.x - g.mast.Rp); minY = Math.min(minY, g.mast.y - g.mast.Rp); maxX = Math.max(maxX, g.mast.x + g.mast.Rp); maxY = Math.max(maxY, g.mast.y + g.mast.Rp); }
  const m = 1.5;
  return { minX: minX - m, minY: minY - m, maxX: maxX + m, maxY: maxY + m };
}

function LpsPlan({ g }) {
  const bb = lpsBBox(g);
  const bw = bb.maxX - bb.minX, bh = bb.maxY - bb.minY;
  const SW = 560, scale = SW / bw, SH = bh * scale;
  const sx = (x) => (x - bb.minX) * scale, sy = (y) => (y - bb.minY) * scale;
  return (
    <svg viewBox={`0 0 ${SW} ${SH}`} className="w-full" style={{ maxWidth: SW }}>
      <rect x={sx(g.ring.x0)} y={sy(g.ring.y0)} width={(g.ring.x1 - g.ring.x0) * scale} height={(g.ring.y1 - g.ring.y0) * scale} fill="none" stroke="#b45309" strokeWidth="1.5" strokeDasharray="5 3" />
      <rect x={sx(0)} y={sy(0)} width={g.L * scale} height={g.W * scale} fill="#f8fafc" stroke="#0f172a" strokeWidth="2" />
      {g.mode === "mesh" && <>
        {g.meshX.map((x, i) => <line key={"vx" + i} x1={sx(x)} y1={sy(0)} x2={sx(x)} y2={sy(g.W)} stroke="#0d9488" strokeWidth="1" />)}
        {g.meshY.map((y, i) => <line key={"hy" + i} x1={sx(0)} y1={sy(y)} x2={sx(g.L)} y2={sy(y)} stroke="#0d9488" strokeWidth="1" />)}
      </>}
      {g.mode === "active" && g.mast && <>
        <circle cx={sx(g.mast.x)} cy={sy(g.mast.y)} r={g.mast.Rp * scale} fill={g.coverageOk ? "rgba(16,185,129,0.10)" : "rgba(244,63,94,0.10)"} stroke={g.coverageOk ? "#10b981" : "#f43f5e"} strokeWidth="1.5" strokeDasharray="6 3" />
        <circle cx={sx(g.mast.x)} cy={sy(g.mast.y)} r="4" fill="#0f172a" />
        <text x={sx(g.mast.x) + 6} y={sy(g.mast.y) - 6} fontSize="10" fill="#0f172a" fontFamily="monospace">ESE Rp={fmt(g.mast.Rp, 1)}m</text>
      </>}
      {g.mode === "rods" && [[0, 0], [g.L, 0], [g.L, g.W], [0, g.W]].map(([x, y], i) => (
        <polygon key={i} points={`${sx(x)},${sy(y) - 5} ${sx(x) - 4},${sy(y) + 3} ${sx(x) + 4},${sy(y) + 3}`} fill="#0f172a" />
      ))}
      {g.down.map((pt, i) => <rect key={i} x={sx(pt.x) - 3} y={sy(pt.y) - 3} width="6" height="6" fill="#334155" />)}
      {g.earthRods.map((pt, i) => <circle key={i} cx={sx(pt.x)} cy={sy(pt.y)} r="4" fill="#b45309" stroke="#fff" strokeWidth="1" />)}
    </svg>
  );
}

function lpsDxf(g) {
  const ent = [];
  const LN = (lay, x1, y1, x2, y2) => ent.push(["L", lay, x1, y1, x2, y2]);
  const CR = (lay, x, y, r) => ent.push(["C", lay, x, y, r]);
  const TX = (lay, x, y, h, s) => ent.push(["T", lay, x, y, h, s]);
  const rect = (lay, x0, y0, x1, y1) => { LN(lay, x0, y0, x1, y0); LN(lay, x1, y0, x1, y1); LN(lay, x1, y1, x0, y1); LN(lay, x0, y1, x0, y0); };
  rect("ZEMA", g.ring.x0, g.ring.y0, g.ring.x1, g.ring.y1);
  rect("POKRIV", 0, 0, g.L, g.W);
  if (g.mode === "mesh") { for (const x of g.meshX) LN("MREJA", x, 0, x, g.W); for (const y of g.meshY) LN("MREJA", 0, y, g.L, y); }
  if (g.mode === "active" && g.mast) { CR("MULNIA", g.mast.x, g.mast.y, g.mast.Rp); CR("MULNIA", g.mast.x, g.mast.y, 0.2); TX("MULNIA", g.mast.x + 0.3, g.mast.y, 0.4, "ESE Rp=" + fmt(g.mast.Rp, 1) + "m"); }
  if (g.mode === "rods") for (const [x, y] of [[0, 0], [g.L, 0], [g.L, g.W], [0, g.W]]) CR("MULNIA", x, y, 0.25);
  for (const pt of g.down) rect("TOKOOTVOD", pt.x - 0.15, pt.y - 0.15, pt.x + 0.15, pt.y + 0.15);
  for (const pt of g.earthRods) CR("KOLOVE", pt.x, pt.y, 0.25);
  TX("TEKST", 0, g.W + 1.4, 0.4, `LPS ${g.lpl || ""} · ${g.mode === "mesh" ? "мрежа " + g.p.mesh + "x" + g.p.mesh + "m" : g.mode === "active" ? "активна ESE" : "пръти"} · R=${fmt(g.Rearth, 2)} Ohm`);
  let s = "0\nSECTION\n2\nENTITIES\n";
  for (const e of ent) {
    if (e[0] === "L") s += `0\nLINE\n8\n${e[1]}\n10\n${e[2]}\n20\n${e[3]}\n11\n${e[4]}\n21\n${e[5]}\n`;
    else if (e[0] === "C") s += `0\nCIRCLE\n8\n${e[1]}\n10\n${e[2]}\n20\n${e[3]}\n40\n${e[4]}\n`;
    else s += `0\nTEXT\n8\n${e[1]}\n10\n${e[2]}\n20\n${e[3]}\n40\n${e[4]}\n1\n${dxfEsc(e[5])}\n`;
  }
  return s + "0\nENDSEC\n0\nEOF\n";
}

/* ─── D2: Ситуационна схема DXF ─────────────────────────────────────────
 * Автоматично генерира DXF с:
 *   • Контур на сградата (от earth.roofL/roofW) — слой SGRADA
 *   • Заземителен контур + колове (от lpsDxf данни) — слой ZEMA / KOLOVE
 *   • Мълниезащита (токоотводи, мачта/мрежа/ESE) — слой MULNIA / TOKOOTVOD
 *   • Кабелни трасета с означения — слой KABELI
 *   • Легенда и щемпел (dxfTitleBlock) — скала 1:250
 * ───────────────────────────────────────────────────────────────────────*/
function situacionnaDxf(earth, lpsData, tree, scSource, meta) {
  const ent = [];
  const LN = (lay, x1, y1, x2, y2) => ent.push(["L", lay, x1, y1, x2, y2]);
  const CR = (lay, x, y, r) => ent.push(["C", lay, x, y, r]);
  const TX = (lay, x, y, h, s, anchor) => ent.push(["T", lay, x, y, h, s, anchor || 0]);
  const rect = (lay, x0, y0, w, h2) => {
    LN(lay, x0, y0, x0+w, y0); LN(lay, x0+w, y0, x0+w, y0+h2);
    LN(lay, x0+w, y0+h2, x0, y0+h2); LN(lay, x0, y0+h2, x0, y0);
  };

  const L = Math.max(5, earth.roofL || 20);
  const W = Math.max(5, earth.roofW || 12);

  // Имот — приблизително 2× сградата с отстояние
  const margin = Math.max(L, W) * 0.4;
  rect("IMOT", -margin, -margin, L + 2*margin, W + 2*margin);
  TX("TEKST", L/2, -margin + 0.5, 0.4, "ПИ — " + (meta.mesto || ""), 4);

  // Сграда
  rect("SGRADA", 0, 0, L, W);
  TX("TEKST", L/2, W/2, 0.5, meta.obekt || "Сграда", 4);

  // Заземителен контур (пояс около сградата, 1 m навън)
  const zo = 1.0;
  rect("ZEMA", -zo, -zo, L + 2*zo, W + 2*zo);
  TX("TEKST", -zo, -zo - 0.8, 0.35, "Заземителен контур ∅10 mm St/Zn, d=0.7 m", 0);

  // Заземителни колове
  const rods = lpsData ? lpsData.earthRods : [];
  for (const pt of rods) {
    CR("KOLOVE", pt.x, pt.y, 0.3);
    LN("KOLOVE", pt.x - 0.3, pt.y, pt.x + 0.3, pt.y);
    LN("KOLOVE", pt.x, pt.y - 0.3, pt.x, pt.y + 0.3);
  }

  // Токоотводи
  const downs = lpsData ? lpsData.down : [];
  for (const pt of downs) {
    LN("TOKOOTVOD", pt.x, -zo, pt.x, pt.y >= 0 ? W : 0);
    CR("TOKOOTVOD", pt.x, pt.y >= W/2 ? W + zo : -zo, 0.2);
    TX("TEKST", pt.x + 0.3, (pt.y >= W/2 ? W : -zo) + 0.4, 0.3, "TD", 0);
  }

  // Мълниезащита
  if (earth.lpsMode === "mesh" && lpsData) {
    for (const x of (lpsData.meshX || [])) LN("MULNIA", x, 0, x, W);
    for (const y of (lpsData.meshY || [])) LN("MULNIA", 0, y, L, y);
    TX("TEKST", L + 0.5, W - 1, 0.35, "Мрежа " + (lpsData.p?.mesh||5) + "×" + (lpsData.p?.mesh||5) + " m, AlMgSi Ø8", 0);
  } else if (earth.lpsMode === "active" && lpsData && lpsData.mast) {
    const mx = lpsData.mast.x, my = lpsData.mast.y, Rp = lpsData.mast.Rp;
    LN("MULNIA", mx - 0.3, my, mx + 0.3, my);
    LN("MULNIA", mx, my - 0.3, mx, my + 0.3);
    // Защитна зона (опростено - окръжност на нивото на покрива)
    CR("MULNIA", mx, my, Rp);
    TX("TEKST", mx + 0.5, my + 0.5, 0.35, "ESE Rp=" + (Rp||0).toFixed(1) + "m, ΔT=" + earth.eseDT + "µs", 0);
  }

  // Кабелни трасета (от IK дърво ако е налично)
  if (tree && scSource) {
    try {
      const ikData = computeIkTree(tree, scSource);
      // Нарисувай кабелни линии като хоризонтални/вертикални отсечки около сградата
      const cables = ikData.nodes.filter(n => n.isFeeder && n.L > 0);
      let cy = W + margin * 0.3;
      for (const cab of cables.slice(0, 6)) {
        const cabL = Math.min(cab.L || 20, L + 2*margin - 2);
        LN("KABELI", 0, cy, cabL, cy);
        TX("TEKST", cabL + 0.3, cy + 0.1, 0.3, cab.name.slice(0,20) + " " + (cab.section||"") + " L=" + (cab.L||"?") + "m", 0);
        cy -= 1.5;
      }
    } catch(e) { /* игнорирай */ }
  }

  // Компас
  const cx2 = L + margin * 0.6, cy2 = W * 0.85;
  LN("TEKST", cx2, cy2 - 1, cx2, cy2 + 1);
  LN("TEKST", cx2 - 1, cy2, cx2 + 1, cy2);
  TX("TEKST", cx2 - 0.2, cy2 + 1.2, 0.5, "С", 4);

  // Легенда
  const lx = L + margin * 0.3, ly = W * 0.5;
  TX("TEKST", lx, ly + 3.5, 0.4, "ЛЕГЕНДА:", 0);
  TX("TEKST", lx, ly + 2.8, 0.33, "──── Контур на имота", 0);
  TX("TEKST", lx, ly + 2.3, 0.33, "──── Сграда", 0);
  TX("TEKST", lx, ly + 1.8, 0.33, "──── Заземителен контур", 0);
  TX("TEKST", lx, ly + 1.3, 0.33, "⊕ Заземителен кол", 0);
  TX("TEKST", lx, ly + 0.8, 0.33, "── Токоотвод", 0);
  TX("TEKST", lx, ly + 0.3, 0.33, "── Кабелни трасета", 0);
  TX("TEKST", lx, ly - 0.3, 0.33, "Мащаб 1:250", 0);

  // Генерирай DXF
  let s = "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n";
  s += "0\nSECTION\n2\nENTITIES\n";
  for (const e of ent) {
    if (e[0] === "L") s += `0\nLINE\n8\n${e[1]}\n10\n${e[2]}\n20\n${e[3]}\n11\n${e[4]}\n21\n${e[5]}\n`;
    else if (e[0] === "C") s += `0\nCIRCLE\n8\n${e[1]}\n10\n${e[2]}\n20\n${e[3]}\n40\n${e[4]}\n`;
    else s += `0\nTEXT\n8\n${e[1]}\n10\n${e[2]}\n20\n${e[3]}\n40\n${e[4]}\n72\n${e[6]||0}\n1\n${dxfEsc(e[5])}\n`;
  }
  // Щемпел
  s += dxfTitleBlock(L + 2*margin, W + 2*margin, meta, "Ситуационна схема — заземителна инсталация и мълниезащитна уредба");
  return s + "0\nENDSEC\n0\nEOF\n";
}

function EarthModule({ ctx }) {
  const EARTH_DEFAULTS = {
    rho: 100, target: 10,
    rodLen: 3, rodDia: 20, rodCount: 4, eta: 0.75,
    stripLen: 0, stripW: 30, stripDepth: 0.7,
    lpl: "III", rodHeight: 5,
    roofL: 20, roofW: 12, roofH: 10, lpsMode: "mesh", mastH: 5, eseDT: 30, mastX: 10, mastY: 6,
    sepKm: 1, sepL: 0,
  };
  const inp = { ...EARTH_DEFAULTS, ...(ctx?.bus?.earth || {}) };
  const set = (k, v) => ctx?.setBus?.((prev) => ({ ...prev, earth: { ...EARTH_DEFAULTS, ...(prev.earth || {}), [k]: v } }));
  const r = useMemo(() => calcEarth(inp), [inp]);
  const g = useMemo(() => computeLPS(inp), [inp]);
  const lpsRisk = useMemo(() => {
    // EN 62305-2: Оценка на риска R1 (загуба на човешки живот)
    const L2 = Math.max(1, inp.roofL || 20);
    const W2 = Math.max(1, inp.roofW || 10);
    const H2 = Math.max(1, inp.roofH || inp.bh || 6);
    const Td = inp.stormDays || 30;
    // Гъстота на мълниеударите Ng (уд/km²/год)
    const Ng = 0.04 * Math.pow(Td, 1.25);
    // Еквивалентна засегната площ Ae (m²)
    const Ae = (L2 * W2) + 6 * H2 * (L2 + W2) + 9 * Math.PI * H2 * H2;
    // Очаквани удари N (уд/год)
    const Cd = 1.0; // коеф. местоположение (0.25=обкр.сгради, 0.5=единична, 2=изолирана)
    const N = Ng * Ae * Cd * 1e-6;
    // Приемлива честота Nt
    const Nt = 0.01; // R1 ≤ 10⁻⁵ загуба живот → Nt зависи от Kt и Lf
    // Необходима ефективност
    const E2 = N > Nt ? 1 - Nt / N : 0;
    const cls = E2 >= 0.98 ? "I" : E2 >= 0.95 ? "II" : E2 >= 0.90 ? "III" : E2 > 0 ? "IV" : null;
    // Рискови компоненти (опростени)
    const R1 = Ng * Ae * 1e-6 * 1e-4; // R1 = риск от директен удар при незащитена сграда
    const Rs = 1e-5;                    // допустим риск загуба живот
    return { Ng: Ng.toFixed(3), Ae: Math.round(Ae), N: N.toFixed(4), Nt, needed: N > Nt, E2, cls, R1: R1.toFixed(6), Rs };
  }, [inp.roofL, inp.roofW, inp.roofH, inp.bh, inp.stormDays]);
  const exportLps = () => downloadFile("mulniezashtita.dxf", lpsDxf(g), "application/dxf");

  return (
    <div className="space-y-6">
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-800">Заземител</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Специф. съпротивление ρ" hint="Ω·m (почва)"><input type="number" className={inputCls} value={inp.rho} onChange={(e) => set("rho", +e.target.value)} /></Field>
          <Field label="Целева стойност" hint="Ω"><input type="number" className={inputCls} value={inp.target} onChange={(e) => set("target", +e.target.value)} /></Field>
        </div>
        <div className="text-[11px] uppercase tracking-wide text-slate-400 pt-1">Вертикални прътове</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Дължина" hint="m"><input type="number" step="0.1" className={inputCls} value={inp.rodLen} onChange={(e) => set("rodLen", +e.target.value)} /></Field>
          <Field label="Диаметър" hint="mm"><input type="number" className={inputCls} value={inp.rodDia} onChange={(e) => set("rodDia", +e.target.value)} /></Field>
          <Field label="Брой" hint="прътове"><input type="number" min="1" className={inputCls} value={inp.rodCount} onChange={(e) => set("rodCount", +e.target.value)} /></Field>
          <Field label="Коеф. използване η"><input type="number" step="0.05" min="0.1" max="1" className={inputCls} value={inp.eta} onChange={(e) => set("eta", +e.target.value)} /></Field>
        </div>
        <div className="text-[11px] uppercase tracking-wide text-slate-400 pt-1">Хоризонтална лента (0 = без)</div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Дължина" hint="m"><input type="number" className={inputCls} value={inp.stripLen} onChange={(e) => set("stripLen", +e.target.value)} /></Field>
          <Field label="Широчина" hint="mm"><input type="number" className={inputCls} value={inp.stripW} onChange={(e) => set("stripW", +e.target.value)} /></Field>
          <Field label="Дълбочина" hint="m"><input type="number" step="0.1" className={inputCls} value={inp.stripDepth} onChange={(e) => set("stripDepth", +e.target.value)} /></Field>
        </div>

        <h3 className="text-sm font-semibold text-slate-800 pt-2">Мълниезащита</h3>
        <div className="mt-1 mb-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-700">
          <span className="font-semibold">Оценка на риска (EN 62305-2, опростена):</span>{" "}
          <label className="ml-1">гръмотевични дни/год <input type="number" className="w-14 rounded border border-slate-300 px-1 py-0.5 text-[12px]" value={inp.stormDays ?? 30} onChange={(e) => set("stormDays", +e.target.value)} /></label>
          {" "}→ Ng {fmt(+lpsRisk.Ng, 3)}/km²·год · Ae {lpsRisk.Ae} m² · N {(+lpsRisk.N).toExponential(2)}/год —{" "}
          {lpsRisk.needed
            ? <span className="font-semibold text-amber-700">изисква се мълниезащита, препоръчан клас {lpsRisk.cls} (E={fmt(lpsRisk.E2, 3)})</span>
            : <span className="font-semibold text-emerald-700">под допустимия риск — мълниезащита по преценка</span>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ниво LPL"><select className={inputCls} value={inp.lpl} onChange={(e) => set("lpl", e.target.value)}><option value="I">I</option><option value="II">II</option><option value="III">III</option><option value="IV">IV</option></select></Field>
          <Field label="Височина мълниеприемник" hint="m"><input type="number" step="0.5" className={inputCls} value={inp.rodHeight} onChange={(e) => set("rodHeight", +e.target.value)} /></Field>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-4">Резултат</h3>
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-900 p-5 text-center">
            <div className="text-[11px] uppercase tracking-widest text-teal-300/80">Съпротивление на заземлението</div>
            <div className="font-mono text-4xl font-semibold text-white mt-1">{r.Rtotal !== null ? fmt(r.Rtotal, 2) : "—"} <span className="text-lg text-slate-400">Ω</span></div>
            <div className="text-xs text-slate-400 mt-1">цел ≤ {inp.target} Ω</div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Readout label="Единичен прът" value={r.Rrod !== null ? fmt(r.Rrod, 2) : "—"} unit="Ω" />
            <Readout label="Група прътове" value={r.Rgroup !== null ? fmt(r.Rgroup, 2) : "—"} unit="Ω" />
            <Readout label="Лента" value={r.Rstrip !== null ? fmt(r.Rstrip, 2) : "—"} unit="Ω" />
            <Readout label="Общо (паралелно)" value={r.Rtotal !== null ? fmt(r.Rtotal, 2) : "—"} unit="Ω" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge ok={r.okEarth}>R ≤ {inp.target} Ω</Badge>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="text-sm font-semibold text-slate-800 mb-2">Метод на въртящата се сфера (LPL {inp.lpl})</div>
            <div className="grid grid-cols-3 gap-3">
              <Readout label="Радиус сфера r" value={r.r} unit="m" />
              <Readout label="Защитен радиус" value={fmt(r.Rp, 1)} unit="m" />
              <Readout label="Мин. ток защита" value={r.Ipk} unit="kA" />
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed mt-3">Един мълниеприемник с h = {inp.rodHeight} m защитава кръг с радиус ≈ {fmt(r.Rp, 1)} m на нивото на земята. За по-голяма площ се разполагат няколко приемника/мрежа. Формулите за R са опростени; при слоеста почва и реален терен се ползва точен модел и се верифицира с измерване.</p>
          </div>
        </div>
      </section>
    </div>

    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Разположение и чертеж на мълниезащитата</h3>
          <p className="text-[11px] text-slate-400">план по зададени размери на покрива · заземителен контур · износ в DXF</p>
        </div>
        <button onClick={exportLps} className="rounded-md bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700">Свали DXF</button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 mb-4">
        <Field label="Дължина покрив" hint="m"><input type="number" className={inputCls} value={inp.roofL} onChange={(e) => set("roofL", +e.target.value)} /></Field>
        <Field label="Широчина покрив" hint="m"><input type="number" className={inputCls} value={inp.roofW} onChange={(e) => set("roofW", +e.target.value)} /></Field>
        <Field label="Тип защита">
          <select className={inputCls} value={inp.lpsMode} onChange={(e) => set("lpsMode", e.target.value)}>
            <option value="mesh">Конвенционална — мрежа</option>
            <option value="rods">Конвенционална — пръти</option>
            <option value="active">Активна (ESE)</option>
          </select>
        </Field>
        <Field label="Ниво LPL">
          <select className={inputCls} value={inp.lpl} onChange={(e) => set("lpl", e.target.value)}><option value="I">I</option><option value="II">II</option><option value="III">III</option><option value="IV">IV</option></select>
        </Field>
      </div>

      {inp.lpsMode === "active" && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <Field label="Височина мачта h" hint="m"><input type="number" step="0.5" className={inputCls} value={inp.mastH} onChange={(e) => set("mastH", +e.target.value)} /></Field>
          <Field label="Изпреварване ΔT" hint="µs"><select className={inputCls} value={inp.eseDT} onChange={(e) => set("eseDT", +e.target.value)}><option value={25}>25</option><option value={30}>30</option><option value={45}>45</option><option value={60}>60</option></select></Field>
          <Field label="Позиция X" hint="m"><input type="number" className={inputCls} value={inp.mastX} onChange={(e) => set("mastX", +e.target.value)} /></Field>
          <Field label="Позиция Y" hint="m"><input type="number" className={inputCls} value={inp.mastY} onChange={(e) => set("mastY", +e.target.value)} /></Field>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 overflow-x-auto">
        <LpsPlan g={g} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
        {inp.lpsMode === "mesh" && <span className="rounded bg-slate-100 px-2 py-1 font-mono text-slate-600">мрежа {g.p.mesh}×{g.p.mesh} m</span>}
        {inp.lpsMode === "active" && <span className={`rounded px-2 py-1 font-mono ${g.coverageOk ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>Rp {fmt(g.mast.Rp, 1)} m · {g.coverageOk ? "покрива обекта ✓" : "НЕ покрива — вдигни мачтата"}</span>}
        <span className="rounded bg-slate-100 px-2 py-1 font-mono text-slate-600">{g.nDown} токоотвода</span>
        <span className="rounded bg-slate-100 px-2 py-1 font-mono text-slate-600">пръстен {fmt(g.Lr, 0)} m</span>
        <span className={`rounded px-2 py-1 font-mono ${g.okEarth ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>R контур {fmt(g.Rearth, 2)} Ω {g.okEarth ? "≤" : ">"} {inp.target} Ω</span>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 p-4">
        <div className="text-sm font-semibold text-slate-800 mb-1">Разстояние за отделяне (separation distance)</div>
        <p className="text-[11px] text-slate-400 mb-3">s = k<sub>i</sub> · (k<sub>c</sub> / k<sub>m</sub>) · l — минимално разстояние между мълниезащитата и металните инсталации, за да няма опасен прескок (БДС EN 62305-3).</p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Материал (k_m)"><select className={inputCls} value={inp.sepKm} onChange={(e) => set("sepKm", +e.target.value)}><option value={1}>Въздух (1,0)</option><option value={0.5}>Бетон/тухла (0,5)</option></select></Field>
          <Field label="Дължина l" hint="m (0 = височина)"><input type="number" className={inputCls} value={inp.sepL} onChange={(e) => set("sepL", +e.target.value)} /></Field>
          <div className="lg:col-span-2 flex items-end">
            <div className="w-full rounded-lg bg-slate-900 px-4 py-3 flex items-center justify-between">
              <span className="text-xs text-slate-400">Изисквано s</span>
              <span className="font-mono text-2xl font-semibold text-white">{fmt(g.sSep, 2)} <span className="text-sm text-slate-400">m</span></span>
            </div>
          </div>
        </div>
        <div className="mt-2 text-[11px] text-slate-500 font-mono">k_i={g.ki} · k_c={g.kc} · k_m={g.km} · l={fmt(g.lsep, 1)} m</div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
        <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: "#b45309" }} /> заземителен пръстен</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5" style={{ background: "#b45309", borderRadius: "50%" }} /> заземителен кол</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5" style={{ background: "#334155" }} /> токоотвод</span>
        {inp.lpsMode === "mesh" && <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2" style={{ borderColor: "#0d9488" }} /> мълниеприемна мрежа</span>}
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed mt-3">Мрежата, стъпката на токоотводите и радиусът на сферата са по нивото LPL (БДС EN 62305). Активната защита (ESE) следва NF C 17-102 (допустима по Наредба № 8): Rp зависи от височината на мачтата и изпреварването ΔT. Заземителният контур е тип В (околовръстен + колове); стойността е ориентировъчна и се потвърждава с измерване. DXF-ът е в метри (1:1), със слоеве POKRIV, MREJA, MULNIA, TOKOOTVOD, ZEMA, KOLOVE.</p>
    </section>

    {/* ГУШ / ДУШ — уравняване на потенциалите */}
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h3 className="text-sm font-semibold text-slate-800 mb-3">Уравняване на потенциалите — ГУШ / ДУШ (IEC 60364-5-54 §544)</h3>
      {(() => {
        // Най-голямото PE сечение от дървото
        const tree2 = ctx?.bus?.tree;
        let maxPE = 16;
        if (tree2) {
          const walk = (n) => {
            for (const ch of n.children || []) {
              const secN = parseSecNum(ch.section || "");
              if (secN) { const pe = secN <= 16 ? secN : secN <= 35 ? 16 : secN / 2; maxPE = Math.max(maxPE, pe); }
              if (ch.type === "panel") walk(ch);
            }
          };
          walk(tree2);
        }
        const eq = calcEquipotential(maxPE);
        return (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                ["ГУШ проводник", eq.gush + " mm² Cu"],
                ["ДУШ (защитен)", eq.dush_protected + " mm² Cu"],
                ["ДУШ (незащитен)", eq.dush_unprotected + " mm² Cu"],
                ["Баня — локално", eq.bathBond + " mm² Cu"],
              ].map(([l, v]) => (
                <div key={l} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <div className="text-[10px] text-slate-400 uppercase tracking-wide">{l}</div>
                  <div className="text-sm font-semibold font-mono text-slate-800 mt-0.5">{v}</div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-3">{eq.note} Макс. PE в инсталацията: {maxPE} mm² → ГУШ ≥ ½ от него, мин 6, макс 25 mm².</p>
          </>
        );
      })()}
    </section>
    </div>
  );
}

/* ------------------- Модул: Осветеност ----------------------------- */

// Препоръчителна осветеност по вид помещение (lx), ориентировъчно по EN 12464-1
// Поддържана осветеност Ēm по БДС EN 12464-1 (работни места) и жилищни по Наредба №1/2010
const ROOM_GROUPS = {
  "Зони за движение": {
    "Коридори и пътеки за движение": 100, "Стълбища, ескалатори": 150, "Товарни рампи": 150,
    "Фоайета, входни зони": 200, "Асансьорни площадки": 200,
  },
  "Офиси": {
    "Офис — писане, четене, обработка на данни": 500, "Техническо чертане": 750, "CAD работни места": 500,
    "Заседателни и конферентни зали": 500, "Рецепция, гише": 300, "Архиви": 200, "Копирни зони": 300,
  },
  "Жилищни (Наредба №1)": {
    "Дневна / спалня": 150, "Кухня (работни плотове)": 300, "Баня / санитарен възел": 200,
    "Коридор жилищен": 100, "Мазе, таван, гараж": 75,
  },
  "Търговия и услуги": {
    "Търговска зала": 300, "Зона на касите": 500, "Опаковъчни маси": 500, "Витрини (акцент)": 750,
    "Фризьорски салон": 500,
  },
  "Образование": {
    "Класни стаи, учебни зали": 300, "Класни стаи за вечерно обучение": 500, "Черна/бяла дъска": 500,
    "Лаборатории и кабинети": 500, "Зали за изкуство (худ. училища)": 750, "Работилници (обучение)": 500,
    "Библиотека — читалня": 500, "Библиотека — рафтове": 200, "Физкултурен салон": 300, "Учителска стая": 300,
  },
  "Здравеопазване": {
    "Чакални": 200, "Болнична стая — общо": 100, "Болнична стая — четене": 300,
    "Кабинет за прегледи": 500, "Прегледи и лечение (локално)": 1000, "Лаборатории (мед.)": 500,
    "Аптека — приготвяне": 500, "Дентален кабинет (общо)": 500,
  },
  "Промишленост": {
    "Груба работа (едри детайли)": 200, "Средна точност (машинна обработка)": 300,
    "Фина работа (монтаж, шлосерство)": 500, "Много фина работа (инструментална)": 750,
    "Прецизна работа (микромеханика)": 1000, "Контрол на качеството, инспекция": 1000,
    "Заваръчни постове": 300, "Бояджийни камери": 750, "Електротабла и КИП монтаж": 500,
    "Хранително-вкусова пром. (общо)": 300, "Пекарни (приготвяне)": 300,
  },
  "Складове и логистика": {
    "Склад без постоянна работа": 100, "Склад с четене на етикети": 200, "Стелажни коридори": 150,
    "Експедиция и приемане": 300, "Хладилни складове": 200,
  },
  "Технически помещения": {
    "Ел. табла, КРУ, командни зали": 200, "Машинни зали, помпени": 200, "Котелни": 100,
    "Сървърни помещения": 300, "Работилница по поддръжка": 300,
  },
  "Гаражи и паркинги": {
    "Паркоместа (закрит паркинг)": 75, "Рампи вход/изход (ден)": 300, "Рампи вход/изход (нощ)": 75,
    "Пътни ленти в паркинг": 75,
  },
  "Обществено хранене и хотели": {
    "Ресторант, зала (по дизайн)": 200, "Кухня професионална": 500, "Хотелска рецепция": 300,
    "Хотелска стая (общо)": 150, "Самообслужване (бюфет)": 300,
  },
  "Санитарни и общи": {
    "Тоалетни, умивални": 200, "Съблекални, душове": 200, "Стая за почивка": 100, "Стая за първа помощ": 500,
  },
};
const ROOM_LUX = Object.assign({}, ...Object.values(ROOM_GROUPS));

// Геометрия на полигонни помещения
function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; }
function polyPerim(pts) { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += Math.hypot(q.x - p.x, q.y - p.y); } return s; }
function pointInPoly(x, y, pts) { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y; if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) ins = !ins; } return ins; }

// Таблица на коеф. на използване UF: редове по индекс k, колони по отражения (таван/стени/под)
const UF_K = [0.6, 0.8, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0];
const UF_TABLE = {
  "705020": [0.36, 0.43, 0.49, 0.55, 0.60, 0.66, 0.70, 0.73, 0.77, 0.79],
  "703010": [0.32, 0.39, 0.45, 0.51, 0.56, 0.62, 0.66, 0.69, 0.73, 0.75],
  "503010": [0.30, 0.36, 0.42, 0.47, 0.52, 0.58, 0.62, 0.65, 0.69, 0.71],
  "303010": [0.28, 0.34, 0.39, 0.44, 0.49, 0.55, 0.59, 0.62, 0.66, 0.68],
};
function ufLookup(k, rC, rW, dist) {
  const key = rC >= 60 ? (rW >= 40 ? "705020" : "703010") : rC >= 40 ? "503010" : "303010";
  const T = UF_TABLE[key];
  const kk = Math.max(UF_K[0], Math.min(UF_K[UF_K.length - 1], k));
  let i = 0; while (i < UF_K.length - 2 && UF_K[i + 1] < kk) i++;
  const t = (kk - UF_K[i]) / (UF_K[i + 1] - UF_K[i]);
  let uf = T[i] + (T[i + 1] - T[i]) * t;
  if (dist === "narrow") uf *= 0.97; if (dist === "wide") uf *= 1.03; // корекция по оптиката
  return Math.max(0.2, Math.min(0.85, uf));
}
// Коеф. на поддържане MF = LLMF·LSF·LMF·RSMF (LED, групово необслужвани → LSF=1)
const LMF_T = { "чиста": [0.95, 0.92, 0.89], "нормална": [0.91, 0.87, 0.83], "замърсена": [0.85, 0.79, 0.74] };
const RSMF_T = { "чиста": 0.96, "нормална": 0.94, "замърсена": 0.92 };
function calcMF(env, cleanY) {
  const e = LMF_T[env] ? env : "нормална";
  const y = Math.min(3, Math.max(1, cleanY || 2));
  const LLMF = 0.90, LSF = 1.0, LMF = LMF_T[e][y - 1], RSMF = RSMF_T[e];
  return { MF: +(LLMF * LSF * LMF * RSMF).toFixed(3), LLMF, LSF, LMF, RSMF };
}

// ─── UGR — унифициран показател за заслепяване (CIE 117, опростен табличен) ──
// За стандартни условия: зависи от типа оптика, индекса на помещението и отраженията
function calcUGR(distType, roomIndex, reflectPct) {
  // Базов UGR по тип оптика (типови стойности от UGR таблици на производители)
  const base = { narrow: 16, medium: 19, wide: 22, asymmetric: 20, diffuse: 24 }[distType] ?? 21;
  // Корекция по индекс на помещението: по-голямо помещение → повече тела в зрителното поле
  const kRoom = roomIndex < 1 ? -1.5 : roomIndex < 2 ? 0 : roomIndex < 4 ? +1 : +2;
  // Корекция по отражения: тъмни повърхности → по-висок контраст → по-високо UGR
  const kRefl = reflectPct >= 70 ? -1 : reflectPct >= 50 ? 0 : +1.5;
  const ugr = Math.round((base + kRoom + kRefl) * 10) / 10;
  return { ugr, ok19: ugr <= 19, ok22: ugr <= 22, ok25: ugr <= 25 };
}

function calcLux(inp) {
  const isPoly = inp.shape === "poly" && Array.isArray(inp.poly) && inp.poly.length >= 3;
  const area = isPoly ? polyArea(inp.poly) : inp.length * inp.width;
  if (area <= 0) return { error: "Задай валидни размери на помещението." };
  const hm = Math.max(0.1, inp.mountH - inp.workH);
  const semi = isPoly ? polyPerim(inp.poly) / 2 : (inp.length + inp.width);
  const k = area / (hm * semi);
  // отражения поотделно (наследено едно число → разбивка)
  const rC = inp.rC ?? (inp.reflect >= 60 ? 70 : inp.reflect >= 40 ? 50 : 30);
  const rW = inp.rW ?? (inp.reflect >= 50 ? 50 : 30);
  const rF = inp.rF ?? 20;
  const UF = ufLookup(k, rC, rW, inp.dist || "medium");
  // MF: изчислен от среда/интервал; ръчна стойност има предимство ако е зададена
  const mfCalc = calcMF(inp.env, inp.cleanY);
  const MF = inp.mfManual && inp.mf > 0 ? inp.mf : mfCalc.MF;
  const target = inp.target > 0 ? inp.target : (ROOM_LUX[inp.room] || 300);
  const totalFlux = (target * area) / (UF * MF);
  const perFix = inp.lumPerFix > 0 ? inp.lumPerFix : 1;
  const nFix = Math.ceil(totalFlux / perFix);
  const achieved = (nFix * perFix * UF * MF) / area;
  const totalP = nFix * inp.wattPerFix;
  const density = totalP / area;
  const wPer100lx = achieved > 0 ? density / (achieved / 100) : 0; // W/m² на 100 lx (енергиен показател)
  const hoursY = inp.hoursY || 2500;
  const LENI = (totalP / 1000) * hoursY / area; // kWh/m² годишно (EN 15193, опростено без датчици)
  return { area, k, UF, MF, mfParts: mfCalc, rC, rW, rF, target, totalFlux, nFix, achieved, totalP, density, wPer100lx, LENI, hoursY, hm, isPoly };
}

// Разпределение на интензитета: I(θ)=I0·cos^n(θ); n по тип на тялото
const DIST_N = { wide: 1, medium: 3, narrow: 8 };

// Фотометрия по точков метод + мрежа за изолюкси
function computeIsolux(inp, grid, r, addReflected, fixture) {
  const { mountH, workH } = inp;
  // полигон: нормализирай към (0,0), работи в обхващащия правоъгълник
  let poly = null, length = inp.length, width = inp.width;
  if (inp.shape === "poly" && Array.isArray(inp.poly) && inp.poly.length >= 3) {
    const xs = inp.poly.map((p) => p.x), ys = inp.poly.map((p) => p.y);
    const ox = Math.min(...xs), oy = Math.min(...ys);
    poly = inp.poly.map((p) => ({ x: p.x - ox, y: p.y - oy }));
    length = Math.max(...xs) - ox; width = Math.max(...ys) - oy;
    if (length <= 0 || width <= 0) return { error: "невалиден контур" };
  }
  const h = Math.max(0.1, mountH - workH);
  const phi = (inp.lumPerFix || 0) * (inp.mf > 0 ? inp.mf : 0.8);
  let intensity, I0, n = DIST_N[inp.dist] || 3;
  if (fixture && fixture.mode === "curve" && fixture.curve && fixture.curve.length >= 2) {
    const cd = fixture.curve, step = 90 / (cd.length - 1), sc = phi / 1000;
    intensity = (th) => { const deg = Math.min(90, Math.max(0, th * 180 / Math.PI)); const x = deg / step; const i = Math.floor(x), f = x - i; const a = +cd[i] || 0, b = +cd[Math.min(cd.length - 1, i + 1)] || a; return (a + f * (b - a)) * sc; };
    I0 = (+cd[0] || 0) * sc;
  } else {
    I0 = (phi * (n + 1)) / (2 * Math.PI);
    intensity = (th) => I0 * Math.pow(Math.cos(th), n);
  }
  // позиции на телата
  const { cols, rowsN } = grid;
  const fx = [];
  if (inp.manual && Array.isArray(inp.manualFx) && inp.manualFx.length) { for (const p of inp.manualFx) fx.push([p[0], p[1]]); }
  else if (poly) {
    // адаптивна мрежа: сгъстявай, докато вътре в контура се съберат нужните тела
    let cells = grid.n;
    for (let iter = 0; iter < 10 && fx.length < grid.n; iter++) {
      fx.length = 0;
      const s = Math.sqrt((length * width) / cells);
      const nc = Math.max(1, Math.round(length / s)), nr = Math.max(1, Math.round(width / s));
      for (let j = 0; j < nr && fx.length < grid.n; j++) for (let i = 0; i < nc && fx.length < grid.n; i++) {
        const x = ((i + 0.5) * length) / nc, y = ((j + 0.5) * width) / nr;
        if (pointInPoly(x, y, poly)) fx.push([x, y]);
      }
      cells = Math.ceil(cells * 1.35) + 1;
    }
  } else {
    const dxF = length / cols, dyF = width / rowsN;
    let idx = 0;
    for (let j = 0; j < rowsN; j++) for (let i = 0; i < cols; i++) { if (idx >= grid.n) break; fx.push([(i + 0.5) * dxF, (j + 0.5) * dyF]); idx++; }
  }
  // мрежа от възли
  const Nx = Math.min(72, Math.max(24, Math.round(length * 9)));
  const Ny = Math.max(16, Math.round(Nx * width / length));
  const dx = length / (Nx - 1), dy = width / (Ny - 1);
  const E = new Float64Array(Nx * Ny);
  const mask = new Uint8Array(Nx * Ny);
  let sum = 0, emin = Infinity, emax = 0, nIn = 0;
  const Edir = new Float64Array(Nx * Ny);
  for (let j = 0; j < Ny; j++) for (let i = 0; i < Nx; i++) {
    const px = i * dx, py = j * dy;
    mask[j * Nx + i] = !poly || pointInPoly(px, py, poly) ? 1 : 0;
    let e = 0;
    for (const [ax, ay] of fx) {
      const rho2 = (px - ax) * (px - ax) + (py - ay) * (py - ay);
      const d = Math.sqrt(h * h + rho2);
      const cos = h / d;
      e += intensity(Math.acos(cos)) * cos / (d * d);
    }
    Edir[j * Nx + i] = e;
  }
  // средна директна за калибриране на отразената компонента (само вътре в контура)
  let sd = 0, nd = 0; for (let k = 0; k < Edir.length; k++) if (mask[k]) { sd += Edir[k]; nd++; }
  const avgDir = nd ? sd / nd : 0;
  const offset = addReflected ? Math.max(0, (r.achieved || 0) - avgDir) : 0;
  for (let k = 0; k < E.length; k++) {
    if (!mask[k]) { E[k] = 0; continue; }
    const v = Edir[k] + offset; E[k] = v; sum += v; nIn++; if (v < emin) emin = v; if (v > emax) emax = v;
  }
  const eavg = nIn ? sum / nIn : 0;
  const U0 = eavg > 0 ? emin / eavg : 0;
  // нива на изолюксите
  const target = inp.target || r.target || 300;
  const cand = [0.5, 0.75, 1.0, 1.25, 1.5].map((f) => Math.round(f * target));
  const levels = [...new Set(cand)].filter((L) => L > emin && L < emax);
  const contours = levels.map((L) => ({ level: L, segs: contourSegments(E, Nx, Ny, L, dx, dy) }));
  return { Nx, Ny, dx, dy, E, emin, emax, eavg, U0, I0, n, fx, contours, levels, poly, bboxL: length, bboxW: width, fixtureName: fixture ? fixture.name : null };
}

function contourSegments(E, Nx, Ny, level, dx, dy) {
  const segs = [];
  const at = (i, j) => E[j * Nx + i];
  for (let j = 0; j < Ny - 1; j++) for (let i = 0; i < Nx - 1; i++) {
    const tl = at(i, j), tr = at(i + 1, j), br = at(i + 1, j + 1), bl = at(i, j + 1);
    const x = i * dx, y = j * dy;
    const P = { tl: [x, y], tr: [x + dx, y], br: [x + dx, y + dy], bl: [x, y + dy] };
    const ip = (va, vb, pa, pb) => { const t = (level - va) / (vb - va); return [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1])]; };
    const eTop = () => ip(tl, tr, P.tl, P.tr), eRight = () => ip(tr, br, P.tr, P.br), eBottom = () => ip(bl, br, P.bl, P.br), eLeft = () => ip(tl, bl, P.tl, P.bl);
    let c = 0; if (tl > level) c |= 8; if (tr > level) c |= 4; if (br > level) c |= 2; if (bl > level) c |= 1;
    const cases = { 1: [eLeft, eBottom], 2: [eBottom, eRight], 3: [eLeft, eRight], 4: [eTop, eRight], 5: [eTop, eLeft, eBottom, eRight], 6: [eTop, eBottom], 7: [eTop, eLeft], 8: [eTop, eLeft], 9: [eTop, eBottom], 10: [eTop, eRight, eBottom, eLeft], 11: [eTop, eRight], 12: [eLeft, eRight], 13: [eBottom, eRight], 14: [eLeft, eBottom] };
    const cc = cases[c];
    if (cc) for (let k = 0; k < cc.length; k += 2) segs.push([cc[k](), cc[k + 1]()]);
  }
  return segs;
}

function luxColor(t) {
  const stops = [[15, 23, 42], [14, 116, 144], [16, 185, 129], [234, 179, 8], [254, 252, 232]];
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = stops[i], b = stops[Math.min(stops.length - 1, i + 1)];
  return `rgb(${Math.round(a[0] + f * (b[0] - a[0]))},${Math.round(a[1] + f * (b[1] - a[1]))},${Math.round(a[2] + f * (b[2] - a[2]))})`;
}

function LightingViz({ inp, iso, setInp }) {
  const ref = useRef(null);
  const pad = 24, plotW = 512;
  const plotH = Math.max(120, Math.round(plotW * inp.width / inp.length));
  const Wpx = plotW + 2 * pad, Hpx = plotH + 2 * pad;
  useEffect(() => {
    const cv = ref.current; if (!cv || !iso) return;
    const g = cv.getContext("2d");
    const sx = (x) => pad + (x / inp.length) * plotW;
    const sy = (y) => pad + (y / inp.width) * plotH;
    g.clearRect(0, 0, Wpx, Hpx);
    const { Nx, Ny, dx, dy, E, emin, emax } = iso;
    const rng = (emax - emin) || 1;
    const cw = sx(dx) - sx(0) + 1, ch = sy(dy) - sy(0) + 1;
    for (let j = 0; j < Ny; j++) for (let i = 0; i < Nx; i++) {
      g.fillStyle = luxColor((E[j * Nx + i] - emin) / rng);
      g.fillRect(sx(i * dx) - cw / 2, sy(j * dy) - ch / 2, cw, ch);
    }
    g.lineWidth = 1.1; g.strokeStyle = "rgba(255,255,255,0.85)";
    for (const ct of iso.contours) {
      g.beginPath();
      for (const seg of ct.segs) { g.moveTo(sx(seg[0][0]), sy(seg[0][1])); g.lineTo(sx(seg[1][0]), sy(seg[1][1])); }
      g.stroke();
    }
    g.strokeStyle = "#0f172a"; g.lineWidth = 1.5;
    g.strokeRect(sx(0), sy(0), plotW, plotH);
    for (const [ax, ay] of iso.fx) { g.fillStyle = "#fff"; g.strokeStyle = "#0f172a"; g.lineWidth = 1; const w = 9, hh = 3; g.fillRect(sx(ax) - w / 2, sy(ay) - hh / 2, w, hh); g.strokeRect(sx(ax) - w / 2, sy(ay) - hh / 2, w, hh); }
  }, [inp, iso, Wpx, Hpx, plotW, plotH]);
  return <canvas id="luxIsoCanvas" ref={ref} width={Wpx} height={Hpx} style={{ width: "100%", maxWidth: Wpx, cursor: inp && inp.manual ? "crosshair" : "default" }}
    onClick={(e) => { if (!inp || !inp.manual || !setInp) return; const rc = e.currentTarget.getBoundingClientRect();
      const px = ((e.clientX - rc.left) / rc.width) * Wpx, py = ((e.clientY - rc.top) / rc.height) * Hpx;
      const mx = ((px - pad) / plotW) * inp.length, my = ((py - pad) / plotH) * inp.width;
      if (mx < 0 || my < 0 || mx > inp.length || my > inp.width) return;
      setInp((s0) => { const fx = [...(s0.manualFx || [])]; const i = fx.findIndex((p) => Math.hypot(p[0] - mx, p[1] - my) < 0.5);
        if (i >= 0) fx.splice(i, 1); else fx.push([Math.round(mx * 4) / 4, Math.round(my * 4) / 4]); return { ...s0, manualFx: fx }; }); }} />;
}

function luxDxf(inp, grid, r, iso) {
  const { length, width, room } = inp;
  const { cols, rowsN, n } = grid;
  const ent = [];
  const L = (x1, y1, x2, y2) => ent.push(["L", x1, y1, x2, y2]);
  const T = (x, y, h, s) => ent.push(["T", x, y, h, s]);
  // контур на помещението
  L(0, 0, length, 0); L(length, 0, length, width); L(length, width, 0, width); L(0, width, 0, 0);
  // тела в решетка, центрирани в клетките
  const dx = length / cols, dy = width / rowsN;
  const fw = Math.min(1.2, dx * 0.55), fh = Math.min(0.3, dy * 0.35);
  let idx = 0;
  for (let j = 0; j < rowsN; j++) for (let i = 0; i < cols; i++) {
    if (idx >= n) break;
    const cx = (i + 0.5) * dx, cy = (j + 0.5) * dy;
    L(cx - fw / 2, cy - fh / 2, cx + fw / 2, cy - fh / 2);
    L(cx + fw / 2, cy - fh / 2, cx + fw / 2, cy + fh / 2);
    L(cx + fw / 2, cy + fh / 2, cx - fw / 2, cy + fh / 2);
    L(cx - fw / 2, cy + fh / 2, cx - fw / 2, cy - fh / 2);
    L(cx - fw / 2, cy, cx + fw / 2, cy);
    idx++;
  }
  T(0, width + 0.35, 0.28, `${iso && iso.fixtureName ? iso.fixtureName + " · " : ""}${room} — ${n} тела · ${Math.round(r.achieved)} lx · ${length}x${width} m`);
  // изолюкси (в метри), слой ISOLUX
  if (iso && iso.contours) {
    for (const ct of iso.contours) {
      for (const seg of ct.segs) ent.push(["I", seg[0][0], seg[0][1], seg[1][0], seg[1][1]]);
      if (ct.segs.length) { const p = ct.segs[Math.floor(ct.segs.length / 2)][0]; T(p[0], p[1], 0.18, `${ct.level}lx`); }
    }
  }
  let s = "0\nSECTION\n2\nENTITIES\n";
  for (const e of ent) {
    if (e[0] === "L") s += `0\nLINE\n8\nLIGHTING\n10\n${e[1]}\n20\n${e[2]}\n11\n${e[3]}\n21\n${e[4]}\n`;
    else if (e[0] === "I") s += `0\nLINE\n8\nISOLUX\n10\n${e[1]}\n20\n${e[2]}\n11\n${e[3]}\n21\n${e[4]}\n`;
    else s += `0\nTEXT\n8\nLIGHTING\n10\n${e[1]}\n20\n${e[2]}\n40\n${e[3]}\n1\n${dxfEsc(e[4])}\n`;
  }
  return s + "0\nENDSEC\n0\nEOF\n";
}

// Вграден каталог — типични осветителни тела от българския пазар (Vivalux, Ultralux и екв.)
// Данните са по каталожни листове; кривите са типови по вида оптика.
// Вграден каталог — типични осветителни тела от българския пазар (Vivalux, Ultralux, V-TAC, BRAYTRON и екв.)
// Данните са по каталожни листове; кривите са типови по вида оптика (cd/klm, независими от размера на тялото).
const CURVE_PANEL = [318, 307, 275, 225, 159, 82, 0];       // ламбертова (панели, луни)
const CURVE_WIDE = [286, 280, 262, 228, 180, 116, 30];      // широка (линейни, плафониери)
const CURVE_FLOOD = [520, 470, 330, 160, 45, 8, 0];         // прожектор 90°
const CURVE_HIBAY = [700, 610, 420, 190, 50, 8, 0];         // камбана / high bay
const CURVE_SPOT = [2069, 1366, 368, 33, 0, 0, 0];          // спот ~36°
const LUX_CATALOG = [
  // Линейни осветители — пълни каталожни данни
  { id: "L1", cat: "Промишлено", name: "LED линейно 20W, 60 cm (тръба Т8 екв.)", maker: "V-TAC / OSRAM SubstiTUBE / екв.", lumens: 2100, watts: 20, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "105 lm/W · 4000K · CRI>80 · 30 000 h · сервизни, коридори" },
  { id: "L2", cat: "Промишлено", name: "LED линейно 40W, 120 cm", maker: "BRAYTRON / V-TAC / екв.", lumens: 4800, watts: 40, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · 4000K · CRI>80 · 110° · работилници, гаражи" },
  { id: "L3", cat: "Промишлено", name: "LED линейно 60W, 150 cm", maker: "V-TAC PRO / екв.", lumens: 7200, watts: 60, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · 4000K · IP20 · монтаж 3–4,5 m" },
  { id: "L4", cat: "Промишлено", name: "LED магистрална линия 70W, 1.5 m (trunking)", maker: "LEDVANCE TruSys / PHILIPS Maxos / екв.", lumens: 10500, watts: 70, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "150 lm/W · 4000K · CRI>80 · непрекъснати редове, шинна система · 5–8 m" },
  { id: "L5", cat: "Промишлено", name: "LED магистрална линия 100W, 1.5 m, 60°", maker: "LEDVANCE TruSys / екв.", lumens: 15000, watts: 100, mode: "curve", dist: "narrow", curve: CURVE_SPOT, note: "150 lm/W · тясна оптика · стелажни коридори 8–12 m" },
  { id: "L6", cat: "Офис / обществено", name: "LED линейно висящо 40W, 120 cm, up/down", maker: "V-TAC / екв.", lumens: 4400, watts: 40, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "110 lm/W · 3000/4000K · CRI>90 · директно+индиректно · офиси, зали" },
  { id: "L7", cat: "Офис / обществено", name: "LED линеен панел 40W, 120×30 cm, UGR<19", maker: "PHILIPS CoreLine / екв.", lumens: 4000, watts: 40, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "100 lm/W · 4000K · CRI>80 · UGR<19 за екранна работа" },
  { id: "L8", cat: "Промишлено", name: "LED линейно IP69K 50W, 150 cm (хранителна пром.)", maker: "спец. / екв.", lumens: 6500, watts: 50, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "130 lm/W · IP69K · устойчиво на струйно миене · месо/млекопреработка" },
  // Промишлено — халета, складове, цехове (реални пазарни данни)
  { id: "p1", cat: "Промишлено", name: "LED камбана (highbay UFO) 100W", maker: "V-TAC PRO VT-9-101 / екв.", lumens: 16000, watts: 100, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "160 lm/W (Samsung чип) · 4000K · 120° · монтаж 5–7 m · IP65" },
  { id: "p2", cat: "Промишлено", name: "LED камбана (highbay UFO) 150W", maker: "V-TAC PRO / BRAYTRON / екв.", lumens: 24000, watts: 150, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "160 lm/W · 4000K · 120° · монтаж 7–10 m · IP65" },
  { id: "p3", cat: "Промишлено", name: "LED камбана (highbay UFO) 200W", maker: "V-TAC PRO / екв.", lumens: 32000, watts: 200, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "160 lm/W · 4000K · 120° · монтаж 10–14 m · IP65" },
  { id: "p4", cat: "Промишлено", name: "LED камбана 150W, 90° оптика", maker: "OSRAM/LEDVANCE HB / екв.", lumens: 20000, watts: 150, mode: "curve", dist: "narrow", curve: CURVE_SPOT, note: "133 lm/W · 90° рефлектор · високи тесни халета, стелажни коридори" },
  { id: "p5", cat: "Промишлено", name: "LED линейно тяло хале 150W, 1.5 m", maker: "LEDVANCE Linear IndiViLED / екв.", lumens: 20000, watts: 150, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "133 lm/W · 4000K · линейни редове над производствени линии" },
  { id: "p6", cat: "Промишлено", name: "LED влагозащитено (tri-proof) 36W, 1.2 m", maker: "V-TAC / BRAYTRON / екв.", lumens: 4320, watts: 36, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · IP65 · гаражи, мокри цехове, мазета · монтаж 3–4 m" },
  { id: "p7", cat: "Промишлено", name: "LED влагозащитено (tri-proof) 48W, 1.5 m", maker: "V-TAC / екв.", lumens: 5760, watts: 48, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · IP65 · работилници, паркинги · монтаж 3–5 m" },
  { id: "p8", cat: "Промишлено", name: "LED прожектор 100W", maker: "V-TAC SMD / BRAYTRON / екв.", lumens: 12000, watts: 100, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · IP65 · открити площадки, рампи, фасади" },
  { id: "p9", cat: "Промишлено", name: "LED прожектор 200W", maker: "V-TAC PRO / екв.", lumens: 24000, watts: 200, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · IP65 · дворове, открити складове, кранови полета" },
  { id: "p10", cat: "Промишлено", name: "LED тяло ATEX Ex 40W (зони 2/22)", maker: "OSRAM/спец. / екв.", lumens: 4800, watts: 40, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "120 lm/W · взривозащитено · бояджийни, ГСМ, мелнични" },
  // Жилищно
  { id: "c12", cat: "Жилищно", name: "LED плафониера 18W", maker: "BRAYTRON / Vivalux / екв.", lumens: 1600, watts: 18, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "89 lm/W · 4000K · стълбища, коридори" },
  { id: "b2", cat: "Жилищно", name: "LED плафониера 24W, IP54", maker: "BRAYTRON / екв.", lumens: 2160, watts: 24, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "90 lm/W · 4000K · бани, тераси, входове" },
  { id: "v4", cat: "Жилищно", name: "LED плафон 60W, димируем", maker: "V-TAC VT-8555 / екв.", lumens: 4200, watts: 60, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "70 lm/W · 3в1 CCT · дневни, спални · Ø56 cm" },
  { id: "c11", cat: "Жилищно", name: "LED луна за вграждане 12W", maker: "Vivalux TOP LED / екв.", lumens: 960, watts: 12, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "80 lm/W · 4000K · бани, санитарни (влагозащ. вариант)" },
  { id: "g1", cat: "Жилищно", name: "LED спот GU10 5W", maker: "V-TAC / BRAYTRON / екв.", lumens: 400, watts: 5, mode: "curve", dist: "narrow", curve: CURVE_SPOT, note: "80 lm/W · 36° · акцентно, кухненски плотове" },
  { id: "g2", cat: "Жилищно", name: "LED пура T8 1200 mm, 18W (ретрофит)", maker: "V-TAC / Ultralux / екв.", lumens: 1850, watts: 18, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "103 lm/W · 4000K · сервизни, гаражи, мазета" },
  // Офис / обществено
  { id: "c1", cat: "Офис / обществено", name: "LED панел 600×600, 40W (високоеф.)", maker: "Ultralux LPN664040 / екв.", lumens: 5400, watts: 40, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "135 lm/W · 4000K · IP44 · офиси, окачен таван" },
  { id: "v1", cat: "Офис / обществено", name: "LED панел 600×600, 36W Samsung чип", maker: "V-TAC VT-61036 / екв.", lumens: 4320, watts: 36, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "120 lm/W · 4000K · IP20 · Armstrong тавани" },
  { id: "b1", cat: "Офис / обществено", name: "LED панел 600×600, 40W", maker: "BRAYTRON / екв.", lumens: 4000, watts: 40, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "100 lm/W · 4000K · IP20" },
  { id: "c2", cat: "Офис / обществено", name: "LED панел 600×600, 40W (станд.)", maker: "Vivalux GRANDO / екв.", lumens: 3200, watts: 40, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "80 lm/W · 4000K · IP20" },
  { id: "v2", cat: "Офис / обществено", name: "LED панел 2в1 1200×300, 40W", maker: "V-TAC VT-12030 / екв.", lumens: 4400, watts: 40, mode: "curve", dist: "medium", curve: CURVE_PANEL, note: "110 lm/W · 4000K · открит/скрит монтаж" },
  { id: "c7", cat: "Офис / обществено", name: "LED линейно тяло 1200 mm, 36W", maker: "Vivalux FLAT / екв.", lumens: 3400, watts: 36, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "94 lm/W · 4000K · IP20 · коридори, кабинети" },
  { id: "g3", cat: "Офис / обществено", name: "Аварийно евакуационно LED 4W", maker: "BRAYTRON BC01-0320 / екв.", lumens: 200, watts: 4, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "постоянен/авариен режим · над изходи (не за общо осветл.)" },
  // Промишлено
  { id: "c3", cat: "Промишлено", name: "LED влагозащитено 1200 mm, 36W", maker: "Vivalux ATICO / екв.", lumens: 3350, watts: 36, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "93 lm/W · 4000K · IP65 · гаражи, мазета, цехове" },
  { id: "c4", cat: "Промишлено", name: "LED влагозащитено 1200 mm, 36W (клик)", maker: "Vivalux DRIFT / екв.", lumens: 3060, watts: 36, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "85 lm/W · 4000K · IP65 · IK08 · линии от тела" },
  { id: "b3", cat: "Промишлено", name: "LED влагозащитено 1200 mm, 36W", maker: "BRAYTRON / екв.", lumens: 3240, watts: 36, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "90 lm/W · 4000K · IP65" },
  { id: "c5", cat: "Промишлено", name: "LED влагозащитено 1500 mm, 45W", maker: "Vivalux ATICO / екв.", lumens: 4200, watts: 45, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "93 lm/W · 4000K · IP65" },
  { id: "c6", cat: "Промишлено", name: "LED влагозащитено 1200 mm, 60W", maker: "Vivalux VEGA / екв.", lumens: 5100, watts: 60, mode: "curve", dist: "wide", curve: CURVE_WIDE, note: "85 lm/W · 4000K · IP65 · висока мощност" },
  { id: "c10", cat: "Промишлено", name: "LED камбана (high bay) 100W", maker: "Ultralux LIKD10050M / екв.", lumens: 10000, watts: 100, mode: "curve", dist: "narrow", curve: CURVE_HIBAY, note: "100 lm/W · 5000K · IP54 · халета H>5 m" },
  { id: "v3", cat: "Промишлено", name: "LED камбана 100W Samsung чип", maker: "V-TAC / екв.", lumens: 12000, watts: 100, mode: "curve", dist: "narrow", curve: CURVE_HIBAY, note: "120 lm/W · 4000K · IP65 · складове, физк. салони" },
  { id: "g4", cat: "Промишлено", name: "LED линейно промишлено 150W", maker: "Ultralux LLHB15050 / екв.", lumens: 18000, watts: 150, mode: "curve", dist: "narrow", curve: CURVE_HIBAY, note: "120 lm/W · 5000K · високи халета, стелажни коридори" },
  // Външно
  { id: "c8", cat: "Външно", name: "LED прожектор 50W", maker: "Ultralux SPTS5050 / BRAYTRON / екв.", lumens: 5750, watts: 50, mode: "curve", dist: "narrow", curve: CURVE_FLOOD, note: "115 lm/W · 5000K · IP65 · 90° · фасади, площадки" },
  { id: "c9", cat: "Външно", name: "LED прожектор 100W", maker: "Ultralux SPTS10050 / V-TAC / екв.", lumens: 11500, watts: 100, mode: "curve", dist: "narrow", curve: CURVE_FLOOD, note: "115 lm/W · 5000K · IP65 · 90° · открити площи" },
  { id: "g5", cat: "Външно", name: "LED улично тяло 50W", maker: "V-TAC / Ultralux / екв.", lumens: 6000, watts: 50, mode: "curve", dist: "narrow", curve: CURVE_FLOOD, note: "120 lm/W · 4000K · IP65 · дворове, паркинги (асим. оптика — приближ.)" },
];

// Внос на IES (LM-63) фотометричен файл → крива cd/klm при 0–90° през 15°
function parseIES(text) {
  const tiltIdx = text.indexOf("TILT=");
  if (tiltIdx < 0) return null;
  const after = text.slice(tiltIdx).split(/\r?\n/).slice(1).join(" ");
  const nums = after.match(/-?\d+\.?\d*(?:[eE][-+]?\d+)?/g)?.map(Number);
  if (!nums || nums.length < 13) return null;
  const lumens = nums[1] > 0 ? nums[1] * nums[0] : 1000;
  const mult = nums[2], nV = nums[3], nH = nums[4];
  let i = 13;
  const vAng = nums.slice(i, i + nV); i += nV;
  i += nH; // хоризонтални ъгли
  const cd = nums.slice(i, i + nV).map((v) => v * mult); // първа C-равнина
  if (vAng.length < 2 || cd.length < vAng.length) return null;
  const interp = (deg) => {
    if (deg <= vAng[0]) return cd[0];
    for (let k = 1; k < vAng.length; k++) if (deg <= vAng[k]) { const f = (deg - vAng[k - 1]) / (vAng[k] - vAng[k - 1]); return cd[k - 1] + f * (cd[k] - cd[k - 1]); }
    return 0;
  };
  const scale = 1000 / Math.max(1, lumens);
  return { lumens: Math.round(lumens), curve: [0, 15, 30, 45, 60, 75, 90].map((a) => Math.round(interp(a) * scale)) };
}

// ─── Аварийно осветление EN 1838 / EN 50172 / Наредба №8121з-647 ─────────
// Минимум: 1 lx по осевата линия на пътя, 0.5 lx по открити площи
// Автономност: ≥ 1 h обикновена, ≥ 3 h за обществени сгради
function calcEmergencyLighting(inp) {
  const { length = 20, width = 5, buildingType = "commercial", escapeRouteW = 2 } = inp;
  // Максимално разстояние между тела по EN 1838
  const maxSpacing = buildingType === "industrial" ? 10 : 7.5; // m
  const nEscapeRoute = Math.ceil(length / maxSpacing) + 1;
  // Антипанически зони (>60 m²)
  const area = length * width;
  const nPanic = area > 60 ? Math.ceil(area / (12 * 12)) : 0; // 1 тяло на 144 m² макс.
  // Общо тела
  const nTotal = nEscapeRoute + nPanic;
  // Проверка за "централно" или "автономно" тяло (LED ≥ 100 lm при аварийно)
  const fluxPerBody = 200; // lm — типово аварийно LED тяло
  const Eavg = (nEscapeRoute * fluxPerBody * 0.5) / (length * escapeRouteW); // груба оценка
  return {
    nEscape: nEscapeRoute,
    nPanic,
    nTotal,
    maxSpacing,
    Eavg,
    okSpacing: length / nEscapeRoute <= maxSpacing,
    autonomy: buildingType === "public" ? 3 : 1,
  };
}

function LuxModule({ ctx }) {
  const LUX_DEFAULTS = {
    room: "Офис / работа с екран", target: 500,
    length: 8, width: 5, mountH: 3, workH: 0.8, reflect: 50, mf: 0.8,
    lumPerFix: 3600, wattPerFix: 36, dist: "medium", showReflected: true,
  };
  const inp = { ...LUX_DEFAULTS, ...(ctx?.bus?.lux || {}) };
  const active = ctx?.bus?.luxActive || null;
  const setInp = (updater) => ctx?.setBus?.((prev) => { const cur = { ...LUX_DEFAULTS, ...(prev.lux || {}) }; return { ...prev, lux: typeof updater === "function" ? updater(cur) : updater }; });
  const setActive = (f) => ctx?.setBus?.((prev) => ({ ...prev, luxActive: f }));
  const set = (k, v) => setInp((s) => ({ ...s, [k]: v }));
  const setRoom = (room) => setInp((s) => ({ ...s, room, target: ROOM_LUX[room] || s.target }));
  const r = useMemo(() => calcLux(inp), [inp]);

  // Многостайност: списък от помещения (снимка на текущите настройки)
  const roomsList = ctx?.bus?.luxRooms || [];
  const setRooms = (fn) => ctx?.setBus?.((prev) => ({ ...prev, luxRooms: typeof fn === "function" ? fn(prev.luxRooms || []) : fn }));
  const addRoom = () => setRooms((rs) => [...rs, { id: Date.now(), name: inp.room, inp: { ...inp }, fixture: active ? { name: active.name, watts: active.watts } : null }]);
  const removeRoom = (id) => setRooms((rs) => rs.filter((x) => x.id !== id));
  const loadRoom = (rm) => setInp(() => ({ ...rm.inp }));
  const roomsCalc = useMemo(() => roomsList.map((rm) => ({ ...rm, r: calcLux(rm.inp) })), [roomsList]);
  const createLightingLoads = () => {
    if (!ctx?.bus?.tree || roomsCalc.length === 0) return;
    ctx.setBus((prev) => {
      const tree = JSON.parse(JSON.stringify(prev.tree));
      let maxId = 1000; const scan = (n) => { maxId = Math.max(maxId, n.id || 0); (n.children || []).forEach(scan); }; scan(tree);
      const firstPanel = (n) => { for (const c of n.children || []) if (c.type === "panel") return c; return n.type === "panel" ? n : null; };
      const target = firstPanel(tree) || tree;
      target.children = target.children || [];
      for (const rm of roomsCalc) {
        if (rm.r.error) continue;
        target.children.push({ id: ++maxId, type: "load", name: "Осветление " + rm.name, qty: 1, p: rm.r.totalP / 1000, cosphi: 0.95, ku: 0.9, phase: "L1", char: "B", device: "mcb", h: 6 });
      }
      return { ...prev, tree };
    });
  };

  // Библиотека осветителни тела (постоянно съхранение)
  const LUX_ANGLES = [0, 15, 30, 45, 60, 75, 90];
  const blankForm = { name: "", maker: "", lumens: 3600, watts: 36, mode: "curve", dist: "medium", curve: [318, 307, 275, 225, 159, 82, 0] };
  const [library, setLibrary] = useState([]);
  const [form, setForm] = useState(blankForm);
  const [editingId, setEditingId] = useState(null);
  const [libOpen, setLibOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        if (typeof window !== "undefined" && window.storage) {
          const res = await window.storage.get("luminaire_library");
          if (res && res.value) setLibrary(JSON.parse(res.value));
        }
      } catch (e) { /* без съхранение */ }
    })();
  }, []);
  const persist = async (lib) => { try { if (typeof window !== "undefined" && window.storage) await window.storage.set("luminaire_library", JSON.stringify(lib)); } catch (e) { /* игнорирай */ } };

  const saveFixture = () => {
    if (!form.name.trim()) return;
    const fx = { ...form, id: editingId ?? Date.now(), lumens: +form.lumens, watts: +form.watts, curve: form.curve.map((v) => +v || 0) };
    const lib = editingId ? library.map((f) => (f.id === editingId ? fx : f)) : [...library, fx];
    setLibrary(lib); persist(lib); setEditingId(null); setForm(blankForm);
  };
  const removeFixture = (id) => { const lib = library.filter((f) => f.id !== id); setLibrary(lib); persist(lib); if (active && active.id === id) setActive(null); };
  const editFixture = (f) => { setForm({ name: f.name, maker: f.maker, lumens: f.lumens, watts: f.watts, mode: f.mode || "curve", dist: f.dist || "medium", curve: (f.curve || blankForm.curve).slice() }); setEditingId(f.id); setLibOpen(true); };
  const useFixture = (f) => ctx?.setBus?.((prev) => ({ ...prev, luxActive: f, lux: { ...LUX_DEFAULTS, ...(prev.lux || {}), lumPerFix: f.lumens, wattPerFix: f.watts, dist: f.mode === "preset" ? f.dist : ((prev.lux && prev.lux.dist) || "medium") } }));
  const setCurveVal = (i, v) => setForm((s) => ({ ...s, curve: s.curve.map((x, k) => (k === i ? v : x)) }));

  // Разположение в решетка
  const grid = useMemo(() => {
    if (r.error) return null;
    const n = r.nFix;
    const ratio = inp.length / inp.width;
    let cols = Math.max(1, Math.round(Math.sqrt(n * ratio)));
    let rowsN = Math.ceil(n / cols);
    return { cols, rowsN, n };
  }, [r, inp.length, inp.width]);

  // Фотометрия + изолюкси
  const iso = useMemo(() => (grid && !r.error) ? computeIsolux(inp, grid, r, inp.showReflected, active) : null, [inp, grid, r, active]);
  const [expSel, setExpSel] = useState({ inp: true, calc: true, iso: true, manual: true, rooms: true });
  const [symN, setSymN] = useState(0);
  const alignRows = () => {
    const fx = (inp.manualFx || []).map((p) => [...p]);
    if (fx.length < 2) return;
    const tol = 0.6; // допуск за ръчна неточност (m)
    const R = (v) => Math.round(v * 20) / 20;
    // групира по едната ос (chain-клъстер), изравнява групата към средната ѝ линия,
    // и преразпределя членовете на РАВНИ интервали по другата ос (краищата остават)
    const pass = (axSnap, axDist) => {
      const sorted = fx.map((p, i) => [p[axSnap], i]).sort((a, b) => a[0] - b[0]);
      const groups = [];
      let g = [sorted[0]];
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i][0] - g[g.length - 1][0] <= tol) g.push(sorted[i]);
        else { groups.push(g); g = [sorted[i]]; }
      }
      groups.push(g);
      for (const grp of groups) {
        const snapped = R(grp.reduce((s2, m) => s2 + m[0], 0) / grp.length);
        for (const m of grp) fx[m[1]][axSnap] = snapped;
        if (grp.length >= 3) { // равни разстояния по дължината на линията
          const mem = grp.map((m) => m[1]).sort((a, b) => fx[a][axDist] - fx[b][axDist]);
          const d0 = fx[mem[0]][axDist], d1 = fx[mem[mem.length - 1]][axDist];
          mem.forEach((mi, j) => { fx[mi][axDist] = R(d0 + ((d1 - d0) * j) / (mem.length - 1)); });
        }
      }
    };
    pass(1, 0); // редове: изравни Y, разпредели X
    pass(0, 1); // колони: изравни X, разпредели Y
    setInp((s) => ({ ...s, manualFx: fx }));
  };
  const ugrLimit = useMemo(() => { const r2 = (inp.room || "").toLowerCase(); if (/офис|четен|чертож|екран|учил|кабинет/.test(r2)) return 19; if (/точн|фина|монтаж|лаборат/.test(r2)) return 22; if (/склад|коридор|стълб/.test(r2)) return 28; return 25; }, [inp.room]);
  const emerg = useMemo(() => { // аварийно евакуационно осветление (опростено по EN 1838)
    if (!inp.emergOn) return null;
    const pathL = inp.emergPath || 0, exits = inp.emergExits || 1, ar = r.error ? 0 : r.area;
    const stepM = Math.min(4, 2 * Math.max(1, inp.mountH - 0)); // стъпка по пътя ≤ 2h, таван 4 m
    const nPath = pathL > 0 ? Math.max(2, Math.ceil(pathL / stepM) + 1) : 0;
    const nPanic = ar > 60 ? Math.ceil(ar / 50) : 0; // anti-panic 1 бр/~50 m² при площ > 60 m²
    return { nPath, nExit: exits, nPanic, total: nPath + exits + nPanic, stepM };
  }, [inp.emergOn, inp.emergPath, inp.emergExits, inp.mountH, r]);
  const zoneStats = useMemo(() => { // работна зона: Em/U0 само в очертания правоъгълник (EN 12464-1)
    if (!iso || !inp.zoneOn) return null;
    const zx = inp.zoneX ?? 0, zy = inp.zoneY ?? 0, zw = inp.zoneW ?? 2, zh = inp.zoneH ?? 2;
    let mn = Infinity, mx2 = 0, sum = 0, n2 = 0;
    for (let j = 0; j < iso.Ny; j++) for (let i = 0; i < iso.Nx; i++) {
      const x = i * iso.dx, y = j * iso.dy;
      if (x < zx || x > zx + zw || y < zy || y > zy + zh) continue;
      const e = iso.E[j * iso.Nx + i]; if (e < mn) mn = e; if (e > mx2) mx2 = e; sum += e; n2++;
    }
    if (!n2) return null;
    return { Em: sum / n2, U0: mn / (sum / n2 || 1), Emin: mn, Emax: mx2 };
  }, [iso, inp.zoneOn, inp.zoneX, inp.zoneY, inp.zoneW, inp.zoneH]);
  useEffect(() => { // телата са общ ресурс за инсталационния план
    if (ctx?.setBus && inp.manual) ctx.setBus((p) => ({ ...p, luxFixtures: { room: inp.room, fx: inp.manualFx || [], watts: inp.wattPerFix } }));
  }, [inp.manualFx, inp.manual]);
  const symArrange = () => {
    const n = Math.max(1, symN || r.nFix || 6);
    const bb = inp.shape === "poly" && (inp.poly || []).length >= 3
      ? { L: Math.max(...inp.poly.map((p) => p.x)) - Math.min(...inp.poly.map((p) => p.x)), W: Math.max(...inp.poly.map((p) => p.y)) - Math.min(...inp.poly.map((p) => p.y)), x0: Math.min(...inp.poly.map((p) => p.x)), y0: Math.min(...inp.poly.map((p) => p.y)) }
      : { L: inp.length, W: inp.width, x0: 0, y0: 0 };
    let nx = Math.max(1, Math.round(Math.sqrt((n * bb.L) / bb.W)));
    let ny = Math.max(1, Math.round(n / nx));
    while (nx * ny < n) ny++;
    const fx = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = bb.x0 + ((i + 0.5) * bb.L) / nx, y = bb.y0 + ((j + 0.5) * bb.W) / ny;
      if (inp.shape === "poly" && (inp.poly || []).length >= 3 && !pointInPoly({ x, y }, inp.poly)) continue;
      fx.push([Math.round(x * 4) / 4, Math.round(y * 4) / 4]);
    }
    setInp((s) => ({ ...s, manual: true, manualFx: fx }));
  };
  const exportReport = (asPdf) => {
    const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const sec = [];
    if (expSel.inp) sec.push(`<h2>1. Входни данни</h2><table><tr><th>Параметър</th><th>Стойност</th></tr>
      <tr><td>Помещение / дейност</td><td>${esc(inp.room)}</td></tr>
      <tr><td>Размери</td><td>${inp.shape === "poly" ? "полигон, S = " + fmt(r.area ?? 0, 1) + " m²" : inp.length + " × " + inp.width + " m"}</td></tr>
      <tr><td>Височина на окачване / раб. равнина</td><td>${inp.mountH} m / ${inp.workH} m</td></tr>
      <tr><td>Целева осветеност (EN 12464-1)</td><td>${r.target ?? inp.target} lx</td></tr>
      <tr><td>Коеф. на поддържане MF</td><td>${fmt(r.MF, 2)} ${r.mfParts && !inp.mfManual ? "(LLMF " + r.mfParts.LLMF + " × LSF " + r.mfParts.LSF + " × LMF " + r.mfParts.LMF + " × RSMF " + r.mfParts.RSMF + " — " + (inp.env || "нормална") + " среда, почистване " + (inp.cleanY || 2) + " г.)" : "(ръчно зададен)"}</td></tr>
      <tr><td>Отражения таван / стени / под</td><td>${r.rC ?? 70}% / ${r.rW ?? 50}% / ${r.rF ?? 20}%</td></tr>
      <tr><td>Осветител</td><td>${esc(active ? active.name + " (" + active.maker + ")" : inp.lumPerFix + " lm / " + inp.wattPerFix + " W")}</td></tr></table>`);
    if (expSel.calc && !r.error) sec.push(`<h2>2. Изчисление (метод на коеф. на използване)</h2><table>
      <tr><td>Индекс на помещението k</td><td>${fmt(r.k, 2)}</td></tr>
      <tr><td>Коеф. на използване η</td><td>${fmt(r.UF, 2)}</td></tr>
      <tr><td><b>Необходим брой тела</b></td><td><b>${r.nFix} бр.</b></td></tr>
      <tr><td>Постигната осветеност</td><td>${fmt(r.achieved, 0)} lx ${r.achieved >= (r.target ?? inp.target) ? "✓" : "— под нормата!"}</td></tr>
      <tr><td>Инсталирана мощност</td><td>${fmt((r.nFix * inp.wattPerFix) / 1000, 2)} kW (${fmt(r.density, 1)} W/m²)</td></tr>
      <tr><td>Проверка на заслепяване</td><td>дейността изисква UGR ≤ ${ugrLimit}${active && /UGR\s*<?\s*\d+/.test(active.note || "") ? " · избраното тяло: " + ((active.note.match(/UGR\s*<?\s*\d+/) || [""])[0]) : " · избери тяло с деклариран UGR при екранна работа"}</td></tr>
      <tr><td>LENI (EN 15193, ${r.hoursY} h/год)</td><td>${fmt(r.LENI, 1)} kWh/m²·год</td></tr>
      <tr><td>Специфична мощност</td><td>${fmt(r.wPer100lx, 2)} W/m² на 100 lx (енергиен показател — LED референция ≤ 2,5)</td></tr></table>`);
    if (expSel.iso && iso) {
      const cv = document.getElementById("luxIsoCanvas");
      const img = cv ? cv.toDataURL("image/png") : null;
      sec.push(`<h2>3. Изолюксна карта (точков метод)</h2>
      <table><tr><td>E средно</td><td>${fmt(iso.eavg, 0)} lx</td></tr><tr><td>E мин / E макс</td><td>${fmt(iso.emin, 0)} / ${fmt(iso.emax, 0)} lx</td></tr><tr><td>Равномерност U0 = Emin/Eср</td><td>${fmt(iso.U0 ?? (iso.emin / (iso.eavg || 1)), 2)}</td></tr></table>
      ${img ? `<img src="${img}" style="width:100%;max-width:17cm;border:1pt solid #999;margin-top:6pt">` : "<p><i>(картата не бе достъпна)</i></p>"}
      <p style="margin:4pt 0 2pt"><b>Легенда — изолинии:</b>${(iso.levels||[]).length?'':' <i>(равномерно поле — няма контури между Emin и Emax)</i>'}</p>
      <table style="width:auto"><tr>${(iso.levels || []).map((L, i) => { const t = (iso.levels.length > 1 ? i / (iso.levels.length - 1) : 0.5); const st = [[15,23,42],[14,116,144],[16,185,129],[234,179,8],[254,252,232]]; const p = t * (st.length - 1), k = Math.min(st.length - 2, Math.floor(p)), f = p - k; const c = st[k].map((v, j) => Math.round(v + (st[k + 1][j] - v) * f)); return `<td style="background:rgb(${c.join(",")});width:26pt">&nbsp;</td><td style="border:none;padding-right:8pt">${L} lx</td>`; }).join("")}</tr></table>
      <p style="margin:6pt 0 2pt"><b>Постигнати параметри на работната равнина (${String(inp.workH).replace(".", ",")} m):</b></p>
      <table><tr><th>Параметър</th><th>Изискване</th><th>Постигнато</th><th>Оценка</th></tr>
      <tr><td>Поддържана осветеност Em</td><td>≥ ${r.target ?? inp.target} lx</td><td>${fmt(iso.eavg, 0)} lx</td><td>${iso.eavg >= (r.target ?? inp.target) ? "✓ съответства" : "✗ под нормата"}</td></tr>
      <tr><td>Равномерност U0 (Emin/Eср)</td><td>≥ 0,40 (0,60 раб. зони)</td><td>${fmt(iso.U0 ?? (iso.emin / (iso.eavg || 1)), 2)}</td><td>${(iso.U0 ?? (iso.emin / (iso.eavg || 1))) >= 0.4 ? "✓" : "✗"}</td></tr>
      ${typeof zoneStats !== "undefined" && zoneStats ? `<tr><td>Работна зона (${inp.zoneW ?? 2}×${inp.zoneH ?? 2} m при ${inp.zoneX ?? 0};${inp.zoneY ?? 0})</td><td>Em ≥ норма · U0 ≥ 0,60</td><td>${fmt(zoneStats.Em, 0)} lx · U0 ${fmt(zoneStats.U0, 2)}</td><td>${zoneStats.U0 >= 0.6 ? "✓" : "✗"}</td></tr>` : ""}
      <tr><td>Разнообразие Ud (Emin/Emax)</td><td>информативно</td><td>${fmt(iso.emax > 0 ? iso.emin / iso.emax : 0, 2)}</td><td>—</td></tr>
      <tr><td>Брой тела на картата</td><td>—</td><td>${inp.manual && (inp.manualFx || []).length ? (inp.manualFx || []).length + " (ръчно)" : (r.nFix ?? "—") + " (мрежа)"}</td><td>—</td></tr></table>`);
    }
    if (expSel.manual && inp.manual && (inp.manualFx || []).length) sec.push(`<h2>4. Ръчно разположение на телата</h2><table><tr><th>No</th><th>X (m)</th><th>Y (m)</th></tr>${(inp.manualFx || []).map((p, i) => `<tr><td>${i + 1}</td><td>${p[0]}</td><td>${p[1]}</td></tr>`).join("")}</table>`);
    if (emerg) sec.push(`<h2>Аварийно и евакуационно осветление (EN 1838)</h2><table>
      <tr><td>По евакуационния път (${inp.emergPath || 0} m, стъпка ≤ ${fmt(emerg.stepM, 1)} m)</td><td>${emerg.nPath} бр.</td></tr>
      <tr><td>Над изходите</td><td>${emerg.nExit} бр.</td></tr>
      <tr><td>Anti-panic (открита площ)</td><td>${emerg.nPanic} бр.</td></tr>
      <tr><td><b>Общо аварийни тела</b></td><td><b>${emerg.total} бр.</b> — мин. 1 lx по осевата линия на пътя, 0,5 lx открити площи, автономност ≥ 60 min</td></tr></table>`);
    if (expSel.rooms && (ctx?.bus?.luxRooms || []).length) sec.push(`<h2>5. Обобщение — всички помещения</h2><table><tr><th>Помещение</th><th>Цел (lx)</th><th>Тела</th><th>Постигнато (lx)</th></tr>${(ctx.bus.luxRooms || []).map((rm) => { const rr = calcLux(rm.inp); return `<tr><td>${esc(rm.name)}</td><td>${rr.target ?? rm.inp.target}</td><td>${rr.error ? "—" : rr.nFix}</td><td>${rr.error ? esc(rr.error) : fmt(rr.achieved, 0)}</td></tr>`; }).join("")}</table>`);
    const meta = ctx?.bus?.noteMeta || {};
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Cambria,serif;font-size:10.5pt;max-width:19cm;margin:auto;padding:16px}h1{font-size:13pt;text-align:center}h2{font-size:11.5pt;color:#0b4f4a;border-bottom:1pt solid #0b4f4a;margin-top:14pt}table{border-collapse:collapse;width:100%;font-size:9.5pt;margin:4pt 0}th,td{border:.5pt solid #999;padding:3pt 5pt;text-align:left}th{background:#eef4f3}</style></head><body>
    <h1>СВЕТЛОТЕХНИЧЕСКО ИЗЧИСЛЕНИЕ<br><span style="font-size:9.5pt;font-weight:normal">${esc(meta.obekt || "")} · ${esc(meta.godina || "")} г. · съгласно БДС EN 12464-1</span></h1>
    ${sec.join("")}
    <p style="margin-top:16pt">Проектант: ${esc(meta.proektant || "........................")}</p></body></html>`;
    if (asPdf) {
      const w = window.open("", "_blank");
      if (!w) { toast("Разреши изскачащите прозорци (popup блокер) за печат в PDF.", "warn"); return; }
      w.document.write(html + '<script>window.onload=function(){window.print();}<' + '/script>');
      w.document.close();
    } else downloadFile("svetlotehnichesko_izchislenie.doc", html, "application/msword");
  };
  const exportDxf = () => { if (!grid || r.error) return; downloadFile("osvetlenie.dxf", luxDxf(inp, grid, r, iso), "application/dxf"); };

  return (
    <div className="space-y-6">
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-800">Помещение</h3>
        <Field label="Тип помещение (Ēm по БДС EN 12464-1)">
          <select className={inputCls} value={inp.room} onChange={(e) => setRoom(e.target.value)}>
            {!ROOM_LUX[inp.room] && <option value={inp.room}>{inp.room}</option>}
            {Object.entries(ROOM_GROUPS).map(([g, rooms]) => (
              <optgroup key={g} label={g}>
                {Object.entries(rooms).map(([k, lx]) => <option key={k} value={k}>{k} — {lx} lx</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Форма на помещението">
          <select className={inputCls} value={inp.shape || "rect"} onChange={(e) => set("shape", e.target.value)}>
            <option value="rect">Правоъгълник</option>
            <option value="poly">Свободна форма (чертане)</option>
          </select>
        </Field>
        {(inp.shape || "rect") === "poly" && (() => {
          const pts = inp.poly || [];
          const vw = 24, vh = 14; // видима площ в метри
          const setPoly = (p) => {
            const patch = { poly: p };
            if (p.length >= 3) { const xs = p.map((q) => q.x), ys = p.map((q) => q.y); patch.length = +(Math.max(...xs) - Math.min(...xs)).toFixed(2); patch.width = +(Math.max(...ys) - Math.min(...ys)).toFixed(2); }
            setInp((s) => ({ ...s, ...patch }));
          };
          const addPt = (e) => {
            const el = e.currentTarget, pt0 = el.createSVGPoint(); pt0.x = e.clientX; pt0.y = e.clientY;
            const pu = pt0.matrixTransform(el.getScreenCTM().inverse());
            let x = Math.round(pu.x * 4) / 4, y = Math.round(pu.y * 4) / 4;
            const lp = pts[pts.length - 1];
            if (lp) { if (Math.abs(x - lp.x) < 0.4) x = lp.x; if (Math.abs(y - lp.y) < 0.4) y = lp.y; } // орто: правите ъгли се получават сами
            if (pts.length >= 2 && Math.abs(x - pts[0].x) < 0.4 && Math.abs(y - pts[0].y) < 0.4) { x = pts[0].x; y = pts[0].y; }
            setPoly([...pts, { x, y }]);
          };
          const area = pts.length >= 3 ? polyArea(pts) : 0;
          return (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                <span className="text-[10px] uppercase text-slate-400">Бърз старт:</span>
                {[["rect", "▭"], ["g", "Г"], ["t", "Т"], ["p", "П"]].map(([k, l]) => <button key={k} onClick={() => { const L = inp.length || 12, W = inp.width || 8, a = +(L * 0.45).toFixed(2), b = +(W * 0.45).toFixed(2); const S = { rect: [[0, 0], [L, 0], [L, W], [0, W]], g: [[0, 0], [L, 0], [L, b], [a, b], [a, W], [0, W]], t: [[0, 0], [L, 0], [L, b], [+((L + a) / 2).toFixed(2), b], [+((L + a) / 2).toFixed(2), W], [+((L - a) / 2).toFixed(2), W], [+((L - a) / 2).toFixed(2), b], [0, b]], p: [[0, 0], [L, 0], [L, W], [+(L - a / 2).toFixed(2), W], [+(L - a / 2).toFixed(2), b], [+(a / 2).toFixed(2), b], [+(a / 2).toFixed(2), W], [0, W]] }[k]; setPoly(S.map(([x, y]) => ({ x, y }))); }} title={"форма " + l + " по текущите Д×Ш"} className="rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50">{l}</button>)}
                {pts.length > 0 && <button onClick={() => setPoly(pts.slice(0, -1))} className="rounded border border-amber-300 text-amber-700 px-2 py-0.5 text-xs hover:bg-amber-50">⌫ последна точка</button>}
                {((ctx?.bus?.plan?.dxfRooms) || []).length > 0 && (
                  <select className="rounded border border-indigo-300 px-1.5 py-0.5 text-xs text-indigo-700" defaultValue="" onChange={(e) => { const i = +e.target.value; const rr = (ctx.bus.plan.dxfRooms || [])[i]; if (!rr) return; const mx = Math.min(...rr.poly.map((p) => p.x)), my = Math.min(...rr.poly.map((p) => p.y)); setPoly(rr.poly.map((p) => ({ x: +(p.x - mx).toFixed(2), y: +(p.y - my).toFixed(2) }))); e.target.value = ""; }}>
                    <option value="">🏢 от подложката…</option>
                    {(ctx.bus.plan.dxfRooms || []).map((rr, i) => <option key={i} value={i}>{rr.name} · {rr.area.toFixed(0)} m²</option>)}
                  </select>
                )}
                <label className="rounded border border-indigo-400 text-indigo-700 px-2 py-0.5 text-xs cursor-pointer hover:bg-indigo-50">⬆ DXF контур<input type="file" accept=".dxf" style={{ display: "none" }} onChange={(e) => {
                  const f = e.target.files && e.target.files[0]; if (!f) return;
                  const rd = new FileReader();
                  rd.onload = () => {
                    try {
                      const { polys } = parseDxf(String(rd.result));
                      const cl = polys.filter((q) => q.length >= 3);
                      if (!cl.length) { toast("Няма затворени контури (LWPOLYLINE/POLYLINE с флаг closed) в DXF файла.", "err"); return; }
                      const A = (q) => { let a = 0; for (let i = 0; i < q.length; i++) { const p1 = q[i], p2 = q[(i + 1) % q.length]; a += p1[0] * p2[1] - p2[0] * p1[1]; } return Math.abs(a) / 2; };
                      const raw = cl.reduce((b, q) => A(q) > A(b) ? q : b, cl[0]);
                      let minX = Math.min(...raw.map((q) => q[0])), maxY = Math.max(...raw.map((q) => q[1])), maxX = Math.max(...raw.map((q) => q[0])), minY = Math.min(...raw.map((q) => q[1]));
                      const ext = Math.max(maxX - minX, maxY - minY);
                      const sc = [1, 0.01, 0.001].find((c) => ext * c >= 2 && ext * c <= 200) ?? 1;
                      setPoly(raw.map((q) => ({ x: +((q[0] - minX) * sc).toFixed(2), y: +((maxY - q[1]) * sc).toFixed(2) })));
                      if (cl.length > 1) toast("Намерени са " + cl.length + " контура - зареден е най-големият (" + fmt(A(raw) * sc * sc, 0) + " m²). За много помещения ползвай Инсталационен план.", "warn");
                    } catch (err) { toast("Грешка при четене: " + err.message, "err"); }
                  };
                  rd.readAsText(f); e.target.value = "";
                }} /></label>
                <span className="text-[10px] text-slate-400">клик = връх (орто-прилепване) · клик върху връх го маха</span>
              </div>
              <svg viewBox={`0 0 ${vw} ${vh}`} onClick={addPt} className="w-full rounded-lg border border-slate-200 bg-slate-50 cursor-crosshair" style={{ maxHeight: 260 }}>
                {Array.from({ length: vw + 1 }, (_, i) => <line key={"v" + i} x1={i} y1={0} x2={i} y2={vh} stroke={i % 5 ? "#e2e8f0" : "#cbd5e1"} strokeWidth={0.03} />)}
                {Array.from({ length: vh + 1 }, (_, i) => <line key={"h" + i} x1={0} y1={i} x2={vw} y2={i} stroke={i % 5 ? "#e2e8f0" : "#cbd5e1"} strokeWidth={0.03} />)}
                {pts.length >= 2 && <polygon points={pts.map((p) => p.x + "," + p.y).join(" ")} fill="rgba(13,148,136,.12)" stroke="#0d9488" strokeWidth={0.08} />}
                {pts.map((p, i) => (
                  <g key={i}>
                    <circle cx={p.x} cy={p.y} r={0.28} fill={i === 0 ? "#0f766e" : "#14b8a6"} stroke="#fff" strokeWidth={0.06} style={{ cursor: "pointer" }}
                      onClick={(e) => { e.stopPropagation(); setPoly(pts.filter((_, k) => k !== i)); }} />
                    <text x={p.x + 0.35} y={p.y - 0.25} fontSize={0.6} fill="#475569">{p.x}×{p.y}</text>
                  </g>
                ))}
              </svg>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>клик добавя връх (стъпка 0,5 m) · клик върху връх го премахва</span>
                <button onClick={() => setPoly(pts.slice(0, -1))} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50">← последен</button>
                <button onClick={() => setPoly([])} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50">изчисти</button>
                <button onClick={() => setPoly([{ x: 2, y: 2 }, { x: 14, y: 2 }, { x: 14, y: 7 }, { x: 8, y: 7 }, { x: 8, y: 11 }, { x: 2, y: 11 }])} className="rounded border border-teal-500 text-teal-700 px-2 py-0.5 hover:bg-teal-50">пример Г-форма</button>
                {pts.length >= 3 && <span className="font-mono text-slate-600">A = {fmt(area, 1)} m² · P = {fmt(polyPerim(pts), 1)} m · {pts.length} върха</span>}
                {pts.length > 0 && pts.length < 3 && <span className="text-amber-600">още {3 - pts.length} върха за затворен контур</span>}
              </div>
            </div>
          );
        })()}
        <div className="grid grid-cols-2 gap-3">
          {(inp.shape || "rect") !== "poly" && (<>
          <Field label="Дължина" hint="m"><input type="number" step="0.1" className={inputCls} value={inp.length} onChange={(e) => set("length", +e.target.value)} /></Field>
          <Field label="Широчина" hint="m"><input type="number" step="0.1" className={inputCls} value={inp.width} onChange={(e) => set("width", +e.target.value)} /></Field>
          </>)}
          <Field label="Височина монтаж" hint="m"><input type="number" step="0.1" className={inputCls} value={inp.mountH} onChange={(e) => set("mountH", +e.target.value)} /></Field>
          <Field label="Работна равнина" hint="m"><input type="number" step="0.1" className={inputCls} value={inp.workH} onChange={(e) => set("workH", +e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Целева осветеност" hint="lx"><input type="number" className={inputCls} value={inp.target} onChange={(e) => set("target", +e.target.value)} /></Field>
          <Field label="Отражения таван/стени/под" hint="%">
            <div className="flex gap-1">
              <input type="number" title="таван" className={inputCls + " w-16"} value={inp.rC ?? 70} onChange={(e) => setInp((s) => ({ ...s, rC: +e.target.value, reflect: Math.round((+e.target.value + (s.rW ?? 50)) / 2) }))} />
              <input type="number" title="стени" className={inputCls + " w-16"} value={inp.rW ?? 50} onChange={(e) => setInp((s) => ({ ...s, rW: +e.target.value, reflect: Math.round(((s.rC ?? 70) + +e.target.value) / 2) }))} />
              <input type="number" title="под" className={inputCls + " w-16"} value={inp.rF ?? 20} onChange={(e) => set("rF", +e.target.value)} />
            </div>
          </Field>
        </div>
        <h3 className="text-sm font-semibold text-slate-800 pt-2">Осветително тяло</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Светлинен поток" hint="lm / тяло"><input type="number" className={inputCls} value={inp.lumPerFix} onChange={(e) => set("lumPerFix", +e.target.value)} /></Field>
          <Field label="Мощност" hint="W / тяло"><input type="number" className={inputCls} value={inp.wattPerFix} onChange={(e) => set("wattPerFix", +e.target.value)} /></Field>
          <Field label="Среда на експлоатация" hint="за MF по EN">
            <div className="flex gap-1">
              <select className={inputCls} value={inp.env || "нормална"} onChange={(e) => set("env", e.target.value)}>
                <option>чиста</option><option>нормална</option><option>замърсена</option>
              </select>
              <select className={inputCls} value={inp.cleanY || 2} onChange={(e) => set("cleanY", +e.target.value)} title="интервал на почистване">
                <option value={1}>почистване 1 г.</option><option value={2}>2 г.</option><option value={3}>3 г.</option>
              </select>
            </div>
          </Field>
          <Field label="Коеф. поддържане MF" hint="изчислен · пипни за ръчен">
            <input type="number" step="0.01" min="0.5" max="1" className={inputCls} value={inp.mfManual ? inp.mf : (r.MF ?? inp.mf)} onChange={(e) => setInp((s) => ({ ...s, mf: +e.target.value, mfManual: true }))} />
          </Field>
          <Field label="Разпределение" hint="крива на интензитета">
            <select className={inputCls} value={inp.dist} onChange={(e) => set("dist", e.target.value)}>
              <option value="wide">Широко (косинусно)</option>
              <option value="medium">Средно</option>
              <option value="narrow">Тясно (прожекторно)</option>
            </select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={inp.showReflected} onChange={(e) => set("showReflected", e.target.checked)} className="rounded" />
          Добави отразена компонента (изравнява средното с проектната стойност)
        </label>
        {active
          ? <div className="rounded-md bg-teal-50 border border-teal-200 px-3 py-2 text-xs text-teal-800">Активно тяло: <span className="font-medium">{active.name}</span>{active.maker ? ` · ${active.maker}` : ""} · {active.mode === "curve" ? "реална фотометрична крива" : "разпределение „" + active.dist + "“"}</div>
          : <div className="text-[11px] text-slate-400">Няма избрано тяло — ползва се идеализирано разпределение. Избери реално тяло от библиотеката долу за по-точни изчисления.</div>}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-4">Резултат</h3>
        {r.error ? (
          <div className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-700">{r.error}</div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-900 p-5 text-center">
              <div className="text-[11px] uppercase tracking-widest text-teal-300/80">Необходим брой тела</div>
              <div className="font-mono text-4xl font-semibold text-white mt-1">{r.nFix} <span className="text-lg text-slate-400">бр</span></div>
              <div className="text-xs text-slate-400 mt-1">за ≈ {fmt(r.achieved, 0)} lx (цел {r.target} lx)</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Readout label="Площ" value={fmt(r.area, 1)} unit="m²" />
              <Readout label="Индекс k" value={fmt(r.k, 2)} />
              <Readout label="Коеф. използване UF" value={fmt(r.UF, 2)} />
              <Readout label="Общ поток" value={fmt(r.totalFlux / 1000, 1)} unit="klm" />
              <Readout label="Инст. мощност" value={fmt(r.totalP, 0)} unit="W" />
              <Readout label="Плътност" value={fmt(r.density, 1)} unit="W/m²" />
              {(() => {
                const u = calcUGR(inp.dist || "medium", r.k, inp.reflect ?? 50);
                return <Readout label="UGR (прибл.)" value={fmt(u.ugr, 1)} unit={u.ok19 ? "≤19 ✓" : u.ok22 ? "≤22" : "⚠"} />;
              })()}
              <Readout label="W/m²·100lx" value={fmt(r.wPer100lx, 2)} />
            </div>

            {grid && (
              <div className="border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-sm font-semibold text-slate-800">Ориентировъчно разположение {grid.cols}×{grid.rowsN}</div>
                  <button onClick={exportDxf} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">Свали DXF</button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" style={{ aspectRatio: `${inp.length} / ${inp.width}` }}>
                  <div className="grid h-full w-full gap-1" style={{ gridTemplateColumns: `repeat(${grid.cols}, 1fr)`, gridTemplateRows: `repeat(${grid.rowsN}, 1fr)` }}>
                    {Array.from({ length: grid.cols * grid.rowsN }).map((_, i) => (
                      <div key={i} className={`rounded flex items-center justify-center ${i < grid.n ? "bg-amber-300/80 border border-amber-400" : "bg-transparent"}`}>
                        {i < grid.n && <div className="h-1.5 w-4 rounded-full bg-amber-500" />}
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-3">Коефициентът на използване е опростена оценка. За нормативен разчет и равномерност се ползва фотометрия на конкретното тяло (DIALux / Relux) и се проверява спрямо EN 12464-1.</p>
              </div>
            )}

            {iso && (
              <div className="border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-3 mb-2">
                  <div className="text-sm font-semibold text-slate-800">Изолюкси и фотометрия (точков метод)</div>
                  <span className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                    <span className="text-[10px] uppercase text-slate-400">Отчет:</span>
                    {[["inp", "вход"], ["calc", "изчисл."], ["iso", "карта"], ["manual", "разполож."], ["rooms", "всички пом."]].map(([k, l]) => (
                      <label key={k} className="flex items-center gap-1 text-[11px] text-slate-600"><input type="checkbox" className="rounded" checked={expSel[k]} onChange={(e) => setExpSel((s) => ({ ...s, [k]: e.target.checked }))} />{l}</label>
                    ))}
                    <button onClick={() => exportReport(false)} className="rounded bg-teal-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-teal-700">⬇ .doc</button>
                    <button onClick={() => { if (!iso) return; const P = []; const th2 = 0.25;
                      if (pts.length >= 3) { for (let i = 0; i < pts.length; i++) { const A2 = pts[i], B2 = pts[(i + 1) % pts.length]; P.push({ t: "line", x1: A2.x, y1: A2.y, x2: B2.x, y2: B2.y }); } }
                      else { P.push({ t: "rect", x: 0, y: 0, w: inp.length, h: inp.width }); }
                      for (const cc of iso.contours || []) for (const sg of cc.segs) P.push({ t: "line", x1: sg[0][0], y1: sg[0][1], x2: sg[1][0], y2: sg[1][1] });
                      for (const cc of iso.contours || []) { const sg = cc.segs[0]; if (sg) P.push({ t: "text", x: sg[0][0] + 0.1, y: sg[0][1], size: th2, s: cc.level + " lx" }); }
                      for (const p2 of (iso.fx || [])) { P.push({ t: "circle", cx: p2[0], cy: p2[1], r: 0.15 }); }
                      const Hh = (iso.bboxW || inp.width) + 2;
                      let s2 = dxfFromPrims(P, Hh);
                      const tb2 = dxfTitleBlock((iso.bboxL || inp.length) + 2, Hh, (ctx && ctx.bus && ctx.bus.noteMeta) || {}, "Изолюксна карта — " + inp.room);
                      downloadFile("izoluksna_karta.dxf", s2.replace("0\nENDSEC", tb2 + "0\nENDSEC"), "application/dxf");
                    }} title="изолиниите и телата като DXF слой за осветителния план" className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700">⬇ DXF</button>
                    <button onClick={() => exportReport(true)} title="отваря печатен изглед — избери „Запази като PDF" className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-slate-700">⬇ PDF</button>
                  </span>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" className="rounded" checked={!!inp.manual} onChange={(e) => set("manual", e.target.checked)} />Ръчно разположение{inp.manual ? " — клик поставя/маха (" + ((inp.manualFx || []).length) + " тела)" : ""}</label>
                  {inp.manual && (inp.manualFx || []).length > 0 && <button onClick={() => set("manualFx", [])} className="rounded border border-slate-300 px-2 py-0.5 text-[11px] hover:bg-slate-50">изчисти</button>}
                  {inp.manual && (<span className="flex items-center gap-1">
                    <input type="number" min="1" title="брой тела (0 = изчисленият)" className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] w-14" value={symN || ""} placeholder={String(r.nFix || "")} onChange={(e) => setSymN(+e.target.value || 0)} />
                    <label className="flex items-center gap-1 text-[11px] text-slate-600"><input type="checkbox" className="rounded" checked={!!inp.zoneOn} onChange={(e) => set("zoneOn", e.target.checked)} />раб. зона</label>
                    {inp.zoneOn && (<span className="flex items-center gap-0.5 text-[11px]">
                      {["zoneX", "zoneY", "zoneW", "zoneH"].map((k, i2) => <input key={k} type="number" step="0.5" title={["X", "Y", "Ш", "В"][i2]} className="w-12 rounded border border-slate-200 px-1 py-0.5 text-[11px]" value={inp[k] ?? [0, 0, 2, 2][i2]} onChange={(e) => set(k, +e.target.value)} />)}
                      {zoneStats && <span className={"rounded px-1.5 py-0.5 font-mono " + (zoneStats.U0 >= 0.6 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>зона: {fmt(zoneStats.Em, 0)} lx · U0 {fmt(zoneStats.U0, 2)}{zoneStats.U0 >= 0.6 ? " ✓" : " (изисква ≥0,6)"}</span>}
                    </span>)}
                    <button onClick={symArrange} title="симетрична мрежа: ръб d/2, стъпка d — по правилото за равномерно осветление" className="rounded border border-teal-600 text-teal-700 px-2 py-0.5 text-[11px] hover:bg-teal-50">⊞ Подреди симетрично</button>
                    <label className="flex items-center gap-1 text-[11px] text-rose-700"><input type="checkbox" className="rounded" checked={!!inp.emergOn} onChange={(e) => set("emergOn", e.target.checked)} />аварийно</label>
                    {inp.emergOn && (<span className="flex items-center gap-1 text-[11px]">
                      <input type="number" title="дължина на евакуационния път (m)" placeholder="път m" className="w-14 rounded border border-slate-200 px-1 py-0.5 text-[11px]" value={inp.emergPath ?? ""} onChange={(e) => set("emergPath", +e.target.value)} />
                      <input type="number" title="брой изходи" placeholder="изходи" className="w-12 rounded border border-slate-200 px-1 py-0.5 text-[11px]" value={inp.emergExits ?? 1} onChange={(e) => set("emergExits", +e.target.value)} />
                      {emerg && <span className="rounded bg-rose-50 text-rose-700 px-1.5 py-0.5 font-mono">авар.: {emerg.nPath} по пътя (≤{fmt(emerg.stepM, 1)} m) + {emerg.nExit} изходи + {emerg.nPanic} anti-panic = {emerg.total} бр.</span>}
                    </span>)}
                    {(inp.manualFx || []).length >= 2 && <button onClick={alignRows} title="изравнява телата в линия (допуск 0,6 m) и ги разпределя на равни разстояния между първото и последното" className="rounded border border-teal-600 text-teal-700 px-2 py-0.5 text-[11px] hover:bg-teal-50">⇥ Подравни в редици</button>}
                  </span>)}
                </div>
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <LightingViz inp={inp} iso={iso} setInp={setInp} />
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-slate-500">по-тъмно</span>
                  <div className="h-2.5 flex-1 rounded" style={{ background: "linear-gradient(to right, rgb(15,23,42), rgb(14,116,144), rgb(16,185,129), rgb(234,179,8), rgb(254,252,232))" }} />
                  <span className="text-[11px] text-slate-500">по-светло</span>
                </div>
                {iso.levels.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {iso.levels.map((L) => <span key={L} className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-600">{L} lx</span>)}
                  </div>
                )}
                <div className="grid grid-cols-4 gap-3 mt-3">
                  <Readout label="E min" value={fmt(iso.emin, 0)} unit="lx" />
                  <Readout label="E ср." value={fmt(iso.eavg, 0)} unit="lx" />
                  <Readout label="E max" value={fmt(iso.emax, 0)} unit="lx" />
                  <Readout label="Равномерност U₀" value={fmt(iso.U0, 2)} />
                </div>
                <div className="flex flex-wrap gap-2 mt-3">
                  <Badge ok={iso.U0 >= 0.6}>U₀ ≥ 0,6</Badge>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-mono text-slate-600">I₀ ≈ {fmt(iso.I0, 0)} cd</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-3">Осветеността се смята точка по точка от всяко тяло по I(θ)=I₀·cosⁿθ (крива по избраното разпределение). Равномерността U₀ = E min / E ср. се сравнява с изискванията на EN 12464-1 (напр. ≥ 0,6 за офиси). За сертифициран разчет се ползва реалната фотометрия (IES/LDT) на конкретното тяло.</p>
              </div>
            )}
          </div>
        )}
      </section>
    </div>

    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Помещения в проекта</h3>
          <p className="text-[11px] text-slate-400">запази текущия разчет като помещение · създай изводи „Осветление" в дървото</p>
        </div>
        <div className="flex gap-2">
          <button onClick={addRoom} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">+ Запази като помещение</button>
          {roomsCalc.length > 0 && <button onClick={createLightingLoads} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">→ Създай изводи в дървото</button>}
        </div>
      </div>
      {roomsCalc.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-[10px] uppercase tracking-wide text-slate-400 bg-slate-50">
              <th className="py-1.5 px-2 font-medium">Помещение</th><th className="py-1.5 px-2 w-24">Размери</th><th className="py-1.5 px-2 w-16 text-right">E цел</th><th className="py-1.5 px-2 w-14 text-right">Тела</th><th className="py-1.5 px-2 w-16 text-right">P (W)</th><th className="py-1.5 px-2 w-16 text-right">W/m²</th><th className="py-1.5 px-2 w-20"></th>
            </tr></thead>
            <tbody>
              {roomsCalc.map((rm) => (
                <tr key={rm.id} className="border-t border-slate-100">
                  <td className="py-1.5 px-2 text-slate-700">{rm.name}{rm.fixture ? <span className="text-slate-400"> · {rm.fixture.name}</span> : ""}</td>
                  <td className="py-1.5 px-2 font-mono text-slate-600">{rm.inp.length}×{rm.inp.width} m</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-600">{rm.inp.target} lx</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-800">{rm.r.error ? "—" : rm.r.nFix}</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-600">{rm.r.error ? "—" : fmt(rm.r.totalP, 0)}</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-500">{rm.r.error ? "—" : fmt(rm.r.density, 1)}</td>
                  <td className="py-1.5 px-2 text-right whitespace-nowrap">
                    <button onClick={() => loadRoom(rm)} className="text-teal-600 hover:underline mr-2">зареди</button>
                    <button onClick={() => removeRoom(rm.id)} className="text-slate-300 hover:text-rose-500">×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>

    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Библиотека осветителни тела</h3>
          <p className="text-[11px] text-slate-400">{library.length} запазени · съхраняват се за бъдещи проекти</p>
        </div>
        <button onClick={() => { setLibOpen((v) => !v); if (!libOpen) { setForm(blankForm); setEditingId(null); } }} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">{libOpen ? "Затвори" : "+ Добави тяло"}</button>
      </div>

      <div className="mt-4">
        <div className="text-xs font-semibold text-slate-700 mb-1.5">Каталог — типични тела от българския пазар (Vivalux · Ultralux · V-TAC · BRAYTRON)</div>
        {["Жилищно", "Офис / обществено", "Промишлено", "Външно"].map((cat) => (
          <div key={cat} className="mb-3">
            <div className="text-[11px] uppercase tracking-wide text-slate-400 mb-1">{cat}</div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
              <label className="rounded border border-indigo-400 text-indigo-700 px-2 py-1 text-[11px] cursor-pointer hover:bg-indigo-50 self-start">⬆ IES фотометрия<input type="file" accept=".ies,.IES" style={{ display: "none" }} onChange={(e) => {
                const f2 = e.target.files && e.target.files[0]; if (!f2) return;
                const rd = new FileReader();
                rd.onload = () => { try {
                  const pr = parseIES(String(rd.result)); if (!pr) throw new Error("неразпознат IES формат");
                  const fx2 = { id: "ies", cat: "IES", name: f2.name.replace(/\.ies$/i, ""), maker: "реална фотометрия (IES)", lumens: pr.lumens || inp.lumPerFix, watts: inp.wattPerFix, mode: "curve", dist: "ies", curve: pr.curve, note: "внесен IES файл — реална фотометрия" };
                  ctx?.setBus?.((p2) => ({ ...p2, luxActive: fx2 }));
                  if (pr.lumens > 0) set("lumPerFix", pr.lumens);
                  toast("IES зареден: " + fx2.name + " · " + (pr.lumens || "?") + " lm", "ok");
                } catch (err) { toast("IES грешка: " + err.message, "err"); } };
                rd.readAsText(f2); e.target.value = "";
              }} /></label>
              {LUX_CATALOG.filter((f) => f.cat === cat).map((f) => (
                <div key={f.id} className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${active && active.id === f.id ? "border-teal-300 bg-teal-50" : "border-slate-200"}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-slate-800 truncate">{f.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{f.maker} · {f.lumens} lm / {f.watts} W · {f.note}</div>
                  </div>
                  <button onClick={() => useFixture(f)} className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${active && active.id === f.id ? "bg-teal-600 text-white" : "border border-teal-600 text-teal-700 hover:bg-teal-50"}`}>{active && active.id === f.id ? "Активно" : "Избери"}</button>
                  <button onClick={() => { const lib = [...library, { ...f, id: Date.now() }]; setLibrary(lib); persist(lib); }} title="копирай в моята библиотека за редакция" className="rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50">＋</button>
                </div>
              ))}
            </div>
          </div>
        ))}
        <p className="text-[11px] text-slate-400 mt-1.5">Каталожните данни (поток, мощност) са по продуктови листове на посочените серии; фотометричните криви са типови за вида оптика (cd/klm). За улично тяло асиметричната оптика е приближена. За прецизен разчет провери актуалния каталожен лист — с „＋" копираш тялото в личната библиотека и коригираш стойностите.</p>
      </div>

      {library.length > 0 && (
        <div className="mt-4 space-y-1.5">
          {library.map((f) => (
            <div key={f.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${active && active.id === f.id ? "border-teal-300 bg-teal-50" : "border-slate-200"}`}>
              <div className="flex-1 min-w-[160px]">
                <div className="text-sm font-medium text-slate-800">{f.name}</div>
                <div className="text-[11px] text-slate-500">{f.maker ? f.maker + " · " : ""}{f.lumens} lm · {f.watts} W · {f.mode === "curve" ? "реална крива" : "разпр. " + f.dist}{f.watts > 0 ? ` · ${Math.round(f.lumens / f.watts)} lm/W` : ""}</div>
              </div>
              <button onClick={() => useFixture(f)} className={`rounded-md px-3 py-1.5 text-xs font-medium ${active && active.id === f.id ? "bg-teal-600 text-white" : "border border-teal-600 text-teal-700 hover:bg-teal-50"}`}>{active && active.id === f.id ? "Активно" : "Избери"}</button>
              <button onClick={() => editFixture(f)} className="rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50">✎</button>
              <button onClick={() => removeFixture(f.id)} className="text-slate-300 hover:text-rose-500 text-lg leading-none px-1">×</button>
            </div>
          ))}
        </div>
      )}

      {libOpen && (
        <div className="mt-4 rounded-lg border border-slate-200 p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-700">{editingId ? "Редакция на тяло" : "Ново тяло"}</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Наименование"><input className={inputCls} value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} /></Field>
            <Field label="Производител"><input className={inputCls} value={form.maker} onChange={(e) => setForm((s) => ({ ...s, maker: e.target.value }))} /></Field>
            <Field label="Светлинен поток" hint="lm"><input type="number" className={inputCls} value={form.lumens} onChange={(e) => setForm((s) => ({ ...s, lumens: e.target.value }))} /></Field>
            <Field label="Мощност" hint="W"><input type="number" className={inputCls} value={form.watts} onChange={(e) => setForm((s) => ({ ...s, watts: e.target.value }))} /></Field>
          </div>
          <Field label="Фотометрия">
            <select className={inputCls} value={form.mode} onChange={(e) => setForm((s) => ({ ...s, mode: e.target.value }))}>
              <option value="curve">Реална крива на интензитета (cd/klm)</option>
              <option value="preset">Идеализирано разпределение</option>
            </select>
          </Field>
          {form.mode === "preset" ? (
            <Field label="Разпределение">
              <select className={inputCls} value={form.dist} onChange={(e) => setForm((s) => ({ ...s, dist: e.target.value }))}>
                <option value="wide">Широко</option><option value="medium">Средно</option><option value="narrow">Тясно</option>
              </select>
            </Field>
          ) : (
            <div>
              <div className="text-[11px] text-slate-500 mb-1.5">Интензитет по ъгъл от вертикала (cd на 1000 lm) — от каталога/IES файла:
                <label className="ml-2 text-teal-600 cursor-pointer hover:underline">внеси IES файл
                  <input type="file" accept=".ies,.IES" style={{ display: "none" }} onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { const p = parseIES(String(rd.result)); if (p) setForm((s) => ({ ...s, curve: p.curve, lumens: s.lumens || p.lumens })); }; rd.readAsText(f); e.target.value = ""; }} />
                </label>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {LUX_ANGLES.map((ang, i) => (
                  <div key={ang} className="text-center">
                    <div className="text-[10px] text-slate-400 mb-0.5">{ang}°</div>
                    <input type="number" className="w-full rounded border border-slate-300 px-1 py-1 text-xs text-center outline-none focus:border-teal-500" value={form.curve[i]} onChange={(e) => setCurveVal(i, e.target.value)} />
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button onClick={saveFixture} className="rounded-md bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700">{editingId ? "Запази промените" : "Добави в библиотеката"}</button>
            {editingId && <button onClick={() => { setEditingId(null); setForm(blankForm); }} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Отказ</button>}
          </div>
        </div>
      )}
      <p className="text-[11px] text-slate-400 leading-relaxed mt-3">Кривата на интензитета се взима от каталожния лист или IES/LDT файла на тялото (стойности в cd/klm по ъгъл). Избрано тяло се използва директно в точковия разчет и изолюксите за реална точност. Данните се пазят локално за следващите проекти.</p>
    </section>

    {/* Аварийно осветление — EN 1838 / EN 50172 */}
    <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-5">
      <h3 className="text-sm font-semibold text-slate-800 mb-3">Аварийно осветление (EN 1838 / EN 50172 / Наредба №8121з-647)</h3>
      {(() => {
        const emInp = {
          length: inp.room ? (parseFloat(inp.room) || 20) : 20,
          width: 5,
          buildingType: (() => {
            const r = (inp.room || "").toLowerCase();
            if (/хотел|болниц|обществен|театр|кино|стадион/.test(r)) return "public";
            if (/завод|цех|производ|промишл/.test(r)) return "industrial";
            return "commercial";
          })(),
          escapeRouteW: 2,
        };
        const em = calcEmergencyLighting(emInp);
        return (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ["Евакуац. тела", em.nEscape + " бр."],
              ["Антипаника тела", em.nPanic > 0 ? em.nPanic + " бр." : "—"],
              ["Общо аварийни", em.nTotal + " бр."],
              ["Макс. разст.", em.maxSpacing + " m"],
              ["Автономност", em.autonomy + " h"],
              ["Мин. осветеност", "≥1 lx (ос), ≥0.5 lx (зона)"],
              ["Тип тяла", "LED аварийно 200 lm, 1W"],
              ["Стандарт", "EN 1838:2013"],
            ].map(([l, v]) => (
              <div key={l} className="rounded-lg bg-white border border-amber-200 px-3 py-2">
                <div className="text-[10px] text-amber-700 uppercase tracking-wide">{l}</div>
                <div className="text-sm font-semibold font-mono text-slate-800 mt-0.5">{v}</div>
              </div>
            ))}
          </div>
        );
      })()}
      <p className="text-[11px] text-slate-500 mt-3">
        Аварийното осветление се включва автоматично при отпадане на напрежението. Тестване: 1 ч./месец функционален тест, 3 ч./год. пълен тест (EN 50172). Тяло ≤ {calcEmergencyLighting({ length: 20, buildingType: "commercial" }).maxSpacing} m от всяка точка по евакуационния път.
      </p>
    </section>
    </div>
  );
}

const TD_COL = 96, TD_GAP = 46, TD_LVL = 138, TD_PAD = 18, TD_BW = 22, TD_BH = 24;

const DEVICE_LABEL = { mcb: "MCB", rcbo: "RCBO", rccb: "ФДЗ", fuse: "предпазител", disconnector: "разединител", switch: "ключ", contactor: "контактор" };
const DEVICE_OPTS = [["mcb", "Автоматичен (MCB)"], ["rcbo", "Дефектнотокова + прекъсвач (RCBO)"], ["rccb", "Дефектнотокова (ФДЗ/RCCB)"], ["fuse", "Стопяем предпазител"], ["disconnector", "Разединител"], ["switch", "Товаров ключ"], ["contactor", "Контактор"]];

// Символи на апаратите по IEC 60617 / БДС EN 60617
// Символи на комутационни апарати по БДС EN 60617-7:
//  прекъсвач (07-13-05): подвижен контакт + „×" на неподвижния контакт
//  разединител (07-13-06): напречна черта (Т) на неподвижния контакт
//  товаров ключ (07-13-07): кръгче на неподвижния контакт
//  контактор (07-13-09): полудъга (отворена надолу) на неподвижния контакт
//  предпазител (07-21-01): правоъгълник с проводник през него
//  ДТЗ: апарат + тороид (сумиращ трансформатор) около проводника
function devicePrims(type, cx, yTop, yBot) {
  const h = yBot - yTop;
  const cTop = yTop + h * 0.30, piv = yBot - h * 0.18;
  const P = [];
  const line = (x1, y1, x2, y2) => P.push({ t: "line", x1, y1, x2, y2 });
  const circle = (x, y, r) => P.push({ t: "circle", cx: x, cy: y, r });
  const poly = (pts) => P.push({ t: "poly", pts });

  if (type === "fuse") {
    // 07-21-01: проводникът минава през правоъгълника
    const w = 3.2, top = yTop + h * 0.24, bot = yBot - h * 0.24;
    line(cx, yTop, cx, yBot);
    P.push({ t: "rect", x: cx - w, y: top, w: 2 * w, h: bot - top });
    return P;
  }
  // обща основа: неподвижен контакт (горе), подвижен контакт (рамо от шарнира), извод (долу)
  line(cx, yTop, cx, cTop);                 // неподвижен контакт до контактната точка
  line(cx, piv, cx - 7, cTop - 1);          // подвижен контакт (отворено положение)
  line(cx, piv, cx, yBot);                  // долен извод
  if (type === "mcb" || type === "rcbo") {
    // прекъсвач: „×" върху края на неподвижния контакт
    line(cx - 2.8, cTop - 2.8, cx + 2.8, cTop + 2.8);
    line(cx - 2.8, cTop + 2.8, cx + 2.8, cTop - 2.8);
    // освобождаватели по EN 60617: термичен (кука) + електромагнитен (полукръг) в кутия върху проводника
    if (h >= 34) {
      const bw = 6.5, byT = piv + 2, bh2 = Math.min(14, yBot - byT - 2), byM = byT + bh2 / 2, byB = byT + bh2;
      P.push({ t: "rect", x: cx - bw / 2, y: byT, w: bw, h: bh2 });
      line(cx - bw / 2, byM, cx + bw / 2, byM);
      line(cx, byT, cx, byT + 1.6); line(cx, byT + 1.6, cx + 2, byT + 1.6); line(cx + 2, byT + 1.6, cx + 2, byT + 3.8); line(cx + 2, byT + 3.8, cx, byT + 3.8); line(cx, byT + 3.8, cx, byM);
      const r2 = 2.2, cy2 = byM + bh2 / 4, arc = [];
      for (let a = -90; a <= 90; a += 30) arc.push([cx + r2 * Math.cos((a * Math.PI) / 180), cy2 + r2 * Math.sin((a * Math.PI) / 180)]);
      poly(arc);
      line(cx, byM, cx, cy2 - r2); line(cx, cy2 + r2, cx, byB);
      for (let yy = cTop + 1; yy < byM - 1; yy += 4) line(cx - 5.5, yy, cx - 5.5, Math.min(yy + 2, byM - 1));
      line(cx - 5.5, byT + 1.6, cx - bw / 2, byT + 1.6);
    }
  } else if (type === "disconnector") {
    // разединител: къса напречна черта (Т) на края на неподвижния контакт
    line(cx - 3.5, cTop, cx + 3.5, cTop);
  } else if (type === "switch") {
    // товаров ключ: кръгче на неподвижния контакт
    circle(cx, cTop + 1.4, 1.5);
  } else if (type === "contactor") {
    // контактор: полудъга, отворена към подвижния контакт
    const r = 3.2, pts = [];
    for (let a = 0; a <= Math.PI + 0.01; a += Math.PI / 10) pts.push([cx - r * Math.cos(a), cTop + 1 + r * Math.sin(a)]);
    poly(pts);
  }
  if (type === "rcbo" || type === "rccb") {
    circle(cx, (piv + yBot) / 2 + 1, 3.6); // тороид на ДТЗ около проводника
  }
  return P;
}

// Съвместимост: главният апарат ползва MCB символа


function measureTreeD(node) {
  const loads = (node.children || []).filter((c) => c.type === "load");
  const subs = (node.children || []).filter((c) => c.type === "panel");
  const subM = subs.map(measureTreeD);
  const loadsW = loads.length * TD_COL;
  const subsW = subM.reduce((a, m) => a + m.width, 0) + Math.max(0, subM.length - 1) * TD_GAP;
  const inner = loadsW + ((loadsW && subsW) ? TD_GAP : 0) + subsW;
  const width = Math.max(inner, TD_COL);
  const depth = 1 + (subM.length ? Math.max(...subM.map((m) => m.depth)) : 0);
  return { node, loads, subM, width, depth };
}

function placeTreeD(m, xLeft, busY, isRoot, prims) {
  const { node, loads, subM } = m;
  const ways = [];
  loads.forEach((ld, i) => ways.push({ type: "load", node: ld, x: xLeft + TD_PAD + i * TD_COL + TD_COL / 2 }));
  let childX = xLeft + TD_PAD + loads.length * TD_COL + ((loads.length && subM.length) ? TD_GAP : 0);
  const subPlace = [];
  subM.forEach((sm) => { const tapx = childX + sm.width / 2; ways.push({ type: "feeder", node: sm.node, x: tapx }); subPlace.push({ sm, childX }); childX += sm.width + TD_GAP; });
  if (ways.length === 0) ways.push({ type: "none", x: xLeft + TD_PAD + TD_COL / 2 });
  const xs = ways.map((w) => w.x);
  const busX0 = Math.min(...xs) - 14, busX1 = Math.max(...xs) + 14;
  if (isRoot) {
    if (node.type === "source" && node.srcType !== "grid") {
      const nT = Math.max(1, node.nTrafo || 1), r = 7, gap = 26;
      for (let k = 0; k < Math.min(nT, 3); k++) {
        const tx = busX0 + k * gap;
        prims.push({ t: "line", x1: tx, y1: busY - 52, x2: tx, y2: busY - 2 * r - 12 });
        prims.push({ t: "arrow", x: tx, y: busY - 52 });
        prims.push({ t: "circle", cx: tx, cy: busY - r - 12 - r * 0.6, r });
        prims.push({ t: "circle", cx: tx, cy: busY - r - 12 + r * 0.6, r });
        prims.push({ t: "line", x1: tx, y1: busY - 12 + r * 0.6 - r, x2: tx, y2: busY });
      }
      const lx = busX0 + Math.min(nT, 3) * gap - gap + r + 4;
      prims.push({ t: "text", x: lx, y: busY - r - 14, s: (nT > 1 ? nT + "× " : "") + (node.trafo?.Sr ?? 630) + " kVA · uk " + (node.trafo?.uk ?? 4) + "%", size: 8 });
      prims.push({ t: "text", x: lx, y: busY - r - 3, s: "20/0.4 kV" + (nT > 1 ? (node.parallel === false ? " · самостоятелно (секции)" : " · паралел") : ""), size: 7.5 });
    } else {
      prims.push({ t: "line", x1: busX0, y1: busY - 46, x2: busX0, y2: busY - TD_BH - 4 });
      prims.push({ t: "arrow", x: busX0, y: busY - 46 });
      for (const p of devicePrims("mcb", busX0, busY - TD_BH - 4, busY)) prims.push(p);
      prims.push({ t: "text", x: busX0 + 9, y: busY - 40, s: "3P+N · 400 V", size: 8 });
    }
  }
  prims.push({ t: "line", x1: busX0, y1: busY, x2: busX1, y2: busY, thick: true });
  prims.push({ t: "text", x: busX0, y: busY - TD_BH - 10, s: node.type === "source" ? node.name : node.name + "  (Ко " + (node.ko ?? 1) + ")", size: 8.5 });
  ways.forEach((w) => {
    if (w.type === "load") {
      const In = w.node.In ?? (DEVICE_RATINGS.find((x) => x >= nodeIb(w.node)) ?? 4000);
      const poles = w.node.phase === "3ph" ? "3P" : "1P";
      const ch = w.node.char || "C";
      for (const p of devicePrims(w.node.device || "mcb", w.x, busY, busY + 40)) prims.push(p);
      prims.push({ t: "line", x1: w.x, y1: busY + 40, x2: w.x, y2: busY + 58 });
      prims.push({ t: "text", x: w.x, y: busY + 72, s: poles + " " + ch + In + "A", size: 7.5, anchor: "m" });
      prims.push({ t: "text", x: w.x, y: busY + 84, s: (w.node.name || "").slice(0, 12), size: 7.5, anchor: "m" });
      if (["rcbo", "rccb"].includes(w.node.device)) prims.push({ t: "text", x: w.x, y: busY + 96, s: "IΔn " + (w.node.idn || 30) + "mA", size: 6.5, anchor: "m", fill: "#0d9488" });
      if (w.node.section) prims.push({ t: "text", x: w.x, y: busY + (["rcbo", "rccb"].includes(w.node.device) ? 106 : 96), s: w.node.section, size: 7, anchor: "m", fill: "#0d9488" });
    } else if (w.type === "feeder") {
      const In = w.node.In ?? (DEVICE_RATINGS.find((x) => x >= nodeIb(w.node)) ?? 4000);
      const ch = w.node.char || "C";
      for (const p of devicePrims(w.node.device || "mcb", w.x, busY, busY + 40)) prims.push(p);
      prims.push({ t: "text", x: w.x + 8, y: busY + 26, s: "3P " + ch + In + "A", size: 7.5 });
      if (w.node.section) prims.push({ t: "text", x: w.x + 8, y: busY + 38, s: w.node.section, size: 7, fill: "#0d9488" });
      prims.push({ t: "line", x1: w.x, y1: busY + 40, x2: w.x, y2: busY + TD_LVL });
    }
  });
  subPlace.forEach((sp) => placeTreeD(sp.sm, sp.childX, busY + TD_LVL, false, prims));
}

function buildTreeDiagram(root) {
  const prims = [];
  const m = measureTreeD(root);
  const topY = 58;
  placeTreeD(m, 0, topY, true, prims);
  return { width: m.width + TD_PAD * 2, height: topY + m.depth * TD_LVL + 30, prims, depth: m.depth };
}

function HierarchicalDiagram({ tree }) {
  const { width, height, prims } = useMemo(() => buildTreeDiagram(tree), [tree]);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ minWidth: width > 640 ? width : undefined }}>
      {prims.map((p, i) => {
        if (p.t === "line") return <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={p.thick ? "#0f172a" : "#334155"} strokeWidth={p.thick ? 3 : 1.2} />;
        if (p.t === "rect") return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx="3" fill={p.dark ? "#0f172a" : "#fff"} stroke={p.dark ? "none" : "#0d9488"} strokeWidth={p.dark ? 0 : 1.5} />;
        if (p.t === "text") return <text key={i} x={p.x} y={p.y} fontSize={p.size} fill={p.fill || "#0f172a"} textAnchor={p.anchor === "m" ? "middle" : "start"} fontFamily={/[а-я]/i.test(p.s) ? undefined : "monospace"}>{p.s}</text>;
        if (p.t === "arrow") return <polygon key={i} points={`${p.x - 5},${p.y + 4} ${p.x + 5},${p.y + 4} ${p.x},${p.y + 12}`} fill="#334155" />;
        if (p.t === "circle") return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill="none" stroke="#334155" strokeWidth="1.2" />;
        if (p.t === "poly") return <polyline key={i} points={p.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke="#334155" strokeWidth="1.2" />;
        return null;
      })}
    </svg>
  );
}

// Рамка и титулен блок (щемпел) за DXF чертежи — слой RAMKA
function dxfTitleBlock(w, h, meta, drawing) {
  const m = meta || {};
  const L = (x1, y1, x2, y2) => `0\nLINE\n8\nRAMKA\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`;
  const T = (x, y, hh, t) => `0\nTEXT\n8\nRAMKA\n10\n${x}\n20\n${y}\n40\n${hh}\n1\n${dxfEsc(t)}\n`;
  const pad = Math.max(w, h) * 0.02;
  const th = 3.2, bh = 3 * (th + 3.4) + 2;
  const l1 = "Обект: " + (m.obekt || "") + (m.mesto ? ", " + m.mesto : "");
  const l2 = "Чертеж: " + (drawing || "") + (m.drawNo ? " · Лист " + m.drawNo + (m.drawTotal ? "/" + m.drawTotal : "") : "") + " · Фаза: " + (m.faza || "");
  const l3 = "Проектант: " + (m.proektant || "") + " · " + (m.godina || "") + " г.";
  const maxLen = Math.max(l1.length, l2.length, l3.length);
  const bw = Math.min(w + 2 * pad - 4, Math.max(150, maxLen * th * 0.72 + 8));
  let out = "";
  out += L(-pad, -pad, w + pad, -pad) + L(w + pad, -pad, w + pad, h + pad) + L(w + pad, h + pad, -pad, h + pad) + L(-pad, h + pad, -pad, -pad);
  const x0 = w + pad - bw, y0 = -pad, r1 = y0 + bh / 3, r2 = y0 + (2 * bh) / 3;
  out += L(x0, y0, x0, y0 + bh) + L(x0, y0 + bh, w + pad, y0 + bh) + L(x0, r1, w + pad, r1) + L(x0, r2, w + pad, r2);
  out += T(x0 + 2, r2 + 1.2, th, l1);
  out += T(x0 + 2, r1 + 1.2, th, l2);
  out += T(x0 + 2, y0 + 1.2, th, l3);
  return out;
}

function dxfFromPrims(prims, height) {
  const ent = [], H = height;
  const L = (x1, y1, x2, y2) => ent.push(["L", x1, H - y1, x2, H - y2]);
  for (const p of prims) {
    if (p.t === "line") L(p.x1, p.y1, p.x2, p.y2);
    else if (p.t === "rect") { L(p.x, p.y, p.x + p.w, p.y); L(p.x + p.w, p.y, p.x + p.w, p.y + p.h); L(p.x + p.w, p.y + p.h, p.x, p.y + p.h); L(p.x, p.y + p.h, p.x, p.y); }
    else if (p.t === "text") ent.push(["T", p.x, H - p.y, p.size, p.s]);
    else if (p.t === "arrow") { L(p.x - 5, p.y + 4, p.x, p.y + 12); L(p.x + 5, p.y + 4, p.x, p.y + 12); }
    else if (p.t === "circle") ent.push(["C", p.cx, H - p.cy, p.r]);
    else if (p.t === "poly") { for (let k = 0; k < p.pts.length - 1; k++) L(p.pts[k][0], p.pts[k][1], p.pts[k + 1][0], p.pts[k + 1][1]); }
  }
  let s = "0\nSECTION\n2\nENTITIES\n";
  for (const e of ent) {
    if (e[0] === "L") s += `0\nLINE\n8\nSCHEMA\n10\n${e[1]}\n20\n${e[2]}\n11\n${e[3]}\n21\n${e[4]}\n`;
    else if (e[0] === "C") s += `0\nCIRCLE\n8\nSCHEMA\n10\n${e[1]}\n20\n${e[2]}\n40\n${e[3]}\n`;
    else s += `0\nTEXT\n8\nSCHEMA\n10\n${e[1]}\n20\n${e[2]}\n40\n${e[3]}\n1\n${dxfEsc(e[4])}\n`;
  }
  return s + "0\nENDSEC\n0\nEOF\n";
}

// Еднолинейна схема на табло в табличен формат (шина → изводи → спецификационна решетка), по типов образец
function dxfBreakerPrims(x, yTop, yBot, dev, char, idn) {
  const P = [];
  const L = (x1, y1, x2, y2) => P.push({ t: "line", x1, y1, x2, y2 });
  const y1 = yTop + 5;          // неподвижен контакт
  const y2 = y1 + 11;           // връх на рамото
  // входящ проводник + × на контакта
  L(x, yTop, x, y1);
  L(x - 2.2, y1 - 2.2, x + 2.2, y1 + 2.2); L(x - 2.2, y1 + 2.2, x + 2.2, y1 - 2.2);
  // диагонално рамо (отворено положение) + продължение надолу
  L(x - 6.5, y1 - 3.5, x, y2);
  // разединителна кутия с термичен (кука) и магнитен (полукръг) елемент върху проводника
  const bw = 13, byT = y2 + 7, bh2 = 22, byM = byT + bh2 / 2, byB = byT + bh2;
  L(x, y2, x, byT);
  P.push({ t: "rect", x: x - bw / 2, y: byT, w: bw, h: bh2 });
  L(x - bw / 2, byM, x + bw / 2, byM);
  // термичен: Г-образна кука
  L(x, byT, x, byT + 3.5); L(x, byT + 3.5, x + 3.8, byT + 3.5); L(x + 3.8, byT + 3.5, x + 3.8, byT + 7.5); L(x + 3.8, byT + 7.5, x, byT + 7.5); L(x, byT + 7.5, x, byM);
  // магнитен: полуокръжност, отворена наляво
  const arcs = []; const r = 4.2, cy = byM + bh2 / 4;
  for (let a = -90; a <= 90; a += 22.5) { const rad = (a * Math.PI) / 180; arcs.push([x + r * Math.cos(rad), cy + r * Math.sin(rad)]); }
  P.push({ t: "poly", pts: arcs });
  L(x, byM, x, cy - r); L(x, cy + r, x, byB);
  // механична връзка (прекъсната) от рамото до кутията
  const lx = x - 9;
  for (let yy = y1 + 2; yy < byM; yy += 5) L(lx, yy, lx, Math.min(yy + 2.6, byM));
  L(lx, byT + 3, x - bw / 2, byT + 3); // към термичния
  L(lx, byM + 4, x - bw / 2, byM + 4); // към магнитния
  L(x, byB, x, yBot);
  // ДТЗ: тороид под кутията
  if (idn) { const ty = Math.min(yBot - 4, byB + 6); P.push({ t: "circle", cx: x, cy: ty, r: 3.6 }); }
  return P;
}
function panelSldDxf(p, meta) {
  const ROWS = [
    ["№ на извод", (c, i) => "Q" + (c.qnum ?? (i + 1))],
    ["Потребител", (c) => c.name],
    ["Uном [V]", (c) => (c.phases === 3 ? "400" : "230")],
    ["Pном [kW]", (c) => (c.p == null ? "—" : fmt(c.p, 2))],
    ["I изч. [A]", (c) => fmt(c.Ib, 2)],
    ["cosφ", (c) => fmt(c.cosphi ?? 0.9, 2)],
    ["Фаза", (c) => c.phase || (c.phases === 3 ? "L1,L2,L3" : "L1")],
    ["Апарат — тип", (c) => (DEVICE_LABEL[c.device] || "MCB") + (["mcb", "rcbo"].includes(c.device) ? " кр." + (c.char || "C") : "")],
    ["Полюси", (c) => c.poles],
    ["Iном [A]", (c) => c.In],
    ["IΔn [mA]", (c) => (["rcbo", "rccb"].includes(c.device) ? c.idn : "—")],
    ["Кабел — тип", () => "СВТ/NYY"],
    ["Сечение [mm²]", (c) => c.section || "—"],
    ["Дължина [m]", (c) => c.length ?? "—"],
    ["ΔU [%]", (c) => (c.dU == null ? "—" : fmt(c.dU, 2))],
  ];
  const n = p.rows.length;
  const colW = 44, labelW = 54, rowH = 7.5, th = 2.1;
  const maxCh = Math.floor((colW - 4) / (th * 0.78));
  const tableW = labelW + n * colW;
  const busY = 86, tblTop = 168;
  const tableH = ROWS.length * rowH;
  const H = tblTop + tableH + 26;
  const P = [];
  const line = (x1, y1, x2, y2) => P.push({ t: "line", x1, y1, x2, y2 });
  const text = (x, y, size, s) => P.push({ t: "text", x, y, size, s });
  const trunc = (s, mx) => { s = String(s ?? ""); return s.length > mx ? s.slice(0, mx - 1) + "…" : s; };
  // заглавие
  text(labelW, 10, 5, "Табло " + p.name + " — еднолинейна схема");
  // вход
  const xin = labelW + colW * 0.5;
  line(xin, 18, xin, busY);
  for (const pr of dxfBreakerPrims(xin, 24, 82, "mcb", "C")) P.push(pr);
  text(xin + 5, 26, 2.4, "Вход " + p.incomerIn + " A · 3P+N");
  text(xin + 5, 26 + 3.6, 2.4, "захранване от " + (p.feedFrom || "ГРТ"));
  // шина (двойна)
  line(labelW - 4, busY, tableW, busY);
  line(labelW - 4, busY + 1.4, tableW, busY + 1.4);
  text(labelW - 22, busY + 2.2, 2.1, "PE+N");
  // изводи
  p.rows.forEach((c, i) => {
    const x = labelW + i * colW + colW * 0.5;
    line(x, busY + 1.4, x, tblTop - 8);
    for (const pr of dxfBreakerPrims(x, busY + 8, tblTop - 24, c.device || "mcb", c.char, ["rcbo", "rccb"].includes(c.device) ? c.idn : null)) P.push(pr);
    text(x + 4, busY + 8, 2.2, trunc((DEVICE_LABEL[c.device] || "MCB") + " " + (["mcb", "rcbo"].includes(c.device) ? (c.char || "C") : "") + c.In + "A", 14));
    text(x + 4, busY + 8 + 3.4, 2.2, trunc(c.poles + (["rcbo", "rccb"].includes(c.device) ? " " + c.idn + "mA" : ""), 14));
    P.push({ t: "arrow", x, y: tblTop - 20 });
    text(x + 3, tblTop - 3, 2.0, "Q" + (c.qnum ?? (i + 1)));
  });
  // таблица
  for (let r = 0; r <= ROWS.length; r++) line(0, tblTop + r * rowH, tableW, tblTop + r * rowH);
  line(0, tblTop, 0, tblTop + tableH);
  line(labelW, tblTop, labelW, tblTop + tableH);
  for (let i = 1; i <= n; i++) line(labelW + i * colW, tblTop, labelW + i * colW, tblTop + tableH);
  ROWS.forEach((row, r) => {
    const ty = tblTop + r * rowH + rowH * 0.66;
    text(2, ty, th, trunc(row[0], Math.floor((labelW - 4) / (th * 0.78))));
    p.rows.forEach((c, i) => text(labelW + i * colW + 2, ty, th, trunc(row[1](c, i), maxCh)));
  });
  // легенда на апаратурата (уникални типове) в свободното поле вляво
  const uniq = [];
  for (const cc of p.rows) { const key = (DEVICE_LABEL[cc.device] || "MCB") + "|" + (cc.char || ""); if (!uniq.some((u) => u.key === key)) uniq.push({ key, dev: cc.device || "mcb", label: (DEVICE_LABEL[cc.device] || "MCB") + (["mcb", "rcbo"].includes(cc.device) ? " крива " + (cc.char || "C") : ""), idn: ["rcbo", "rccb"].includes(cc.device) ? cc.idn : null }); }
  let ly = 30;
  text(2, ly, 3, "ЛЕГЕНДА — апаратура:"); ly += 6;
  for (const u of uniq.slice(0, 6)) {
    for (const pr of dxfBreakerPrims(8, ly, ly + 34, u.dev, "C", u.idn)) P.push(pr);
    text(16, ly + 14, 2.2, u.label + (u.idn ? " + ДТЗ " + u.idn + "mA" : ""));
    ly += 40;
  }
  let s = dxfFromPrims(P, H);
  const tb = dxfTitleBlock(Math.max(tableW, 260), H, meta || {}, "Еднолинейна схема — " + p.name);
  return s.replace("0\nENDSEC", tb + "0\nENDSEC");
}

/* ------------- Модул: Еднолинейна схема (самостоятелен изглед) ------ */

function parseSecNum(s) { const m = (s || "").match(/×([\d.]+)/); return m ? +m[1] : null; }

function circuitDU(Ib, phases, cosphi, S, L) {
  if (!S || !R_OHM_KM[S]) return null;
  const r = R_OHM_KM[S] / 1000, x = X_OHM_KM / 1000, sin = Math.sqrt(Math.max(0, 1 - cosphi * cosphi));
  const U = phases === 3 ? 400 : 230;
  const dU = (phases === 3 ? Math.sqrt(3) : 2) * Ib * L * (r * cosphi + x * sin);
  return (dU / U) * 100;
}

// Автоматично номериране: всеки извод получава номер по позицията си в таблото (Q1, Q2…)
function circuitNumbers(tree) {
  // Глобална номерация Q1…Qn в DFS ред (ляво→дясно, горе→долу)
  // Source нодата (трафопост) не получава Q-номер.
  // Всяко дете на panel/source получава следващия глобален номер.
  const map = {}; // id → { num, panel }
  let counter = 0;
  const walk = (node) => {
    for (const c of node.children || []) {
      counter++;
      map[c.id] = { num: counter, panel: node.name };
      if (c.type === "panel") walk(c); // рекурсия в дълбочина преди следващото дете
    }
  };
  if (tree) walk(tree);
  return map;
}

function computePanelSchedules(tree, mainIn) {
  const panels = [];
  const cnums = circuitNumbers(tree); // единствен източник на Q-номера
  const rowFor = (c) => {
    const isF = c.type === "panel";
    const threePh = isF || c.phase === "3ph";
    const Ib = nodeIb(c);
    let cosphi = 0.9;
    if (c.type === "load") cosphi = +c.cosphi || 0.9;
    else { const a = aggregate(c); const S = Math.hypot(a.Pdem, a.Qdem); cosphi = S > 0 ? a.Pdem / S : 0.9; }
    const secNum = parseSecNum(c.section) ?? routeSection(c, Ib, threePh ? 3 : 1, cosphi);
    const nC = Math.max(1, c.nCab || 1);
    const secStr = c.section || `${nC > 1 ? nC + "∥" : ""}${threePh ? 5 : 3}×${secNum}`;
    const L = c.length || 20;
    const In = c.In ?? (DEVICE_RATINGS.find((x) => x >= Ib) ?? 4000);
    const dU0 = circuitDU(Ib / nC, threePh ? 3 : 1, cosphi, secNum, L);
    const dU = dU0;
    return { id: c.id, name: c.name, poles: threePh ? "3P" : "1P", char: c.char || "C", device: c.device || "mcb", idn: c.idn || 30, lsi: In >= 630 ? lsiOf(c) : null, isFeeder: isF, section: secStr, length: L, Ib, In, dU };
  };
  const walk = (node, path, incomerIn) => {
    const rows = (node.children || []).map(rowFor);
    // Обогати всеки ред с Q-номер от circuitNumbers (единствен източник)
    rows.forEach((r) => { r.qnum = cnums[r.id] ? cnums[r.id].num : null; });
    panels.push({ name: node.name, path, incomerIn, ko: node.ko, rows });
    for (const c of node.children || []) if (c.type === "panel") walk(c, path + " / " + c.name, c.In ?? (DEVICE_RATINGS.find((x) => x >= nodeIb(c)) ?? 4000));
  };
  walk(tree, tree.name, mainIn);
  return panels;
}

function SLDModule({ ctx }) {
  const bus = ctx?.bus;
  const tree = bus?.tree || null;
  const main = { name: tree ? tree.name : "ГРТ", In: tree ? (DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 100) : 100 };
  // demo данни само за визуализацията при липса на дърво
  const demo = [
    { id: 1, name: "Осветление", poles: "1P", phase: "L1", In: 10, section: "3×1.5" },
    { id: 2, name: "Контакти", poles: "1P", phase: "L2", In: 16, section: "3×2.5" },
    { id: 3, name: "Климатици", poles: "3P", phase: "L1", In: 16, section: "5×2.5" },
    { id: 4, name: "Бойлер", poles: "1P", phase: "L3", In: 16, section: "3×2.5" },
    { id: 5, name: "Кухня", poles: "3P", phase: "L1", In: 25, section: "5×6" },
  ];

  const treeDxf = useMemo(() => { if (!tree) return null; const d = buildTreeDiagram(tree); const base = dxfFromPrims(d.prims, d.height); const tb = dxfTitleBlock(d.width || 800, d.height || 400, (ctx && ctx.bus && ctx.bus.noteMeta) || (typeof NOTE_DEFAULTS !== "undefined" ? NOTE_DEFAULTS : {}), "Еднолинейна схема"); return base.replace("0\nENDSEC", tb + "0\nENDSEC"); }, [tree]);
  const download = () => {
    if (tree) downloadFile((tree.name || "shema") + ".dxf", treeDxf, "application/dxf");
  };
  const printSvg = () => { if (typeof window !== "undefined") window.print(); };

  const flat = [];
  if (tree) {
    const walk = (n, depth) => {
      if (n.type === "load") { const In = DEVICE_RATINGS.find((x) => x >= nodeIb(n)) ?? 400; flat.push({ depth, kind: "load", name: n.name, poles: n.phase === "3ph" ? "3P" : "1P", In }); }
      else { const In = depth === 0 ? main.In : (DEVICE_RATINGS.find((x) => x >= nodeIb(n)) ?? 4000); flat.push({ depth, kind: "panel", name: n.name, poles: "3P", In, ko: n.ko }); (n.children || []).forEach((c) => walk(c, depth + 1)); }
    };
    walk(tree, 0);
  }

  const title = tree ? tree.name : main.name;

  const schedules = useMemo(() => tree ? computePanelSchedules(tree, DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 100) : [], [tree]);
  const exportSchedulesCsv = () => {
    const lines = [];
    for (const p of schedules) {
      lines.push(`Табло;${p.name};Главен;${p.incomerIn}A;Ко;${p.ko ?? ""}`);
      lines.push("Вид;Наименование;Дължина(m);Сечение;Ib(A);ΔU(%);Защитен апарат");
      for (const c of p.rows) lines.push(`${DEVICE_LABEL[c.device] || "MCB"} ${c.poles} ${["mcb", "rcbo"].includes(c.device) ? c.char : ""};${c.name};${c.length};${c.section};${fmt(c.Ib, 1)};${c.dU == null ? "-" : fmt(c.dU, 2)};${DEVICE_LABEL[c.device] || "MCB"} ${c.poles} ${["mcb", "rcbo"].includes(c.device) ? c.char : ""}${c.In}A${["rcbo", "rccb"].includes(c.device) ? " " + c.idn + "mA" : ""}`);
      lines.push("");
    }
    downloadFile("shema_tabla.csv", "\uFEFF" + lines.join("\n"), "text/csv;charset=utf-8");
  };

  const exportPanelDxf = (p) => downloadFile("shema_" + p.name.replace(/\s+/g, "_") + ".dxf", panelSldDxf(p, (ctx && ctx.bus && ctx.bus.noteMeta) || (typeof NOTE_DEFAULTS !== "undefined" ? NOTE_DEFAULTS : {})), "application/dxf");
  const exportAllPanelsDxf = () => { for (const p of schedules) exportPanelDxf(p); };

  return (
    <div className="space-y-4">
      {!tree && !rows && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Показани са примерни данни. Отвори „Товарови изчисления“ и натисни „Виж йерархичната еднолинейна схема →“, или дефинирай табло и го изпрати оттам.
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">Еднолинейна схема · {title}</h3>
            <p className="text-[11px] text-slate-400">{tree ? "йерархична · табла и подтабла" : `главен апарат Q0 · ${main.In} A · ${demo.length} изходящи групи (демо)`}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={download} className="rounded-md bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700">Свали DXF</button>
            <button onClick={printSvg} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Печат / PDF</button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-4">
          {tree ? <HierarchicalDiagram tree={tree} /> : (
            <div style={{ minWidth: Math.max(560, 96 + Math.max(0, demo.length - 1) * 104 + 60) }}>
              <SingleLineDiagram main={main} rows={demo} />
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="text-xs text-slate-600 space-y-1.5">
            <div className="font-semibold text-slate-700 mb-1">Легенда — символи по БДС EN 60617</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {[["mcb", "Прекъсвач (07-13-05)"], ["rcbo", "RCBO (прекъсвач+ДТЗ)"], ["rccb", "ДТЗ / RCCB"], ["fuse", "Предпазител (07-21-01)"], ["disconnector", "Разединител (07-13-06)"], ["switch", "Товаров ключ (07-13-07)"], ["contactor", "Контактор (07-13-09)"]].map(([t, lbl]) => (
                <div key={t} className="flex items-center gap-1.5">
                  <svg width="16" height="26" viewBox="0 0 16 26"><DeviceSVG type={t} cx={8} yTop={2} yBot={24} color="#0f172a" width={1.3} /></svg>
                  <span className="text-[11px]">{lbl}</span>
                </div>
              ))}
              <div className="flex items-center gap-1.5">
                <svg width="16" height="26" viewBox="0 0 16 26"><circle cx="8" cy="9" r="5" fill="none" stroke="#0f172a" strokeWidth="1.3" /><circle cx="8" cy="15" r="5" fill="none" stroke="#0f172a" strokeWidth="1.3" /></svg>
                <span className="text-[11px]">Трансформатор (06-04-01)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <svg width="16" height="26" viewBox="0 0 16 26"><line x1="8" y1="4" x2="8" y2="14" stroke="#0f172a" strokeWidth="1.3" /><line x1="2" y1="14" x2="14" y2="14" stroke="#0f172a" strokeWidth="1.3" /><line x1="4" y1="17.5" x2="12" y2="17.5" stroke="#0f172a" strokeWidth="1.3" /><line x1="6" y1="21" x2="10" y2="21" stroke="#0f172a" strokeWidth="1.3" /></svg>
                <span className="text-[11px]">Заземяване (02-15-01)</span>
              </div>
              <div className="flex items-center gap-1.5"><svg width="16" height="26" viewBox="0 0 16 26"><line x1="0" y1="13" x2="16" y2="13" stroke="#0f172a" strokeWidth="3" /></svg><span className="text-[11px]">Събирателна шина</span></div>
            </div>
            <div className="flex items-center gap-3 pt-1">
              {["L1", "L2", "L3"].map((p, i) => (
                <span key={p} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: PHASE_COLORS[i] }} />{p}</span>
              ))}
            </div>
          </div>
          <div className="lg:col-span-2 overflow-x-auto">
            {tree ? (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                    <th className="pb-1.5 font-medium">Табло / група</th>
                    <th className="pb-1.5 font-medium w-16">Полюси</th>
                    <th className="pb-1.5 font-medium w-16">In (A)</th>
                    <th className="pb-1.5 font-medium w-16">Ко</th>
                  </tr>
                </thead>
                <tbody>
                  {flat.map((c, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="py-1" style={{ paddingLeft: c.depth * 16 }}>
                        <span className={c.kind === "panel" ? "font-semibold text-slate-800" : "text-slate-600"}>{c.kind === "panel" ? "▸ " : "· "}{c.name}</span>
                      </td>
                      <td className="py-1 text-slate-600">{c.poles}</td>
                      <td className="py-1 font-mono text-slate-700">{c.In}</td>
                      <td className="py-1 font-mono text-slate-500">{c.kind === "panel" ? c.ko : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                    <th className="pb-1.5 font-medium w-10">№</th>
                    <th className="pb-1.5 font-medium">Група</th>
                    <th className="pb-1.5 font-medium w-14">Полюси</th>
                    <th className="pb-1.5 font-medium w-16">In (A)</th>
                    <th className="pb-1.5 font-medium">Кабел</th>
                  </tr>
                </thead>
                <tbody>
                  {demo.map((c, i) => (
                    <tr key={c.id ?? i} className="border-t border-slate-100">
                      <td className="py-1 font-mono text-slate-500">Q{c.qnum ?? (i + 1)}</td>
                      <td className="py-1 text-slate-700">{c.name}</td>
                      <td className="py-1 text-slate-600">{c.poles}</td>
                      <td className="py-1 font-mono text-slate-700">{c.In}</td>
                      <td className="py-1 text-slate-600">{c.section || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>

      {schedules.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Таблични схеми на таблата</h3>
              <p className="text-[11px] text-slate-400">{schedules.length} табла · по извод: вид, наименование, дължина, сечение, ток, пад, апарат</p>
            </div>
            <button onClick={exportAllPanelsDxf} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">DXF всички табла (таблична форма)</button>
            <button onClick={exportSchedulesCsv} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">Свали CSV</button>
          </div>
          <div className="space-y-6">
            {schedules.map((p, pi) => (
              <div key={pi}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mb-2">
                  <span className="text-sm font-semibold text-slate-800">{p.name}</span>
                  <span className="text-[11px] text-slate-500 font-mono">главен {p.incomerIn} A{p.ko != null ? ` · Ко ${p.ko}` : ""}</span>
                  <span className="text-[11px] text-slate-400">{p.path}</span>
                  <button onClick={() => exportPanelDxf(p)} className="rounded border border-teal-600 text-teal-700 px-2 py-0.5 text-[11px] hover:bg-teal-50">DXF схема</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400 bg-slate-50">
                        <th className="py-1.5 px-2 font-medium">Вид</th>
                        <th className="py-1.5 px-2 font-medium">Наименование на извода</th>
                        <th className="py-1.5 px-2 font-medium w-20 text-right">Дължина</th>
                        <th className="py-1.5 px-2 font-medium w-20">Сечение</th>
                        <th className="py-1.5 px-2 font-medium w-16 text-right">Ib (A)</th>
                        <th className="py-1.5 px-2 font-medium w-16 text-right">ΔU (%)</th>
                        <th className="py-1.5 px-2 font-medium w-24">Защ. апарат</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.rows.length === 0 ? (
                        <tr><td colSpan={7} className="py-2 px-2 text-slate-400">няма изводи</td></tr>
                      ) : p.rows.map((c, ci) => (
                        <tr key={ci} className="border-t border-slate-100">
                          <td className="py-1.5 px-2 whitespace-nowrap">{DEVICE_LABEL[c.device] || "MCB"} {c.poles}{["mcb", "rcbo"].includes(c.device) ? " " + c.char : ""}</td>
                          <td className="py-1.5 px-2 text-slate-700">{c.name}{c.isFeeder && <span className="text-teal-600"> ↳ подтабло</span>}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600">{c.length} m</td>
                          <td className="py-1.5 px-2 font-mono text-slate-700">{c.section}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600">{fmt(c.Ib, 1)}</td>
                          <td className={`py-1.5 px-2 text-right font-mono tabular-nums ${c.dU != null && c.dU > 4 ? "text-amber-600" : "text-slate-600"}`}>{c.dU == null ? "—" : fmt(c.dU, 2)}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-800">{c.lsi ? `ACB/MCCB ${c.poles} ${c.In}A · LSI Ir${c.lsi.ir} tr${c.lsi.tr}s Isd${c.lsi.isd} tsd${c.lsi.tsd}s` : `${DEVICE_LABEL[c.device] || "MCB"} ${c.poles} ${["mcb", "rcbo"].includes(c.device) ? c.char : ""}${c.In} A${["rcbo", "rccb"].includes(c.device) ? ` / ${c.idn}mA` : ""}`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed mt-4">Токът Ib е от агрегацията, сечението и дължината — от кабелния модул (или изчислени по подразбиране), падът ΔU е за зададеното сечение. Жълто ΔU означава над 4%. „Фидер" е изходящ клон към подтабло, което има и собствена таблица по-долу.</p>
        </section>
      )}
    </div>
  );
}

/* --------------------- Заместващи (бъдещи) модули -------------------- */
/* ----------------------------- Модули ------------------------------- */

/* ------------- Модул: Обяснителна записка --------------------------- */

const NOTE_DEFAULTS = {
  obekt: "Жилищна сграда", mesto: "УПИ ..., кв. ..., гр. ...", vazlojitel: "……………………",
  faza: "Технически проект", proektant: "инж. ……………………", godina: String(new Date().getFullYear()),
};

function noteHtml(meta, d) {
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const num = (v, dg = 1) => (v == null || isNaN(v)) ? "—" : Number(v).toLocaleString("bg-BG", { minimumFractionDigits: dg, maximumFractionDigits: dg });
  const nT = d.nTrafo || 1, trf = d.trafo;
  const sec = (n) => trf ? n : n - 1;
  let h = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Обяснителна записка</title><style>
    body{font-family:Cambria,Georgia,serif;font-size:11pt;color:#1a1a1a;line-height:1.55;max-width:19cm;margin:auto;padding:24px}
    h1{font-size:16pt;text-align:center;letter-spacing:.5px;margin:6pt 0}
    h2{font-size:12.5pt;color:#0b4f4a;border-bottom:1.5pt solid #0b4f4a;padding-bottom:2pt;margin:20pt 0 6pt}
    h3{font-size:11.5pt;color:#333;margin:12pt 0 4pt}
    table{border-collapse:collapse;width:100%;margin:6pt 0;font-size:10pt}
    th,td{border:.5pt solid #999;padding:3pt 5pt;text-align:left;vertical-align:top}
    th{background:#eef4f3;color:#0b4f4a}
    ul{margin:4pt 0 8pt 18pt;padding:0} li{margin:2pt 0}
    .meta{width:100%;margin:10pt 0;border:none} .meta td{border:none;padding:2pt 4pt;font-size:11pt}
    .lbl{color:#666;width:4cm} .sig{margin-top:36pt} .small{font-size:9pt;color:#666}
    .kv{text-align:center;color:#555;font-size:10pt;margin:2pt 0}
    .toc td{border:none;padding:1.5pt 4pt}
  </style></head><body>`;

  h += `<p class="kv">${esc(meta.faza)}</p><h1>ОБЯСНИТЕЛНА ЗАПИСКА</h1><p class="kv">част „Електрическа"</p>`;
  h += `<table class="meta"><tr><td class="lbl">Обект:</td><td><b>${esc(meta.obekt)}</b></td></tr>
    <tr><td class="lbl">Местоположение:</td><td>${esc(meta.mesto)}</td></tr>
    <tr><td class="lbl">Възложител:</td><td>${esc(meta.vazlojitel)}</td></tr>
    <tr><td class="lbl">Фаза:</td><td>${esc(meta.faza)}</td></tr></table>`;

  h += `<h2>Съдържание</h2><table class="toc">
    <tr><td>1.</td><td>Нормативна уредба</td></tr>
    <tr><td>2.</td><td>Основание за проектиране</td></tr>
    <tr><td>3.</td><td>Предмет на проектиране</td></tr>
    <tr><td>4.</td><td>Технически параметри</td></tr>
    <tr><td>5.</td><td>Техническо решение</td></tr>
    <tr><td>6.</td><td>Безопасност, хигиена на труда и пожарна безопасност</td></tr>
    <tr><td>7.</td><td>Количествена спецификация</td></tr>
    <tr><td>8.</td><td>Опис на чертежите</td></tr></table>`;

  h += `<h2>1. Нормативна уредба</h2><p>Проектът е разработен в съответствие със следните нормативни документи:</p><ul>
    <li>Закон за устройство на територията (ЗУТ), в сила от 31.03.2001 г.;</li>
    <li>Наредба № 3 от 09.06.2004 г. за устройството на електрическите уредби и електропроводните линии;</li>
    <li>Наредба № 1 от 27.05.2010 г. за проектиране, изграждане и поддържане на електрически уредби за ниско напрежение в сгради;</li>
    <li>Наредба № 4 от 21.05.2001 г. за обхвата и съдържанието на инвестиционните проекти;</li>
    <li>Наредба № 4 от 22.12.2010 г. за мълниезащитата на сгради, външни съоръжения и открити пространства;</li>
    <li>Наредба № 16-116 от 08.02.2008 г. за техническа експлоатация на енергообзавеждането;</li>
    <li>Наредба № РД-07-2 от 16.12.2009 г. за условията и реда за провеждането на периодично обучение и инструктаж;</li>
    <li>Наредба № 8121з-647 от 01.10.2014 г. за правилата и нормите за пожарна безопасност при експлоатация на обектите;</li>
    <li>БДС HD 60364 — Електрически уредби за ниско напрежение;</li>
    <li>БДС EN 62305 — Мълниезащита;</li>
    <li>БДС EN 60617 — Графични символи за електрически схеми;</li>
    <li>БДС EN 12464-1 — Светлина и осветление на работни места.</li></ul>`;

  h += `<h2>2. Основание за проектиране</h2><p>Настоящият технически проект по част „Електрическа" се изготвя въз основа на:</p><ul>
    <li>задание за проектиране от възложителя;</li>
    <li>архитектурно разпределение и части от другите специалности;</li>
    <li>оглед и заснемане на място;</li>
    <li>действащата нормативна уредба по т. 1.</li></ul>`;

  h += `<h2>3. Предмет на проектиране</h2><p>В проекта се третират следните електрически инсталации и уредби на обекта:</p><ul>
    ${trf ? `<li>захранване от трансформатор${nT > 1 ? "и" : ""} ${nT}× ${trf.Sr} kVA, 20/0,4 kV;</li>` : ""}
    <li>главни и разпределителни табла с йерархична схема на разпределение (${d.schedules.length} бр.);</li>
    <li>кабелни линии и връзки между таблата и към консуматорите;</li>
    <li>електрически защити от свръхток, защита при повреда и дефектнотокови защити;</li>
    <li>заземителна инсталация;</li>
    <li>мълниезащитна уредба;</li>
    <li>осветителна уредба.</li></ul>`;

  h += `<h2>4. Технически параметри</h2><table><tr><th>Параметър</th><th>Стойност</th></tr>
    ${trf ? `<tr><td>Трансформатор${nT > 1 ? "и (" + (d.parallel ? "паралелна работа" : "самостоятелна работа, секции") + ")" : ""}</td><td>${nT}× ${trf.Sr} kVA · uk ${trf.uk}% · Pk ${trf.Pcu} kW · 20/0,4 kV, Dyn5</td></tr>
    <tr><td>Натоварване на трансформатора/ите</td><td>${num((d.Sr / (nT * trf.Sr)) * 100, 0)} %</td></tr>` : ""}
    <tr><td>Инсталирана мощност P<sub>инст</sub></td><td>${num(d.Pinst)} kW</td></tr>
    <tr><td>Изчислителна мощност P<sub>р</sub></td><td>${num(d.Pr)} kW</td></tr>
    <tr><td>Пълна мощност S<sub>р</sub></td><td>${num(d.Sr)} kVA</td></tr>
    <tr><td>Изчислителен ток I<sub>р</sub></td><td>${num(d.Ir)} A</td></tr>
    <tr><td>cos φ (среден)</td><td>${num(d.cosAvg, 2)}</td></tr>
    <tr><td>Ниво на напрежение</td><td>3~400/230 V, 50 Hz</td></tr>
    <tr><td>Схема на заземяване</td><td>TN-C-S</td></tr>
    <tr><td>Ток на трифазно к.с. на главните шини I<sub>k3</sub></td><td>${num(d.rootIk3 / 1000, 2)} kA</td></tr></table>`;

  h += `<h2>5. Техническо решение</h2>`;
  if (trf) h += `<h3>5.1. Захранване и трансформатори</h3>
    <p>Обектът се захранва от ${nT > 1 ? nT + " бр. еднотипни трансформаторни машини, работещи " + (d.parallel ? "в паралел," : "самостоятелно към отделни секции,") : "трансформаторна машина"} с единична мощност ${trf.Sr} kVA, 20/0,4 kV, uk = ${trf.uk} %, загуби на късо съединение ${trf.Pcu} kW (стандартна гама по EN 50464-1 / Ecodesign). ${nT > 1 && d.parallel ? "Паралелната работа е допустима при еднакви номинални напрежения, еднакво напрежение на късо съединение и еднаква група на свързване на машините. " : ""}${nT > 1 && !d.parallel ? "При самостоятелна работа всяка машина захранва собствена секция шини; секционният апарат нормално е изключен. " : ""}Вентилацията на трансформаторните помещения се осъществява чрез естествена термодинамика през вентилационни решетки, съоръжени с мрежа против проникване на птици и гризачи. Върху вратите се поставят предупредителни табели „Внимание! Високо напрежение! Опасно за живота!". На всички изводи се поставят трайни надписи с диспечерските им наименования.</p>`;

  h += `<h3>5.${sec(2)}. Разпределителни табла</h3>
    <p>Разпределението на електрическата енергия се осъществява чрез ${d.schedules.length} бр. табла в йерархична схема. Таблата са метални или PVC, за открит/скрит монтаж, със степен на защита не по-ниска от IP40 за сухи помещения и IP54 за влажни и външни условия. Всяко табло се комплектова съгласно приложената еднолинейна схема, с резерв не по-малко от 20 % свободни модулни места. Комплектацията по изводи е, както следва:</p>`;
  for (const p of d.schedules) {
    h += `<p><b>${esc(p.name)}</b> — главен апарат ${p.incomerIn} A${p.ko != null ? `, коефициент на едновременност Ко = ${p.ko}` : ""}</p>`;
    if (p.rows.length) {
      h += `<table><tr><th>Извод</th><th>Апарат</th><th>Кабел</th><th>L, m</th><th>I<sub>b</sub>, A</th><th>ΔU, %</th></tr>`;
      for (const c of p.rows) h += `<tr><td>${esc(c.name)}</td><td>${c.lsi ? `ACB/MCCB ${c.poles} ${c.In}A, LSI: Ir=${c.lsi.ir}×In, tr=${c.lsi.tr}s, Isd=${c.lsi.isd}×Ir, tsd=${c.lsi.tsd}s` : `${esc(DEVICE_LABEL[c.device] || "MCB")} ${c.poles} ${["mcb", "rcbo"].includes(c.device) ? c.char : ""}${c.In}A${["rcbo", "rccb"].includes(c.device) ? " / " + c.idn + "mA" : ""}`}</td><td>${esc(c.section)}</td><td>${c.length}</td><td>${num(c.Ib)}</td><td>${c.dU == null ? "—" : num(c.dU, 2)}</td></tr>`;
      h += `</table>`;
    }
  }

  h += `<h3>5.${sec(3)}. Кабелни линии</h3>
    <p>Кабелите са оразмерени по продължителна токова обременимост, допустим пад на напрежение и термична устойчивост при късо съединение съгласно БДС HD 60364-5-52. Използват се кабели с медни жила и PVC/XLPE изолация, тип СВТ/NYY (или еквивалент), със сеченията, посочени в таблиците по т. 5.${sec(2)}.</p>
    <p>Полагането се извършва: открито — по перфорирани кабелни скари, укрепени по стени и тавани; скрито — в гофрирани тръби под мазилка; в земя — в изкоп с дълбочина 0,8 m, върху пласт пясък 0,10 m, с покриване с пласт пясък 0,15 m и полагане на сигнална PVC лента с надпис „Внимание! Кабел!" на половината дълбочина на изкопа. Огъването на кабелите при манипулации и при полагането им да става с радиус не по-малък от 15 пъти диаметъра им.</p>
    <p>При успоредно полагане с други кабели НН да се осигури минимално разстояние между тях 0,10 m; с водопроводи — 0,25 m; със съобщителни линии — 0,50 m. При пресичане с водопровод и канализация вертикалното светло разстояние е съответно 0,20 m и 0,15 m; по-малки разстояния се допускат при стеснени условия, но кабелите се полагат в тръба. Кабелите се полагат на разстояние най-малко 0,60 m от основите на сградите.</p>`;

  h += `<h3>5.${sec(4)}. Електрически защити и токове на късо съединение</h3>
    <p>Максималният ток на трифазно късо съединение на главните шини е I<sub>k3</sub> = ${num(d.rootIk3 / 1000, 2)} kA${nT > 1 ? " (при паралелна работа на трансформаторите)" : ""}. Изключвателната способност на всички защитни апарати е избрана I<sub>cu</sub> ≥ I<sub>k3</sub> в точката на монтажа им.</p>
    <p>Защитата от свръхток (претоварване и късо съединение) се осъществява с автоматични прекъсвачи с характеристики B/C/D по изводи, съгласно таблиците по т. 5.${sec(2)}. Апаратите с номинален ток 630 A и повече са с електронна защита с LSI настройки (дълговременна степен Ir/tr, краткозакъснителна степен Isd/tsd), посочени в таблиците; селективността спрямо подчинените нива се осигурява токово (Isd) и времево (tsd). За всяка верига са проверени: изключване при минимален ток на късо съединение (I<sub>k1</sub> ≥ I<sub>m</sub>), термична устойчивост на проводниците (S ≥ I·√t/k) и селективност между последователните нива на защита.</p>
    <p>Защитата при индиректен допир се осъществява по системата TN чрез автоматично изключване на захранването. За крайните вериги за контакти, влажни помещения и външни изводи са предвидени дефектнотокови защити с I<sub>Δn</sub> = 30 mA; за противопожарна защита на захранващи линии може да се приложи I<sub>Δn</sub> = 300 mA.</p>`;

  h += `<h3>5.${sec(5)}. Заземителна инсталация</h3>
    <p>Предвиден е околовръстен заземител (тип В по БДС EN 62305) — поцинкована стоманена лента 40/4 mm, положена на дълбочина 0,7 m на разстояние 1,0 m от основите, с обща дължина ≈ ${num(d.lps.Lr, 0)} m, и ${d.lps.earthRods.length} бр. вертикални заземителни кола 63/63/6 mm с дължина 1,5–3,0 m. Всички връзки между заземителните електроди и металната конструкция се осъществяват с болтови връзки или екзотермично заваряване, с антикорозионна защита на съединенията.</p>
    <p>Изчислителното съпротивление на заземителния контур е R = ${num(d.lps.Rearth, 2)} Ω при прието специфично съпротивление на почвата ρ = ${d.earth.rho} Ω·m. Преходното съпротивление на заземителната уредба не трябва да превишава ${d.earth.target} Ω през който и да е период на годината. Всички метални нетоководещи части, които нормално не са под напрежение, се заземяват. След изпълнението е необходимо контролно измерване на преходните съпротивления и, при несъответствие с нормативните изисквания, предприемане на мерки за подобряването им.</p>`;

  const lpsName = d.earth.lpsMode === "active" ? "мълниеприемник с изпреварващо действие (ESE)" : d.earth.lpsMode === "rods" ? "мълниеприемни пръти" : `мълниеприемна мрежа с размер на клетката ${d.lps.p.mesh}×${d.lps.p.mesh} m`;
  h += `<h3>5.${sec(6)}. Мълниезащитна уредба</h3>
    <p>Мълниезащитната уредба е проектирана въз основа на Наредба № 4 от 22.12.2010 г. за мълниезащитата на сгради, външни съоръжения и открити пространства и БДС EN 62305, за ниво на мълниезащита ${d.earth.lpl}. Защитата от пряко попадение на мълния се осъществява чрез ${lpsName}.${d.earth.lpsMode === "active" && d.lps.mast ? ` Мълниеприемникът е с време на изпреварване ${d.earth.eseDT} µs, монтиран на мачта с височина ${d.earth.mastH} m; радиусът на защитната зона е R<sub>p</sub> = ${num(d.lps.mast.Rp, 1)} m и покрива изцяло обема на обекта.` : ""}</p>
    <p>Предвидени са ${d.lps.nDown} бр. токоотвода по периметъра на сградата, електрически свързани към заземителния контур. Минималното разстояние за отделяне между елементите на мълниезащитата и металните инсталации е s = ${num(d.lps.sSep, 2)} m (k<sub>i</sub> = ${d.lps.ki}, k<sub>c</sub> = ${d.lps.kc}, k<sub>m</sub> = ${d.lps.km}). Всички метални нетоководещи части по покрива (капандури, улуци, климатични тела) се свързват към мълниеприемната система.</p>`;

  if (d.luxR && !d.luxR.error) h += `<h3>5.${sec(7)}. Осветителна уредба</h3>
    <p>Осветителната уредба е оразмерена по метода на коефициента на използване и проверена по точковия метод съгласно БДС EN 12464-1. За представително помещение „${esc(d.lux.room)}" с размери ${d.lux.length}×${d.lux.width} m, при целева поддържана осветеност ${d.lux.target} lx и коефициент на поддръжка MF = ${d.lux.mf}, са предвидени ${d.luxR.nFix} бр. осветителни тела${d.luxActive ? ` тип „${esc(d.luxActive.name)}" (${d.luxActive.lumens} lm / ${d.luxActive.watts} W)` : ""} с обща инсталирана мощност ${num(d.luxR.totalP, 0)} W (${num(d.luxR.density, 1)} W/m²). Управлението на осветлението е с ключове по места; за общите части може да се предвиди управление със сензори за присъствие. Предвижда се и евакуационно осветление съгласно изискванията на Наредба № 8121з-647/2014 г., където е приложимо.</p>`;

  // Система на заземяване
  const earthSys = (meta.earthSystem && EARTH_SYSTEMS[meta.earthSystem]) || EARTH_SYSTEMS["TN-C-S"];
  h += `<h2>5.${d.pvSnap ? "4" : d.compData ? "3" : "2"} Заземяване и система на защита</h2>
  <p>Инсталацията е изпълнена по система <b>${esc(meta.earthSystem || "TN-C-S")}</b> — ${esc(earthSys.desc)}.</p>
  <table><tr><th>Параметър</th><th>Стойност / Изискване</th></tr>
  <tr><td>Система на заземяване</td><td>${esc(meta.earthSystem || "TN-C-S")}</td></tr>
  <tr><td>PE проводник</td><td>${esc(earthSys.peMin)} от фазовото сечение (IEC 60364-5-54 §543)</td></tr>
  <tr><td>Уравняване на потенциалите</td><td>ГУШ ${(() => { let mx = 16; const w2 = (n2) => { for (const ch of n2.children || []) { const sn = parseSecNum(ch.section || ""); if (sn) { const pe = sn <= 16 ? sn : sn <= 35 ? 16 : sn / 2; mx = Math.max(mx, pe); } if (ch.type === "panel") w2(ch); } }; if (d.tree) w2(d.tree); return calcEquipotential(mx).gush; })()} mm² Cu — свързва: PE шина на ГРТ, водопровод, отоплителна система, газ (след изол. вложка), строителни конструкции, мълниезащитно заземяване. ДУШ: 2,5 mm² (защитен) / 4 mm² (незащитен); баня — 4 mm²</td></tr>
  <tr><td>Преходно съпротивление на заземлението</td><td>≤ ${esc(String(d.earth.target))} Ω</td></tr>
  ${earthSys.rcd ? "<tr><td>ДТЗ</td><td>Задължителни за контактни вериги (30 mA) и влажни помещения</td></tr>" : ""}
  ${meta.earthSystem === "TT" ? "<tr><td>TT мрежа — условие</td><td>RA · IA ≤ 50 V (RA = заземление на открити проводими части)</td></tr>" : ""}
  </table>`;

  // Средно напрежение 20 kV (при наличие на данни от MV модула)
  if (d.mvData && d.mvData.r) {
    const mv = d.mvData;
    h += `<h2>5.9 Съоръжения средно напрежение 20 kV</h2>
    <p>Обектът се захранва на страна средно напрежение ${esc(String(mv.inp.Un))} kV чрез ${mv.inp.nTrafo > 1 ? mv.inp.nTrafo + " броя трансформаторни машини по " : "трансформаторна машина "}${esc(String(mv.inp.Sr))} kVA. Разпределителната уредба СрН е изпълнена с КРУ тип ${esc(mv.inp.kruType)} в конфигурация: вход (IM)${mv.inp.nTrafo >= 2 ? ", секциониране" : ""} и ${mv.inp.nTrafo} бр. защита трансформатор (QM) със стопяеми предпазители ${esc(String(mv.r.fuse))} A.</p>
    <table><tr><th>Параметър</th><th>Стойност</th></tr>
    <tr><td>Номинален ток страна ${esc(String(mv.inp.Un))} kV</td><td>${num(mv.r.I_mv, 1)} A</td></tr>
    <tr><td>Номинален ток страна 0,4 kV</td><td>${num(mv.r.I_lv, 0)} A</td></tr>
    <tr><td>Ток на КС страна СрН</td><td>${num(mv.r.Ik_mv / 1000, 2)} kA</td></tr>
    <tr><td>Ток на КС на шини НН</td><td>${num(mv.r.Ik_lv / 1000, 1)} kA</td></tr>
    <tr><td>Кабелна линия 20 kV</td><td>${esc(mv.inp.cableType)} 3×1×${esc(String(mv.inp.cableSec))} mm², L = ${esc(String(mv.inp.cableLen))} m</td></tr>
    <tr><td>Релейна защита МТЗ (51) / ТО (50)</td><td>I&gt; = ${esc(String(mv.r.I_pickup51))} A (0,5–1 s) · I&gt;&gt; = ${esc(String(mv.r.I_pickup50))} A (0,1 s)</td></tr>
    <tr><td>Заземяване на ТП</td><td>R ≤ 4 Ω (общо защитно и работно, Наредба №3 чл. 316)</td></tr>
    </table>
    <p>Кабелите 20 kV завършват с кабелни глави тип POLT 24D/1XI (закрит) / POLT 24D/1XO (открит монтаж) или екранирани кабелни адаптори при подвързване в КРУ. Преди въвеждане в експлоатация — изпитване с повишено напрежение и протокол.</p>`;
  }

  h += `<h2>6. Безопасност, хигиена на труда и пожарна безопасност</h2>
    <p>При изпълнението на изкопните и електромонтажните работи да се спазват стриктно Правилникът за безопасност и здраве при работа по електрообзавеждането с напрежение до 1000 V, Наредба № РД-07-2/2009 г. и всички действащи в момента нормативни документи, отнасящи се за този вид строителство.</p>
    <p><b>Възможни опасности при изпълнението:</b></p><ul>
    <li>прекъсване на съществуващи силови и съобщителни кабели и други комуникации;</li>
    <li>падане в изкоп, срутване на земни маси;</li>
    <li>попадане под напрежение;</li>
    <li>работа на височина при полагане по скари и монтаж на осветителни тела и мълниезащита.</li></ul>
    <p><b>За предотвратяване на тези и други опасности се предвиждат следните мероприятия:</b></p><ul>
    <li>преди започване на изкопните работи се уведомяват всички дружества, които имат в близост подземни съоръжения, с оглед установяване на точното им разположение;</li>
    <li>на разстояние под 0,4 m до съществуващ кабел да се копае само с лопата; използването на машини за изкопни работи се допуска само на места, където няма подземни съоръжения;</li>
    <li>при откриване на тръбопроводи и други подобни работата се прекратява и се уведомява отговорният ръководител;</li>
    <li>изкопите се ограждат, поставят се предупредителни знаци, а при необходимост нощем — сигнални светлини; на местата за преминаване се осигуряват мостчета с парапет за пешеходци;</li>
    <li>при ръчно полагане на кабели на всеки работник да се пада част от кабела с маса не по-голяма от 34 kg за мъже и 20 kg за жени при продължителност на работата до 4 часа дневно; работниците да са снабдени с брезентови ръкавици;</li>
    <li>работите по присъединяването към действащи уредби да се извършват само с наряд, при изключено напрежение и след допускане от съответните лица от персонала на експлоатационното дружество;</li>
    <li>изпитването на кабели с повишено напрежение да се извършва с наряд от най-малко двама души, единият от които с не по-ниска от IV квалификационна група, а другият — не по-ниска от III;</li>
    <li>за предпазване от пожар кабелите НН са защитени с автоматични прекъсвачи; помещенията с електрообзавеждане се оборудват с пожарогасители;</li>
    <li>защита от влиянието на електромагнитни полета не се предвижда;</li>
    <li>върху вратите на електрическите помещения се монтират предупредителни табели „Внимание! Високо напрежение! Опасно за живота!".</li></ul>
    <p><b>Преди въвеждане в експлоатация да се провери:</b></p><ul>
    <li>токовата връзка на силовите и оперативните вериги;</li>
    <li>закрепването на всички апарати и съоръжения;</li>
    <li>притягането на заземителните болтове на всички съоръжения.</li></ul>
    <p><b>Да се измери, с издаване на протоколи:</b></p><ul>
    <li>изолационното съпротивление на кабелите;</li>
    <li>преходното съпротивление на заземителния контур;</li>
    <li>импедансът на контура „фаза–защитен проводник" и времето за изключване на защитите;</li>
    <li>задействането на дефектнотоковите защити с изпитвателен бутон и уред.</li></ul>
    <p><b>След въвеждане в експлоатация:</b></p><ul>
    <li>периодични проверки и почистване на съоръженията в срокове, определени с вътрешни инструкции;</li>
    <li>ежегодно измерване на преходното съпротивление на заземителния контур;</li>
    <li>периодично измерване на изолационното съпротивление съгласно Наредба № 16-116 от 08.02.2008 г.</li></ul>`;

  h += `<h2>7. Количествена спецификация</h2><table><tr><th>№</th><th>Наименование</th><th>Мярка</th><th>К-во</th></tr>`;
  d.boq.forEach((it, i) => { h += `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td>${it.unit}</td><td>${it.qty}</td></tr>`; });
  h += `</table><p class="small">Количествата са изчислени от въведените данни; монтажните дейности, дребният крепежен материал и резервите се допълват от проектанта.</p>`;

  // C2: ФЕЦ раздел (само ако има pvSnap)
  if (d.pvSnap) {
    const pv = d.pvSnap;
    h += `<h2>5.2 Фотоволтаична централа (ФЕЦ)</h2>
    <table><tr><th>Параметър</th><th>Стойност</th></tr>
    <tr><td>Инсталирана DC мощност</td><td>${num(pv.r.pDC, 1)} kWp</td></tr>
    <tr><td>Брой панели</td><td>${pv.r.nPanels} бр.</td></tr>
    <tr><td>Прогнозен годишен добив</td><td>${num(pv.r.eYear / 1000, 1)} MWh/год.</td></tr>
    <tr><td>DC/AC съотношение</td><td>${num(pv.r.ratio, 2)}</td></tr>
    <tr><td>DC кабел (соларен)</td><td>2×1×${pv.r.sec} mm²</td></tr>
    <tr><td>DC ток (1,25×Isc)</td><td>${num(pv.r.Idc, 1)} A</td></tr>
    <tr><td>ΔU DC</td><td>${num(pv.r.dUp, 2)} %</td></tr>
    <tr><td colspan="2" style="background:#f8f8f8;font-weight:600">AC страна</td></tr>
    <tr><td>AC ток (сумарна изходна мощност)</td><td>${pv.r.acI ? num(pv.r.acI, 1) + " A" : "—"}</td></tr>
    <tr><td>AC кабел инвертор → РТ ФЕЦ</td><td>${pv.r.acSec ? "3×" + pv.r.acSec + " mm² NYY/НAYY" : "—"}</td></tr>
    <tr><td>AC предпазител</td><td>${pv.r.acIn ? pv.r.acIn + " A" : "—"}</td></tr>
    <tr><td>ΔU AC</td><td>${pv.r.acDrop ? num(pv.r.acDrop, 2) + " %" : "—"}</td></tr>
    </table>`;
  }

  // C3: Компенсация на реактивна мощност (само ако е записана в проекта)
  if (d.compData && d.compData.Qinst > 0) {
    const cd = d.compData;
    h += `<h2>5.${d.pvSnap ? "3" : "2"} Компенсация на реактивна мощност</h2>
    <p>За подобряване на енергийната ефективност на инсталацията е предвидена автоматична кондензаторна батерия за компенсация на реактивната мощност.</p>
    <table><tr><th>Параметър</th><th>Стойност</th></tr>
    <tr><td>Мощност на батерията</td><td>${cd.Qinst} kvar</td></tr>
    <tr><td>Стъпала</td><td>${cd.nSteps} × ${cd.step} kvar</td></tr>
    <tr><td>Тип</td><td>${cd.compHarm ? "Дроселни (детюниране p=7%, защита до 4-та хармоника)" : "Стандартни кондензаторни"}</td></tr>
    <tr><td>Ток Ic</td><td>${num(cd.Ic, 1)} A</td></tr>
    <tr><td>Захранващ апарат</td><td>${cd.Inc} A (≥1,5×Ic)</td></tr>
    <tr><td>Захранващ кабел</td><td>NYY 3×${cd.secC}</td></tr>
    </table>
    <p class="small">Автоматичният регулатор управлява стъпалата за поддържане на зададения целеви cos φ при промяна на товара.</p>`;
  }

  // C3: Автоматичен опис на чертежите с номерация по Наредба №4/2001
  const drawings = [];
  drawings.push({ nm: `Ситуационен план — заземителна инсталация и мълниезащитна уредба — ${esc(meta.obekt)}`, sc: "1:250" });
  d.schedules.forEach((p, i) => { drawings.push({ nm: `Еднолинейна схема — ${esc(p.name)}`, sc: "—" }); });
  drawings.push({ nm: "Еднолинейна схема на разпределение (йерархична)", sc: "—" });
  if (d.hasInstPlan) drawings.push({ nm: "Инсталационен план — силова и осветителна инсталация", sc: "1:50" });
  if (d.pvSnap) drawings.push({ nm: "Ситуационна схема на ФЕЦ", sc: "1:250" });
  const total = drawings.length;
  h += `<h2>8. Опис на чертежите</h2><table><tr><th>№</th><th>Наименование на чертежа</th><th>Мащаб</th><th>Чертеж №</th></tr>`;
  drawings.forEach((dr, i) => { h += `<tr><td>${i + 1}</td><td>${dr.nm}</td><td>${dr.sc}</td><td>${i + 1}/${total}</td></tr>`; });
  h += `</table>`;

  h += `<div class="sig"><table class="meta"><tr><td class="lbl">Проектант:</td><td>${esc(meta.proektant)} ............................</td></tr></table></div>`;
  h += `<p class="small">Записката е генерирана автоматично от ЕЛЕКТРО·ПРОЕКТ на база въведените данни, ${esc(meta.godina)} г. Числените стойности подлежат на проверка от проектанта.</p>`;
  return h + `</body></html>`;
}

/* ------------- Модул: ФЕЦ (стрингове, DC кабели, добив) ------------- */

// Каталог соларни панели — 50 модела (типови данни по продуктови листове на сериите)
const PANEL_CATALOG = [
  // JA Solar
  { mk: "JA Solar", name: "JAM54S30-410/MR", pWp: 410, voc: 37.4, vmp: 31.5, imp: 13.02, isc: 13.87, beta: -0.275, panL: 1.722, panW: 1.134 },
  { mk: "JA Solar", name: "JAM54S30-420/GR", pWp: 420, voc: 37.8, vmp: 31.9, imp: 13.17, isc: 14.0, beta: -0.275, panL: 1.722, panW: 1.134 },
  { mk: "JA Solar", name: "JAM54D40-435/MB (bifacial N)", pWp: 435, voc: 38.9, vmp: 32.6, imp: 13.35, isc: 14.1, beta: -0.26, panL: 1.722, panW: 1.134 },
  { mk: "JA Solar", name: "JAM72S30-540/MR", pWp: 540, voc: 49.5, vmp: 41.64, imp: 12.97, isc: 13.86, beta: -0.275, panL: 2.278, panW: 1.134 },
  { mk: "JA Solar", name: "JAM72S30-550/MR", pWp: 550, voc: 49.9, vmp: 41.96, imp: 13.11, isc: 14.0, beta: -0.275, panL: 2.278, panW: 1.134 },
  { mk: "JA Solar", name: "JAM72D30-555/GB (bifacial)", pWp: 555, voc: 50.1, vmp: 42.1, imp: 13.19, isc: 14.05, beta: -0.275, panL: 2.278, panW: 1.134 },
  { mk: "JA Solar", name: "JAM72D40-575/MB (N-type)", pWp: 575, voc: 51.2, vmp: 43.0, imp: 13.38, isc: 14.2, beta: -0.25, panL: 2.278, panW: 1.134 },
  // Jinko
  { mk: "Jinko", name: "Tiger Neo 54HL4R-B 425W", pWp: 425, voc: 38.2, vmp: 32.0, imp: 13.29, isc: 14.06, beta: -0.25, panL: 1.722, panW: 1.134 },
  { mk: "Jinko", name: "Tiger Neo 54HL4R-B 440W", pWp: 440, voc: 38.8, vmp: 32.5, imp: 13.54, isc: 14.23, beta: -0.25, panL: 1.762, panW: 1.134 },
  { mk: "Jinko", name: "Tiger Pro 72HC 545W", pWp: 545, voc: 49.5, vmp: 40.9, imp: 13.33, isc: 14.03, beta: -0.28, panL: 2.274, panW: 1.134 },
  { mk: "Jinko", name: "Tiger Pro 72HC 550W", pWp: 550, voc: 49.62, vmp: 40.9, imp: 13.44, isc: 14.19, beta: -0.28, panL: 2.274, panW: 1.134 },
  { mk: "Jinko", name: "Tiger Neo 72HL4 570W (N)", pWp: 570, voc: 51.3, vmp: 42.8, imp: 13.32, isc: 14.1, beta: -0.25, panL: 2.278, panW: 1.134 },
  { mk: "Jinko", name: "Tiger Neo 72HL4 575W (N)", pWp: 575, voc: 51.5, vmp: 43.06, imp: 13.36, isc: 14.17, beta: -0.25, panL: 2.278, panW: 1.134 },
  { mk: "Jinko", name: "Tiger Neo 72HL4 580W (N)", pWp: 580, voc: 51.7, vmp: 43.2, imp: 13.43, isc: 14.23, beta: -0.25, panL: 2.278, panW: 1.134 },
  // LONGi
  { mk: "LONGi", name: "LR5-54HPH-425M (Hi-MO5)", pWp: 425, voc: 37.9, vmp: 31.9, imp: 13.33, isc: 14.06, beta: -0.265, panL: 1.722, panW: 1.134 },
  { mk: "LONGi", name: "LR5-54HTH-430M (Hi-MO6)", pWp: 430, voc: 38.6, vmp: 32.4, imp: 13.27, isc: 14.0, beta: -0.26, panL: 1.722, panW: 1.134 },
  { mk: "LONGi", name: "LR5-72HPH-540M (Hi-MO5)", pWp: 540, voc: 49.2, vmp: 41.35, imp: 13.06, isc: 13.85, beta: -0.265, panL: 2.278, panW: 1.134 },
  { mk: "LONGi", name: "LR5-72HPH-550M (Hi-MO5)", pWp: 550, voc: 49.8, vmp: 41.95, imp: 13.11, isc: 13.98, beta: -0.265, panL: 2.278, panW: 1.134 },
  { mk: "LONGi", name: "LR5-72HTH-580M (Hi-MO6)", pWp: 580, voc: 51.6, vmp: 43.65, imp: 13.29, isc: 14.05, beta: -0.26, panL: 2.278, panW: 1.134 },
  { mk: "LONGi", name: "LR7-72HGD-590M (Hi-MO X6, bifacial)", pWp: 590, voc: 52.0, vmp: 43.9, imp: 13.44, isc: 14.15, beta: -0.26, panL: 2.278, panW: 1.134 },
  // Trina
  { mk: "Trina", name: "Vertex S+ 425W (NEG9R)", pWp: 425, voc: 42.8, vmp: 35.6, imp: 11.94, isc: 12.62, beta: -0.24, panL: 1.762, panW: 1.134 },
  { mk: "Trina", name: "Vertex S+ 440W (NEG9R)", pWp: 440, voc: 43.4, vmp: 36.1, imp: 12.19, isc: 12.86, beta: -0.24, panL: 1.762, panW: 1.134 },
  { mk: "Trina", name: "Vertex 550W (DE19)", pWp: 550, voc: 49.7, vmp: 41.7, imp: 13.2, isc: 14.0, beta: -0.26, panL: 2.384, panW: 1.096 },
  { mk: "Trina", name: "Vertex 555W (DE19)", pWp: 555, voc: 49.9, vmp: 41.9, imp: 13.25, isc: 14.05, beta: -0.26, panL: 2.384, panW: 1.096 },
  { mk: "Trina", name: "Vertex N 590W (NEG19RC)", pWp: 590, voc: 52.3, vmp: 43.9, imp: 13.44, isc: 14.2, beta: -0.24, panL: 2.384, panW: 1.134 },
  { mk: "Trina", name: "Vertex 660W (DE21)", pWp: 660, voc: 45.9, vmp: 38.1, imp: 17.32, isc: 18.47, beta: -0.26, panL: 2.384, panW: 1.303 },
  // Canadian Solar
  { mk: "Canadian Solar", name: "HiKu6 CS6W-545MS", pWp: 545, voc: 49.8, vmp: 41.7, imp: 13.07, isc: 13.92, beta: -0.26, panL: 2.266, panW: 1.134 },
  { mk: "Canadian Solar", name: "HiKu6 CS6W-550MS", pWp: 550, voc: 49.9, vmp: 41.9, imp: 13.13, isc: 14.0, beta: -0.26, panL: 2.266, panW: 1.134 },
  { mk: "Canadian Solar", name: "HiKu6 CS6W-555MS", pWp: 555, voc: 50.1, vmp: 42.1, imp: 13.18, isc: 14.08, beta: -0.26, panL: 2.266, panW: 1.134 },
  { mk: "Canadian Solar", name: "HiKu7 CS7N-650MS", pWp: 650, voc: 45.0, vmp: 37.9, imp: 17.16, isc: 18.39, beta: -0.26, panL: 2.384, panW: 1.303 },
  { mk: "Canadian Solar", name: "HiKu7 CS7N-655MS", pWp: 655, voc: 45.2, vmp: 38.1, imp: 17.2, isc: 18.45, beta: -0.26, panL: 2.384, panW: 1.303 },
  { mk: "Canadian Solar", name: "TOPHiKu6 CS6W-575T (N)", pWp: 575, voc: 51.4, vmp: 43.1, imp: 13.35, isc: 14.1, beta: -0.25, panL: 2.278, panW: 1.134 },
  // Risen
  { mk: "Risen", name: "RSM110-8-545M", pWp: 545, voc: 49.6, vmp: 41.5, imp: 13.14, isc: 13.95, beta: -0.27, panL: 2.384, panW: 1.096 },
  { mk: "Risen", name: "RSM110-8-550M", pWp: 550, voc: 49.8, vmp: 41.7, imp: 13.19, isc: 14.02, beta: -0.27, panL: 2.384, panW: 1.096 },
  { mk: "Risen", name: "Titan RSM132-8-660M", pWp: 660, voc: 46.0, vmp: 38.2, imp: 17.28, isc: 18.4, beta: -0.26, panL: 2.384, panW: 1.303 },
  // Astronergy
  { mk: "Astronergy", name: "Astro 5 CHSM72M 550W", pWp: 550, voc: 49.9, vmp: 41.8, imp: 13.16, isc: 14.0, beta: -0.26, panL: 2.278, panW: 1.134 },
  { mk: "Astronergy", name: "Astro N5 CHSM72N 570W", pWp: 570, voc: 51.2, vmp: 42.9, imp: 13.29, isc: 14.08, beta: -0.25, panL: 2.278, panW: 1.134 },
  { mk: "Astronergy", name: "Astro N7s 445W (54 кл.)", pWp: 445, voc: 39.0, vmp: 32.7, imp: 13.61, isc: 14.3, beta: -0.25, panL: 1.762, panW: 1.134 },
  // Suntech
  { mk: "Suntech", name: "STP440-B72/Pnh+", pWp: 440, voc: 48.8, vmp: 41.0, imp: 10.74, isc: 11.47, beta: -0.27, panL: 2.096, panW: 1.040 },
  { mk: "Suntech", name: "STP545-C72/Vmh", pWp: 545, voc: 49.7, vmp: 41.6, imp: 13.1, isc: 13.95, beta: -0.27, panL: 2.274, panW: 1.134 },
  // Q CELLS
  { mk: "Q CELLS", name: "Q.PEAK DUO ML-G11S 410W", pWp: 410, voc: 37.1, vmp: 31.3, imp: 13.1, isc: 13.86, beta: -0.27, panL: 1.722, panW: 1.134 },
  { mk: "Q CELLS", name: "Q.PEAK DUO XL-G11.3 585W", pWp: 585, voc: 52.0, vmp: 43.7, imp: 13.39, isc: 14.12, beta: -0.26, panL: 2.416, panW: 1.134 },
  // Други
  { mk: "Други", name: "DAS Solar DAS-DH108NA 425W (N)", pWp: 425, voc: 38.3, vmp: 32.1, imp: 13.24, isc: 14.0, beta: -0.25, panL: 1.722, panW: 1.134 },
  { mk: "Други", name: "DAS Solar DAS-DH144PA 550W", pWp: 550, voc: 49.9, vmp: 41.9, imp: 13.13, isc: 14.0, beta: -0.26, panL: 2.278, panW: 1.134 },
  { mk: "Други", name: "TW Solar TWMND-72HD 570W (N)", pWp: 570, voc: 51.1, vmp: 42.8, imp: 13.32, isc: 14.1, beta: -0.25, panL: 2.278, panW: 1.134 },
  { mk: "Други", name: "Ulica UL-550M-144", pWp: 550, voc: 49.85, vmp: 41.8, imp: 13.16, isc: 14.0, beta: -0.27, panL: 2.278, panW: 1.134 },
  { mk: "Други", name: "AKCOME SK7612M 550W", pWp: 550, voc: 49.9, vmp: 41.85, imp: 13.14, isc: 13.98, beta: -0.27, panL: 2.278, panW: 1.134 },
  { mk: "Други", name: "Seraphim SRP-550-BMB-HV", pWp: 550, voc: 49.75, vmp: 41.7, imp: 13.19, isc: 14.02, beta: -0.27, panL: 2.278, panW: 1.134 },
  { mk: "Други", name: "ZNShine ZXM7-SHLD144 545W", pWp: 545, voc: 49.6, vmp: 41.5, imp: 13.13, isc: 13.96, beta: -0.27, panL: 2.274, panW: 1.134 },
  { mk: "Други", name: "Yingli YLM 550W (144 кл.)", pWp: 550, voc: 49.8, vmp: 41.75, imp: 13.17, isc: 14.0, beta: -0.27, panL: 2.278, panW: 1.134 },
];

// Каталог мрежови инвертори — 50 модела (типови данни)
const INVERTER_CATALOG = [
  // Huawei
  { mk: "Huawei", name: "SUN2000-5KTL-M1", invKw: 5, vMax: 1100, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 13.5 },
  { mk: "Huawei", name: "SUN2000-6KTL-M1", invKw: 6, vMax: 1100, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 13.5 },
  { mk: "Huawei", name: "SUN2000-8KTL-M1", invKw: 8, vMax: 1100, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 13.5 },
  { mk: "Huawei", name: "SUN2000-10KTL-M1", invKw: 10, vMax: 1080, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 13.5 },
  { mk: "Huawei", name: "SUN2000-12KTL-M5", invKw: 12, vMax: 1100, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 16 },
  { mk: "Huawei", name: "SUN2000-15KTL-M5", invKw: 15, vMax: 1100, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 16 },
  { mk: "Huawei", name: "SUN2000-20KTL-M5", invKw: 20, vMax: 1100, mpptLo: 140, mpptHi: 980, nMppt: 2, iMpptMax: 16 },
  { mk: "Huawei", name: "SUN2000-30KTL-M3", invKw: 30, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 4, iMpptMax: 26 },
  { mk: "Huawei", name: "SUN2000-50KTL-M3", invKw: 50, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 5, iMpptMax: 26 },
  { mk: "Huawei", name: "SUN2000-100KTL-M1", invKw: 100, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 10, iMpptMax: 26 },
  { mk: "Huawei", name: "SUN2000-115KTL-M2", invKw: 115, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 10, iMpptMax: 26 },
  // Sungrow
  { mk: "Sungrow", name: "SG5.0RT", invKw: 5, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 12.5 },
  { mk: "Sungrow", name: "SG8.0RT", invKw: 8, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 12.5 },
  { mk: "Sungrow", name: "SG10RT", invKw: 10, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 12.5 },
  { mk: "Sungrow", name: "SG15RT", invKw: 15, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 16 },
  { mk: "Sungrow", name: "SG20RT", invKw: 20, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 16 },
  { mk: "Sungrow", name: "SG33CX", invKw: 33, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 3, iMpptMax: 26 },
  { mk: "Sungrow", name: "SG50CX", invKw: 50, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 5, iMpptMax: 26 },
  { mk: "Sungrow", name: "SG110CX", invKw: 110, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 9, iMpptMax: 26 },
  { mk: "Sungrow", name: "SG125CX-P2", invKw: 125, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 12, iMpptMax: 30 },
  // GoodWe
  { mk: "GoodWe", name: "GW6K-DT", invKw: 6, vMax: 1000, mpptLo: 180, mpptHi: 850, nMppt: 2, iMpptMax: 12.5 },
  { mk: "GoodWe", name: "GW10KT-DT", invKw: 10, vMax: 1000, mpptLo: 180, mpptHi: 850, nMppt: 2, iMpptMax: 12.5 },
  { mk: "GoodWe", name: "GW15KT-DT", invKw: 15, vMax: 1000, mpptLo: 200, mpptHi: 850, nMppt: 2, iMpptMax: 16 },
  { mk: "GoodWe", name: "GW25K-MT", invKw: 25, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 3, iMpptMax: 27 },
  { mk: "GoodWe", name: "GW50K-MT", invKw: 50, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 4, iMpptMax: 30 },
  { mk: "GoodWe", name: "GW100K-HT", invKw: 100, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 10, iMpptMax: 26 },
  // Fronius
  { mk: "Fronius", name: "Symo 8.2-3-M", invKw: 8.2, vMax: 1000, mpptLo: 270, mpptHi: 800, nMppt: 2, iMpptMax: 27 },
  { mk: "Fronius", name: "Symo 10.0-3-M", invKw: 10, vMax: 1000, mpptLo: 270, mpptHi: 800, nMppt: 2, iMpptMax: 27 },
  { mk: "Fronius", name: "Symo 15.0-3-M", invKw: 15, vMax: 1000, mpptLo: 320, mpptHi: 800, nMppt: 2, iMpptMax: 33 },
  { mk: "Fronius", name: "Symo 20.0-3-M", invKw: 20, vMax: 1000, mpptLo: 420, mpptHi: 800, nMppt: 2, iMpptMax: 33 },
  { mk: "Fronius", name: "Symo GEN24 10.0 Plus", invKw: 10, vMax: 1000, mpptLo: 65, mpptHi: 800, nMppt: 2, iMpptMax: 25 },
  { mk: "Fronius", name: "Tauro 50-3-D", invKw: 50, vMax: 1000, mpptLo: 400, mpptHi: 870, nMppt: 3, iMpptMax: 43 },
  // SMA
  { mk: "SMA", name: "Sunny Tripower 8.0", invKw: 8, vMax: 1000, mpptLo: 260, mpptHi: 800, nMppt: 2, iMpptMax: 20 },
  { mk: "SMA", name: "Sunny Tripower 10.0", invKw: 10, vMax: 1000, mpptLo: 260, mpptHi: 800, nMppt: 2, iMpptMax: 20 },
  { mk: "SMA", name: "Sunny Tripower 25000TL", invKw: 25, vMax: 1000, mpptLo: 390, mpptHi: 800, nMppt: 2, iMpptMax: 33 },
  { mk: "SMA", name: "Sunny Tripower CORE1 50", invKw: 50, vMax: 1000, mpptLo: 500, mpptHi: 800, nMppt: 6, iMpptMax: 20 },
  { mk: "SMA", name: "Sunny Tripower CORE2 110", invKw: 110, vMax: 1100, mpptLo: 500, mpptHi: 1000, nMppt: 12, iMpptMax: 26 },
  // Solis
  { mk: "Solis", name: "S5-GR3P10K", invKw: 10, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 12.5 },
  { mk: "Solis", name: "S5-GR3P15K", invKw: 15, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 16 },
  { mk: "Solis", name: "S5-GC25K", invKw: 25, vMax: 1100, mpptLo: 180, mpptHi: 1000, nMppt: 3, iMpptMax: 26 },
  { mk: "Solis", name: "S5-GC50K", invKw: 50, vMax: 1100, mpptLo: 180, mpptHi: 1000, nMppt: 5, iMpptMax: 26 },
  { mk: "Solis", name: "S5-GC110K", invKw: 110, vMax: 1100, mpptLo: 180, mpptHi: 1000, nMppt: 9, iMpptMax: 26 },
  // Growatt
  { mk: "Growatt", name: "MOD 10KTL3-X", invKw: 10, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 13.5 },
  { mk: "Growatt", name: "MOD 15KTL3-X", invKw: 15, vMax: 1100, mpptLo: 160, mpptHi: 1000, nMppt: 2, iMpptMax: 16 },
  { mk: "Growatt", name: "MAC 30KTL3-X LV", invKw: 30, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 3, iMpptMax: 26 },
  { mk: "Growatt", name: "MAX 100KTL3 LV", invKw: 100, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 10, iMpptMax: 26 },
  // Други
  { mk: "Други", name: "Deye SUN-12K-G05", invKw: 12, vMax: 1000, mpptLo: 160, mpptHi: 850, nMppt: 2, iMpptMax: 26 },
  { mk: "Други", name: "Deye SUN-50K-G03", invKw: 50, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 4, iMpptMax: 26 },
  { mk: "Други", name: "Solax X3-PRO 15K G2", invKw: 15, vMax: 1100, mpptLo: 160, mpptHi: 980, nMppt: 2, iMpptMax: 16 },
  { mk: "Други", name: "Solax X3-FORTH 100K", invKw: 100, vMax: 1100, mpptLo: 180, mpptHi: 1000, nMppt: 9, iMpptMax: 26 },
  { mk: "Други", name: "Sofar 11KTLX-G3", invKw: 11, vMax: 1100, mpptLo: 160, mpptHi: 960, nMppt: 2, iMpptMax: 13 },
  { mk: "Други", name: "Sofar 110KTLX-G4", invKw: 110, vMax: 1100, mpptLo: 180, mpptHi: 1000, nMppt: 9, iMpptMax: 26 },
  { mk: "Други", name: "Kstar BluE-G 50KT", invKw: 50, vMax: 1100, mpptLo: 180, mpptHi: 1000, nMppt: 5, iMpptMax: 26 },
];

// Еднолинейна схема на ФЕЦ (DC+AC) → DXF
function pvDxf(inp, r) {
  const e = [];
  const L = (x1, y1, x2, y2) => e.push(["L", x1, y1, x2, y2]);
  const T = (x, y, h, s) => e.push(["T", x, y, h, s]);
  const R = (x, y, w, hh) => { L(x, y, x + w, y); L(x + w, y, x + w, y + hh); L(x + w, y + hh, x, y + hh); L(x, y + hh, x, y); };
  let y = 0;
  T(0, 92, 3, `ФЕЦ ${fmt(r.pDC, 1)} kWp · ${inp.nStr} стринга × ${inp.perStr} панела · инвертор ${inp.invKw} kW`);
  // стрингове (представително по MPPT)
  const nShow = Math.min(inp.nMppt, 6);
  for (let i = 0; i < nShow; i++) {
    y = 80 - i * 12;
    R(0, y - 3, 10, 6); T(1, y - 1, 2, `${r.mppts[i] ? r.mppts[i].ns : 1}×стринг`);
    L(10, y, 20, y);
    if (r.mppts[i] && r.mppts[i].fuses) { R(20, y - 1.5, 6, 3); T(20.5, y + 2.5, 1.8, "gPV"); L(26, y, 32, y); } else L(20, y, 32, y);
    L(32, y, 34, y - 3); L(35, y, 40, y); // DC разединител
    T(33, y + 2.5, 1.8, "Q DC");
  }
  R(40, 20, 22, 68); T(43, 82, 2.5, "ИНВЕРТОР"); T(43, 78, 2.2, `${inp.invKw} kW · ${inp.nMppt} MPPT`);
  T(43, 74, 2, "SPD DC T1+T2"); T(43, 70, 2, "SPD AC T2");
  L(62, 50, 72, 50); L(72, 50, 74, 47); L(75, 50, 82, 50); T(72, 53, 2, "Q AC");
  R(82, 40, 16, 20); T(84, 56, 2.2, "РТ ФЕЦ"); T(84, 44, 2, "към ТНН/ГРТ");
  let s = "0\nSECTION\n2\nENTITIES\n";
  for (const x of e) {
    if (x[0] === "L") s += `0\nLINE\n8\nPV\n10\n${x[1]}\n20\n${x[2]}\n11\n${x[3]}\n21\n${x[4]}\n`;
    else s += `0\nTEXT\n8\nPV\n10\n${x[1]}\n20\n${x[2]}\n40\n${x[3]}\n1\n${dxfEsc(x[4])}\n`;
  }
  return s + "0\nENDSEC\n0\nEOF\n";
}

// Обяснителна записка за ФЕЦ (по структурата на типов технически проект)
function pvNoteHtml(meta, inp, r) {
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const num = (v, d = 1) => Number(v).toLocaleString("bg-BG", { minimumFractionDigits: d, maximumFractionDigits: d });
  let h = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>ОЗ ФЕЦ</title><style>body{font-family:Cambria,serif;font-size:11pt;line-height:1.55;max-width:19cm;margin:auto;padding:24px}h1{font-size:15pt;text-align:center}h2{font-size:12.5pt;color:#0b4f4a;border-bottom:1.5pt solid #0b4f4a;padding-bottom:2pt;margin:16pt 0 6pt}table{border-collapse:collapse;width:100%;font-size:10pt;margin:6pt 0}th,td{border:.5pt solid #999;padding:3pt 5pt}th{background:#eef4f3}.small{font-size:9pt;color:#666}ul{margin:4pt 0 8pt 18pt}</style></head><body>`;
  h += `<h1>ОБЯСНИТЕЛНА ЗАПИСКА<br>Фотоволтаична електрическа централа</h1>
  <p><b>Обект:</b> ${esc(meta.obekt)} · <b>Възложител:</b> ${esc(meta.vazlojitel)} · <b>Фаза:</b> ${esc(meta.faza)}</p>
  <h2>1. Предмет на проектиране</h2><p>Фотоволтаична централа с инсталирана мощност на генераторите ${num(r.pDC, 2)} kWp (${inp.nStr * inp.perStr} бр. панели по ${inp.pWp} Wp) и инсталирана AC мощност ${inp.invKw} kW. Конструкция: ${esc(r.st.name)}.</p>
  <h2>2. Фотоволтаични панели</h2><table><tr><th>Параметър</th><th>Стойност</th></tr>
  <tr><td>Максимална мощност P<sub>max</sub></td><td>${inp.pWp} Wp</td></tr><tr><td>V<sub>oc</sub> / V<sub>mp</sub></td><td>${inp.voc} / ${inp.vmp} V</td></tr>
  <tr><td>I<sub>sc</sub> / I<sub>mp</sub></td><td>${inp.isc} / ${inp.imp} A</td></tr><tr><td>Темп. коефициент β(Voc)</td><td>${inp.beta} %/°C</td></tr></table>
  <p>Панелите са свързани в ${inp.nStr} стринга по ${inp.perStr} бр. Проверка: V<sub>oc</sub> на стринга при ${inp.tMin}°C е ${num(r.vocStr, 0)} V ≤ ${inp.vMax} V (макс. DC напрежение на инвертора); допустим диапазон ${r.minSer}–${r.maxSer} панела/стринг — ${r.okV ? "изпълнено" : "НЕИЗПЪЛНЕНО"}.</p>
  <h2>3. Инвертори</h2><p>Мрежов инвертор ${inp.invKw} kW, ${inp.nMppt} MPPT входа (${inp.mpptLo}–${inp.mpptHi} V), DC/AC съотношение ${num(r.ratio, 2)}. Разпределение по MPPT: ${r.mppts.map((m) => m.ns).join("/")} стринга; ток на вход ≤ ${inp.iMpptMax} A — ${r.okMppt ? "изпълнено" : "проверка!"}. ${r.mppts.some((m) => m.fuses) ? "При ≥3 паралелни стринга на вход се предвиждат стрингови предпазители gPV." : ""}</p>
  <h2>4. Технически изисквания и електрически защити</h2><ul>
  <li>SPD тип 1+2 на DC страна и тип 2 на AC страна, в инвертора/РТ;</li>
  <li>инверторите спират отдаването при отпадане на мрежата (анти-островен режим);</li>
  <li>настройки за изключване: U&gt;: 253 V; U&lt;: 184 V; f&gt;: 50,5 Hz; f&lt;: 47,5 Hz; DC инжекция &gt; 1 A;</li>
  <li>РЗА (при изискване на ЕРД): U&gt; ст.1 1,11·Un/60 s; U&gt; ст.2 1,15·Un/&lt;100 ms; U&lt; 0,8·Un/0,2 s; f&gt; 51,5 Hz/&lt;100 ms; f&lt; 47,5 Hz/&lt;100 ms.</li></ul>
  <h2>5. Кабелни линии</h2><p>Соларни кабели PV1-F/H1Z2Z2-K 1×${r.sec} mm², оразмерени по 1,25×I<sub>sc</sub> = ${num(r.Idc, 1)} A и ΔU<sub>DC</sub> = ${num(r.dUp, 2)} % ≤ ${inp.dcDu} %. Полагане открито по конструкцията с UV-устойчиви укрепвания през ≤0,25 m и в HDPE тръби в изкоп 0,8 m между масивите.</p>
  <h2>6. Конструкция</h2><p>${esc(r.st.name)}; междуредово разстояние ${num(r.pitch, 2)} m (без взаимно засенчване на 21.XII, слънчева височина ${num(r.alphaSun, 1)}°), GCR ${num(r.gcr * 100, 0)} %. Ориентировъчни товари: вятър ${num(r.Fwind, 2)} kN/панел, сняг ${num(r.Fsnow, 2)} kN/панел${r.ballast ? `, баласт ≈ ${r.ballast} kg/панел` : ""} — оразмеряването е предмет на част Конструктивна.</p>
  <h2>7. Енергиен добив</h2><p>Очакван нетен добив първа година: <b>${num(r.eYear / 1000, 1)} MWh</b> (загуби: системни ${num(r.lossSys, 1)} %, clipping ${num(r.lossClip, 1)} %, температурни ~${num(r.avgTempLoss, 1)} %${r.bifGain ? ", bifacial печалба +" + num(r.bifGain * 100, 0) + " %" : ""}). За 25 години с деградация 0,4 %/год: ${num(r.e25 / 1000, 0)} MWh.</p>
  <p class="small">Генерирано от ЕЛЕКТРО·ПРОЕКТ. Стойностите подлежат на проверка от проектанта; точен добив — по PVGIS за локацията.</p></body></html>`;
  return h;
}

function PVModule({ ctx }) {
  const [inp, setInp] = useState({
    // панел (типов 550 Wp)
    pWp: 550, voc: 49.9, vmp: 41.9, imp: 13.13, isc: 14.0, beta: -0.27, // β Voc %/°C
    tMin: -10, tMax: 70,
    // инвертор
    invKw: 100, vMax: 1100, mpptLo: 200, mpptHi: 1000, nMppt: 9, iMpptMax: 26,
    // конфигурация
    nStr: 11, perStr: 18, dcLen: 60, dcDu: 1,
    // добив
    yield: 1350, pr: 0.8, azimut: "юг", tilt: 25,
    // конструкция
    struct: "ground", lat: 42, lon: 25.3, panL: 2.28, panW: 1.13, orient: "portrait", tblRows: 2, areaL: 100, areaW: 60, roofTilt: 25, walkway: 0.5,
    // засенчване и bifacial
    hE: 5, hS: 3, hW: 5, bifacial: false, albedo: 0.25,
    // конструктивни товари
    windZone: 1, snowZone: 2,
    // икономика
    capex: 1400, opexPct: 1.5, priceFeed: 0.12, selfPct: 30, priceSelf: 0.25,
  });
  const set = (k, v) => setInp((s) => ({ ...s, [k]: v }));
  const r = useMemo(() => {
    const vocCold = inp.voc * (1 + (inp.beta / 100) * (inp.tMin - 25));
    const vmpHot = inp.vmp * (1 + (inp.beta / 100) * (inp.tMax - 25)); // приближено със същия коефициент
    const maxSer = Math.floor(inp.vMax / vocCold);
    const maxSerMppt = Math.floor(inp.mpptHi / vocCold);
    const minSer = Math.ceil(inp.mpptLo / vmpHot);
    const nSer = inp.perStr;
    const okV = nSer <= Math.min(maxSer, maxSerMppt) && nSer >= minSer;
    const vocStr = nSer * vocCold, vmpStr = nSer * inp.vmp;
    const pDC = (inp.nStr * nSer * inp.pWp) / 1000; // kWp
    const ratio = pDC / inp.invKw;
    // DC кабел: 1.25×Isc, сечение по ΔU (двупроводна DC линия)
    const Idc = 1.25 * inp.isc;
    const secs = [4, 6, 10, 16, 25, 35];
    const rho = 0.01851;
    let sec = secs.find((s) => { const dU = (2 * rho * inp.dcLen * inp.imp) / s; return (dU / vmpStr) * 100 <= inp.dcDu; }) ?? 35;
    const dUp = ((2 * rho * inp.dcLen * inp.imp) / sec / vmpStr) * 100;

    // AC страна — кабел от инвертор(и) до РТ ФЕЦ
    const acPow  = inp.invKw * inp.nInv;          // kW AC обща мощност
    const acI    = (acPow * 1000) / (Math.sqrt(3) * 400 * 0.99); // А при cosφ≈0.99
    const acSecs = [16, 25, 35, 50, 70, 95, 120, 150, 185, 240];
    const rhoAC  = 0.021; // Cu горещо Ω·mm²/m
    const acLen  = inp.acLen || 30; // дължина AC трасе (м)
    const acSec  = acSecs.find((s) => {
      const Iz3 = (AMPACITY.PVC[3] || {})[s] || 0;
      if (Iz3 < acI) return false;
      const dU_ac = Math.sqrt(3) * acI * acLen * (rhoAC / s / 1000);
      return (dU_ac / 400) * 100 <= (inp.acDu || 1.5);
    }) ?? 240;
    const acDrop = ((Math.sqrt(3) * acI * acLen * rhoAC / acSec / 1000) / 400) * 100;
    // Предпазители AC — 1.25 × Iн инвертор
    const acIn   = DEVICE_RATINGS.find(r2 => r2 >= acI * 1.25) ?? 630;

    // добив
    const eYearBase = pDC * inp.yield * (inp.pr / 0.8); // kWh/год (yield вече включва типов PR≈0.8)
    const months = [4.5, 5.5, 8.0, 10.0, 11.5, 12.0, 12.5, 11.5, 9.5, 7.0, 4.5, 3.5]; // % разпределение за БГ

    // Конструкция и разположение
    const ST = {
      ground: { name: "Наземна, юг (фикс.)", tilt: inp.tilt, yf: 1.0 },
      flat_s: { name: "Плосък покрив, юг (баласт)", tilt: 12, yf: 0.96 },
      flat_ew: { name: "Плосък покрив, изток–запад", tilt: 10, yf: 0.90 },
      roof: { name: "Скатен покрив (успоредно)", tilt: inp.roofTilt, yf: Math.max(0.85, 1 - Math.abs(inp.roofTilt - 28) * 0.004) },
      tracker: { name: "Едноосен тракер (N–S)", tilt: 0, yf: 1.27 },
    };
    const st = ST[inp.struct] || ST.ground;
    const beta = (st.tilt * Math.PI) / 180;
    const alphaSun = Math.max(5, 90 - inp.lat - 23.45); // слънчева височина на 21.XII по пладне
    const aRad = (alphaSun * Math.PI) / 180;
    const Lc = inp.tblRows * (inp.orient === "portrait" ? inp.panL : inp.panW); // ширина на масата по наклона
    const wPan = inp.orient === "portrait" ? inp.panW : inp.panL; // стъпка по реда
    let pitch, gcr;
    if (inp.struct === "flat_ew") { pitch = 2 * Lc * Math.cos(beta) + inp.walkway; gcr = (2 * Lc) / pitch; }
    else if (inp.struct === "roof") { pitch = Lc; gcr = 0.95; }
    else if (inp.struct === "tracker") { gcr = 0.38; pitch = Lc / gcr; }
    else { pitch = Lc * Math.cos(beta) + (Lc * Math.sin(beta)) / Math.tan(aRad); gcr = Lc / pitch; }
    const nRows = Math.max(0, Math.floor(inp.areaW / pitch));
    const perRow = Math.max(0, Math.floor(inp.areaL / wPan)) * inp.tblRows * (inp.struct === "flat_ew" ? 2 : 1);
    const fitPanels = nRows * perRow;
    const fitKwp = (fitPanels * inp.pWp) / 1000;
    const needPanels = inp.nStr * nSer;
    const okFit = fitPanels >= needPanels;
    const landPerKwp = fitKwp > 0 ? (inp.areaL * inp.areaW) / fitKwp : 0;

    // MPPT разпределение
    const base = Math.floor(inp.nStr / inp.nMppt), extra = inp.nStr % inp.nMppt;
    const mppts = Array.from({ length: inp.nMppt }, (_, i) => { const ns = base + (i < extra ? 1 : 0); const Ii = ns * inp.isc * 1.25; return { i: i + 1, ns, Ii, ok: Ii <= inp.iMpptMax, fuses: ns >= 3 }; });
    const okMppt = mppts.every((m) => m.ok);

    // Загуби: clipping, температура (NOCT), засенчване, системни
    const lossClip = ratio <= 1 ? 0 : Math.min(6, 8 * Math.pow(ratio - 1, 1.8)); // %
    const Ta = [1, 3, 8, 13, 18, 22, 25, 24, 19, 13, 7, 2]; // ср. месечни t° за БГ
    const gamma = 0.35; // %/°C загуба на мощност
    const kWinter = [1, 0.9, 0.7, 0.5, 0.35, 0.3, 0.3, 0.35, 0.5, 0.7, 0.9, 1];
    const shadeBase = (inp.hS / 90) * 0.5 + ((inp.hE + inp.hW) / 180) * 0.3;
    const bifGain = inp.bifacial && ["ground", "tracker", "flat_s"].includes(inp.struct) ? Math.min(0.12, inp.albedo * 0.35) : 0;
    const lossSys = 2 + 1 + dUp * 0.5 + 0.5 + 1.5; // замърсяване 2 + mismatch 1 + DC + AC 0.5 + инвертор 1.5, %
    const eStruct = eYearBase * st.yf;
    let eNet = 0;
    const monthly = months.map((pct, m) => {
      const cellT = Ta[m] + 25; // NOCT приближение при средна работна радиация
      const tempLoss = Math.max(0, (cellT - 25) * gamma) / 100;
      const shade = shadeBase * kWinter[m];
      const e = eStruct * (pct / 100) * (1 - tempLoss) * (1 - shade) * (1 - (lossSys + lossClip) / 100) * (1 + bifGain);
      eNet += e; return e;
    });
    const avgTempLoss = 100 * (1 - monthly.reduce((s, e, m) => s + e / ((1 - shadeBase * kWinter[m]) * (1 - (lossSys + lossClip) / 100) * (1 + bifGain)), 0) / eStruct);
    // 25 години с деградация 0,4%/год
    const years = Array.from({ length: 25 }, (_, i) => eNet * Math.pow(1 - 0.004, i));
    const e25 = years.reduce((s, e) => s + e, 0);

    // Конструктивни товари (ориентировъчно, Еврокод 1 / НА България)
    const qp = [0.5, 0.65, 0.85][inp.windZone - 1] || 0.65; // върхово ветрово налягане kN/m² (10 m, терен II)
    const sk = [0.9, 1.5, 2.4][inp.snowZone - 1] || 1.5;    // характ. снегов товар kN/m²
    const Apan = inp.panL * inp.panW;
    const Fwind = 1.3 * qp * Apan;             // kN/панел (cf≈1,3)
    const Fsnow = 0.8 * sk * Apan * Math.cos(beta); // kN/панел
    const ballast = inp.struct.startsWith("flat") ? Math.round((1.0 * qp * Apan * 1.5 * 1000) / 9.81) : 0; // kg/панел

    // Икономика
    const kwp = pDC;
    const capexT = inp.capex * kwp;
    const rev1 = eNet * ((inp.selfPct / 100) * inp.priceSelf + (1 - inp.selfPct / 100) * inp.priceFeed);
    const opex1 = capexT * (inp.opexPct / 100);
    const payback = rev1 - opex1 > 0 ? capexT / (rev1 - opex1) : Infinity;
    const disc = 0.07;
    let pvE = 0, pvC = capexT;
    years.forEach((e, i) => { pvE += e / Math.pow(1 + disc, i + 1); pvC += opex1 / Math.pow(1 + disc, i + 1); });
    const lcoe = pvE > 0 ? pvC / pvE : 0;

    const eYear = eNet;
    return { vocCold, vmpHot, minSer, maxSer: Math.min(maxSer, maxSerMppt), okV, vocStr, vmpStr, pDC, ratio, Idc, sec, dUp, acSec, acI, acIn, acDrop, eYear, months, st, pitch, gcr, nRows, perRow, fitPanels, fitKwp, needPanels, okFit, landPerKwp, alphaSun, mppts, okMppt, lossClip, lossSys, avgTempLoss, shadeBase, bifGain, monthly, years, e25, qp, sk, Fwind, Fsnow, ballast, capexT, rev1, opex1, payback, lcoe, eStruct };
  }, [inp]);
  const F = ({ l, k, step = 1, hint }) => <Field label={l} hint={hint}><input type="number" step={step} className={inputCls} value={inp[k]} onChange={(e) => set(k, +e.target.value)} /></Field>;
  const [pvgisMsg, setPvgisMsg] = useState("");
  const fetchPvgis = async () => {
    setPvgisMsg("зареждане от PVGIS…");
    try {
      const tilt = inp.struct === "roof" ? inp.roofTilt : (inp.struct === "ground" ? inp.tilt : 12);
      const url = `https://re.jrc.ec.europa.eu/api/v5_2/PVcalc?lat=${inp.lat}&lon=${inp.lon}&peakpower=1&loss=14&angle=${tilt}&aspect=0&outputformat=json`;
      const res = await fetch(url);
      const j = await res.json();
      const ey = j?.outputs?.totals?.fixed?.E_y;
      if (ey) { set("yield", Math.round(ey)); setPvgisMsg(`PVGIS: ${Math.round(ey)} kWh/kWp·год за ${inp.lat}, ${inp.lon} ✓`); }
      else setPvgisMsg("PVGIS: неочакван отговор");
    } catch (e) { setPvgisMsg("PVGIS недостъпен от тази среда — въведи ръчно (виж re.jrc.ec.europa.eu)"); }
  };
  const exportPvDxf = () => downloadFile("fec_shema.dxf", pvDxf(inp, r), "application/dxf");
  const exportPvNote = () => downloadFile("zapiska_fec.doc", pvNoteHtml({ ...NOTE_DEFAULTS, obekt: "ФЕЦ " + fmt(r.pDC, 0) + " kWp" }, inp, r), "application/msword");
  // C2: Запази снимка на ФЕЦ данните в bus → NoteModule я включва в ОЗ
  useEffect(() => {
    if (r && !r.error) ctx?.setBus?.((prev) => ({ ...prev, pvSnap: { inp, r: { pDC: r.pDC, nPanels: r.nPanels, eYear: r.eYear, ratio: r.ratio, sec: r.sec, Idc: r.Idc, dUp: r.dUp, acSec: r.acSec, acI: r.acI, acIn: r.acIn, acDrop: r.acDrop } } }));
  }, [inp, r]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-800">Панел и инвертор</h3>
          <div className="grid grid-cols-1 gap-2">
            <Field label="Панел от каталог">
              <select className={inputCls} value={(PANEL_CATALOG.find((p) => p.pWp === inp.pWp && p.voc === inp.voc) || {}).name || "custom"}
                onChange={(e) => { const p = PANEL_CATALOG.find((x) => x.name === e.target.value); if (p) setInp((s) => ({ ...s, pWp: p.pWp, voc: p.voc, vmp: p.vmp, imp: p.imp, isc: p.isc, beta: p.beta, panL: p.panL, panW: p.panW })); }}>
                <option value="custom">— по избор —</option>
                {[...new Set(PANEL_CATALOG.map((p) => p.mk))].map((mk) => (
                  <optgroup key={mk} label={mk}>
                    {PANEL_CATALOG.filter((p) => p.mk === mk).map((p) => <option key={p.name} value={p.name}>{p.name} · {p.pWp}Wp · Voc {p.voc}V · Isc {p.isc}A</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Инвертор от каталог">
              <select className={inputCls} value={(INVERTER_CATALOG.find((v) => v.invKw === inp.invKw && v.nMppt === inp.nMppt) || {}).name || "custom"}
                onChange={(e) => { const v = INVERTER_CATALOG.find((x) => x.name === e.target.value); if (v) setInp((s) => ({ ...s, invKw: v.invKw, vMax: v.vMax, mpptLo: v.mpptLo, mpptHi: v.mpptHi, nMppt: v.nMppt, iMpptMax: v.iMpptMax })); }}>
                <option value="custom">— по избор —</option>
                {[...new Set(INVERTER_CATALOG.map((v) => v.mk))].map((mk) => (
                  <optgroup key={mk} label={mk}>
                    {INVERTER_CATALOG.filter((v) => v.mk === mk).map((v) => <option key={v.name} value={v.name}>{v.name} · {v.invKw}kW · {v.nMppt} MPPT ({v.mpptLo}–{v.mpptHi}V) · {v.iMpptMax}A</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <F l="P панел" k="pWp" hint="Wp" /><F l="Voc" k="voc" step={0.1} hint="V" /><F l="Vmp" k="vmp" step={0.1} hint="V" />
            <F l="Imp" k="imp" step={0.01} hint="A" /><F l="Isc" k="isc" step={0.01} hint="A" /><F l="β Voc" k="beta" step={0.01} hint="%/°C" />
            <F l="T мин" k="tMin" hint="°C" /><F l="T макс кл." k="tMax" hint="°C" />
          </div>
          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3">
            <F l="Инвертор" k="invKw" hint="kW AC" /><F l="V max DC" k="vMax" hint="V" /><F l="MPPT мин" k="mpptLo" hint="V" />
            <F l="MPPT макс" k="mpptHi" hint="V" /><F l="Панели/стринг" k="perStr" /><F l="Брой стрингове" k="nStr" />
          </div>
          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3">
            <F l="DC трасе" k="dcLen" hint="m" /><F l="ΔU DC max" k="dcDu" step={0.5} hint="%" /><F l="AC трасе (инв.→РТ)" k="acLen" hint="m" /><F l="ΔU AC max" k="acDu" step={0.5} hint="%" /><F l="Спец. добив" k="yield" hint="kWh/kWp·год" />
          </div>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">Резултати</h3>
          <div className={`rounded-lg px-4 py-3 ${r.okV ? "bg-emerald-50 border border-emerald-200" : "bg-rose-50 border border-rose-200"}`}>
            <div className="text-xs font-semibold mb-1">{r.okV ? "✓ Стрингът е в работния прозорец" : "⚠ Стрингът е ИЗВЪН прозореца"}</div>
            <div className="text-[12px] text-slate-600 font-mono">Voc({inp.tMin}°C) = {fmt(r.vocCold, 1)} V/панел · допустими {r.minSer}–{r.maxSer} панела/стринг · избрани {inp.perStr}</div>
            <div className="text-[12px] text-slate-600 font-mono">Voc стринг = {fmt(r.vocStr, 0)} V ≤ {inp.vMax} V · Vmp стринг = {fmt(r.vmpStr, 0)} V</div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Readout label="Инсталирана DC мощност" value={fmt(r.pDC, 1)} unit="kWp" />
            <Readout label="DC/AC съотношение" value={fmt(r.ratio, 2)} />
            <Readout label="Ток DC (1,25×Isc)" value={fmt(r.Idc, 1)} unit="A" />
            <Readout label="Соларен кабел" value={"2×1×" + r.sec} unit="mm²" />
            <Readout label="ΔU DC" value={fmt(r.dUp, 2)} unit="%" />
            <Readout label="Годишен добив" value={fmt(r.eYear / 1000, 1)} unit="MWh" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge ok={r.ratio <= 1.35}>DC/AC ≤ 1,35</Badge>
            <Badge ok={r.dUp <= inp.dcDu}>ΔU DC ≤ {inp.dcDu}%</Badge>
            <Badge ok={inp.nStr / inp.nMppt <= 2 || true}>{inp.nStr} стринга / {inp.nMppt} MPPT</Badge>
          </div>
          <div className="border-t border-slate-100 pt-3">
            <div className="text-xs font-semibold text-slate-700 mb-2">Месечно производство (типово разпределение за България)</div>
            <div className="flex items-end gap-1 h-20">
              {r.months.map((m, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-0.5">
                  <div className="w-full rounded-t bg-teal-500" style={{ height: (m / 12.5) * 64 + "px" }} title={fmt(r.eYear * m / 100, 0) + " kWh"} />
                  <span className="text-[9px] text-slate-400">{["Я", "Ф", "М", "А", "М", "Ю", "Ю", "А", "С", "О", "Н", "Д"][i]}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">Voc при T мин определя макс. панели/стринг (≤ V max на инвертора и MPPT макс); Vmp при T макс — минимума. DC кабел тип PV1-F/H1Z2Z2-K, оразмерен по 1,25×Isc и ΔU. Специфичният добив ~1300–1450 kWh/kWp·год за България (юг, 25–30°). Стрингови предпазители gPV се предвиждат при ≥3 паралелни стринга на MPPT вход. За точна оценка — PVGIS за конкретната локация.</p>
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-1">Конструкция и разположение</h3>
        <p className="text-[11px] text-slate-400 mb-4">междуредово разстояние без засенчване на 21 декември (слънчева височина {fmt(r.alphaSun, 1)}° за ширина {inp.lat}°) · колко панела събира площта</p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <Field label="Тип конструкция">
            <select className={inputCls} value={inp.struct} onChange={(e) => set("struct", e.target.value)}>
              <option value="ground">Наземна, юг (фиксирана)</option>
              <option value="flat_s">Плосък покрив, юг (баласт)</option>
              <option value="flat_ew">Плосък покрив, изток–запад</option>
              <option value="roof">Скатен покрив (успоредно)</option>
              <option value="tracker">Едноосен тракер (N–S)</option>
            </select>
          </Field>
          <Field label="Геогр. ширина" hint="°"><input type="number" className={inputCls} value={inp.lat} onChange={(e) => set("lat", +e.target.value)} /></Field>
          {inp.struct === "ground" && <Field label="Наклон" hint="°"><input type="number" className={inputCls} value={inp.tilt} onChange={(e) => set("tilt", +e.target.value)} /></Field>}
          {inp.struct === "roof" && <Field label="Наклон на покрива" hint="°"><input type="number" className={inputCls} value={inp.roofTilt} onChange={(e) => set("roofTilt", +e.target.value)} /></Field>}
          <Field label="Ориентация на панела">
            <select className={inputCls} value={inp.orient} onChange={(e) => set("orient", e.target.value)}>
              <option value="portrait">портрет (вертикално)</option>
              <option value="landscape">пейзаж (хоризонтално)</option>
            </select>
          </Field>
          <Field label="Реда панели на маса"><select className={inputCls} value={inp.tblRows} onChange={(e) => set("tblRows", +e.target.value)}><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></Field>
          <Field label="Панел Д×Ш" hint="m">
            <div className="flex gap-1">
              <input type="number" step="0.01" className={inputCls} value={inp.panL} onChange={(e) => set("panL", +e.target.value)} />
              <input type="number" step="0.01" className={inputCls} value={inp.panW} onChange={(e) => set("panW", +e.target.value)} />
            </div>
          </Field>
          <Field label="Площ: дължина (изток–запад)" hint="m"><input type="number" className={inputCls} value={inp.areaL} onChange={(e) => set("areaL", +e.target.value)} /></Field>
          <Field label="Площ: широчина (север–юг)" hint="m"><input type="number" className={inputCls} value={inp.areaW} onChange={(e) => set("areaW", +e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Readout label="Междуредово разстояние" value={fmt(r.pitch, 2)} unit="m" />
          <Readout label="Коеф. на покриване GCR" value={fmt(r.gcr * 100, 0)} unit="%" />
          <Readout label="Редове × панели/ред" value={r.nRows + " × " + r.perRow} />
          <Readout label="Събира панели / kWp" value={r.fitPanels + " / " + fmt(r.fitKwp, 1)} />
          <Readout label="Площ на kWp" value={fmt(r.landPerKwp, 1)} unit="m²/kWp" />
          <Readout label="Фактор на добива" value={fmt(r.st.yf, 2)} />
          <Readout label="Годишен добив (кориг.)" value={fmt(r.eYear / 1000, 1)} unit="MWh" />
          <div className="flex items-end"><Badge ok={r.okFit}>{r.okFit ? `побира конфигурацията (${r.needPanels} панела) ✓` : `НЕ побира ${r.needPanels} панела ⚠`}</Badge></div>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed mt-3">{r.st.name}: {inp.struct === "flat_ew" ? "двойки панели гръб-в-гръб — най-висока плътност, ~10% по-нисък специфичен добив, но повече kWp на покрив; баластът се оразмерява по вятърово натоварване (Еврокод 1)." : inp.struct === "roof" ? "панелите следват наклона и азимута на покрива; факторът на добива отчита отклонението от оптималните ~28°. Проверка на носимоспособността на покрива — част Конструктивна." : inp.struct === "tracker" ? "едноосният тракер добавя ~25–30% добив срещу по-висока цена и поддръжка; GCR ~0,35–0,40." : inp.struct === "flat_s" ? "баластна конструкция 10–15° без пробиване на хидроизолацията; теглото на баласта се определя по вятърово натоварване." : "класическа набивна/винтова конструкция; междуредовото разстояние гарантира без засенчване в най-неблагоприятния ден (21.XII)."}</p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">MPPT разпределение и защити</h3>
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead><tr className="text-left text-[10px] uppercase text-slate-400 bg-slate-50"><th className="py-1.5 px-2">Вход</th><th className="py-1.5 px-2 text-right">Стрингове</th><th className="py-1.5 px-2 text-right">I (1,25×Isc)</th><th className="py-1.5 px-2">gPV</th><th className="py-1.5 px-2">Проверка ≤ {inp.iMpptMax} A</th></tr></thead>
            <tbody>{r.mppts.map((m) => (
              <tr key={m.i} className="border-t border-slate-100"><td className="py-1 px-2">MPPT {m.i}</td><td className="py-1 px-2 text-right font-mono">{m.ns}</td><td className="py-1 px-2 text-right font-mono">{fmt(m.Ii, 1)} A</td><td className="py-1 px-2">{m.fuses ? "да (≥3 стр.)" : "—"}</td><td className="py-1 px-2">{m.ok ? <span className="text-emerald-600">✓</span> : <span className="text-rose-600 font-semibold">⚠ надвишен</span>}</td></tr>
            ))}</tbody></table></div>

          <h3 className="text-sm font-semibold text-slate-800 mt-4 mb-2">Засенчване и bifacial</h3>
          <div className="grid grid-cols-3 gap-3">
            <F l="Хоризонт изток" k="hE" hint="°" /><F l="Хоризонт юг" k="hS" hint="°" /><F l="Хоризонт запад" k="hW" hint="°" />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600 mt-2"><input type="checkbox" className="rounded" checked={inp.bifacial} onChange={(e) => set("bifacial", e.target.checked)} />Двулицеви (bifacial) панели · албедо <input type="number" step="0.05" className={inputCls + " w-20"} value={inp.albedo} onChange={(e) => set("albedo", +e.target.value)} /></label>
          <p className="text-[11px] text-slate-400 mt-1">Засенчване от хоризонта тежи главно на зимните месеци; bifacial печалба {fmt(r.bifGain * 100, 0)}% (за наземни/баластни).</p>

          <h3 className="text-sm font-semibold text-slate-800 mt-4 mb-2">Конструктивни товари (ориентировъчно)</h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ветрова зона"><select className={inputCls} value={inp.windZone} onChange={(e) => set("windZone", +e.target.value)}><option value={1}>I (0,50 kN/m²)</option><option value={2}>II (0,65)</option><option value={3}>III (0,85)</option></select></Field>
            <Field label="Снегова зона"><select className={inputCls} value={inp.snowZone} onChange={(e) => set("snowZone", +e.target.value)}><option value={1}>I (0,9 kN/m²)</option><option value={2}>II (1,5)</option><option value={3}>III (2,4)</option></select></Field>
          </div>
          <div className="grid grid-cols-3 gap-3 mt-2">
            <Readout label="Вятър / панел" value={fmt(r.Fwind, 2)} unit="kN" />
            <Readout label="Сняг / панел" value={fmt(r.Fsnow, 2)} unit="kN" />
            {r.ballast > 0 ? <Readout label="Баласт / панел" value={String(r.ballast)} unit="kg" /> : <Readout label="Баласт" value="—" />}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">По Еврокод 1 (НП България), терен II, cf≈1,3 — ориентировъчно; оразмеряването е предмет на част Конструктивна.</p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">Загуби и добив (25 години)</h3>
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <tbody>
              <tr className="border-t border-slate-100"><td className="py-1 px-2 text-slate-600">Системни (замърс. 2 + mismatch 1 + DC {fmt(r.dUp * 0.5, 1)} + AC 0,5 + инв. 1,5)</td><td className="py-1 px-2 text-right font-mono">{fmt(r.lossSys, 1)} %</td></tr>
              <tr className="border-t border-slate-100"><td className="py-1 px-2 text-slate-600">Clipping (DC/AC = {fmt(r.ratio, 2)})</td><td className="py-1 px-2 text-right font-mono">{fmt(r.lossClip, 1)} %</td></tr>
              <tr className="border-t border-slate-100"><td className="py-1 px-2 text-slate-600">Температурни (NOCT, ср.год.)</td><td className="py-1 px-2 text-right font-mono">{fmt(r.avgTempLoss, 1)} %</td></tr>
              <tr className="border-t border-slate-100"><td className="py-1 px-2 text-slate-600">Засенчване (ср., зимно-претеглено)</td><td className="py-1 px-2 text-right font-mono">{fmt(r.shadeBase * 55, 1)} %</td></tr>
              <tr className="border-t border-slate-100 font-semibold"><td className="py-1 px-2">Нетен добив година 1</td><td className="py-1 px-2 text-right font-mono">{fmt(r.eYear / 1000, 1)} MWh</td></tr>
              <tr className="border-t border-slate-100"><td className="py-1 px-2 text-slate-600">За 25 г. (деградация 0,4 %/год)</td><td className="py-1 px-2 text-right font-mono">{fmt(r.e25 / 1000, 0)} MWh</td></tr>
            </tbody></table></div>
          <div className="flex items-end gap-0.5 h-14 mt-2">{r.years.filter((_, i) => i % 2 === 0).map((e, i) => <div key={i} className="flex-1 rounded-t bg-slate-300" style={{ height: (e / r.years[0]) * 52 + "px" }} title={"г." + (i * 2 + 1) + ": " + fmt(e / 1000, 1) + " MWh"} />)}</div>

          <h3 className="text-sm font-semibold text-slate-800 mt-4 mb-2">Икономика</h3>
          <div className="grid grid-cols-3 gap-3">
            <F l="CAPEX" k="capex" hint="лв/kWp" /><F l="OPEX" k="opexPct" step={0.1} hint="%/год" /><F l="Изкупна цена" k="priceFeed" step={0.01} hint="лв/kWh" />
            <F l="Собств. потребление" k="selfPct" hint="%" /><F l="Цена собств." k="priceSelf" step={0.01} hint="лв/kWh" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-2">
            <Readout label="Инвестиция" value={fmt(r.capexT / 1000, 0)} unit="хил.лв" />
            <Readout label="Приход г.1" value={fmt(r.rev1 / 1000, 1)} unit="хил.лв" />
            <Readout label="Откупуване" value={isFinite(r.payback) ? fmt(r.payback, 1) : "—"} unit="год" />
            <Readout label="LCOE (7% дисконт)" value={fmt(r.lcoe, 3)} unit="лв/kWh" />
          </div>

          <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-slate-100">
            <button onClick={fetchPvgis} className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">PVGIS добив за {inp.lat}, {inp.lon}</button>
            <F l="Дължина (lon)" k="lon" step={0.1} />
            <button onClick={exportPvDxf} className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">DXF схема ФЕЦ</button>
            <button onClick={exportPvNote} className="rounded-md bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700">Записка ФЕЦ (.doc)</button>
          </div>
          {pvgisMsg && <p className="text-[11px] text-slate-500 mt-1">{pvgisMsg}</p>}
        </section>
      </div>
    </div>
  );
}

/* ------- Модул: Инсталационен план (символи по БДС EN 60617-11) ------- */
const INST_TYPES = [
  ["lum", "Осветително тяло"], ["lumL", "Линейно (луминесц.) тяло"], ["lumD", "Луна (downlight)"], ["lumE", "Аварийно евакуационно"], ["lumW", "Аплик (стенно)"], ["ceil", "Таванен извод (ЛОТ)"],
  ["sock", "Контакт единичен"], ["sock2", "Контакт двоен"], ["sockH", "Контакт влагозащитен"], ["sock3", "Контакт трифазен"], ["motor", "Извод за машина/двигател"],
  ["sw1", "Ключ единичен"], ["sw2", "Ключ сериен"], ["swD", "Девиаторен ключ"], ["swX", "Кръстат ключ"], ["dim", "Димер"], ["btn", "Бутон"], ["pir", "Датчик за движение"],
  ["jb", "Разклонителна кутия"], ["bell", "Звънец"], ["earth", "Заземителна клема"], ["tab", "Разпределително табло"],
  ["pirS", "СОТ — обемен датчик"], ["magS", "СОТ — МУК (врата/прозорец)"], ["cam", "Видеокамера"], ["intercom", "Домофон"], ["lan", "LAN розетка (RJ45)"], ["tv", "TV розетка"], ["smoke", "Пожароизвестител (димен)"], ["sirena", "Сирена"], ["rack", "Слаботоково табло/шкаф"],
];
function instPrims(type, x, y) { // геометрия в метри, по EN 60617-11
  const P = [], L = (a, b, c, d) => P.push(["L", a, b, c, d]), C = (cx, cy, r) => P.push(["C", cx, cy, r]);
  const arc = (cx, cy, r, a0, a1) => { const pts = []; for (let a = a0; a <= a1 + 0.01; a += (a1 - a0) / 10) pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); P.push(["P", pts]); };
  if (type === "lum") { C(x, y, 0.22); const d = 0.22 * 0.707; L(x - d, y - d, x + d, y + d); L(x - d, y + d, x + d, y - d); }
  else if (type === "lumW") { arc(x, y, 0.22, Math.PI, 2 * Math.PI); L(x - 0.22, y, x + 0.22, y); const d = 0.15; L(x - d, y - d, x + d, y - 0.01); L(x - d, y - 0.01, x + d, y - d); }
  else if (type === "sock") { arc(x, y, 0.26, Math.PI, 2 * Math.PI); L(x - 0.26, y, x + 0.26, y); L(x, y - 0.26, x, y - 0.45); }
  else if (type === "sock3") { arc(x, y, 0.26, Math.PI, 2 * Math.PI); L(x - 0.26, y, x + 0.26, y); for (const dx of [-0.12, 0, 0.12]) L(x + dx, y - 0.22, x + dx - 0.06, y - 0.42); }
  else if (type === "sw1") { C(x, y, 0.1); L(x + 0.07, y - 0.07, x + 0.3, y - 0.3); L(x + 0.3, y - 0.3, x + 0.4, y - 0.22); }
  else if (type === "sw2") { C(x, y, 0.1); L(x + 0.07, y - 0.07, x + 0.3, y - 0.3); L(x + 0.3, y - 0.3, x + 0.4, y - 0.22); L(x + 0.19, y - 0.19, x + 0.29, y - 0.11); }
  else if (type === "swD") { C(x, y, 0.1); L(x + 0.07, y - 0.07, x + 0.3, y - 0.3); L(x + 0.3, y - 0.3, x + 0.4, y - 0.22); L(x - 0.07, y + 0.07, x - 0.3, y + 0.3); L(x - 0.3, y + 0.3, x - 0.4, y + 0.22); }
  else if (type === "lumL") { P.push(["R", x - 0.45, y - 0.07, 0.9, 0.14]); L(x - 0.45, y, x + 0.45, y); }
  else if (type === "lumD") { C(x, y, 0.2); P.push(["F", x - 0.05, y - 0.05, 0.1, 0.1]); }
  else if (type === "lumE") { C(x, y, 0.22); const d = 0.22 * 0.707; L(x - d, y - d, x + d, y + d); L(x - d, y + d, x + d, y - d); P.push(["T", x + 0.28, y + 0.1, 0.25, "E"]); }
  else if (type === "ceil") { C(x, y, 0.09); L(x, y - 0.09, x, y - 0.3); }
  else if (type === "sock2") { arc(x, y, 0.26, Math.PI, 2 * Math.PI); L(x - 0.26, y, x + 0.26, y); L(x - 0.09, y - 0.24, x - 0.09, y - 0.42); L(x + 0.09, y - 0.24, x + 0.09, y - 0.42); }
  else if (type === "sockH") { arc(x, y, 0.26, Math.PI, 2 * Math.PI); L(x - 0.26, y, x + 0.26, y); L(x, y - 0.26, x, y - 0.45); L(x - 0.18, y + 0.12, x + 0.18, y + 0.12); }
  else if (type === "motor") { C(x, y, 0.28); P.push(["T", x - 0.14, y + 0.1, 0.3, "M"]); L(x, y - 0.28, x, y - 0.5); }
  else if (type === "swX") { C(x, y, 0.1); L(x + 0.07, y - 0.07, x + 0.3, y - 0.3); L(x + 0.3, y - 0.3, x + 0.4, y - 0.22); L(x - 0.07, y + 0.07, x - 0.3, y + 0.3); L(x - 0.3, y + 0.3, x - 0.4, y + 0.22); L(x - 0.07, y - 0.07, x - 0.3, y - 0.3); L(x + 0.07, y + 0.07, x + 0.3, y + 0.3); }
  else if (type === "dim") { C(x, y, 0.1); L(x + 0.07, y - 0.07, x + 0.3, y - 0.3); L(x + 0.3, y - 0.3, x + 0.4, y - 0.22); P.push(["P", [[x - 0.05, y + 0.15], [x + 0.25, y + 0.15], [x + 0.25, y + 0.02], [x - 0.05, y + 0.15]]]); }
  else if (type === "btn") { C(x, y, 0.16); C(x, y, 0.07); }
  else if (type === "pir") { arc(x, y, 0.22, Math.PI, 2 * Math.PI); L(x - 0.22, y, x + 0.22, y); for (const a of [1.1, 1.57, 2.04]) L(x + 0.26 * Math.cos(a), y - 0.26 * Math.sin(a), x + 0.42 * Math.cos(a), y - 0.42 * Math.sin(a)); }
  else if (type === "jb") { C(x, y, 0.12); }
  else if (type === "bell") { arc(x, y, 0.24, Math.PI, 2 * Math.PI); L(x - 0.24, y, x + 0.24, y); L(x, y - 0.24, x, y - 0.4); }
  else if (type === "earth") { L(x, y - 0.3, x, y); L(x - 0.2, y, x + 0.2, y); L(x - 0.13, y + 0.09, x + 0.13, y + 0.09); L(x - 0.06, y + 0.18, x + 0.06, y + 0.18); }
  else if (type === "pirS") { P.push(["R", x - 0.18, y - 0.24, 0.36, 0.48]); L(x - 0.18, y - 0.24, x + 0.18, y + 0.24); P.push(["T", x - 0.13, y + 0.55, 0.2, "PIR"]); }
  else if (type === "magS") { C(x, y, 0.12); L(x - 0.12, y, x - 0.3, y); L(x + 0.12, y, x + 0.3, y); P.push(["T", x - 0.14, y - 0.2, 0.2, "МУК"]); }
  else if (type === "cam") { P.push(["R", x - 0.25, y - 0.13, 0.36, 0.26]); P.push(["P", [[x + 0.11, y - 0.09], [x + 0.32, y - 0.16], [x + 0.32, y + 0.16], [x + 0.11, y + 0.09]]]); }
  else if (type === "intercom") { P.push(["R", x - 0.16, y - 0.24, 0.32, 0.48]); C(x, y - 0.08, 0.07); P.push(["R", x - 0.09, y + 0.06, 0.18, 0.1]); }
  else if (type === "lan") { arc(x, y, 0.26, Math.PI, 2 * Math.PI); L(x - 0.26, y, x + 0.26, y); P.push(["T", x - 0.13, y - 0.32, 0.2, "LAN"]); }
  else if (type === "tv") { arc(x, y, 0.26, Math.PI, 2 * Math.PI); L(x - 0.26, y, x + 0.26, y); P.push(["T", x - 0.1, y - 0.32, 0.2, "TV"]); }
  else if (type === "smoke") { C(x, y, 0.22); P.push(["T", x - 0.1, y + 0.08, 0.22, "S"]); }
  else if (type === "sirena") { C(x, y, 0.22); for (const a of [0.6, 1.05, 1.57, 2.09, 2.54]) L(x + 0.26 * Math.cos(a), y - 0.26 * Math.sin(a), x + 0.4 * Math.cos(a), y - 0.4 * Math.sin(a)); }
  else if (type === "rack") { P.push(["R", x - 0.35, y - 0.25, 0.7, 0.5]); L(x - 0.35, y - 0.08, x + 0.35, y - 0.08); L(x - 0.35, y + 0.08, x + 0.35, y + 0.08); }
  else if (type === "tab") { P.push(["R", x - 0.35, y - 0.2, 0.7, 0.4]); P.push(["F", x - 0.35, y - 0.2, 0.35, 0.4]); }
  return P;
}
const H_MONT = { sock: 0.5, sock2: 0.5, sockH: 0.5, sock3: 0.5, motor: 0.5, sw1: 1.2, sw2: 1.2, swD: 1.2, swX: 1.2, dim: 1.2, btn: 1.2, tab: 1.5 };
function rotPrims(P, cx, cy, deg) {
  if (!deg) return P;
  const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
  const R = (x, y) => [cx + (x - cx) * c - (y - cy) * sn, cy + (x - cx) * sn + (y - cy) * c];
  return P.map((p) => {
    if (p[0] === "L") { const A = R(p[1], p[2]), B = R(p[3], p[4]); return ["L", A[0], A[1], B[0], B[1]]; }
    if (p[0] === "C") { const A = R(p[1], p[2]); return ["C", A[0], A[1], p[3]]; }
    if (p[0] === "P") return ["P", p[1].map((q) => R(q[0], q[1]))];
    if (p[0] === "R" || p[0] === "F") { const [x, y, w, h] = [p[1], p[2], p[3], p[4]]; return ["P", [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map((q) => R(q[0], q[1]))]; }
    if (p[0] === "T") { const A = R(p[1], p[2]); return ["T", A[0], A[1], p[3], p[4], deg]; }
    return p;
  });
}
// Пълен DXF парсер: LINE, LWPOLYLINE, POLYLINE/VERTEX, ARC, CIRCLE и блокове (INSERT)
function parseDxf(text) {
  const L = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < L.length; i += 2) pairs.push([L[i].trim(), L[i + 1].trim()]);
  const segs = [], polys = [], blocks = {}, texts = [];
  let curBlock = null;
  const target = () => (curBlock ? blocks[curBlock] : { segs, polys });
  const num = parseFloat;
  const emitArc = (T, cx, cy, r, a0, a1, lay) => {
    if (a1 <= a0) a1 += 360;
    const n = Math.max(4, Math.ceil((a1 - a0) / 15));
    let px = null, py = null;
    for (let t = 0; t <= n; t++) { const a = ((a0 + ((a1 - a0) * t) / n) * Math.PI) / 180; const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a); if (px != null) T.segs.push([[px, py], [x, y], lay]); px = x; py = y; }
  };
  let k = 0;
  while (k < pairs.length) {
    const c = pairs[k][0], v = pairs[k][1];
    if (c === "0" && v === "BLOCK") { let name = null, j = k + 1; while (j < pairs.length && pairs[j][0] !== "0") { if (pairs[j][0] === "2") name = pairs[j][1]; j++; } curBlock = name || "BLK" + k; blocks[curBlock] = { segs: [], polys: [] }; k = j; continue; }
    if (c === "0" && v === "ENDBLK") { curBlock = null; k++; continue; }
    if (c === "0" && v === "LINE") { const p = {}; let lay = "0", j = k + 1; while (j < pairs.length && pairs[j][0] !== "0") { if (pairs[j][0] === "8") lay = pairs[j][1]; else p[pairs[j][0]] = num(pairs[j][1]); j++; } if (p["10"] != null && p["11"] != null) target().segs.push([[p["10"], p["20"]], [p["11"], p["21"]], lay]); k = j; continue; }
    if (c === "0" && v === "LWPOLYLINE") {
      // bulge (код 42) = tan(θ/4) на дъгов сегмент — чест при врати и заоблени стени
      const pts = []; const bulges = []; let closed = false, lay = "0", lx = null, pendBulge = 0, j = k + 1;
      while (j < pairs.length && pairs[j][0] !== "0") {
        const cc = pairs[j][0];
        if (cc === "8") lay = pairs[j][1];
        if (cc === "70") closed = (num(pairs[j][1]) & 1) === 1;
        if (cc === "10") lx = num(pairs[j][1]);
        if (cc === "20" && lx != null) { pts.push([lx, num(pairs[j][1])]); bulges.push(0); lx = null; }
        if (cc === "42" && pts.length) bulges[pts.length - 1] = num(pairs[j][1]);
        j++;
      }
      const T = target();
      const emitSeg = (p0, p1, bulge) => {
        if (!bulge || Math.abs(bulge) < 1e-6) { T.segs.push([p0, p1, lay]); return; }
        // Дъга от bulge: θ = 4·atan(b); радиус и център по формулата на DXF
        const th = 4 * Math.atan(bulge);
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1], d = Math.hypot(dx, dy);
        if (d < 1e-9) return;
        const r = d / (2 * Math.sin(Math.abs(th) / 2));
        const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
        const h = Math.sqrt(Math.max(0, r * r - (d / 2) * (d / 2))) * (bulge > 0 ? 1 : -1);
        const cx2 = mx - (dy / d) * h, cy2 = my + (dx / d) * h;
        const a0 = Math.atan2(p0[1] - cy2, p0[0] - cx2), a1 = a0 + th;
        const nSeg = Math.max(3, Math.ceil(Math.abs(th) / (Math.PI / 12)));
        let px2 = p0[0], py2 = p0[1];
        for (let t = 1; t <= nSeg; t++) {
          const a = a0 + (th * t) / nSeg;
          const x2 = cx2 + r * Math.cos(a), y2 = cy2 + r * Math.sin(a);
          T.segs.push([[px2, py2], [x2, y2], lay]);
          px2 = x2; py2 = y2;
        }
      };
      for (let m = 1; m < pts.length; m++) emitSeg(pts[m - 1], pts[m], bulges[m - 1]);
      if (closed && pts.length >= 3) { emitSeg(pts[pts.length - 1], pts[0], bulges[pts.length - 1]); T.polys.push(pts); }
      k = j; continue;
    }
    if (c === "0" && v === "POLYLINE") { let lay = "0", closed = false, j = k + 1; while (j < pairs.length && pairs[j][0] !== "0") { if (pairs[j][0] === "8") lay = pairs[j][1]; if (pairs[j][0] === "70") closed = (num(pairs[j][1]) & 1) === 1; j++; } const pts = []; while (j < pairs.length) { const c2 = pairs[j][0], v2 = pairs[j][1]; if (c2 === "0" && v2 === "VERTEX") { const p = {}; j++; while (j < pairs.length && pairs[j][0] !== "0") { p[pairs[j][0]] = num(pairs[j][1]); j++; } if (p["10"] != null) pts.push([p["10"], p["20"]]); continue; } if (c2 === "0" && v2 === "SEQEND") { j++; break; } if (c2 === "0") break; j++; } const T = target(); for (let m = 1; m < pts.length; m++) T.segs.push([pts[m - 1], pts[m], lay]); if (closed && pts.length >= 3) { T.segs.push([pts[pts.length - 1], pts[0], lay]); T.polys.push(pts); } k = j; continue; }
    if (c === "0" && (v === "ARC" || v === "CIRCLE")) { const p = {}; let lay = "0", j = k + 1; while (j < pairs.length && pairs[j][0] !== "0") { if (pairs[j][0] === "8") lay = pairs[j][1]; else p[pairs[j][0]] = num(pairs[j][1]); j++; } if (p["10"] != null && p["40"] != null) { if (v === "CIRCLE") emitArc(target(), p["10"], p["20"], p["40"], 0, 360, lay); else emitArc(target(), p["10"], p["20"], p["40"], p["50"] || 0, p["51"] != null ? p["51"] : 360, lay); } k = j; continue; }
    if (c === "0" && v === "SPLINE") { const pts = []; let lay = "0", lx = null, j = k + 1; while (j < pairs.length && pairs[j][0] !== "0") { const cc = pairs[j][0]; if (cc === "8") lay = pairs[j][1]; if (cc === "10") lx = num(pairs[j][1]); if (cc === "20" && lx != null) { pts.push([lx, num(pairs[j][1])]); lx = null; } j++; } const T = target(); for (let m2 = 1; m2 < pts.length; m2++) T.segs.push([pts[m2 - 1], pts[m2], lay]); k = j; continue; }
    if (c === "0" && v === "ELLIPSE") {
      // ELLIPSE: 10/20=център, 11/21=вектор голяма полуос, 40=съотношение малка/голяма, 41/42=начален/краен параметър (rad)
      const p = {}; let lay = "0", j = k + 1;
      while (j < pairs.length && pairs[j][0] !== "0") { if (pairs[j][0] === "8") lay = pairs[j][1]; else p[pairs[j][0]] = num(pairs[j][1]); j++; }
      if (p["10"] != null && p["11"] != null) {
        const cx2 = p["10"], cy2 = p["20"], mx2 = p["11"], my2 = p["21"];
        const ratio = p["40"] ?? 1, t0 = p["41"] ?? 0, t1e = (p["42"] ?? (2 * Math.PI));
        const t1 = t1e > t0 ? t1e : t1e + 2 * Math.PI;
        const a = Math.hypot(mx2, my2), rot2 = Math.atan2(my2, mx2), b = a * ratio;
        const nSeg = Math.max(8, Math.ceil(((t1 - t0) / (2 * Math.PI)) * 32));
        const T = target();
        let px2 = null, py2 = null;
        for (let t = 0; t <= nSeg; t++) {
          const u = t0 + ((t1 - t0) * t) / nSeg;
          const ex = a * Math.cos(u), ey = b * Math.sin(u);
          const x2 = cx2 + ex * Math.cos(rot2) - ey * Math.sin(rot2);
          const y2 = cy2 + ex * Math.sin(rot2) + ey * Math.cos(rot2);
          if (px2 != null) T.segs.push([[px2, py2], [x2, y2], lay]);
          px2 = x2; py2 = y2;
        }
      }
      k = j; continue;
    }
    if (c === "0" && (v === "TEXT" || v === "MTEXT")) {
      // Съхраняваме текстовете за разпознаване на помещения и анотации
      const p = {}; let lay = "0", txt = "", j = k + 1;
      while (j < pairs.length && pairs[j][0] !== "0") {
        const cc = pairs[j][0];
        if (cc === "8") lay = pairs[j][1];
        else if (cc === "1") txt = pairs[j][1];
        else if (cc === "3") txt += pairs[j][1]; // MTEXT продължения
        else p[cc] = num(pairs[j][1]);
        j++;
      }
      if (txt && p["10"] != null) {
        // Изчисти MTEXT форматиращи кодове: {\fArial|b0;...}, \P (нов ред), %%u
        const clean = txt.replace(/\{\\[^;]*;/g, "").replace(/\}/g, "").replace(/\\P/g, " ").replace(/%%[udco]/gi, "").replace(/\\[A-Za-z][^;]*;/g, "").trim();
        if (clean) texts.push({ x: p["10"], y: p["20"], h: p["40"] || 2.5, text: clean, layer: lay });
      }
      k = j; continue;
    }
    if (c === "0" && v === "INSERT") { const p = {}; let name = null, lay = "0", j = k + 1; while (j < pairs.length && pairs[j][0] !== "0") { if (pairs[j][0] === "2") name = pairs[j][1]; else if (pairs[j][0] === "8") lay = pairs[j][1]; else p[pairs[j][0]] = num(pairs[j][1]); j++; }
      const B = blocks[name];
      if (B) {
        // sx/sy могат да са отрицателни (огледален блок) — формулата ги поддържа директно
        const ix = p["10"] || 0, iy = p["20"] || 0;
        const sx = p["41"] ?? 1, sy = p["42"] ?? (p["41"] ?? 1);
        const rot = ((p["50"] || 0) * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);
        const TR = (pt) => [ix + pt[0] * sx * cr - pt[1] * sy * sr, iy + pt[0] * sx * sr + pt[1] * sy * cr];
        const T = target(); // вложени блокове: INSERT вътре в BLOCK отива в блока, не в root
        for (const sg of B.segs) T.segs.push([TR(sg[0]), TR(sg[1]), sg[2] === "0" ? lay : sg[2]]);
        for (const pl of B.polys) T.polys.push(pl.map(TR));
      } k = j; continue; }
    k++;
  }
  let insunits = 0;
  const iu = text.indexOf("$INSUNITS");
  if (iu >= 0) { const m2 = text.slice(iu, iu + 80).match(/70[\r\n\s]+(\d+)/); if (m2) insunits = +m2[1]; }
  return { segs, polys, texts, insunits };
}

// Автоматично разпознаване на роля на DXF слой по името му
// Роли: wall (стена/препятствие), opening (врата/прозорец), furniture (обзавеждане),
//       sanitary (санитария), axis (оси/коти), ignore (без визуализация)
function classifyLayer(name) {
  const n = String(name || "").toLowerCase();
  // Приоритет 1: отвори (врати, прозорци)
  if (/door|vrat|врат|window|proz|проз|otvor|отвор|op[e]?n/.test(n)) return "opening";
  // Приоритет 2: санитария (полезна за баня разпознаване)
  if (/sanit|сани|wc|toilet|bath|бан|мивк|sink|шахт/.test(n)) return "sanitary";
  // Приоритет 3: обзавеждане (показва се бледо, помага за ориентация на контакти)
  if (/furn|мебел|mebel|обзав|equip|обор|kitchen.*unit|шкаф|легл|bed|маси|desk|бюро/.test(n)) return "furniture";
  // Приоритет 4: оси и коти (тънки, бледи — за ориентация)
  if (/osi|osy|axis|ос[еи]?$|grid|растер|мрежа|кот|dim|размер|lev/.test(n)) return "axis";
  // Приоритет 5: игнорирани (текст, щриховки, чужди специалности)
  if (/text|텍스트|hatch|щрих|note|анот|leg|легенд|title|рамк|frame|точк|point|geode|геодез|rgo|изглед|izgled|фасад|fasad|разрез|razrez|klim|klima|ov_|овк|hvac|вик|vik|ел[._-]|elektro|electr|осветл|contact|контакт|силов/.test(n)) return "ignore";
  // Приоритет 6: стени и конструкция
  if (/wall|стен|sten|zid|зид|partition|прегр|a-?wall|ar[-_]?w|constr|конструк|column|колон|beton|бетон/.test(n)) return "wall";
  return "wall"; // неразпознат слой с геометрия → приема се за препятствие (може да се смени ръчно)
}

// Автоматично разпознаване на врати: дъга (~90°) + къс сегмент близо до стена
// Връща позиции на вратите за snap и авто-разположение на ключове
function detectDoors(segs, vecLayers) {
  const doors = [];
  const openingSegs = segs.filter(sg => {
    const role = vecLayers ? ((vecLayers[sg[2]] || {}).role || "wall") : classifyLayer(sg[2]);
    return role === "opening";
  });
  if (!openingSegs.length) return doors;
  // Union-Find със spatial grid (O(n·k) вместо O(n²))
  const CELL = 0.3;
  const parent = openingSegs.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
  const grid = new Map();
  const keyOf = (x, y) => Math.floor(x / CELL) + "," + Math.floor(y / CELL);
  openingSegs.forEach((sg, i) => {
    for (const pt of [sg[0], sg[1]]) {
      const k = keyOf(pt[0], pt[1]);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
  });
  // Съединявай сегменти чиито крайни точки са в съседни клетки
  openingSegs.forEach((sg, i) => {
    for (const pt of [sg[0], sg[1]]) {
      const cx = Math.floor(pt[0] / CELL), cy = Math.floor(pt[1] / CELL);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const cell = grid.get((cx + dx) + "," + (cy + dy));
        if (!cell) continue;
        for (const j of cell) {
          if (j === i) continue;
          const s2 = openingSegs[j];
          const d = Math.min(
            Math.hypot(pt[0]-s2[0][0], pt[1]-s2[0][1]),
            Math.hypot(pt[0]-s2[1][0], pt[1]-s2[1][1])
          );
          if (d < CELL) union(i, j);
        }
      }
    }
  });
  // Събери клъстерите
  const clusters = new Map();
  openingSegs.forEach((sg, i) => {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(sg);
  });
  for (const cluster of clusters.values()) {
    let minX=1e9, minY=1e9, maxX=-1e9, maxY=-1e9;
    for (const sg2 of cluster) for (const pt of [sg2[0], sg2[1]]) {
      minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]);
      minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
    }
    const w = maxX - minX, h = maxY - minY, size = Math.max(w, h);
    if (size >= 0.55 && size <= 2.0 && cluster.length >= 4) {
      doors.push({ x: (minX+maxX)/2, y: (minY+maxY)/2, w: size, segs: cluster.length });
    }
  }
  return doors;
}

// ─── Разпознаване на обзавеждане от furniture слоевете ──────────────────
// Клъстеризира сегментите в отделни мебели (bounding boxes)
function detectFurniture(segs, vecLayers) {
  const furnSegs = [];
  for (const sg of segs) {
    const role = vecLayers ? ((vecLayers[sg[2]] || {}).role || "wall") : classifyLayer(sg[2]);
    if (role === "furniture" || role === "sanitary") furnSegs.push({ sg, role });
  }
  if (!furnSegs.length) return [];
  // Union-Find + spatial grid — O(n·k)
  const CELL = 0.25;
  const parent = furnSegs.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
  const grid = new Map();
  furnSegs.forEach((fs, i) => {
    for (const pt of [fs.sg[0], fs.sg[1]]) {
      const k = Math.floor(pt[0] / CELL) + "," + Math.floor(pt[1] / CELL);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
  });
  furnSegs.forEach((fs, i) => {
    for (const pt of [fs.sg[0], fs.sg[1]]) {
      const cx = Math.floor(pt[0] / CELL), cy = Math.floor(pt[1] / CELL);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const cell = grid.get((cx + dx) + "," + (cy + dy));
        if (!cell) continue;
        for (const j of cell) {
          if (j === i) continue;
          const s2 = furnSegs[j].sg;
          const d = Math.min(
            Math.hypot(pt[0]-s2[0][0], pt[1]-s2[0][1]),
            Math.hypot(pt[0]-s2[1][0], pt[1]-s2[1][1])
          );
          if (d < CELL) union(i, j);
        }
      }
    }
  });
  const groups = new Map();
  furnSegs.forEach((fs, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(fs);
  });
  const clusters = [];
  for (const cluster of groups.values()) {
    let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
    for (const cs of cluster) for (const pt of [cs.sg[0], cs.sg[1]]) {
      minX=Math.min(minX,pt[0]); maxX=Math.max(maxX,pt[0]);
      minY=Math.min(minY,pt[1]); maxY=Math.max(maxY,pt[1]);
    }
    const w = maxX-minX, h = maxY-minY;
    const isSanitary = cluster.some(cs => cs.role === "sanitary");
    if (Math.max(w,h) < 0.3 || Math.max(w,h) > 6) continue;
    clusters.push({ x:(minX+maxX)/2, y:(minY+maxY)/2, w, h, minX, minY, maxX, maxY, nSegs: cluster.length, sanitary: isSanitary });
  }
  return clusters;
}

// Класификация на мебел по размери + тип на помещението
// Връща: bed / desk / counter / tv / wardrobe / table / sanitary_wc / sanitary_sink / sanitary_bath / unknown
function classifyFurniture(f, roomType) {
  const long = Math.max(f.w, f.h), short = Math.min(f.w, f.h);
  if (f.sanitary) {
    if (long >= 1.4) return "sanitary_bath";                    // вана/душ
    if (long < 0.62 && short < 0.55) return "sanitary_sink";    // мивка (компактна)
    if (long < 0.85 && short < 0.72) return "sanitary_wc";      // тоалетна чиния
    return "sanitary_sink";                                      // плот с мивка
  }
  // Легло: 1.9–2.2 × 0.9–2.0 (единично до двойно)
  if (long >= 1.85 && long <= 2.3 && short >= 0.85 && short <= 2.0 &&
      (roomType === "bedroom" || roomType === "unknown")) return "bed";
  // Бюро/работна маса: 1.2–1.8 × 0.6–0.9
  if (long >= 1.1 && long <= 1.9 && short >= 0.55 && short <= 0.95 &&
      (roomType === "office" || roomType === "classroom" || roomType === "unknown")) return "desk";
  // Кухненски плот: дълъг >1.8 и тесен ≤0.7, в кухня
  if (long >= 1.8 && short <= 0.75 && (roomType === "kitchen" || roomType === "restaurant")) return "counter";
  // TV шкаф: дълъг 1.2–2.5, тесен ≤0.6, в хол
  if (long >= 1.2 && long <= 2.6 && short <= 0.6 && roomType === "living") return "tv";
  // Гардероб: 1.0–3.0 × 0.55–0.7
  if (long >= 1.0 && short >= 0.5 && short <= 0.72) return "wardrobe";
  // Маса (трапезна/конферентна): едро, съотношение < 2.5
  if (long >= 1.2 && short >= 0.7 && long / short < 2.6) return "table";
  return "unknown";
}

// Правила за контакти по тип мебел (Наредба №1/2010 + практика)
// Връща масив от { type, x, y, note } за поставяне
function socketsForFurniture(f, kind, nearestWall) {
  const out = [];
  // Позиция до стената (изместване навън от мебелта към стената)
  const wx = nearestWall ? nearestWall.x : f.x;
  const wy = nearestWall ? nearestWall.y : f.y;
  const alongX = f.w >= f.h; // мебелта е хоризонтална
  if (kind === "bed") {
    // Контакт от двете страни на таблата (нощни шкафчета)
    if (alongX) {
      out.push({ type: "sock2", x: f.minX - 0.3, y: wy, note: "легло ляво" });
      out.push({ type: "sock2", x: f.maxX + 0.3, y: wy, note: "легло дясно" });
    } else {
      out.push({ type: "sock2", x: wx, y: f.minY - 0.3, note: "легло горе" });
      out.push({ type: "sock2", x: wx, y: f.maxY + 0.3, note: "легло долу" });
    }
  } else if (kind === "desk") {
    // Двоен контакт + LAN до бюрото
    out.push({ type: "sock2", x: wx, y: wy, note: "бюро" });
    out.push({ type: "lan", x: wx + (alongX ? 0.3 : 0), y: wy + (alongX ? 0 : 0.3), note: "бюро LAN" });
  } else if (kind === "counter") {
    // Кухненски плот: контакт през ~1.2 m над плота
    const n = Math.max(2, Math.round(Math.max(f.w, f.h) / 1.2));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      out.push({
        type: "sock2",
        x: alongX ? f.minX + t * f.w : wx,
        y: alongX ? wy : f.minY + t * f.h,
        note: "плот " + (i + 1),
      });
    }
  } else if (kind === "tv") {
    // TV зона: двоен контакт + TV розетка
    out.push({ type: "sock2", x: f.x, y: wy, note: "TV" });
    out.push({ type: "tv", x: f.x + 0.35, y: wy, note: "TV антена" });
  } else if (kind === "table") {
    // Маса: 1 контакт наблизо
    out.push({ type: "sock", x: wx, y: wy, note: "маса" });
  } else if (kind === "sanitary_sink") {
    // До мивка: влагозащитен контакт (за сешоар/самобръсначка), мин 0.6 m от ръба
    out.push({ type: "sockH", x: f.x + (alongX ? 0 : 0.7), y: f.y - (alongX ? 0.7 : 0), note: "мивка WP" });
  }
  // sanitary_wc, sanitary_bath, wardrobe → без контакти (зона 0/1/2 по Наредба №1 чл.132)
  return out;
}

// Пълен алгоритъм: разпознато обзавеждане + помещения → контакти snap-нати към стени
function autoPowerFromFurniture(vec, vecLayers, dxfRooms) {
  const furniture = detectFurniture(vec, vecLayers);
  if (!furniture.length) return { items: [], report: [], furniture: [] };
  // Стенни сегменти за snap
  const walls = vec.filter(sg => {
    const role = vecLayers ? ((vecLayers[sg[2]] || {}).role || "wall") : "wall";
    return role === "wall";
  });
  // Най-близка точка по стена от дадена точка (до 1.5 m)
  const snapWall = (x, y) => {
    let best = null;
    for (const sg of walls) {
      const dx = sg[1][0]-sg[0][0], dy = sg[1][1]-sg[0][1], L2 = dx*dx+dy*dy;
      if (L2 < 1e-9) continue;
      let t = ((x-sg[0][0])*dx + (y-sg[0][1])*dy) / L2;
      t = Math.max(0, Math.min(1, t));
      const qx = sg[0][0]+t*dx, qy = sg[0][1]+t*dy, d = Math.hypot(x-qx, y-qy);
      if (d < 1.5 && (!best || d < best.d)) best = { x: qx, y: qy, d };
    }
    return best;
  };
  // Помещение на мебел (по центъра)
  const roomOf = (f) => {
    for (const r of dxfRooms || []) {
      if (dxfPtInPoly(f.x, f.y, r.poly.map(p => [p.x, p.y]))) return r;
    }
    return null;
  };
  const items = [];
  const report = [];
  const annotated = [];
  let idBase = Date.now();
  for (const f of furniture) {
    const room = roomOf(f);
    const rtype = room ? (room.rtype || classifyDxfRoom(room.name)) : "unknown";
    const kind = classifyFurniture(f, rtype);
    annotated.push({ ...f, kind, roomName: room ? room.name : "—" });
    if (kind === "unknown" || kind === "wardrobe" || kind === "sanitary_wc" || kind === "sanitary_bath") continue;
    const wall = snapWall(f.x, f.y);
    const socks = socketsForFurniture(f, kind, wall);
    for (const s of socks) {
      // Snap всяка позиция към стената
      const w2 = snapWall(s.x, s.y);
      items.push({
        id: idBase++,
        type: s.type,
        x: +(w2 ? w2.x : s.x).toFixed(2),
        y: +(w2 ? w2.y : s.y).toFixed(2),
        rot: 0,
        auto: true,
        note: s.note,
      });
    }
    if (socks.length) report.push((room ? room.name + ": " : "") + kind + " → " + socks.length + " изв.");
  }
  // Дедупликация: не слагай контакт на <0.4 m от друг
  const dedup = [];
  for (const it of items) {
    if (!dedup.some(d => Math.hypot(d.x-it.x, d.y-it.y) < 0.4 && d.type === it.type)) dedup.push(it);
  }
  return { items: dedup, report, furniture: annotated };
}

// ─── Авто осветление по помещения (растер по площ, EN 12464-1) ──────────
// Тип на тялото и растер според типа на помещението
const ROOM_LIGHT_RULES = {
  bathroom:        { type: "lumD", per_m2: 1/4,  minN: 1 },  // луни на 4 m²
  kitchen:         { type: "lumD", per_m2: 1/3.5, minN: 2 },
  living:          { type: "lum",  per_m2: 1/12, minN: 1 },
  bedroom:         { type: "lum",  per_m2: 1/14, minN: 1 },
  corridor:        { type: "lumD", per_m2: 1/5,  minN: 1 },
  office:          { type: "lumL", per_m2: 1/6,  minN: 2 },  // линейни за UGR
  storage:         { type: "lum",  per_m2: 1/10, minN: 1 },
  technical:       { type: "lum",  per_m2: 1/8,  minN: 1 },
  stairs:          { type: "lumE", per_m2: 1/8,  minN: 1 },  // с аварийна функция
  hall_industrial: { type: "lum",  per_m2: 1/20, minN: 2 },  // highbay еквивалент
  retail:          { type: "lumL", per_m2: 1/5,  minN: 2 },
  conference:      { type: "lumL", per_m2: 1/6,  minN: 2 },
  garage:          { type: "lumL", per_m2: 1/10, minN: 1 },
  terrace:         { type: "lumW", per_m2: 1/12, minN: 1 },
  medical:         { type: "lumL", per_m2: 1/4,  minN: 2 },
  classroom:       { type: "lumL", per_m2: 1/5,  minN: 4 },
  restaurant:      { type: "lum",  per_m2: 1/8,  minN: 2 },
  gym:             { type: "lumL", per_m2: 1/8,  minN: 2 },
  unknown:         { type: "lum",  per_m2: 1/10, minN: 1 },
};

// Равномерен растер от N точки в полигон (грид, филтриран по point-in-poly)
function gridInPoly(poly, n) {
  if (!poly || poly.length < 3 || n < 1) return [];
  let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
  for (const p of poly) { minX=Math.min(minX,p.x); maxX=Math.max(maxX,p.x); minY=Math.min(minY,p.y); maxY=Math.max(maxY,p.y); }
  const W = maxX-minX, H = maxY-minY;
  if (W < 0.3 || H < 0.3) return [];
  // Грид по съотношение на страните
  const cols = Math.max(1, Math.round(Math.sqrt(n * W / H)));
  const rows = Math.max(1, Math.ceil(n / cols));
  const pts = [];
  for (let r = 0; r < rows; r++) {
    for (let cc = 0; cc < cols; cc++) {
      const x = minX + ((cc + 0.5) / cols) * W;
      const y = minY + ((r + 0.5) / rows) * H;
      if (dxfPtInPoly(x, y, poly.map(p => [p.x, p.y]))) pts.push([+x.toFixed(2), +y.toFixed(2)]);
    }
  }
  return pts;
}

// Авто осветление: за всяко помещение → тела по растер + ключ до вратата
function autoLightsFromRooms(dxfRooms, doors, vec, vecLayers) {
  const items = [];
  const report = [];
  let idBase = Date.now() + 500000;
  // Стени за snap на ключовете
  const walls = (vec || []).filter(sg => {
    const role = vecLayers ? ((vecLayers[sg[2]] || {}).role || "wall") : "wall";
    return role === "wall";
  });
  const snapWall = (x, y, maxD) => {
    let best = null;
    for (const sg of walls) {
      const dx = sg[1][0]-sg[0][0], dy = sg[1][1]-sg[0][1], L2 = dx*dx+dy*dy;
      if (L2 < 1e-9) continue;
      let t = ((x-sg[0][0])*dx + (y-sg[0][1])*dy) / L2;
      t = Math.max(0, Math.min(1, t));
      const qx = sg[0][0]+t*dx, qy = sg[0][1]+t*dy, d = Math.hypot(x-qx, y-qy);
      if (d < (maxD || 1.0) && (!best || d < best.d)) best = { x: qx, y: qy, d };
    }
    return best;
  };
  for (const room of dxfRooms || []) {
    const rtype = room.rtype || classifyDxfRoom(room.name) || "unknown";
    const rule = ROOM_LIGHT_RULES[rtype] || ROOM_LIGHT_RULES.unknown;
    const n = Math.max(rule.minN, Math.round(room.area * rule.per_m2));
    const pts = gridInPoly(room.poly, n);
    for (const [x, y] of pts) {
      items.push({ id: idBase++, type: rule.type, x, y, rot: 0, auto: true, autoLight: true, note: room.name });
    }
    // Ключ до вратата на помещението (най-близката врата до полигона, от вътрешната страна)
    if (doors && doors.length && pts.length) {
      let bestDoor = null;
      const [cx, cy] = [room.poly.reduce((s,p)=>s+p.x,0)/room.poly.length, room.poly.reduce((s,p)=>s+p.y,0)/room.poly.length];
      for (const d of doors) {
        const dist = Math.hypot(d.x - cx, d.y - cy);
        // Вратата трябва да е близо до контура на помещението (до 1 m от ръба)
        if (!bestDoor || dist < bestDoor.dist) bestDoor = { ...d, dist };
      }
      if (bestDoor && bestDoor.dist < Math.sqrt(room.area) * 1.2) {
        // Ключ на 0.3 m встрани от вратата, snap към стена
        const sw = snapWall(bestDoor.x + bestDoor.w / 2 + 0.15, bestDoor.y, 1.2) || { x: bestDoor.x + 0.4, y: bestDoor.y };
        items.push({ id: idBase++, type: pts.length > 4 ? "sw2" : "sw1", x: +sw.x.toFixed(2), y: +sw.y.toFixed(2), rot: 0, auto: true, autoLight: true, note: room.name + " ключ" });
      }
    }
    if (pts.length) report.push(room.name + ": " + pts.length + " тела" + (rtype !== "unknown" ? " (" + (DXF_ROOM_TYPE_LABELS[rtype] || rtype) + ")" : ""));
  }
  return { items, report };
}

// ─── Групиране на планираните изводи в кръгове по помещения ─────────────
// Типова мощност на символ (kW) и групиране: осветление отделно от контакти
const SYMBOL_POWER = {
  lum: 0.04, lumL: 0.05, lumD: 0.012, lumE: 0.005, lumW: 0.02, ceil: 0.06,
  sock: 0.5, sock2: 0.5, sockH: 0.5, sock3: 3.0, motor: 3.0,
  lan: 0, tv: 0, // слаботокови — без мощност
};
function groupItemsToCircuits(items, dxfRooms) {
  // Раздели по помещение (point-in-poly) и по тип (осветление/контакти)
  const roomOf = (x, y) => {
    for (const r of dxfRooms || []) if (dxfPtInPoly(x, y, r.poly.map(p => [p.x, p.y]))) return r.name;
    return "Общи";
  };
  const groups = {}; // key: room|kind → { items, pSum }
  for (const it of items) {
    const pw = SYMBOL_POWER[it.type];
    if (pw === undefined) continue; // ключове, датчици и др. не са товари
    const kind = ["lum","lumL","lumD","lumE","lumW","ceil"].includes(it.type) ? "осветление" : "контакти";
    const room = roomOf(it.x, it.y);
    const key = room + "|" + kind;
    if (!groups[key]) groups[key] = { room, kind, items: [], pSum: 0 };
    groups[key].items.push(it);
    groups[key].pSum += pw;
  }
  // Кръгове: осветление до 10 точки/1.5kW, контакти до 8 точки/3.5kW (Наредба №1)
  const circuits = [];
  for (const g of Object.values(groups)) {
    const maxPts = g.kind === "осветление" ? 10 : 8;
    const maxP   = g.kind === "осветление" ? 1.5 : 3.5;
    let cur = { name: g.room + " — " + g.kind, pts: 0, p: 0, kind: g.kind };
    let idx = 1;
    for (const it of g.items) {
      const pw = SYMBOL_POWER[it.type] || 0;
      if (cur.pts + 1 > maxPts || cur.p + pw > maxP) {
        circuits.push(cur);
        idx++;
        cur = { name: g.room + " — " + g.kind + " " + idx, pts: 0, p: 0, kind: g.kind };
      }
      cur.pts++;
      cur.p += pw;
    }
    if (cur.pts) circuits.push(cur);
  }
  return circuits;
}
function InstPlanModule({ ctx }) {
  const bp = ctx?.bus?.plan;
  const [st, setSt] = useState({ img: null, wM: bp?.wM ?? 15, hM: bp?.hM ?? 10, tool: "sock", items: [], mode: "sym", lines: [], cur: [], circuit: "1", lineKind: "power", vec: bp?.vec ?? [], vecLayers: bp?.vecLayers, dxfRooms: bp?.dxfRooms, dxfInfo: bp?.dxfInfo, panel: "РТ1", pw: 0.5, tabName: "РТ2", zoom: 1, px: 0, py: 0, snap: "auto", hover: null, rot: 0, selId: null });
  useEffect(() => { // подложката е общ ресурс: публикувай към шината за всички модули
    if (!ctx?.setBus) return;
    ctx.setBus((p) => ({ ...p, plan: { vec: st.vec, vecLayers: st.vecLayers, wM: st.wM, hM: st.hM, dxfRooms: st.dxfRooms, dxfInfo: st.dxfInfo } }));
  }, [st.vec, st.wM, st.hM, st.dxfRooms]);
  const dragRef = useRef(null);
  const moveRef = useRef(null);
  const svgRef = useRef(null);
  const snapStepOf = (s0) => s0.snap === "off" ? 0 : s0.snap === "auto" ? (s0.zoom >= 3 ? 0.05 : s0.zoom >= 2 ? 0.1 : 0.5) : +s0.snap;
  const snapPtIn = (s0, x, y, excl) => {
    const q = snapStepOf(s0);
    let sx = q > 0 ? Math.round(x / q) * q : x, sy = q > 0 ? Math.round(y / q) * q : y;
    const tol = q > 0 ? Math.min(q * 0.8, 0.2) : 0.08; // подравняване към съседи, но никога по-грубо от стъпката
    for (const it of s0.items) { if (it.id === excl) continue; if (Math.abs(sx - it.x) < tol) sx = it.x; if (Math.abs(sy - it.y) < tol) sy = it.y; }
    // прилепване към линиите на подложката (стени) — символите лягат точно върху контура
    if (s0.vec && s0.vec.length) {
      let best = null;
      for (const sg of s0.vec) {
        if (s0.vecLayers && ((s0.vecLayers[sg[2]] || {}).role || "wall") !== "wall") continue;
        const dx = sg[1][0] - sg[0][0], dy = sg[1][1] - sg[0][1], L2 = dx * dx + dy * dy;
        if (L2 < 1e-9) continue;
        let t = ((x - sg[0][0]) * dx + (y - sg[0][1]) * dy) / L2; t = Math.max(0, Math.min(1, t));
        const qx = sg[0][0] + t * dx, qy = sg[0][1] + t * dy, d = Math.hypot(x - qx, y - qy);
        if (d < 0.3 && (!best || d < best.d)) best = { x: qx, y: qy, d };
      }
      if (best) { sx = best.x; sy = best.y; }
    }
    return [Math.round(sx * 1000) / 1000, Math.round(sy * 1000) / 1000];
  };
  const updItem = (id, patch) => setSt((s0) => ({ ...s0, items: s0.items.map((it) => it.id === id ? { ...it, ...patch } : it) }));
  const histRef = useRef({ past: [], future: [], skip: false });
  useEffect(() => { // история на символите и линиите (до 40 стъпки)
    const h = histRef.current;
    if (h.skip) { h.skip = false; return; }
    const snap = JSON.stringify({ items: st.items, lines: st.lines });
    if (h.past[h.past.length - 1] !== snap) { h.past.push(snap); if (h.past.length > 40) h.past.shift(); h.future = []; }
  }, [st.items, st.lines]);
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const h = histRef.current;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) {
        if (h.past.length < 2) return; e.preventDefault();
        h.future.push(h.past.pop()); const prev = JSON.parse(h.past[h.past.length - 1]); h.skip = true;
        setSt((s0) => ({ ...s0, items: prev.items, lines: prev.lines, selId: null }));
      } else if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) {
        if (!h.future.length) return; e.preventDefault();
        const nxt = JSON.parse(h.future.pop()); h.past.push(JSON.stringify(nxt)); h.skip = true;
        setSt((s0) => ({ ...s0, items: nxt.items, lines: nxt.lines, selId: null }));
      }
    };
    const onKey2 = (e) => {
      if (/input|textarea|select/i.test((e.target && e.target.tagName) || "")) return;
      if (e.key === "Delete" || e.key === "Backspace") { setSt((s0) => s0.selId == null ? s0 : ({ ...s0, items: s0.items.filter((it) => it.id !== s0.selId), selId: null })); }
      else if (e.key.toLowerCase() === "r" && !e.ctrlKey) { setSt((s0) => s0.selId == null ? ({ ...s0, rot: ((s0.rot || 0) + 45) % 360 }) : ({ ...s0, items: s0.items.map((it) => it.id === s0.selId ? { ...it, rot: (((it.rot || 0) + 45) % 360) } : it) })); }
      else if (e.key === "Escape") { setSt((s0) => ({ ...s0, cur: [], cropMode: false, cropPt: null, selId: null })); }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onKey2);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keydown", onKey2); };
  }, []);
  const evtM = (e) => { const el = svgRef.current; if (!el || !el.getScreenCTM) return null; const pt = el.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const p = pt.matrixTransform(el.getScreenCTM().inverse()); return [p.x, p.y]; };
  const set = (k, v) => setSt((s) => ({ ...s, [k]: v }));
  const onImg = (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => set("img", String(rd.result)); rd.readAsDataURL(f); e.target.value = ""; };
  const onDxf = (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => {
    const log = [];
    const flush = () => setSt((s0) => ({ ...s0, dxfLog: log.slice() }));
    try {
      log.push("файл прочетен: " + Math.round(String(rd.result).length / 1e6 * 10) / 10 + " MB");
      let { segs, polys, texts: dxfTexts, insunits } = parseDxf(String(rd.result));
      log.push("парсване: " + segs.length + " сегмента, " + polys.length + " контура, " + (dxfTexts || []).length + " текста, INSUNITS=" + insunits);
      if (!segs.length) { toast("Няма поддържани обекти в DXF (LINE/LWPOLYLINE/ARC/INSERT). Файлът може да е DWG — запази го като DXF R2010 ASCII от CAD.", "err"); return; }
      // защита: само валидни числови координати
      segs = segs.filter((sg) => [sg[0][0], sg[0][1], sg[1][0], sg[1][1]].every(isFinite));
      if (!segs.length) { toast("Всички обекти имат невалидни координати.", "err"); return; }
      // клъстерен анализ (2 прохода): основният чертеж се търси само по стени/отвори — мебели, точки и котировки не участват
      const annot = (L) => /точк|point|geode|геодез|rgo|dim|кот|размер|osi|osy|axis|text|анот|note|изглед|izgled|разрез|razrez|фасад|fasad|leg|легенд|рамк|frame|title/i.test(L);
      let cSegs = segs.filter((sg) => !annot(sg[2] || "0"));
      if (!cSegs.length) cSegs = segs;
      const skipCluster = segs.length < 2000; // прост/чист файл — не му трябва клъстерен анализ
      const gridPass = (S, gx0, gy0, gx1, gy1, thrF) => {
        const NC = 300, dxC = (gx1 - gx0) / NC || 1, dyC = (gy1 - gy0) / NC || 1;
        const cnt = new Float64Array(NC * NC);
        const stepC = Math.min(dxC, dyC);
        for (const sg of S) {
          const len = Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]);
          const nS = Math.min(64, Math.max(1, Math.ceil(len / stepC)));
          let li = -1;
          for (let t = 0; t <= nS; t++) {
            const mx = sg[0][0] + ((sg[1][0] - sg[0][0]) * t) / nS, my = sg[0][1] + ((sg[1][1] - sg[0][1]) * t) / nS;
            if (mx < gx0 || mx > gx1 || my < gy0 || my > gy1) continue;
            const i = Math.min(NC - 1, Math.max(0, Math.floor((mx - gx0) / dxC))), j = Math.min(NC - 1, Math.max(0, Math.floor((my - gy0) / dyC)));
            const k2 = j * NC + i; if (k2 !== li) { cnt[k2]++; li = k2; }
          }
        }
        let bi = 0; for (let k = 1; k < cnt.length; k++) if (cnt[k] > cnt[bi]) bi = k;
        if (!cnt[bi]) return null;
        const thr = Math.max(1, cnt[bi] * thrF), seen = new Uint8Array(NC * NC), stk = [bi]; seen[bi] = 1;
        let ci0 = NC, ci1 = 0, cj0 = NC, cj1 = 0;
        while (stk.length) { const k = stk.pop(); const i = k % NC, j = (k - i) / NC; if (i < ci0) ci0 = i; if (i > ci1) ci1 = i; if (j < cj0) cj0 = j; if (j > cj1) cj1 = j;
          for (const dd of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const ni = i + dd[0], nj = j + dd[1]; if (ni < 0 || nj < 0 || ni >= NC || nj >= NC) continue; const nk = nj * NC + ni; if (!seen[nk] && cnt[nk] >= thr) { seen[nk] = 1; stk.push(nk); } } }
        return [gx0 + ci0 * dxC, gy0 + cj0 * dyC, gx0 + (ci1 + 1) * dxC, gy0 + (cj1 + 1) * dyC];
      };
      let fMinX = Infinity, fMaxX = -Infinity, fMinY = Infinity, fMaxY = -Infinity;
      for (const sg of cSegs) { for (const p of [sg[0], sg[1]]) { if (p[0] < fMinX) fMinX = p[0]; if (p[0] > fMaxX) fMaxX = p[0]; if (p[1] < fMinY) fMinY = p[1]; if (p[1] > fMaxY) fMaxY = p[1]; } }
      // проход 1: груб посев по цялото поле; проход 2: фина мрежа около посева (×2 разширение), праг „всяка непразна клетка"
      const seed = skipCluster ? [fMinX, fMinY, fMaxX, fMaxY] : (gridPass(cSegs, fMinX, fMinY, fMaxX, fMaxY, 0.02) || [fMinX, fMinY, fMaxX, fMaxY]);
      const sw = seed[2] - seed[0], sh = seed[3] - seed[1];
      const ref = skipCluster ? seed : (gridPass(cSegs, seed[0] - sw, seed[1] - sh, seed[2] + sw, seed[3] + sh, 0) || seed);
      const padB = Math.max(ref[2] - ref[0], ref[3] - ref[1]) * 0.06;
      let minX = ref[0] - padB, minY = ref[1] - padB, maxX = ref[2] + padB, maxY = ref[3] + padB;
      // предпазител: клъстерът е колабирал върху гъста точица → върни се към посева, после към целия чертеж
      const fullW = fMaxX - fMinX || 1, fullH = fMaxY - fMinY || 1;
      if ((maxX - minX) < fullW * 0.01 && (maxY - minY) < fullH * 0.01) { minX = seed[0] - sw * 0.05; minY = seed[1] - sh * 0.05; maxX = seed[2] + sw * 0.05; maxY = seed[3] + sh * 0.05; log.push("клъстерът бе твърде малък — ползвам грубия посев"); }
      if (!(maxX - minX > 1e-6) || !(maxY - minY > 1e-6)) { minX = fMinX; minY = fMinY; maxX = fMaxX; maxY = fMaxY; log.push("посевът също — ползвам целия чертеж"); }
      // задръж всеки сегмент, който докосва прозореца (не само по среда — да не се режат дълги стени)
      segs = segs.filter((sg) => !(Math.max(sg[0][0], sg[1][0]) < minX || Math.min(sg[0][0], sg[1][0]) > maxX || Math.max(sg[0][1], sg[1][1]) < minY || Math.min(sg[0][1], sg[1][1]) > maxY));
      log.push("клъстер: " + segs.length + " сегмента в основния чертеж");
      const CAP = 45000;
      if (segs.length > CAP) {
        const keep = [], rest = [];
        const roleCache = {};
        const roleOf2 = (L) => roleCache[L] ?? (roleCache[L] = classifyLayer(L));
        for (const sg of segs) (roleOf2(sg[2] || "0") === "ignore" ? rest : keep).push(sg);
        if (keep.length >= CAP) { const st2 = Math.ceil(keep.length / CAP); segs = keep.filter((_, i) => i % st2 === 0); }
        else { const room = CAP - keep.length; const st2 = Math.ceil(rest.length / Math.max(1, room)); segs = keep.concat(rest.filter((_, i) => i % st2 === 0)); }
        log.push("разреждане: стени/отвори изцяло (" + keep.length + "), второстепенни до общо " + segs.length);
      }
      // мащаб: единиците от заглавката + проверка за правдоподобност (план 3–600 m)
      const ext = Math.max(maxX - minX, maxY - minY);
      const UNIT_SC = { 1: 0.0254, 4: 0.001, 5: 0.01, 6: 1 };
      const cand = [];
      if (UNIT_SC[insunits] != null) cand.push(UNIT_SC[insunits]);
      cand.push(1, 0.01, 0.001);
      const fitsC = cand.filter((c) => ext * c >= 3 && ext * c <= 600);
      let sc = fitsC.length ? fitsC.reduce((b, c) => Math.abs(Math.log10((ext * c) / 60)) < Math.abs(Math.log10((ext * b) / 60)) ? c : b, fitsC[0]) : undefined;
      if (sc == null) sc = cand.reduce((b, c) => Math.abs(ext * c - 100) < Math.abs(ext * b - 100) ? c : b, cand[0]);
      const wMn = Math.ceil((maxX - minX) * sc * 10) / 10, hMn = Math.ceil((maxY - minY) * sc * 10) / 10;
      log.push("мащаб " + sc + " → план " + wMn + "×" + hMn + " m");
      const vec = segs.map((sg) => [[(sg[0][0] - minX) * sc, (maxY - sg[0][1]) * sc], [(sg[1][0] - minX) * sc, (maxY - sg[1][1]) * sc], sg[2] || "0"]);
      const vecLayers = {};
      for (const sg of vec) { const Ln = sg[2]; if (!vecLayers[Ln]) vecLayers[Ln] = { count: 0, role: classifyLayer(Ln) }; vecLayers[Ln].count++; }
      log.push("слоеве: " + Object.keys(vecLayers).length);
      // Именуване на помещенията от DXF текстовете (център на текст вътре в полигон)
      const scaledTexts = (dxfTexts || []).map(t => ({ ...t, sx: (t.x - minX) * sc, sy: (maxY - t.y) * sc }));
      const usedTxtIdx = new Set();
      const rooms = polys.map((pts, k) => {
        const p = pts.map((q) => ({ x: (q[0] - minX) * sc, y: (maxY - q[1]) * sc }));
        const A = polyArea(p);
        // Търси текст вътре в полигона
        let nm = null;
        for (let ti = 0; ti < scaledTexts.length; ti++) {
          if (usedTxtIdx.has(ti)) continue;
          const t = scaledTexts[ti];
          if (dxfPtInPoly(t.sx, t.sy, p.map(q => [q.x, q.y]))) { nm = t.text; usedTxtIdx.add(ti); break; }
        }
        return { name: nm || ("Помещение " + (k + 1)), poly: p, area: A, rtype: nm ? classifyDxfRoom(nm) : "unknown" };
      }).filter((r) => r.area > 2 && r.area < 2000);
      if (rooms.some(r => r.rtype && r.rtype !== "unknown")) log.push("именувани помещения от текстове: " + rooms.filter(r => r.rtype !== "unknown").length);
      setSt((st0) => ({ ...st0, vec, vecLayers, dxfRooms: rooms, img: null, zoom: 1, px: 0, py: 0, wM: wMn, hM: hMn, dxfLog: log.concat(["✓ визуализация"]), dxfInfo: vec.length + " линии · " + Object.keys(vecLayers).length + " слоя · план " + wMn + "×" + hMn + " m (мащаб " + (sc === 1 ? "m" : sc === 0.01 ? "cm→m" : sc === 0.001 ? "mm→m" : sc + "→m") + ")" }));
          log.push("✓ готово");
      flush();
    } catch (err) { log.push("ГРЕШКА: " + err.message); flush(); toast("Грешка при DXF внос: " + err.message, "err"); }
  }; rd.readAsText(f); e.target.value = ""; };
  const vectorize = () => { if (!st.img) return; const im = new Image(); im.onload = () => {
    const Nx = 220, Ny = Math.max(40, Math.round((Nx * im.height) / im.width));
    const cv = document.createElement("canvas"); cv.width = Nx; cv.height = Ny;
    const cx2 = cv.getContext("2d"); cx2.drawImage(im, 0, 0, Nx, Ny);
    const d = cx2.getImageData(0, 0, Nx, Ny).data; const E = new Float64Array(Nx * Ny); let sum = 0;
    for (let k = 0; k < Nx * Ny; k++) { const v = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2]; E[k] = v; sum += v; }
    const thr = sum / (Nx * Ny) * 0.85; // праг под средната яркост → стени/линии
    const segs = contourSegments(E, Nx, Ny, thr, st.wM / (Nx - 1), st.hM / (Ny - 1));
    setSt((st0) => ({ ...st0, vec: segs.map((sg) => [sg[0], sg[1], "RASTER"]), vecLayers: { RASTER: { count: segs.length, role: "wall" } } }));
  }; im.src = st.img; };
  const addItem = (e) => {
    if ((dragRef.current && dragRef.current.moved) || (moveRef.current && moveRef.current.moved)) return; // беше панорамиране/местене
    const mpt = evtM(e); if (!mpt) return;
    const rx = mpt[0], ry = mpt[1];
    if (st.cropMode) {
      if (!st.cropPt) { setSt((s0) => ({ ...s0, cropPt: [rx, ry] })); return; }
      const [x0, y0] = st.cropPt, ax = Math.min(x0, rx), bx = Math.max(x0, rx), ay = Math.min(y0, ry), by = Math.max(y0, ry);
      setSt((s0) => {
        const vec = s0.vec.filter((sg) => !(Math.max(sg[0][0], sg[1][0]) < ax || Math.min(sg[0][0], sg[1][0]) > bx || Math.max(sg[0][1], sg[1][1]) < ay || Math.min(sg[0][1], sg[1][1]) > by)).map((sg) => [[sg[0][0] - ax, sg[0][1] - ay], [sg[1][0] - ax, sg[1][1] - ay], sg[2]]);
        const rooms = (s0.dxfRooms || []).filter((r) => r.poly.some((p) => p.x >= ax && p.x <= bx && p.y >= ay && p.y <= by)).map((r) => ({ ...r, poly: r.poly.map((p) => ({ x: +(p.x - ax).toFixed(2), y: +(p.y - ay).toFixed(2) })) }));
        const wN = +(bx - ax).toFixed(1), hN = +(by - ay).toFixed(1);
        return { ...s0, vec, dxfRooms: rooms, wM: wN, hM: hN, zoom: 1, px: 0, py: 0, cropMode: false, cropPt: null, dxfInfo: vec.length + " линии · изрязана зона " + wN + "×" + hN + " m" };
      });
      return;
    }
    const q = st.zoom >= 3 ? 0.05 : 0.1;
    const x = Math.round(rx / q) * q, y = Math.round(ry / q) * q;
    setSt((s) => {
      if (s.mode === "line") {
        const near = s.items.find((it) => Math.hypot(it.x - rx, it.y - ry) < 0.45);
        if (near) { x = near.x; y = near.y; }
        let pts = [...s.cur];
        const last = pts[pts.length - 1];
        if (s.lineKind === "power" && last) {
          // силова: следва контурите — ортогонални отсечки (Г-образно: първо по X, после по Y)
          const dx = Math.abs(x - last[0]), dy = Math.abs(y - last[1]);
          if (dx > 0.05 && dy > 0.05) pts.push([x, last[1]]);
          else if (dx >= dy) return { ...s, cur: [...pts, [x, last[1]]] };
          else return { ...s, cur: [...pts, [last[0], y]] };
        }
        return { ...s, cur: [...pts, [x, y]] };
      }
      // символ: прилепване към мрежа 0,5 m + подравняване към съседни символи (±0,35 m)
      const [sx, sy] = snapPtIn(s, rx, ry, null);
      s = { ...s, selId: null };
      return { ...s, items: [...s.items, { id: Date.now(), type: s.tool, x: sx, y: sy, rot: s.rot || 0, circuit: s.circuit, panel: s.panel, pw: s.pw, name: s.tool === "tab" ? s.tabName : undefined }] };
    });
  };
  const endLine = () => setSt((s) => s.cur.length >= 2 ? { ...s, lines: [...s.lines, { id: Date.now(), circuit: s.circuit, kind: s.lineKind, pts: s.cur }], cur: [] } : { ...s, cur: [] });
  const lineLen = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]); return l; };
  const circLens = useMemo(() => { const m = {}; for (const ln of st.lines) m[ln.circuit] = (m[ln.circuit] || 0) + lineLen(ln.pts); return m; }, [st.lines]);
  useEffect(() => { const out = {}; for (const [c, l] of Object.entries(circLens)) out[c] = Math.round(l * 1.15 * 10) / 10; ctx?.setBus?.((prev) => ({ ...prev, instLens: out })); }, [circLens]);
  const onWheel = (e) => {
    const mpt = evtM(e); if (!mpt) return;
    const vw = st.wM / st.zoom, vh = st.hM / st.zoom;
    const mx = mpt[0], my = mpt[1];
    const fx = (mx - st.px) / vw, fy = (my - st.py) / vh;
    const z = Math.min(12, Math.max(1, st.zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    const nvw = st.wM / z, nvh = st.hM / z;
    setSt((s0) => ({ ...s0, zoom: z, px: Math.min(Math.max(0, mx - fx * nvw), s0.wM - nvw), py: Math.min(Math.max(0, my - fy * nvh), s0.hM - nvh) }));
  };
  const onMouseDown = (e) => { if (e.shiftKey || e.button === 1) { dragRef.current = { sx: e.clientX, sy: e.clientY, px: st.px, py: st.py, moved: false }; e.preventDefault(); } };
  const onMouseMove = (e) => {
    const m = evtM(e);
    if (moveRef.current) {
      const mm = moveRef.current; mm.moved = true;
      if (m) setSt((s0) => { const [sx, sy] = snapPtIn(s0, m[0], m[1], mm.id); return { ...s0, items: s0.items.map((it) => it.id === mm.id ? { ...it, x: sx, y: sy } : it) }; });
      return;
    }
    const d = dragRef.current;
    if (d) {
      const rc = e.currentTarget.getBoundingClientRect();
      const vw = st.wM / st.zoom, vh = st.hM / st.zoom;
      const dx = ((e.clientX - d.sx) / rc.width) * vw, dy = ((e.clientY - d.sy) / rc.height) * vh;
      if (Math.abs(dx) + Math.abs(dy) > 0.02) d.moved = true;
      setSt((s0) => ({ ...s0, px: Math.min(Math.max(0, d.px - dx), s0.wM - vw), py: Math.min(Math.max(0, d.py - dy), s0.hM - vh) }));
      return;
    }
    if (m) setSt((s0) => ({ ...s0, hover: m }));
  };
  const onMouseUp = () => { setTimeout(() => { dragRef.current = null; moveRef.current = null; }, 0); };
  const zoomBtn = (f) => setSt((s0) => { const z = Math.min(12, Math.max(1, s0.zoom * f)); const nvw = s0.wM / z, nvh = s0.hM / z; const cx0 = s0.px + s0.wM / s0.zoom / 2, cy0 = s0.py + s0.hM / s0.zoom / 2; return { ...s0, zoom: z, px: Math.min(Math.max(0, cx0 - nvw / 2), s0.wM - nvw), py: Math.min(Math.max(0, cy0 - nvh / 2), s0.hM - nvh) }; });
  const circSums = useMemo(() => {
    const m = {};
    for (const it of st.items) {
      if (it.type === "tab" || !it.circuit) continue;
      const k = (it.panel || "?") + "|" + it.circuit;
      if (!m[k]) m[k] = { panel: it.panel || "?", circuit: it.circuit, n: 0, kw: 0 };
      m[k].n++; m[k].kw += +it.pw || 0;
    }
    return Object.values(m).sort((a, b) => a.panel.localeCompare(b.panel) || (+a.circuit) - (+b.circuit));
  }, [st.items]);
  const treeKw = (panel, circuit) => {
    const t = ctx && ctx.bus && ctx.bus.tree; if (!t) return null;
    let found = null;
    const findP = (n) => { if (n.type !== "load" && n.name === panel) return n; for (const c of n.children || []) { const f = findP(c); if (f) return f; } return null; };
    const p = findP(t); if (!p) return null;
    const ch = (p.children || [])[+circuit - 1];
    return ch && ch.type === "load" ? (ch.p || 0) * (ch.qty || 1) : null;
  };
  const applySums = () => {
    ctx?.setBus?.((prev) => {
      const tree = JSON.parse(JSON.stringify(prev.tree));
      let maxId = 1000; const scan = (n) => { maxId = Math.max(maxId, n.id || 0); (n.children || []).forEach(scan); }; scan(tree);
      const findP = (n, nm) => { if (n.type !== "load" && n.name === nm) return n; for (const c of n.children || []) { const f = findP(c, nm); if (f) return f; } return null; };
      for (const g of circSums) {
        const p = findP(tree, g.panel); if (!p) continue;
        p.children = p.children || [];
        const ch = p.children[+g.circuit - 1];
        if (ch && ch.type === "load") { ch.p = Math.round(g.kw * 100) / 100; ch.qty = 1; }
        else p.children.push({ id: ++maxId, type: "load", name: "Извод " + g.circuit + " (от план)", qty: 1, p: Math.round(g.kw * 100) / 100, cosphi: 0.95, ku: 0.7, phase: "L1", char: "B", device: "mcb", h: 8 });
      }
      return { ...prev, tree };
    });
    toast("Мощностите от плана са приложени в дървото.", "ok");
  };
  const wallGrid = useMemo(() => {
    if (!st.vec || !st.vec.length) return null;
    const q = 0.25, nx = Math.ceil(st.wM / q) + 1, ny = Math.ceil(st.hM / q) + 1;
    if (nx * ny > 250000) return null; // предпазител за огромни планове
    const blocked = new Uint8Array(nx * ny);
    const roleOf = (sg) => st.vecLayers ? ((st.vecLayers[sg[2]] || {}).role || "wall") : "wall";
    for (const sg of st.vec) {
      if (roleOf(sg) !== "wall") continue;
      const L = Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]);
      const n = Math.max(1, Math.ceil(L / (q / 2)));
      for (let k = 0; k <= n; k++) {
        const x = sg[0][0] + ((sg[1][0] - sg[0][0]) * k) / n, y = sg[0][1] + ((sg[1][1] - sg[0][1]) * k) / n;
        const i = Math.round(x / q), j = Math.round(y / q);
        if (i >= 0 && j >= 0 && i < nx && j < ny) blocked[j * nx + i] = 1;
      }
    }
    return { q, nx, ny, blocked };
  }, [st.vec, st.vecLayers, st.wM, st.hM]);
  const astar = (g, ax, ay, bx, by) => {
    const q = g.q, si = Math.round(ax / q), sj = Math.round(ay / q), gi = Math.round(bx / q), gj = Math.round(by / q);
    const K = (i, j) => j * g.nx + i;
    const open = [[Math.abs(si - gi) + Math.abs(sj - gj), 0, si, sj]];
    const came = {}, cost = {}; cost[K(si, sj)] = 0;
    let iter = 0;
    while (open.length && iter++ < 40000) {
      open.sort((a, b) => a[0] - b[0]);
      const nd = open.shift(), c = nd[1], i = nd[2], j = nd[3];
      if (i === gi && j === gj) break;
      for (const dd of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + dd[0], nj = j + dd[1];
        if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.ny) continue;
        const k = K(ni, nj), w = g.blocked[k] ? 60 : 1, nc = c + w;
        if (cost[k] === undefined || nc < cost[k]) { cost[k] = nc; came[k] = K(i, j); open.push([nc + Math.abs(ni - gi) + Math.abs(nj - gj), nc, ni, nj]); }
      }
    }
    const gk = K(gi, gj);
    if (came[gk] === undefined && gk !== K(si, sj)) return null;
    const path = []; let k = gk;
    while (k !== undefined && k !== K(si, sj)) { path.push([(k % g.nx) * q, Math.floor(k / g.nx) * q]); k = came[k]; }
    path.push([si * q, sj * q]); path.reverse();
    const out = [path[0]];
    for (let i = 1; i < path.length - 1; i++) { const a = out[out.length - 1], b = path[i], c2 = path[i + 1]; if ((b[0] - a[0]) * (c2[1] - b[1]) !== (b[1] - a[1]) * (c2[0] - b[0])) out.push(b); }
    out.push(path[path.length - 1]);
    return out;
  };
  const buildRoute = (s0, panel, circuit, kind) => {
    const pts = s0.items.filter((i) => i.type !== "tab" && (i.panel || "") === panel && String(i.circuit || "") === String(circuit));
    if (!pts.length) return null;
    const tab = s0.items.find((i) => i.type === "tab" && i.name === panel) || s0.items.find((i) => i.type === "tab");
    let cur = tab ? [tab.x, tab.y] : [pts[0].x, pts[0].y];
    const rest = pts.map((p) => [p.x, p.y]).filter((p) => !tab || p[0] !== cur[0] || p[1] !== cur[1]);
    const path = [cur];
    while (rest.length) { let bi = 0, bd = Infinity; rest.forEach((p, i) => { const d = Math.hypot(p[0] - cur[0], p[1] - cur[1]); if (d < bd) { bd = d; bi = i; } }); cur = rest.splice(bi, 1)[0]; path.push(cur); }
    const pl = [path[0]];
    for (let i = 1; i < path.length; i++) {
      const a = pl[pl.length - 1], b = path[i];
      if (kind === "power" && wallGrid) {
        const seg = astar(wallGrid, a[0], a[1], b[0], b[1]);
        if (seg && seg.length > 1) { for (let k = 1; k < seg.length; k++) pl.push(seg[k]); pl.push(b); continue; }
      }
      if (kind === "power" && Math.abs(b[0] - a[0]) > 0.05 && Math.abs(b[1] - a[1]) > 0.05) pl.push([b[0], a[1]]);
      pl.push(b);
    }
    return pl;
  };
  const autoConnect = () => setSt((s0) => {
    const pl = buildRoute(s0, s0.panel, s0.circuit, s0.lineKind);
    if (!pl) return s0;
    const lines = s0.lines.filter((l) => !(l.auto && l.panelKey === s0.panel && String(l.circuit) === String(s0.circuit)));
    return { ...s0, lines: [...lines, { id: Date.now(), circuit: s0.circuit, kind: s0.lineKind, pts: pl, auto: true, panelKey: s0.panel }], cur: [] };
  });
  const autoConnectAll = () => setSt((s0) => {
    const groups = {};
    for (const it of s0.items) { if (it.type === "tab" || !it.circuit) continue; const k = (it.panel || "?") + "|" + it.circuit; if (!groups[k]) groups[k] = { panel: it.panel || "?", circuit: it.circuit, lum: 0, n: 0 }; groups[k].n++; if (String(it.type).startsWith("lum") || it.type === "ceil") groups[k].lum++; }
    let lines = s0.lines.filter((l) => !l.auto);
    let id = Date.now();
    for (const g of Object.values(groups)) {
      const kind = g.lum > g.n / 2 ? "light" : "power";
      const pl = buildRoute(s0, g.panel, g.circuit, kind);
      if (pl) lines.push({ id: ++id, circuit: g.circuit, kind, pts: pl, auto: true, panelKey: g.panel });
    }
    return { ...s0, lines, cur: [] };
  });
  const [bgImg, setBgImg] = useState(null);
  useEffect(() => { // второстепенните слоеве (мебели, стелажи…) като бърза растерна подложка
    if (!st.vec || st.vec.length < 3000) { setBgImg(null); return; }
    try {
      const Wp = 2400, sc2 = Wp / st.wM, Hp = Math.max(10, Math.round(st.hM * sc2));
      const cv = document.createElement("canvas"); cv.width = Wp; cv.height = Hp;
      const g2 = cv.getContext("2d"); g2.strokeStyle = "#c7d2da"; g2.lineWidth = 1; g2.beginPath();
      let n2 = 0;
      for (const sg of st.vec) {
        const role = st.vecLayers ? ((st.vecLayers[sg[2]] || {}).role || "wall") : "wall";
        if (role !== "ignore") continue;
        g2.moveTo(sg[0][0] * sc2, sg[0][1] * sc2); g2.lineTo(sg[1][0] * sc2, sg[1][1] * sc2); n2++;
      }
      g2.stroke();
      setBgImg(n2 ? cv.toDataURL("image/png") : null);
    } catch (err) { setBgImg(null); }
  }, [st.vec, st.vecLayers, st.wM, st.hM]);
  const podPaths = useMemo(() => {
    if (!st.vec || !st.vec.length) return null;
    let wall = "", opening = "", furniture = "", sanitary = "", axis = "";
    for (const sg of st.vec) {
      const role = st.vecLayers ? ((st.vecLayers[sg[2]] || {}).role || "wall") : "wall";
      if (role === "ignore") continue;
      const d = "M" + sg[0][0].toFixed(2) + " " + sg[0][1].toFixed(2) + "L" + sg[1][0].toFixed(2) + " " + sg[1][1].toFixed(2);
      if (role === "wall") wall += d;
      else if (role === "opening") opening += d;
      else if (role === "furniture") furniture += d;
      else if (role === "sanitary") sanitary += d;
      else if (role === "axis") axis += d;
      else wall += d;
    }
    return { wall, opening, furniture, sanitary, axis };
  }, [st.vec, st.vecLayers]);

  // Разпознати врати (за snap на ключове до тях)
  const detectedDoors = useMemo(() => {
    if (!st.vec || !st.vec.length) return [];
    try { return detectDoors(st.vec, st.vecLayers); } catch (e) { return []; }
  }, [st.vec, st.vecLayers]);

  // Разпознато обзавеждане с класификация (за визуализация и авто-контакти)
  const detectedFurniture = useMemo(() => {
    if (!st.vec || !st.vec.length || !st.showFurn) return [];
    try {
      const furn = detectFurniture(st.vec, st.vecLayers);
      return furn.map(f => {
        let room = null;
        for (const r of st.dxfRooms || []) {
          if (dxfPtInPoly(f.x, f.y, r.poly.map(p => [p.x, p.y]))) { room = r; break; }
        }
        const rtype = room ? (room.rtype || classifyDxfRoom(room.name)) : "unknown";
        return { ...f, kind: classifyFurniture(f, rtype) };
      });
    } catch (e) { return []; }
  }, [st.vec, st.vecLayers, st.dxfRooms, st.showFurn]);
  const counts = useMemo(() => { const m = {}; for (const it of st.items) m[it.type] = (m[it.type] || 0) + 1; return m; }, [st.items]);
  const renderPrims = (it) => instPrims(it.type, it.x, it.y).map((p, i) => {
    if (p[0] === "L") return <line key={i} x1={p[1]} y1={p[2]} x2={p[3]} y2={p[4]} stroke="#b91c1c" strokeWidth={0.04} />;
    if (p[0] === "C") return <circle key={i} cx={p[1]} cy={p[2]} r={p[3]} fill="none" stroke="#b91c1c" strokeWidth={0.04} />;
    if (p[0] === "P") return <polyline key={i} points={p[1].map((q) => q.join(",")).join(" ")} fill="none" stroke="#b91c1c" strokeWidth={0.04} />;
    if (p[0] === "R") return <rect key={i} x={p[1]} y={p[2]} width={p[3]} height={p[4]} fill="none" stroke="#b91c1c" strokeWidth={0.04} />;
    if (p[0] === "F") return <rect key={i} x={p[1]} y={p[2]} width={p[3]} height={p[4]} fill="#b91c1c" />;
    if (p[0] === "T") return <text key={i} x={p[1]} y={p[2]} fontSize={p[3]} fill="#b91c1c" fontFamily="sans-serif">{p[4]}</text>;
    return null;
  });
  const dxf = () => {
    let s = "0\nSECTION\n2\nENTITIES\n";
    const emit = (p) => {
      if (p[0] === "L") s += `0\nLINE\n8\nINSTALACIA\n10\n${p[1]}\n20\n${st.hM - p[2]}\n11\n${p[3]}\n21\n${st.hM - p[4]}\n`;
      else if (p[0] === "C") s += `0\nCIRCLE\n8\nINSTALACIA\n10\n${p[1]}\n20\n${st.hM - p[2]}\n40\n${p[3]}\n`;
      else if (p[0] === "P") { for (let i = 1; i < p[1].length; i++) emit(["L", p[1][i - 1][0], p[1][i - 1][1], p[1][i][0], p[1][i][1]]); }
      else if (p[0] === "R") { emit(["L", p[1], p[2], p[1] + p[3], p[2]]); emit(["L", p[1] + p[3], p[2], p[1] + p[3], p[2] + p[4]]); emit(["L", p[1] + p[3], p[2] + p[4], p[1], p[2] + p[4]]); emit(["L", p[1], p[2] + p[4], p[1], p[2]]); }
      else if (p[0] === "F") emit(["R", p[1], p[2], p[3], p[4]]);
      else if (p[0] === "T") s += `0\nTEXT\n8\nINSTALACIA\n10\n${p[1]}\n20\n${st.hM - p[2]}\n40\n${p[3]}\n50\n${-(p[5] || 0)}\n1\n${dxfEsc(p[4])}\n`;
    };
    for (const sg of st.vec) s += `0\nLINE\n8\nPODLOJKA\n10\n${sg[0][0]}\n20\n${st.hM - sg[0][1]}\n11\n${sg[1][0]}\n21\n${st.hM - sg[1][1]}\n`;
    for (const it of st.items) for (const p of rotPrims(instPrims(it.type, it.x, it.y), it.x, it.y, it.rot || 0)) emit(p);
    for (const it of st.items) {
      s += `0\nTEXT\n8\nNADPISI\n10\n${it.x + 0.35}\n20\n${st.hM - it.y - 0.42}\n40\n0.2\n1\n${dxfEsc((it.panel || "") + "-Изв." + (it.circuit || "?") + (it.pw ? " " + it.pw + "kW" : "") + (H_MONT[it.type] != null ? " h=" + H_MONT[it.type] + "м" : ""))}\n`;
    }
    for (const ln of st.lines) {
      const lay = ln.kind === "light" ? "KABELI_OSV" : "KABELI_SILA";
      for (let i = 1; i < ln.pts.length; i++) s += `0\nLINE\n8\n${lay}\n10\n${ln.pts[i-1][0]}\n20\n${st.hM - ln.pts[i-1][1]}\n11\n${ln.pts[i][0]}\n21\n${st.hM - ln.pts[i][1]}\n`;
      s += `0\nTEXT\n8\n${lay}\n10\n${ln.pts[0][0]}\n20\n${st.hM - ln.pts[0][1] + 0.2}\n40\n0.25\n1\n${dxfEsc("Изв." + ln.circuit)}\n`;
    }
    for (const [c, l] of Object.entries(circLens)) s += `0\nTEXT\n8\nKABELI\n10\n0\n20\n${-0.6 * Object.keys(circLens).indexOf(c) - 4}\n40\n0.3\n1\n${dxfEsc("Извод " + c + ": " + (l * 1.15).toFixed(1) + " m (с 15% резерв)")}\n`;
    for (const [t, n] of Object.entries(counts)) s += `0\nTEXT\n8\nINSTALACIA\n10\n0\n20\n${-0.6 * Object.keys(counts).indexOf(t) - 1}\n40\n0.3\n1\n${dxfEsc((INST_TYPES.find((x) => x[0] === t) || [])[1] + ": " + n + " бр.")}\n`;
    s += dxfTitleBlock(st.wM, st.hM, (ctx && ctx.bus && ctx.bus.noteMeta) || (typeof NOTE_DEFAULTS !== "undefined" ? NOTE_DEFAULTS : {}), "Инсталационен план");
    downloadFile("instalacionen_plan.dxf", s + "0\nENDSEC\n0\nEOF\n", "application/dxf");
  };
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <label className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white cursor-pointer hover:bg-slate-700">Качи подложка (план)<input type="file" accept="image/*" style={{ display: "none" }} onChange={onImg} /></label>
          <label className="rounded-md border border-slate-300 px-3 py-1.5 text-xs cursor-pointer hover:bg-slate-50">Качи DXF подложка<input type="file" accept=".dxf" style={{ display: "none" }} onChange={onDxf} /></label>
          {st.img && <button onClick={vectorize} className="rounded-md border border-teal-600 text-teal-700 px-3 py-1.5 text-xs hover:bg-teal-50">Векторизирай → DXF</button>}
          <span className="text-[11px] text-slate-500">Мащаб:</span>
          <input type="number" step="0.5" title="широчина на плана, m" className="rounded border border-slate-200 px-2 py-1 text-xs w-16" value={st.wM} onChange={(e) => set("wM", +e.target.value)} />
          <span className="text-[11px] text-slate-500">×</span>
          <input type="number" step="0.5" title="височина на плана, m" className="rounded border border-slate-200 px-2 py-1 text-xs w-16" value={st.hM} onChange={(e) => set("hM", +e.target.value)} />
          <span className="text-[11px] text-slate-500">m</span>
          <select className="rounded border border-slate-200 px-2 py-1 text-xs" value={st.tool} onChange={(e) => set("tool", e.target.value)}>
            {INST_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="rounded border border-slate-200 px-2 py-1 text-xs" value={st.mode} onChange={(e) => set("mode", e.target.value)}>
            <option value="sym">режим: символи</option>
            <option value="line">режим: кабелна линия</option>
          </select>
          <span className="text-[11px] text-slate-500">Извод №</span>
          <input list="circuitNums" className="rounded border border-slate-200 px-2 py-1 text-xs w-14" value={st.circuit} onChange={(e) => set("circuit", e.target.value)} />
          <datalist id="circuitNums">{(() => { if (!ctx || !ctx.bus || !ctx.bus.tree) return null; const cn = circuitNumbers(ctx.bus.tree); const out = []; const walk = (n) => { for (const c of n.children || []) { if (cn[c.id] && cn[c.id].panel === st.panel) out.push({ n: cn[c.id].num, nm: c.name }); if (c.type === "panel") walk(c); } }; walk(ctx.bus.tree); return out.map((o) => <option key={o.n} value={o.n}>{"Q" + o.n + " — " + o.nm}</option>); })()}</datalist>
          <span className="text-[11px] text-slate-500">Табло</span>
          <input list="panelNames" className="rounded border border-slate-200 px-2 py-1 text-xs w-20" value={st.panel} onChange={(e) => set("panel", e.target.value)} />
          <datalist id="panelNames">{(() => { const out = []; const walk = (n) => { if (n.type !== "load") { out.push(n.name); (n.children || []).forEach(walk); } }; if (ctx && ctx.bus && ctx.bus.tree) walk(ctx.bus.tree); return out.map((n) => <option key={n} value={n} />); })()}</datalist>
          {st.tool === "tab" && st.mode === "sym" && (<>
            <span className="text-[11px] text-slate-500">Име табло</span>
            <input className="rounded border border-slate-200 px-2 py-1 text-xs w-20" value={st.tabName} onChange={(e) => set("tabName", e.target.value)} />
          </>)}
          {(st.dxfRooms || []).length > 0 && <button onClick={() => {
            ctx?.setBus?.((prev) => ({ ...prev, luxRooms: [...(prev.luxRooms || []), ...st.dxfRooms.map((r) => ({ id: Date.now() + Math.random(), name: r.name + " (" + r.area.toFixed(0) + " m2)", inp: { room: "Офис — писане, четене, обработка на данни", shape: "poly", poly: r.poly, length: 8, width: 5, mountH: 3, workH: 0.8, target: 300, reflect: 50, mf: 0.8, lumPerFix: 3600, wattPerFix: 36, dist: "medium" }, fixture: null }))] }));
          }} className="rounded border border-indigo-500 text-indigo-700 px-2 py-1 text-xs hover:bg-indigo-50">→ {st.dxfRooms.length} помещения към Осветеност</button>}
          {st.items.some((i) => i.circuit && i.type !== "tab") && <button title="окабелява всички кръгове наведнъж: осветителните пряко (пунктир), силовите по контурите" onClick={autoConnectAll} className="rounded bg-teal-700 px-2 py-1 text-xs text-white hover:bg-teal-800">⚡ Свържи всички кръгове</button>}
          {st.items.some((i) => i.type === "tab") && <button onClick={() => {
            ctx?.setBus?.((prev) => {
              const tree = JSON.parse(JSON.stringify(prev.tree));
              let maxId = 1000; const scan = (n) => { maxId = Math.max(maxId, n.id || 0); (n.children || []).forEach(scan); }; scan(tree);
              const findByName = (n, nm) => { if (n.type !== "load" && n.name === nm) return n; for (const c of n.children || []) { const f = findByName(c, nm); if (f) return f; } return null; };
              for (const it of st.items) {
                if (it.type !== "tab" || !it.name || findByName(tree, it.name)) continue;
                const parent = findByName(tree, it.panel) || tree;
                parent.children = parent.children || [];
                parent.children.push({ id: ++maxId, type: "panel", name: it.name, ko: 0.9, children: [] });
              }
              return { ...prev, tree };
            });
          }} className="rounded bg-slate-900 px-2 py-1 text-xs text-white hover:bg-slate-700">→ Таблата в дървото</button>}
          <span className="text-[11px] text-slate-500">P</span>
          <input type="number" step="0.1" title="мощност на извода, kW" className="rounded border border-slate-200 px-2 py-1 text-xs w-14" value={st.pw} onChange={(e) => set("pw", +e.target.value)} />
          <span className="text-[11px] text-slate-500">kW</span>
          {st.mode === "line" && (<>
            <select className="rounded border border-slate-200 px-2 py-1 text-xs" value={st.lineKind} onChange={(e) => set("lineKind", e.target.value)}>
              <option value="power">силова (по контурите)</option>
              <option value="light">осветителна (пряко)</option>
            </select>
            <button onClick={endLine} className="rounded bg-slate-900 px-2 py-1 text-xs text-white hover:bg-slate-700">завърши линия ({st.cur.length} т.)</button>
            <button title="автоматично трасе: табло → всички символи от кръга (най-близък съсед)" onClick={autoConnect} className="rounded bg-teal-600 px-2 py-1 text-xs text-white hover:bg-teal-700">⚡ Свържи кръга</button>
          </>)}
          <button onClick={() => setSt((s) => s.mode === "line" ? { ...s, cur: s.cur.slice(0, -1) } : { ...s, items: s.items.slice(0, -1) })} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">← последен</button>
          <button onClick={() => set("items", [])} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">изчисти</button>
          <span className="text-[11px] text-slate-500">Ъгъл</span>
          <input type="number" step="15" min="0" max="360" title="завъртане на новите символи, °" className="rounded border border-slate-200 px-1.5 py-1 text-xs w-14" value={st.rot} onChange={(e) => set("rot", ((+e.target.value % 360) + 360) % 360)} />
          <button title="+45°" onClick={() => set("rot", (st.rot + 45) % 360)} className="rounded border border-slate-300 px-1.5 py-1 text-xs hover:bg-slate-50">↻45°</button>
          <span className="text-[11px] text-slate-500">Стъпка</span>
          <select title="стъпка на прилепване" className="rounded border border-slate-200 px-1.5 py-1 text-xs" value={st.snap} onChange={(e) => set("snap", e.target.value)}>
            <option value="auto">авто</option><option value="0.5">0,50 m</option><option value="0.1">0,10 m</option><option value="0.05">0,05 m</option><option value="off">без</option>
          </select>
          <span className="flex items-center gap-1 rounded border border-slate-200 px-1 py-0.5">
            <button onClick={() => zoomBtn(0.8)} className="px-1.5 text-sm text-slate-600 hover:text-slate-900">−</button>
            <span className="text-[11px] font-mono text-slate-500 w-10 text-center">{Math.round(st.zoom * 100)}%</span>
            <button onClick={() => zoomBtn(1.25)} className="px-1.5 text-sm text-slate-600 hover:text-slate-900">+</button>
            <button onClick={() => setSt((s0) => ({ ...s0, zoom: 1, px: 0, py: 0 }))} title="цял план" className="px-1 text-xs text-slate-500 hover:text-slate-900">⛶</button>
          </span>
          <button onClick={dxf} className="rounded bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">Свали DXF</button>
        </div>
        <button onClick={() => {
          const scN = +(window.prompt("Мащаб на печата — въведи знаменателя (50 за 1:50, 100 за 1:100):", "100") || 0);
          if (!scN) return;
          const el = svgRef.current; if (!el) return;
          const wmm = (st.wM * 1000) / scN, hmm = (st.hM * 1000) / scN;
          const sv = el.outerHTML.replace(/<svg[^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + st.wM + ' ' + st.hM + '" style="width:' + wmm.toFixed(1) + 'mm;height:' + hmm.toFixed(1) + 'mm">');
          const meta2 = (ctx && ctx.bus && ctx.bus.noteMeta) || {};
          const w2 = window.open("", "_blank"); if (!w2) { toast("Разреши изскачащите прозорци (popup блокер) за печат.", "warn"); return; }
          w2.document.write('<html><head><meta charset="utf-8"><style>@page{size:A3 landscape;margin:8mm}body{font-family:Arial;margin:0}</style></head><body>' + sv + '<div style="border:1px solid #000;padding:2mm;margin-top:3mm;font-size:9pt;width:180mm">Обект: ' + (meta2.obekt || "") + ' · Инсталационен план М 1:' + scN + ' · Проектант: ' + (meta2.proektant || "") + ' · ' + (meta2.godina || "") + ' г.</div><scr' + 'ipt>window.onload=function(){window.print();}</scr' + 'ipt></body></html>');
          w2.document.close();
        }} className="mr-2 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50">🖨 Печат в мащаб</button>
        <span className="mr-2 text-[10px] text-slate-400">Ctrl+Z/Y отмяна/връщане · Del изтрий избрания · R завърти · Esc отказ</span>
        <button onClick={() => setSt((s0) => ({ ...s0, full: !s0.full }))} className="mb-1 mr-2 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50">{st.full ? "⤡ Нормален изглед" : "⤢ Цял екран"}</button>
        {st.items.length > 0 && (() => { const cnt = {}; for (const it of st.items) cnt[it.type] = (cnt[it.type] || 0) + 1; const nm = Object.fromEntries(INST_TYPES);
          const wk = calcWeakCurrent({ pir: cnt.pirS || 0, mag: cnt.magS || 0, cam: cnt.cam || 0, sirena: cnt.sirena || 0, smoke: cnt.smoke || 0, lan: cnt.lan || 0, intercom: cnt.intercom || 0 });
          const hasWeak = (cnt.pirS || 0) + (cnt.magS || 0) + (cnt.cam || 0) + (cnt.smoke || 0) + (cnt.lan || 0) > 0;
          return (<>
          <div className="mb-1 flex flex-wrap gap-1.5 text-[10px] text-slate-500">
            <span className="uppercase text-slate-400">Спецификация:</span>
            {Object.entries(cnt).map(([t, n2b]) => <span key={t} className="rounded bg-slate-100 px-1.5 py-0.5">{(nm[t] || t)}: <b>{n2b}</b></span>)}
          </div>
          {hasWeak && (
            <div className="mb-1 flex flex-wrap gap-1.5 text-[10px] text-indigo-600">
              <span className="uppercase text-indigo-400">Слаботокови:</span>
              {wk.iSOT > 120 && <span className="rounded bg-indigo-50 px-1.5 py-0.5">СОТ: {wk.iSOT} mA → {wk.psu}</span>}
              {wk.switchPoE && <span className="rounded bg-indigo-50 px-1.5 py-0.5">CCTV: {wk.pCCTV_W} W → {wk.switchPoE}</span>}
              {wk.cables.map((cb, i2) => <span key={i2} className="rounded bg-indigo-50 px-1.5 py-0.5">{cb.name}: ~{cb.qty} {cb.unit}</span>)}
            </div>
          )}
          </>); })()}
        {(ctx?.bus?.luxFixtures?.fx || []).length > 0 && (
          <button onClick={() => setSt((s0) => {
            const fx = ctx.bus.luxFixtures.fx;
            const base = Date.now();
            const items = s0.items.filter((it) => !it.fromLux).concat(fx.map((p, i) => ({ id: base + i, type: "lum", x: p[0], y: p[1], panel: s0.panel, circuit: s0.circuit, p: (ctx.bus.luxFixtures.watts || 0) / 1000, fromLux: true })));
            return { ...s0, items };
          })} className="mb-1 mr-2 rounded border border-amber-500 bg-amber-50 text-amber-800 px-2 py-0.5 text-[11px] hover:bg-amber-100">💡 Тела от Осветеност ({ctx.bus.luxFixtures.fx.length}) → символи на кръг {st.circuit}</button>
        )}
        {st.vec && st.vec.length > 0 && st.vecLayers && Object.values(st.vecLayers).some(L => L.role === "furniture" || L.role === "sanitary") && (
          <button onClick={() => setSt((s0) => {
            const res = autoPowerFromFurniture(s0.vec, s0.vecLayers, s0.dxfRooms);
            if (!res.items.length) { toast("Няма разпознато обзавеждане с правила за контакти. Провери дали слоевете с мебели имат роля 'обзавеждане' или 'санитария'.", "info", 6000); return s0; }
            const items = s0.items.filter(it => !it.auto).concat(res.items.map(it => ({ ...it, panel: s0.panel, circuit: s0.circuit, pw: s0.pw })));
            toast("Авто силова: " + res.items.length + " извода — " + res.report.slice(0, 4).join(" · ") + (res.report.length > 4 ? " …" : ""), "ok", 7000);
            return { ...s0, items };
          })} title="Разпознава легла, бюра, кухненски плотове, TV зони и санитария от подложката и поставя контакти по правилата на Наредба №1/2010: легло → 2×двоен контакт, бюро → двоен+LAN, плот → контакт на 1,2 m, баня → WP до мивката (извън зони 0/1/2)" className="mb-1 mr-2 rounded border border-teal-500 bg-teal-50 text-teal-800 px-2 py-0.5 text-[11px] hover:bg-teal-100">⚡ Авто силова инсталация (обзавеждане)</button>
        )}
        {st.vec && st.vec.length > 0 && st.vecLayers && Object.values(st.vecLayers).some(L => L.role === "furniture" || L.role === "sanitary") && (
          <button onClick={() => setSt((s0) => ({ ...s0, showFurn: !s0.showFurn }))} className={"mb-1 mr-2 rounded border px-2 py-0.5 text-[11px] " + (st.showFurn ? "border-stone-500 bg-stone-100 text-stone-800" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50")}>{st.showFurn ? "👁 Скрий обзавеждане" : "👁 Покажи разпознато обзавеждане"}</button>
        )}
        {st.dxfRooms && st.dxfRooms.length > 0 && (
          <button onClick={() => setSt((s0) => {
            const res = autoLightsFromRooms(s0.dxfRooms, detectedDoors, s0.vec, s0.vecLayers);
            if (!res.items.length) { toast("Няма помещения с площ за осветление.", "info"); return s0; }
            const items = s0.items.filter(it => !it.autoLight).concat(res.items.map(it => ({ ...it, panel: s0.panel, circuit: s0.circuit, pw: s0.pw })));
            toast("Авто осветление: " + res.items.length + " символа — " + res.report.slice(0, 3).join(" · ") + (res.report.length > 3 ? " …" : ""), "ok", 7000);
            return { ...s0, items };
          })} title="Разполага осветителни тела по растер според типа на всяко помещение (луни в баня/коридор, линейни в офис, highbay в хале) и ключ до вратата. Броят тела е ориентировъчен — прецизирай в модул Осветеност." className="mb-1 mr-2 rounded border border-amber-500 bg-amber-50 text-amber-800 px-2 py-0.5 text-[11px] hover:bg-amber-100">💡 Авто осветление (помещения)</button>
        )}
        {st.items.length > 3 && st.dxfRooms && st.dxfRooms.length > 0 && (
          <button onClick={() => {
            const circuits = groupItemsToCircuits(st.items, st.dxfRooms);
            if (!circuits.length) { toast("Няма товарни символи за групиране (контакти/осветление).", "info"); return; }
            appConfirm("Ще се добавят " + circuits.length + " кръга към ново табло \"" + st.panel + " (план)\" в Товарови изчисления. Продължавам?").then((ok) => {
              if (!ok) return;
              ctx?.setBus?.((prev) => {
                const tree = JSON.parse(JSON.stringify(prev.tree || DEFAULT_TREE));
                const panel = {
                  id: Date.now(), type: "panel", name: st.panel + " (план)", children: circuits.map((c2, i) => ({
                    id: Date.now() + i + 1, type: "load",
                    name: c2.name, qty: 1, p: +Math.max(0.1, c2.p).toFixed(2),
                    cosphi: c2.kind === "осветление" ? 0.95 : 0.9,
                    ku: c2.kind === "осветление" ? 0.9 : 0.4,
                    phase: "L" + ((i % 3) + 1),
                    char: c2.kind === "осветление" ? "B" : "C",
                    device: c2.kind === "осветление" ? "mcb" : "rcbo", idn: 30, icu: 6, motor: false, h: 8,
                  })),
                };
                tree.children = [...(tree.children || []), panel];
                return { ...prev, tree };
              });
              toast(circuits.length + " кръга добавени в Товарови изчисления → табло \"" + st.panel + " (план)\".", "ok", 6000);
            });
          }} title="Групира символите от плана в кръгове по помещения (осветление ≤10 точки/1,5kW, контакти ≤8 точки/3,5kW по Наредба №1) и ги добавя като ново табло в Товарови изчисления" className="mb-1 mr-2 rounded border border-indigo-500 bg-indigo-50 text-indigo-800 px-2 py-0.5 text-[11px] hover:bg-indigo-100">⚙ Кръгове → Товарови изчисления</button>
        )}
        {st.dxfInfo && <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-teal-700 font-mono">✓ DXF подложка: {st.dxfInfo}
          <button onClick={() => setSt((s0) => ({ ...s0, cropMode: !s0.cropMode, cropPt: null }))} className={"rounded border px-1.5 py-0 text-[11px] " + (st.cropMode ? "border-rose-400 bg-rose-50 text-rose-700" : "border-indigo-400 bg-white text-indigo-700 hover:bg-indigo-50")}>{st.cropMode ? "✂ кликни 2 срещуположни ъгъла на плана (или тук за отказ)" : "✂ Изрежи зона"}</button>
          <span className="text-slate-400">| мащаб грешен?</span>
          {[["×10", 10], ["÷10", 0.1], ["×2", 2], ["÷2", 0.5]].map(([l, k]) => (
            <button key={l} onClick={() => setSt((s0) => ({ ...s0, vec: s0.vec.map((sg) => [[sg[0][0] * k, sg[0][1] * k], [sg[1][0] * k, sg[1][1] * k], sg[2]]), wM: +(s0.wM * k).toFixed(1), hM: +(s0.hM * k).toFixed(1), dxfRooms: (s0.dxfRooms || []).map((r) => ({ ...r, area: r.area * k * k, poly: r.poly.map((p) => ({ x: p.x * k, y: p.y * k })) })), zoom: 1, px: 0, py: 0, dxfInfo: s0.dxfInfo.replace(/план [\d.]+×[\d.]+/, "план " + (+(s0.wM * k).toFixed(1)) + "×" + (+(s0.hM * k).toFixed(1))) }))} className="rounded border border-teal-300 bg-white px-1.5 py-0 text-[11px] hover:bg-teal-50">{l}</button>
          ))}
        </div>}
        {st.dxfLog && !st.dxfInfo && <div className="mb-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-mono text-amber-800">{st.dxfLog.map((l, i) => <div key={i}>{l}</div>)}</div>}
        {st.vecLayers && Object.keys(st.vecLayers).length > 0 && (
          <button onClick={() => setSt((s0) => ({ ...s0, showLayers: !s0.showLayers }))} className="mb-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50">🗂 Слоеве на подложката ({Object.keys(st.vecLayers).length}) {st.showLayers ? "▴ скрий" : "▾ покажи"}</button>
        )}
        {st.showLayers && st.vecLayers && Object.keys(st.vecLayers).length > 0 && (
          <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] font-semibold text-slate-700 mb-1">Слоеве на подложката — роля при трасиране (разпознати автоматично, коригирай при нужда)</div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(st.vecLayers).map(([nm, L]) => (
                <span key={nm} className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px]">
                  <span className="font-mono text-slate-600">{nm}</span>
                  <span className="text-slate-400">({L.count})</span>
                  <select className="rounded border border-slate-200 px-1 py-0.5 text-[10px]" value={L.role} onChange={(e) => setSt((s0) => ({ ...s0, vecLayers: { ...s0.vecLayers, [nm]: { ...s0.vecLayers[nm], role: e.target.value } } }))}>
                    <option value="wall">стена (препятствие)</option>
                    <option value="opening">отвор (врата/прозорец)</option>
                    <option value="furniture">обзавеждане (бледо)</option>
                    <option value="sanitary">санитария (синьо)</option>
                    <option value="axis">оси/коти (тънко)</option>
                    <option value="ignore">игнорирай (скрий)</option>
                  </select>
                </span>
              ))}
            </div>
          </div>
        )}
        <svg viewBox={`${st.px} ${st.py} ${st.wM / st.zoom} ${st.hM / st.zoom}`} onClick={addItem} onWheel={onWheel} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={() => { onMouseUp(); setSt((s0) => ({ ...s0, hover: null })); }} ref={svgRef} className="w-full rounded-lg border border-slate-200 bg-slate-50 cursor-crosshair" style={{ height: st.full ? "92vh" : "72vh", minHeight: 480, maxHeight: st.full ? 2000 : 900 }}>
          {st.img && <image href={st.img} x="0" y="0" width={st.wM} height={st.hM} preserveAspectRatio="none" opacity="0.85" />}
          {!st.img && <>{Array.from({ length: Math.floor(st.wM) + 1 }, (_, i) => <line key={"v" + i} x1={i} y1={0} x2={i} y2={st.hM} stroke={i % 5 ? "#e2e8f0" : "#cbd5e1"} strokeWidth={0.02} />)}
          {Array.from({ length: Math.floor(st.hM) + 1 }, (_, i) => <line key={"h" + i} x1={0} y1={i} x2={st.wM} y2={i} stroke={i % 5 ? "#e2e8f0" : "#cbd5e1"} strokeWidth={0.02} />)}</>}
          {bgImg && <image href={bgImg} x={0} y={0} width={st.wM} height={st.hM} preserveAspectRatio="none" opacity={0.85} pointerEvents="none" />}
          {podPaths && podPaths.axis && <path d={podPaths.axis} fill="none" stroke="#e2e8f0" strokeWidth={0.015} strokeDasharray="0.4,0.2" />}
          {podPaths && podPaths.furniture && <path d={podPaths.furniture} fill="none" stroke="#d6d3d1" strokeWidth={0.02} />}
          {podPaths && podPaths.sanitary && <path d={podPaths.sanitary} fill="none" stroke="#a5b4fc" strokeWidth={0.025} />}
          {podPaths && podPaths.wall && <path d={podPaths.wall} fill="none" stroke="#64748b" strokeWidth={0.04} />}
          {podPaths && podPaths.opening && <path d={podPaths.opening} fill="none" stroke="#cbd5e1" strokeWidth={0.025} strokeDasharray="0.15,0.1" />}
          {/* Разпознати врати — маркери */}
          {detectedDoors.map((d, i) => (
            <g key={"door" + i} opacity={0.5}>
              <circle cx={d.x} cy={d.y} r={0.12} fill="none" stroke="#f59e0b" strokeWidth={0.03} />
              <text x={d.x + 0.15} y={d.y - 0.1} fontSize={0.18} fill="#d97706">Врата</text>
            </g>
          ))}
          {/* Разпознато обзавеждане — при включен показ */}
          {st.showFurn && detectedFurniture.map((f, i) => (
            <g key={"furn" + i} opacity={0.6}>
              <rect x={f.minX} y={f.minY} width={f.w} height={f.h} fill="none" stroke={f.kind && f.kind.startsWith("sanitary") ? "#818cf8" : "#a3a3a3"} strokeWidth={0.02} strokeDasharray="0.1,0.06" />
              {f.kind && f.kind !== "unknown" && (
                <text x={f.x} y={f.y} fontSize={0.16} fill="#78716c" textAnchor="middle">{
                  ({ bed:"легло", desk:"бюро", counter:"плот", tv:"TV", wardrobe:"гардероб", table:"маса",
                     sanitary_wc:"WC", sanitary_sink:"мивка", sanitary_bath:"вана" })[f.kind] || ""
                }</text>
              )}
            </g>
          ))}
          {st.lines.map((ln) => (<g key={ln.id} style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setSt((s) => ({ ...s, lines: s.lines.filter((x) => x.id !== ln.id) })); }}>
            <polyline points={ln.pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={ln.kind === "light" ? "#d97706" : "#1d4ed8"} strokeWidth={0.05} strokeDasharray={ln.kind === "light" ? "0.25,0.12" : undefined} />
            <text x={ln.pts[0][0] + 0.1} y={ln.pts[0][1] - 0.15} fontSize={0.35} fill={ln.kind === "light" ? "#d97706" : "#1d4ed8"}>Изв.{ln.circuit}</text>
          </g>))}
          {st.cur.length > 0 && <polyline points={st.cur.map((p) => p.join(",")).join(" ")} fill="none" stroke={st.lineKind === "light" ? "#d97706" : "#1d4ed8"} strokeWidth={0.05} strokeDasharray="0.15,0.1" />}
          {st.cropMode && st.cropPt && st.hover && (
            <rect x={Math.min(st.cropPt[0], st.hover[0])} y={Math.min(st.cropPt[1], st.hover[1])} width={Math.abs(st.hover[0] - st.cropPt[0])} height={Math.abs(st.hover[1] - st.cropPt[1])} fill="rgba(99,102,241,0.08)" stroke="#6366f1" strokeWidth={0.05} strokeDasharray="0.3,0.2" pointerEvents="none" />
          )}
          {st.mode === "sym" && st.hover && !moveRef.current && (() => { const [gx, gy] = snapPtIn(st, st.hover[0], st.hover[1], null); return (
            <g opacity="0.55" pointerEvents="none">
              <line x1={gx} y1={st.py} x2={gx} y2={st.py + st.hM / st.zoom} stroke="#0d9488" strokeWidth={0.015} strokeDasharray="0.18,0.12" />
              <line x1={st.px} y1={gy} x2={st.px + st.wM / st.zoom} y2={gy} stroke="#0d9488" strokeWidth={0.015} strokeDasharray="0.18,0.12" />
              {rotPrims(instPrims(st.tool, gx, gy), gx, gy, st.rot).map((p, i) => p[0] === "L" ? <line key={i} x1={p[1]} y1={p[2]} x2={p[3]} y2={p[4]} stroke="#0d9488" strokeWidth={0.04} /> : p[0] === "C" ? <circle key={i} cx={p[1]} cy={p[2]} r={p[3]} fill="none" stroke="#0d9488" strokeWidth={0.04} /> : p[0] === "P" ? <polyline key={i} points={p[1].map((q) => q.join(",")).join(" ")} fill="none" stroke="#0d9488" strokeWidth={0.04} /> : p[0] === "R" ? <rect key={i} x={p[1]} y={p[2]} width={p[3]} height={p[4]} fill="none" stroke="#0d9488" strokeWidth={0.04} /> : null)}
              <text x={gx + 0.3} y={gy - 0.3} fontSize={0.26} fill="#0d9488" fontWeight="bold">{gx.toFixed(2)}×{gy.toFixed(2)} m</text>
            </g>); })()}
          {st.items.map((it) => <g key={it.id} style={{ cursor: "move" }} onMouseDown={(e) => { if (st.mode !== "sym") return; e.stopPropagation(); moveRef.current = { id: it.id, moved: false }; }} onClick={(e) => { e.stopPropagation(); if (e.altKey) setSt((s0) => ({ ...s0, items: s0.items.map((x) => x.id === it.id ? { ...x, rot: ((x.rot || 0) + 45) % 360 } : x) })); else setSt((s0) => ({ ...s0, selId: it.id })); }} onDoubleClick={(e) => { e.stopPropagation(); setSt((s) => ({ ...s, items: s.items.filter((x) => x.id !== it.id) })); }}>{st.selId === it.id && <circle cx={it.x} cy={it.y} r={0.55} fill="none" stroke="#0d9488" strokeWidth={0.05} strokeDasharray="0.12,0.08" />}<g transform={`rotate(${it.rot || 0} ${it.x} ${it.y})`}>{renderPrims(it)}</g>
            {it.type === "tab" && it.name && <text x={it.x - 0.3} y={it.y - 0.32} fontSize={0.28} fontWeight="bold" fill="#334155">{it.name}</text>}
            <text x={it.x + 0.35} y={it.y + 0.42} fontSize={0.22} fill="#334155">{it.type === "tab" ? "зах. от " + (it.panel || "?") : (it.panel || "") + "-Изв." + (it.circuit || "?") + (it.pw ? " " + it.pw + "kW" : "")}</text>
            {H_MONT[it.type] != null && <text x={it.x + 0.35} y={it.y + 0.68} fontSize={0.2} fill="#64748b">{"h=" + H_MONT[it.type] + "м"}</text>}
          </g>)}
        </svg>
        {(() => { const sel = st.items.find((i) => i.id === st.selId); if (!sel) return null; return (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2">
            <span className="text-xs font-semibold text-teal-800">Редакция: {(INST_TYPES.find((t) => t[0] === sel.type) || [])[1]}</span>
            <span className="text-[11px] text-slate-500">Позиция</span>
            <input type="number" step="0.05" className="rounded border border-slate-200 px-1.5 py-1 text-xs w-18" style={{width:'4.5rem'}} value={sel.x} onChange={(e) => updItem(sel.id, { x: +e.target.value })} />
            <input type="number" step="0.05" className="rounded border border-slate-200 px-1.5 py-1 text-xs" style={{width:'4.5rem'}} value={sel.y} onChange={(e) => updItem(sel.id, { y: +e.target.value })} />
            <span className="text-[11px] text-slate-500">Ъгъл</span>
            <input type="number" step="15" className="rounded border border-slate-200 px-1.5 py-1 text-xs w-14" value={sel.rot || 0} onChange={(e) => updItem(sel.id, { rot: ((+e.target.value % 360) + 360) % 360 })} />
            <button onClick={() => updItem(sel.id, { rot: (((sel.rot || 0) - 15) % 360 + 360) % 360 })} className="rounded border border-slate-300 px-1.5 py-1 text-xs bg-white hover:bg-slate-50">↺15°</button>
            <button onClick={() => updItem(sel.id, { rot: ((sel.rot || 0) + 15) % 360 })} className="rounded border border-slate-300 px-1.5 py-1 text-xs bg-white hover:bg-slate-50">↻15°</button>
            <button onClick={() => updItem(sel.id, { rot: ((sel.rot || 0) + 90) % 360 })} className="rounded border border-slate-300 px-1.5 py-1 text-xs bg-white hover:bg-slate-50">↻90°</button>
            {sel.type === "tab" ? (<>
              <span className="text-[11px] text-slate-500">Име</span>
              <input className="rounded border border-slate-200 px-1.5 py-1 text-xs w-20" value={sel.name || ""} onChange={(e) => updItem(sel.id, { name: e.target.value })} />
              <span className="text-[11px] text-slate-500">зах. от</span>
              <input list="panelNames" className="rounded border border-slate-200 px-1.5 py-1 text-xs w-20" value={sel.panel || ""} onChange={(e) => updItem(sel.id, { panel: e.target.value })} />
            </>) : (<>
              <span className="text-[11px] text-slate-500">Табло</span>
              <input list="panelNames" className="rounded border border-slate-200 px-1.5 py-1 text-xs w-20" value={sel.panel || ""} onChange={(e) => updItem(sel.id, { panel: e.target.value })} />
              <span className="text-[11px] text-slate-500">Извод</span>
              <input className="rounded border border-slate-200 px-1.5 py-1 text-xs w-12" value={sel.circuit || ""} onChange={(e) => updItem(sel.id, { circuit: e.target.value })} />
              <span className="text-[11px] text-slate-500">P</span>
              <input type="number" step="0.1" className="rounded border border-slate-200 px-1.5 py-1 text-xs w-14" value={sel.pw ?? 0} onChange={(e) => updItem(sel.id, { pw: +e.target.value })} />
              <span className="text-[11px] text-slate-500">kW</span>
            </>)}
            <span className="flex-1" />
            <button title="създава копие до оригинала със същите настройки" onClick={() => setSt((s0) => { const cp = { ...sel, id: Date.now(), x: Math.round((sel.x + 0.5) * 100) / 100, y: sel.y }; return { ...s0, items: [...s0.items, cp], selId: cp.id }; })} className="rounded border border-teal-500 text-teal-700 px-2 py-1 text-xs bg-white hover:bg-teal-50">⧉ Дублирай</button>
            <button title="маха символа от дъската и зарежда настройките му в лентата — кликни, за да го поставиш наново" onClick={() => setSt((s0) => ({ ...s0, items: s0.items.filter((x) => x.id !== sel.id), selId: null, mode: "sym", tool: sel.type, rot: sel.rot || 0, circuit: sel.circuit || s0.circuit, panel: sel.panel || s0.panel, pw: sel.pw ?? s0.pw, tabName: sel.type === "tab" ? (sel.name || s0.tabName) : s0.tabName }))} className="rounded border border-indigo-400 text-indigo-700 px-2 py-1 text-xs bg-white hover:bg-indigo-50">↺ Вземи → постави наново</button>
            <button onClick={() => setSt((s0) => ({ ...s0, items: s0.items.filter((x) => x.id !== sel.id), selId: null }))} className="rounded border border-rose-300 text-rose-600 px-2 py-1 text-xs bg-white hover:bg-rose-50">✕ Изтрий</button>
            <button onClick={() => setSt((s0) => ({ ...s0, selId: null }))} className="rounded bg-slate-900 text-white px-2 py-1 text-xs hover:bg-slate-700">Готово</button>
          </div>); })()}
        <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-slate-600">
          <span className="text-slate-400">клик поставя избрания символ (стъпка 0,1 m) · клик върху символ го премахва · символи по БДС EN 60617-11</span>
          {INST_TYPES.map(([t, l]) => counts[t] ? <span key={t} className="rounded bg-slate-100 px-2 py-0.5 font-mono">{l}: {counts[t]}</span> : null)}
          {Object.entries(circLens).map(([c, l]) => <span key={c} className="rounded bg-blue-50 text-blue-700 px-2 py-0.5 font-mono">Изв.{c}: {fmt(l * 1.15, 1)} m (+15%)</span>)}
        </div>
      </section>
      {circSums.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Мощности по кръгове (от плана)</h3>
              <p className="text-[11px] text-slate-400">сумата се пренася в дървото → таблото → ГРТ → трансформатора се преизчисляват автоматично</p>
            </div>
            <button onClick={applySums} className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">→ Обнови мощностите в дървото</button>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead><tr className="text-left text-[10px] uppercase text-slate-400 bg-slate-50">
              <th className="py-1.5 px-2">Табло</th><th className="py-1.5 px-2">Извод</th><th className="py-1.5 px-2 text-right">Символи</th><th className="py-1.5 px-2 text-right">ΣP от плана (kW)</th><th className="py-1.5 px-2 text-right">В дървото сега (kW)</th><th className="py-1.5 px-2">Статус</th>
            </tr></thead>
            <tbody>{circSums.map((g) => { const tv = treeKw(g.panel, g.circuit); return (
              <tr key={g.panel + g.circuit} className="border-t border-slate-100">
                <td className="py-1 px-2 text-slate-700">{g.panel}</td>
                <td className="py-1 px-2 font-mono text-teal-700">Q{g.circuit}</td>
                <td className="py-1 px-2 text-right font-mono">{g.n}</td>
                <td className="py-1 px-2 text-right font-mono font-semibold">{fmt(g.kw, 2)}</td>
                <td className="py-1 px-2 text-right font-mono text-slate-500">{tv == null ? "— няма" : fmt(tv, 2)}</td>
                <td className="py-1 px-2">{tv == null ? <span className="text-slate-400">ще се създаде</span> : Math.abs(tv - g.kw) < 0.005 ? <span className="text-emerald-600">✓ синхр.</span> : <span className="text-amber-600">≠ разлика</span>}</td>
              </tr>); })}</tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}

/* Минимален ZIP (метод store) за пакетно предаване */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files) { // files: [{name, text}]
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const u16 = (v) => new Uint8Array([v & 255, (v >> 8) & 255]);
  const u32 = (v) => new Uint8Array([v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]);
  for (const f of files) {
    const nameB = enc.encode(f.name), data = enc.encode(f.text);
    const crc = crc32(data);
    const local = [u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(nameB.length), u16(0)];
    parts.push(...local, nameB, data);
    central.push({ nameB, crc, size: data.length, offset });
    offset += local.reduce((s, a) => s + a.length, 0) + nameB.length + data.length;
  }
  const cdStart = offset;
  for (const c of central) {
    const hdr = [u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0), u32(c.crc), u32(c.size), u32(c.size), u16(c.nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset)];
    parts.push(...hdr, c.nameB);
    offset += hdr.reduce((s, a) => s + a.length, 0) + c.nameB.length;
  }
  parts.push(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(offset - cdStart), u32(cdStart), u16(0));
  const total = parts.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let p = 0; for (const a of parts) { out.set(a, p); p += a.length; }
  return out;
}
function downloadZip(filename, files) {
  try {
    const blob = new Blob([makeZip(files)], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  } catch (e) { console.error(e); }
}


function CheckModule({ ctx }) {
  const bus = ctx?.bus || {}; const tree = bus.tree;
  const issues = useMemo(() => {
    const out = [];
    if (!tree) return out;
    try {
      const ld = computeLoadings(tree);
      if (ld.trafo && ld.trafo.pct > 90) out.push(["crit", "Трансформаторът е натоварен " + fmt(ld.trafo.pct, 0) + "% (>90%)"]);
      // Check+: Входен апарат на ГРТ vs Ik3
      if (ld.trafo) {
        const mainIn = ld.trafo.cap > 0 ? (DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 4000) : 100;
        const ikRoot = computeIkTree(tree, bus.scSource || DEFAULT_SOURCE);
        if (ikRoot.rootIk3 > 0 && mainIn < 630) {
          const mainIcu = tree.icu || 25;
          if (mainIcu * 1000 < ikRoot.rootIk3) out.push(["crit", "Главен прекъсвач " + mainIn + "A: Icu " + mainIcu + " kA < Ik3 " + fmt(ikRoot.rootIk3 / 1000, 1) + " kA — апаратът не е подходящ за тази точка"]);
        }
      }
      for (const x of ld.items) { if (x.pctDev > 90) out.push(["crit", x.name + ": апаратът е натоварен " + fmt(x.pctDev, 0) + "%"]); if (x.pctCab != null && x.pctCab > 90) out.push(["crit", x.name + ": кабелът е натоварен " + fmt(x.pctCab, 0) + "%"]); if (!x.section) out.push(["warn", x.name + ": няма приложено сечение (кабелен модул)"]); }
      // одит по Наредба №1/2010 (жилищни/обществени НН уредби)
      const walkN1 = (nd) => {
        for (const ch of nd.children || []) {
          if (ch.type === "load") {
            const nm = (ch.name || "").toLowerCase();
            const isSocket = /контакт|socket|кухн|бойлер|печк|пералн|съдомиял|климат/.test(nm);
            const isLight = /осветл|лампи|light/.test(nm);
            // C2: ползваме autoIdnForNode за унифицирана логика
            const sug = autoIdnForNode(ch);
            if (sug && sug.device === "rcbo" && !["rcbo", "rccb"].includes(ch.device) && !nd.rccbAll) {
              out.push(["warn", ch.name + ": препоръчителна ДТЗ " + sug.idn + " mA (Наредба №1/2010) — използвай бутон ⚡ Авт. ДТЗ за автоматична корекция"]);
            }
            if (isSocket && ch.section && parseFloat(String(ch.section).replace(",", ".").match(/[\d.]+$/)?.[0] || 99) < 2.5) out.push(["crit", ch.name + ": сечение под 2,5 mm² за контакти (Наредба №1)"]);
            if (isLight && ch.section && parseFloat(String(ch.section).replace(",", ".").match(/[\d.]+$/)?.[0] || 99) < 1.5) out.push(["crit", ch.name + ": сечение под 1,5 mm² за осветление (Наредба №1)"]);
            if (["rcbo", "rccb"].includes(ch.device) && (ch.idn || 30) > 30 && isSocket) out.push(["warn", ch.name + ": IΔn " + ch.idn + " mA > 30 mA за директен допир при контакти"]);
          }
          walkN1(ch);
        }
      };
      walkN1(tree);
      // готовност за предаване: празни полета в щемпела/входните данни
      const meta2 = bus?.noteMeta || {};
      for (const [k2, lbl2] of [["obekt", "Обект"], ["vazlojitel", "Възложител"], ["proektant", "Проектант"], ["mesto", "Местоположение"]]) {
        if (!meta2[k2] || /……|\.{3}|^$/.test(String(meta2[k2]).trim())) out.push(["warn", "Входни данни: полето " + lbl2 + " не е попълнено - ще излезе празно в записката и щемпелите"]);
      }
      if (!(bus?.plan && (bus.plan.vec || []).length)) out.push(["info", "Няма качена архитектурна подложка — инсталационният план ще е без фон"]);
      const ik = computeIkTree(tree, bus.scSource);
      // C1 — Термична проверка на кабела: k²·S² ≥ Ik3²·t (IEC 60364-5-54)
      const tClear = (bus.scSource && bus.scSource.tClear) || 0.1; // с (размикателно време на защитата)
      const csMat = (bus.cableSettings && bus.cableSettings.batch && bus.cableSettings.batch.cableType === "NAYY") ? "Al" : "Cu";
      const csIns = (bus.cableSettings && bus.cableSettings.batch && bus.cableSettings.batch.insulation) || "PVC";
      const kTh = K_THERMAL[csMat][csIns] || 115; // A·s^0.5/mm²
      for (const n of ik.nodes) {
        if ((n.icu || 6) * 1000 < n.Ik3) out.push(["crit", n.name + ": Icu " + n.icu + " kA < Ik3 " + fmt(n.Ik3 / 1000, 1) + " kA — апаратът не издържа к.с."]);
        const trip = n.lsi ? n.lsi.isd * n.lsi.ir * n.In : (TRIP_MULT[n.char] || 10) * n.In;
        if (n.Ik1 < trip) out.push(["crit", n.name + ": Ik1 " + fmt(n.Ik1, 0) + " A < Ia " + fmt(trip, 0) + " A — Zs контурът не гарантира изключване (Zs ≈ " + fmt(230 / Math.max(n.Ik1, 0.01), 3) + " Ω, провери сечение/дължина)"]);
        else if (n.Ik1 < trip * 1.25) out.push(["warn", n.name + ": Ik1 само " + fmt((n.Ik1 / trip) * 100, 0) + "% над прага — малко запасяване (Ia=" + fmt(trip, 0) + " A)"]);
        if (n.motor && 7 * n.Ib >= trip) out.push(["warn", n.name + ": пусков ток ≈" + fmt(7 * n.Ib, 0) + " A може да изключи апарата (Ia=" + fmt(trip, 0) + " A) — провери D-характеристика или MCCB"]);
        // C1: термична проверка S ≥ Ik3·√t / k
        if (n.S > 0) {
          const Smin_th = (n.Ik3 * Math.sqrt(tClear)) / kTh;
          if (n.S < Smin_th * 0.9) {
            // критично: сечението е под 90% от минималното
            out.push(["crit", n.name + ": термична устойчивост — S=" + n.S + " mm² < Smin=" + fmt(Smin_th, 1) + " mm² (Ik3=" + fmt(n.Ik3 / 1000, 1) + " kA, t=" + tClear + " s, k=" + kTh + ") по IEC 60364-5-54"]);
          } else if (n.S < Smin_th) {
            // предупреждение: под минималното но близо
            out.push(["warn", n.name + ": термична устойчивост гранична — S=" + n.S + " mm² ≈ Smin=" + fmt(Smin_th, 1) + " mm² при Ik3=" + fmt(n.Ik3 / 1000, 1) + " kA"]);
          }
        }
      }
      const sch = computePanelSchedules(tree);
      for (const p of sch) {
        // ΔU проверка
        for (const c of p.rows) if (c.dU != null && c.dU > 5) out.push(["warn", p.name + " / " + c.name + ": ΔU = " + fmt(c.dU, 1) + "% (>5%, IEC 60364-5-52 §525)"]);
        // Координация Ib ≤ In ≤ Iz
        for (const c of p.rows) {
          if (c.Ib > 0 && c.In > 0 && c.section) {
            const secNum = parseSecNum(c.section);
            if (secNum) {
              const threePh = c.poles === "3P";
              const kDef = 0.87; // консервативен корекционен коефициент
              const IzBase = (AMPACITY.PVC[threePh ? 3 : 2] || {})[secNum] || 0;
              const Iz = IzBase * kDef;
              if (Iz > 0 && c.In > Iz) out.push(["crit", p.name + " / " + c.name + ": In=" + c.In + "A > Iz=" + fmt(Iz,1) + "A — нарушена координация апарат-кабел (Наредба №1, чл. 87)"]);
              else if (Iz > 0 && c.Ib > c.In) out.push(["crit", p.name + " / " + c.name + ": Ib=" + fmt(c.Ib,1) + "A > In=" + c.In + "A — апаратът е подбран"]);
            }
          }
        }
        if (!p.rows.length) out.push(["info", p.name + ": табло без изводи"]);
      }
      // Двигателни вериги — проверка D характеристика
      const walkMotors = (n) => {
        for (const ch of n.children || []) {
          if (ch.type === "load" && ch.motor) {
            const startI = 7 * nodeIb(ch);
            const trip = (TRIP_MULT[ch.char] || 10) * (ch.In || (DEVICE_RATINGS.find(x => x >= nodeIb(ch)) ?? 100));
            if (startI > trip && (ch.char || "C") !== "D") out.push(["warn", ch.name + ": двигател — пусков ток ≈" + fmt(startI,0) + "A > Ia=" + fmt(trip,0) + "A, препоръчи D характеристика или MCCB"]);
          }
          if (ch.type === "panel") walkMotors(ch);
        }
      };
      walkMotors(tree);
      // TT мрежа: RA·IA ≤ 50 V (IEC 60364-4-41 §411.5)
      if ((bus.noteMeta?.earthSystem || "TN-C-S") === "TT") {
        const Ra = bus.earth?.target ?? 10; // Ω — въведено в Заземяване
        const idn30 = 0.030; // 30 mA ДТЗ
        const Va = Ra * idn30;
        if (Va > 50) out.push(["crit", "TT мрежа: RA·IΔn = " + fmt(Ra,1) + "Ω × 30mA = " + fmt(Va,1) + "V > 50V — намали съпротивлението на заземлението или използвай 10mA ДТЗ (IEC 60364-4-41 §411.5)"]);
        else out.push(["ok", "TT мрежа: RA·IΔn = " + fmt(Ra,1) + "Ω × 30mA = " + fmt(Va,1) + "V ≤ 50V ✓"]);
        // Проверка дали всички изводи имат ДТЗ
        const noRcd = (tree) => { const bad = []; const w = (n) => { for (const ch of n.children||[]) { if (ch.type==="load" && !["rcbo","rccb"].includes(ch.device)) bad.push(ch.name); w(ch); } }; w(tree); return bad; };
        const missing = noRcd(tree);
        if (missing.length) out.push(["crit", "TT мрежа: " + missing.length + " вериги без ДТЗ — задължително при TT (Наредба №1 чл.15): " + missing.slice(0,3).join(", ") + (missing.length>3?" и др.":"")]);
      }

      // cos φ предупреждение
      if (ld.cosAvg < 0.7 && ld.Sr > 1) out.push(["warn", "cos φ = " + fmt(ld.cosAvg, 2) + " < 0.7 — препоръчителна компенсация на реактивна мощност (Наредба №1 чл.92)"]);

      // Верижен ΔU (от ГРТ до най-дългата верига)
      const allDU = (ld.schedules || []).flatMap(p => p.rows).filter(r2 => r2.dU != null);
      if (allDU.length) {
        const maxDU = Math.max(...allDU.map(r2 => r2.dU));
        if (maxDU > 4) out.push(["warn", "Максимален ΔU по верига: " + fmt(maxDU, 2) + "% > 4% (IEC 60364-5-52 §525) — провери дължините"]);
      }

      // PV AC страна проверка
      if (bus.pvSnap && bus.pvSnap.r && bus.pvSnap.r.acI) {
        const pv2 = bus.pvSnap.r;
        const IzAC = (AMPACITY.PVC[3] || {})[pv2.acSec] || 0;
        if (IzAC > 0 && pv2.acI > IzAC) out.push(["crit", "ФЕЦ AC кабел: Iн=" + fmt(pv2.acI,1) + "A > Iz=" + IzAC + "A — увеличи AC сечението"]);
        if (pv2.acDrop > 1.5) out.push(["warn", "ФЕЦ AC: ΔU=" + fmt(pv2.acDrop,2) + "% > 1,5% — дълго AC трасе"]);
      }

      for (const rm of bus.luxRooms || []) { const r = calcLux(rm.inp); if (!r.error && r.achieved < r.target) out.push(["warn", "Осветеност " + rm.name + ": " + fmt(r.achieved, 0) + " lx < " + r.target + " lx"]); }
    } catch (e) { out.push(["info", "Частична проверка: " + e.message]); }
    return out;
  }, [bus]);
  const C = { crit: ["bg-rose-50 text-rose-700 border-rose-200", "Критично"], warn: ["bg-amber-50 text-amber-700 border-amber-200", "Внимание"], info: ["bg-slate-50 text-slate-600 border-slate-200", "Инфо"] };
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-1">Проверка на проекта</h3>
        <p className="text-[11px] text-slate-400 mb-3">натоварвания · Icu ≥ Ik3 · Zs изключване · термична устойчивост k²S² ≥ Ik3²·t · пуск двигатели · ΔU · сечения · ДТЗ · осветеност</p>
        {issues.length === 0 ? <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-700">✓ Няма открити проблеми — проектът минава всички автоматични проверки.</div> :
          <div className="space-y-1.5">{issues.map((it, i) => <div key={i} className={"rounded-lg border px-3 py-2 text-sm " + C[it[0]][0]}><b className="text-[10px] uppercase mr-2">{C[it[0]][1]}</b>{it[1]}</div>)}</div>}
        <p className="text-[11px] text-slate-400 mt-3">Общо: {issues.filter(i=>i[0]==="crit").length} критични · {issues.filter(i=>i[0]==="warn").length} внимание. Проверката е автоматична и не замества инженерната преценка.</p>
      </section>
    </div>
  );
}

function NoteModule({ ctx }) {
  const bus = ctx?.bus || {};
  const [meta, setMetaRaw] = useState((ctx && ctx.bus && ctx.bus.noteMeta) || NOTE_DEFAULTS);
  const setMeta = (fn) => setMetaRaw((p) => { const n = typeof fn === "function" ? fn(p) : fn; ctx?.setBus?.((b) => ({ ...b, noteMeta: n })); return n; });
  const setM = (k, v) => setMeta((s) => ({ ...s, [k]: v }));

  const data = useMemo(() => {
    const tree = bus.tree;
    if (!tree) return null;
    const a = aggregate(tree);
    const Sr = Math.hypot(a.Pdem, a.Qdem);
    const mainIn = DEVICE_RATINGS.find((x) => x >= nodeIb(tree)) ?? 100;
    const schedules = computePanelSchedules(tree, mainIn);
    const ik = computeIkTree(tree, bus.scSource || DEFAULT_SOURCE);
    const EARTH_DEF = EARTH_FULL_DEF;
    const earth = { ...EARTH_DEF, ...(bus.earth || {}) };
    const lps = computeLPS(earth);
    const LUX_DEF = { room: "Офис / работа с екран", target: 500, length: 8, width: 5, mountH: 3, workH: 0.8, reflect: 50, mf: 0.8, lumPerFix: 3600, wattPerFix: 36, dist: "medium", showReflected: true };
    const lux = { ...LUX_DEF, ...(bus.lux || {}) };
    const luxR = calcLux(lux);
    // Количествена спецификация от таблиците
    const brk = {}, cab = {};
    for (const p of schedules) for (const c of p.rows) {
      const bk = `${DEVICE_LABEL[c.device] || "MCB"} ${c.poles} ${["mcb", "rcbo"].includes(c.device) ? c.char : ""}${c.In}A${["rcbo", "rccb"].includes(c.device) ? " " + c.idn + "mA" : ""}`;
      brk[bk] = (brk[bk] || 0) + 1;
      if (c.section) { const nm=(c.section.match(/^([0-9])\u2225/)||[])[1]; cab[c.section] = (cab[c.section] || 0) + (+c.length || 0) * (nm ? +nm : 1); }
    }
    const boq = [];
    const nT = tree.type === "source" ? (tree.nTrafo || 1) : 0;
    if (tree.trafo && tree.srcType !== "grid") boq.push({ name: `Трансформатор ${tree.trafo.Sr} kVA, 20/0,4 kV`, unit: "бр", qty: nT });
    boq.push({ name: "Разпределителни табла, комплектовани по еднолинейни схеми", unit: "бр", qty: schedules.length });
    Object.entries(brk).forEach(([k, q]) => boq.push({ name: "Апарат " + k, unit: "бр", qty: q }));
    Object.entries(cab).sort().forEach(([s, m]) => boq.push({ name: "Кабел СВТ/NYY " + s + " mm²", unit: "м", qty: Math.round(m) }));
    boq.push({ name: "Поцинкована лента 40/4 mm (заземителен контур)", unit: "м", qty: Math.round(lps.Lr) });
    boq.push({ name: "Заземителен кол 63/63/6 mm, L=1,5 m", unit: "бр", qty: lps.earthRods.length });
    boq.push({ name: "Токоотвод (проводник AlMgSi Ø8 mm или лента)", unit: "бр", qty: lps.nDown });
    if (earth.lpsMode === "active") boq.push({ name: `Мълниеприемник ESE ΔT=${earth.eseDT} µs с мачта ${earth.mastH} m`, unit: "бр", qty: 1 });
    if (luxR && !luxR.error) boq.push({ name: `Осветително тяло${bus.luxActive ? " " + bus.luxActive.name : ""} (${lux.lumPerFix} lm/${lux.wattPerFix} W)`, unit: "бр", qty: luxR.nFix });
    if (bus.compData && bus.compData.Qinst > 0) {
      boq.push({ name: bus.compData.desc || `Кондензаторна батерия ${bus.compData.Qinst} kvar`, unit: "бр", qty: 1 });
      boq.push({ name: `Автоматичен регулатор на реактивна мощност, ${bus.compData.nSteps} стъпала`, unit: "бр", qty: 1 });
      boq.push({ name: `Кабел СВТ/NYY 3×${bus.compData.secC} (захранване КБ)`, unit: "м", qty: 5 });
      boq.push({ name: `Автоматичен прекъсвач ${bus.compData.Inc} A (захранване КБ)`, unit: "бр", qty: 1 });
    }
    return { Pinst: a.Pinst, Pr: a.Pdem, Sr, cosAvg: Sr > 0 ? a.Pdem / Sr : 1, Ir: (Sr * 1000) / (Math.sqrt(3) * 400), schedules, rootIk3: ik.rootIk3, earth, lps, lux, luxR, luxActive: bus.luxActive, trafo: (tree.srcType !== "grid" && tree.trafo) || null, nTrafo: tree.nTrafo || 1, parallel: tree.parallel !== false, boq, pvSnap: bus.pvSnap || null, hasInstPlan: !!(bus.plan && (bus.plan.vec || []).length), compData: bus.compData || null, mvData: bus.mvData || null, tree: bus.tree };
  }, [bus]);

  const html = useMemo(() => data ? noteHtml(meta, data) : "", [meta, data]);
  const exportDoc = () => downloadFile("obyasnitelna_zapiska.doc", html, "application/msword");
  const exportHtml = () => downloadFile("obyasnitelna_zapiska.html", html, "text/html;charset=utf-8");
  const noteFrame = useRef(null);
  const printPdf = () => { try { const w = noteFrame.current && noteFrame.current.contentWindow; if (w) { w.focus(); w.print(); } } catch (e) { console.error(e); } };
  const exportProtocols = () => {
    if (!data) return;
    const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const num2 = (v, d = 2) => v == null || isNaN(+v) ? "........" : Number(v).toFixed(d);
    // computeIkTree е вече извикан в data.useMemo — ик данните са в CheckModule
    let h = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Cambria,serif;font-size:10.5pt;max-width:19cm;margin:auto;padding:20px}h2{font-size:12pt;color:#0b4f4a;border-bottom:1pt solid #0b4f4a;page-break-before:always}h2:first-of-type{page-break-before:avoid}table{border-collapse:collapse;width:100%;font-size:9.5pt;margin:6pt 0}th,td{border:.5pt solid #999;padding:3pt 4pt}th{background:#eef4f3}.sig{margin-top:24pt}.calc{color:#0b4f4a;font-style:italic}</style></head><body>';
    h += "<h1 style='font-size:14pt;text-align:center'>ПРОТОКОЛИ ЗА ИЗМЕРВАНИЯ<br><span style='font-size:10pt;font-weight:normal'>" + esc(meta.obekt) + " \u00b7 " + esc(meta.mesto) + " \u00b7 " + esc(meta.godina) + " г.</span></h1>";
    h += "<p style='font-size:9pt;color:#666'>Стойностите в <i style='color:#0b4f4a'>курсив</i> са изчислени от ЕЛЕКТРО\u00b7ПРОЕКТ и служат като референтни. Измерените стойности се попълват при пускане в експлоатация.</p>";
    h += "<h2>1. Протокол — изолационно съпротивление (Наредба 16-116)</h2>";
    h += "<p style='font-size:9pt'>R \u2265 1 M\u03a9 при 500 V DC</p>";
    h += "<table><tr><th>\u2116</th><th>Верига</th><th>Кабел</th><th>L (m)</th><th>L-L (M\u03a9)</th><th>L-N (M\u03a9)</th><th>L-PE (M\u03a9)</th><th>Съответства</th></tr>";
    let i = 0;
    for (const p of data.schedules) for (const c of p.rows) {
      i++;
      h += "<tr><td>" + i + "</td><td>" + esc(p.name + " / " + c.name) + "</td><td class='calc'>" + esc(c.section || "—") + "</td><td class='calc'>" + (c.length || "—") + "</td><td class='calc'>" + (c.Ib ? c.Ib.toFixed(1) : "—") + "</td><td>........</td><td>........</td><td>........</td><td>да / не</td></tr>";
    }
    h += "</table><p class='small'>Измерено с мегаомметър 500V DC. Стойности преди включване на товарите.</p>";
    h += "<h2>2. Протокол — импеданс Zs (IEC 60364-4-41)</h2>";
    h += "<p style='font-size:9pt'>Условие: Zs \u2264 230/Ia. Ia = N\u00d7In (B=5, C=10, D=20).</p>";
    h += "<table><tr><th>\u2116</th><th>Верига</th><th>Апарат</th><th class='calc'>Ia (A)</th><th class='calc'>Zs,макс (\u03a9)</th><th>Zs изм. (\u03a9)</th><th>t изкл.</th><th>Съответства</th></tr>";
    i = 0;
    for (const p of data.schedules) for (const c of p.rows) {
      i++;
      const Ia = (TRIP_MULT[c.char] || 10) * c.In;
      h += "<tr><td>" + i + "</td><td>" + esc(p.name + " / " + c.name) + "</td><td>" + esc((DEVICE_LABEL[c.device]||"MCB") + " " + (c.char||"") + c.In + "A") + "</td><td class='calc'>" + Ia + "</td><td class='calc'>" + (230/Ia).toFixed(3) + "</td><td></td><td></td><td>да / не</td></tr>";
    }
    h += "</table>";
    h += "<h2>3. Протокол — ДТЗ</h2>";
    h += "<table><tr><th>\u2116</th><th>Верига</th><th>Тип</th><th class='calc'>I\u0394n (mA)</th><th>t при I\u0394n (ms)</th><th>t при 5\u00d7I\u0394n (ms)</th><th>Тест</th><th>Съответства</th></tr>";
    i = 0;
    for (const p of data.schedules) for (const c of p.rows) if (["rcbo","rccb"].includes(c.device)) { i++; h += "<tr><td>" + i + "</td><td>" + esc(p.name + " / " + c.name) + "</td><td>" + esc(DEVICE_LABEL[c.device]||"ДТЗ") + "</td><td class='calc'>" + c.idn + "</td><td></td><td></td><td>да / не</td><td>да / не</td></tr>"; }
    if (!i) h += "<tr><td colspan='8' style='text-align:center;color:#666'>Няма ДТЗ</td></tr>";
    h += "</table>";
    h += "<h2>4. Протокол — заземяване</h2>";
    h += "<table><tr><th>Заземителна уредба</th><th>Изискване</th><th>Измерено (\u03a9)</th><th>Метод</th><th>Съответства</th></tr>";
    h += "<tr><td>Заземителен контур</td><td>\u2264 " + esc(data.earth.target) + " \u03a9</td><td></td><td>3-клемен</td><td>да / не</td></tr>";
    h += "<tr><td>LPS мълниезащита</td><td>\u2264 10 \u03a9</td><td></td><td>3-клемен</td><td>да / не</td></tr></table>";
    h += "<div class='sig'><table style='width:100%;border:none'><tr><td style='border:none'>Измерил: .....................</td><td style='border:none'>Дата: ............</td></tr><tr><td style='border:none'>Уред: .....................</td><td style='border:none'>Фабр. №: ............</td><td style='border:none'>Калибриран до: ............</td></tr></table></div>";
    downloadFile("protokoli_izmervania.doc", h + "</body></html>", "application/msword");
  };

  const drawList = useMemo(() => { // авто-опис на чертежите от наличните изходи
    const L = [];
    L.push("Ситуационна схема. Заземителна и мълниезащитна инсталация");
    if (bus?.plan && (bus.plan.vec || []).length) L.push("Инсталационен план — силова и осветителна инсталация");
    for (const p of (data?.schedules || [])) L.push("Еднолинейна схема " + p.name);
    if (bus?.luxRooms && bus.luxRooms.length) L.push("Изолюксна карта — осветеност");
    return L.map((nm, i) => ({ no: (i + 1) + "/" + L.length, nm }));
  }, [bus, data]);
  const exportAllZip = () => {
    const files = [{ name: "obiasnitelna_zapiska.doc", text: html }];
    try {
      const tree = bus?.tree;
      if (tree) {
        const sch = computePanelSchedules(tree);
        for (const p of sch) files.push({ name: "shema_" + p.name.replace(/\s+/g, "_") + ".dxf", text: panelSldDxf(p, meta) });
      }
    } catch (err) { /* схемите не спират пакета */ }
    downloadZip("proekt_chast_elektricheska.zip", files);
  };
  const exportPackage = () => {
    if (!data) return;
    const files = [{ name: "obyasnitelna_zapiska.doc", text: html }];
    try {
      // еднолинейна схема DXF (йерархична)
      if (bus.tree) {
        const d0 = buildTreeDiagram(bus.tree);
        files.push({ name: "ednolineina_shema.dxf", text: dxfFromPrims(d0.prims, d0.height) });
      }
    } catch (e) { /* пропусни при липса */ }
    try {
      const EARTH_DEF = EARTH_FULL_DEF;
      const earthFull = { ...EARTH_DEF, ...(bus.earth || {}) };
      const lpsDataFull = computeLPS(earthFull);
      files.push({ name: "mulniezashtita.dxf", text: lpsDxf(lpsDataFull) });
      files.push({ name: "situacionna_shema.dxf", text: situacionnaDxf(earthFull, lpsDataFull, bus.tree, bus.scSource || DEFAULT_SOURCE, meta) });
    } catch (e) { console.warn("ZIP DXF error:", e); }
    try {
      const lines = [];
      for (const p of data.schedules) {
        lines.push(`Табло;${p.name};Главен;${p.incomerIn}A`);
        lines.push("Вид;Наименование;Дължина(m);Сечение;Ib(A);dU(%);Апарат");
        for (const c of p.rows) lines.push(`${DEVICE_LABEL[c.device] || "MCB"} ${c.poles};${c.name};${c.length};${c.section};${fmt(c.Ib, 1)};${c.dU == null ? "-" : fmt(c.dU, 2)};${c.In}A`);
        lines.push("");
      }
      files.push({ name: "shemi_tabla.csv", text: "\uFEFF" + lines.join("\n") });
    } catch (e) { console.warn("ZIP CSV error:", e); }
    files.push({ name: "proekt.json", text: JSON.stringify({ app: "ЕЛЕКТРО-ПРОЕКТ", v: 1, savedAt: new Date().toISOString(), bus }, null, 2) });
    downloadZip("elektro-proekt-paket.zip", files);
  };

  if (!data) return <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Няма данни — първо въведи проекта в „Товарови изчисления".</div>;

  const cell = inputCls;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-4">Данни за обекта</h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Field label="Обект"><input className={cell} value={meta.obekt} onChange={(e) => setM("obekt", e.target.value)} /></Field>
          <Field label="Местоположение"><input className={cell} value={meta.mesto} onChange={(e) => setM("mesto", e.target.value)} /></Field>
          <Field label="Възложител"><input className={cell} value={meta.vazlojitel} onChange={(e) => setM("vazlojitel", e.target.value)} /></Field>
          <Field label="Фаза"><input className={cell} value={meta.faza} onChange={(e) => setM("faza", e.target.value)} /></Field>
          <Field label="Проектант"><input className={cell} value={meta.proektant} onChange={(e) => setM("proektant", e.target.value)} /></Field>
          <Field label="Система на заземяване">
            <select className={cell} value={meta.earthSystem || "TN-C-S"} onChange={(e) => setM("earthSystem", e.target.value)}>
              {Object.entries(EARTH_SYSTEMS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            {meta.earthSystem && EARTH_SYSTEMS[meta.earthSystem] && (
              <p className="text-[11px] text-slate-400 mt-1">{EARTH_SYSTEMS[meta.earthSystem].desc}</p>
            )}
          </Field>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <button onClick={exportDoc} className="rounded-md bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700">Свали .doc (Word)</button>
          <button onClick={exportHtml} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Свали .html</button>
          <button onClick={printPdf} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Печат / PDF</button>
          <button onClick={exportProtocols} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Протоколи</button>
          <button
            onClick={() => {
              if (!bus.tree) { toast("Няма данни в дървото.", "err"); return; }
              // Спецификация кабели — автоматична от дървото
              const rows = ["№;Наименование;Фаза;Апарат;In (A);Сечение;Дължина (м);Начин на полагане;Тип кабел"];
              let n = 0;
              const walk = (node) => {
                for (const ch of node.children || []) {
                  n++;
                  const poles = ch.type === "panel" || ch.phase === "3ph" ? "3ф" : ch.phase || "L1";
                  const dev = (DEVICE_LABEL[ch.device] || "АП") + " " + (ch.In ?? "?") + "A";
                  rows.push([n, ch.name, poles, dev, ch.In ?? "?", ch.section || "?", ch.length ?? "?", ch.method || "B2", ch.cableType || "NYY"].join(";"));
                  if (ch.type === "panel") walk(ch);
                }
              };
              walk(bus.tree);
              downloadFile("spec_kabeli.csv", "\uFEFF" + rows.join("\n"), "text/csv;charset=utf-8");
              toast("Спецификация кабели: " + (n) + " вериги.", "ok");
            }}
            title="Автоматична спецификация на кабелите от дървото на инсталацията (CSV)"
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >📋 Спецификация кабели (CSV)</button>
          <button
            onClick={() => {
              if (!bus.tree) { toast("Няма данни.", "err"); return; }
              // Форма 2 — Разчетна ведомост по Наредба №4/2001 (табл. с изчислителни данни)
              const esc2 = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
              const sch = computePanelSchedules(bus.tree);
              let h = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Cambria,serif;font-size:9.5pt;margin:15mm}h2{font-size:12pt;text-align:center}table{border-collapse:collapse;width:100%;font-size:8.5pt}th,td{border:.5pt solid #333;padding:2pt 3pt;text-align:center}th{background:#eee}.l{text-align:left}</style></head><body>';
              h += '<h2>РАЗЧЕТНА ВЕДОМОСТ — част Електрическа</h2>';
              h += '<p style="font-size:9pt">Обект: ' + esc2(meta.obekt) + ' · Фаза: ' + esc2(meta.faza || "ТП") + ' · Проектант: ' + esc2(meta.proektant) + '</p>';
              // Индекс на възлите по id за Pinst/ku/cosphi
              const nodeById = {};
              const wIdx = (n2) => { for (const ch of n2.children || []) { nodeById[ch.id] = ch; if (ch.type === "panel") wIdx(ch); } };
              wIdx(bus.tree);
              for (const p of sch) {
                h += '<p style="font-weight:bold;margin:8pt 0 2pt">' + esc2(p.name) + '</p>';
                h += '<table><tr><th>Q</th><th>Верига</th><th>Pинст (kW)</th><th>Ку</th><th>cos φ</th><th>Pр (kW)</th><th>Iр (A)</th><th>Апарат</th><th>Кабел</th><th>L (m)</th><th>ΔU (%)</th></tr>';
                let sumPinst = 0, sumPr = 0;
                for (const c2 of p.rows) {
                  const node = nodeById[c2.id] || {};
                  const ag = node.id ? aggregate(node) : {};
                  const Pinst = ag.Pinst ?? 0, Pr = ag.Pdem ?? 0;
                  const ku2 = node.type === "load" ? (node.ku ?? 0.8) : (Pinst > 0 ? Pr / Pinst : 0.8);
                  const cph = node.type === "load" ? (node.cosphi ?? 0.9) : 0.9;
                  sumPinst += Pinst; sumPr += Pr;
                  h += '<tr><td>' + (c2.qnum ? "Q" + c2.qnum : "—") + '</td><td class="l">' + esc2(c2.name) + '</td><td>' + fmt(Pinst, 2) + '</td><td>' + fmt(ku2, 2) + '</td><td>' + fmt(cph, 2) + '</td><td>' + fmt(Pr, 2) + '</td><td>' + fmt(c2.Ib ?? 0, 1) + '</td><td>' + esc2((DEVICE_LABEL[c2.device] || "АП") + " " + (c2.char || "") + (c2.In || "") + (c2.poles === "3P" ? " 3P" : " 1P")) + '</td><td>' + esc2(c2.section || "—") + '</td><td>' + (c2.length ?? "—") + '</td><td>' + (c2.dU != null ? fmt(c2.dU, 2) : "—") + '</td></tr>';
                }
                h += '<tr style="font-weight:bold;background:#f5f5f5"><td colspan="2" class="l">ОБЩО ' + esc2(p.name) + '</td><td>' + fmt(sumPinst, 2) + '</td><td colspan="2"></td><td>' + fmt(sumPr, 2) + '</td><td colspan="5"></td></tr>';
                h += '</table>';
              }
              h += '<p style="margin-top:12pt;font-size:9pt">Проектант: ..................... / ' + esc2(meta.proektant) + ' /</p></body></html>';
              downloadFile("razchetna_vedomost_forma2.doc", h, "application/msword");
              toast("Разчетна ведомост (Форма 2) генерирана.", "ok");
            }}
            title="Таблична разчетна ведомост с изчислителните данни на всички вериги по табла (Наредба №4/2001)"
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >📊 Разчетна ведомост — Форма 2 (.doc)</button>
          <button
            onClick={() => {
              const EARTH_DEF = EARTH_FULL_DEF;
              const earth = { ...EARTH_DEF, ...(bus.earth || {}) };
              const lpsData = computeLPS(earth);
              const dxf = situacionnaDxf(earth, lpsData, bus.tree, bus.scSource || DEFAULT_SOURCE, meta);
              downloadFile("situacionna_shema.dxf", dxf, "application/dxf");
              toast("Ситуационна схема DXF генерирана.", "ok");
            }}
            title="Ситуационна схема — заземителна инсталация и мълниезащита (DXF, мащаб 1:250)"
            className="rounded-md border border-teal-600 px-4 py-2 text-sm font-medium text-teal-700 hover:bg-teal-50"
          >📐 Ситуационна схема (DXF)</button>
            <button onClick={exportAllZip} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">📦 Изтегли целия проект (ZIP)</button>
            <button onClick={() => { const h2 = "<html><head><meta charset=\"utf-8\"><style>body{font-family:Cambria;max-width:17cm;margin:auto}table{border-collapse:collapse;width:100%}td,th{border:.5pt solid #999;padding:3pt 6pt;font-size:10pt}</style></head><body><h3>ОПИС НА ЧЕРТЕЖИТЕ</h3><table><tr><th>No</th><th>Наименование на чертежа</th><th>Чертеж No</th></tr>" + drawList.map((d2, i) => "<tr><td>" + (i + 1) + "</td><td>" + d2.nm + "</td><td>" + d2.no + "</td></tr>").join("") + "</table></body></html>"; downloadFile("opis_chertezhi.doc", h2, "application/msword"); }} className="rounded-md border border-slate-400 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">📋 Опис на чертежите ({drawList.length} листа)</button>
          <button onClick={exportPackage} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">📦 Пълен пакет (ZIP)</button>
        </div>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-2">
        <div className="rounded-lg border border-slate-100 overflow-y-auto" style={{ maxHeight: 560 }}>
          <iframe ref={noteFrame} title="преглед" srcDoc={html} style={{ width: "100%", height: 1200, border: "none" }} />
        </div>
      </section>
    </div>
  );
}


/* ------------ Модул: Средно напрежение 20 kV (ТП / КРУ / кабели) ------------ */
// Кабели 20 kV — обременимост в земя (NA2XS(F)2Y / САХЕкТ, A) по каталог
const MV_CABLE_AMP = { 35: 145, 50: 170, 70: 210, 95: 250, 120: 285, 150: 320, 185: 365, 240: 425, 300: 480, 400: 545 };
// Стопяеми предпазители СрН за защита на трафо (VDE 0670): Sr kVA → In A при 20 kV
const MV_FUSE_BY_TRAFO = { 50: 6.3, 100: 10, 160: 16, 250: 16, 400: 25, 630: 40, 800: 50, 1000: 63, 1250: 63, 1600: 80, 2000: 100, 2500: 125 };

function calcMV(inp) {
  const { Sr = 800, nTrafo = 1, Un = 20, Sk = 250, cableLen = 100, cableSec = 185, uk = 6 } = inp;
  const St = Sr * nTrafo;
  // Номинални токове
  const I_mv = (St * 1000) / (Math.sqrt(3) * Un * 1000);          // A на страна СрН
  const I_lv = (St * 1000) / (Math.sqrt(3) * 400);                 // A на страна НН
  // Ток на КС на страна СрН (от мощността на КС на мрежата)
  const Ik_mv = (Sk * 1e6) / (Math.sqrt(3) * Un * 1000);           // A
  // Ток на КС на страна НН (през трафото)
  const Zt_pct = uk / 100;
  const Ik_lv = I_lv / Zt_pct;                                      // приближено (безкр. мрежа)
  // Кабел 20 kV: проверка на обременимост
  const Iz_mv = MV_CABLE_AMP[cableSec] ?? 365;
  const okCable = Iz_mv >= I_mv * 1.1;
  // Термична проверка при КС: S ≥ Ik·√t / k (k=94 за XLPE/Al, 143 за XLPE/Cu)
  const kTherm = 94; // Al XLPE
  const tTrip = 1.0; // s — типово време на изключване на защитата
  const Smin_therm = (Ik_mv * Math.sqrt(tTrip)) / kTherm;
  const okTherm = cableSec >= Smin_therm;
  // Предпазител СрН
  const fuse = MV_FUSE_BY_TRAFO[Sr] ?? 63;
  // Релейна защита (ANSI 50/51) — типови настройки
  const I_pickup51 = Math.ceil(I_mv * 1.3);      // МТЗ: 1,3×Iн, t=0,5-1s
  const I_pickup50 = Math.ceil(Ik_mv * 0.25);    // ТО: 25% от Ik (над пусковия на трафото ~12×In за 0,1s)
  const inrush = I_mv * 12;                       // пусков ток на трафото
  const ok50 = I_pickup50 > inrush * 0.5;
  // Заземяване на ТП: R ≤ 4 Ω (общо), изчисление на потенциала
  const Rmax_tp = 4;
  // ΔU по кабела 20 kV
  const rAl = { 35: 0.868, 50: 0.641, 70: 0.443, 95: 0.320, 120: 0.253, 150: 0.206, 185: 0.164, 240: 0.125, 300: 0.100, 400: 0.0778 }[cableSec] ?? 0.164;
  const dU = Math.sqrt(3) * I_mv * (cableLen / 1000) * rAl;
  const dUpct = (dU / (Un * 1000)) * 100;
  return { St, I_mv, I_lv, Ik_mv, Ik_lv, Iz_mv, okCable, Smin_therm, okTherm, fuse, I_pickup51, I_pickup50, inrush, ok50, Rmax_tp, dU, dUpct };
}

function MVModule({ ctx }) {
  const bus = ctx?.bus;
  const [inp, setInp] = useState(() => bus?.mvData?.inp || {
    Sr: 800, nTrafo: 1, Un: 20, Sk: 250, cableLen: 100, cableSec: 185, uk: 6,
    kruType: "SM AirSeT", cableType: "NA2XS(F)2Y",
  });
  const set = (k, v) => setInp((p) => ({ ...p, [k]: v }));
  const r = useMemo(() => calcMV(inp), [inp]);
  // Публикувай в bus за ОЗ
  useEffect(() => {
    ctx?.setBus?.((prev) => ({ ...prev, mvData: { inp, r } }));
  }, [inp]);
  const F = ({ l, k, step = 1, hint }) => <Field label={l} hint={hint}><input type="number" step={step} className={inputCls} value={inp[k]} onChange={(e) => set(k, +e.target.value)} /></Field>;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-800">Трансформаторен пост / КРУ</h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Трафо мощност" hint="kVA">
              <select className={inputCls} value={inp.Sr} onChange={(e) => set("Sr", +e.target.value)}>
                {Object.keys(MV_FUSE_BY_TRAFO).map((s) => <option key={s} value={s}>{s} kVA</option>)}
              </select>
            </Field>
            <F l="Брой трафо" k="nTrafo" />
            <F l="Напрежение СрН" k="Un" hint="kV" />
            <F l="Sk на мрежата" k="Sk" hint="MVA" />
            <F l="uk на трафото" k="uk" step={0.5} hint="%" />
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
            <Field label="Тип КРУ">
              <select className={inputCls} value={inp.kruType} onChange={(e) => set("kruType", e.target.value)}>
                <option>SM AirSeT</option><option>RM6</option><option>8DJH</option><option>SafeRing</option><option>Xiria</option>
              </select>
            </Field>
            <Field label="Кабел 20 kV">
              <select className={inputCls} value={inp.cableType} onChange={(e) => set("cableType", e.target.value)}>
                <option>NA2XS(F)2Y</option><option>САХЕкТ</option><option>N2XS(F)2Y (Cu)</option>
              </select>
            </Field>
            <Field label="Сечение" hint="mm²">
              <select className={inputCls} value={inp.cableSec} onChange={(e) => set("cableSec", +e.target.value)}>
                {Object.keys(MV_CABLE_AMP).map((s) => <option key={s} value={s}>3×1×{s}</option>)}
              </select>
            </Field>
            <F l="Дължина КЛ" k="cableLen" hint="m" />
          </div>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">Резултати</h3>
          <div className="grid grid-cols-2 gap-3">
            <Readout label="Iн страна 20 kV" value={fmt(r.I_mv, 1)} unit="A" />
            <Readout label="Iн страна 0,4 kV" value={fmt(r.I_lv, 0)} unit="A" />
            <Readout label="Ik СрН (мрежа)" value={fmt(r.Ik_mv / 1000, 2)} unit="kA" />
            <Readout label="Ik НН (шини ГРТ)" value={fmt(r.Ik_lv / 1000, 1)} unit="kA" />
            <Readout label="Обременимост КЛ" value={fmt(r.Iz_mv, 0)} unit={"A " + (r.okCable ? "✓" : "✗")} />
            <Readout label="Термично Smin" value={fmt(r.Smin_therm, 0)} unit={"mm² " + (r.okTherm ? "✓" : "✗ увеличи")} />
            <Readout label="ΔU по КЛ 20 kV" value={fmt(r.dUpct, 3)} unit="%" />
            <Readout label="Предпазител СрН" value={r.fuse} unit="A" />
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 mt-2">
            <div className="text-xs font-semibold text-slate-700 mb-1.5">Релейна защита (ANSI 50/51)</div>
            <table className="w-full text-xs">
              <tbody>
                <tr><td className="py-0.5 text-slate-500">МТЗ (51): I&gt;</td><td className="text-right font-mono">{r.I_pickup51} A · t = 0,5–1,0 s</td></tr>
                <tr><td className="py-0.5 text-slate-500">ТО (50): I&gt;&gt;</td><td className="text-right font-mono">{r.I_pickup50} A · t = 0,1 s</td></tr>
                <tr><td className="py-0.5 text-slate-500">Пусков ток трафо (12×Iн)</td><td className="text-right font-mono">{fmt(r.inrush, 0)} A {r.ok50 ? "" : "⚠ провери ТО"}</td></tr>
                <tr><td className="py-0.5 text-slate-500">Земна защита (51N)</td><td className="text-right font-mono">≈ 10–20 A · t = 0,5 s (по указания на ЕРП)</td></tr>
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-400">Заземяване на ТП: R ≤ {r.Rmax_tp} Ω общо (защитно + работно, Наредба №3 чл. 316). Кабелни глави: POLT 24D/1XI (закрит) / 1XO (открит) или адаптори за КРУ. Термична проверка: k = 94 (Al/XLPE), t = 1 s.</p>
        </section>
      </div>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-2">Конфигурация на КРУ ({inp.kruType})</h3>
        <div className="flex flex-wrap gap-2">
          {["Вход (IM)", ...(inp.nTrafo >= 2 ? ["Секциониране (IM)"] : []), ...Array.from({ length: inp.nTrafo }, (_, i) => "Защита трафо " + (i + 1) + " (QM " + r.fuse + "A)")].map((cell, i) => (
            <div key={i} className="rounded-lg border-2 border-slate-300 bg-slate-50 px-4 py-3 text-center">
              <div className="text-lg">▭</div>
              <div className="text-[11px] font-semibold text-slate-700">{cell}</div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 mt-2">Модул IM = вход/изход с товаров разединител; QM = защита с предпазители. При 2+ входа от пръстен: 2×IM + QM. Блокировки: достъп до предпазителите само при заземен изход.</p>
      </section>
    </div>
  );
}

const MODULES = [
  { id: "input", group: "Изчисления", name: "Входни данни", ready: true, render: (ctx) => <InputModule ctx={ctx} /> },
  { id: "load", group: "Изчисления", name: "Товарови изчисления", ready: true, render: (ctx) => <LoadModule ctx={ctx} /> },
  { id: "cable", group: "Изчисления", name: "Кабелно оразмеряване", ready: true, render: (ctx) => <CableModule ctx={ctx} /> },
  { id: "sc", group: "Изчисления", name: "Токове на късо съединение", ready: true, render: (ctx) => <SCModule ctx={ctx} /> },
  { id: "sel", group: "Изчисления", name: "Селективност на защитите", ready: true, render: (ctx) => <SelModule ctx={ctx} /> },
  { id: "earth", group: "Изчисления", name: "Заземяване и мълниезащита", ready: true, render: (ctx) => <EarthModule ctx={ctx} /> },
  { id: "light", group: "Изчисления", name: "Осветеност", ready: true, render: (ctx) => <LuxModule ctx={ctx} /> },
  { id: "panel", group: "Документация", name: "Табло + еднолинейна схема", ready: true, render: (ctx) => <PanelModule ctx={ctx} /> },
  { id: "sld", group: "Документация", name: "Еднолинейни схеми", ready: true, render: (ctx) => <SLDModule ctx={ctx} /> },
  { id: "check", group: "Изчисления", name: "Проверка на проекта ✓", ready: true, render: (ctx) => <CheckModule ctx={ctx} /> },
  { id: "instplan", group: "Чертежи", name: "Инсталационен план (подложка)", ready: true, render: (ctx) => <InstPlanModule ctx={ctx} /> },
  { id: "boq", group: "Документация", name: "Количествени сметки (КСС)", ready: true, render: (ctx) => <BoQModule ctx={ctx} /> },
  { id: "note", group: "Документация", name: "Обяснителна записка", ready: true, render: (ctx) => <NoteModule ctx={ctx} /> },
  { id: "pv", group: "Фотоволтаици", name: "ФЕЦ — стрингове, кабели, добив", ready: true, render: (ctx) => <PVModule ctx={ctx} /> },
  { id: "mv", group: "Изчисления", name: "Средно напрежение 20 kV", ready: true, render: (ctx) => <MVModule ctx={ctx} /> },
];

const APP_BUILD = "2026-07-18.71";
const GROUPS = ["Изчисления", "Чертежи", "Документация", "Фотоволтаици"];

/* ----------------------------- Приложение --------------------------- */

export default function App() {
  const [active, setActive] = useState("load");
  const [bus, setBus] = useState({ tree: DEFAULT_TREE, scSource: DEFAULT_SOURCE });
  // M1 — Dark mode
  const [darkMode, setDarkMode] = useState(() => {
    try { return window.localStorage.getItem("ep_dark") === "1"; } catch(e) { return false; }
  });
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", darkMode ? "dark" : "light");
    try { window.localStorage.setItem("ep_dark", darkMode ? "1" : "0"); } catch(e) {}
  }, [darkMode]);

  const mod = MODULES.find((m) => m.id === active);
  useEffect(() => { // автозапис на проекта на всеки 3 s след промяна
    const t = setTimeout(() => { try { window.storage.set("autosave", JSON.stringify({ d: new Date().toISOString(), bus, active })); } catch (e) { console.warn("autosave error:", e); } }, 3000);
    return () => clearTimeout(t);
  }, [bus, active]);
  useEffect(() => { // предложи възстановяване при старт (еднократно)
    (async () => { try {
      const r = await window.storage.get("autosave"); if (!r) return;
      const d = JSON.parse(r.value);
      if (d && d.bus && d.bus.tree) { const okR = await appConfirm("Има автозаписан проект от " + String(d.d).replace("T", " ").slice(0, 16) + ". Да го възстановя ли?"); if (okR) { setBus(() => d.bus); if (d.active) setActive(d.active); lastSavedRef.current = JSON.stringify(d.bus); } }
    } catch (e) { console.warn("autosave restore error:", e); } })();
  }, []);
  // Следене на незапазени промени: снимка при последен запис на файл
  const lastSavedRef = useRef(null);
  const initialJsonRef = useRef(null);
  const busJson = useMemo(() => JSON.stringify(bus), [bus]);
  if (initialJsonRef.current === null) initialJsonRef.current = busJson; // снимка на началното състояние
  const dirty = useMemo(() => {
    if (lastSavedRef.current != null) return busJson !== lastSavedRef.current;
    // Без запис досега: dirty само ако е различно от началното (заредено/ново) състояние
    return busJson !== initialJsonRef.current;
  }, [busJson]);
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const isDirty = () => dirtyRef.current;
  const markSaved = () => { lastSavedRef.current = busJson; };
  const saveProjectFile = () => {
    const meta2 = bus.noteMeta || {};
    const d = JSON.stringify({ _app: "ЕЛЕКТРО·ПРОЕКТ", _v: APP_BUILD, _date: new Date().toISOString(), bus }, null, 1);
    const fname = "proekt_" + ((meta2.obekt || "obekt").slice(0, 30).replace(/[^\wа-яА-Я]+/g, "_")) + ".json";
    downloadFile(fname, d, "application/json");
    lastSavedRef.current = JSON.stringify(bus); // точна снимка на записаното
    dirtyRef.current = false;
    toast("Запазен: " + fname, "ok", 2500);
  };

  // Предупреждение при затваряне на таба/браузъра с незапазени промени
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!isDirty()) return;
      // Браузърът показва стандартен диалог "Промените може да не бъдат запазени"
      e.preventDefault();
      e.returnValue = "Има незапазени промени в проекта. Излизаш ли без запис?";
      return e.returnValue;
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // U3 — Ctrl+1..9 за директен скок към модул + Ctrl+S за запис
  useEffect(() => {
    const onKey = (e) => {
      if (!e.ctrlKey) return;
      // Ctrl+S — запази проекта
      if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        saveProjectFile();
        return;
      }
      const n = parseInt(e.key);
      if (n >= 1 && n <= 9) {
        const mods = MODULES.filter((m) => m.ready);
        const target = mods[n - 1];
        if (target) { e.preventDefault(); setActive(target.id); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bus]);

  const markSavedWith = (busObj) => { const j = JSON.stringify(busObj); lastSavedRef.current = j; dirtyRef.current = false; };
  const ctx = { bus, setBus, goTo: setActive, markSaved, markSavedWith, saveProjectFile, isDirty };
  const fileRef = useRef(null);
  const [projects, setProjects] = useState([]);
  const [revs, setRevs] = useState([]);
  const [diffOut, setDiffOut] = useState(null);
  useEffect(() => { (async () => { try { const r = await window.storage.get("revisions"); if (r && r.value) setRevs(JSON.parse(r.value)); } catch (e) { console.warn("revisions load error:", e); } })(); }, []);
  const saveRev = () => { const rv = [...revs, { t: new Date().toLocaleString("bg-BG"), tree: bus.tree }].slice(-10); setRevs(rv); try { window.storage.set("revisions", JSON.stringify(rv)); } catch (e) { console.warn("revisions save error:", e); } };
  const flatTree = (t) => { const m = {}; const w = (n) => { for (const c of n.children || []) { m[c.id] = { name: c.name, p: c.p, qty: c.qty, In: c.In, section: c.section, phase: c.phase, type: c.type }; if (c.type === "panel") w(c); } }; if (t) w(t); return m; };
  const compareRev = (rv) => {
    const a = flatTree(rv.tree), b = flatTree(bus.tree); const out = [];
    for (const id in b) if (!a[id]) out.push("+ добавено: " + b[id].name);
    for (const id in a) if (!b[id]) out.push("− премахнато: " + a[id].name);
    for (const id in b) if (a[id]) { const ch = []; for (const k of ["name", "p", "qty", "In", "section", "phase"]) if (String(a[id][k] ?? "") !== String(b[id][k] ?? "")) ch.push(k + ": " + (a[id][k] ?? "—") + " → " + (b[id][k] ?? "—")); if (ch.length) out.push("≠ " + b[id].name + " (" + ch.join("; ") + ")"); }
    setDiffOut({ t: rv.t, list: out.length ? out : ["Няма разлики с текущото състояние."] });
  };
  const [projName, setProjName] = useState("");
  const [showProjects, setShowProjects] = useState(false);

  useEffect(() => {
    (async () => {
      try { if (typeof window !== "undefined" && window.storage) { const res = await window.storage.get("projects"); if (res && res.value) setProjects(JSON.parse(res.value)); } } catch (e) { console.warn("projects load error:", e); }
    })();
  }, []);
  const persistProjects = async (list) => { try { if (typeof window !== "undefined" && window.storage) await window.storage.set("projects", JSON.stringify(list)); } catch (e) { console.warn("projects save error:", e); } };

  const saveAsProject = () => {
    const name = (projName || "").trim() || `Проект ${projects.length + 1}`;
    const list = [...projects, { id: Date.now(), name, savedAt: new Date().toISOString(), bus }];
    setProjects(list); persistProjects(list); setProjName("");
    toast('Проект "' + name + '" е запазен.', "ok");
  };
  const overwriteProject = (id) => { const list = projects.map((p) => (p.id === id ? { ...p, savedAt: new Date().toISOString(), bus } : p)); setProjects(list); persistProjects(list); };
  const openProject = (id) => { const p = projects.find((x) => x.id === id); if (p) { setBus(JSON.parse(JSON.stringify(p.bus))); setShowProjects(false); } };
  const deleteProject = (id) => { const list = projects.filter((p) => p.id !== id); setProjects(list); persistProjects(list); };
  const newProject = () => { setBus({ tree: DEFAULT_TREE, scSource: DEFAULT_SOURCE }); setShowProjects(false); };

  const saveProject = () => downloadFile("proekt-elektro.json", JSON.stringify({ app: "ЕЛЕКТРО-ПРОЕКТ", v: 1, savedAt: new Date().toISOString(), bus }, null, 2), "application/json");
  const loadProject = (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { try { const j = JSON.parse(rd.result); setBus(j && j.bus ? j.bus : j); setShowProjects(false); } catch (err) { console.error(err); } };
    rd.readAsText(f); e.target.value = "";
  };

  return (
    <div className="flex h-screen w-full bg-slate-100 text-slate-900" style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
      <ToastContainer />
      {/* Странична навигация */}
      <aside className="w-64 flex-shrink-0 bg-slate-900 text-slate-300 flex flex-col">
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="flex gap-0.5 mb-2">
            {PHASE_COLORS.map((c, i) => <span key={i} className="h-1 w-6 rounded-full" style={{ background: c }} />)}
          </div>
          <div className="text-white font-semibold tracking-tight">ЕЛЕКТРО·ПРОЕКТ</div>
          <div className="text-[11px] text-slate-500">част „Електрическа" · автоматизация</div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {GROUPS.map((g) => (
            <div key={g}>
              <div className="px-2 text-[10px] uppercase tracking-widest text-slate-600 mb-1.5">{g}</div>
              <div className="space-y-0.5">
                {MODULES.filter((m) => m.group === g).map((m) => (
                  <button key={m.id} onClick={() => setActive(m.id)}
                    className={`w-full text-left rounded-md px-2.5 py-2 text-[13px] flex items-center justify-between transition-colors ${active === m.id ? "bg-teal-600 text-white" : "hover:bg-slate-800 text-slate-300"}`}>
                    <span>{m.name}</span>
                    {m.ready
                      ? <span className={`h-1.5 w-1.5 rounded-full ${active === m.id ? "bg-white" : "bg-emerald-500"}`} />
                      : <span className="text-[9px] text-slate-500">скоро</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-3 py-3 border-t border-slate-800 space-y-2">
          <button onClick={() => setShowProjects(true)} className="w-full rounded-md bg-teal-600 px-2 py-2 text-xs font-medium text-white hover:bg-teal-700">Проекти ({projects.length})</button>
          <div className="text-[11px] text-slate-500">
            {MODULES.filter((m) => m.ready).length} активни · v{APP_BUILD}
            {dirty && (
              <button onClick={saveProjectFile} title="Има незапазени промени — кликни за запис (Ctrl+S)" className="ml-2 inline-flex items-center gap-1 rounded bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/30">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span> незапазено · 💾
              </button>
            )}
          <select title="Числови формати" onChange={e => { setNumLocale(e.target.value); }} defaultValue="bg-BG" className="ml-2 rounded border border-slate-700 bg-slate-800 text-slate-300 text-[10px] px-1 py-0.5"><option value="bg-BG">1 234,56</option><option value="en-US">1,234.56</option></select>
          <button onClick={() => setDarkMode(d => !d)} title="Тъмна/светла тема (M1)" className="ml-auto rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white hover:bg-slate-700">{darkMode ? "☀" : "☾"}</button>
          </div>
        </div>
      </aside>

      {/* Работна област */}
      <main className="flex-1 overflow-y-auto">
        <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b border-slate-200 px-8 py-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-slate-900">{mod.name}</h2>
            {mod.ready && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">активен</span>}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">{mod.group}</p>
        </header>
        <div className="p-8 max-w-6xl">{mod.render(ctx)}</div>
      </main>

      {showProjects && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowProjects(false)}>
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">Проекти</h2>
              <button onClick={() => setShowProjects(false)} className="text-slate-400 hover:text-slate-700 text-xl leading-none">×</button>
            </div>

            <div className="flex gap-2 mb-4">
              <input value={projName} onChange={(e) => setProjName(e.target.value)} placeholder="Име на нов проект" className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-500" />
              <button onClick={saveAsProject} className="rounded-md bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700">Запази като нов</button>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {projects.length === 0 && <div className="text-sm text-slate-400 py-6 text-center">Няма запазени проекти</div>}
              {projects.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{p.name}</div>
                    <div className="text-[11px] text-slate-400">{new Date(p.savedAt).toLocaleString("bg-BG")}</div>
                  </div>
                  <button onClick={() => openProject(p.id)} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">Отвори</button>
                  <button onClick={() => overwriteProject(p.id)} title="презапиши с текущото" className="rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50">↻</button>
                  <button onClick={() => deleteProject(p.id)} className="text-slate-300 hover:text-rose-500 text-lg leading-none px-1">×</button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-slate-100">
              <button onClick={newProject} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Нов празен проект</button>
              <button onClick={saveProject} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Експорт във файл</button>
              <button onClick={() => fileRef.current && fileRef.current.click()} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Импорт от файл</button>
              <input ref={fileRef} type="file" accept="application/json,.json" onChange={loadProject} style={{ display: "none" }} />
            </div>
            <div className="mt-4 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm font-semibold text-slate-800">Ревизии</div>
                <button onClick={saveRev} className="rounded-md border border-teal-600 text-teal-700 px-3 py-1 text-xs hover:bg-teal-50">+ Запази ревизия</button>
              </div>
              {revs.length === 0 ? <p className="text-[11px] text-slate-400">Няма запазени ревизии. Запази снимка преди всяко предаване — после сравняваш какво е променено.</p> :
                <div className="space-y-1">{revs.map((rv, i) => (
                  <div key={i} className="flex items-center justify-between rounded border border-slate-200 px-2 py-1 text-xs">
                    <span className="text-slate-600">Ревизия {i + 1} · {rv.t}</span>
                    <button onClick={() => compareRev(rv)} className="text-teal-600 hover:underline">сравни с текущото</button>
                  </div>
                ))}</div>}
              {diffOut && (
                <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="text-[11px] font-semibold text-slate-700 mb-1">Разлики спрямо {diffOut.t}:</div>
                  {diffOut.list.map((d, i) => <div key={i} className={"text-[11px] font-mono " + (d[0] === "+" ? "text-emerald-700" : d[0] === "−" ? "text-rose-700" : "text-slate-600")}>{d}</div>)}
                </div>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-3">Проектите се пазят локално в браузъра (постоянно). Снапшотът включва дървото, таблата, източника за к.с., осветеността и мълниезащитата. „↻" презаписва избрания проект с текущото състояние.</p>
          </div>
        </div>
      )}
    </div>
  );
}
