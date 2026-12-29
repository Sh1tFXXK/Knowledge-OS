# 旧快照归档 · 2026-08-29

这份目录保存的是 **2026-08-29 那版 Knowledge-OS 数据中，当前主数据没有的部分**。

原始备份 `Knowledge-OS-main.bak-20261115/`（411 MB，3,219 节点）是 2026-09-05 提交
`811cd73` 的内容。当前主数据来自 2026-10-14 的 `简化流程` 快照，并已合并 10-11 分支的
JWT 专题，共 19,321 节点。两者不是简单的新旧关系：旧快照里有 128 个节点、634 条边、
9 个问题在当前的 19,321 节点池里找不到对应 id —— 它们大多属于被后来的「简化流程」
重构裁掉的旧结构（MySQL Undo 系列、React、自动机理论、旧 wiki 术语等）。

为了能安全丢弃那 411 MB 备份，这里把**只有旧快照才有的内容**原样导出归档。

## 内容

| 文件 | 说明 |
|---|---|
| `unique-nodes.json` | 128 个节点（`{id: node}` 字典，结构与 `data/node-pool.json` 一致） |
| `unique-edges.json` | 634 条边（列表，结构与 `data/knowledge-edges.json` 一致） |
| `unique-questions.json` | 9 个问题（列表，结构与 `data/questions.json` 一致） |
| `legacy-slices/*.json.gz` | 新 schema 已不再加载的四份数据切片 |
| `stats.json` | 上面的统计数字，供核对 |

`legacy-slices/` 里的四份文件在当前代码中已无任何引用（`grep` 全仓为空），保留只为
防止其中含历史价值的事件记录：

- `timeline.json` — 旧时间线（3.3 MB，压缩后 664 KB）
- `knowledge-governance.json` — 旧治理报告
- `ontology-mapping-report.json` — 旧本体映射报告
- `inference-responses.json` — 旧推理缓存

## 取舍口径

- **按 id 判重**：当前池已有的 id 一律以当前内容为准。同 id 但内容不同的有 1,145 个，
  当前版本更新，这里是旧内容，不作为冲突合并（保留只会让已重构的正文回退）。
- **不做结构合并**：旧快照的目录树是重构前的分类，硬并会往新分类里塞重复层级，
  所以只归档数据，不导入 `data/`。
- **可逆**：`unique-nodes.json` / `unique-edges.json` / `unique-questions.json` 与主数据
  同构，任何时候都能用并集方式并回 `data/`（按 id 去重）。

## 生成方式

```bash
python3 scripts/snapshot-merge/export-legacy-unique.py \
  ~/Downloads/Knowledge-OS-main.bak-20261115/data \
  data \
  archive/legacy-2026-08-29
```

随时可对任意快照重跑，输出纯按 id 差集，不会修改 `data/`。
