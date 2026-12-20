export type CurriculumTopic = { code: string; title: string; group: "初中" | "高中拓展"; description: string; total: number; durationMs: number; stages: { stage: number; title: string; skills: string[] }[] };
export const CURRICULUM_VERSION = 2;
export const curriculumDuration = (version = CURRICULUM_VERSION) => version === 1 ? 900000 : 600000;
const topic = (code: string, title: string, group: CurriculumTopic["group"], description: string, total: number, stages: [string, string[]][]): CurriculumTopic => ({ code, title, group, description, total, durationMs: curriculumDuration(), stages: stages.map(([title, skills], i) => ({ stage: i + 1, title, skills })) });
export const CURRICULUM_TOPICS = [
  topic("inequalities", "不等式与数轴", "初中", "从负号变向到数轴交集，理解端点、范围和条件分类。", 40, [
    ["变号守门员", ["ineq_positive", "ineq_negative", "ineq_divide", "ineq_strict"]],
    ["括号与分母", ["ineq_brackets", "ineq_both", "ineq_fraction", "ineq_identity"]],
    ["数轴翻译官", ["ineq_axis", "ineq_reverse", "ineq_empty", "ineq_all"]],
    ["不等式组交集", ["ineq_between", "ineq_same", "ineq_disjoint", "ineq_touch", "ineq_nested"]],
    ["条件与整数解", ["ineq_integer", "ineq_budget", "ineq_parameter", "ineq_diagnose", "ineq_absolute"]]
  ]),
  topic("radicals", "根式与实数运算", "初中", "精确化简、同类根式、分母有理化，兼顾定义域与符号。", 40, [
    ["根式化简", ["rad_simplify", "rad_fraction", "rad_square"]],
    ["合并与展开", ["rad_like", "rad_unlike", "rad_product", "rad_quotient"]],
    ["分母有理化", ["rad_rationalise", "rad_conjugate", "rad_binomial"]],
    ["定义域与符号", ["rad_domain", "rad_absolute", "rad_compare", "rad_square_sum"]],
    ["综合辨析", ["rad_mixed", "rad_nested", "rad_diagnose", "rad_double_domain"]]
  ]),
  topic("functions", "函数与图像", "初中", "公式、坐标与图像互相转换，训练交点、增减性及最值。", 20, [
    ["一次函数", ["fn_value", "fn_linear_fit", "fn_linear_graph", "fn_intercepts"]],
    ["交点与范围", ["fn_intersection", "fn_linear_order", "fn_linear_parameter", "fn_linear_domain"]],
    ["反比例函数", ["fn_inverse", "fn_inverse_graph", "fn_inverse_compare", "fn_inverse_intersection"]],
    ["二次函数", ["fn_vertex", "fn_quadratic_fit", "fn_quadratic_graph", "fn_roots"]],
    ["最值与综合", ["fn_interval_min", "fn_quadratic_order", "fn_parabola_line", "fn_application"]]
  ]),
  topic("systems", "方程组与应用建模", "初中", "从消元到行程、工程与价格，列式、求解并检验实际约束。", 20, [
    ["代入与消元", ["sys_substitute", "sys_eliminate", "sys_fraction"]],
    ["解的情况", ["sys_none", "sys_infinite", "sys_parameter"]],
    ["价格与数量", ["sys_price", "sys_heads", "sys_mixture"]],
    ["行程与工程", ["sys_meet", "sys_chase", "sys_work", "sys_boat"]],
    ["综合建模", ["sys_profit", "sys_rectangle", "sys_integer", "sys_diagnose"]]
  ]),
  topic("similarity", "全等与相似", "初中", "识别对应关系、判定条件和比例，用分步推理连接结论。", 20, [
    ["对应与全等", ["geo_correspond", "geo_sss", "geo_sas", "geo_asa"]],
    ["条件辨析", ["geo_ssa", "geo_hl", "geo_aas", "geo_congruent_angle"]],
    ["相似与比例", ["geo_aa", "geo_scale", "geo_perimeter", "geo_area"]],
    ["平行与中点", ["geo_midpoint", "geo_parallel", "geo_altitude", "geo_indirect"]],
    ["证明链与综合", ["geo_proof", "geo_similar_sss", "geo_similar_sas", "geo_area_ratio"]]
  ]),
  topic("pythagoras", "勾股与几何计算", "初中", "识别斜边、勾股逆定理、距离、面积及展开后的最短路线。", 20, [
    ["勾股入门", ["py_hypotenuse", "py_leg", "py_identify"]],
    ["逆定理与分类", ["py_converse", "py_acute", "py_obtuse"]],
    ["坐标与面积", ["py_distance", "py_area", "py_diagonal"]],
    ["辅助线与路径", ["py_ladder", "py_reflect", "py_fold"]],
    ["综合运用", ["py_space", "py_rhombus", "py_isosceles", "py_diagnose"]]
  ]),
  topic("circles", "圆与综合几何", "初中", "圆心角、圆周角、切线与弦，加入弧长、面积及综合推理。", 20, [
    ["角与弧", ["circle_central", "circle_inscribed", "circle_diameter"]],
    ["弦与距离", ["circle_chord", "circle_distance", "circle_equal_chord"]],
    ["切线与位置", ["circle_tangent", "circle_tangent_length", "circle_position"]],
    ["弧长与扇形", ["circle_arc", "circle_sector", "circle_cyclic"]],
    ["综合证明", ["circle_proof", "circle_circumradius", "circle_two_tangents", "circle_similarity"]]
  ]),
  topic("statistics", "概率与统计", "初中", "区分抽取方式与等可能性，避免枚举遗漏，理解统计量。", 20, [
    ["单次事件", ["stat_coin", "stat_dice", "stat_balls", "stat_complement"]],
    ["两次试验", ["stat_replace", "stat_no_replace", "stat_tree", "stat_dice_sum"]],
    ["平均与中位", ["stat_mean", "stat_median", "stat_mode", "stat_weighted"]],
    ["波动与抽样", ["stat_range", "stat_variance", "stat_sample", "stat_bias"]],
    ["综合决策", ["stat_frequency", "stat_fair", "stat_reverse", "stat_conditional"]]
  ]),
  topic("trigonometry", "三角函数", "高中拓展", "从直角三角形到单位圆、恒等变换和函数周期，角度统一注明。", 20, [
    ["直角三角形", ["trig_sin", "trig_cos", "trig_tan"]],
    ["单位圆与象限", ["trig_special", "trig_sign", "trig_radian"]],
    ["诱导与恒等", ["trig_identity", "trig_supplement", "trig_negative"]],
    ["函数与周期", ["trig_period", "trig_amplitude", "trig_shift"]],
    ["综合求解", ["trig_equation", "trig_double", "trig_cosine_law", "trig_sine_law"]]
  ]),
  topic("vectors", "平面向量", "高中拓展", "坐标、线性运算、数量积与几何条件，用方向和模长解决问题。", 20, [
    ["坐标与方向", ["vec_coordinates", "vec_sum", "vec_difference"]],
    ["线性运算", ["vec_scale", "vec_midpoint", "vec_linear"]],
    ["数量积", ["vec_dot", "vec_length", "vec_angle"]],
    ["平行与垂直", ["vec_parallel", "vec_perpendicular", "vec_projection"]],
    ["几何综合", ["vec_area", "vec_division", "vec_parameter", "vec_diagnose"]]
  ]),
  topic("sequences", "数列与递推", "高中拓展", "等差、等比、求和与递推，处理公差、公比和边界特例。", 20, [
    ["等差基础", ["seq_arithmetic", "seq_difference", "seq_arithmetic_sum"]],
    ["等比基础", ["seq_geometric", "seq_ratio", "seq_geometric_sum"]],
    ["条件反推", ["seq_two_terms", "seq_middle", "seq_negative", "seq_constant"]],
    ["递推与求和", ["seq_recurrence", "seq_telescope", "seq_alternating"]],
    ["综合应用", ["seq_growth", "seq_sum_term", "seq_affine", "seq_diagnose"]]
  ]),
  topic("analytic", "解析几何", "高中拓展", "直线、圆、椭圆、双曲线与抛物线，连接代数关系和几何意义。", 20, [
    ["直线与距离", ["an_slope", "an_line", "an_point_line"]],
    ["圆的方程", ["an_circle_center", "an_circle_fit", "an_line_circle"]],
    ["椭圆", ["an_ellipse_focus", "an_ellipse_eccentricity", "an_ellipse_point"]],
    ["双曲线与抛物线", ["an_hyperbola_focus", "an_asymptote", "an_parabola"]],
    ["轨迹与综合", ["an_locus", "an_chord", "an_tangent", "an_diagnose"]]
  ])
];
export const curriculumTopic = (code: string) => { const found = CURRICULUM_TOPICS.find(t => t.code === code); if (!found) throw new Error("不存在的数学专题"); return found; };
