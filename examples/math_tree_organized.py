#!/usr/bin/env python3
"""生成《数学：从幼儿园到高等数学》章节整理版（层级嵌套版）。

把 898 个知识点按章节收纳进内部层，主界面只保留：
    数学启蒙 → 幼儿数学 → 小学数学 → 初中数学 → 高中数学 → 大学数学
进入每个阶段后看到章节节点；进入章节后看到该章节的全部知识点（小节点）及其章节内依赖连线。
所有 898 个知识点全部保留，原始前置依赖关系仍记录在每个知识点节点的 parents 中。

运行：
    python3 examples/math_tree_organized.py
    python3 examples/math_tree_organized.py --import --activate
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from tree_builder import validate_tree_json, import_tree_to_server  # noqa: E402
from math_nodes_kp import K, P  # noqa: E402
from math_nodes_j import J  # noqa: E402
from math_nodes_h import H  # noqa: E402
from math_nodes_u import U  # noqa: E402

ROOT_KEY = 'math_start'
TREE_NAME = '数学·从启蒙到高等（章节整理版）'

STAGE_COLORS = {
    '幼儿': '#fbbf24',
    '小学': '#60a5fa',
    '初中': '#a78bfa',
    '高中': '#f87171',
    '大学': '#f5f8ff',
}

STAGE_DEFS = [
    # (stage 名, 阶段节点标题, 顶层层级坐标, 章节规则列表: (章节名, [前缀/精确 key 规则]))
    ('幼儿', '幼儿数学', (0, -320), [
        ('数与数感', ['k_count', 'k_compare', 'k_equal', 'k_sort', 'k_pattern', 'k_split']),
        ('加减运算', ['k_add', 'k_sub', 'k_make10']),
        ('图形与空间', ['k_shapes', 'k_3d', 'k_spatial']),
        ('时间货币与测量', ['k_clock', 'k_money', 'k_measure']),
    ]),
    ('小学', '小学数学', (-180, -640), [
        ('数的认识与加减', ['p_place', 'p_big_', 'p_approx_round', 'p_negative_intro', 'p_add_sub100', 'p_add_vertical', 'p_sub_vertical', 'p_add1000']),
        ('乘除法与运算定律', ['p_mult_', 'p_div_', 'p_ops_', 'p_mul_', 'p_remainder', 'p_mixed_ops', 'p_bracket', 'p_simple_calc', 'p_estimate']),
        ('因数倍数与分数', ['p_factor', 'p_multiple', 'p_prime', 'p_gcd', 'p_lcm', 'p_frac_', 'p_reduce', 'p_common_denom', 'p_reciprocal']),
        ('小数比与百分数', ['p_decimal_', 'p_repeating', 'p_ratio', 'p_proportion', 'p_solve_proportion', 'p_direct_prop', 'p_inverse_prop', 'p_scale', 'p_percent', 'p_discount', 'p_interest_tax']),
        ('式与方程', ['p_letter', 'p_eq_prop', 'p_simple_eq', 'p_logic_puzzle', 'p_pairing', 'p_chicken_rabbit', 'p_planting']),
        ('图形与几何', ['g_']),
        ('统计与概率', ['s_']),
    ]),
    ('初中', '初中数学', (0, -960), [
        ('有理数与实数', ['j_neg_', 'j_rational_', 'j_numberline', 'j_opposite', 'j_absolute_', 'j_power_', 'j_mixed_rational', 'j_sci_notation', 'j_approx_eff', 'j_sqrt_', 'j_square_root', 'j_cube_root', 'j_real', 'j_radical_', 'j_rationalize', 'j_int_exp']),
        ('整式与因式分解', ['j_monomial', 'j_polynomial', 'j_poly_', 'j_like_terms', 'j_combine_terms', 'j_bracket', 'j_exp_', 'j_mul_', 'j_square_diff', 'j_perfect_square', 'j_div_poly', 'j_factor']),
        ('分式', ['j_frac_alg', 'j_frac_basic_prop', 'j_frac_common_denom', 'j_frac_mul', 'j_frac_div', 'j_frac_power', 'j_frac_mul_div', 'j_frac_add_same', 'j_frac_add_diff', 'j_frac_add_sub']),
        ('坐标系与函数', ['j_coord', 'j_point_coord', 'j_point_move', 'j_quadrant', 'j_function_', 'j_linear_fn', 'j_undetermined', 'j_inverse_fn', 'j_quad_fn_', 'j_fn_ineq']),
        ('方程与不等式', ['j_linear_', 'j_ineq_', 'j_system_', 'j_substitution', 'j_elimination', 'j_frac_eq', 'j_quad_eq_', 'j_quad_sqrt_solve', 'j_quad_complete', 'j_quad_formula', 'j_quad_factor_solve', 'j_discriminant', 'j_vieta', 'j_quad_app']),
        ('三角形与全等', ['j_intersect', 'j_vertical_angles', 'j_adjacent_supp', 'j_perpendicular', 'j_parallel_', 'j_proposition', 'j_proof_method', 'j_tri_side', 'j_tri_angle_sum', 'j_tri_outer', 'j_polygon_angle', 'j_congruent', 'j_angle_bisector', 'j_perp_bisector', 'j_isosceles', 'j_equilateral', 'j_rt_triangle', 'j_pythagoras', 'j_construction']),
        ('四边形相似与三角函数', ['j_parallelogram', 'j_rectangle', 'j_rhombus', 'j_square', 'j_trapezoid', 'j_tri_median', 'j_midline_app', 'j_similar', 'j_homothety', 'j_rt_trig', 'j_special_angle', 'j_trig_relation', 'j_rt_solve', 'j_trig_app']),
        ('圆与投影视图', ['j_circle_', 'j_perp_chord', 'j_central_angle', 'j_inscribed_angle', 'j_point_circle_pos', 'j_triangle_circumcircle', 'j_line_circle_pos', 'j_tangent', 'j_triangle_incircle', 'j_arc_sector', 'j_cone_side', 'j_regular_polygon', 'j_projection', 'j_three_view']),
        ('统计与概率', ['j_stats_', 'j_median', 'j_mode', 'j_variance', 'j_std', 'j_frequency', 'j_freq_hist', 'j_sampling', 'j_sample_estimate', 'j_prob_', 'j_freq_prob']),
    ]),
    ('高中', '高中数学', (180, -1280), [
        ('集合与不等式', ['h_set_', 'h_logic_', 'h_quantifier', 'h_condition', 'h_ineq', 'h_quad_ineq', 'h_frac_ineq', 'h_abs_ineq', 'h_basic_ineq', 'h_linear_plan']),
        ('函数与指对幂', ['h_fn_', 'h_exp', 'h_log', 'h_power_fn']),
        ('三角函数与解三角形', ['h_angle', 'h_radian', 'h_arc_length', 'h_sector_radian', 'h_trig_', 'h_sine_rule', 'h_cosine_rule', 'h_tri_area_formula', 'h_tri_solve']),
        ('数列', ['h_seq_', 'h_arith_', 'h_geo_', 'h_induction']),
        ('平面向量与复数', ['h_vector_', 'h_complex']),
        ('立体几何', ['h_space_', 'h_line_plane_', 'h_plane_parallel', 'h_plane_perp', 'h_dihedral']),
        ('解析几何', ['h_line_', 'h_distance_', 'h_circle_', 'h_tangent_line', 'h_ellipse', 'h_hyperbola', 'h_parabola', 'h_conic', 'h_chord', 'h_midpoint_chord', 'h_param_eq', 'h_polar']),
        ('计数概率与统计', ['h_count_', 'h_permutation', 'h_combination', 'h_binomial', 'h_classical_prob', 'h_prob_add', 'h_cond_prob', 'h_independent', 'h_random_var', 'h_distribution_list', 'h_expectation_discrete', 'h_variance_discrete', 'h_hyper', 'h_normal_dist', 'h_sampling', 'h_freq_hist', 'h_stats_num', 'h_regression', 'h_indep_test']),
        ('导数积分与建模', ['h_deriv', 'h_derivative', 'h_integral', 'h_math_model']),
    ]),
    ('大学', '大学数学', (0, -1600), [
        ('极限与连续', ['u_seq_', 'u_fn_limit', 'u_infinitesimal', 'u_limit_', 'u_equivalent', 'u_continuity', 'u_discontinuity', 'u_composite_continuity', 'u_closed_continuous', 'u_ivt', 'u_uniform_continuity']),
        ('导数与微分', ['u_deriv', 'u_derivative', 'u_higher_deriv', 'u_implicit_param', 'u_differential', 'u_rolle', 'u_lagrange', 'u_cauchy_mvt', 'u_lhopital', 'u_taylor', 'u_maclaurin', 'u_curve_']),
        ('积分学', ['u_indefinite', 'u_basic_integrals', 'u_substitution', 'u_by_parts', 'u_rational_integral', 'u_trig_integral', 'u_radical_integral', 'u_definite', 'u_def_', 'u_ftc', 'u_improper', 'u_integral_mean', 'u_area_curve', 'u_volume_solid', 'u_arc_length_int', 'u_physics_apply']),
        ('微分方程与级数', ['u_ode_', 'u_series_', 'u_fourier']),
        ('多元微积分与场论', ['u_planar_topology', 'u_multivar_', 'u_partial', 'u_chain_multivar', 'u_implicit_multivar', 'u_tangent_plane', 'u_directional', 'u_hessian', 'u_lagrange_mult', 'u_double_', 'u_triple_int', 'u_coord_transform', 'u_multiple_app', 'u_line_int', 'u_surface_int', 'u_green', 'u_gauss', 'u_stokes', 'u_field', 'u_pde']),
        ('复变函数', ['u_complex', 'u_analytic', 'u_cauchy_formula', 'u_residue']),
        ('线性代数', ['u_matrix', 'u_det', 'u_elementary', 'u_linear_', 'u_vector_', 'u_inner_product', 'u_orthogonal', 'u_gram_schmidt', 'u_orth_matrix', 'u_linear_transform', 'u_eigen', 'u_similar_diag', 'u_real_sym', 'u_quad_form', 'u_positive_def']),
        ('概率论与数理统计', ['u_prob_', 'u_cond_prob', 'u_indep_event', 'u_cond_full', 'u_bayes', 'u_rv', 'u_dist_fn', 'u_bernoulli', 'u_binomial_u', 'u_poisson', 'u_geometric', 'u_uniform', 'u_exponential', 'u_normal', 'u_marginal', 'u_conditional_dist', 'u_indep_rv', 'u_expectation', 'u_variance', 'u_covariance', 'u_corr', 'u_moment', 'u_chebyshev', 'u_lln', 'u_clt', 'u_sampling_dist', 'u_chi_square', 'u_t_dist', 'u_f_dist', 'u_point_est', 'u_mle', 'u_interval_est', 'u_hyp_test', 'u_regression', 'u_anova']),
        ('离散数学与数学基础', ['u_logic_', 'u_set_theory', 'u_relation', 'u_equiv_relation', 'u_partial_order', 'u_count_basic', 'u_pigeonhole', 'u_inclusion_excl', 'u_recurrence', 'u_generating_fn', 'u_graph_', 'u_number_', 'u_group', 'u_subgroup', 'u_ring', 'u_ring_field', 'u_poly_ring', 'u_metric_space', 'u_topology_basic', 'u_continuous_map', 'u_connected', 'u_compact', 'u_num_', 'u_interpolation', 'u_optimization', 'u_math_model_adv']),
    ]),
]


def match_rule(key, rule):
    if key == rule:
        return True
    return len(rule) > 1 and key.startswith(rule)


def collect_points():
    points = {}
    order = []
    for stage, items in [('幼儿', K), ('小学', P), ('初中', J), ('高中', H), ('大学', U)]:
        for key, name, prereqs in items:
            if key in points:
                raise ValueError('知识点 key 重复: ' + key)
            points[key] = {'key': key, 'name': name, 'prereqs': list(prereqs), 'stage': stage}
            order.append(key)
    return points, order


def assign_chapters(points, order):
    stage_keys = {}
    for stage, _, _, _ in STAGE_DEFS:
        stage_keys[stage] = [k for k in order if points[k]['stage'] == stage]
    key_to_stage = {}
    key_to_chapter = {}
    chapters = {}  # stage -> list of {'title','keys'}
    for stage, _, _, rules in STAGE_DEFS:
        chap_list = [{'title': title, 'keys': []} for title, _ in rules]
        chapters[stage] = chap_list
        for k in stage_keys[stage]:
            found = -1
            for i, (_, pats) in enumerate(rules):
                if any(match_rule(k, p) for p in pats):
                    found = i
                    break
            if found < 0:
                raise ValueError(f'知识点 {k}（{points[k]["name"]}，{stage}）没有匹配到章节')
            chap_list[found]['keys'].append(k)
            key_to_chapter[k] = found
            key_to_stage[k] = stage
        for i, c in enumerate(chap_list):
            if not c['keys']:
                print(f'警告：章节「{stage} / {c["title"]}」为空')
    return chapters, key_to_chapter, key_to_stage


def mini_levels(keys, intra_parents):
    """按章节内前置依赖分层（最长路径），返回 key -> level（从 1 开始）。"""
    level = {}
    visiting = set()

    def dfs(k):
        if k in level:
            return level[k]
        if k in visiting:
            raise ValueError('章节内依赖出现环: ' + k)
        visiting.add(k)
        ps = [p for p in intra_parents.get(k, []) if p in keys]
        lv = 1 if not ps else 1 + max(dfs(p) for p in ps)
        visiting.discard(k)
        level[k] = lv
        return lv

    for k in keys:
        dfs(k)
    return level


def build_organized_tree():
    points, order = collect_points()
    chapters, key_to_chapter, key_to_stage = assign_chapters(points, order)

    node_seq = 1
    def new_id():
        nonlocal node_seq
        nid = node_seq
        node_seq += 1
        return nid

    root_id = new_id()
    stage_ids = {}
    stage_prev = root_id
    stage_positions = {}
    for stage, title, pos, _ in STAGE_DEFS:
        sid = new_id()
        stage_ids[stage] = sid
        stage_positions[stage] = pos
    chapter_ids = {}
    for stage, _, _, rules in STAGE_DEFS:
        for i, c in enumerate(chapters[stage]):
            chapter_ids[(stage, i)] = new_id()
    point_ids = {k: new_id() for k in order}

    # 章节级同阶段依赖：只连接同一阶段中排在更前面的章节，保证无环
    chapter_parents = {}
    chapter_order_titles = {}
    for stage, _, _, _ in STAGE_DEFS:
        for i, c in enumerate(chapters[stage]):
            deps = set()
            for k in c['keys']:
                for p in points[k]['prereqs']:
                    if p not in points:
                        continue
                    if key_to_stage.get(p) == stage:
                        pj = key_to_chapter[p]
                        if pj < i:
                            deps.add(pj)
            chapter_parents[(stage, i)] = sorted(deps)
            chapter_order_titles[(stage, i)] = c['title']

    layers = []
    nodes = []

    # ---- 主树层 ----
    root_layer_id = 0
    root_layer_nodes = [root_id]
    root_node = {
        'id': root_id, 'name': '数学启蒙', 'x': 0, 'y': 0,
        'prof': 0, 'enough': True, 'color': '#f5f8ff',
        'parents': [], 'actions': [], 'sizeKind': 'skill',
        'isPack': False, 'packLayerId': None, 'isContainer': True,
    }
    nodes.append(root_node)
    prev_stage_id = root_id
    for stage, title, (sx, sy), _ in STAGE_DEFS:
        sid = stage_ids[stage]
        root_layer_nodes.append(sid)
        nodes.append({
            'id': sid, 'name': title, 'x': sx, 'y': sy,
            'prof': 0, 'enough': True, 'color': STAGE_COLORS[stage],
            'parents': [prev_stage_id], 'actions': [], 'sizeKind': 'skill',
            'isPack': False, 'packLayerId': None, 'isContainer': True,
        })
        prev_stage_id = sid
    layers.append({
        'id': root_layer_id, 'depth': 0, 'parentLayerId': None, 'anchorId': None,
        'crumbName': None, 'isPackLayer': False, 'ownerId': None,
        'nodeIds': root_layer_nodes, 'redirects': [],
        'cam': None, 'camT': None, 'camLog': 0,
    })

    next_layer_id = 1
    for stage, title, (ax, ay), _ in STAGE_DEFS:
        sid = stage_ids[stage]
        color = STAGE_COLORS[stage]
        stage_layer_id = next_layer_id
        next_layer_id += 1
        chap_list = chapters[stage]

        # 章节采用整齐的网格排布（最多 3 列），整体简洁易读；阶段节点在下方
        n_ch = len(chap_list)
        cols = 3 if n_ch > 4 else 2
        chap_positions = {}
        for i in range(n_ch):
            row = i // cols
            col = i % cols
            row_count = min(cols, n_ch - row * cols)
            cx = ax + (col - (row_count - 1) / 2.0) * 280
            cy = ay - 270 - row * 260
            chap_positions[i] = (cx, cy)

        stage_layer_nodes = [sid]
        for i, c in enumerate(chap_list):
            cid = chapter_ids[(stage, i)]
            cx, cy = chap_positions[i]
            deps = chapter_parents[(stage, i)]
            parents = [chapter_ids[(stage, j)] for j in deps] if deps else [sid]
            stage_layer_nodes.append(cid)
            nodes.append({
                'id': cid, 'name': c['title'], 'x': round(cx, 2), 'y': round(cy, 2),
                'prof': 0, 'enough': True, 'color': color,
                'parents': parents, 'actions': [], 'sizeKind': 'skill',
                'isPack': False, 'packLayerId': None, 'isContainer': True,
            })

            # 章节内部层
            keys = c['keys']
            key_set = set(keys)
            intra = {k: [p for p in points[k]['prereqs'] if p in key_set] for k in keys}
            plevels = mini_levels(keys, intra)
            p_by_level = {}
            for k in keys:
                p_by_level.setdefault(plevels[k], []).append(k)
            p_positions = {}
            for lv, ks in p_by_level.items():
                # 同一层按父节点平均 x 排序，再等距展开
                def bary(k):
                    ps = [p_positions[p][0] for p in intra[k] if p in p_positions]
                    return sum(ps) / len(ps) if ps else cx
                ks.sort(key=lambda k: (bary(k), order.index(k)))
                n = len(ks)
                for slot, k in enumerate(ks):
                    px = cx + (slot - (n - 1) / 2.0) * 200
                    py = cy - lv * 192
                    p_positions[k] = (px, py)
            chapter_layer_id = next_layer_id
            next_layer_id += 1
            chapter_layer_nodes = [cid]
            for k in keys:
                pid = point_ids[k]
                pt = points[k]
                px, py = p_positions[k]
                chapter_layer_nodes.append(pid)
                nodes.append({
                    'id': pid, 'name': pt['name'], 'x': round(px, 2), 'y': round(py, 2),
                    'prof': 0, 'enough': False, 'color': color,
                    'parents': [point_ids[p] for p in pt['prereqs'] if p in point_ids],
                    'actions': [], 'sizeKind': 'sub',
                    'isPack': False, 'packLayerId': None, 'isContainer': False,
                })
            layers.append({
                'id': chapter_layer_id, 'depth': 2, 'parentLayerId': stage_layer_id,
                'anchorId': cid, 'crumbName': None, 'isPackLayer': False, 'ownerId': None,
                'nodeIds': chapter_layer_nodes, 'redirects': [],
                'cam': None, 'camT': None, 'camLog': 0,
            })

        layers.append({
            'id': stage_layer_id, 'depth': 1, 'parentLayerId': root_layer_id,
            'anchorId': sid, 'crumbName': None, 'isPackLayer': False, 'ownerId': None,
            'nodeIds': stage_layer_nodes, 'redirects': [],
            'cam': None, 'camT': None, 'camLog': 0,
        })

    data = {'version': 1, 'savedAt': 0, 'nodes': nodes, 'layers': layers, 'stack': [0]}
    validate_tree_json(data)
    return data, points, chapters, layers


def summarize(data, points, chapters, layers):
    print('知识点节点:', len(points))
    print('节点总数（含阶段与章节容器）:', len(data['nodes']))
    print('层级总数:', len(layers), '（主树 1 + 阶段 %d + 章节 %d）' % (
        len(STAGE_DEFS), sum(len(chapters[s]) for s, _, _, _ in STAGE_DEFS)))
    for stage, title, _, _ in STAGE_DEFS:
        print(f'  {title}: {len(chapters[stage])} 章 / {sum(len(c["keys"]) for c in chapters[stage])} 个知识点')
    # 自检：每个原始知识点恰好出现一次
    seen = {}
    for L in layers:
        if L['depth'] == 2:
            for nid in L['nodeIds'][1:]:
                seen[nid] = seen.get(nid, 0) + 1
    if len(seen) != len(points) or any(v != 1 for v in seen.values()):
        raise AssertionError('知识点收录自检失败：存在遗漏或重复')
    print('自检通过：全部知识点均恰好收录一次')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, '..', 'trees', 'math-organized-edition.json'))
    ap.add_argument('--import', dest='do_import', action='store_true')
    ap.add_argument('--activate', action='store_true')
    ap.add_argument('--url', default='http://127.0.0.1:8773')
    args = ap.parse_args()

    data, points, chapters, layers = build_organized_tree()
    summarize(data, points, chapters, layers)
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
