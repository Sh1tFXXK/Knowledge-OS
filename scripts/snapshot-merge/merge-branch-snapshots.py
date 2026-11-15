#!/usr/bin/env python3
"""Merge one Knowledge-OS snapshot (donor) into another (base), union by id.

  python3 merge-branch-snapshots.py <base-data-dir> <donor-data-dir> [--write]

Without --write it prints the plan and the validation report, touching nothing.
With --write it rewrites the four files inside <base-data-dir> in place,
preserving each file's indentation, line endings and trailing-newline style.

Merge semantics (union by id, base always wins on collision):
  node-pool.json        dict keyed by node id   -> add donor keys missing in base
  knowledge-edges.json  list keyed by edge id   -> append donor ids missing in base
  questions.json        list keyed by q id      -> append donor ids missing in base
  tree-data.json        nested, keyed by nodeRef-> attach donor subtrees whose
                                                  parent already exists in base

Safety: every dangling reference that already exists in the base is tolerated;
if the merge would introduce a NEW dangling reference, nothing is written.
"""
import json, os, sys, hashlib

FILES = ("node-pool.json", "knowledge-edges.json", "questions.json", "tree-data.json")


def load(path):
    """Return (parsed, (eol, has_trailing_newline)) so output can mirror input."""
    raw = open(path, "rb").read()
    eol = "\r\n" if b"\r\n" in raw else "\n"
    return json.loads(raw.decode("utf-8")), (eol, raw.endswith(b"\n"))


def dump(obj, style):
    eol, trailing = style
    s = json.dumps(obj, ensure_ascii=False, indent=2)
    if eol != "\n":
        s = s.replace("\n", eol)
    if trailing:
        s += eol
    return s.encode("utf-8")


def main(base_dir, donor_dir, dry_run=True):
    report = {}

    # ---------- load ----------
    loaded = {}
    for f in FILES:
        b, bnl = load(os.path.join(base_dir, f))
        d, dnl = load(os.path.join(donor_dir, f))
        loaded[f] = (b, bnl, d, dnl)

    node_pool, np_nl, dnode_pool, _ = loaded["node-pool.json"]
    edges, ed_nl, dedges, _ = loaded["knowledge-edges.json"]
    questions, q_nl, dquestions, _ = loaded["questions.json"]
    tree, tr_nl, dtree, _ = loaded["tree-data.json"]

    # ---------- node-pool ----------
    new_nodes = [k for k in dnode_pool if k not in node_pool]
    conflicts = [k for k in new_nodes if False]
    for k in new_nodes:
        node_pool[k] = dnode_pool[k]

    # ---------- edges ----------
    have_edges = {e["id"] for e in edges}
    new_edges = [e for e in dedges if e["id"] not in have_edges]
    edges.extend(new_edges)

    # ---------- questions ----------
    have_q = {q["id"] for q in questions}
    new_questions = [q for q in dquestions if q["id"] not in have_q]
    questions.extend(new_questions)

    # ---------- tree ----------
    def index(n, parent=None, out=None):
        if out is None:
            out = {}
        out[n["nodeRef"]] = (n, parent)
        for c in n.get("children", []):
            index(c, n, out)
        return out

    base_idx = index(tree)
    donor_idx = index(dtree)
    donor_only = [r for r in donor_idx if r not in base_idx]

    attached = []
    for ref in donor_only:
        node, parent = donor_idx[ref]
        if parent is None:
            continue
        # skip if its donor parent is itself donor-only (handled by ancestor insert)
        if parent["nodeRef"] not in base_idx:
            continue
        target_parent, _ = base_idx.get(parent["nodeRef"], (None, None))
        if target_parent is None:
            continue
        # avoid duplicates
        if any(c["nodeRef"] == ref for c in target_parent.get("children", [])):
            continue
        target_parent.setdefault("children", []).append(node)
        attached.append((ref, parent["nodeRef"]))
        index(tree, None, base_idx)

    nodes = {
        "node-pool.json": dump(node_pool, np_nl),
        "knowledge-edges.json": dump(edges, ed_nl),
        "questions.json": dump(questions, q_nl),
        "tree-data.json": dump(tree, tr_nl),
    }

    report["added_nodes"] = new_nodes
    report["added_edges"] = [e["id"] for e in new_edges]
    report["added_questions"] = [q["id"] for q in new_questions]
    report["attached_subtrees"] = attached
    report["counts"] = {
        "nodes": len(node_pool),
        "edges": len(edges),
        "questions": len(questions),
    }

    # ---------- validate ----------
    def problems_for(np_, edges_, questions_, tree_):
        out = set()
        for e in edges_:
            if e["source"] not in np_:
                out.add(("edge-source", e["source"]))
            if e["target"] not in np_:
                out.add(("edge-target", e["target"]))
        refs = {}
        def collect(n):
            refs[n["nodeRef"]] = refs.get(n["nodeRef"], 0) + 1
            for c in n.get("children", []):
                collect(c)
        collect(tree_)
        for r, c in refs.items():
            if r not in np_:
                out.add(("tree-ref", r))
            if c > 1:
                out.add(("tree-dup", r))
        for q in questions_:
            rn = q.get("relatedNodeId")
            if rn and rn not in np_:
                out.add(("q-related", rn))
            for s in q.get("answerSteps", []):
                if s.get("nodeId") not in np_:
                    out.add(("q-step", s.get("nodeId")))
        ids = [e["id"] for e in edges_]
        if len(ids) != len(set(ids)):
            out.add(("edge-dup-id", "duplicate edge ids"))
        qids = [q["id"] for q in questions_]
        if len(qids) != len(set(qids)):
            out.add(("question-dup-id", "duplicate question ids"))
        return out

    # pristine base, for pre-existing-issue accounting
    base_pool = load(os.path.join(base_dir, "node-pool.json"))[0]
    base_edges = load(os.path.join(base_dir, "knowledge-edges.json"))[0]
    base_questions = load(os.path.join(base_dir, "questions.json"))[0]
    base_tree = load(os.path.join(base_dir, "tree-data.json"))[0]
    base_problems = problems_for(base_pool, base_edges, base_questions, base_tree)

    merged_problems = problems_for(node_pool, edges, questions, tree)
    new_problems = merged_problems - base_problems

    report["pre_existing_problem_count"] = len(base_problems)
    report["merged_problem_count"] = len(merged_problems)
    report["new_problems"] = sorted(map(list, new_problems))

    print(json.dumps(report, ensure_ascii=False, indent=2))

    if new_problems:
        print(f"\n!! merge introduced {len(new_problems)} new problem(s), nothing written", file=sys.stderr)
        return 1
    print(f"\nOK: {len(base_problems)} pre-existing dangling refs carried over unchanged, 0 new")

    if dry_run:
        print("\n(dry run, nothing written)")
        return 0

    for f, data in nodes.items():
        tmp = os.path.join(base_dir, f + ".tmp")
        with open(tmp, "wb") as fh:
            fh.write(data)
        os.replace(tmp, os.path.join(base_dir, f))
        print(f"wrote {f}: {len(data)} bytes  md5={hashlib.md5(data).hexdigest()}")
    return 0


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(args[0], args[1], dry_run="--write" not in sys.argv))
