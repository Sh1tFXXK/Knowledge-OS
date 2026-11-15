"""用 ConPTY 驱动 freebuff TUI 做批量翻译（绕开它「只有交互式 TUI」的限制）。

背景：freebuff 的 `--help` 只有 `login` / `--continue` / `--cwd` / `--trust-agents`，
**没有 `--print` / `--prompt` / `--batch`**；管道喂 stdin 拿到的是界面重绘乱码。
`credentials.json` 里也只有账号身份、没有 API key/端点（token 在系统钥匙串）⇒ 没有第三方接口。
唯一可行路径 = **用伪终端把 TUI 当成普通进程驱动**。

★ **答复从落盘会话读，不从 TUI 回显抠**（本脚本能跑通的关键）：
freebuff 每轮都把结构化消息写进
    ~/.config/manicode/projects/<项目>/chats/<时间戳>/chat-messages.json
元素形如
    {"variant":"user","content":"..."}
    {"variant":"ai","blocks":[{"content":"…","textType":"reasoning"},
                             {"content":"…","textType":"text"}]}
取最后一条 `variant=="ai"` 里 `textType=="text"` 的 `content` 即为答复正文。
**额外好处：译文再长也不会被 TUI 视口裁掉**（回显只有一屏，JSON 译文常有几千字）。

实测踩过的坑（都在代码注释里标了）：
  1. Windows 的 Python `pty` 模块不可用（缺 termios）⇒ 用 `pywinpty`（ConPTY）。
     安装：`<python> -m pip install pywinpty`（装在托管解释器里，不污染系统）。
  2. `PtyProcess.read()` 返回 **str**，不是 bytes ⇒ 拼 buffer 别按 bytes 来。
  3. `read()` 是**阻塞**的 ⇒ 必须放后台线程；主线程直接 read 会被卡死到 timeout 砍掉。
     （本脚本只用它做「提交没被吞」的存在性判据，答复一律走落盘。）
  4. 送 prompt 要**先等首屏渲染完**再 write，否则被当成启动参数吞掉。
  5. 回车必须单独一次 `write('\\r')`；与文本合成一次写会被当成粘贴、不提交。
  6. **回车会被吞**：TUI 输入框有时不响应第一次 `\\r`（prompt 留在框里、无 thinking 动画）
     ⇒ 必须带重试。判据用 PTY 有没有新输出（`thinking...` 动画）。
  7. freebucks 按**每小时**计（不是按条）⇒ 每轮成本固定，**每轮必须塞满输入**。
  8. 会话目录是**每次启动新建一个** ⇒ 必须在启动后重新扫，不能复用上次的路径。

用法：
    python freebuff-translate.py --batch batch-01 --max-items 150
    python freebuff-translate.py --batch batch-01 --resume        # 断点续跑
    python freebuff-translate.py --probe batch-01                 # 只试跑 1 条，测成本/质量
    python freebuff-translate.py --selftest                       # 连通性自检
"""
import argparse
import json
import os
import re
import sys
import threading
import time
from pathlib import Path

from winpty import PtyProcess

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / 'outputs' / 'go-stdlib-translate'
EXE = Path(os.path.expanduser('~/.config/manicode/freebuff.exe'))
CONFIG_DIR = Path(os.path.expanduser('~/.config/manicode'))
CHATS_DIR = CONFIG_DIR / 'projects'
# ★ cwd 用**空目录**：freebuff 是编码 agent，cwd 是本项目时它会以为这是编程任务
#   ⇒ 花几万 token 思考 + code_search/list_directory 探索仓库，压根不翻译。
#   cwd 为空目录时它无事可做，只能照指令输出 JSON。
SANDBOX_CWD = CONFIG_DIR / 'translate-cwd'

ANSI = re.compile(r'\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07|\x1b[()][A-Z0-9]|\x1b[=>]')
# 界面噪词（状态栏 / 提示框 / 装饰字符）—— 只用于判断「有没有动」，不参与答复提取
NOISE = (
    'Freebucks', 'Refer friends', 'Copy invite', 'Enter a coding task',
    'for history', 'to change', 'starts the session', "aren't available",
    'opentui-notifications', 'Windows PowerShell', 'Add to the current task',
    'End session', 'left ·', 'Esc ', 'Add to the current',
    '█', '─', '│', '╭', '╰', '⎘', '△▽', '■', '⌐', '’', '“', '”',
)


