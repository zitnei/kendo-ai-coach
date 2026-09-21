// 心理的競技能力診断検査（52問）の結果: 採点表・図1（尺度別プロフィール）・図2（因子別プロフィール）。
//
// 採点のしかたは、回答に使った検査ページ（public/mental-check.html）と同じ。
// 逆転項目（5・6・7番の尺度と Lie Scale）は 5→1、4→2… と逆に採点する。
// 図2の背景の1〜5は、その因子の得点の幅を5等分した位置の目安で、手引書の基準表による判定ではない。
import React from 'react';

type Scale = { n: number; name: string; items: number[]; rev: boolean; f: number };

const SCALES: Scale[] = [
  { n: 1, name: '忍耐力', items: [1, 14, 27, 40], rev: false, f: 0 },
  { n: 2, name: '闘争心', items: [2, 15, 28, 41], rev: false, f: 0 },
  { n: 3, name: '自己実現', items: [3, 16, 29, 42], rev: false, f: 0 },
  { n: 4, name: '勝利志向性', items: [4, 17, 30, 43], rev: false, f: 0 },
  { n: 5, name: '自己コントロール', items: [5, 18, 31, 44], rev: true, f: 1 },
  { n: 6, name: 'リラックス', items: [6, 19, 32, 45], rev: true, f: 1 },
  { n: 7, name: '集中力', items: [7, 20, 33, 46], rev: true, f: 1 },
  { n: 8, name: '自信', items: [8, 21, 34, 47], rev: false, f: 2 },
  { n: 9, name: '決断力', items: [9, 22, 35, 48], rev: false, f: 2 },
  { n: 10, name: '予測力', items: [10, 23, 36, 49], rev: false, f: 3 },
  { n: 11, name: '判断力', items: [11, 24, 37, 50], rev: false, f: 3 },
  { n: 12, name: '協調性', items: [12, 25, 38, 51], rev: false, f: 4 },
];
const LIE: Scale = { n: 13, name: 'Lie Scale', items: [13, 26, 39, 52], rev: true, f: -1 };

const FACTORS = [
  { name: '競技意欲', min: 16, max: 80, ticks: [16, 20, 30, 40, 50, 60, 70, 80], span: 4 },
  { name: '精神の安定・集中', min: 12, max: 60, ticks: [12, 20, 30, 40, 50, 60], span: 3 },
  { name: '自信', min: 8, max: 40, ticks: [8, 10, 20, 30, 40], span: 2 },
  { name: '作戦能力', min: 8, max: 40, ticks: [8, 10, 20, 30, 40], span: 2 },
  { name: '協調性', min: 5, max: 20, ticks: [5, 10, 15, 20], span: 1 },
];

// 図1（尺度別）は赤・ピンク、図2（因子別）は濃い水色で太い線（2026-09-15 打ち合わせ）
const INK = '#1a1d23', PINK = '#d6336c', CYAN = '#0e7490', SHU = '#b0442c', RULE = '#d7dbe3';

function pointOf(v: number, rev: boolean) { return rev ? 6 - v : v; }
function scaleSum(answers: number[], s: Scale) {
  return s.items.reduce((sum, no) => sum + (answers[no - 1] ? pointOf(answers[no - 1], s.rev) : 0), 0);
}
const pol = (cx: number, cy: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};

