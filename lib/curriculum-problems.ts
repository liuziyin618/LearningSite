import { algebraAdd, algebraMultiply, parseAlgebra, formatAlgebra, divideAlgebra } from "./factor-symbolic";
import { parseRealRoot, rootEqual, rootText, parseRootSet, rootSetsEqual } from "./equation-algebra";
import { curriculumTopic } from "./math-curriculum";

export type CurriculumField = { id: string; label: string; kind: "number" | "choice" | "set"; choices?: { value: string; label: string }[]; error: string; canonical?: boolean };
export type CurriculumDiagram = { kind: "triangle" | "circle" | "graph"; labels?: string[]; curves?: { kind: "linear" | "inverse" | "quadratic"; a: number; b: number; c: number }[] };
export type CurriculumProblem = { id: string; skill: string; prompt: string; hint: string; fields: CurriculumField[]; solution: Record<string, string>; steps: string[]; diagram?: CurriculumDiagram; axis?: { field: string; min: number; max: number }; point?: { xField: string; yField: string; min: number; max: number } };
export type CurriculumValues = Record<string, string>;
export type CurriculumAnswer = { revealed?: boolean; revealedAt?: string; index: number; values: CurriculumValues; lastValues: CurriculumValues; correct: boolean; solved: boolean; answeredAt: string; solvedAt?: string; errors: string[] };
export const CURRICULUM_ERRORS: Record<string, string> = { calculation: "计算与化简", sign: "符号与变号", endpoint: "端点与边界", intersection: "范围与交集", domain: "定义域与实际约束", model: "数量关系与建模", correspondence: "对应关系", reasoning: "条件与推理", graph: "坐标与图像", enumeration: "枚举与等可能性", format: "输入格式" };
export const SKILL_NAMES: Record<string, string> = {};
const builders: Record<string, (stage: number, random: () => number) => Omit<CurriculumProblem, "id" | "skill">> = {};
function register(code: string, name: string, builder: (stage: number, random: () => number) => Omit<CurriculumProblem, "id" | "skill">) { SKILL_NAMES[code] = name; builders[code] = builder; }
const integer = (random: () => number, lo: number, hi: number) => Math.min(hi, lo + Math.floor(random() * (hi - lo + 1)));
const pick = <T>(r: () => number, values: readonly T[]): T => values[integer(r, 0, values.length - 1)];
const signed = (r: () => number, max = 9) => integer(r, 1, max) * pick(r, [-1, 1]);
const fmt = (n: number) => n < 0 ? `(${n})` : String(n);
const frac = (a: number, b = 1) => rootText(parseRealRoot(`${a}/${b}`));
const N = (id: string, label: string, error = "calculation", canonical = false): CurriculumField => ({ id, label, kind: "number", error, canonical });
const C = (id: string, label: string, choices: string[], error = "reasoning"): CurriculumField => ({ id, label, kind: "choice", error, choices: choices.map(value => ({ value, label: value })) });
const S = (id: string, label: string): CurriculumField => ({ id, label, kind: "set", error: "domain" });
const make = (prompt: string, fields: CurriculumField[], values: (string | number)[], hint: string, steps: string[] = [], extra: Partial<CurriculumProblem> = {}) => ({ prompt, fields, solution: Object.fromEntries(fields.map((f, i) => [f.id, String(values[i])])), hint, steps: steps.length ? steps : [hint, ...fields.map((f, i) => `${f.label}：${values[i]}`)], ...extra });
const number = (prompt: string, value: number | string, hint: string, label = "结果", error = "calculation") => make(prompt, [N("answer", label, error)], [value], hint);
const choice = (prompt: string, value: string, choices: string[], hint: string, error = "reasoning") => make(prompt, [C("answer", "请选择", choices, error)], [value], hint);
const pair = (prompt: string, x: number | string, y: number | string, hint: string, labels = ["x", "y"]) => make(prompt, [N("x", labels[0]), N("y", labels[1])], [x, y], hint);
const triangle: CurriculumDiagram = { kind: "triangle", labels: ["A", "B", "C"] };
const circle: CurriculumDiagram = { kind: "circle", labels: ["O", "A", "B", "P"] };
const graph = (kind: "linear" | "inverse" | "quadratic", a: number, b = 0, c = 0): CurriculumDiagram => ({ kind: "graph", curves: [{ kind, a, b, c }] });
const comparisons = ["<", "≤", ">", "≥"];
const flip = (op: string) => ({ "<": ">", "≤": "≥", ">": "<", "≥": "≤" })[op]!;
const closed = (op: string) => op === "≤" || op === "≥";
const boundFields = [C("direction", "解集方向", comparisons, "sign"), N("bound", "端点", "endpoint")];
const intervalFields = [C("kind", "解集类型", ["区间", "单点", "无解", "全体实数"], "intersection"), N("left", "左端点（无穷填0）", "endpoint"), C("lc", "左端点", ["包含", "不包含"], "endpoint"), N("right", "右端点（无穷填0）", "endpoint"), C("rc", "右端点", ["包含", "不包含"], "endpoint")];
const interval = (prompt: string, left: number, right: number, lc: boolean, rc: boolean, hint: string) => make(prompt, intervalFields, [left < right ? "区间" : left === right && lc && rc ? "单点" : "无解", left, lc ? "包含" : "不包含", right, rc ? "包含" : "不包含"], hint);
const linearHint = "移项合并同类项；除以负数时，不等号必须反向。最后检查端点是否包含。";
for (const [code, name] of Object.entries({ ineq_positive: "正系数一步不等式", ineq_negative: "负系数变向", ineq_divide: "除法与变向", ineq_strict: "严格与非严格端点", ineq_brackets: "去括号", ineq_both: "两边含未知数", ineq_fraction: "分数系数", ineq_axis: "解集到数轴" })) register(code, name, (stage, r) => {
  const a = code === "ineq_positive" ? integer(r, 1, 5) : code === "ineq_negative" ? -integer(r, 1, 7) : signed(r, stage + 3), b = signed(r), root = signed(r, stage + 4), op = pick(r, comparisons), answerOp = a < 0 ? flip(op) : op;
  let prompt = `${a}x + ${fmt(b)} ${op} ${a * root + b}，求解集。`;
  if (code === "ineq_brackets") prompt = `${a}(x + ${fmt(b)}) ${op} ${a * (root + b)}，求解集。`;
  if (code === "ineq_both") prompt = `${a + 2}x + ${fmt(b)} ${op} 2x + ${fmt(a * root + b)}，求解集。`;
  if (code === "ineq_fraction") prompt = `${a}x/3 + ${fmt(b)} ${op} ${frac(a * root + 3 * b, 3)}，求解集。`;
  if (code === "ineq_divide") prompt = `x/${fmt(a)} ${op} ${frac(root, a)}，求解集。`;
  return make(prompt, boundFields, [answerOp, root], linearHint, [], { axis: { field: "bound", min: -12, max: 12 } });
});
register("ineq_identity", "系数消去后的恒真或矛盾", (_, r) => { const a = signed(r), b = integer(r, 1, 9), yes = pick(r, [true, false]); return choice(`${a}x + ${b} ${yes ? "≤" : ">"} ${a}x + ${b} 的解集是？`, yes ? "全体实数" : "无解", ["全体实数", "无解", "仅x=0"], "消去两边相同项后，判断常数命题的真假。"); });
register("ineq_reverse", "数轴到代数解集", (_, r) => { const n = signed(r), left = pick(r, [true, false]), inclusive = pick(r, [true, false]); return make(`数轴上以${n}为${inclusive ? "实心" : "空心"}端点，向${left ? "左" : "右"}延伸。写出解集。`, boundFields, [left ? inclusive ? "≤" : "<" : inclusive ? "≥" : ">", n], "向左代表小于，实心代表包含端点。", [], { axis: { field: "bound", min: -12, max: 12 } }); });
for (const code of ["ineq_empty", "ineq_all"]) register(code, code === "ineq_empty" ? "空集识别" : "全体实数识别", (_, r) => { const a = signed(r), b = integer(r, 1, 9); return choice(`解不等式：${a}x + ${b} ${code === "ineq_empty" ? "<" : "≥"} ${a}x + ${b}。`, code === "ineq_empty" ? "无解" : "全体实数", ["无解", "全体实数", "x>0", "x<0"], "未知数消去后，0<0为假，0≥0为真。"); });
for (const [code, name] of Object.entries({ ineq_between: "相向交集", ineq_same: "同向交集", ineq_disjoint: "相离范围", ineq_touch: "端点重合", ineq_nested: "包含范围" })) register(code, name, (_, r) => {
  const a = signed(r, 6), b = a + integer(r, 1, 6), lc = pick(r, [true, false]), rc = pick(r, [true, false]);
  if (code === "ineq_same" || code === "ineq_nested") { const dir = pick(r, ["<", ">"]), tight = dir === "<" ? a : b; return make(`同时满足 x ${dir}${lc ? "=" : ""} ${a} 与 x ${dir}${lc ? "=" : ""} ${b}。写出合并后的解集（用≤或≥表示包含）。`, boundFields, [dir === "<" ? lc ? "≤" : "<" : lc ? "≥" : ">", tight], "同向限制选更严格的那个端点。", [], { axis: { field: "bound", min: -12, max: 12 } }); }
  const left = code === "ineq_disjoint" ? b : a, right = code === "ineq_touch" ? a : code === "ineq_disjoint" ? a : b;
  return interval(`同时满足 x ${lc ? "≥" : ">"} ${left}，x ${rc ? "≤" : "<"} ${right}。若无解仍填写题目给定的两个端点和包含性。`, left, right, lc, rc, "交集必须同时满足两个限制；端点相同仅在两端都包含时留下一个点。");
});
register("ineq_integer", "区间中的整数个数", (_, r) => { const a = signed(r), b = a + integer(r, 2, 9), lc = pick(r, [true, false]), rc = pick(r, [true, false]); return number(`整数x满足 ${a} ${lc ? "≤" : "<"} x ${rc ? "≤" : "<"} ${b}，有几个整数解？`, b - a - 1 + Number(lc) + Number(rc), "先找最小和最大整数，再用末项减首项加1。"); });
register("ineq_budget", "预算与整数约束", (_, r) => { const price = integer(r, 3, 12), fixed = integer(r, 2, 20), count = integer(r, 3, 14), rest = integer(r, 0, price - 1); return number(`有${fixed + price * count + rest}元，先付固定费用${fixed}元，每份材料${price}元，最多买多少整份？`, count, "列 fixed+price×份数≤预算，份数必须是非负整数。", "最多份数", "domain"); });
register("ineq_parameter", "系数正负零分类", (_, r) => { const m = signed(r), k = pick(r, [-2, 0, 3]); return choice(`参数m=${m}，解 (m-${fmt(m - k)})x > 0。`, k > 0 ? "x>0" : k < 0 ? "x<0" : "无解", ["x>0", "x<0", "无解", "全体实数"], "先判断x前系数的正负；系数为0时不能直接相除。"); });
register("ineq_diagnose", "变号错误辨析", (_, r) => { const a = integer(r, 2, 9), n = signed(r); return choice(`有人把 -${a}x ≤ ${-a * n} 变为 x ≤ ${n}。这一步哪里有问题？`, "除以负数未变号", ["除以负数未变号", "应当保持不等号", "必须把≤改成<", "两边不能同时除以常数"], "同乘或同除负数必须反向；是否包含端点不改变。", "sign"); });
register("ineq_absolute", "绝对值区间与外侧范围", (_, r) => {
  const a = signed(r), d = integer(r, 1, 7), inclusive = pick(r, [true, false]), outside = pick(r, [true, false]);
  if (!outside) return interval(`|x-${fmt(a)}| ${inclusive ? "≤" : "<"} ${d}，填写解区间。`, a - d, a + d, inclusive, inclusive, "绝对值表示距离，距离小于d意味着落在中心两侧d以内。");
  return make(`|x-${fmt(a)}| ${inclusive ? "≥" : ">"} ${d}，写成x与左端点的关系、连接词、x与右端点的关系。`, [C("leftOp", "x与左端点关系", ["<", "≤"], "endpoint"), N("left", "左端点", "endpoint"), C("join", "两部分连接", ["且", "或"], "intersection"), C("rightOp", "x与右端点关系", [">", "≥"], "endpoint"), N("right", "右端点", "endpoint")], [inclusive ? "≤" : "<", a - d, "或", inclusive ? "≥" : ">", a + d], "距离大于d表示落在区间外侧，两部分用或连接。");
});