def chat_dirs() -> set[Path]:
    """全部会话目录（`projects/<项目>/chats/<时间戳>`，深度随 cwd 变化 ⇒ 递归找）。

    ⚠️ `chat-messages.json` 是**首条消息落盘时**才创建的，光看目录存在会误判。
    """
    return {d for d in CHATS_DIR.glob('*/*/*') if (d / 'chat-messages.json').exists()}


def any_chat_dirs() -> set[Path]:
    """所有会话目录（含尚未写出消息文件的）。"""
    return {d for d in CHATS_DIR.glob('*/*/*') if d.is_dir()}


def newest_chat_dir() -> Path | None:
    """最新会话目录（按 chat-messages.json 的 mtime 判活跃度，比目录名稳）。"""
    best, best_mt = None, -1.0
    for d in chat_dirs():
        try:
            mt = (d / 'chat-messages.json').stat().st_mtime
        except OSError:
            continue
        if mt > best_mt:
            best, best_mt = d, mt
    return best


def read_answer(chat_dir: Path, since_msgs: int = 0) -> str:
    """从落盘会话里取**新增** AI 消息的答复正文。

    ⚠️⚠️ 必须把**所有 text 块、所有 AI 消息**都拼起来，不能只取最后一条/最后一块。
    实测：一轮输出会被流式切成**多块**，每块各自是一个**完整但只含部分条目**的
    JSON 数组（实测出现过一条 AI 消息里 6 个 text 块，起始 `i` 分别是 0/13/39/63/67/71）。
    只取最后一块 ⇒ 前 5 块全丢 ⇒ 表现为「答复合法但解析失败」或「只收到 1/6 的量」。
    """
    f = chat_dir / 'chat-messages.json'
    msgs = json.loads(f.read_text(encoding='utf-8'))
    parts: list[str] = []
    for msg in msgs[since_msgs:]:
        if msg.get('variant') != 'ai':
            continue
        for b in msg.get('blocks', []):
            if b.get('textType') == 'text' and (b.get('content') or '').strip():
                parts.append(b['content'])
    return '\n'.join(parts).strip()


def message_count(chat_dir: Path) -> int:
    f = chat_dir / 'chat-messages.json'
    try:
        return len(json.loads(f.read_text(encoding='utf-8')))
    except Exception:
        return 0


class PromptRejected(RuntimeError):
    """prompt 没进会话（TUI 输入框吞掉了）—— 不是网络/额度问题，别往那边查。"""