function Radar({ sums }: { sums: number[] }) {
  const CX = 320, CY = 320, R = 180, MAX = 20, N = 12;
  const ring = (v: number) => Array.from({ length: N }, (_, i) => pol(CX, CY, (R * v) / MAX, -90 + i * 30).map((x) => x.toFixed(1)).join(',')).join(' ');
  const data = sums.map((v, i) => pol(CX, CY, (R * v) / MAX, -90 + i * 30));
  const arcs = [[0, 3, '競技意欲'], [4, 6, '精神の安定・集中'], [7, 8, '自信'], [9, 10, '作戦能力'], [11, 11, '協調性']] as const;
  return (
    <svg viewBox="-50 0 740 640" className="w-full max-w-[520px] mx-auto h-auto" role="img" aria-label="12尺度のレーダーチャート">
      {[5, 10, 15, 20].map((v) => (
        <polygon key={v} points={ring(v)} fill="none" stroke={v === 20 ? PINK : RULE} strokeWidth={v === 20 ? 1.6 : 1} />
      ))}
      {SCALES.map((s, i) => {
        const deg = -90 + i * 30;
        const [ex, ey] = pol(CX, CY, R, deg);
        const [lx, ly] = pol(CX, CY, R + 26, deg);
        const c = Math.cos((deg * Math.PI) / 180);
        return (
          <g key={s.n}>
            <line x1={CX} y1={CY} x2={ex} y2={ey} stroke="#c3c9d4" />
            <text x={lx} y={ly + 5} fontSize="15" fontWeight="700" fill={INK}
                  textAnchor={Math.abs(c) < 0.25 ? 'middle' : c > 0 ? 'start' : 'end'}>{s.name}</text>
          </g>
        );
      })}
      {[5, 10, 15, 20].map((v) => {
        const [x, y] = pol(CX, CY, (R * v) / MAX, -90);
        return <text key={v} x={x - 8} y={y + 4} fontSize="12" fill="#9aa2b2" textAnchor="end">{v}</text>;
      })}
      {arcs.map(([from, to, name]) => {
        const AR = 262;
        const a0 = -90 + from * 30 - 15, a1 = -90 + to * 30 + 15;
        const [x0, y0] = pol(CX, CY, AR, a0), [x1, y1] = pol(CX, CY, AR, a1);
        const [tx0, ty0] = pol(CX, CY, AR - 7, a0), [tx1, ty1] = pol(CX, CY, AR + 7, a0);
        const mid = (a0 + a1) / 2;
        const [lx, ly] = pol(CX, CY, AR + 20, mid);
        const c = Math.cos((mid * Math.PI) / 180);
        return (
          <g key={name}>
            <line x1={tx0} y1={ty0} x2={tx1} y2={ty1} stroke={SHU} strokeWidth="1.6" />
            <path d={`M${x0} ${y0} A${AR} ${AR} 0 0 1 ${x1} ${y1}`} fill="none" stroke={SHU} strokeWidth="1.6" />
            <text x={lx} y={ly + 5} fontSize="14" fontWeight="700" fill={SHU}
                  textAnchor={Math.abs(c) < 0.25 ? 'middle' : c > 0 ? 'start' : 'end'}>{name}</text>
          </g>
        );
      })}
      <polygon points={data.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
               fill="rgba(214,51,108,0.15)" stroke={PINK} strokeWidth="3.2" strokeLinejoin="round" />
      {data.map(([x, y], i) => {
        const [tx, ty] = pol(CX, CY, (R * sums[i]) / MAX - 18, -90 + i * 30);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="5" fill={PINK} />
            <text x={tx} y={ty + 4} fontSize="13.5" fontWeight="700" fill={PINK} textAnchor="middle">{sums[i]}</text>
          </g>
        );
      })}
    </svg>
  );
}

