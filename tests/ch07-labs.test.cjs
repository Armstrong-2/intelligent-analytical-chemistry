const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { models } = require('../assets/js/textbook-labs.js');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const context = { window: {} };
vm.runInNewContext(read('assets/js/textbook-data.js'), context);

// 走教材实际使用的节号映射，以便在小节误接到其他实验时发现问题。
function run(section, params) {
  const { mode } = context.window.IAC_TEXTBOOK_DATA[section];
  const result = models[mode].run(params);
  return { values: result.metrics.map(([, value]) => value), curves: result.series.map(s => s.points) };
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} 与计算值 ${expected} 不符`);
}

test('7.2 学习率为 1 时一步到达极小值，为 2 时在 0 与 6 之间振荡', () => {
  const best = run('7.2', { eta: 1, steps: 2 });
  assert.deepEqual(best.values.slice(0, 4), [3, 3, 3, 0]);
  const cycle = run('7.2', { eta: 2, steps: 5 });
  assert.deepEqual(cycle.curves[0], [[0, 0], [1, 6], [2, 0], [3, 6], [4, 0], [5, 6]]);
  assert.deepEqual(cycle.values.slice(0, 4), [6, 0, 6, 4.5]);
});

test('7.2 用闭式解核对停滞、收敛和发散时的每一步与最终损失', () => {
  const steps = 20;
  for (const eta of [0, 0.4, 1.8, 2.5]) {
    const { values, curves } = run('7.2', { eta, steps });
    assert.equal(curves[0].length, steps + 1);
    // w₀ = 0 时，离极小值的有符号距离为 −3(1−η)ᵗ。
    for (let t = 0; t <= steps; t++) {
      const [step, w] = curves[0][t];
      assert.equal(step, t);
      close(w, 3 - 3 * (1 - eta) ** t);
      assert.deepEqual(curves[1][t], [t, 3]);
    }
    close(values[2], curves[0][steps][1]);
    close(values[3], 4.5 * (1 - eta) ** (2 * steps));
  }
});

function blindRules() {
  const html = read('code/ch07_cnn3/lab.html');
  const script = html.match(/<script\b[^>]*\bid=["']blind-rules["'][^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(script, '找不到样本选择与计分规则');
  return vm.runInNewContext(script[1] + '\n;({ blindCases, blindCost })');
}

test('7.3 放行重叠峰记 5，送审单峰记 1，正确处理不产生额外成本', () => {
  const { blindCost } = blindRules();
  assert.equal(blindCost(1, 0), 5);
  assert.equal(blindCost(0, 1), 1);
  assert.equal(blindCost(0, 0), 0);
  assert.equal(blindCost(1, 1), 0);
});

test('7.3 看图练习使用不同的留出样本，并包含模型漏判的重叠峰', () => {
  const { blindCases } = blindRules();
  const ids = new Set(blindCases.map(item => item.id));
  assert.ok(ids.size >= 3);
  assert.equal(ids.size, blindCases.length);
  const [, ...rows] = read('code/ch07_cnn3/test_predictions.csv').trim().split(/\r?\n/);
  const selected = rows.map(row => row.split(',')).filter(([id]) => ids.has(id));
  assert.equal(selected.length, ids.size);
  assert.ok(selected.some(([, truth]) => truth === '0'));
  assert.ok(selected.some(([, truth, prediction]) => truth === '1' && prediction === '0'));
});

test('7.7 没有域偏移时只剩估计方差，偏移增加后各策略的次序会改变', () => {
  // 16 个独立样品，三种策略分别估计 1、3、9 个系数。
  const cases = [
    [0, [1 / 16, 3 / 16, 9 / 16]],
    [0.25, [11 / 48, 11 / 48, 9 / 16]],
    [0.5, [35 / 48, 17 / 48, 9 / 16]],
    [0.75, [25 / 16, 9 / 16, 9 / 16]],
    [1, [131 / 48, 41 / 48, 9 / 16]],
  ];
  for (const [shift, expected] of cases) {
    const { values, curves } = run('7.7', { samples: 16, shift });
    expected.forEach((error, i) => {
      close(values[i], error);
      close(curves[i].find(([n]) => n === 16)[1], error);
    });
  }
});

test('7.7 增加独立样品只减小方差，冻结产生的偏差仍在', () => {
  const error = samples => run('7.7', { samples, shift: 0.5 }).values;
  const small = error(10), large = error(100);
  for (const [i, parameters] of [1, 3, 9].entries()) {
    close(small[i] - large[i], parameters * (1 / 10 - 1 / 100));
  }
  assert.ok(small[1] < small[0] && small[1] < small[2]);
  assert.ok(large[2] < large[1] && large[2] < large[0]);
});

test('7.8 同为 100 条谱，重复测量与扫描新分子覆盖的种类不同', () => {
  const repeated = run('7.8', { molecules: 20, repeats: 5 });
  const distinct = run('7.8', { molecules: 100, repeats: 1 });
  assert.deepEqual(repeated.values.slice(0, 4), [100, 20, 20, 100]);
  assert.deepEqual(distinct.values.slice(0, 4), [100, 100, 100, 100]);
  assert.deepEqual(repeated.curves[0].slice(4, 7), [[4, 1], [5, 1], [6, 2]]);
  assert.deepEqual(distinct.curves[0], distinct.curves[1]);
});

test('7.8 第一条谱覆盖一种分子，重复扫描不会把覆盖率推到 100% 以上', () => {
  const one = run('7.8', { molecules: 1, repeats: 10 });
  assert.deepEqual(one.values.slice(0, 4), [10, 1, 1, 10]);
  const { curves } = run('7.8', { molecules: 100, repeats: 10 });
  for (const points of curves) {
    assert.deepEqual(points[0], [0, 0]);
    assert.deepEqual(points[1], [1, 1]);
    assert.deepEqual(points.at(-1), [1000, 100]);
    assert.ok(points.every(([, count]) => count >= 0 && count <= 100));
  }
  assert.deepEqual(curves[0][100], [100, 10]);
  assert.deepEqual(curves[1][100], [100, 100]);
});
