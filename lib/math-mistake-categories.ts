export const mathCategories = [
  "数与运算", "整式与因式分解", "方程与方程组", "不等式", "分式",
  "根式、幂与指数", "几何与测量", "坐标与函数", "数列与规律",
  "统计与概率", "实际应用", "其他"
] as const;

export type MathCategory = typeof mathCategories[number];
type CategorizedQuestion = { category?: MathCategory; topic: string; tags: string[] };

// The specific topic has priority over supporting techniques from secondary tags.
const rules: [MathCategory, RegExp][] = [
  ["统计与概率", /统计|概率|抽样|平均数|方差|频率/],
  ["实际应用", /实际问题|实际应用|应用题|行程问题|利润|百分数应用|工程问题/],
  ["不等式", /不等式/],
  ["整式与因式分解", /因式分解|公因式|十字相乘|立方和与立方差|利用方程求代数式|平方差公式|完全平方|同类项|整式|多项式|代数式|代数恒等|代入求值/],
  ["方程与方程组", /方程|消元/],
  ["分式", /分式|分母条件/],
  ["坐标与函数", /坐标|象限|函数|抛物线/],
  ["根式、幂与指数", /根式|开方|平方根|立方根|根与方程|指数|对数|乘方|幂/],
  ["数列与规律", /数列|递推|图形规律|倍增|前缀和|规律|排列|数阵|幻方/],
  ["几何与测量", /几何|线段|射线|直线|平行线|垂线|图形|立体|三角|四边|圆|面积|体积|角度|角|周长|网格/],
  ["数与运算", /数轴|绝对值|数的|有理|整数|小数|数运算|分数|百分数|比例|比的|近似|质数|因数|整除|正负号/],
];

export function mathCategory(question: CategorizedQuestion): MathCategory {
  return question.category
    ?? rules.find(([, pattern]) => pattern.test(question.topic))?.[0]
    ?? rules.find(([, pattern]) => question.tags.some(tag => pattern.test(tag)))?.[0]
    ?? "其他";
}