class Session:
    """一次 freebuff 会话。答复走落盘，PTY 只用来提交 prompt。"""

    # 「入队 → 真正 send」的延迟：实测 5 秒（13:13:27 Processing → 13:13:32 send）。
    # ⚠️ 必须 ≥ 这个值再判「提交失败」，否则会把正常排队误判成被 TUI 吞掉。
    SUBMIT_GRACE = 20.0

    def __init__(self, settle: int = 14, ready_bytes: int = 1200, boot_wait: float = 15.0,
                 dims: tuple = (50, 220)):
        SANDBOX_CWD.mkdir(parents=True, exist_ok=True)
        boot_at = time.time()
        # ⚠️ 必须**先快照**已有会话目录，再启动 —— 否则会误认旧目录
        # （踩过：拿到上一次 PING 会话的目录，于是永远等不到本轮答复）
        before = any_chat_dirs()
        self.proc = PtyProcess.spawn(
            [str(EXE), '--cwd', str(SANDBOX_CWD)],
            dimensions=dims,
            env={**os.environ, 'TERM': 'xterm-256color'},
        )
        self._parts: list[str] = []
        self._lock = threading.Lock()
        self.settle = settle
        self.ready_bytes = ready_bytes
        threading.Thread(target=self._reader, daemon=True).start()
        self._wait_for(self.ready_bytes, boot_wait, '首屏渲染')
        # freebuff 会续用同项目上次会话 ⇒ 不保证新建目录。判据放宽为
        # 「快照之后出现的新目录」或「已有目录在启动后被刷新过」。
        self.chat_dir = self._await_chat_dir(before, boot_at)
        self.base_msgs = message_count(self.chat_dir)
        print(f'会话目录：{self.chat_dir}（现有 {self.base_msgs} 条消息）', flush=True)

    def _await_chat_dir(self, before: set[Path], boot_at: float, timeout: float = 30.0) -> Path:
        """等本轮活跃会话目录：新出现的目录，或已有目录但 mtime 晚于启动时刻。"""
        t0 = time.time()
        while time.time() - t0 < timeout:
            cands = []
            for d in any_chat_dirs() - before:
                cands.append(d)
            if not cands:
                # 续用旧会话：谁的 chat-messages.json 在启动后被动过，谁就是本轮的
                for d in before:
                    f = d / 'chat-messages.json'
                    if f.exists() and f.stat().st_mtime >= boot_at:
                        cands.append(d)
            if cands:
                return max(cands, key=lambda d: d.stat().st_mtime)
            time.sleep(0.5)
        raise TimeoutError('等不到本轮的活跃会话目录')

    def _reader(self):
        while True:
            try:
                chunk = self.proc.read(8192)
            except Exception:
                break
            if not chunk:
                time.sleep(0.15)
                continue
            with self._lock:
                self._parts.append(chunk if isinstance(chunk, str) else chunk.decode('utf-8', 'ignore'))

    def _size(self) -> int:
        with self._lock:
            return sum(len(p) for p in self._parts)

    def _wait_for(self, threshold: int, timeout: float, what: str) -> None:
        t0 = time.time()
        while time.time() - t0 < timeout:
            if self._size() > threshold:
                return
            time.sleep(0.3)
        raise TimeoutError(f'等待「{what}」超时（{timeout}s 内未超过 {threshold} 字节）')

    def raw(self) -> str:
        with self._lock:
            return ''.join(self._parts)

    def _wait_growth(self, base: int, threshold: int, timeout: float) -> bool:
        """PTY 输出量比 base 多出 threshold 字节 ⇒ 提交被接受、模型开始动。"""
        t0 = time.time()
        while time.time() - t0 < timeout:
            if self._size() - base > threshold:
                return True
            time.sleep(0.3)
        return False

    def ask(self, prompt: str, wait: int = 240, quiet: int = 4, retry_submit: int = 3) -> str:
        """发一条 prompt，返回落盘会话里的答复正文。

        ⚠️ **两个实测坑**：
        1. prompt 写入后**不能急着发回车** —— TUI 要时间接收；
           且「消息入队」与「真正提交」之间还有 ~5 秒延迟
           （日志 `message-queue Processing` → `send-message` 实测隔 5 秒）。
           ⇒ 判据必须等到超过这个延迟再下结论，否则会把**正常排队**误判成「被 TUI 吞掉」。
        2. 超长 prompt 确实会被 TUI 输入框静默吞掉（会话目录建了、
           `chat-messages.json` 始终不出现、日志停在 `fingerprint`）。
           ⇒ 但只有在**等够时间**后仍无消息，才算真被吞。
        """
        base_msgs = message_count(self.chat_dir)
        self.proc.write(prompt)
        time.sleep(2.0)                 # ⚠️ 非 ASCII 较长时 TUI 需要更多时间接收
        deadline = time.time() + self.SUBMIT_GRACE
        sent = False
        for _ in range(retry_submit):
            self.proc.write('\r')        # ⚠️ 必须单独一次写，合成一次会被当粘贴
            # 等够 grace 再判：入队到 send 约有 5 秒延迟
            while time.time() < deadline:
                if message_count(self.chat_dir) > base_msgs:
                    sent = True
                    break
                time.sleep(0.5)
            if sent:
                break
            time.sleep(1.0)             # 回车被吞 ⇒ 重发
        if not sent and message_count(self.chat_dir) <= base_msgs:
            raise PromptRejected(
                f'prompt 提交失败（{len(prompt)} 字符，发 {retry_submit} 次回车、'
                f'各等 {self.SUBMIT_GRACE:.0f}s 都没进会话）。'
                f'超长 prompt 会被 TUI 输入框静默吞掉 ⇒ 调小 --max-chars。'
            )
        return self._await_answer(base_msgs, wait)

    def _await_answer(self, base_msgs: int, timeout: float) -> str:
        """等新 AI 消息落盘且答复正文稳定（连续两次读到同一份 ⇒ 收敛）。

        ⚠️ 必须用 `since=base_msgs` 只取**本轮新增**的消息 ——
        复用会话时历史消息还在，混进来会让 `read_answer` 返回上一轮的译文。
        """
        t0 = time.time()
        last, still, seen = '', 0, -1
        while time.time() - t0 < timeout:
            n = message_count(self.chat_dir)
            if n > base_msgs:
                seen = n
                text = read_answer(self.chat_dir, since_msgs=base_msgs)
                if text and text == last:
                    still += 1
                    if still >= 2:       # 连续 2 次读到同一份 ⇒ 输出收敛
                        return text
                else:
                    still = 0
                    last = text
            elif seen > 0:
                return last             # 消息数不再增长 ⇒ 收工
            time.sleep(1.5)
        return last

    def close(self):
        try:
            self.proc.close(force=True)
        except Exception:
            pass


