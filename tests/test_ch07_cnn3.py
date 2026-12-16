"""第 7 章案例的离线检查。仅训练与验证的对照测试需要模型依赖。"""
from contextlib import redirect_stdout
import csv
import hashlib
from importlib.util import find_spec
import io
import math
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipFile

EXERCISE = Path(__file__).resolve().parents[1] / "code" / "ch07_cnn3"
sys.path.insert(0, str(EXERCISE))
from roi import DATA, channel_stats, read_splits
from run import (audit_history, check_predictions, classify, confusion,
                 overlap_misses, read_csv, report, scores, verify)
sys.path.pop(0)


class TestCNN3(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with ZipFile(DATA) as archive:
            cls.splits = read_splits(archive, "train", "val", "test")
        cls.truth = {r["sample_id"]: int(r["label"]) for r in cls.splits["test"]}
        cls.rows = read_csv("test_predictions.csv")

    def test_artifact_integrity(self):
        expected = {
            "roi_2770.zip": "dab47bfbc788ba57554a71f01cafbf42eaadfe4b2e04b4229b00a60ec1887fa2",
            "cnn3_epoch33.npz": "a607bf5c44b4e75c6cadfb3b3e12f71f5925008561798a73c555a2398abd8796",
        }
        for name, digest in expected.items():
            self.assertEqual(hashlib.sha256((EXERCISE / name).read_bytes()).hexdigest(), digest)

    def test_splits_and_normalization(self):
        self.assertEqual([len(x) for x in self.splits.values()], [1939, 554, 277])
        with ZipFile(DATA) as archive:
            mean, std = channel_stats(archive)
            self.assertEqual(len(mean), 3)
            self.assertTrue(all(x > 0 for x in std))
            # 即使换了名字，也不能把完全相同的图像分到不同集合。
            hashes = [{hashlib.sha256(archive.read(r["relative_path"])).digest() for r in rows}
                      for rows in self.splits.values()]
            self.assertEqual(len(set.union(*hashes)), sum(map(len, hashes)))

    def test_subset_keeps_the_original_split(self):
        with ZipFile(DATA) as archive:
            def subset(suffix):
                with archive.open(f"manifests/subset600{suffix}.csv") as f:
                    return list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))

            combined = subset("")
            self.assertEqual(len(combined), 600)
            ids = set()
            for name, count in (("train", 420), ("val", 120), ("test", 60)):
                entries = subset("_" + name)
                original = {r["sample_id"]: r for r in self.splits[name]}
                self.assertEqual(len(entries), count)
                for entry in entries:
                    key = entry["sample_id"]
                    self.assertEqual(entry, original[key])
                    ids.add(key)
            self.assertEqual(len(ids), 600)
            self.assertEqual(ids, {r["sample_id"] for r in combined})

    def test_selection_tie_and_early_stop(self):
        rows = read_csv("history.csv")
        selected = audit_history(rows)
        self.assertEqual(len(rows), 34)
        self.assertEqual(selected["epoch"], 33)
        self.assertAlmostEqual(selected["val_accuracy"], 544 / 554)
        ties = [int(r["epoch"]) for r in rows if float(r["val_accuracy"]) == 544 / 554]
        self.assertEqual(ties, [24, 27, 32, 33])
        self.assertEqual(int(rows[-1]["epochs_without_accuracy_improvement"]), 10)
        with self.assertRaises(ValueError):
            audit_history(rows[:-1] + [dict(rows[-1], best_epoch="24")])

    def test_invalid_validation_metrics_rejected_before_selection(self):
        rows = read_csv("history.csv")
        for field, invalid in (("val_accuracy", ("nan", "inf", "-inf", "-0.01", "1.01")),
                               ("val_loss", ("nan", "inf", "-inf", "-0.01"))):
            for value in invalid:
                with self.subTest(field=field, value=value):
                    changed = rows[:-1] + [dict(rows[-1], **{field: value})]
                    with self.assertRaisesRegex(ValueError, f"第 34 轮 {field}"):
                        audit_history(changed)

    @unittest.skipUnless(all(find_spec(pkg) for pkg in ("numpy", "PIL", "torch")),
                         "训练与验证对照需要 NumPy、Pillow 和 PyTorch")
    def test_train_validation_and_test_agree_on_ties(self):
        import torch
        from torch.utils.data import DataLoader, TensorDataset
        sys.path.insert(0, str(EXERCISE))
        try:
            from model import run_epoch
        finally:
            sys.path.pop(0)

        logits = torch.tensor([[0., 0.], [1., 0.], [0., 1.]])
        labels = [classify(pair) for pair in logits.softmax(1).tolist()]
        self.assertEqual(labels, [1, 0, 1])
        loader = DataLoader(TensorDataset(logits, torch.tensor(labels)), batch_size=3)
        # 单位矩阵保持输入分数不变，同一批样本分别经过验证和训练分支。
        model = torch.nn.Linear(2, 2, bias=False)
        torch.nn.init.eye_(model.weight)
        self.assertEqual(run_epoch(model, loader)[1], 1.0)
        optimizer = torch.optim.SGD(model.parameters(), lr=0.001)
        self.assertEqual(run_epoch(model, loader, optimizer)[1], 1.0)

    def test_report_rejects_invalid_model_outputs_before_printing(self):
        for pair in ((float("nan"), float("nan")), (0.0, float("inf")),
                     (-0.1, 1.1), (0.3, 0.6), (1.0,)):
            with self.subTest(pair=pair), redirect_stdout(io.StringIO()) as output:
                with self.assertRaisesRegex(ValueError, "sample"):
                    report({"sample": 0}, {"sample": pair})
                self.assertEqual(output.getvalue(), "")

    def test_test_set_metrics(self):
        probs = check_predictions(reversed(self.rows), self.truth)
        matrix, errors = confusion(self.truth, probs)
        self.assertEqual(matrix, [[179, 1], [4, 93]])
        self.assertEqual(len(errors), 5)
        self.assertEqual(scores(matrix, 1), (93 / 94, 93 / 97, 186 / 191))
        self.assertEqual(scores(matrix, 0), (179 / 183, 179 / 180, 358 / 363))

    def test_error_groups_and_threshold_exercise(self):
        probs = check_predictions(self.rows, self.truth)
        totals, misses = overlap_misses(self.truth, probs)
        focus = "纵向错位强弱双峰"
        self.assertEqual((misses[focus], totals[focus]), (3, 15))
        self.assertEqual((misses.total(), totals.total()), (4, 97))
        self.assertEqual(classify((0.5, 0.5)), 1)
        for cut, expected in ((0.40, [178, 2, 2, 95]), (0.75, [180, 0, 5, 92])):
            matrix = [0] * 4
            for key, (_, p) in probs.items():
                matrix[2 * self.truth[key] + int(p >= cut)] += 1
            self.assertEqual(matrix, expected)
        changed = {key for key, (_, p) in probs.items() if 0.50 <= p < 0.75}
        self.assertEqual(changed, {"single_0914", "overlap_0644"})

    def test_threshold_review_capacity(self):
        probs = check_predictions(self.rows, self.truth)

        def evaluate(cut):
            with patch("run.OVERLAP_THRESHOLD", cut):
                matrix, errors = confusion(self.truth, probs)
            (_, fp), (fn, tp) = matrix
            return matrix, fp + tp, fp + 5 * fn, len(probs) - len(errors)

        # 阈值、混淆矩阵、送审数、误判成本、判对数。
        for cut, matrix, sent, cost, correct in (
            (0.50, [[179, 1], [4, 93]], 94, 21, 272),
            (0.65, [[180, 0], [4, 93]], 93, 20, 273),
            (0.75, [[180, 0], [5, 92]], 92, 25, 272),
        ):
            with self.subTest(cut=cut):
                self.assertEqual(evaluate(cut), (matrix, sent, cost, correct))

        # p >= 阈值时送审。恰好送审 92 张时，阈值要高于第 93 位且不高于第 92 位。
        ranked = sorted(((p, key) for key, (_, p) in probs.items()), reverse=True)
        self.assertEqual(ranked[91:93], [(0.7770174145698547, "overlap_0250"),
                                        (0.6801658868789673, "overlap_0644")])
        upper, lower = ranked[91][0], ranked[92][0]
        for cut, sent in ((lower, 93), (math.nextafter(lower, 1.0), 92),
                          (upper, 92), (math.nextafter(upper, 1.0), 91)):
            with self.subTest(cut=cut):
                self.assertEqual(evaluate(cut)[1], sent)
        steps = [i for i in range(101) if evaluate(i / 100)[1] == 92]
        self.assertEqual(steps, list(range(69, 78)))

    def test_corrupt_predictions_rejected(self):
        rows = self.rows
        bad = [rows[1:], rows + [rows[0]]]
        for change in ({"true_label": "1"}, {"probability_single": "nan"},
                       {"probability_overlap": "0.9"}, {"predicted_label": "1"},
                       {"correct": "0"}):
            bad.append([dict(rows[0], **change)] + rows[1:])
        for records in bad:
            with self.assertRaises(ValueError):
                check_predictions(records, self.truth)

    def test_verify_checks_both_class_and_probability(self):
        ref = {"sample": (0.500001, 0.499999)}
        self.assertEqual(verify(ref, ref), 0.0)
        for output in ({}, {"sample": (0.499999, 0.500001)}, {"sample": (0.8, 0.2)}):
            with self.assertRaises(ValueError):
                verify(ref, output)


if __name__ == "__main__":
    unittest.main()