for (const [code, name] of Object.entries({ rad_simplify: "提取完全平方因子", rad_fraction: "分数根式", rad_like: "同类根式合并", rad_product: "根式乘法", rad_quotient: "根式除法", rad_rationalise: "单项分母有理化", rad_binomial: "根式平方展开", rad_mixed: "混合运算", rad_nested: "平方根与绝对值" })) register(code, name, (_, r) => {
  const k = integer(r, 2, 9), d = pick(r, [2, 3, 5, 6, 7]), b = integer(r, 2, 6);
  let prompt = `化简 sqrt(${k * k * d})，填成最简根式。`, value = `${k}*sqrt(${d})`;
  if (code === "rad_fraction") { prompt = `化简 sqrt(${k * k * d}/${b * b})。`; value = `${k}*sqrt(${d})/${b}`; }
  if (code === "rad_like") { prompt = `化简 sqrt(${k * k * d}) - ${b}sqrt(${d})。`; value = `${k - b}*sqrt(${d})`; }
  if (code === "rad_product") { prompt = `计算 sqrt(${k * d}) × sqrt(${d})。`; value = `${d}*sqrt(${k})`; }
  if (code === "rad_quotient") { prompt = `计算 sqrt(${k * k * d}) ÷ sqrt(${d})。`; value = String(k); }
  if (code === "rad_rationalise") { prompt = `将 ${k}/sqrt(${d}) 的分母有理化。`; value = `${k}*sqrt(${d})/${d}`; }
  if (code === "rad_binomial") { prompt = `计算 (${k}+sqrt(${d}))²。`; value = `${k * k + d}+${2 * k}*sqrt(${d})`; }
  if (code === "rad_mixed") { prompt = `化简 sqrt(${k * k * d}) + ${b}sqrt(${d}) - sqrt(${d})。`; value = `${k + b - 1}*sqrt(${d})`; }
  if (code === "rad_nested") { prompt = `计算 sqrt((${k}-${b})²)。`; value = String(Math.abs(k - b)); }
  return make(prompt, [N("answer", "最简结果（可输入sqrt）", "calculation", true)], [rootText(parseRealRoot(value))], "先提取平方因子、约分和合并同类根式；分母含根式时先有理化。", [`原式精确化简为 ${rootText(parseRealRoot(value))}。`]);
});
register("rad_square", "平方根与算术平方根", (_, r) => { const n = integer(r, 2, 15); return make(`${n * n}的平方根有哪些？`, [S("answer", "全部平方根（逗号分隔）")], [`${-n},${n}`], "正数有两个互为相反数的平方根；算术平方根才只取非负值。"); });
register("rad_unlike", "同类根式辨识", (_, r) => { const k = integer(r, 2, 80); return choice(`sqrt(${k * k * 2}) 与 ${k}sqrt(3) 能否直接合并为一个同类根式？`, "不能，最简被开方数不同", ["能，都是根式", "不能，最简被开方数不同", "能，把2和3相加"], "先化简，再检查被开方数是否相同。"); });
register("rad_conjugate", "共轭有理化", (_, r) => { const a = integer(r, 2, 7), d = pick(r, [2, 3, 5]); return make(`把 1/(${a}+sqrt(${d})) 化为分母为整数的最简结果。`, [N("answer", "有理化结果", "calculation", true)], [rootText(parseRealRoot(`(${a}-sqrt(${d}))/(${a * a - d})`))], "分子分母同乘共轭式，分母变成平方差。"); });
register("rad_domain", "根式定义域", (_, r) => { const a = signed(r), k = signed(r, 6); return make(`sqrt(${k}x + ${fmt(-k * a)}) 有意义，求x的范围。`, boundFields, [k > 0 ? "≥" : "≤", a], "偶次根式的被开方数必须≥0。", [], { axis: { field: "bound", min: -12, max: 12 } }); });
register("rad_absolute", "sqrt(x²)的符号", (_, r) => { const x = integer(r, -12, 12); return number(`已知x=${x}，求sqrt(x²)。`, Math.abs(x), "sqrt(x²)=|x|，不能在x为负时直接写x。", "结果", "sign"); });
register("rad_compare", "非负根式大小比较", (_, r) => { const a = integer(r, 2, 10), b = a * a + pick(r, [-1, 1]); return choice(`比较 ${a} 与 sqrt(${b})。`, a * a > b ? ">" : "<", ["<", "=", ">"], "两边非负，可比较平方后的大小。"); });
register("rad_square_sum", "根号不分配到加法", (_, r) => { const a = integer(r, 2, 8); return choice(`sqrt(${a * a}+${a * a}) 等于 ${a}+${a} 吗？`, "不等于，根号不能这样拆加法", ["相等，分别开方后相加", "不等于，根号不能这样拆加法"], "平方根可在满足条件时拆乘积，不能直接拆和。"); });
register("rad_diagnose", "有理化错误辨析", (_, r) => { const d = pick(r, [2, 3, 5, 7]), k = integer(r, 1, 30); return choice(`将${k}/sqrt(${d})写成${k}sqrt(${d})是否正确？`, "错误，还要除以原被开方数", ["正确", "错误，还要除以原被开方数", "错误，应写成负根式"], `有理化应把分子分母同时乘sqrt(${d})，再化简。`); });
register("rad_double_domain", "根式与分母同时限制", (_, r) => { const a = signed(r); return make(`1/sqrt(x-${fmt(a)}) 有意义，求x范围。`, boundFields, [">", a], "根式要有意义且分母不能为0，因此被开方数必须严格大于0。", [], { axis: { field: "bound", min: -12, max: 12 } }); });

