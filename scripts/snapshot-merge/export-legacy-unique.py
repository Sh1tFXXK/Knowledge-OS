#!/usr/bin/env python3
"""Export everything that is unique to a legacy snapshot into a compact archive.

Usage:
  python3 export-legacy-unique.py <legacy-data-dir> <current-data-dir> <out-dir>

Produces, in <out-dir>:
  unique-nodes.json       nodes whose id is absent from the current pool
  unique-edges.json       edges whose id is absent from the current edge list
  unique-questions.json   questions whose id is absent from the current list
  legacy-slices/*.json.gz data slices the current schema no longer ships
  stats.json              counts + conflicts, for the archive README

Rationale: same-id content differences are resolved in favour of the current
snapshot (it is newer); only id-level uniqueness is preserved here.
"""
import gzip, json, os, sys

LEGACY_ONLY_SLICES = (
    "timeline.json",
    "knowledge-governance.json",
    "ontology-mapping-report.json",
    "inference-responses.json",
)


def load(path):
    with open(path, "rb") as fh:
        return json.loads(fh.read().decode("utf-8"))


def dump(obj, path):
    with open(path, "wb") as fh:
        fh.write(json.dumps(obj, ensure_ascii=False, indent=2).encode("utf-8") + b"\n")
    return os.path.getsize(path)


def main(legacy_dir, cur_dir, out_dir):
    os.makedirs(out_dir, exist_ok=True)

    ln = load(os.path.join(legacy_dir, "node-pool.json"))
    cn = load(os.path.join(cur_dir, "node-pool.json"))
    le = load(os.path.join(legacy_dir, "knowledge-edges.json"))
    ce = load(os.path.join(cur_dir, "knowledge-edges.json"))
    lq = load(os.path.join(legacy_dir, "questions.json"))
    cq = load(os.path.join(cur_dir, "questions.json"))

    uniq_nodes = {k: v for k, v in ln.items() if k not in cn}
    ce_ids = {e["id"] for e in ce}
    uniq_edges = [e for e in le if e["id"] not in ce_ids]
    cq_ids = {q["id"] for q in cq}
    uniq_questions = [q for q in lq if q["id"] not in cq_ids]

    same_id_diff = sum(1 for k in ln if k in cn and ln[k] != cn[k])

    sizes = {}
    sizes["unique-nodes.json"] = dump(uniq_nodes, os.path.join(out_dir, "unique-nodes.json"))
    sizes["unique-edges.json"] = dump(uniq_edges, os.path.join(out_dir, "unique-edges.json"))
    sizes["unique-questions.json"] = dump(uniq_questions, os.path.join(out_dir, "unique-questions.json"))

    slices_dir = os.path.join(out_dir, "legacy-slices")
    os.makedirs(slices_dir, exist_ok=True)
    sliced = []
    for name in LEGACY_ONLY_SLICES:
        src = os.path.join(legacy_dir, name)
        if not os.path.exists(src):
            continue
        dst = os.path.join(slices_dir, name + ".gz")
        with open(src, "rb") as fh, gzip.open(dst, "wb", compresslevel=9) as out:
            out.write(fh.read())
        sliced.append({"name": name, "gz_bytes": os.path.getsize(dst)})

    stats = {
        "legacy_node_count": len(ln),
        "current_node_count": len(cn),
        "unique_nodes": len(uniq_nodes),
        "unique_edges": len(uniq_edges),
        "unique_questions": len(uniq_questions),
        "same_id_content_conflicts_resolved_to_current": same_id_diff,
        "legacy_only_slices": sliced,
        "bytes": sizes,
    }
    with open(os.path.join(out_dir, "stats.json"), "wb") as fh:
        fh.write(json.dumps(stats, ensure_ascii=False, indent=2).encode("utf-8") + b"\n")

    print(json.dumps(stats, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(*sys.argv[1:]))