# ── 译文提取：模型常把 JSON 包在 ```json 围栏里 ─────────────────────
FENCE = re.compile(r'```(?:json)?\s*(.*?)```', re.S)


def _scan_array(text: str, start: int) -> list | None:
    """从 `text[start] == '['` 起扫一个配平的 JSON 数组；成功返回解析结果。"""
    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == '\\':
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == '[':
            depth += 1
        elif ch == ']':
            depth -= 1
            if depth == 0:
                try:
                    data = json.loads(text[start:i + 1])
                except json.JSONDecodeError:
                    return None
                return data if isinstance(data, list) else None
    return None


def _salvage_json_array(text: str, want=None) -> list | None:
    """从混杂文本里捞出最外层的「可用」JSON 数组。

    ⚠️ 两个判据陷阱（都实测踩过）：
    1. 不能按「元素最多」挑 —— 模型常把外层包成单元素数组
       （`[{"id":…,"segs":{…}}]`），按元素数会挑中内层的 `["译1","译2"]`。
       ⇒ 按**跨度最大**挑。
    2. 不能只信「第一个 `[`」—— 答复里若先出现说明性文字里的数组
       （`说明：["译1","译2"] 是段`），快速路径会抓错对象。
       ⇒ 抓到的数组还得通过 `want()` 校验，不合格才继续往后扫。
    """
    want = want or (lambda a: bool(a))
    # 快速路径：第一个 `[` 到最后一个 `]` 通常就是答案
    lo = text.find('[')
    if lo >= 0:
        got = _scan_array(text, lo)
        if got is not None and want(got):
            return got
    # 兜底：逐个起点扫，取跨度最大的可用数组（外层优先）
    best, best_span = None, 0
    for start in range(len(text)):
        if text[start] != '[':
            continue
        got = _scan_array(text, start)
        if got is None or not want(got):
            continue
        end = text.find(']', start)
        span = end - start if end > start else 0
        if span > best_span:
            best, best_span = got, span
    return best


def _normalize_entry(x: object) -> dict | None:
    """规整一个数组元素；不像译文条目就返回 None。

    认两种形状：
    - `{"i": 3, "t": "译文"}` —— 本脚本的作业表形状（**优先**）
    - `{"id": "…", "segs": {field: [段]}}` / `{"id": "…", "segs": [{field,segs}]}`
      —— 旧版批次形状，保留兼容以便复用历史译文。
    """
    if not isinstance(x, dict):
        return None
    if isinstance(x.get('i'), int) and isinstance(x.get('t'), str):
        return {'i': x['i'], 't': x['t']}
    if not isinstance(x.get('id'), str):
        return None
    segs = x.get('segs')
    if isinstance(segs, list):
        segs = {s.get('field'): s.get('segs') for s in segs if isinstance(s, dict)}
    if not isinstance(segs, dict) or not segs:
        return None
    if not all(isinstance(v, list) for v in segs.values()):
        return None
    return {'id': x['id'], 'segs': segs}


