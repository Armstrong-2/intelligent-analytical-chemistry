"""CNN3 练习共用的清单检查和选模规则。只依赖标准库。"""
import csv
import hashlib
import io
import json
import math
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "roi_2770.zip"
NAMES = ("single", "overlap")
OVERLAP_THRESHOLD = 0.50
COUNTS = {"train": (1260, 679), "val": (360, 194), "test": (180, 97)}


def read_splits(archive, *names):
    """按清单顺序读取指定的划分，检查标签数量、分组和图像路径。"""
    seen = set()
    files = set(archive.namelist())
    splits = {}
    for name in names:
        with archive.open(f"manifests/{name}.csv") as f:
            rows = list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))
        counts = Counter(int(r["label"]) for r in rows)
        if counts != dict(enumerate(COUNTS[name])):
            raise ValueError(f"{name} 类别计数不符 {counts}")
        for row in rows:
            key = row["sample_id"]
            category = NAMES[int(row["label"])]
            path = f"images/{category}/{key}.png"
            if key in seen or row["group_id"] != key:
                raise ValueError(f"样本重复或分组错误 {key}")
            if (row["split"] != name or row["class_name"] != category
                    or row["relative_path"] != path or path not in files):
                raise ValueError(f"清单与图像不一致 {key}")
            seen.add(key)
        splits[name] = rows
    return splits


def channel_stats(archive):
    stats = json.loads(archive.read("metadata/normalization_full.json"))
    digest = hashlib.sha256(archive.read("manifests/train.csv")).hexdigest()
    if (stats["source_manifest_sha256"] != digest
            or stats["training_image_count"] != sum(COUNTS["train"])):
        raise ValueError("归一化参数与训练集清单不符")
    return stats["mean"], stats["std"]


def update_selection(best, current, stale):
    """准确率相同时，损失更低的权重入选。仅准确率提高才重置早停计数。"""
    accuracy, loss = current["val_accuracy"], current["val_loss"]
    if not math.isfinite(accuracy) or not 0 <= accuracy <= 1:
        raise ValueError(f"第 {current['epoch']} 轮 val_accuracy 应在 [0, 1] 内，读到 {accuracy}")
    if not math.isfinite(loss) or loss < 0:
        raise ValueError(f"第 {current['epoch']} 轮 val_loss 应为非负有限数，读到 {loss}")
    if best is None or accuracy > best["val_accuracy"]:
        return current, 0
    if accuracy == best["val_accuracy"] and loss < best["val_loss"]:
        best = current
    return best, stale + 1
