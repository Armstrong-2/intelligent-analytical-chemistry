"""CPU 上的 CNN3 训练和推理。默认的指标复算无需导入此模块。"""
import csv
import io
from zipfile import ZipFile

import numpy as np
from PIL import Image
import torch
from torch import nn
from torch.utils.data import DataLoader, Dataset

from roi import DATA, OVERLAP_THRESHOLD, channel_stats, read_splits, update_selection

SEED = 20261103
BATCH_SIZE = 16
LR = 0.001
PATIENCE = 10


class CNN3(nn.Module):
    def __init__(self):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(3, 16, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(32, 64, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
        )
        self.adaptive_pool = nn.AdaptiveAvgPool2d((4, 4))
        self.classifier = nn.Sequential(
            nn.Flatten(), nn.Linear(64 * 4 * 4, 128), nn.ReLU(), nn.Linear(128, 2)
        )
        for layer in self.modules():
            if isinstance(layer, (nn.Conv2d, nn.Linear)):
                if layer is self.classifier[-1]:
                    nn.init.xavier_uniform_(layer.weight)
                else:
                    nn.init.kaiming_normal_(layer.weight, nonlinearity="relu")
                nn.init.zeros_(layer.bias)

    def forward(self, x):
        x = self.features(x)
        x = self.adaptive_pool(x)
        return self.classifier(x)


class RoiDataset(Dataset):
    def __init__(self, archive, rows):
        self.archive = archive
        self.rows = rows
        mean, std = channel_stats(archive)
        self.mean = np.asarray(mean, dtype=np.float32)
        self.std = np.asarray(std, dtype=np.float32)

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, index):
        row = self.rows[index]
        with Image.open(io.BytesIO(self.archive.read(row["relative_path"]))) as im:
            if im.size != (224, 224):
                raise ValueError(f"图像尺寸异常 {row['sample_id']}")
            pixels = np.asarray(im.convert("RGB"), dtype=np.float32)
        pixels = (pixels / 255.0 - self.mean) / self.std
        chw = np.ascontiguousarray(pixels.transpose(2, 0, 1))
        return torch.from_numpy(chw), int(row["label"])


def make_loader(archive, splits, name):
    offset = {"train": 0, "val": 1, "test": 2}[name]
    return DataLoader(
        RoiDataset(archive, splits[name]), batch_size=BATCH_SIZE,
        shuffle=(name == "train"), num_workers=0,
        generator=torch.Generator().manual_seed(SEED + offset),
    )


def configure_cpu():
    torch.manual_seed(SEED)
    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    torch.use_deterministic_algorithms(True)


def run_epoch(model, loader, optimizer=None):
    training = optimizer is not None
    model.train(training)
    loss_sum = 0.0
    correct = 0
    with torch.set_grad_enabled(training):
        for x, y in loader:
            if training:
                optimizer.zero_grad(set_to_none=True)
            logits = model(x)
            loss = nn.functional.cross_entropy(logits, y)
            if training:
                loss.backward()
                optimizer.step()
            loss_sum += loss.item() * len(y)
            # 与测试判定一致，两类等概率时计为重叠峰。
            overlap = logits.detach().softmax(dim=1)[:, 1] >= OVERLAP_THRESHOLD
            correct += (overlap == y).sum().item()
    n = len(loader.dataset)
    return loss_sum / n, correct / n


def train(output, epochs):
    """从头训练。只建立训练和验证加载器，输出到新目录。"""
    configure_cpu()
    model = CNN3()
    optimizer = torch.optim.SGD(model.parameters(), lr=LR, weight_decay=1e-4)
    output.mkdir(parents=True, exist_ok=False)
    best, stale = None, 0
    with ZipFile(DATA) as archive, (output / "history.csv").open(
        "w", encoding="utf-8", newline=""
    ) as f:
        splits = read_splits(archive, "train", "val")
        training = make_loader(archive, splits, "train")
        validation = make_loader(archive, splits, "val")
        for epoch in range(1, epochs + 1):
            train_loss, train_acc = run_epoch(model, training, optimizer)
            val_loss, val_acc = run_epoch(model, validation)
            row = dict(epoch=epoch, train_loss=train_loss, train_accuracy=train_acc,
                       val_loss=val_loss, val_accuracy=val_acc, learning_rate=LR,
                       optimizer_steps=epoch * len(training))
            best, stale = update_selection(best, row, stale)
            if best is row:
                weights = {k: v.numpy() for k, v in model.state_dict().items()}
                np.savez_compressed(output / "best.npz", **weights)
            row.update(best_epoch=best["epoch"], epochs_without_accuracy_improvement=stale)
            if epoch == 1:
                writer = csv.DictWriter(f, fieldnames=list(row))
                writer.writeheader()
            writer.writerow(row)
            f.flush()
            print(f"Epoch {epoch:2d}  train {train_acc:.2%}  val {val_acc:.2%}"
                  f"  val_loss {val_loss:.6f}  best {best['epoch']}", flush=True)
            if stale >= PATIENCE:
                break


@torch.inference_mode()
def predict(weights):
    configure_cpu()
    model = CNN3()
    with np.load(weights, allow_pickle=False) as data:
        model.load_state_dict({k: torch.from_numpy(data[k]) for k in data}, strict=True)
    model.eval()
    with ZipFile(DATA) as archive:
        splits = read_splits(archive, "test")
        loader = make_loader(archive, splits, "test")
        probabilities = torch.cat([model(x).softmax(1) for x, _ in loader])
    return {row["sample_id"]: pair for row, pair in
            zip(splits["test"], probabilities.tolist(), strict=True)}