for (const [code, name] of Object.entries({ fn_value: "一次函数代入", fn_linear_fit: "两点确定一次函数", fn_linear_graph: "读一次函数图像", fn_intercepts: "坐标轴截距", fn_intersection: "直线交点", fn_linear_order: "一次函数增减性", fn_linear_parameter: "增减性的参数条件", fn_linear_domain: "实际自变量范围" })) register(code, name, (_, r) => {
  const k = signed(r, 3), b = signed(r, 5), x = signed(r, 4);
  if (code === "fn_value") return number(`y=${k}x+${fmt(b)}，当x=${x}时y是多少？`, k * x + b, "先代入，保留负号与括号。");
  if (code === "fn_linear_fit") return pair(`直线经过(0,${b})和(${x},${k * x + b})，求y=kx+b中的k、b。`, k, b, "截距由x=0确定，再由第二点求斜率。", ["k", "b"]);
  if (code === "fn_linear_graph") return make("根据图中的直线填写斜率k与纵截距b（坐标网格每格1）。", [N("k", "斜率k", "graph"), N("b", "纵截距b", "graph")], [k, b], "取两个格点，用纵坐标之差除以横坐标之差。", [], { diagram: graph("linear", k, b) });
  if (code === "fn_intercepts") return pair(`y=${k}x+${fmt(b)}与x轴、y轴交点的横截距、纵截距分别是多少？`, frac(-b, k), b, "x轴交点令y=0，y轴交点令x=0。", ["横截距", "纵截距"]);
  if (code === "fn_intersection") { const x0 = signed(r, 4), j = k + integer(r, 1, 4), d = b + (k - j) * x0; return pair(`求 y=${k}x+${fmt(b)} 与 y=${j}x+${fmt(d)} 的交点坐标。`, x0, k * x0 + b, "令两个y表达式相等，解x后代回求y。"); }
  if (code === "fn_linear_order") return choice(`y=${k}x+${fmt(b)}，x增大时y如何变化？`, k > 0 ? "增大" : "减小", ["增大", "减小", "不变"], "一次函数k>0递增，k<0递减。");
  if (code === "fn_linear_parameter") return make(`y=(m-${fmt(b)})x+${fmt(k)}随x增大而增大，求m范围。`, boundFields, [">", b], "递增要求x的系数严格大于0。");
  const cap = integer(r, 3, 12); return interval(`水箱原有${cap * 2}升水，每分钟流出2升。设时间为x分钟，水未流空前（包括开始和流空时）x范围是什么？`, 0, cap, true, true, "时间不能为负，剩余水量也不能为负。");
});
for (const [code, name] of Object.entries({ fn_inverse: "反比例待定系数", fn_inverse_graph: "反比例图像象限", fn_inverse_compare: "反比例同支比较", fn_inverse_intersection: "反比例与直线交点" })) register(code, name, (_, r) => {
  const a = signed(r, 8), x = integer(r, 1, 6);
  if (code === "fn_inverse") return number(`y=k/x经过点(${x},${a})，求k。`, a * x, "反比例函数中xy=k。");
  if (code === "fn_inverse_graph") return make("观察反比例图像，判断它分布在哪些象限。", [C("answer", "象限", ["第一、三象限", "第二、四象限"], "graph")], [a > 0 ? "第一、三象限" : "第二、四象限"], "k>0时x、y同号，k<0时异号；x=0不在定义域。", [], { diagram: graph("inverse", a) });
  if (code === "fn_inverse_compare") { const x1 = signed(r, 6), x2 = pick(r, [Math.sign(x1) * (Math.abs(x1) + 2), -x1]); return choice(`y=${a}/x，比较x=${x1}与x=${x2}时的y值：前者____后者。`, a / x1 > a / x2 ? ">" : "<", ["<", "=", ">"], "可分别代入比较；同支可用增减性，跨过x=0不能直接套单调性。"); }
  const m = integer(r, 1, 5), n = integer(r, 1, 4); return make(`求 y=${m}/x 与 y=${m * n * n}x 的全部交点横坐标。`, [S("answer", "全部横坐标")], [`${frac(-1, n)},${frac(1, n)}`], "令两个表达式相等，得到x²，保留正负两根并排除x=0。");
});
for (const [code, name] of Object.entries({ fn_vertex: "顶点与开口", fn_quadratic_fit: "二次函数待定系数", fn_quadratic_graph: "读抛物线顶点", fn_roots: "抛物线零点", fn_interval_min: "闭区间最值", fn_quadratic_order: "对称轴两侧比较", fn_parabola_line: "直线与抛物线交点", fn_application: "面积最值" })) register(code, name, (_, r) => {
  const a = signed(r, 3), h = signed(r, 4), k = signed(r, 4);
  if (code === "fn_vertex") return pair(`y=${a}(x-${fmt(h)})²+${fmt(k)}的顶点坐标是什么？`, h, k, "顶点式y=a(x-h)²+k的顶点是(h,k)。");
  if (code === "fn_quadratic_fit") return number(`抛物线顶点为(${h},${k})，且经过(${h + 2},${k + 4 * a})。求顶点式中的a。`, a, "将顶点与已知点代入y=a(x-h)²+k。");
  if (code === "fn_quadratic_graph") return make("观察抛物线，填写顶点坐标（可点击网格选点，或用键盘填写）。", [N("x", "顶点x", "graph"), N("y", "顶点y", "graph")], [h, k], "顶点是抛物线的最高或最低点，横坐标同时给出对称轴。", [], { diagram: graph("quadratic", a, -2 * a * h, a * h * h + k), point: { xField: "x", yField: "y", min: -10, max: 10 } });
  if (code === "fn_roots" || code === "fn_parabola_line") { const d = integer(r, 1, 4), sign = pick(r, [-1, 0, 1]); return make(code === "fn_roots" ? `y=${a}(x-${fmt(h)})²-${fmt(a * sign * d * d)}，求全部零点横坐标，无零点填“无”。` : `y=${a}(x-${fmt(h)})²+${fmt(k)}与直线y=${k + a * sign * d * d}，求全部交点横坐标，无交点填“无”。`, [S("answer", "全部横坐标")], [sign < 0 ? "无" : sign === 0 ? String(h) : `${h - d},${h + d}`], "平方等于正数、0、负数，分别对应两个、一个、没有实数解。"); }
  if (code === "fn_interval_min") { const lo = h + integer(r, -4, 2), hi = lo + integer(r, 1, 6), nearest = Math.max(lo, Math.min(h, hi)), farthest = Math.abs(lo - h) > Math.abs(hi - h) ? lo : hi; return pair(`在${lo}≤x≤${hi}上，y=${a}(x-${fmt(h)})²+${fmt(k)}的最小值与最大值是多少？`, a > 0 ? a * (nearest - h) ** 2 + k : a * (farthest - h) ** 2 + k, a > 0 ? a * (farthest - h) ** 2 + k : a * (nearest - h) ** 2 + k, "比较顶点（若在区间内）与两个端点；留意开口方向。", ["最小值", "最大值"]); }
  if (code === "fn_quadratic_order") { const d1 = integer(r, 1, 4), d2 = d1 + integer(r, 1, 3); return choice(`y=${a}(x-${fmt(h)})²+${fmt(k)}，比较x=${h - d1}与x=${h + d2}时的y值：前者____后者。`, a > 0 ? "<" : ">", ["<", "=", ">"], "比较到对称轴的距离，再结合开口方向。"); }
  const p = integer(r, 3, 12); return pair(`用总长${4 * p}米围栏围一个矩形，求面积最大时的一条边长与最大面积。`, p, p * p, "周长固定时，面积是开口向下的二次函数；顶点处两边相等。", ["边长（米）", "面积（平方米）"]);
});

for (const [code, name] of Object.entries({ sys_substitute: "代入消元", sys_eliminate: "加减消元", sys_fraction: "分数系数方程组" })) register(code, name, (stage, r) => {
  const x = signed(r, stage + 4), y = signed(r, stage + 4), a = integer(r, 1, 4), b = integer(r, 1, 4);
  return pair(code === "sys_fraction" ? `解方程组：x/2+y/3=${frac(3 * x + 2 * y, 6)}；${a}x-${b}y=${a * x - b * y}。` : `解方程组：x+y=${x + y}；${a}x-${b}y=${a * x - b * y}。`, x, y, "用代入法或加减法消去一个未知数，再代回原式检验。");
});
for (const code of ["sys_none", "sys_infinite", "sys_parameter"]) register(code, ({ sys_none: "矛盾方程组", sys_infinite: "无穷多解", sys_parameter: "参数与唯一解" })[code]!, (_, r) => {
  const a = integer(r, 1, 6), b = integer(r, 2, 9), c = integer(r, 1, 4);
  if (code === "sys_parameter") return number(`方程组 x+${a}y=${b}；${c}x+my=${c * b}，当m等于多少时有无穷多解？`, a * c, "第二个方程必须是第一个方程的同倍数；等号右边也要一致。", "m", "reasoning");
  return choice(`方程组 x+${a}y=${b}；${c}x+${a * c}y=${c * b + (code === "sys_none" ? 1 : 0)}，解的情况？`, code === "sys_none" ? "无解" : "无穷多解", ["唯一解", "无解", "无穷多解"], "比较两个方程是否重合，或左边成比例而右边不成比例。");
});
register("sys_price", "价格方程建模", (_, r) => { const a = integer(r, 2, 9), b = integer(r, 2, 9); return make(`2支笔和3本本子共${2 * a + 3 * b}元，3支笔和2本本子共${3 * a + 2 * b}元。设笔单价x、本子单价y。`, [N("c1", "第一个方程2x+3y=", "model"), N("c2", "第二个方程3x+2y=", "model"), N("x", "笔单价x"), N("y", "本子单价y")], [2 * a + 3 * b, 3 * a + 2 * b, a, b], "先按商品数量建立总价关系，再消元求单价。"); });
register("sys_heads", "数量与总量", (_, r) => { const a = integer(r, 3, 15), b = integer(r, 2, 12); return pair(`鸡兔共${a + b}只，共${2 * a + 4 * b}条腿，鸡和兔各多少只？`, a, b, "头数方程x+y=总数，腿数方程2x+4y=总腿数。", ["鸡", "兔"]); });
register("sys_mixture", "浓度混合", (_, r) => { const a = integer(r, 1, 8) * 10; return pair(`将${a}克10%盐水与${a}克30%盐水混合，求总质量与混合浓度（填写百分数的数值）。`, 2 * a, 20, "溶液质量相加，盐的质量相加；浓度=盐质量/总质量。", ["总质量（克）", "浓度（%）"]); });
register("sys_meet", "相遇问题", (_, r) => { const a = integer(r, 3, 9), b = integer(r, 2, 8), t = integer(r, 2, 8); return make(`甲乙相向而行，速度分别为${a}和${b}千米/时，${t}小时后相遇。求合速度与初始距离。`, [N("sum", "合速度", "model"), N("distance", "距离（千米）")], [a + b, (a + b) * t], "相遇时两人的路程之和等于初始距离。"); });
register("sys_chase", "追及问题", (_, r) => { const a = integer(r, 5, 12), b = a - integer(r, 1, 4), t = integer(r, 2, 8); return number(`甲速${a}米/秒、乙速${b}米/秒，乙领先${(a - b) * t}米，同向追赶，甲几秒追上？`, t, "追及用速度差，时间=领先距离/(快速度-慢速度)。", "秒数", "model"); });
register("sys_work", "工程效率", (_, r) => { const a = integer(r, 3, 12), b = integer(r, 3, 12); return number(`甲独做需${a}天，乙独做需${b}天，合作几天完成？`, frac(a * b, a + b), "把总工程看作1，合作效率为1/a+1/b。", "天数", "model"); });
register("sys_boat", "顺逆流速度", (_, r) => { const v = integer(r, 8, 18), w = integer(r, 1, 5); return pair(`船顺流速度${v + w}千米/时、逆流${v - w}千米/时。求静水船速与水速。`, v, w, "顺流=v+w，逆流=v-w，相加求船速，相减求水速。", ["船速", "水速"]); });
register("sys_profit", "利润与售价", (_, r) => { const cost = integer(r, 5, 20) * 10, rate = pick(r, [10, 20, 30, 50]); return number(`进价${cost}元，按进价计算利润率${rate}%，售价多少元？`, cost * (100 + rate) / 100, "利润率以进价为分母，售价=进价×(1+利润率)。", "售价", "model"); });
register("sys_rectangle", "几何量建模", (_, r) => { const w = integer(r, 3, 12), d = integer(r, 1, 8); return pair(`矩形周长${4 * w + 2 * d}，长比宽多${d}。求长和宽。`, w + d, w, "由2(长+宽)=周长和长-宽=差值建立方程。", ["长", "宽"]); });
register("sys_integer", "非负整数实际解", (_, r) => { const n = integer(r, 2, 12); return choice(`某模型算得成人票${n}张、儿童票-2张。能否作为实际售票结果？`, "不能，票数不能为负", ["能，只要满足方程", "不能，票数不能为负", "把-2取绝对值即可"], "代数解还要满足情境中的非负、整数、范围等约束。", "domain"); });
register("sys_diagnose", "单位统一辨析", (_, r) => { const v = integer(r, 3, 12); return number(`速度${v}千米/时，走30分钟，路程多少千米？`, frac(v, 2), "时间先换算成小时；30分钟=1/2小时。", "路程（千米）", "model"); });

