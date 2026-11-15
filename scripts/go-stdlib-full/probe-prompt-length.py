"""测 freebuff TUI 输入框能吞多长的 prompt。

用法：python probe-prompt-length.py 6000
输出：OK <收到的答复字符数>  或  FAIL <诊断>
"""
import importlib.util
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    'ft', ROOT / 'scripts' / 'go-stdlib-full' / 'freebuff-translate.py')
ft = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ft)

n = int(sys.argv[1]) if len(sys.argv) > 1 else 4000

# 造一条指定长度的散文
base = 'This is a documentation sentence number {i} that describes some behaviour in plain English prose. '
segs = []
total = 0
i = 0
while total < n:
    s = base.format(i=i)
    segs.append({'i': i, 's': s})
    total += len(s) + 12
    i += 1

jobs = [{'i': j['i'], 's': j['s'], 'id': f'x{j["i"]}', 'field': 'rootContent', 'idx': j['i']} for j in segs]
prompt = ft.build_prompt(jobs)
print(f'prompt 实际 {len(prompt)} 字符 / {len(jobs)} 段', flush=True)

s = ft.Session()
try:
    t0 = time.time()
    reply = s.ask(prompt, wait=150)
    print(f'耗时 {time.time() - t0:.0f}s', flush=True)
    got = ft.parse_translation(reply)
    if got:
        print(f'OK 收到 {len(reply)} 字符答复，解析出 {len(got)} 条', flush=True)
    else:
        print(f'FAIL 提交了但没解析出译文（答复 {len(reply)} 字符）：{reply[:160]!r}', flush=True)
except Exception as e:
    print(f'FAIL {type(e).__name__}: {e}', flush=True)
finally:
    s.close()
