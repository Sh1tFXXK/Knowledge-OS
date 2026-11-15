// 测 freebuff TUI 输入框能吞多长的 prompt —— 找出「发出去 / 被吞掉」的边界。
//
// ★ 为什么必须实测：10,828 字符的 prompt 静默失败（会话目录建了、
//   chat-messages.json 始终不出现、日志停在 fingerprint）⇒ 没有任何报错，
//   看起来像「模型在慢慢想」，实则根本没提交。
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const PY = process.env.PYTHON_BIN ?? 'python';
const script = path.join('scripts', 'go-stdlib-full', 'probe-prompt-length.py');
const sizes = (process.argv[2] ?? '2000,4000,6000,8000,12000').split(',').map(Number);

for (const n of sizes) {
  process.stdout.write(`── ${n} 字符 ── `);
  const t0 = Date.now();
  try {
    const out = execFileSync(PY, ['-u', script, String(n)], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      timeout: 240000,
    });
    const last = out.trim().split('\n').pop();
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s  ${last}`);
  } catch (e) {
    console.log(`失败：${String(e.message).split('\n')[0]}`);
  }
}
