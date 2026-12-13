"""第 7 章案例的离线检查，不依赖 PyTorch。"""
import csv
import hashlib
import io
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile

EXERCISE = Path(__file__).resolve().parents[1] / "code" / "ch07_cnn3"
sys.path.insert(0, str(EXERCISE))
from roi import DATA, channel_stats, read_splits
from run import (audit_history, check_predictions, classify, confusion,
                 overlap_misses, read_csv, scores, verify)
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
            "roi_2770.zip": "01dc2e34f7d3ff940c8ae1186844e5bb21a49dc3319d84f0822aef2dc4b857f1",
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