for (const [code, name] of Object.entries({ geo_correspond: "全等对应顶点", geo_sss: "SSS判定", geo_sas: "SAS夹角", geo_asa: "ASA判定", geo_ssa: "SSA不能直接判定", geo_hl: "直角三角形HL", geo_aas: "AAS判定", geo_congruent_angle: "全等对应角" })) register(code, name, (_, r) => {
  const a = integer(r, 3, 20), angle = integer(r, 25, 75), diagram: CurriculumDiagram = { kind: "triangle", labels: ["A", "B", "C", "D", "E", "F"] };
  if (code === "geo_correspond") return make(`△ABC≌△DEF，AB=${a}，BC=${a + 2}。BC对应哪条边？`, [C("answer", "对应边", ["DE", "EF", "DF"], "correspondence")], ["EF"], "全等符号中顶点书写顺序决定对应关系。", [], { diagram });
  if (code === "geo_congruent_angle") return make(`△ABC≌△DEF，∠A=${angle}°，∠B=${180 - angle - a}°，求∠F。`, [N("answer", "∠F（度）", "correspondence")], [a], "F对应C，先用三角形内角和求∠C。", [], { diagram });
  const conditions: Record<string, string> = { geo_sss: `三组对应边分别为${a}、${a + 1}、${a + 2}且相等`, geo_sas: `AB=DE=${a}，AC=DF=${a + 1}，∠A=∠D=${angle}°`, geo_asa: `∠A=∠D=${angle}°，∠B=∠E=${angle + 10}°，AB=DE=${a}`, geo_ssa: `AB=DE=${a}，AC=DF=${a + 1}，∠B=∠E=${angle}°`, geo_hl: `∠B=∠E=90°，斜边AC=DF=${a + 5}，直角边AB=DE=${a}`, geo_aas: `∠A=∠D=${angle}°，∠B=∠E=${angle + 10}°，AC=DF=${a}` };
  const values: Record<string, string> = { geo_sss: "SSS", geo_sas: "SAS", geo_asa: "ASA", geo_ssa: "这些条件不能直接保证全等", geo_hl: "HL", geo_aas: "AAS" };
  return make(`△ABC与△DEF中，${conditions[code]}。直接使用哪项判定？`, [C("answer", "判定依据", ["SSS", "SAS", "ASA", "AAS", "HL", "这些条件不能直接保证全等"])], [values[code]], "两边一角要检查是否夹角；HL只用于直角三角形。", [], { diagram });
});
for (const [code, name] of Object.entries({ geo_aa: "AA相似判定", geo_scale: "相似对应边比例", geo_perimeter: "相似周长比", geo_area: "相似面积比", geo_midpoint: "三角形中位线", geo_parallel: "平行截线比例", geo_altitude: "相似对应高", geo_indirect: "测高模型", geo_proof: "证明链排序", geo_similar_sss: "三边比例判相似", geo_similar_sas: "夹角与比例判相似", geo_area_ratio: "面积比反推边长比" })) register(code, name, (_, r) => {
  const p = integer(r, 2, 7), q = p + integer(r, 1, 6), n = integer(r, 2, 12), theta = integer(r, 25, 65);
  if (code === "geo_aa") return choice(`两三角形各有${theta}°、${theta + 10}°两个对应角相等，能否判断相似？`, "能，AA", ["能，AA", "不能，还要一条边相等", "能，SSS"], "两组对应角相等即可判定相似。");
  if (code === "geo_scale") return number(`△ABC∽△DEF，对应关系A↔D、B↔E、C↔F。AB=${p * n}，DE=${q * n}，BC=${p * 3}，求EF。`, q * 3, "先按对应顶点确定边，再保持同一顺序列比例。", "EF", "correspondence");
  if (code === "geo_perimeter") return number(`两个相似三角形的对应边比为${p}:${q}，第一个周长${p * n}，第二个周长多少？`, q * n, "相似图形周长比等于对应边长比。");
  if (code === "geo_area") return number(`两个相似三角形边长比为${p}:${q}，较小图形面积${p * p * n}，较大面积多少？`, q * q * n, "面积比是边长比的平方。");
  if (code === "geo_midpoint") return make(`在△ABC中，D、E分别为AB、AC中点，BC=${2 * n}。求DE长度，并判断DE与BC关系。`, [N("length", "DE长度"), C("relation", "位置关系", ["平行", "垂直", "不能确定"])], [n, "平行"], "中位线平行于第三边且长度是第三边一半。", [], { diagram: triangle });
  if (code === "geo_parallel") return number(`△ABC中，D在AB上、E在AC上，DE∥BC。AD:AB=${p}:${q}，AC=${q * n}，求AE。`, p * n, "由平行得到△ADE∽△ABC，对应边同比。", "AE");
  if (code === "geo_altitude") return number(`相似三角形对应边比${p}:${q}，较小三角形对应高${p * n}，较大对应高多少？`, q * n, "对应高之比等于对应边之比。");
  if (code === "geo_indirect") return number(`同一时刻，一根${p}米杆影长${q}米，树影长${q * n}米，树高多少？`, p * n, "太阳光线可看作平行，杆与树及影子组成相似三角形。", "树高（米）", "model");
  if (code === "geo_proof") return make(`△ABC中D、E分别在AB、AC上，DE∥BC，AD=${p}、AB=${q}。补全证明链：平行线 → 对应角相等 → ____ → AE/AC=____。`, [C("reason", "中间依据", ["△ADE∽△ABC（AA）", "△ADE≌△ABC（SSS）", "DE垂直BC"]), N("ratio", "AE/AC")], ["△ADE∽△ABC（AA）", frac(p, q)], "先用角关系建立相似，再用对应边比例，不要直接假设边相等。");
  if (code === "geo_similar_sss") return choice(`两三角形的边长分别为${3 * p}、${4 * p}、${5 * p}与${3 * q}、${4 * q}、${5 * q}。判相似的直接依据？`, "三组对应边成比例", ["三组对应边成比例", "一组角相等", "三组边分别相等"], "按从小到大匹配三边，核对三个比值相同。");
  if (code === "geo_similar_sas") return choice(`AB/DE=AC/DF=${p}/${q}，∠A=∠D=${theta}°。为什么可判△ABC∽△DEF？`, "两组对应边成比例且夹角相等", ["两组对应边成比例且夹角相等", "两组边成比例就够了", "任意对应角相等就够了"], "两边成比例时，必须是这两边的夹角相等。");
  return number(`两个相似图形面积比为${p * p}:${q * q}，求对应边长比的数值（前者/后者）。`, frac(p, q), "边长比取面积比的正平方根。");
});

for (const [code, name] of Object.entries({ py_hypotenuse: "勾股求斜边", py_leg: "勾股求直角边", py_identify: "识别斜边", py_converse: "勾股逆定理", py_acute: "锐角三角形分类", py_obtuse: "钝角三角形分类", py_distance: "两点距离", py_area: "直角三角形面积", py_diagonal: "矩形对角线", py_ladder: "梯子模型", py_reflect: "反射最短路径", py_fold: "展开最短路径", py_space: "长方体空间对角线", py_rhombus: "菱形对角线", py_isosceles: "等腰三角形辅助高", py_diagnose: "斜边误认辨析" })) register(code, name, (_, r) => {
  const n = integer(r, 1, 12), [a, b, c] = pick(r, [[3, 4, 5], [5, 12, 13], [8, 15, 17]]).map(x => x * n);
  if (code === "py_identify") return choice(`△ABC中∠B=90°，AB=${a}，BC=${b}，哪条边是斜边？`, "AC", ["AB", "BC", "AC"], "直角的对边是斜边，不由图上方向或边长标注的位置判断。");
  if (code === "py_hypotenuse") return make(`直角三角形两直角边为${a}、${b}，求斜边。`, [N("answer", "斜边")], [c], "斜边平方等于两直角边平方和。", [], { diagram: triangle });
  if (["py_leg", "py_ladder"].includes(code)) return number(code === "py_leg" ? `直角三角形斜边${c}，一条直角边${a}，另一条直角边多少？` : `长${c}米梯子斜靠竖直墙，底端离墙${a}米，顶端离地多少米？`, b, "先明确斜边，再用另一条直角边²=斜边²-已知直角边²。");
  if (["py_converse", "py_acute", "py_obtuse"].includes(code)) { const sides = code === "py_converse" ? [a, b, c] : code === "py_acute" ? [5 * n, 6 * n, 7 * n] : [2 * n, 3 * n, 4 * n]; return choice(`三角形三边为${sides.join("、")}，按角分类是什么三角形？`, code === "py_converse" ? "直角三角形" : code === "py_acute" ? "锐角三角形" : "钝角三角形", ["锐角三角形", "直角三角形", "钝角三角形"], "取最长边c，与a²+b²比较：相等为直角，大于为钝角，小于为锐角。"); }
  if (code === "py_distance") { const x = signed(r), y = signed(r); return number(`求点(${x},${y})与(${x + a},${y - b})之间的距离。`, c, "横纵坐标差是两条直角边。"); }
  if (code === "py_area") return number(`直角三角形两直角边${a}、${b}，面积多少？`, a * b / 2, "面积=两直角边乘积的一半。");
  if (code === "py_diagonal") return number(`矩形长${b}、宽${a}，对角线长多少？`, c, "矩形对角线与邻边组成直角三角形。");
  if (code === "py_reflect") { const h1 = integer(r, 1, a - 1), h2 = a - h1; return number(`A、B在水平直线同侧，离直线距离分别${h1}、${h2}，垂足间距${b}。从A到直线上某点P再到B，最短路程多少？`, c, "把其中一点关于直线反射，折线路程化为直线距离，竖直距离为两高度之和。"); }
  if (code === "py_fold") return number(`长方体长${b}、宽${a - n}、高${n}。沿“宽面与顶面”这两个相邻面的指定展开图，从左下角到右上角，展开矩形两边为长与宽+高。该展开路径最短长多少？`, c, "按指定的两个面展开，先求矩形两边，再用勾股；这里仅比较指定展开图中的路线。");
  if (code === "py_space") return number(`长方体长${n}、宽${2 * n}、高${2 * n}，空间对角线多少？`, 3 * n, "空间对角线²=长²+宽²+高²。");
  if (code === "py_rhombus") return number(`菱形两条对角线长${2 * a}、${2 * b}，边长多少？`, c, "对角线互相垂直平分，取各一半组成直角三角形。");
  if (code === "py_isosceles") return number(`等腰三角形腰长${c}、底长${2 * a}，底边上的高多少？`, b, "作底边高，同时平分底边，再用勾股。");
  return choice(`直角三角形斜边${c}、直角边${a}，有人用sqrt(${c}²+${a}²)求另一边。错在哪里？`, "求直角边应作平方差", ["求直角边应作平方差", "任何两边平方都应该相加", "应把斜边直接减直角边"], "勾股等式先写成斜边²=直角边²+直角边²，再移项。");
});

