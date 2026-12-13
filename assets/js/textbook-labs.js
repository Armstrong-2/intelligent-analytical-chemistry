/* Original teaching simulations. No student data leaves the browser.
 * All numerical figures below are synthetic illustrations, not published measurements.
 */
(function (global) {
  'use strict';
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  var mean = function (x) { return x.reduce(function (s, v) { return s + v; }, 0) / x.length; };
  var rmse = function (x, y) { return Math.sqrt(mean(x.map(function (v, i) { return Math.pow(v - y[i], 2); }))); };
  var gauss = function (x, c, s) { return Math.exp(-0.5 * Math.pow((x - c) / s, 2)); };
  var grid = function (n, a, b, f) { return Array.from({ length: n }, function (_, i) { var x = a + (b - a) * i / (n - 1); return [x, f(x, i)]; }); };
  var fmt = function (x) { return Number.isFinite(x) ? Number(x.toPrecision(4)).toString() : '不适用'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  function ctl(key, label, min, max, step, value) { return { key: key, label: label, min: min, max: max, step: step, value: value }; }
  function line(label, points) { return { label: label, points: points }; }
  function solve(A, b) {
    var n = b.length, m = A.map(function (r, i) { return r.slice().concat([b[i]]); });
    for (var k = 0; k < n; k++) { var best = k; for (var j = k + 1; j < n; j++) if (Math.abs(m[j][k]) > Math.abs(m[best][k])) best = j; var tmp = m[k]; m[k] = m[best]; m[best] = tmp; var d = m[k][k]; if (Math.abs(d) < 1e-12) throw new Error('Singular system'); for (var c = k; c <= n; c++) m[k][c] /= d; for (var i = 0; i < n; i++) if (i !== k) { var a = m[i][k]; for (var q = k; q <= n; q++) m[i][q] -= a * m[k][q]; } }
    return m.map(function (r) { return r[n]; });
  }
  var models = {
    calibration: {
      title: '响应不等于浓度', x: '浓度 / mmol·L⁻¹', y: '吸光度',
      controls: [ctl('gain', '基质引起的响应倍率', 0.5, 1.5, 0.05, 1), ctl('offset', '空白偏移', 0, 0.5, 0.01, 0.1)],
      run: function (p) { var c = 3, y = 0.2 * p.gain * c + p.offset; return { series: [line('原校准', grid(41, 0, 5, function (x) { return 0.2 * x; })), line('实际响应', grid(41, 0, 5, function (x) { return 0.2 * p.gain * x + p.offset; }))], metrics: [['真实浓度', c], ['沿用原曲线的预测', y / 0.2], ['浓度偏差', y / 0.2 - c]], note: '截距偏移和灵敏度改变会产生不同的误差结构。此处线性响应为教学假设，不能代替实际基质验证。' }; }
    },
    sampling: {
      title: '扫描次数与独立样品', x: '每份样品的重复次数', y: '均值的相对标准误',
      controls: [ctl('samples', '独立样品数', 2, 40, 1, 8), ctl('rho', '同一样品内相关系数', 0, 0.95, 0.05, 0.7)],
      run: function (p) { return { series: [line('忽略相关性', grid(30, 1, 30, function (m) { return 1 / Math.sqrt(p.samples * m); })), line('考虑相关性', grid(30, 1, 30, function (m) { return Math.sqrt((1 + (m - 1) * p.rho) / (p.samples * m)); }))], metrics: [['10次重复时总记录数', p.samples * 10], ['均值方差对应的有效样本量', p.samples * 10 / (1 + 9 * p.rho)]], note: '有效样本量公式来自等大簇、等相关的简化方差模型，不是模型泛化能力或自由度的通用公式。增加独立取样与增加技术重复不能互换。' }; }
    },
    signal: {
      title: '降噪也会改变峰形', x: '波长 / nm', y: '相对信号',
      controls: [ctl('window', '移动平均窗口 / 点', 1, 21, 2, 3), ctl('noise', '噪声幅度', 0, 0.4, 0.02, 0.12)],
      run: function (p) { var clean = grid(121, 400, 700, function (x) { return gauss(x, 510, 9) + 0.7 * gauss(x, 610, 22); }); var raw = clean.map(function (a, i) { return [a[0], a[1] + p.noise * (Math.sin(i * 2.3) + 0.5 * Math.sin(i * 5.1))]; }); var r = Math.floor(p.window / 2); var smooth = raw.map(function (a, i) { return [a[0], mean(raw.slice(Math.max(0, i - r), Math.min(raw.length, i + r + 1)).map(function (v) { return v[1]; }))]; }); return { series: [line('无噪声真值', clean), line('含噪观测', raw), line('平滑后', smooth)], metrics: [['平滑后RMSE', rmse(smooth.map(function (v) { return v[1]; }), clean.map(function (v) { return v[1]; }))], ['窄峰峰高', smooth[44][1]]], note: '这里演示移动平均，不是Savitzky–Golay。比较峰高、峰宽与重构误差，不能只看曲线是否光滑。' }; }
    },
    matrix: {
      title: '秩、求逆与病态反演',
      controls: [ctl('delta', '第二列的独立变化 δ', 0, 1, 0.005, 0.2), ctl('error', '观测扰动 ε', 0, 0.1, 0.001, 0.01)],
      run: function (p) { var d = p.delta, det = d, invertible = d > 1e-10; var c2 = invertible ? 1 + p.error / d : NaN; var c1 = invertible ? 1 - p.error / d : NaN; return { matrix: [[1, 1], [1, 1 + d]], metrics: [['det(X)', det], ['代数秩', invertible ? 2 : 1], ['反演 c₁', c1], ['反演 c₂', c2]], note: '设真实浓度为(1,1)，观测为(2,2+δ+ε)。δ趋近0时，两列接近共线，微小观测扰动引起浓度大幅变化；δ=0时不能用普通逆。含噪数据的有效秩还取决于噪声与阈值，不能直接等同于组分数。' }; }
    },
    pca: {
      title: '投影方向决定保留的方差', x: '投影坐标', y: '样本编号',
      controls: [ctl('angle', '投影方向 / 度', 0, 180, 1, 30), ctl('ratio', '第二方向的变化尺度', 0.1, 1, 0.05, 0.25)],
      run: function (p) { var a = p.angle * Math.PI / 180, base = Math.PI / 6; var vals = Array.from({ length: 48 }, function (_, i) { var u = 2 * Math.sin(i * 1.7), v = p.ratio * Math.cos(i * 2.4); var x = u * Math.cos(base) - v * Math.sin(base), y = u * Math.sin(base) + v * Math.cos(base); return x * Math.cos(a) + y * Math.sin(a); }); var m = mean(vals); return { series: [line('样品投影', vals.map(function (v, i) { return [v, i]; }))], scatter: true, metrics: [['投影方差', mean(vals.map(function (v) { return (v - m) * (v - m); }))]], note: '这是二维合成样本的方向投影。PCA寻找X方差大的方向，不读取目标标签y；方差最大不等于最适合预测浓度或类别。' }; }
    },
    regression: {
      title: '相关变量与岭惩罚', x: '真实响应', y: '测试集预测',
      controls: [ctl('lambda', '岭惩罚 λ', 0, 20, 0.2, 1), ctl('corr', '两个输入的相关程度', 0.1, 0.999, 0.001, 0.97)],
      run: function (p) { var train = Array.from({ length: 40 }, function (_, i) { var x = Math.sin(i * 1.4), z = p.corr * x + Math.sqrt(1 - p.corr * p.corr) * Math.cos(i * 2.1); return [x, z, 2 * x - z + 0.2 * Math.sin(i * 4.1)]; }); var a = p.lambda, b = 0, d = p.lambda, e = 0, f = 0; train.forEach(function (r) { a += r[0] * r[0]; b += r[0] * r[1]; d += r[1] * r[1]; e += r[0] * r[2]; f += r[1] * r[2]; }); var det = a * d - b * b, w1 = (d * e - b * f) / det, w2 = (a * f - b * e) / det; var truth = [], pred = []; for (var i = 0; i < 45; i++) { var x = Math.sin(i * 1.9), z = Math.cos(i * 0.8); truth.push(2 * x - z); pred.push(w1 * x + w2 * z); } return { series: [line('测试预测', truth.map(function (v, i) { return [v, pred[i]]; })), line('理想线', [[-3, -3], [3, 3]])], scatter: true, metrics: [['系数 w₁', w1], ['系数 w₂', w2], ['分布改变后的RMSE', rmse(pred, truth)]], note: '每次确实求解二维岭回归。测试集打破训练中的强相关，因此检验的是外推压力场景；这里的最优λ不能推广为其他数据的推荐值。' }; }
    },
    classification: {
      title: '阈值改变误报与漏报', x: '判定阈值', y: '比例',
      controls: [ctl('threshold', '阳性判定阈值', 0, 1, 0.02, 0.5), ctl('prevalence', '样本中阳性比例', 0.05, 0.8, 0.05, 0.2)],
      run: function (p) { function count(t) { var tp = 0, fp = 0, fn = 0, tn = 0; for (var i = 0; i < 200; i++) { var yes = i < Math.round(p.prevalence * 200); var score = clamp((yes ? 0.63 : 0.34) + 0.32 * Math.sin(i * 1.8), 0, 1); if (yes && score >= t) tp++; else if (!yes && score >= t) fp++; else if (yes) fn++; else tn++; } return { tp: tp, fp: fp, fn: fn, tn: tn, precision: tp / (tp + fp || 1), recall: tp / (tp + fn || 1) }; } var c = count(p.threshold); return { series: [line('精确率', grid(51, 0, 1, function (t) { return count(t).precision; })), line('召回率', grid(51, 0, 1, function (t) { return count(t).recall; }))], metrics: [['TP / FP', c.tp + ' / ' + c.fp], ['FN / TN', c.fn + ' / ' + c.tn], ['精确率', c.precision], ['召回率', c.recall]], note: '分数是固定的合成分类器输出，并不宣称经过概率校准。阈值应服务于具体漏检、误报和复检成本。' }; }
    },
    design: {
      title: '交互作用使单因素结论依赖背景', x: '编码因素 A', y: '实验响应',
      controls: [ctl('interaction', '交互系数 βAB', -3, 3, 0.2, 2), ctl('b', '因素B的固定水平', -1, 1, 0.1, 0)],
      run: function (p) { function response(a, b) { return 3 + 1.2 * a + 0.5 * b + p.interaction * a * b; } return { series: [line('B=-1', grid(41, -1, 1, function (a) { return response(a, -1); })), line('B=+1', grid(41, -1, 1, function (a) { return response(a, 1); })), line('当前固定B', grid(41, -1, 1, function (a) { return response(a, p.b); }))], metrics: [['固定B时A的斜率', 1.2 + p.interaction * p.b], ['四角点数', 4]], table: [['A', 'B', 'AB', '响应'], [-1, -1, 1, fmt(response(-1, -1))], [-1, 1, -1, fmt(response(-1, 1))], [1, -1, -1, fmt(response(1, -1))], [1, 1, 1, fmt(response(1, 1))]], note: '四点组成2²全析因设计，能在此模型下区分主效应与AB交互。L4三因素二水平正交表会混杂某些交互，不能把“正交”理解为所有效应都能独立估计。实际实验还需随机化、重复与失拟检验。' }; }
    },
    bayes: {
      title: '检测阳性后的后验概率',
      controls: [ctl('base', '先验阳性率 / %', 0.1, 30, 0.1, 1), ctl('sensitivity', '灵敏度 / %', 80, 99.9, 0.1, 90), ctl('specificity', '特异度 / %', 80, 99.9, 0.1, 95)],
      run: function (p) { var prior = p.base / 100, sensitivity = (p.sensitivity === undefined ? 90 : p.sensitivity) / 100, spec = p.specificity / 100, truePos = prior * sensitivity, falsePos = (1 - prior) * (1 - spec); return { metrics: [['灵敏度', fmt(sensitivity * 100) + '%'], ['P(真实阳性 | 检测阳性)', truePos / (truePos + falsePos)], ['每10000例真阳性', truePos * 10000], ['每10000例假阳性', falsePos * 10000]], note: '后验=灵敏度×先验率 / [灵敏度×先验率+(1−特异度)×(1−先验率)]。本例只演示条件概率，不是临床诊断建议。' }; }
    },
    response: {
      title: '驻点不一定是最大值', x: '编码因素 A', y: '预测响应',
      controls: [ctl('qa', 'A的二次项系数', -2, 2, 0.1, -1), ctl('qb', 'B的二次项系数', -2, 2, 0.1, -1)],
      run: function (p) { var det = 4 * p.qa * p.qb - 0.25, a = NaN, b = NaN, type = 'Hessian奇异，不能据此确定唯一驻点'; if (Math.abs(det) > 1e-9) { a = (-2.4 * p.qb + 0.25) / det; b = (-p.qa + 0.6) / det; type = det < 0 ? '鞍点' : p.qa < 0 ? '局部最大值' : '局部最小值'; } function f(x, y) { return 4 + 1.2 * x + 0.5 * y + p.qa * x * x + p.qb * y * y + 0.5 * x * y; } return { series: [line('B=-1切片', grid(81, -1, 1, function (x) { return f(x, -1); })), line('B=0切片', grid(81, -1, 1, function (x) { return f(x, 0); })), line('B=1切片', grid(81, -1, 1, function (x) { return f(x, 1); }))], metrics: [['Hessian行列式', det], ['驻点类型', type], ['驻点(A,B)', Number.isFinite(a) ? '(' + fmt(a) + ', ' + fmt(b) + ')' : '不适用'], ['驻点在[-1,1]²内', Number.isFinite(a) && Math.abs(a) <= 1 && Math.abs(b) <= 1 ? '是' : '否']], note: '计算二次曲面y=4+1.2A+0.5B+qA·A²+qB·B²+0.5AB的梯度和Hessian。图中是三个B水平的切片，并非完整曲面。驻点在设计域外时，需另行检查边界最优点；实际实验还需确认局部二次近似。' }; }
    },
    hammett: {
      title: 'Hammett斜率连接电子效应与速率', x: '取代基常数 σ', y: 'log₁₀(k/k₀)',
      controls: [ctl('rho', '反应常数 ρ', -5, 5, 0.1, 2), ctl('sigma', '取代基常数 σ', -0.8, 0.8, 0.05, 0.3)],
      run: function (p) { return { series: [line('线性自由能关系', grid(81, -0.8, 0.8, function (x) { return p.rho * x; }))], metrics: [['log₁₀(k/k₀)', p.rho * p.sigma], ['相对速率 k/k₀', Math.pow(10, p.rho * p.sigma)]], note: '计算log₁₀(k/k₀)=ρσ。这里假设处于同一反应系列和相同条件，不能把某个ρ移用于所有反应。斜率改变可能反映机理或速控步骤变化，也可能源于数据或条件不一致。' }; }
    },
    ramansnr: {
      title: '信号、时间与剂量的权衡', x: '积分时间 / s', y: '信噪比（简化模型）',
      controls: [ctl('power', '相对激光功率', 1, 10, 0.5, 3), ctl('time', '积分时间 / s', 1, 30, 1, 10)],
      run: function (p) { function snr(t) { return 100 * p.power * t / Math.sqrt(120 * p.power * t + 100); } return { series: [line('散粒噪声与读出噪声下的SNR', grid(60, 1, 30, snr))], metrics: [['当前SNR', snr(p.time)], ['相对曝光剂量 P×t', p.power * p.time], ['超过教学剂量界限100', p.power * p.time > 100 ? '是' : '否']], note: '设目标计数100Pt、背景20Pt、读出噪声方差100。剂量界限100仅为演示约束，不是实际样品的安全功率。真实样品的漂白、热损伤与饱和可能破坏信号随Pt线性增长的假设。' }; }
    },
    molecule: {
      title: '指纹相似度依赖表示',
      controls: [ctl('shared', '共有的置位比特数', 0, 8, 1, 4), ctl('extra', '候选分子独有的比特数', 0, 8, 1, 2)],
      run: function (p) { var a = 8, b = p.shared + p.extra, union = a + b - p.shared; return { metrics: [['指纹A置位数', a], ['指纹B置位数', b], ['交集 / 并集', p.shared + ' / ' + union], ['Tanimoto相似度', p.shared / union]], table: [['表示统计', '数量'], ['仅A', 8 - p.shared], ['共有', p.shared], ['仅B', p.extra]], note: '这是比特集合示意，不对应某个真实分子或RDKit指纹计算。相似度不能保证立体化学、构象、pKa或生物活性一致，指纹碰撞也可能抬高相似度。' }; }
    },
    ch07Descent: {
      title: '学习率怎样改变每一步', x: '更新步数', y: '参数 w',
      controls: [ctl('eta', '学习率 η', 0, 2.5, 0.1, 2), ctl('steps', '更新步数', 2, 20, 1, 8)],
      run: function (p) {
        var w = 0, path = [[0, w]], steps = Math.round(p.steps);
        for (var i = 1; i <= steps; i++) {
          w -= p.eta * (w - 3);
          path.push([i, w]);
        }
        var trend;
        if (p.eta === 0) trend = '学习率为 0，梯度再大也走不动。';
        else if (p.eta === 1) trend = '第一步正好落在 3，之后梯度为 0。';
        else if (p.eta === 2) trend = '每一步都从 3 的一边跳到另一边，损失一直是 4.5。';
        else if (p.eta > 2) trend = '每走一步，离 3 的距离都会变成上一步的 ' + fmt(p.eta - 1) + ' 倍，损失越来越大。';
        else trend = (p.eta < 1 ? '从左边逐渐靠近 3。' : '每步都跨过 3。') +
          '每次更新后，离 3 的距离缩短到原来的 ' + fmt(100 * Math.abs(1 - p.eta)) + '%。';
        return {
          series: [line('从 0 开始更新', path), line('最低点对应的 w = 3', path.map(function (pt) { return [pt[0], 3]; }))],
          metrics: [['第一步的 w', path[1][1]], ['第二步的 w', path[2][1]], ['最后一步的 w', w], ['最后的损失', (w - 3) ** 2 / 2]],
          note: trend + '这里的损失是 (w − 3)² / 2。换一条损失曲线，能让训练稳定下来的学习率也会变。'
        };
      }
    },
    ch07Transfer: {
      title: '换仪器后，调几个系数', x: '独立标准样品数 n', y: '期望平方误差',
      controls: [ctl('samples', '独立标准样品数 n', 10, 100, 1, 16), ctl('shift', '偏移量 δ', 0, 1, 0.05, 0.5)],
      run: function (p) {
        var n = Math.round(p.samples), d = p.shift;
        // 九个正交方向。未更新的系数保留偏差，每个更新的系数贡献 1/n 的方差。
        var labels = ['冻结编码器', '部分微调', '全部微调'];
        var counts = [1, 3, 9];
        var small = 6 * (d / 3) ** 2;
        var bias2 = [2 * d * d + small, small, 0];
        function risk(j, size) { return bias2[j] + counts[j] / size; }
        var errors = counts.map(function (_, j) { return risk(j, n); });
        var least = Math.min.apply(null, errors);
        var winners = labels.filter(function (_, j) { return Math.abs(errors[j] - least) < 1e-12; });
        var curves = labels.map(function (label, j) {
          return line(label, grid(91, 10, 100, function (size) { return risk(j, size); }));
        });
        var top = Math.max(risk(0, 10), risk(1, 10), risk(2, 10));
        curves.push(line('当前 n = ' + n, [[n, 0], [n, top]]));
        var table = [['方案', '更新系数', '偏差平方和', '方差和']];
        labels.forEach(function (label, j) { table.push([label, counts[j], fmt(bias2[j]), fmt(counts[j] / n)]); });
        return {
          series: curves,
          metrics: labels.map(function (label, j) { return [label + '的误差', errors[j]]; }),
          table: table,
          note: '用 ' + n + ' 份样品时，' + winners.join('和') + '的期望平方误差' + (winners.length > 1 ? '并列最低' : '最低') +
            '，约为 ' + fmt(least) + '。把表中最后两列相加就能核对。这里假设九个方向相互正交，每多调一个系数，总方差就增加 1/n。只调输出头时，另八个系数中有两个偏移 δ，六个偏移 δ/3。部分微调再修正偏移 δ 的两个系数。'
        };
      }
    },
    ch07Coverage: {
      title: '同样多的谱图，测了多少种化合物', x: '累计扫描次数', y: '已测化合物种数',
      controls: [ctl('molecules', '重复方案的化合物种数', 1, 100, 1, 20), ctl('repeats', '每种连续扫描次数', 1, 10, 1, 5)],
      run: function (p) {
        var n = Math.round(p.molecules), k = Math.round(p.repeats), scans = n * k;
        var total = 100, distinct = Math.min(scans, total);
        var repeatFirst = [], newFirst = [];
        for (var i = 0; i <= scans; i++) {
          repeatFirst.push([i, Math.ceil(i / k)]);
          newFirst.push([i, Math.min(i, total)]);
        }
        var comparison;
        if (k === 1) comparison = '每种只扫一次，两条曲线重合。';
        else if (n === total) comparison = '两种安排都测完了清单。先测不同的化合物只需 100 次扫描，连扫方案要到第 ' + (99 * k + 1) + ' 次才测到最后一种。';
        else comparison = '把同一种化合物连扫 ' + k + ' 次，和先测不同的化合物相比，最终少测了 ' + (distinct - n) + ' 种。';
        return {
          series: [line('每种连扫 ' + k + ' 次', repeatFirst), line('先测不同的化合物', newFirst)],
          metrics: [['各方案的谱图数', scans], ['重复方案的种数', n], ['重复方案覆盖率 / %', 100 * n / total], ['先测不同物质覆盖率 / %', 100 * distinct / total]],
          note: comparison + '每扫描一次得到一张谱。覆盖率只按这份清单上的 100 种化合物计算。即使全部测过，也不能推断模型在其他分子骨架或新基质上的表现。'
        };
      }
    },
    neural: {
      title: '非线性激活改变可表示的关系', x: '输入 x', y: '网络输出',
      controls: [ctl('bias', 'ReLU转折位置', -2, 2, 0.1, 0), ctl('weight', '组合权重', -2, 2, 0.1, 1)],
      run: function (p) { return { series: [line('线性层', grid(81, -3, 3, function (x) { return p.weight * (x - p.bias); })), line('ReLU层', grid(81, -3, 3, function (x) { return p.weight * Math.max(0, x - p.bias); }))], metrics: [['可训练参数（本例）', 2], ['转折位置', p.bias]], note: '这里只计算一维前向传播，没有执行梯度训练。叠加纯线性层仍是线性映射；激活函数提供表达能力，但泛化仍依赖数据、约束和验证。' }; }
    },
    tree: {
      title: '树的切分产生分段预测', x: '输入特征 x', y: '响应',
      controls: [ctl('split', '切分阈值', -1.5, 1.5, 0.1, 0), ctl('leaves', '是否增加一次右侧切分（0/1）', 0, 1, 1, 0)],
      run: function (p) { var points = grid(41, -2, 2, function (x, i) { return x * x + 0.15 * Math.sin(i * 1.7); }); function group(x) { return x < p.split ? 0 : p.leaves && x >= (p.split + 2) / 2 ? 2 : 1; } var means = [0, 1, 2].map(function (g) { var ys = points.filter(function (a) { return group(a[0]) === g; }).map(function (a) { return a[1]; }); return ys.length ? mean(ys) : 0; }); var pred = function (x) { return means[group(x)]; }; return { series: [line('合成观测', points), line('叶节点均值预测', grid(161, -2, 2, pred))], scatter: true, metrics: [['叶节点数', p.leaves ? 3 : 2], ['训练RMSE', rmse(points.map(function (a) { return a[1]; }), points.map(function (a) { return pred(a[0]); }))]], note: '每个叶节点实际计算其中训练响应的均值，切分阈值由你指定，不是在自动训练随机森林。新增切分可以降低训练误差，但深树需要独立数据检查稳定性，树模型也难以超出已有叶均值作平滑外推。' }; }
    },
    recurrent: {
      title: '当前隐状态保留多少过去的信息', x: '时间步 t', y: '输入与隐状态',
      controls: [ctl('memory', '递归权重 a', 0, 0.99, 0.01, 0.8), ctl('input', '输入权重 b', 0.1, 2, 0.1, 0.5)],
      run: function (p) { var h = 0, hs = [], us = []; for (var t = 0; t <= 40; t++) { var u = t >= 5 && t <= 10 ? 1 : 0; h = Math.tanh(p.memory * h + p.input * u); us.push([t, u]); hs.push([t, h]); } return { series: [line('短脉冲输入', us), line('隐状态h', hs)], metrics: [['输入结束10步后的h₂₀', hs[20][1]], ['最后一步h₄₀', h]], note: '逐步计算标量递归hₜ=tanh(a·hₜ₋₁+b·uₜ)，初值为0，没有训练RNN或LSTM。递归权重改变记忆衰减，激活饱和也会改变输入敏感性；长程梯度与模型性能不能仅由这条轨迹判断。' }; }
    },
    latent: {
      title: 'VAE中的近似后验与先验', x: '潜变量 z', y: '概率密度',
      controls: [ctl('mu', 'q(z|x)的均值 μ', -3, 3, 0.1, 1), ctl('sigma', 'q(z|x)的标准差 σ', 0.1, 2, 0.1, 0.5)],
      run: function (p) { return { series: [line('标准正态先验p(z)', grid(161, -6, 6, function (z) { return gauss(z, 0, 1) / Math.sqrt(2 * Math.PI); })), line('近似后验q(z|x)', grid(161, -6, 6, function (z) { return gauss(z, p.mu, p.sigma) / (p.sigma * Math.sqrt(2 * Math.PI)); }))], metrics: [['KL(q∥p) / nat', 0.5 * (p.mu * p.mu + p.sigma * p.sigma - 1 - Math.log(p.sigma * p.sigma))], ['固定ε=0.5时的z=μ+σε', p.mu + 0.5 * p.sigma]], note: '使用一维高斯q与标准正态p，计算解析KL及重参数化。这里只展示VAE损失中的分布约束，不包含编码器、解码器训练或重建误差；KL最小不意味着化学重建最好。' }; }
    },
    diffusion: {
      title: '前向加噪怎样逐步抹去信号', x: '加噪后的标量 xₜ', y: '条件概率密度',
      controls: [ctl('steps', '加噪步数 t', 1, 100, 1, 20), ctl('beta', '每步噪声比例 β', 0.001, 0.1, 0.001, 0.02)],
      run: function (p) { var abar = Math.pow(1 - p.beta, p.steps), mu = Math.sqrt(abar), sd = Math.sqrt(1 - abar); return { series: [line('q(xₜ|x₀=1)', grid(201, -4, 4, function (x) { return gauss(x, mu, sd) / (sd * Math.sqrt(2 * Math.PI)); })), line('标准正态', grid(201, -4, 4, function (x) { return gauss(x, 0, 1) / Math.sqrt(2 * Math.PI); }))], metrics: [['保留系数 ᾱₜ', abar], ['条件均值 √ᾱₜ', mu], ['条件标准差 √(1−ᾱₜ)', sd]], note: '固定x₀=1并使用恒定β：q(xₜ|x₀)=N(√ᾱₜ·x₀,1−ᾱₜ)，ᾱₜ=(1−β)ᵗ。图为前向条件分布，不是生成样本或反向去噪；从噪声恢复数据还需要学习反向模型。' }; }
    },
    decision: {
      title: '折扣回报决定是否等待额外信息',
      controls: [ctl('gamma', '折扣因子 γ', 0, 1, 0.05, 0.9), ctl('cost', '追加测量的即时成本', 0, 5, 0.2, 2)],
      run: function (p) { var fast = 2, measure = -p.cost + p.gamma * 6; return { metrics: [['直接决策的回报', fast], ['追加测量的回报', measure], ['此模型下较优动作', measure > fast ? '追加测量' : measure < fast ? '直接决策' : '两者相同']], table: [['动作', '即时奖励', '下一步奖励'], ['直接决策', 2, 0], ['追加测量', -p.cost, 6]], note: '这是确定性两步教学任务，按G=r₀+γr₁计算，不训练强化学习策略。奖励数值已归一到同一效用尺度，实际仪器任务须另行定义质量、时间与代价，硬约束不能靠任意负奖励替代。' }; }
    },
    attention: {
      title: '注意力是权重分配，不是机制证明',
      controls: [ctl('score', '第1个键的相似分数', -3, 6, 0.2, 2), ctl('temp', 'softmax温度', 0.2, 3, 0.1, 1)],
      run: function (p) { var z = [p.score, 1, 0], max = Math.max.apply(null, z), e = z.map(function (x) { return Math.exp((x - max) / p.temp); }), total = e.reduce(function (s, x) { return s + x; }, 0), w = e.map(function (x) { return x / total; }), v = [1, -1, 2]; return { metrics: [['权重1', w[0]], ['权重2', w[1]], ['权重3', w[2]], ['加权输出 Σwᵢvᵢ', w.reduce(function (s, x, i) { return s + x * v[i]; }, 0)]], table: [['键', '分数', '值', '注意力权重'], ['K1', p.score, 1, fmt(w[0])], ['K2', 1, -1, fmt(w[1])], ['K3', 0, 2, fmt(w[2])]], note: '温度低时分配更尖锐。真实缩放点积注意力还涉及Q、K、V投影与√d缩放，本例只展开softmax加权步骤；权重不是特征因果贡献。' }; }
    },
    generation: {
      title: '反问题中的观测与先验', x: '光谱坐标 / 任意单位', y: '相对强度',
      controls: [ctl('prior', '先验候选的混合权重', 0, 1, 0.05, 0.5), ctl('noise', '观测噪声幅度', 0, 0.3, 0.02, 0.1)],
      run: function (p) { function a(x) { return gauss(x, 45, 8); } function b(x) { return 0.7 * gauss(x, 40, 7) + 0.6 * gauss(x, 58, 5); } var obs = grid(15, 0, 100, function (x, i) { return a(x) + p.noise * Math.sin(i * 2.1); }); return { series: [line('候选A', grid(101, 0, 100, a)), line('候选B', grid(101, 0, 100, b)), line('先验混合重构', grid(101, 0, 100, function (x) { return p.prior * a(x) + (1 - p.prior) * b(x); })), line('稀疏观测', obs)], metrics: [['混合重构对观测的RMSE', rmse(obs.map(function (v) { return p.prior * a(v[0]) + (1 - p.prior) * b(v[0]); }), obs.map(function (v) { return v[1]; }))]], note: '这是两个候选与稀疏观测的一致性实验，不是运行扩散模型，也不是后验概率采样。好的生成结果还须符合测量算子、非负性、峰面积和独立参照。' }; }
    },
    spectra: {
      title: '杂散光使高吸光度响应压缩', x: '理想吸光度 A', y: '读出吸光度',
      controls: [ctl('stray', '杂散光相对入射光 / %', 0, 5, 0.1, 1), ctl('a', '理想吸光度', 0.1, 4, 0.1, 2)],
      run: function (p) { var stray = p.stray / 100; var observed = function (a) { return -Math.log10((Math.pow(10, -a) + stray) / (1 + stray)); }; return { series: [line('理想响应', grid(81, 0, 4, function (x) { return x; })), line('含杂散光', grid(81, 0, 4, observed))], metrics: [['理想吸光度', p.a], ['读出吸光度', observed(p.a)], ['偏差', observed(p.a) - p.a]], note: '假设杂散光与入射参考采用同一加性比例。高浓度非线性可能来自仪器，也可能来自化学平衡变化；不能一律交给回归器吸收。' }; }
    },
    chromatography: {
      title: '峰间距和峰宽共同决定分离', x: '保留时间 / min', y: '相对检测响应',
      controls: [ctl('distance', '两峰保留时间差 / min', 0.1, 2, 0.05, 0.7), ctl('width', '两峰基线宽度 / min', 0.2, 1.5, 0.05, 0.6)],
      run: function (p) { var s = p.width / 4; return { series: [line('组分1', grid(161, 0, 6, function (x) { return gauss(x, 2, s); })), line('组分2', grid(161, 0, 6, function (x) { return 0.8 * gauss(x, 2 + p.distance, s); })), line('叠加观测', grid(161, 0, 6, function (x) { return gauss(x, 2, s) + 0.8 * gauss(x, 2 + p.distance, s); }))], metrics: [['Rs = 2Δt / (w₁+w₂)', p.distance / p.width]], note: '高斯峰的基线宽度近似取4σ。Rs约1.5是常见基线分离经验，不覆盖不对称峰和巨大浓度比；共洗脱识别还需考察质谱与保留信息。' }; }
    },
    mass: {
      title: '质量准确度与分辨本领不同', x: 'm/z', y: '相对强度',
      controls: [ctl('ppm', '质量偏差 / ppm', -20, 20, 1, 5), ctl('resolution', '分辨本领 m/Δm', 1000, 20000, 500, 5000)],
      run: function (p) { var mass = 300, shifted = mass * (1 + p.ppm * 1e-6), fwhm = mass / p.resolution, sigma = fwhm / 2.355; return { series: [line('有偏移的测量峰', grid(201, 299.8, 300.2, function (x) { return gauss(x, shifted, sigma); })), line('相邻离子', grid(201, 299.8, 300.2, function (x) { return 0.6 * gauss(x, 300.05, sigma); }))], metrics: [['质量偏移 / Da', shifted - mass], ['单峰FWHM / Da', fwhm]], note: 'ppm是峰位置误差的相对量，分辨本领涉及峰宽。很窄的峰也可能整体偏移；精确质量匹配本身不能唯一证明结构。' }; }
    },
    imaging: {
      title: 'PSF把化学分布卷积成图像', x: '空间位置 / μm', y: '相对强度',
      controls: [ctl('sigma', '高斯PSF的σ / μm', 0.1, 1.5, 0.05, 0.5), ctl('distance', '两点间距 / μm', 0.1, 3, 0.1, 1)],
      run: function (p) { return { series: [line('点1成像', grid(161, -4, 4, function (x) { return gauss(x, -p.distance / 2, p.sigma); })), line('点2成像', grid(161, -4, 4, function (x) { return gauss(x, p.distance / 2, p.sigma); })), line('叠加成像', grid(161, -4, 4, function (x) { return gauss(x, -p.distance / 2, p.sigma) + gauss(x, p.distance / 2, p.sigma); }))], metrics: [['单点FWHM / μm', 2.355 * p.sigma], ['间距 / FWHM', p.distance / (2.355 * p.sigma)]], note: '这里使用高斯PSF而非Airy斑，不能据此直接验证Rayleigh判据。像素更小不自动改变光学PSF，计算重建也不能保证恢复未测得的细节。' }; }
    },
    fusion: {
      title: '融合收益取决于误差互补',
      controls: [ctl('rho', '两种模态预测误差的相关系数', -0.8, 1, 0.05, 0.8), ctl('sigma', '各模态误差标准差', 0.1, 2, 0.1, 1)],
      run: function (p) { return { metrics: [['单一模态RMSE', p.sigma], ['等权融合RMSE', p.sigma * Math.sqrt((1 + p.rho) / 2)], ['融合 / 单模态', Math.sqrt((1 + p.rho) / 2)]], note: '假定两模态无偏、误差方差相同、使用等权平均。若误差完全相关，复制信息没有收益；真实融合还受错误配对、尺度差异、缺失和偏差影响。' }; }
    },
    transfer: {
      title: '转移校正针对仪器差异', x: '波数 / cm⁻¹', y: '响应',
      controls: [ctl('gain', '从仪器响应倍率', 0.6, 1.6, 0.05, 1.25), ctl('shift', '从仪器峰位偏移 / cm⁻¹', -20, 20, 1, 8)],
      run: function (p) { var f = function (x) { return gauss(x, 550, 14) + 0.7 * gauss(x, 670, 22); }; return { series: [line('主仪器', grid(161, 450, 750, f)), line('从仪器', grid(161, 450, 750, function (x) { return p.gain * f(x - p.shift); })), line('已知参数的理想校正', grid(161, 450, 750, f))], metrics: [['校正所需增益', 1 / p.gain], ['校正所需轴偏移', -p.shift]], note: '此处直接使用已知增益与位移展示理想校正，不是在训练DS/PDS。真实转移需要同一样品配对测量、估计映射和独立验证；不同化学样品的真实差异不能被强行对齐。' }; }
    },
    uncertainty: {
      title: '区间宽度与覆盖率', x: '标准化预测误差', y: '标准正态密度',
      controls: [ctl('width', '区间半宽 / 预测σ', 0.2, 3.5, 0.1, 1.9), ctl('drift', '部署误差均值漂移 / σ', 0, 2, 0.1, 0)],
      run: function (p) { var n = 1001, sum = 0, total = 0; for (var i = 0; i < n; i++) { var x = -7 + 14 * i / (n - 1), den = gauss(x, p.drift, 1); total += den; if (Math.abs(x) <= p.width) sum += den; } return { series: [line('实际误差密度', grid(141, -5, 5, function (x) { return gauss(x, p.drift, 1) / Math.sqrt(2 * Math.PI); }))], metrics: [['区间总宽 / σ', 2 * p.width], ['当前覆盖率（数值近似）', sum / total]], note: '本例按正态误差积分，不是共形预测算法。共形覆盖保证依赖校准样本与未来样本的交换性等条件，分布漂移后不能照搬原覆盖率。' }; }
    },
    array: {
      title: '重排数组必须保留索引含义',
      controls: [ctl('rows', '目标行数', 1, 6, 1, 3), ctl('cols', '目标列数', 1, 12, 1, 4)],
      run: function (p) { var valid = p.rows * p.cols === 12, r = { metrics: [['原向量元素数', 12], ['目标元素数', p.rows * p.cols], ['能否直接reshape', valid ? '可以' : '不可以']], note: '原始向量按顺序保存0至11，共12个数。只有目标行数×列数=12，才能直接重排。本例不执行Python，展示的是数组形状规则；即使重排合法，也必须核对行、列的物理含义和存储顺序。' }; if (valid) r.matrix = Array.from({ length: p.rows }, function (_, i) { return Array.from({ length: p.cols }, function (_, j) { return i * p.cols + j; }); }); return r; }
    },
    distance: {
      title: '改变单位会改变欧氏邻近关系', x: '变量1', y: '变量2（缩放后）',
      controls: [ctl('scale', '变量2尺度倍率', 0.1, 5, 0.1, 1)],
      run: function (p) { return { series: [line('A', [[0, 0]]), line('B', [[1, 0.2 * p.scale]]), line('C', [[0.2, p.scale]])], scatter: true, metrics: [['A到B距离', Math.hypot(1, 0.2 * p.scale)], ['A到C距离', Math.hypot(0.2, p.scale)]], note: 'A、B、C为二维合成数据，只改变第二个变量的数值尺度，化学对象并未改变。此处演示欧氏距离，不计算马氏距离；后者还涉及协方差估计与求逆稳定性。' }; }
    },
    bayesopt: {
      title: '高斯过程预测与探索利用', x: '编码实验条件', y: '响应 / 任意单位',
      controls: [ctl('length', 'RBF核长度尺度', 0.2, 2, 0.1, 0.8), ctl('beta', 'UCB探索权重 β', 0, 3, 0.1, 1.5)],
      run: function (p) { var xs = [-2, 0, 2], ys = [0.2, 1, 0.3], kernel = function (a, b) { return Math.exp(-0.5 * Math.pow((a - b) / p.length, 2)); }, K = xs.map(function (a, i) { return xs.map(function (b, j) { return kernel(a, b) + (i === j ? 0.04 : 0); }); }), alpha = solve(K, ys); function pred(x) { var k = xs.map(function (a) { return kernel(a, x); }), v = solve(K, k), mu = k.reduce(function (s, a, i) { return s + a * alpha[i]; }, 0), variance = Math.max(0, 1 - k.reduce(function (s, a, i) { return s + a * v[i]; }, 0)); return [mu, Math.sqrt(variance)]; } var best = [-3, -Infinity]; var ucb = grid(101, -3, 3, function (x) { var v = pred(x), score = v[0] + p.beta * v[1]; if (score > best[1]) best = [x, score]; return score; }); return { series: [line('预测均值', grid(101, -3, 3, function (x) { return pred(x)[0]; })), line('均值+βσ', ucb), line('观测点', xs.map(function (x, i) { return [x, ys[i]]; }))], metrics: [['UCB最高分条件', best[0]], ['该处预测标准差', pred(best[0])[1]]], note: '浏览器实际计算3点高斯过程回归，假设零均值、RBF核和观测噪声方差0.04，UCB=μ+βσ。不优化核参数，也不执行真实实验；最高采集分数不保证全局最优。' }; }
    },
    causal: {
      title: '分层关系与混杂后的总体关系',
      controls: [ctl('mix', '处理组中高背景样本比例', 0.1, 0.9, 0.05, 0.2), ctl('effect', '每层中的处理效应', -3, 3, 0.2, 2)],
      run: function (p) { var treated = 10 + p.effect + 10 * p.mix, control = 15; return { metrics: [['两层内处理效应', p.effect], ['混合后均值差', treated - control]], table: [['背景层', '对照均值', '处理均值'], ['低背景', 10, 10 + p.effect], ['高背景', 20, 20 + p.effect], ['按不同比例混合', control, fmt(treated)]], note: '对照组固定各半，处理组背景构成可变。相同分层效应可能在总体中被混杂反转。这里预先设定了数据生成机制；真实因果识别还需可比性、干预或有依据的调整假设。' }; }
    },
    graph: {
      title: '消息传递的感受野与过平滑', x: '链图节点编号', y: '节点特征',
      controls: [ctl('layers', '传播层数', 0, 12, 1, 2), ctl('self', '保留自身特征的权重', 0, 1, 0.1, 0.5)],
      run: function (p) { var f = [1, 0, 0, 0, 0, 0]; for (var k = 0; k < p.layers; k++) f = f.map(function (a, i) { var neighbor = []; if (i) neighbor.push(f[i - 1]); if (i < 5) neighbor.push(f[i + 1]); return p.self * a + (1 - p.self) * mean(neighbor); }); return { series: [line('节点表示', f.map(function (a, i) { return [i + 1, a]; }))], metrics: [['第6节点表示', f[5]], ['最大与最小特征差', Math.max.apply(null, f) - Math.min.apply(null, f)]], note: '六个节点仅组成抽象链图，不表示某个真实分子。每层汇总相邻节点，层数增加可传播更远，也可能使表示趋同。这里没有训练权重，不是完整GNN模型。' }; }
    },
    geometry: {
      title: '旋转不变的距离与等变的方向', x: '坐标x / 任意单位', y: '坐标y / 任意单位',
      controls: [ctl('angle', '整体旋转 / 度', 0, 360, 5, 60), ctl('shift', '整体x平移', -2, 2, 0.1, 0)],
      run: function (p) { var a = p.angle * Math.PI / 180, original = [[0, 0], [1, 0], [1, 1]], rotated = original.map(function (r) { return [r[0] * Math.cos(a) - r[1] * Math.sin(a) + p.shift, r[0] * Math.sin(a) + r[1] * Math.cos(a)]; }); return { series: [line('原几何', original), line('旋转平移后', rotated)], metrics: [['AB距离', Math.hypot(rotated[1][0] - rotated[0][0], rotated[1][1] - rotated[0][1])], ['AB方向x分量', Math.cos(a)], ['AB方向y分量', Math.sin(a)]], note: '三点为抽象几何示意。整体旋转和平移保持距离不变，方向向量随旋转改变。不能据此假定不同构象能量相同，构象变化不是刚体旋转。' }; }
    },
    kalman: {
      title: '预测与测量按不确定度融合', x: '时间步', y: '隐藏状态与估计',
      controls: [ctl('r', '假定测量噪声方差 R', 0.01, 1, 0.01, 0.1), ctl('initial', '初始状态估计偏差', -1, 1, 0.1, 0.6)],
      run: function (p) { var truth = [], obs = [], est = [], x = 1, m = 1 + p.initial, P = 1; for (var i = 0; i < 40; i++) { x = 0.95 * x + 0.1; var y = x + 0.3 * Math.sin(i * 2.1); m = 0.95 * m + 0.1; P = 0.95 * 0.95 * P + 0.01; var K = P / (P + p.r); m += K * (y - m); P *= 1 - K; truth.push([i, x]); obs.push([i, y]); est.push([i, m]); } return { series: [line('隐藏状态', truth), line('观测', obs), line('滤波估计', est)], metrics: [['估计RMSE', rmse(est.map(function (v) { return v[1]; }), truth.map(function (v) { return v[1]; }))], ['末端估计方差P', P]], note: '执行一维线性卡尔曼更新。为了可复算，观测扰动使用固定正弦序列而非随机高斯采样，因此P不能直接当作本演示的频率覆盖保证。R设得小会更信测量，设得大更信预测。' }; }
    },
    retrieval: {
      title: '证据不足时，系统应停止推断',
      controls: [ctl('documents', '可检索的教学文档数', 0, 3, 1, 1), ctl('complete', '补全稀释倍数记录（0否，1是）', 0, 1, 1, 0)],
      run: function (p) { var docs = [['教学标准方法', '校准范围0.1至5.0 mmol/L'], ['教学仪器说明', '吸光度达到2.0时应检查饱和并稀释重测'], ['教学实验记录', '本次吸光度2.3，稀释倍数未记录']]; var visible = docs.slice(0, p.documents); return { metrics: [['已检索文档', p.documents], ['关键记录完整', p.complete ? '是' : '否'], ['可直接报告原读数浓度', '否']], table: [['来源（全部为教学构造）', '记录']].concat(visible), note: p.documents < 3 ? '未取回关键实验记录时，不能把缺失信息当作不存在。这里按固定文档库和规则运行，不调用真实LLM，也没有生成概率分数。' : (p.complete ? '即使补全稀释倍数，原信号已触及设定的饱和检查条件，仍应稀释重测。引用文档只能定位依据，不能代替新测量。' : '已有记录暴露两处问题：需检查饱和，且稀释倍数缺失。应请求补充记录和重测，不能自动编造一个浓度。') }; }
    },
    agent: {
      title: '执行计划受前置条件约束',
      controls: [ctl('stage', '计划推进到第几步', 1, 5, 1, 3), ctl('fault', '是否注入检测器故障（0否，1是）', 0, 1, 1, 0)],
      run: function (p) { var names = ['核对样品与单位', '检查设备与空白', '执行模拟测量', '计算并验证', '决定继续或重测']; var blocked = p.fault && p.stage >= 2; return { metrics: [['计划目标步骤', names[p.stage - 1]], ['系统状态', blocked ? '停止，等待恢复' : '允许推进']], table: [['步骤', '状态']].concat(names.map(function (n, i) { return [n, blocked && i >= 1 ? '故障阻止后续步骤' : (i < p.stage ? '模拟完成' : '等待前置条件')]; })), note: '这是有限状态机教学模型，不会连接仪器或执行化学操作。故障后不能仅修改报告使其看似成功；恢复时需要核对设备状态，避免重复加样等非幂等操作。' }; }
    },
    world: {
      title: '一步误差如何累积为滚动误差', x: '向前滚动步数', y: '归一化状态',
      controls: [ctl('a', '模型估计的动态系数 a', 0.7, 1.15, 0.01, 1), ctl('horizon', '规划时域 / 步', 1, 40, 1, 20)],
      run: function (p) { var truth = grid(p.horizon + 1, 0, p.horizon, function (t) { return Math.pow(0.96, t); }), pred = grid(p.horizon + 1, 0, p.horizon, function (t) { return Math.pow(p.a, t); }); return { series: [line('真实动力学 a=0.96', truth), line('模型滚动', pred)], metrics: [['末端状态偏差', pred[pred.length - 1][1] - truth[truth.length - 1][1]], ['全时域RMSE', rmse(pred.map(function (v) { return v[1]; }), truth.map(function (v) { return v[1]; }))]], note: '这是无控制输入的一维状态模型，用于观察动力学失配；不是完整的世界模型或MPC。闭环控制还需要动作、约束、测量更新和重新规划。' }; }
    }
  };

  function plot(result, model) {
    if (result.matrix) return '<table class="tl-matrix" aria-label="示例矩阵X"><caption>X</caption>' + result.matrix.map(function (row) { return '<tr>' + row.map(function (v) { return '<td>' + esc(fmt(v)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
    if (!result.series) return '';
    var points = [].concat.apply([], result.series.map(function (s) { return s.points; }));
    var xmin = Math.min.apply(null, points.map(function (p) { return p[0]; })), xmax = Math.max.apply(null, points.map(function (p) { return p[0]; })), ymin = Math.min(0, Math.min.apply(null, points.map(function (p) { return p[1]; }))), ymax = Math.max.apply(null, points.map(function (p) { return p[1]; }));
    if (ymax === ymin) ymax = ymin + 1;
    var X = function (x) { return 66 + (x - xmin) / (xmax - xmin || 1) * 588; }, Y = function (y) { return 240 - (y - ymin) / (ymax - ymin) * 210; }, colors = ['#245b89', '#d07824', '#76549a', '#20918b'];
    var paths = result.series.map(function (s, i) { var color = colors[i % colors.length], dots = (result.scatter && (i === 0 || s.points.length === 1)) || /观测点|稀疏观测/.test(s.label); return '<path d="' + s.points.map(function (p, j) { return (j ? 'L' : 'M') + X(p[0]).toFixed(2) + ',' + Y(p[1]).toFixed(2); }).join(' ') + '" fill="none" stroke="' + color + '" stroke-width="2.4"' + (dots ? ' opacity="0"' : '') + '/>' + (dots ? s.points.map(function (p) { return '<circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="3.5" fill="' + color + '"/>'; }).join('') : ''); }).join('');
    return '<svg viewBox="0 0 700 300" role="img" aria-label="' + esc(model.title) + '，合成教学数据"><path d="M66 24V240H660" fill="none" stroke="#8798a7"/><text x="66" y="262">' + esc(fmt(xmin)) + '</text><text x="614" y="262">' + esc(fmt(xmax)) + '</text><text x="7" y="36">' + esc(fmt(ymax)) + '</text><text x="12" y="241">' + esc(fmt(ymin)) + '</text>' + paths + '<text x="350" y="289" text-anchor="middle">' + esc(model.x || '输入') + '</text><text x="70" y="17">' + esc(model.y || '输出') + '</text></svg><p class="tl-legend">' + result.series.map(function (s, i) { return '<span style="--series-color:' + colors[i % colors.length] + '">' + esc(s.label) + '</span>'; }).join('') + '</p>';
  }
  function table(rows) { return '<div class="tl-table-wrap"><table>' + rows.map(function (r, i) { return '<tr>' + r.map(function (c) { return '<' + (i ? 'td' : 'th') + '>' + esc(c) + '</' + (i ? 'td' : 'th') + '>'; }).join('') + '</tr>'; }).join('') + '</table></div>'; }
  function storage(key, value) { try { if (arguments.length === 2) global.localStorage.setItem('iac-textbook-v2:' + key, JSON.stringify(value)); else return JSON.parse(global.localStorage.getItem('iac-textbook-v2:' + key) || 'null'); } catch (_) { return null; } }
  function mountLab(root, config) {
    var model = models[config.mode] || models.calibration, initial = {}, saved = storage(config.id) || {};
    model.controls.forEach(function (c) { initial[c.key] = c.value; });
    var state = Object.assign({}, initial, saved.params || {});
    model.controls.forEach(function (c) { state[c.key] = Number.isFinite(Number(state[c.key])) ? clamp(Number(state[c.key]), c.min, c.max) : c.value; });
    var controls = model.controls.map(function (c) { return '<label>' + esc(c.label) + '<output data-value="' + c.key + '">' + esc(fmt(state[c.key])) + '</output><input aria-label="' + esc(c.label) + '" data-param="' + c.key + '" type="range" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + state[c.key] + '"></label>'; }).join('');
    root.innerHTML = '<div class="tl-header"><strong>动手实验：' + esc(model.title) + '</strong><span>合成教学数据</span></div><p class="tl-question">' + esc(config.question) + '</p><label class="tl-reflection">先写下你的预测<textarea data-predict rows="2" placeholder="改变参数前，预测趋势并说明理由。"></textarea></label><div class="tl-layout"><div class="tl-controls">' + controls + '</div><div data-result aria-live="polite"></div></div><button type="button" data-reveal aria-expanded="false">对照本节推理</button><p data-answer hidden>' + esc(config.answer) + '</p><div class="tl-actions"><button type="button" data-reset>恢复参数</button><button type="button" data-export>下载本次实验记录</button><span data-saved></span></div>';
    root.querySelector('[data-predict]').value = saved.prediction || '';
    function persist() { storage(config.id, { params: state, prediction: root.querySelector('[data-predict]').value, updated: new Date().toISOString() }); root.querySelector('[data-saved]').textContent = '仅保存在本机浏览器'; }
    function draw() { var r = model.run(state); root.querySelector('[data-result]').innerHTML = plot(r, model) + '<dl class="tl-metrics">' + r.metrics.map(function (m) { return '<div><dt>' + esc(m[0]) + '</dt><dd>' + esc(typeof m[1] === 'number' ? fmt(m[1]) : m[1]) + '</dd></div>'; }).join('') + '</dl>' + (r.table ? table(r.table) : '') + '<p class="tl-model-note">' + esc(r.note) + '</p>'; }
    root.addEventListener('input', function (e) { var key = e.target.getAttribute('data-param'); if (key) { state[key] = Number(e.target.value); root.querySelector('[data-value="' + key + '"]').textContent = fmt(state[key]); draw(); } persist(); });
    root.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-reveal')) { var a = root.querySelector('[data-answer]'); a.hidden = !a.hidden; b.setAttribute('aria-expanded', String(!a.hidden)); b.textContent = a.hidden ? '对照本节推理' : '收起推理'; } if (b.hasAttribute('data-reset')) { state = Object.assign({}, initial); model.controls.forEach(function (c) { root.querySelector('[data-param="' + c.key + '"]').value = state[c.key]; root.querySelector('[data-value="' + c.key + '"]').textContent = fmt(state[c.key]); }); draw(); persist(); } if (b.hasAttribute('data-export')) { var report = { section: config.id, title: config.title, model: config.mode, synthetic: true, params: state, result: model.run(state), prediction: root.querySelector('[data-predict]').value, created: new Date().toISOString() }, url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = 'iac-' + config.id + '-experiment.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); } });
    draw();
  }
  function mountRecall(root, c) {
    var saved = storage(c.id) || {};
    root.innerHTML = '<div class="tl-recall-heading">主动回忆：' + esc(c.title) + '</div><p>' + esc(c.question) + '</p><label>你的解释<textarea rows="2" data-response placeholder="先作答，再对照解释。不按字数或关键词自动判分。"></textarea></label><button type="button" data-guide aria-expanded="false">对照关键解释</button><div data-explanation hidden><p>' + esc(c.guide) + '</p><label>自评<select data-self><option value="">尚未自评</option><option value="needs-work">仍有概念不清</option><option value="partial">能解释，但还需例题</option><option value="explain">能独立解释并指出条件</option></select></label></div>';
    root.querySelector('[data-response]').value = saved.response || ''; root.querySelector('[data-self]').value = saved.self || '';
    root.addEventListener('input', function () { storage(c.id, { response: root.querySelector('[data-response]').value, self: root.querySelector('[data-self]').value }); });
    root.querySelector('[data-guide]').onclick = function (e) { var a = root.querySelector('[data-explanation]'); a.hidden = !a.hidden; e.target.setAttribute('aria-expanded', String(!a.hidden)); e.target.textContent = a.hidden ? '对照关键解释' : '收起解释'; };
  }
  function mount() {
    var book = global.IAC_TEXTBOOK_DATA || {};
    document.querySelectorAll('[data-textbook-lab]').forEach(function (root) { if (root.dataset.tlMounted) return; var c = book[root.getAttribute('data-textbook-lab')]; if (c) { root.dataset.tlMounted = 'true'; mountLab(root, c); } });
    document.querySelectorAll('[data-textbook-recall]').forEach(function (root) { if (root.dataset.tlMounted) return; var c = book[root.getAttribute('data-textbook-recall')]; if (c) { root.dataset.tlMounted = 'true'; mountRecall(root, c); } });
  }
  var api = { models: models, mount: mount, rmse: rmse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global.document) { global.IACTextbookLabs = api; global.$docsify = global.$docsify || {}; global.$docsify.plugins = (global.$docsify.plugins || []).concat(function (hook) { hook.doneEach(mount); }); document.addEventListener('DOMContentLoaded', mount); }
}(typeof window !== 'undefined' ? window : globalThis));
