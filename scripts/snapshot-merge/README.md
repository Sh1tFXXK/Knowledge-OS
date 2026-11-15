# snapshot-merge

跨快照合并与归档的三个一次性工具。2026-11-15 从外置固态恢复 Knowledge-OS 时用到，
保留下来是为了让那次合并**可复现、可复核**。

所有脚本只接受目录参数，不写死任何路径；默认全部是 dry-run，加 `--write` 才落盘。

## merge-branch-snapshots.py

把一个快照（donor）按 id 并集合并进另一个（base），base 永远优先。

```bash
# 预演：只打印计划和校验报告，不动文件
python3 scripts/snapshot-merge/merge-branch-snapshots.py <base-data-dir> <donor-data-dir>

# 落盘
python3 scripts/snapshot-merge/merge-branch-snapshots.py data /path/to/donor/data --write
```

语义：

| 文件 | 判重键 | 冲突处理 |
|---|---|---|
| `node-pool.json` | 节点 id | 保留 base 内容 |
| `knowledge-edges.json` | 边 id | 保留 base 内容 |
| `questions.json` | 问题 id | 保留 base 内容 |
| `tree-data.json` | `nodeRef` | donor 子树挂到 base 中已存在的父节点下 |

行为细节：

- 保持原文件的缩进、行尾（CRLF / LF）与结尾换行风格，不引入纯格式 diff；
- 校验所有边端点、树 `nodeRef`、问题 `relatedNodeId` / `answerSteps`；
- **只对本次合并新引入的悬空引用报错**。存量悬空引用（本项目 112 处）原样放行，
  否则任何一次合并都会被历史问题挡住，写不出文件。

本次实际执行：`data` ← 10-11 的 `248b8` 快照，得到 +4 节点 / +10 边 / +8 问题，
结论 0 冲突、0 新增悬空引用。重跑同一份 donor 是幂等的（0 新增）。

## export-legacy-unique.py

把某个旧快照里**当前主数据没有的部分**导出成精简归档，用于安全丢弃大体积备份。

```bash
python3 scripts/snapshot-merge/export-legacy-unique.py <legacy-data-dir> <current-data-dir> <out-dir>
```

输出 `unique-nodes.json` / `unique-edges.json` / `unique-questions.json`（与主数据同构，
可随时按 id 并回）以及旧 schema 独有的数据切片（gzip）和 `stats.json`。

`archive/legacy-2026-08-29/` 就是用它对 411 MB 旧备份跑出来的结果：1.3 MB，保住 128 个
独有节点、634 条独有边、9 个独有问题。

## restore-node.py

单次记录：把界面上误建、又被 `git checkout` 误删的 `python` 节点
（`k_1794726685329_3qryer`）按当时的 dump 原样写回 `data/`，含所属边与目录树条目。

```bash
python3 scripts/snapshot-merge/restore-node.py           # 预演
python3 scripts/snapshot-merge/restore-node.py --write   # 写入
```

它是历史记录而非通用工具：`NODE` / `EDGE` / `TREE` 三个常量写死了那一次的内容。
要恢复别的节点，改常量或直接参照同构格式写 JSON。
