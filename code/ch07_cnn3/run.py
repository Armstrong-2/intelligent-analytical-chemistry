"""第 7 章 · 从逐图预测到混淆矩阵。执行 python run.py -h 查看选项。"""
import argparse
import csv
import json
import math
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

from roi import DATA, HERE, NAMES, OVERLAP_THRESHOLD, read_splits, update_selection


def read_csv(name):
    with (HERE / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def audit_history(rows):
    best, stale = None, 0
    for epoch, row in enumerate(rows, 1):
        try:
            current = dict(epoch=epoch, val_accuracy=float(row["val_accuracy"]),
                           val_loss=float(row["val_loss"]))
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"第 {epoch} 轮验证准确率或损失缺失或无法读取") from exc
        best, stale = update_selection(best, current, stale)
        if (int(row["epoch"]) != epoch or int(row["best_epoch"]) != best["epoch"]
                or int(row["epochs_without_accuracy_improvement"]) != stale):
            raise ValueError(f"第 {epoch} 轮选模记录不符")
    return best


def classify(pair, sample_id=""):
    """先核对两类概率，再按与训练、验证相同的阈值判定。"""
    if (len(pair) != 2 or not all(math.isfinite(p) and 0 <= p <= 1 for p in pair)
            or not math.isclose(sum(pair), 1, abs_tol=1e-6)):
        raise ValueError(f"类别概率异常 {sample_id} {pair}")
    return int(pair[1] >= OVERLAP_THRESHOLD)


def check_predictions(rows, truth):
    """按样本编号匹配，避免 CSV 换行序后对错标签。"""
    probs = {}
    for row in rows:
        key = row["sample_id"]
        if key in probs or key not in truth or int(row["true_label"]) != truth[key]:
            raise ValueError(f"编号或标签错误 {key}")
        pair = tuple(float(row[f"probability_{name}"]) for name in NAMES)
        predicted = classify(pair, key)
        if (predicted != int(row["predicted_label"])
                or int(row["correct"]) != int(predicted == truth[key])):
            raise ValueError(f"概率、预测或对错标记不一致 {key}")
        probs[key] = pair
    if probs.keys() != truth.keys():
        raise ValueError("预测记录缺失")
    return probs


def confusion(truth, probs):
    if probs.keys() != truth.keys():
        raise ValueError("模型输出与测试集的编号不匹配")
    matrix = [[0, 0], [0, 0]]
    errors = []
    for key, actual in truth.items():
        predicted = classify(probs[key], key)
        matrix[actual][predicted] += 1
        if predicted != actual:
            errors.append(key)
    return matrix, errors


def scores(matrix, label):
    tp = matrix[label][label]
    fp = matrix[1 - label][label]
    fn = matrix[label][1 - label]
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else 0.0
    return precision, recall, f1


def overlap_misses(truth, probs):
    """从生成记录读取每张重叠峰测试图的峰型，按峰型统计漏判。"""
    remaining = {key for key, label in truth.items() if label == 1}
    totals, misses = Counter(), Counter()
    with ZipFile(DATA) as archive, archive.open("metadata/sample_parameters.jsonl") as f:
        for line in f:
            row = json.loads(line)
            key = row["sample_id"]
            if key in remaining:
                remaining.remove(key)
                family = row["family_description_zh"]
                totals[family] += 1
                if classify(probs[key], key) == 0:
                    misses[family] += 1
    if remaining:
        raise ValueError("部分重叠峰测试图缺少生成记录")
    return totals, misses


def report(truth, probs):
    matrix, errors = confusion(truth, probs)
    n = len(truth)
    print("混淆矩阵（行是真实类别，列是预测类别，依次为单峰、重叠峰）")
    for row in matrix:
        print(f"  {row[0]:3d}   {row[1]:3d}")
    print(f"测试准确率 {n-len(errors)}/{n} = {1-len(errors)/n:.2%}")
    f1s = []
    for label, name in enumerate(("单峰", "重叠峰")):
        precision, recall, f1 = scores(matrix, label)
        print(f"{name}  精确率 {precision:.2%}  召回率 {recall:.2%}  F1 {f1:.2%}")
        f1s.append(f1)
    print(f"宏平均 F1 {sum(f1s)/2:.2%}")
    print("误判编号", ", ".join(errors))
    totals, misses = overlap_misses(truth, probs)
    focus = "纵向错位强弱双峰"
    print("重叠峰漏判数 / 该组测试图数")
    print(f"  {focus} {misses[focus]}/{totals[focus]}")
    print(f"  其他重叠峰合计 {misses.total()-misses[focus]}/{totals.total()-totals[focus]}")


def verify(reference, actual):
    if actual.keys() != reference.keys():
        raise ValueError("模型输出与参考预测的编号不匹配")
    largest = 0.0
    for key, (p0, p1) in reference.items():
        if classify(reference[key], key) != classify(actual[key], key):
            raise ValueError(f"模型预测异常或分类不一致 {key}")
        q0, q1 = actual[key]
        largest = max(largest, abs(p0 - q0), abs(p1 - q1))
    if largest > 1e-5:
        raise ValueError(f"最大概率绝对差 {largest:.8g} 超过 1e-5")
    return largest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--verify-model", action="store_true", help="用原权重逐张复核测试预测")
    modes.add_argument("--train", type=Path, metavar="DIR", help="在新目录保存从头训练的结果")
    modes.add_argument("--evaluate", type=Path, metavar="NPZ", help="评估已经选定的新权重")
    parser.add_argument("--epochs", type=int, help="训练的最大轮数，默认 50")
    args = parser.parse_args()
    if args.epochs is not None and (not args.train or args.epochs < 1):
        parser.error("--epochs 只适用于 --train，取值须为正整数")
    if args.train:
        if args.train.exists():
            parser.error("为避免覆盖，请指定一个尚不存在的目录")
        from model import train
        train(args.train, args.epochs or 50)
        return

    with ZipFile(DATA) as archive:
        splits = read_splits(archive, "train", "val", "test")
    truth = {r["sample_id"]: int(r["label"]) for r in splits["test"]}
    if args.evaluate:
        from model import predict
        report(truth, predict(args.evaluate))
        return

    history = read_csv("history.csv")
    best = audit_history(history)
    print(f"模拟 ROI · 共训练 {len(history)} 轮，选中第 {best['epoch']} 轮"
          f"（验证准确率 {best['val_accuracy']:.2%}，验证损失 {best['val_loss']:.6f}）")
    probs = check_predictions(read_csv("test_predictions.csv"), truth)
    if args.verify_model:
        from model import predict
        actual = predict(HERE / "cnn3_epoch33.npz")
        error = verify(probs, actual)
        print(f"CPU 推理与记录逐张核对通过，共 {len(actual)} 张，最大概率绝对差 {error:.8g}")
        probs = actual
    report(truth, probs)


if __name__ == "__main__":
    main()