def parse_translation(reply: str) -> list[dict] | None:
    """从答复里取出译文条目列表。

    ⚠️ 答复可能是**多个并排的 JSON 数组**（流式分块，每块各含部分条目），
    拼接后形如 `[{…}]\n[{…}]` ⇒ 必须全部捞出来按 `i` 合并，
    只取一个数组会丢掉绝大部分译文。
    """
    if not reply:
        return None
    text = reply.strip()
    m = FENCE.search(text)
    if m:
        text = m.group(1).strip()
    for cut in ('以下是', '译文如下', '说明：'):
        if cut in text:
            text = text.split(cut, 1)[-1]

    def usable(arr: list) -> bool:
        return any(_normalize_entry(x) for x in arr)

    # 逐个起点扫，把**所有**可用数组都收进来（不是只取一个）
    found: list[list] = []
    i = 0
    n = len(text)
    while i < n:
        if text[i] != '[':
            i += 1
            continue
        got = _scan_array(text, i)
        if got is None:
            i += 1
            continue
        if usable(got):
            found.append(got)
            i = text.find(']', i) + 1 or i + 1     # 跳到该数组之后继续扫
        else:
            i += 1
    if not found:
        return None
    merged: list[dict] = []
    seen_i: set = set()
    for arr in found:
        for e in arr:
            norm = _normalize_entry(e)
            if norm is None:
                continue
            key = norm.get('i', ('id', norm.get('id')))
            if key in seen_i:                       # 同一条重复（分块边界会重叠）
                continue
            seen_i.add(key)
            merged.append(norm)
    return merged or None


NO_TOOLS = (
    '这是一个纯文本翻译任务，不是编程任务。'
    '禁止调用任何工具（不要搜索代码、不要读文件、不要列目录、不要写文件）。'
    '不要分析代码库、不要思考工程问题，直接逐条翻译。'
)

TRANSLATE_RULES = (
    '下面给你一个 JSON 数组，元素是 {"i": 序号, "s": 英文段落}。\n'
    '请把每个 s 译为简体中文，输出一个同样长度的 JSON 数组，元素形如 {"i": 序号, "t": "译文"}。\n'
    '硬要求：\n'
    '1. **每个 i 都必须出现，个数与输入完全一致，不增不减、不合并**。\n'
    '2. 译文用简体中文，Go 术语按官方中文文档通用译法。\n'
    '3. 段落里的行内代码 `x`、**粗体**、链接 [a](b) 等 markdown 标记原样保留。\n'
    '4. 专有名词（函数名、类型名、Go 关键字 goroutine/channel/interface 等）保留原文。\n'
    '5. **只输出 JSON 数组，不要任何解释、不要代码围栏之外的文字。**'
)

_CJK = re.compile(r'[\u4e00-\u9fa5]')
_FENCE_HEAD = re.compile(r'^\s*```')
# 符号清单行：`- **`TypeReg`** —— `const TypeReg = '0'``
# ⚠️ 反引号前是**粗体**（`**`），不是直接反引号 ⇒ 正则必须容忍 `**`。
_SYMBOL_LIST = re.compile(r'^[-*]\s+(?:\*\*)?\s*`')


def is_prose(seg: str) -> bool:
    """这段是否**真需要翻译**。

    ⚠️ 这个判据是成败关键：把代码段/签名清单也丢给模型，它会（正确地）原样回显，
    然后整轮作废（实测 freebuff 思考 17,905 字后把 8 条输入原封不动吐了回来）。
    ⇒ 只送真散文段，模型没有「照抄」的对象。

    判据顺序：空段 / 围栏代码块 / 已含中文 / 符号清单行 ⇒ 都不算。
    """
    t = (seg or '').strip()
    if not t or _FENCE_HEAD.match(t) or _CJK.search(t) or _SYMBOL_LIST.match(t):
        return False
    return True


def collect_jobs(items: list[dict]) -> list[dict]:
    """把 N 个条目摊平成「待译散文段」作业表。

    每条作业记全回填坐标（哪条目的哪个 field 的第几段），收回来才能原位写回。
    """
    jobs = []
    for it in items:
        for p in it['pending']:
            for idx, seg in enumerate(p['segs']):
                if not is_prose(seg):
                    continue
                jobs.append({
                    'i': len(jobs),
                    's': seg,
                    'id': it['id'],
                    'field': p['field'],
                    'idx': idx,
                })
    return jobs


def build_prompt(jobs: list[dict]) -> str:
    """组装一轮提示词。

    ⚠️ 两条来自实战的约束：
    1. freebucks **按小时**计 ⇒ 每轮成本固定 ⇒ 每轮尽量塞满（`max_chars` 上限防超长）。
    2. 作业表要**逐条平铺**（`{"i":3,"s":"…"}`），而不是嵌套回原结构 ——
       嵌套会诱发模型「保持结构原样输出」，等于让它照抄。
    """
    payload = [{'i': j['i'], 's': j['s']} for j in jobs]
    body = json.dumps(payload, ensure_ascii=False)
    return NO_TOOLS + '\n\n' + TRANSLATE_RULES + f'\n\n输入（共 {len(jobs)} 条）：\n' + body