function FactorBars({ totals }: { totals: number[] }) {
  const L = 150, Rt = 760, W = Rt - L, top = 54, rowH = 54;
  return (
    <svg viewBox="0 0 780 340" className="w-full h-auto" role="img" aria-label="5因子の得点プロフィール">
      <text x="8" y="30" fontSize="12" fill="#7c8496">位置（5等分）</text>
      {[0, 1, 2, 3, 4].map((b) => {
        const x0 = L + (W * b) / 5;
        return (
          <g key={b}>
            {b % 2 === 1 && <rect x={x0} y="14" width={W / 5} height={top - 14 + rowH * 5 - 8} fill="#f6f7f9" />}
            <text x={x0 + W / 10} y="36" fontSize="16" fontWeight="700" fill="#4a5160" textAnchor="middle">{b + 1}</text>
            <line x1={x0} y1="14" x2={x0} y2={top + rowH * 5 - 8} stroke={RULE} />
          </g>
        );
      })}
      <line x1={Rt} y1="14" x2={Rt} y2={top + rowH * 5 - 8} stroke={RULE} />
      <line x1={L} y1="44" x2={Rt} y2="44" stroke={INK} strokeWidth="1.2" />
      {FACTORS.map((f, i) => {
        const y = top + rowH * i + 26;
        const sum = totals[i];
        const x = L + (W * (Math.min(Math.max(sum, f.min), f.max) - f.min)) / (f.max - f.min);
        const band = Math.min(5, Math.floor((sum - f.min) / ((f.max - f.min) / 5)) + 1);
        return (
          <g key={f.name}>
            <text x="8" y={y - 8} fontSize="14" fontWeight="700" fill={INK}>{i + 1}. {f.name}</text>
            <line x1={L} y1={y} x2={Rt} y2={y} stroke={INK} strokeWidth="1.1" />
            {f.ticks.map((tk) => {
              const tx = L + (W * (tk - f.min)) / (f.max - f.min);
              return (
                <g key={tk}>
                  <line x1={tx} y1={y - 5} x2={tx} y2={y + 5} stroke="#4a5160" />
                  <text x={tx} y={y + 19} fontSize="11" fill="#7c8496" textAnchor="middle">{tk}</text>
                </g>
              );
            })}
            <line x1={L} y1={y} x2={x} y2={y} stroke={CYAN} strokeWidth="7" strokeLinecap="round" />
            <circle cx={x} cy={y} r="7.5" fill={CYAN} stroke="#fff" strokeWidth="2" />
            <text x={Math.min(Math.max(x, L + 46), Rt - 6)} y={y - 14} fontSize="13.5" fontWeight="700" fill={CYAN}
                  textAnchor={x > Rt - 80 ? 'end' : 'middle'}>{sum}点（{band}/5）</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function DipcaResultSection({ answers, name }: { answers: number[]; name?: string }) {
  if (!answers || answers.length !== 52 || answers.some((v) => !(v >= 1 && v <= 5))) return null;

  const sums = SCALES.map((s) => scaleSum(answers, s));
  const factorTotals = FACTORS.map((_, fi) => SCALES.filter((s) => s.f === fi).reduce((t, s) => t + scaleSum(answers, s), 0));
  const grand = sums.reduce((a, b) => a + b, 0);
  const lie = scaleSum(answers, LIE);

  const row = (s: Scale, isLie = false) => (
    <tr key={s.n} className={isLie ? 'bg-[#f7ebe7]' : ''}>
      {!isLie && SCALES.findIndex((x) => x.f === s.f) === SCALES.indexOf(s) && (
        <th rowSpan={FACTORS[s.f].span}
            className="border border-stone-200 bg-stone-50 text-[13px] font-bold px-1 [writing-mode:vertical-rl] tracking-widest whitespace-nowrap">
          {FACTORS[s.f].name}
        </th>
      )}
      {isLie
        ? <td colSpan={2} className="border border-stone-200 px-2 py-1.5 text-center font-bold">Lie Scale</td>
        : <td className="border border-stone-200 px-2 py-1.5 whitespace-nowrap"><span className="text-stone-400 mr-1">{s.n}.</span>{s.name}</td>}
      <td className="border border-stone-200 px-2 py-1.5">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[12px]">
          {s.items.map((no) => (
            <span key={no} className="whitespace-nowrap">
              <span className="text-stone-400 text-[11px]">{no}</span>{' '}
              <b className="text-[#22406e]">{pointOf(answers[no - 1], s.rev)}</b>
            </span>
          ))}
        </div>
      </td>
      <td className="border border-stone-200 px-2 py-1.5 text-center font-bold bg-stone-50">{scaleSum(answers, s)}</td>
      {!isLie && SCALES.findIndex((x) => x.f === s.f) === SCALES.indexOf(s) && (
        <td rowSpan={FACTORS[s.f].span} className="border border-stone-200 px-2 py-1.5 text-center font-bold text-[#22406e] bg-[#e6ebf4]">
          {factorTotals[s.f]}
        </td>
      )}
      {isLie && <td className="border border-stone-200 px-2 py-1.5 text-center text-stone-400">—</td>}
    </tr>
  );

  return (
    <div className="bg-white rounded-2xl border border-stone-100 overflow-hidden">
      <div className="px-4 sm:px-5 pt-4 pb-2 border-b border-stone-100">
        <h3 className="font-bold text-stone-900">心理的競技能力診断検査の結果{name ? `（${name}）` : ''}</h3>
        <p className="text-xs text-stone-500 mt-0.5">52問・12尺度・5因子。総合得点 <b className="text-stone-800">{grand}</b> / 240点（Lie Scale を除く）</p>
      </div>

      <div className="p-4 sm:p-5 space-y-6">
        <section>
          <h4 className="text-sm font-bold text-stone-800 mb-2 pl-2 border-l-4 border-[#b0442c]">表2. 採点表</h4>
          <div className="overflow-x-auto rounded-lg border border-stone-200">
            <table className="w-full min-w-[520px] border-collapse text-[13px]">
              <thead>
                <tr className="bg-stone-100 text-[12px]">
                  <th className="border border-stone-200 px-1 py-1.5 w-8">因子</th>
                  <th className="border border-stone-200 px-2 py-1.5">尺度</th>
                  <th className="border border-stone-200 px-2 py-1.5">質問番号と得点</th>
                  <th className="border border-stone-200 px-2 py-1.5 w-14">小計</th>
                  <th className="border border-stone-200 px-2 py-1.5 w-14">合計</th>
                </tr>
              </thead>
              <tbody>
                {SCALES.map((s) => row(s))}
                {row(LIE, true)}
              </tbody>
              <tfoot>
                <tr className="bg-stone-900 text-white font-bold">
                  <td colSpan={3} className="px-2 py-2">総合得点（Lie Scale を除く 48〜240点）</td>
                  <td colSpan={2} className="px-2 py-2 text-center">{grand} 点</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] text-stone-400 mt-1.5">
            5・6・7番の尺度と Lie Scale は逆に採点しています（表の数字は採点後の値）。Lie Scale は回答の信頼性を見るもので、合計には入りません（{lie}点）。
          </p>
        </section>

        <section>
          <h4 className="text-sm font-bold text-stone-800 mb-2 pl-2 border-l-4 border-[#b0442c]">図1. 心理的競技能力の尺度別プロフィール</h4>
          <p className="text-[11px] text-stone-400 mb-1">12尺度それぞれの得点（4〜20点）。外側ほど高得点です。</p>
          <Radar sums={sums} />
        </section>

        <section>
          <h4 className="text-sm font-bold text-stone-800 mb-2 pl-2 border-l-4 border-[#b0442c]">図2. 心理的競技能力の因子別プロフィール</h4>
          <p className="text-[11px] text-stone-400 mb-1">
            5因子の合計得点。背景の1〜5は、得点の幅を5等分した位置の目安です（手引書の基準表による判定ではありません）。
          </p>
          <div className="overflow-x-auto"><div className="min-w-[520px]"><FactorBars totals={factorTotals} /></div></div>
        </section>
      </div>
    </div>
  );
}