for (const [code, name] of Object.entries({ circle_central: "圆心角与圆周角", circle_inscribed: "同弧圆周角", circle_diameter: "直径所对直角", circle_chord: "垂径定理求弦", circle_distance: "弦心距", circle_equal_chord: "等弦等距", circle_tangent: "切线与半径", circle_tangent_length: "切线长", circle_position: "点与圆位置", circle_arc: "弧长", circle_sector: "扇形面积", circle_cyclic: "圆内接四边形", circle_proof: "切线证明链", circle_circumradius: "直角三角形外接圆", circle_two_tangents: "两切线夹角", circle_similarity: "相交弦综合（拓展）" })) register(code, name, (_, r) => {
  const n = integer(r, 1, 12), angle = integer(r, 20, 80), radius = 5 * n;
  let result;
  if (code === "circle_central") result = number(`同一条弧所对圆心角为${2 * angle}°，这条弧所对圆周角多少度？`, angle, "圆周角等于同弧所对圆心角的一半。");
  else if (code === "circle_inscribed") result = number(`点C、D在弦AB同侧的圆周上，∠ACB=${angle}°，求∠ADB。`, angle, "同弧所对圆周角相等；这里已限定在弦同侧。");
  else if (code === "circle_diameter") result = number(`AB为直径，AB=${2 * radius}，C是圆上异于A、B的点，∠ACB多少度？`, 90, "直径所对圆周角是直角。");
  else if (code === "circle_chord") result = number(`圆半径${radius}，圆心到弦的距离${3 * n}，弦长多少？`, 8 * n, "圆心垂线平分弦；先求半弦，再乘2。");
  else if (code === "circle_distance") result = number(`圆半径${radius}，弦长${8 * n}，圆心到弦距离多少？`, 3 * n, "取半弦，与半径组成直角三角形。");
  else if (code === "circle_equal_chord") result = number(`同圆中两弦长都为${8 * n}，第一条弦距圆心${3 * n}，另一条距圆心多少？`, 3 * n, "同圆中等弦到圆心的距离相等。");
  else if (code === "circle_tangent") result = choice(`半径OA=${radius}，直线l在A点与圆相切，OA与l的关系？`, "垂直", ["垂直", "平行", "不确定"], "切线垂直于过切点的半径。");
  else if (code === "circle_tangent_length") result = number(`P到圆心O距离${13 * n}，半径${radius}，PA是切线，求PA。`, 12 * n, "连接切点半径，△OAP在A处直角，PA²=OP²-OA²。");
  else if (code === "circle_position") { const delta = pick(r, [-1, 0, 1]); result = choice(`圆半径${radius}，点P到圆心距离${radius + delta}，P位于？`, delta < 0 ? "圆内" : delta === 0 ? "圆上" : "圆外", ["圆内", "圆上", "圆外"], "把点到圆心距离与半径比较。"); }
  else if (code === "circle_arc") result = number(`半径${radius}，圆心角${angle}°，求弧长中的π系数（答案为系数×π）。`, frac(radius * angle, 180), "弧长=(角度/360)×2πr。", "π的系数");
  else if (code === "circle_sector") result = number(`半径${radius}，圆心角${angle}°，求扇形面积中的π系数。`, frac(radius * radius * angle, 360), "扇形面积=(角度/360)×πr²。", "π的系数");
  else if (code === "circle_cyclic") result = number(`圆内接四边形ABCD中∠A=${angle + 30}°，求∠C。`, 150 - angle, "圆内接四边形对角互补。");
  else if (code === "circle_proof") result = make(`A在半径为${radius}的圆O上，要证明经过A的直线l是切线。补全依据与目标。`, [C("condition", "A点位置", ["A在圆上", "A在圆内", "A在圆外"]), C("target", "只需再证明", ["OA⊥l", "OA∥l", "l经过O"])], ["A在圆上", "OA⊥l"], "证明经过半径外端点且垂直于半径的直线是切线。");
  else if (code === "circle_circumradius") result = number(`直角三角形斜边长${2 * radius}，外接圆半径多少？`, radius, "直角三角形外接圆的直径是斜边。");
  else if (code === "circle_two_tangents") result = number(`PA、PB为圆O两条切线，∠AOB=${angle + 40}°（小于180°），求∠APB。`, 140 - angle, "两个切点角都是90°，四边形内角和为360°。");
  else { const a = integer(r, 2, 10), b = integer(r, 2, 10); result = number(`圆内两弦AB、CD交于P，PA=${a}、PB=${b * n}、PC=${n}，求PD。（相交弦定理拓展）`, a * b, "由相似可得PA×PB=PC×PD，注意这里点P在圆内。"); }
  return { ...result, diagram: circle };
});

for (const [code, name] of Object.entries({ stat_coin: "硬币等可能事件", stat_dice: "骰子单次概率", stat_balls: "单次摸球", stat_complement: "对立事件", stat_replace: "有放回抽样", stat_no_replace: "无放回抽样", stat_tree: "树状图样本总数", stat_dice_sum: "两骰点数和", stat_mean: "平均数", stat_median: "中位数", stat_mode: "众数", stat_weighted: "加权平均", stat_range: "极差", stat_variance: "总体方差", stat_sample: "样本推总体", stat_bias: "抽样偏差", stat_frequency: "频率与概率", stat_fair: "游戏公平性", stat_reverse: "概率反推数量", stat_conditional: "已知条件后的概率（拓展）" })) register(code, name, (_, r) => {
  const red = integer(r, 2, 12), blue = integer(r, 2, 12), total = red + blue;
  if (code === "stat_coin") { const n = integer(r, 2, 6); return number(`独立抛${n}枚均匀硬币，全部为${pick(r, ["正面", "反面"])}的概率是多少？`, frac(1, 2 ** n), "每枚有两种等可能结果，总样本数为2的枚数次方。"); }
  if (code === "stat_dice") { const k = integer(r, 1, 6), greater = pick(r, [true, false]); return number(`掷一个均匀六面骰子，点数${greater ? "至少" : "至多"}为${k}的概率是多少？`, frac(greater ? 7 - k : k, 6), "先枚举1到6中的有利结果，再除以总结果数6。"); }
  if (code === "stat_balls" || code === "stat_complement") return number(`袋中有${red}个红球、${blue}个蓝球，除颜色外相同。任摸一个，${code === "stat_balls" ? "摸到红球" : "没有摸到红球"}概率是多少？`, frac(code === "stat_balls" ? red : blue, total), "概率=有利结果数/全部等可能结果数；对立事件概率和为1。");
  if (code === "stat_replace" || code === "stat_no_replace") return number(`袋中${red}红球、${blue}蓝球，依次摸两个，${code === "stat_replace" ? "每次放回并混匀" : "第一次不放回"}，两次都是红球的概率？`, code === "stat_replace" ? frac(red * red, total * total) : frac(red * (red - 1), total * (total - 1)), "按抽取顺序相乘；不放回时第二次的红球数和总球数都减1。");
  if (code === "stat_tree") return number(`从${red}种上衣选一件、${blue}种裤子选一件，树状图共有多少种搭配？`, red * blue, "分步选择使用乘法原理，不能直接相加。", "种数", "enumeration");
  if (code === "stat_dice_sum") { const sum = integer(r, 2, 12); return number(`同时掷两个可区分的均匀六面骰子，点数和为${sum}的概率？`, frac(6 - Math.abs(7 - sum), 36), "用有序对枚举；(1,2)与(2,1)是不同结果。", "概率", "enumeration"); }
  if (code === "stat_mean") return number(`数据${[red, blue, total, red + 2, blue + 3].join("、")}的平均数是多少？`, frac(3 * total + 5, 5), "总和除以数据个数，不要把出现次数忽略。");
  if (code === "stat_median") { const start = signed(r, 15), gap = integer(r, 1, 7), even = pick(r, [true, false]), list = [start, start + gap, start + 2 * gap, start + 3 * gap, ...(even ? [] : [start + 4 * gap])]; const mixed = shuffle(list, r); return number(`数据${mixed.join("、")}的中位数是多少？`, even ? frac(2 * start + 3 * gap, 2) : start + 2 * gap, "先排序；偶数个取中间两个数的平均，奇数个取正中间。"); }
  if (code === "stat_mode") return number(`数据${red}、${red}、${red}、${red + 1}、${red + blue}的众数是多少？`, red, "众数是出现次数最多的值，不一定是平均数。");
  if (code === "stat_weighted") { const a = integer(r, 50, 100), b = integer(r, 50, 100), w = pick(r, [20, 30, 40, 60, 70]); return number(`平时${a}分占${w}%，考试${b}分占${100 - w}%，综合分多少？`, frac(a * w + b * (100 - w), 100), "各成绩乘对应权重后相加。"); }
  if (code === "stat_range") return number(`数据${red}、${red + blue}、${red + 2 * blue}、${red - 1}的极差是多少？`, 2 * blue + 1, "极差=最大值-最小值。");
  if (code === "stat_variance") return number(`总体数据${red - blue}、${red}、${red + blue}的方差是多少？（平方离差总和除以3）`, frac(2 * blue * blue, 3), "先求平均，再把每个离差平方相加；本题使用总体方差。");
  if (code === "stat_sample") { const n = integer(r, 10, 40); return number(`随机抽查100件产品，有${n}件合格。用样本频率估计${total * 100}件产品中的合格件数。`, n * total, "这是估计值：样本比例乘总体数量，不是对每件产品的保证。"); }
  if (code === "stat_bias") return choice(`要调查全年级${total * 20}人的体育锻炼情况，只调查篮球队${red}人是否合适？`, "不合适，样本有选择偏差", ["合适，人越爱运动越有代表性", "不合适，样本有选择偏差", "只要人数大于10就合适"], "样本应覆盖目标总体，避免只选择某一特殊群体。");
  if (code === "stat_frequency") return pair(`某试验共做${total * 10}次，事件A发生${red * 10}次。填频率；再判断“下次一定发生A”的说法，正确填1、错误填0。`, frac(red, total), 0, "频率是本次统计比例，不决定下一次随机结果。", ["频率", "判断（1或0）"]);
  if (code === "stat_fair") return choice(`一个均匀${total}面转盘，甲占${red}格、乙占${blue}格，每格等可能且双方获胜奖励相同，是否公平？`, red === blue ? "公平" : "不公平", ["公平", "不公平"], "奖励相同时双方获胜概率应相等。");
  if (code === "stat_reverse") return number(`袋中${red}个红球和一些蓝球，摸红球概率为${frac(red, total)}，蓝球有多少个？`, blue, "用红球数/总球数=已知概率，反求总数再减红球数。");
  return number(`袋中原有${red}红球、${blue}蓝球，已知第一次摸出红球且不放回，第二次摸红球的概率？`, frac(red - 1, total - 1), "条件已确定第一次的颜色，更新剩余球数后再计算。");
});

