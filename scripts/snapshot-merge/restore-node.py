#!/usr/bin/env python3
"""Restore the 'python' node that was created in the UI and later reverted.

Reconstructed byte-for-byte from the dump captured before the revert:
  node  k_1794726685329_3qryer            (label python, card.tabs empty)
  edge  treebind:tree_acm2012_...:tree_1794726685336_6zil7c  (belongs-to)
  tree  tree_1794726685336_6zil7c under 编程语言
"""
import json, os, sys

DATA = "/home/wcomarchy/Downloads/Knowledge-OS-main/data"

NODE = {
    "id": "k_1794726685329_3qryer",
    "label": "python",
    "tags": ["python"],
    "card": {
        "nodeId": "k_1794726685329_3qryer",
        "title": "python",
        "tabs": [],
    },
}

EDGE = {
    "id": "treebind:tree_acm2012_software_notations_tools_programming_languages:tree_1794726685336_6zil7c",
    "source": "k_acm2012_software_notations_tools_programming_languages",
    "target": "k_1794726685329_3qryer",
    "type": "belongs-to",
    "label": "contains",
    "relationKind": "structure",
}

TREE = {
    "id": "tree_1794726685336_6zil7c",
    "name": "python",
    "count": 0,
    "nodeRef": "k_1794726685329_3qryer",
    "children": [],
}


def load(name):
    raw = open(os.path.join(DATA, name), "rb").read()
    return json.loads(raw.decode("utf-8")), raw.endswith(b"\n")


def dump(obj, trailing):
    s = json.dumps(obj, ensure_ascii=False, indent=2)
    if trailing:
        s += "\n"
    return s.encode("utf-8")


def main(write=True):
    pool, pool_nl = load("node-pool.json")
    edges, edges_nl = load("knowledge-edges.json")
    tree, tree_nl = load("tree-data.json")

    if NODE["id"] in pool:
        print("node already present, nothing to do")
        return 0
    pool[NODE["id"]] = NODE

    if not any(e["id"] == EDGE["id"] for e in edges):
        edges.append(EDGE)

    def find(n, ref):
        if n["nodeRef"] == ref:
            return n
        for c in n.get("children", []):
            r = find(c, ref)
            if r:
                return r
        return None

    parent = find(tree, "k_acm2012_software_notations_tools_programming_languages")
    if parent is None:
        print("parent 编程语言 not found", file=sys.stderr)
        return 1
    if not any(c["nodeRef"] == TREE["nodeRef"] for c in parent["children"]):
        parent["children"].append(TREE)

    # validate only the edge we're adding (the file carries 112 pre-existing
    # dangling refs from the imported snapshot, unrelated to this restore)
    problems = []
    if EDGE["source"] not in pool:
        problems.append(f"edge source missing: {EDGE['source']}")
    if EDGE["target"] not in pool:
        problems.append(f"edge target missing: {EDGE['target']}")
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1

    print(f"node-pool : {len(pool)} nodes (+1)")
    print(f"edges     : {len(edges)} (+1)")
    childs = [c["name"] for c in parent["children"]]
    print(f"编程语言 children: {childs}")

    if not write:
        print("(dry run)")
        return 0

    for name, obj, nl in (
        ("node-pool.json", pool, pool_nl),
        ("knowledge-edges.json", edges, edges_nl),
        ("tree-data.json", tree, tree_nl),
    ):
        path = os.path.join(DATA, name)
        tmp = path + ".tmp"
        with open(tmp, "wb") as fh:
            fh.write(dump(obj, nl))
        os.replace(tmp, path)
        print(f"wrote {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main(write="--write" in sys.argv))
