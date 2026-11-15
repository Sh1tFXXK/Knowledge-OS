"""读 freebuff TUI 状态栏的额度。

输出形如 `10/25 Freebucks`；拿不到就输出空串（诊断写 stderr）。
调度器 `auto-run-translate.mjs` 靠它判断该不该继续跑。

⚠️⚠️ 实测结论：**这条读数并不可靠，别把它当唯一判据。**
   - 首次启动（无历史会话）时状态栏底部有 `N/25 Freebucks remaining`。
   - 但一旦会话里已有消息，TUI 显示 `Chat: New chat` 那一行**之后就没有额度行**了
     （实测 50 行 / 60 行窗口都读不到，`has_word=False`）。
   ⇒ 上层必须把「读不到」与「真的是 0」区分开：读不到时**照常试跑**，
     让 429/428 这类**服务端硬证据**来判定，而不是靠猜。
"""
import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    'ft', ROOT / 'scripts' / 'go-stdlib-full' / 'freebuff-translate.py')
ft = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ft)

try:
    s = ft.Session(ready_bytes=2000, boot_wait=25.0)
except Exception as e:
    print(f'start-failed: {e}', file=sys.stderr)
    print('')
    sys.exit(0)

try:
    clean = ft.ANSI.sub('', s.raw())
    m = re.search(r'(\d+)/(\d+)\s+Freebucks', clean)
    if m:
        print(f'{m.group(1)}/{m.group(2)} Freebucks')
    else:
        # ⚠️ 明确告诉上层「读不到」——不是 0
        print(f'no-credit-line (len={len(clean)}, has_word={"Freebucks" in clean})', file=sys.stderr)
        print('')
finally:
    s.close()