for (const [code, name] of Object.entries({ trig_sin: "正弦定义", trig_cos: "余弦定义", trig_tan: "正切定义", trig_special: "特殊角", trig_sign: "象限符号", trig_radian: "角度与弧度", trig_identity: "平方关系", trig_supplement: "补角诱导", trig_negative: "负角诱导", trig_period: "最小正周期", trig_amplitude: "振幅与值域", trig_shift: "平移相位", trig_equation: "指定范围三角方程", trig_double: "二倍角", trig_cosine_law: "余弦定理", trig_sine_law: "正弦定理" })) register(code, name, (_, r) => {
  const n = integer(r, 1, 16), p = integer(r, 1, 7), q = integer(r, 1, 6);
  if (["trig_sin", "trig_cos", "trig_tan"].includes(code)) return number(`直角三角形相对锐角θ的对边为${3 * n}、邻边${4 * n}、斜边${5 * n}，求${code.slice(5)}θ。`, code === "trig_sin" ? "3/5" : code === "trig_cos" ? "4/5" : "3/4", "sin=对边/斜边，cos=邻边/斜边，tan=对边/邻边。");
  if (code === "trig_special") { const a = pick(r, [30, 45, 60]), fn = pick(r, ["sin", "cos", "tan"]), table: Record<string, Record<number, string>> = { sin: { 30: "1/2", 45: "sqrt(2)/2", 60: "sqrt(3)/2" }, cos: { 30: "sqrt(3)/2", 45: "sqrt(2)/2", 60: "1/2" }, tan: { 30: "sqrt(3)/3", 45: "1", 60: "sqrt(3)" } }; return number(`计算 ${n}×${fn}(${a}°) 的精确值。`, `${n}*(${table[fn][a]})`, "可由等腰直角三角形和等边三角形的一半求特殊角值。"); }
  if (code === "trig_sign") { const quadrant = integer(r, 1, 4), fn = pick(r, ["sin", "cos", "tan"]), theta = (quadrant - 1) * 90 + integer(r, 1, 89), positive = fn === "sin" ? quadrant <= 2 : fn === "cos" ? [1, 4].includes(quadrant) : [1, 3].includes(quadrant); return choice(`θ=${theta}°，${fn}θ是正、负还是0？`, positive ? "正" : "负", ["正", "负", "0"], "在单位圆中sin对应y、cos对应x，tan为y/x。"); }
  if (code === "trig_radian") return number(`将${15 * n}°换为弧度，填π的系数。`, frac(n, 12), "180°=π弧度。", "π的系数");
  if (code === "trig_identity") return number(`锐角θ满足sinθ=${frac(p, p + q)}，求cos²θ。`, frac((p + q) ** 2 - p * p, (p + q) ** 2), "sin²θ+cos²θ=1。");
  if (code === "trig_supplement") return number(`已知sinθ=${frac(p, p + q)}，求sin(180°-θ)。`, frac(p, p + q), "补角正弦相等。");
  if (code === "trig_negative") return number(`已知sinθ=${frac(p, p + q)}，求sin(-θ)。`, frac(-p, p + q), "正弦是奇函数，负角正弦要变号。", "结果", "sign");
  if (code === "trig_period") return number(`y=${p}sin(${q}x+${frac(n, 6)}π)，x以弧度计。求最小正周期的π系数。`, frac(2, q), "周期=2π/|ω|，振幅和相位不改变周期。", "π的系数");
  if (code === "trig_amplitude") return pair(`y=${p}sin(${q}x)+${n}，求最小值与最大值。`, n - p, n + p, "sin的范围是[-1,1]，先乘振幅再加平移量。", ["最小值", "最大值"]);
  if (code === "trig_shift") return number(`y=sin(${q}x)，x以弧度计，向左平移${p}π/${q}，新函数sin(${q}x+φ)中φ的π系数是多少？`, p, "向左平移用x+距离替换x，括号内要整体乘ω。", "π的系数");
  if (code === "trig_equation") { const negative = pick(r, [true, false]), fn = pick(r, ["sin", "cos", "tan"]), values = fn === "sin" ? negative ? "210,330" : "30,150" : fn === "cos" ? negative ? "120,240" : "60,300" : negative ? "135,315" : "45,225"; return make(`在0°≤θ<360°中解 ${p}${fn}θ=${negative ? "-" : ""}${fn === "tan" ? p : frac(p, 2)}，填全部角度数值。`, [S("answer", "全部角度（度，逗号分隔）")], [values], "先求特殊角，再结合三角函数的符号与给定范围，找齐所有象限中的解。"); }
  if (code === "trig_double") return number(`锐角θ满足sinθ=3/5、cosθ=4/5，求${n}sin(2θ)。`, frac(n * 24, 25), "sin(2θ)=2sinθcosθ。");
  if (code === "trig_cosine_law") return number(`三角形两边长${p}与${q}，夹角60°，求第三边的平方。`, p * p + q * q - p * q, "c²=a²+b²-2abcosC，cos60°=1/2。", "第三边平方");
  return number(`三角形中a=${p}，A=30°，B=90°，求边b。`, 2 * p, "a/sinA=b/sinB；注意字母对应对边。");
});

for (const [code, name] of Object.entries({ vec_coordinates: "有向线段坐标", vec_sum: "向量相加", vec_difference: "向量相减", vec_scale: "数乘向量", vec_midpoint: "中点坐标", vec_linear: "线性组合", vec_dot: "数量积", vec_length: "向量模长", vec_angle: "向量夹角余弦", vec_parallel: "平行条件", vec_perpendicular: "垂直条件", vec_projection: "有向投影", vec_area: "向量求面积", vec_division: "定比分点", vec_parameter: "向量参数", vec_diagnose: "模长与数量积辨析" })) register(code, name, (_, r) => {
  const a = signed(r), b = signed(r), c = signed(r), d = signed(r), k = integer(r, 2, 6);
  if (code === "vec_coordinates") return pair(`A(${a},${b})，B(${c},${d})，求向量AB坐标。`, c - a, d - b, "终点坐标减起点坐标。");
  if (code === "vec_sum") return pair(`向量u=(${a},${b})、v=(${c},${d})，求u+v。`, a + c, b + d, "对应坐标分别相加。");
  if (code === "vec_difference") return pair(`向量u=(${a},${b})、v=(${c},${d})，求u-v。`, a - c, b - d, "减向量相当于加其相反向量。");
  if (code === "vec_scale") return pair(`u=(${a},${b})，求${-k}u。`, -k * a, -k * b, "每个坐标都要乘同一个系数，负系数同时反向。");
  if (code === "vec_midpoint") return pair(`A(${a},${b})，B(${c},${d})，求AB中点。`, frac(a + c, 2), frac(b + d, 2), "两坐标分别取平均。");
  if (code === "vec_linear") return pair(`u=(${a},${b})、v=(${c},${d})，求${k}u-2v。`, k * a - 2 * c, k * b - 2 * d, "先数乘再按坐标相减。");
  if (code === "vec_dot") return number(`u=(${a},${b})、v=(${c},${d})，求u·v。`, a * c + b * d, "数量积=x坐标乘积+y坐标乘积，结果是数。");
  if (code === "vec_length") return number(`u=(${a},${b})，求|u|。`, `sqrt(${a * a + b * b})`, "模长是坐标平方和的非负平方根。");
  if (code === "vec_angle") { if (pick(r, [false, false, true])) return choice(`u=(0,0)，v=(${k},${b})，能否定义两向量的夹角？`, "不能，其中含零向量", ["不能，其中含零向量", "能，夹角90°", "能，夹角0°"], "夹角公式要求两向量都非零，否则分母为0。"); return number(`u=(${3 * k},${4 * k})，v=(${5 * k},0)，求夹角余弦。`, "3/5", "cosθ=(u·v)/(|u||v|)，分母不能漏掉模长。"); }
  if (code === "vec_parallel") { if (pick(r, [false, true])) return choice(`u=(0,${b})，v=(0,${k})，两向量是否平行？`, "平行", ["平行", "不平行"], "竖直非零向量也平行，不能直接用第一个坐标相除。"); return number(`u=(${a},${b})，v=(${a * k},t)，使u∥v，求t。`, b * k, "二维平行条件是坐标行列式为0。"); }
  if (code === "vec_perpendicular") return number(`u=(${a},${b})，v=(t,${k})，若u⊥v，求t。`, frac(-b * k, a), "垂直时数量积为0，a×t+b×k=0。");
  if (code === "vec_projection") return number(`u=(${a},${b})在正x轴单位向量e=(1,0)上的有向投影是多少？`, a, "有向投影=u·e，可以为负数。");
  if (code === "vec_area") return number(`O为原点，A(${a},${b})、B(${c},${d})，△OAB面积多少？（共线时允许面积为0）`, frac(Math.abs(a * d - b * c), 2), "面积是两向量行列式绝对值的一半。");
  if (code === "vec_division") return pair(`A(${a},${b})，B(${c},${d})，P内分AB且AP:PB=1:${k}，求P。`, frac(k * a + c, k + 1), frac(k * b + d, k + 1), "P更靠近A，坐标为(kA+B)/(k+1)。");
  if (code === "vec_parameter") return pair(`u=(1,0)、v=(0,1)，若αu+βv=(${a},${b})，求α、β。`, a, b, "对照两个基向量对应的坐标。", ["α", "β"]);
  return choice(`u=(${a},0)，v=(0,${b})。命题 |u+v|=|u|+|v| 是否成立？`, "不成立，这里两向量非零且垂直", ["成立，模长可以直接相加", "不成立，这里两向量非零且垂直"], "模长和等号要求非零向量同向；这里应使用勾股关系。");
});

