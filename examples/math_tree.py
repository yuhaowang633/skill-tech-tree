#!/usr/bin/env python3
"""生成《数学：从幼儿园到高等数学》完整知识技能树。

这份脚本同时也是一个「用代码创建技能树」的完整案例：
- 每个知识点一个节点，prereqs 写它真正依赖的前置知识点 key；
- TreeBuilder 会校验：前置存在、无依赖环、所有节点都能从根节点到达；
- 自动按依赖层级排版（y 轴按层级向上生长，x 轴按父节点重心排序）；
- 生成 version 1 的 JSON，可直接用管理页导入，或通过 --import 导入本地技能树库。

运行：
    python3 examples/math_tree.py
    python3 examples/math_tree.py --import --activate
"""
import argparse
import json
import os
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from tree_builder import TreeBuilder, import_tree_to_server, tree_stats, validate_tree_json  # noqa: E402

ROOT_KEY = 'math_start'
TREE_NAME = '数学·从启蒙到高等'


def build_math_tree():
    tb = TreeBuilder(root_key=ROOT_KEY, root_name='数学启蒙', root_color='#f5f8ff')

    # ================= 幼儿园 =================
    K = '幼儿'
    tb.add('k_count10', '10以内数数', [ROOT_KEY], stage=K)
    tb.add('k_count100', '100以内数数', ['k_count10'], stage=K)
    tb.add('k_compare', '比较多少与大小', ['k_count10'], stage=K)
    tb.add('k_sort', '分类与排序', ['k_count10'], stage=K)
    tb.add('k_split', '数的分解与组成', ['k_count10'], stage=K)
    tb.add('k_ordinal', '序数与单双数', ['k_count10'], stage=K)
    tb.add('k_add10', '10以内加减法', ['k_count10', 'k_split'], stage=K)
    tb.add('k_add20', '20以内进位加减', ['k_add10', 'k_count100'], stage=K)
    tb.add('k_shapes', '认识平面图形', [ROOT_KEY], stage=K)
    tb.add('k_3d', '认识立体图形', ['k_shapes'], stage=K)
    tb.add('k_spatial', '上下前后左右', [ROOT_KEY], stage=K)
    tb.add('k_pattern', '图形与数字规律', ['k_compare', 'k_sort'], stage=K)
    tb.add('k_clock', '认识钟表时间', ['k_count100', 'k_compare'], stage=K)
    tb.add('k_money', '认识人民币', ['k_count100', 'k_compare'], stage=K)
    tb.add('k_measure', '长短高矮轻重', ['k_compare'], stage=K)
    tb.add('k_shapes_puzzle', '图形拼组', ['k_shapes', 'k_pattern'], stage=K)

    # ================= 小学：数与运算 / 代数初步 =================
    P = '小学'
    tb.add('p_place100', '100以内数的认识', ['k_count100', 'k_ordinal'], stage=P)
    tb.add('p_add_sub100', '100以内加减法', ['p_place100', 'k_add20'], stage=P)
    tb.add('p_mult_table', '乘法口诀', ['k_add10', 'p_place100'], stage=P)
    tb.add('p_mul_div_table', '表内乘除法', ['p_mult_table'], stage=P)
    tb.add('p_place_wan', '万以内数与数位', ['p_place100'], stage=P)
    tb.add('p_ops_laws', '四则运算定律', ['p_mult_table', 'p_add_sub100'], stage=P)
    tb.add('p_add_sub_multi', '多位数加减法', ['p_add_sub100', 'p_place_wan'], stage=P)
    tb.add('p_mul_multi', '多位数乘法', ['p_mul_div_table', 'p_add_sub_multi', 'p_ops_laws'], stage=P)
    tb.add('p_div_multi', '多位数除法', ['p_mul_multi', 'p_add_sub_multi'], stage=P)
    tb.add('p_mixed_ops', '四则混合运算', ['p_add_sub_multi', 'p_mul_multi', 'p_div_multi', 'p_ops_laws'], stage=P)
    tb.add('p_estimate', '估算与近似数', ['p_mixed_ops'], stage=P)
    tb.add('p_factor_multiple', '因数与倍数', ['p_mul_div_table', 'p_div_multi'], stage=P)
    tb.add('p_prime_composite', '质数与合数', ['p_factor_multiple'], stage=P)
    tb.add('p_gcd_lcm', '公因数与公倍数', ['p_factor_multiple', 'p_prime_composite'], stage=P)
    tb.add('p_frac_meaning', '分数的意义', ['p_div_multi', 'p_factor_multiple'], stage=P)
    tb.add('p_frac_prop', '分数的基本性质', ['p_frac_meaning', 'p_gcd_lcm'], stage=P)
    tb.add('p_frac_add_sub', '分数加减法', ['p_frac_prop', 'p_gcd_lcm', 'p_add_sub_multi'], stage=P)
    tb.add('p_frac_mul_div', '分数乘除法', ['p_frac_prop', 'p_mul_multi', 'p_div_multi'], stage=P)
    tb.add('p_decimal_meaning', '小数的意义性质', ['p_frac_meaning', 'p_place_wan'], stage=P)
    tb.add('p_decimal_add_sub', '小数加减法', ['p_decimal_meaning', 'p_add_sub_multi'], stage=P)
    tb.add('p_decimal_mul_div', '小数乘除法', ['p_decimal_meaning', 'p_mul_multi', 'p_div_multi'], stage=P)
    tb.add('p_frac_decimal', '分数小数互化', ['p_frac_prop', 'p_decimal_meaning', 'p_frac_mul_div'], stage=P)
    tb.add('p_ratio', '比与比例', ['p_frac_meaning', 'p_frac_mul_div', 'p_div_multi'], stage=P)
    tb.add('p_percent', '百分数与折扣', ['p_decimal_mul_div', 'p_frac_decimal', 'p_ratio'], stage=P)
    tb.add('p_negative_intro', '负数的初步认识', ['p_decimal_meaning', 'k_compare'], stage=P)
    tb.add('p_letter_expr', '用字母表示数', ['p_mixed_ops', 'p_ops_laws', 'k_pattern'], stage=P)
    tb.add('p_simple_eq', '简易方程', ['p_letter_expr', 'p_mixed_ops'], stage=P)
    tb.add('p_word_problem', '列方程解应用题', ['p_simple_eq', 'p_frac_mul_div', 'p_percent'], stage=P)
    tb.add('p_logic_puzzle', '逻辑推理与数学广角', ['p_mixed_ops', 'k_pattern'], stage=P)
    tb.add('p_pairing', '搭配与排列初步', ['p_logic_puzzle', 'p_mul_div_table', 'p_ops_laws'], stage=P)

    # ================= 小学：图形与几何 =================
    tb.add('g_lines_angles', '线与角', ['k_shapes'], stage=P)
    tb.add('g_parallel_perp', '平行与垂直', ['g_lines_angles'], stage=P)
    tb.add('g_tri_class', '三角形分类', ['g_lines_angles'], stage=P)
    tb.add('g_quad_class', '四边形分类', ['g_lines_angles', 'g_parallel_perp'], stage=P)
    tb.add('g_circle', '圆的认识', ['g_lines_angles', 'k_measure'], stage=P)
    tb.add('g_perimeter', '周长', ['g_lines_angles', 'p_add_sub_multi', 'p_mul_multi'], stage=P)
    tb.add('g_area_rect', '长方形正方形面积', ['g_perimeter', 'p_mul_multi'], stage=P)
    tb.add('g_area_polygon', '多边形面积', ['g_area_rect', 'g_tri_class', 'g_quad_class', 'p_mul_multi', 'p_div_multi'], stage=P)
    tb.add('g_solid', '长方体与正方体', ['k_3d', 'g_area_rect'], stage=P)
    tb.add('g_volume', '体积与容积', ['g_solid', 'p_mul_multi', 'p_div_multi'], stage=P)
    tb.add('g_cyl_cone', '圆柱与圆锥', ['g_circle', 'g_volume', 'g_area_polygon'], stage=P)
    tb.add('g_transform', '平移旋转轴对称', ['g_parallel_perp', 'k_pattern'], stage=P)
    tb.add('g_position', '位置与方向', ['k_spatial', 'g_lines_angles'], stage=P)

    # ================= 小学：统计与概率 =================
    tb.add('s_data_table', '数据收集与统计表', ['k_sort', 'p_add_sub_multi'], stage=P)
    tb.add('s_charts', '条形与折线统计图', ['s_data_table'], stage=P)
    tb.add('s_average', '平均数与中位数', ['s_data_table', 'p_add_sub_multi', 'p_div_multi'], stage=P)
    tb.add('s_sector', '扇形统计图', ['s_charts', 'p_percent'], stage=P)
    tb.add('s_possibility', '可能性大小', ['k_pattern', 'p_frac_meaning'], stage=P)

    # ================= 初中：数与代数 =================
    J = '初中'
    tb.add('j_rational', '有理数', ['p_negative_intro', 'p_frac_decimal', 'p_decimal_mul_div'], stage=J)
    tb.add('j_numberline', '数轴相反数绝对值', ['j_rational', 'g_position'], stage=J)
    tb.add('j_rational_ops', '有理数混合运算', ['j_numberline', 'p_mixed_ops'], stage=J)
    tb.add('j_power', '乘方与科学记数法', ['j_rational_ops', 'p_mul_multi'], stage=J)
    tb.add('j_alg_expr', '整式与代数式', ['j_rational_ops', 'p_letter_expr'], stage=J)
    tb.add('j_poly_add_sub', '整式加减', ['j_alg_expr', 'p_ops_laws'], stage=J)
    tb.add('j_poly_mul', '整式乘法公式', ['j_poly_add_sub', 'j_power'], stage=J)
    tb.add('j_factor', '因式分解', ['j_poly_mul', 'p_gcd_lcm'], stage=J)
    tb.add('j_sqrt', '平方根与立方根', ['j_power', 'j_factor'], stage=J)
    tb.add('j_real', '实数', ['j_sqrt', 'j_rational'], stage=J)
    tb.add('j_radical', '二次根式', ['j_sqrt', 'j_poly_mul'], stage=J)
    tb.add('j_frac_alg', '分式', ['j_factor', 'p_frac_mul_div'], stage=J)
    tb.add('j_linear_eq', '一元一次方程', ['j_poly_add_sub', 'p_simple_eq'], stage=J)
    tb.add('j_linear_ineq', '一元一次不等式', ['j_linear_eq', 'j_rational_ops'], stage=J)
    tb.add('j_system', '二元一次方程组', ['j_linear_eq'], stage=J)
    tb.add('j_ineq_system', '一元一次不等式组', ['j_linear_ineq', 'j_system'], stage=J)
    tb.add('j_frac_eq', '分式方程', ['j_frac_alg', 'j_linear_eq'], stage=J)
    tb.add('j_quad_eq', '一元二次方程', ['j_factor', 'j_real', 'j_linear_eq'], stage=J)
    tb.add('j_coord', '平面直角坐标系', ['j_numberline', 'g_position'], stage=J)
    tb.add('j_linear_fn', '一次函数', ['j_coord', 'j_linear_eq'], stage=J)
    tb.add('j_inverse_fn', '反比例函数', ['j_linear_fn', 'j_frac_alg'], stage=J)
    tb.add('j_quad_fn', '二次函数', ['j_quad_eq', 'j_linear_fn'], stage=J)
    tb.add('j_fn_eq_ineq', '函数方程与不等式', ['j_linear_fn', 'j_quad_fn', 'j_linear_ineq'], stage=J)

    # ================= 初中：图形与几何 =================
    tb.add('j_parallel_lines', '平行线判定性质', ['g_parallel_perp', 'g_lines_angles'], stage=J)
    tb.add('j_triangle', '三角形边角关系', ['g_tri_class', 'j_parallel_lines'], stage=J)
    tb.add('j_polygon_angle', '多边形内角和', ['j_triangle', 'g_quad_class'], stage=J)
    tb.add('j_congruent', '全等三角形', ['j_triangle', 'j_parallel_lines'], stage=J)
    tb.add('j_isosceles', '等腰与直角三角形', ['j_congruent', 'g_transform'], stage=J)
    tb.add('j_pythagoras', '勾股定理', ['j_isosceles', 'j_sqrt'], stage=J)
    tb.add('j_quadrilateral', '平行四边形与特殊四边形', ['j_congruent', 'g_quad_class'], stage=J)
    tb.add('j_similar', '相似三角形', ['j_congruent', 'p_ratio'], stage=J)
    tb.add('j_rt_trig', '锐角三角函数', ['j_similar', 'j_pythagoras'], stage=J)
    tb.add('j_rt_solve', '解直角三角形', ['j_rt_trig', 'j_pythagoras'], stage=J)
    tb.add('j_circle_thm', '圆的性质与定理', ['g_circle', 'j_congruent', 'j_pythagoras'], stage=J)
    tb.add('j_projection', '投影与三视图', ['k_3d', 'g_solid', 'g_transform'], stage=J)

    # ================= 初中：统计与概率 =================
    tb.add('j_stats', '集中与离散趋势', ['s_average', 's_charts', 'p_decimal_mul_div'], stage=J)
    tb.add('j_data_sample', '抽样与样本估计', ['s_data_table', 's_charts', 'j_stats'], stage=J)
    tb.add('j_probability', '概率初步', ['s_possibility', 'p_frac_mul_div'], stage=J)

    # ================= 高中 =================
    H = '高中'
    tb.add('h_set_logic', '集合与常用逻辑', ['j_real', 'j_linear_ineq'], stage=H)
    tb.add('h_inequality', '二次不等式与基本不等式', ['j_quad_eq', 'j_quad_fn', 'h_set_logic'], stage=H)
    tb.add('h_function', '函数的概念与表示', ['h_set_logic', 'j_linear_fn', 'j_inverse_fn', 'j_quad_fn'], stage=H)
    tb.add('h_fn_props', '函数单调性与奇偶性', ['h_function'], stage=H)
    tb.add('h_exp_log', '指数函数与对数函数', ['h_fn_props', 'j_power', 'j_radical'], stage=H)
    tb.add('h_power_fn', '幂函数与函数零点', ['h_fn_props', 'h_exp_log', 'j_quad_eq'], stage=H)
    tb.add('h_trig_angle', '任意角与弧度制', ['h_fn_props', 'g_circle', 'j_rt_trig'], stage=H)
    tb.add('h_trig_fn', '三角函数图像性质', ['h_trig_angle', 'j_rt_trig'], stage=H)
    tb.add('h_trig_ident', '三角恒等变换', ['h_trig_fn', 'h_trig_angle'], stage=H)
    tb.add('h_solve_triangle', '解三角形正余弦定理', ['h_trig_ident', 'j_rt_solve', 'j_similar'], stage=H)
    tb.add('h_sequence', '数列概念与通项', ['h_function', 'j_quad_fn'], stage=H)
    tb.add('h_seq_sum', '等差与等比数列', ['h_sequence', 'h_exp_log'], stage=H)
    tb.add('h_induction', '数学归纳法', ['h_seq_sum', 'h_set_logic'], stage=H)
    tb.add('h_plane_vector', '平面向量与坐标', ['h_trig_ident', 'j_coord', 'j_similar'], stage=H)
    tb.add('h_complex', '复数的概念与运算', ['j_real', 'j_quad_eq', 'h_plane_vector'], stage=H)
    tb.add('h_space_geo', '空间点线面位置关系', ['j_projection', 'j_similar', 'g_cyl_cone'], stage=H)
    tb.add('h_space_vector', '空间向量与立体几何', ['h_plane_vector', 'h_space_geo'], stage=H)
    tb.add('h_line_circle', '直线与圆的方程', ['j_coord', 'j_linear_fn', 'j_circle_thm'], stage=H)
    tb.add('h_conic', '圆锥曲线与方程', ['h_line_circle', 'j_quad_eq', 'h_plane_vector'], stage=H)
    tb.add('h_polar', '参数方程与极坐标', ['h_conic', 'h_trig_ident', 'h_plane_vector'], stage=H)
    tb.add('h_counting', '分类加法与分步乘法', ['h_set_logic', 'p_mixed_ops'], stage=H)
    tb.add('h_permutation', '排列与组合', ['h_counting'], stage=H)
    tb.add('h_binomial', '二项式定理', ['h_permutation', 'j_poly_mul'], stage=H)
    tb.add('h_prob_models', '古典概型与条件概率', ['h_permutation', 'j_probability', 'h_set_logic'], stage=H)
    tb.add('h_random_var', '离散型随机变量', ['h_prob_models', 'h_permutation'], stage=H)
    tb.add('h_stats', '成对数据与统计案例', ['j_stats', 'j_data_sample', 'h_random_var'], stage=H)
    tb.add('h_ineq_proof', '不等式证明方法', ['h_inequality', 'h_induction'], stage=H)
    tb.add('h_derivative', '导数概念与运算', ['u_limit', 'h_fn_props', 'h_exp_log', 'h_trig_ident', 'h_sequence'], stage=H)
    tb.add('h_deriv_app', '导数与单调性极值', ['h_derivative', 'h_inequality', 'h_power_fn', 'h_trig_fn'], stage=H)
    tb.add('h_integral', '定积分初步', ['h_derivative', 'h_fn_props'], stage=H)
    tb.add('h_math_model', '数学建模与综合应用', ['h_deriv_app', 'h_stats', 'h_solve_triangle'], stage=H)

    # ================= 大学：数学分析 / 高等数学 =================
    U = '大学'
    tb.add('u_limit', '极限与连续', ['h_fn_props', 'h_sequence', 'h_power_fn'], stage=U)
    tb.add('u_mean_value', '微分中值定理', ['h_derivative', 'u_limit'], stage=U)
    tb.add('u_taylor', '泰勒公式', ['u_mean_value', 'h_derivative'], stage=U)
    tb.add('u_indefinite', '不定积分', ['h_derivative', 'h_integral'], stage=U)
    tb.add('u_definite', '定积分基本定理', ['u_limit', 'u_indefinite', 'h_integral'], stage=U)
    tb.add('u_int_tech', '积分方法与反常积分', ['u_indefinite', 'u_definite', 'j_frac_alg', 'h_trig_ident'], stage=U)
    tb.add('u_int_apply', '定积分应用', ['u_definite', 'u_int_tech', 'g_cyl_cone'], stage=U)
    tb.add('u_series', '数项级数', ['u_limit', 'h_seq_sum'], stage=U)
    tb.add('u_power_series', '幂级数与傅里叶级数', ['u_series', 'u_taylor', 'h_trig_ident'], stage=U)
    tb.add('u_diff_eq', '常微分方程', ['u_indefinite', 'u_mean_value', 'u_int_tech'], stage=U)
    tb.add('u_multivar', '多元函数微分学', ['u_limit', 'u_mean_value', 'h_space_vector', 'h_space_geo'], stage=U)
    tb.add('u_pde', '偏微分方程初步', ['u_diff_eq', 'u_multivar'], stage=U)
    tb.add('u_multiple_int', '重积分', ['u_definite', 'u_int_tech', 'u_multivar'], stage=U)
    tb.add('u_vector_calc', '曲线曲面积分与场论', ['u_multiple_int', 'u_multivar', 'h_space_vector'], stage=U)
    tb.add('u_complex_analysis', '复变函数初步', ['u_power_series', 'h_complex', 'u_multivar'], stage=U)

    # ================= 大学：线性代数 =================
    tb.add('u_matrix', '矩阵及其运算', ['h_plane_vector', 'h_space_vector', 'j_system'], stage=U)
    tb.add('u_determinant', '行列式', ['u_matrix', 'h_permutation'], stage=U)
    tb.add('u_linear_system', '线性方程组与消元', ['u_matrix', 'u_determinant', 'j_system'], stage=U)
    tb.add('u_vector_space', '向量空间与线性相关', ['u_linear_system', 'u_matrix'], stage=U)
    tb.add('u_linear_transform', '线性变换', ['u_vector_space', 'u_matrix'], stage=U)
    tb.add('u_eigen', '特征值与特征向量', ['u_vector_space', 'u_determinant', 'u_linear_system'], stage=U)
    tb.add('u_quad_form', '二次型与正交变换', ['u_eigen', 'h_conic', 'u_matrix'], stage=U)

    # ================= 大学：概率论与数理统计 =================
    tb.add('u_prob_axiom', '概率公理与条件概率', ['h_prob_models', 'h_set_logic', 'h_counting'], stage=U)
    tb.add('u_cont_rv', '连续型随机变量', ['u_prob_axiom', 'h_random_var', 'u_definite'], stage=U)
    tb.add('u_expectation', '期望方差与数字特征', ['u_cont_rv', 'h_random_var', 'u_definite'], stage=U)
    tb.add('u_limit_theorems', '大数定律与中心极限定理', ['u_expectation', 'u_limit', 'u_series'], stage=U)
    tb.add('u_param_est', '数理统计与参数估计', ['u_limit_theorems', 'u_expectation', 'h_stats'], stage=U)
    tb.add('u_hyp_test', '假设检验与回归', ['u_param_est', 'h_stats'], stage=U)

    # ================= 大学：离散数学与数学基础 =================
    tb.add('u_logic', '数理逻辑与证明', ['h_set_logic', 'h_induction'], stage=U)
    tb.add('u_relations', '关系与等价关系', ['u_logic', 'h_set_logic'], stage=U)
    tb.add('u_number_theory', '初等数论', ['j_factor', 'h_induction', 'h_set_logic'], stage=U)
    tb.add('u_combinatorics', '组合数学进阶', ['h_permutation', 'h_binomial', 'u_logic'], stage=U)
    tb.add('u_graph', '图论基础', ['u_relations', 'h_permutation', 'u_matrix'], stage=U)
    tb.add('u_abstract_alg', '抽象代数初步', ['u_relations', 'u_number_theory', 'u_matrix'], stage=U)
    tb.add('u_topology', '点集拓扑初步', ['u_relations', 'u_limit', 'u_multivar'], stage=U)
    tb.add('u_numerical', '数值分析初步', ['u_linear_system', 'u_int_tech', 'u_diff_eq'], stage=U)
    tb.add('u_math_model_adv', '数学建模与优化', ['u_numerical', 'u_multivar', 'u_diff_eq', 'u_param_est'], stage=U)

    # 校验依赖并自动排版
    tb.validate()
    data = tb.build()
    validate_tree_json(data)
    return data, tb


def summarize(tb, data):
    counts = Counter()
    for key in tb._order:
        counts[tb._nodes[key]['stage'] or '根'] += 1
    max_level = max(tb._levels.values())
    widths = Counter(tb._levels.values())
    stats = tree_stats(data)
    print('节点总数:', stats['top_nodes'], '| 依赖连线:', stats['top_dependencies'], '| 最高层级:', max_level)
    print('各阶段节点数:', dict(counts))
    print('最宽层节点数:', widths.most_common(1)[0][1] if widths else 0)
    return stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, '..', 'trees', 'math-from-kindergarten-to-higher.json'))
    ap.add_argument('--import', dest='do_import', action='store_true')
    ap.add_argument('--activate', action='store_true')
    ap.add_argument('--url', default='http://127.0.0.1:8773')
    args = ap.parse_args()

    data, tb = build_math_tree()
    summarize(tb, data)
    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print('已生成:', out)
    if args.do_import:
        res = import_tree_to_server(data, TREE_NAME, base_url=args.url, activate=args.activate)
        print(f"已导入技能树库：{TREE_NAME}（id={res['tree_id']}）{'，已设为当前' if args.activate else ''}")


if __name__ == '__main__':
    main()