def fill_back(entries: list[dict], jobs: list[dict]) -> tuple[dict, list[str]]:
    """把模型回的译文按坐标填回原结构。

    返回 `(by_id, missing)`：`by_id[id][field]` 是 `{段序号: 译文}`，`missing` 是漏译坐标。
    """
    got: dict[int, str] = {}
    for e in entries:
        if not isinstance(e, dict):
            continue
        i, t = e.get('i'), e.get('t')
        if isinstance(i, int) and isinstance(t, str) and t.strip():
            got[i] = t
    by_id: dict[str, dict] = {}
    missing: list[str] = []
    for j in jobs:
        t = got.get(j['i'])
        if t is None:
            missing.append(f"{j['id']}#{j['field']}[{j['idx']}]")
            continue
        by_id.setdefault(j['id'], {}).setdefault(j['field'], {})[j['idx']] = t
    return by_id, missing


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--batch')
    ap.add_argument('--max-items', type=int, default=150, help='一轮塞多少条（默认整批）')
    ap.add_argument('--chunk', type=int, default=8, help='--probe 时取前几段试跑')
    ap.add_argument('--max-chars', type=int, default=6000,
                    help='每轮 prompt 总字符预算（实测 10,828 会被 TUI 静默吞掉；默认保守）')
    ap.add_argument('--resume', action='store_true')
    ap.add_argument('--probe', action='store_true', help='只跑第 1 轮，测成本与译文质量')
    ap.add_argument('--selftest', action='store_true')
    ap.add_argument('--debug-raw', action='store_true')
    ap.add_argument('--wait', type=int, default=300)
    args = ap.parse_args()

    if args.selftest:
        s = Session()
        try:
            r = s.ask('只回复这五个字符，不要任何其他内容：PING-OK', wait=120)
            ok = 'PING-OK' in r
            print(('✓ 连通 OK' if ok else '✗ 未拿到预期答复'))
            print('答复：', repr(r[:300]))
            if args.debug_raw or not ok:
                print('--- 原始 tail 1200 ---', file=sys.stderr)
                tail = re.sub(r'[ \t]{3,}', '  ', ANSI.sub('', s.raw()))[-1200:]
                print(tail, file=sys.stderr)
            sys.exit(0 if ok else 1)
        finally:
            s.close()

    if not args.batch:
        ap.error('需要 --batch 或 --selftest')

    src_file = OUT_DIR / f'{args.batch}.json'
    out_file = OUT_DIR / f'{args.batch}.translated.json'
    if not src_file.exists():
        sys.exit(f'未找到批次清单：{src_file}')

    src = json.loads(src_file.read_text(encoding='utf-8'))
    prev_translated: list[dict] = []
    done_jobs: set[tuple] = set()
    if out_file.exists():
        prev = json.loads(out_file.read_text(encoding='utf-8'))
        prev_translated = prev.get('translated', [])
        if args.resume:
            # ⚠️ 判据必须与 `collect_jobs` 的键**同形状**（三元组 id/field/idx）。
            #   早先这里从 `e['at']`（只有 id 的二维列表）取键，形状不匹配 ⇒
            #   `--resume` 永远命中 0 条、每次都重跑全部，是「静默的部分成功」的帮凶。
            for e in prev_translated:
                if not isinstance(e, dict):
                    continue
                node = e.get('id')
                for field, idxmap in (e.get('segs') or {}).items():
                    if not isinstance(idxmap, list):
                        continue
                    for item in idxmap:
                        if isinstance(item, dict) and isinstance(node, str):
                            done_jobs.add((node, field, int(item.get('idx', -1))))
            print(f'断点续跑：已完成 {len(done_jobs)} 段', flush=True)

    todo = src['items'][: args.max_items] if args.max_items else src['items']
    jobs = [j for j in collect_jobs(todo) if (j['id'], j['field'], j['idx']) not in done_jobs]
    if args.probe:
        jobs = jobs[: args.chunk]
    if not jobs:
        print('没有待译段落。')
        return

    # 按**字符预算**分组：freebucks 按小时计 ⇒ 每轮成本固定 ⇒ 每轮尽量塞满。
    # ⚠️ 预算要算**提示词自身开销**（NO_TOOLS + 规则 + 格式说明 ≈ 700 字符），
    #   否则「段落合计 ≤ 预算」但加上包装就超了 ⇒ 触发 TUI 静默吞 prompt。
    # ⛔ 另外 TUI 输入框有上限（实测 10,828 字符静默失败）⇒ 默认预算收到 6000。
    overhead = len(build_prompt([]))
    budget = max(1000, args.max_chars - overhead)
    chunks, cur, cur_len = [], [], 0
    for j in jobs:
        L = len(j['s'])
        if cur and cur_len + L > budget:
            chunks.append(cur)
            cur, cur_len = [], 0
        cur.append(j)
        cur_len += L
    if cur:
        chunks.append(cur)

    session = Session()
    collected: list[dict] = prev_translated[:]
    print(f'待译 {len(jobs)} 段（来自 {len(todo)} 条），分 {len(chunks)} 轮'
          f'（每轮 ≤{args.max_chars} 字符，提示词开销 {overhead}）', flush=True)
    try:
        # ⚠️ 用 while 而非 for/enumerate：下面要能在运行中**改写 chunks**（提交失败降档）
        i = 0
        while i < len(chunks):
            group = chunks[i]
            round_no = i + 1
            i += 1
            t0 = time.time()
            prompt = build_prompt(group)
            span = f"{group[0]['id']} … {group[-1]['id']}"
            print(f'[轮 {round_no}/{len(chunks)}] {len(group)} 段 / {len(prompt)} 字符：{span}', flush=True)
            try:
                reply = session.ask(prompt, wait=args.wait)
            except PromptRejected as e:
                # ⛔ 不是网络/额度问题 ⇒ 降档重排到队尾，别再等满 timeout
                print(f'  ✗ {e}', flush=True)
                if len(group) == 1:
                    print('  ⛔ 单段都发不进去 ⇒ 本批放弃（prompt 内容本身有问题）', flush=True)
                    break
                half = max(1, len(group) // 2)
                chunks[i:i] = [group[:half], group[half:]]
                print(f'  ↩ 拆成 {half} + {len(group) - half} 段重排到队尾', flush=True)
                continue
            except Exception as e:
                print(f'  ✗ 会话异常：{type(e).__name__}: {e}', flush=True)
                break
            got = parse_translation(reply)
            if not got:
                print(f'  ✗ 未解析出译文（答复 {len(reply)} 字符：{reply[:200]!r}）', flush=True)
                if args.debug_raw:
                    print(reply[:3000], file=sys.stderr)
                continue
            by_id, missing = fill_back(got, group)
            # 逐条按原结构存回（保持 field/idx 坐标，供落盘脚本原位替换）
            # ⚠️ 同一个 id 可能跨轮出现 ⇒ 合并进已有条目，别重复追加
            #   （重复会让 apply 端拿到两条同 id 记录，校验时互相覆盖）。
            for item_id, fields in by_id.items():
                merged: dict[str, dict] = {}
                for existing in collected:
                    if existing.get('id') == item_id:
                        for f, lst in (existing.get('segs') or {}).items():
                            merged.setdefault(f, {}).update(
                                {int(x['idx']): x['text'] for x in lst if isinstance(x, dict) and 'idx' in x})
                for field, idxmap in fields.items():
                    merged.setdefault(field, {}).update(idxmap)
                segs = {
                    f: [{'idx': i, 'text': t} for i, t in sorted(d.items())]
                    for f, d in merged.items()
                }
                collected[:] = [e for e in collected if e.get('id') != item_id]
                collected.append({'id': item_id, 'segs': segs})
            if missing:
                print(f'  ⚠ 漏译 {len(missing)} 段：{missing[:5]}', flush=True)
            print(f'  ✓ 收 {len(by_id)}/{len({j["id"] for j in group})} 条'
                  f'（{len(group) - len(missing)}/{len(group)} 段），用时 {time.time() - t0:.0f}s', flush=True)
            # 每轮即写，中断也不丢已译内容
            payload = {'batch': args.batch, 'translated': collected}
            out_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    finally:
        session.close()

    print(f'✔ 本次收 {len(collected) - len(prev_translated)} 条 → {out_file}')


if __name__ == '__main__':
    main()