for (const [code, name] of Object.entries({ seq_arithmetic: "等差通项", seq_difference: "由两项求公差", seq_arithmetic_sum: "等差前n项和", seq_geometric: "等比通项", seq_ratio: "相邻项求公比", seq_geometric_sum: "等比求和", seq_two_terms: "两项反推首项", seq_middle: "等差中项", seq_negative: "负公比奇偶", seq_constant: "公比1特例", seq_recurrence: "累加递推", seq_telescope: "裂项求和", seq_alternating: "交错符号求和", seq_growth: "增长模型", seq_sum_term: "由和求通项", seq_affine: "仿射递推", seq_diagnose: "递推下标辨析" })) register(code, name, (_, r) => {
  const a = signed(r, 12), d = signed(r, 5), n = integer(r, 3, 8), q = pick(r, [-3, -2, 2, 3]);
  if (code === "seq_arithmetic") return number(`等差数列a₁=${a}，公差d=${d}，求a${n}。`, a + (n - 1) * d, "第n项从首项起一共增加n-1次公差。");
  if (code === "seq_difference") return number(`等差数列a₂=${a + d}，a${n + 2}=${a + (n + 1) * d}，求公差。`, d, "项值之差除以下标之差。");
  if (code === "seq_arithmetic_sum") return number(`等差数列a₁=${a}，d=${d}，求前${n}项和。`, n * (2 * a + (n - 1) * d) / 2, "Sₙ=n(a₁+aₙ)/2。");
  if (code === "seq_geometric" || code === "seq_negative") return number(`等比数列a₁=${a}，公比q=${code === "seq_negative" ? -Math.abs(q) : q}，求a${n}。`, a * (code === "seq_negative" ? -Math.abs(q) : q) ** (n - 1), "aₙ=a₁q^(n-1)，负公比要检查指数奇偶。");
  if (code === "seq_ratio") return number(`等比数列a${n}=${a * q ** (n - 1)}，a${n + 1}=${a * q ** n}，求公比。`, q, "公比等于后一项除以前一项；此处前项非0。");
  if (code === "seq_geometric_sum") return number(`等比数列a₁=${a}，q=${q}，求前${n}项和。`, a * (q ** n - 1) / (q - 1), "q≠1时Sₙ=a₁(qⁿ-1)/(q-1)，留意负公比。");
  if (code === "seq_two_terms") return pair(`等差数列a₃=${a + 2 * d}，a${n + 3}=${a + (n + 2) * d}，求a₁与d。`, a, d, "先用差值求公差，再回推到第1项。", ["a₁", "d"]);
  if (code === "seq_middle") return number(`三个数${a}、x、${a + 2 * d}依次成等差数列，求x。`, a + d, "等差中项是两端平均。");
  if (code === "seq_constant") return number(`等比数列a₁=${a}，q=1，前${n}项和多少？`, a * n, "q=1时每项相同，不能使用分母为q-1的公式。");
  if (code === "seq_recurrence") return number(`a₁=${a}，aₙ₊₁=aₙ+${d}（n≥1），求a${n}。`, a + (n - 1) * d, "从第1项走到第n项需要n-1步。");
  if (code === "seq_telescope") return number(`求 1/(1×2)+1/(2×3)+…+1/(${n}×${n + 1})。`, frac(n, n + 1), "1/[k(k+1)]=1/k-1/(k+1)，相邻项消去。");
  if (code === "seq_alternating") return number(`求${a}、${-a}、${a}、${-a}…的前${n}项和。`, n % 2 ? a : 0, "每两项抵消，奇数项剩首项。");
  if (code === "seq_growth") { const start = integer(r, 2, 9) * 100, years = integer(r, 2, 4); return number(`数量初始${start}，每年变为原来的2倍，经过${years}年是多少？`, start * 2 ** years, "经过n年增长n次；初始值可看作第0时刻。"); }
  if (code === "seq_sum_term") { const index = integer(r, 1, 8); return number(`已知Sₙ=${d}n²+${a}n，求a${index}。`, d * (2 * index - 1) + a, "n≥2时aₙ=Sₙ-Sₙ₋₁；n=1应单独检查S₁。"); }
  if (code === "seq_affine") { const steps = integer(r, 3, 6); return number(`a₁=${a}，aₙ₊₁=2aₙ+${fmt(d)}，求a${steps}。`, (a + d) * 2 ** (steps - 1) - d, "令bₙ=aₙ+d，则bₙ₊₁=2bₙ，转化为等比数列。"); }
  return choice(`a₁=${a}，公差${d}，有人写a${n}=${a}+${n}×${fmt(d)}。错误在哪里？`, "公差应乘n-1", ["公差应乘n-1", "公差应乘n+1", "公差应取绝对值"], "首项已经是第1项，到第n项只递推n-1次。");
});

for (const [code, name] of Object.entries({ an_slope: "两点斜率", an_line: "点斜式", an_point_line: "点到直线距离", an_circle_center: "圆心与半径", an_circle_fit: "圆方程待定系数", an_line_circle: "直线与圆位置", an_ellipse_focus: "椭圆焦距", an_ellipse_eccentricity: "椭圆离心率", an_ellipse_point: "椭圆顶点", an_hyperbola_focus: "双曲线焦距", an_asymptote: "双曲线渐近线", an_parabola: "抛物线焦点", an_locus: "等距轨迹", an_chord: "圆的弦长", an_tangent: "圆切线", an_diagnose: "斜率不存在" })) register(code, name, (_, r) => {
  const x = signed(r, 8), y = signed(r, 8), k = integer(r, -5, 5), n = integer(r, 1, 12);
  if (code === "an_slope") return number(`A(${x},${y})，B(${x + n},${y + k * n})，求直线AB斜率。`, k, "斜率=(y₂-y₁)/(x₂-x₁)，先检查横坐标之差是否为0。");
  if (code === "an_line") return number(`直线斜率${k}，经过(${x},${y})，写成y=${k}x+b，求b。`, y - k * x, "将已知点代入直线方程。");
  if (code === "an_point_line") return number(`点P(${x},${y})到直线3X+4Y+${fmt(5 * n - 3 * x - 4 * y)}=0的距离多少？（X、Y为坐标变量）`, n, "距离=|Ax₀+By₀+C|/sqrt(A²+B²)。");
  if (code === "an_circle_center") return make(`圆 (X-${fmt(x)})²+(Y-${fmt(y)})²=${n * n}，求圆心和半径。`, [N("x", "圆心x"), N("y", "圆心y"), N("radius", "半径")], [x, y, n], "标准式中的圆心坐标要注意括号内的符号。");
  if (code === "an_circle_fit") return pair(`圆心(${x},${y})，经过点(${x + 3 * n},${y + 4 * n})，求半径r和标准方程右侧r²。`, 5 * n, 25 * n * n, "圆心到已知点的距离就是半径。", ["r", "r²"]);
  if (code === "an_line_circle") { const delta = pick(r, [-1, 0, 1]), h = n + delta; return choice(`圆X²+Y²=${n * n}与直线Y=${h}，交点有几个？`, delta < 0 ? "2" : delta === 0 ? "1" : "0", ["0", "1", "2"], "圆心到直线距离与半径比较，分别为相交、相切、相离。"); }
  if (code === "an_ellipse_focus") return number(`椭圆X²/${25 * n * n}+Y²/${9 * n * n}=1，焦距2c是多少？`, 8 * n, "椭圆c²=a²-b²，焦距是2c，不是c。");
  if (code === "an_ellipse_eccentricity") return number(`椭圆X²/${25 * n * n}+Y²/${9 * n * n}=1，离心率e是多少？`, "4/5", "e=c/a，椭圆0<e<1。");
  if (code === "an_ellipse_point") return pair(`椭圆X²/${25 * n * n}+Y²/${9 * n * n}=1，求长半轴与短半轴。`, 5 * n, 3 * n, "分母是半轴长度的平方，不是半轴本身。", ["长半轴a", "短半轴b"]);
  if (code === "an_hyperbola_focus") return number(`双曲线X²/${9 * n * n}-Y²/${16 * n * n}=1，焦距2c是多少？`, 10 * n, "双曲线c²=a²+b²，与椭圆不同。");
  if (code === "an_asymptote") return make(`双曲线X²/${9 * n * n}-Y²/${16 * n * n}=1，两条渐近线Y=mX，填全部斜率m。`, [S("answer", "全部斜率")], ["-4/3,4/3"], "沿X轴开口时渐近线斜率为±b/a。");
  if (code === "an_parabola") { const horizontal = pick(r, [true, false]), sign = pick(r, [-1, 1]); return pair(`抛物线${horizontal ? "Y" : "X"}²=${4 * n * sign}${horizontal ? "X" : "Y"}，求焦点坐标。`, horizontal ? sign * n : 0, horizontal ? 0 : sign * n, "Y²=4aX的焦点是(a,0)，X²=4aY的焦点是(0,a)，a的符号决定开口方向。"); }
  if (code === "an_locus") return number(`点P到A(${-n},${y})与B(${n},${y})距离相等，其轨迹是一条竖直线X=c，求c。`, 0, "到两定点距离相等的点在两点连线的垂直平分线上。");
  if (code === "an_chord") return number(`圆X²+Y²=${25 * n * n}，直线Y=${3 * n}截得的弦长多少？`, 8 * n, "代入直线得到横坐标±4n，弦长是两个交点距离。");
  if (code === "an_tangent") return number(`圆X²+Y²=${n * n}在点(${n},0)处的切线X=c，求c。`, n, "切线垂直于半径，水平半径对应竖直切线。");
  return choice(`A(${x},${y})，B(${x},${y + n})，直线AB斜率是多少？`, "不存在", ["不存在", "0", "1"], "竖直线横坐标差为0，不能作除法。");
});

export function shuffle<T>(values: T[], random: () => number): T[] { const result = [...values]; for (let i = result.length - 1; i > 0; i--) { const j = integer(random, 0, i); [result[i], result[j]] = [result[j], result[i]]; } return result; }
export const curriculumQuestionKey = (p: Pick<CurriculumProblem, "prompt">) => p.prompt;
export const curriculumPublicProblem = ({ solution: _solution, steps: _steps, skill: _skill, ...p }: CurriculumProblem, hint = true) => ({ ...p, hint: hint ? p.hint : "" });
export function generateCurriculumProblem(skill: string, stage: number, random = Math.random): CurriculumProblem {
  if (!builders[skill]) throw new Error(`缺少题型：${skill}`);
  const problem = builders[skill](stage, random);
  return { ...problem, skill, id: `${skill}-${Math.floor(random() * 1e12).toString(36)}` };
}
export function generateCurriculumRound(topicCode: string, stage: number, weakness: Record<string, number> = {}, avoid = new Set<string>(), random = Math.random) {
  const topic = curriculumTopic(topicCode), config = topic.stages[stage - 1]; if (!config) throw new Error("不存在的关卡");
  const questions: CurriculumProblem[] = [], used = new Set<string>();
  const append = (skill: string) => {
    let fallback: CurriculumProblem | null = null;
    for (let i = 0; i < 300; i++) { const p = generateCurriculumProblem(skill, stage, random), key = curriculumQuestionKey(p); if (used.has(key)) continue; fallback = p; if (!avoid.has(key)) break; }
    if (!fallback) return false; used.add(curriculumQuestionKey(fallback)); questions.push(fallback); return true;
  };
  for (const skill of config.skills) if (!append(skill)) throw new Error("题库生成失败");
  const weights = config.skills.map(s => 1 + Math.min(8, weakness[s] ?? 0));
  for (let attempts = 0; questions.length < topic.total && attempts < topic.total * 100; attempts++) {
    let x = random() * weights.reduce((a, b) => a + b, 0), index = 0; for (; index < weights.length - 1 && x >= weights[index]; index++) x -= weights[index]; append(config.skills[index]);
  }
  if (questions.length !== topic.total) throw new Error("本关变式不足，请重试");
  return shuffle(questions, random);
}
function simplified(text: string) {
  const input = text.toLowerCase().replace(/√\s*(\d+)/g, "sqrt($1)").replaceAll("√", "sqrt").replace(/\s/g, "");
  const roots = [...input.matchAll(/sqrt\(([^)]*)\)/g)];
  if (roots.length > 1 || roots.some(m => !/^\d+$/.test(m[1]))) return false;
  for (const match of roots) {
    const n = Number(match[1]);
    if (n <= 1) return false;
    for (let d = 2; d * d <= n; d++) if (n % (d * d) === 0) return false;
  }
  // 最终结果只接受有理数、单个最简根式或二者之和；拒绝未展开平方、
  // 同类根式未合并、根式分母及乘法尚未展开的原始表达式。
  if (roots.length && !parseRealRoot(input).rad) return false;
  const atom = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)", scalar = `${atom}(?:/${atom})?`;
  const radical = `(?:${scalar}\\*?R(?:/${atom})?|R(?:\\*${scalar})?(?:/${atom})?)`;
  const expression = `[+-]?(?:${scalar}[+-]${radical}|${radical}(?:[+-]${scalar})?|${scalar})`;
  return new RegExp(`^(?:${expression}|\\(${expression}\\)(?:/${atom})?)$`).test(input.replace(/sqrt\(\d+\)/g, "R"));
}

export function curriculumAnswerStatus(p: CurriculumProblem, values: CurriculumValues) {
  const errors: string[] = [], fields: { id: string; correct: boolean; message: string }[] = [];
  for (const field of p.fields) {
    const value = values[field.id]?.trim() ?? "", expected = p.solution[field.id]; let correct = false, formatError = false;
    try {
      if (!value || value.length > 400) throw new Error("请填写完整答案");
      correct = field.kind === "choice" ? value === expected : field.kind === "set" ? rootSetsEqual(parseRootSet(value), parseRootSet(expected)) : rootEqual(parseRealRoot(value), parseRealRoot(expected)) && (!field.canonical || simplified(value));
    } catch { formatError = true; }
    if (!correct) errors.push(formatError ? "format" : field.error);
    fields.push({ id: field.id, correct, message: correct ? "正确" : formatError ? "请检查数字、分数或根式格式" : field.canonical ? "请核对计算，并化成最简根式、将分母有理化" : `请核对${field.label}：${CURRICULUM_ERRORS[field.error] ?? "计算"}` });
  }
  return { correct: fields.every(f => f.correct), errors: [...new Set(errors)], fields };
}

// Derive worked intermediate equations from the saved problem, including older
// rounds. Use exact algebra and check the result against the stored solution.
export function curriculumSolutionSteps(p: CurriculumProblem): string[] {
  const result=p.fields.map(f=>`${f.label}：${p.solution[f.id]}`).join("；");
  const fallback=[...new Set([p.hint,...p.steps])];
  try {
    if (["ineq_positive","ineq_negative","ineq_divide","ineq_strict","ineq_brackets","ineq_both","ineq_fraction","ineq_axis"].includes(p.skill)) {
      const m=p.prompt.match(/^(.+?)\s*([<>≤≥])\s*([^，。]+)/);
      if(m){
        const delta=algebraAdd(parseAlgebra(m[1]),parseAlgebra(m[3]),-1), a=delta.get("1,0,1");
        if(a&&[...delta.keys()].every(k=>k==="1,0,1"||k==="0,0,1")){
          const coef=new Map([["0,0,1",a]]),rhs=algebraMultiply(new Map([...delta].filter(([k])=>k==="0,0,1")),parseAlgebra("-1"));
          const root=formatAlgebra(divideAlgebra(rhs,coef)),negative=a[0]<0n,op=negative?flip(m[2]):m[2];
          if(rootEqual(parseRealRoot(root),parseRealRoot(p.solution.bound))&&op===p.solution.direction)return [
            `先去括号并把含x的项移到左边、常数移到右边：${formatAlgebra(algebraMultiply(coef,parseAlgebra("x")))} ${m[2]} ${formatAlgebra(rhs)}。`,
            `两边同除以 ${formatAlgebra(coef)}。${negative?"因为除数为负数，不等号反向":"除数为正数，不等号方向不变"}，得到 x ${op} ${root}。`,
            `检查端点：${op.includes("≤")||op.includes("≥")?"原式允许等号，包含":"原式不含等号，不包含"} ${root}；${result}。`];
        }
      }
    }
    if(["sys_substitute","sys_eliminate","sys_fraction"].includes(p.skill)){
      const parts=p.prompt.replace(/^解方程组：/,"").replace(/。$/,"").split("；");
      if(parts.length===2){
        const rows=parts.map(v=>{const[l,r]=v.split("=");return algebraAdd(parseAlgebra(l),parseAlgebra(r),-1);});
        const c=(row:ReturnType<typeof parseAlgebra>,key:string)=>new Map([["0,0,1",row.get(key)??[0n,1n] as [bigint,bigint]]]);
        const combined=algebraAdd(algebraMultiply(rows[0],c(rows[1],"1,0,1")),algebraMultiply(rows[1],c(rows[0],"1,0,1")),-1);
        const rhs=algebraMultiply(c(combined,"0,0,1"),parseAlgebra("-1")),y=formatAlgebra(divideAlgebra(rhs,c(combined,"0,1,1")));
        if(rootEqual(parseRealRoot(y),parseRealRoot(p.solution.y)))return [
          `把两式移项，得到 ① ${formatAlgebra(rows[0])}=0；② ${formatAlgebra(rows[1])}=0。`,
          `用①×(${formatAlgebra(c(rows[1],"1,0,1"))}) − ②×(${formatAlgebra(c(rows[0],"1,0,1"))})，消去x：${formatAlgebra(combined)}=0。`,
          `移项后除以y的系数，得到 y=${y}。`,
          `把 y=${y} 代回①，解得 x=${p.solution.x}。最后把这两个值代回原方程组，两个等式都成立。`];
      }
    }
    if(p.skill==="fn_value"){
      const m=p.prompt.match(/^y=([^，]+)，当x=(-?\d+)/);
      if(m){const expr=m[1].replaceAll("x",`(${m[2]})`),value=formatAlgebra(parseAlgebra(expr));
        if(rootEqual(parseRealRoot(value),parseRealRoot(p.solution.answer)))return [`把 x=${m[2]} 代入函数，得到 y=${expr}。`,`先乘除，再加减：y=${value}。`,`检验负数与括号的符号，${result}。`];}
    }
    if(p.skill.startsWith("rad_")){
      const m=p.prompt.match(/sqrt\((\d+)\)/);
      if(m&&["rad_simplify","rad_like","rad_mixed","rad_quotient","rad_product"].includes(p.skill)){
        const n=Number(m[1]);let square=1;for(let i=2;i*i<=n;i++)if(n%(i*i)===0)square=i;
        const d=n/(square*square),simple=rootText(parseRealRoot(`sqrt(${n})`));
        return [`先分解被开方数：${n}=${square}²×${d}，因此 sqrt(${n})=${simple}。`,p.hint,`把化简后的根式代回原运算，按${p.skill==="rad_quotient"?"除法约去相同的根式":p.skill==="rad_product"?"乘法合并被开方数后再次提取平方因子":"同类根式只合并系数，被开方数不变"}计算，得到 ${result}。`];
      }
      if(p.skill==="rad_binomial"){
        const m=p.prompt.match(/\((\d+)\+sqrt\((\d+)\)\)²/);if(m){const a=Number(m[1]),d=Number(m[2]);return ["用完全平方公式 (a+b)²=a²+2ab+b²，不能遗漏中间项。",`代入 a=${a}，b=sqrt(${d})：原式=${a*a}+${2*a}sqrt(${d})+${d}。`,`合并有理数项，得到 ${result}。`];}
      }
      if(p.skill==="rad_conjugate"){
        const m=p.prompt.match(/1\/\((\d+)\+sqrt\((\d+)\)\)/);if(m){const a=Number(m[1]),d=Number(m[2]);return [`分子分母同乘共轭式 (${a}-sqrt(${d}))，分式的值不变。`,`分母用平方差：(${a}+sqrt(${d}))(${a}-sqrt(${d}))=${a*a}-${d}=${a*a-d}。`,`分子为 ${a}-sqrt(${d})，再化简系数，得到 ${result}。`];}
      }
    }
  } catch { /* Saved original steps remain the fallback for other forms. */ }
  return fallback.length>1?fallback:[...fallback,`按该规则得到 ${result}。`];
}
