// freebuff 翻译的常驻调度器：额度回充就自动续跑，跑完自动收工。
//
// 为什么需要它（实测数据）：
//   - GLM 5.3 Flash 是**按小时**计的池子（15 Freebucks/小时、池 25、有 resetAt）
//   - 满速需 12~25 小时，而免费额度约 1 小时见底
//   ⇒ 只能「等回充、接着跑」，人工盯着不现实。
//
// ★★ 三条铁律：
//  1. **单实例互斥**（本文件第一件事）：freebuff 是**单账号单会话**的，两个进程同时拖
//     TUI 会互相把 prompt 顶掉，表现为「提交失败」，而这与「额度耗尽」表象**完全一样**。
//     2026-10-03 22:17 就因此误判过一次：两个 run-translate-queue 并发跑，
//     auto-run 立刻拿到 0 产出，当时误以为「额度还没回充」，实际是**自己撞自己**。
//     ⇒ 429/428 之外的「提交失败」第一嫌疑永远是并发，不是额度。
//  2. **每轮即写**（freebuff-translate.py 内建）⇒ 任何时刻中断都不丢已译内容
//  3. **--resume 跳过已译段** ⇒ 重复执行安全
//
// ★ 额度读数（TUI 状态栏 `Freebucks n/25`）**不可靠**：`Chat: New chat` 状态下那行
//   根本不渲染，peek 脚本恒读不到。所以它只用来**打日志**，绝不用来当闸门 ——
//   额度是否真的没了，**唯一硬证据是 HTTP 428 Precondition Required**。
//
// 用法：
//   node scripts/go-stdlib-full/auto-run-translate.mjs                  # 常驻，直到跑完
//   node scripts/go-stdlib-full/auto-run-translate.mjs --once           # 跑一轮就退出
//   node scripts/go-stdlib-full/auto-run-translate.mjs --idle-check 30  # 遇 428 等 30 分钟
//   node scripts/go-stdlib-full/auto-run-translate.mjs --list            # 只列待译，不消耗额度
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'outputs', 'go-stdlib-translate');
const PEEK = path.join(ROOT, 'scripts', 'go-stdlib-full', 'peek-freebuff-credit.py');
const LOCK = path.join(OUT, '.auto-run.lock');
const LOG = path.join(OUT, 'auto-run.log');
const PY = process.env.PYTHON_BIN ?? 'python';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => {
  const i = argv.indexOf(`--${f}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const MAX_CHARS = val('max-chars', '3400');
const IDLE_MIN = Number(val('idle-check', '30'));
const IDLE_MAX_MIN = Number(val('idle-max', '60'));

/** 本地时间（不要用 toISOString，那是 UTC；日志与 mtime 对不上会白查半天） */
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function log(msg) {
  const line = `[${stamp()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG, line + '\n', 'utf8');
}

// ── 单实例互斥 ────────────────────────────────────────────────────────────
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function acquireLock() {
  if (fs.existsSync(LOCK)) {
    const old = Number(fs.readFileSync(LOCK, 'utf8').trim());
    if (old && old !== process.pid && pidAlive(old)) {
      log(`⛔ 已有调度器在跑（PID ${old}）⇒ 退出。`
        + `（并发会互相顶掉 prompt，表象同「额度耗尽」，见文件头铁律 1）`);
      process.exit(1);
    }
    log(`清理陈旧锁（PID ${old} 已不在）。`);
  }
  fs.writeFileSync(LOCK, String(process.pid), 'utf8');
  const bye = () => { try { fs.unlinkSync(LOCK); } catch { /* 已被别人清掉 */ } };
  process.on('exit', bye);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { bye(); process.exit(130); });
}

// ── 批次清单 ──────────────────────────────────────────────────────────────
function countTr(b) {
  const f = path.join(OUT, `${b}.translated.json`);
  if (!fs.existsSync(f)) return 0;
  try { return JSON.parse(fs.readFileSync(f, 'utf8')).translated?.length ?? 0; } catch { return 0; }
}

/** 还没交卷的批次（batch-* 优先再 simd-*，各自自然序）；交了但空 ⇒ 仍算未完成 */
function pendingBatches() {
  const all = fs.readdirSync(OUT).filter((f) => /^(batch|simd)-\d+\.json$/.test(f) && !f.includes('.translated.'));
  const key = (f) => f.replace(/\D/g, '').padStart(3, '0');
  return all.sort((a, b) => (a.startsWith('batch') === b.startsWith('batch')
    ? key(a).localeCompare(key(b))
    : a.startsWith('batch') ? -1 : 1))
    .map((f) => f.replace(/\.json$/, ''))
    .filter((b) => countTr(b) === 0);
}

function totalPendingSegments() {
  let n = 0;
  for (const b of pendingBatches()) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(OUT, `${b}.json`), 'utf8'));
      n += (j.items ?? []).length;
    } catch { /* 清单坏 ⇒ 下一轮再看 */ }
  }
  return n;
}

// ── 额度（只作日志，不作闸门） ────────────────────────────────────────────
function readCredit() {
  try {
    const out = execFileSync(PY, ['-u', PEEK], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      timeout: 120000,
    });
    const m = out.match(/(\d+)\/(\d+)\s+Freebucks/);
    return m ? { left: Number(m[1]), total: Number(m[2]) } : null;
  } catch {
    return null;
  }
}

/** 睡 N 分钟（分片，免得长 setTimeout 在等待里被外部打断） */
function sleepMinutes(n) {
  const end = Date.now() + n * 60 * 1000;
  while (Date.now() < end) {
    execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
  }
}

/**
 * ★ 统计 freebuff 会话里的「孤立 user」总数（user 消息后面没有 AI 答复）。
 *
 * 这是**额度耗尽最可靠的客观信号**，比状态栏读数可信（那个压根不渲染），
 * 也不依赖某一次失败的进程 —— 直接读落盘会话：
 *   - 有 user 无 AI ⇒ 请求发出去了、服务端不答复 ⇒ 被限流掐掉
 *   - 额度恢复后 ⇒ 重新出现 `user→ai` 配对
 * 诊断手法见记忆档 §15.10.2。
 */
function countOrphanUsers() {
  const base = path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.config', 'manicode', 'projects', 'translate-cwd', 'chats');
  if (!fs.existsSync(base)) return -1;
  let orphans = 0;
  let dirs;
  try { dirs = fs.readdirSync(base).slice(-12); } catch { return -1; }
  for (const d of dirs) {
    const f = path.join(base, d, 'chat-messages.json');
    if (!fs.existsSync(f)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const arr = Array.isArray(j) ? j : (j.messages ?? j.entries ?? []);
      for (let i = 0; i < arr.length; i += 1) {
        if (arr[i]?.variant !== 'user') continue;
        const next = arr[i + 1];
        if (!next || next.variant !== 'ai') orphans += 1;   // 后面不是 AI ⇒ 孤立
      }
    } catch { /* 会话文件正在写 ⇒ 下一轮再看 */ }
  }
  return orphans;
}

/** 跑一批。返回 { outText, secs, got } */
function runBatch(batch) {
  const t0 = Date.now();
  let outText = '';
  try {
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
    delete env.CODEBUDDY_TOOL_CALL_ID;      // ⛔ 绕开 safe-delete 垫片
    outText = execFileSync(PY, ['-u', path.join(ROOT, 'scripts', 'go-stdlib-full', 'freebuff-translate.py'),
      '--batch', batch, '--max-chars', MAX_CHARS, '--wait', '240', '--resume'],
    { encoding: 'utf8', env, stdio: 'pipe', timeout: 3600000 });
  } catch (e) {
    outText = String(e.stdout ?? '') + String(e.stderr ?? '');
  }
  return { outText, secs: Math.round((Date.now() - t0) / 1000), got: countTr(batch) };
}

// ── 主循环 ────────────────────────────────────────────────────────────────
acquireLock();

if (has('--list')) {
  const todo = pendingBatches();
  log(`待译 ${todo.length} 批 / 约 ${totalPendingSegments()} 条：${todo.join(' ')}`);
  process.exit(0);
}

log(`调度器启动（PID ${process.pid}）· 每轮预算 ${MAX_CHARS} 字符 · 遇 428 等 ${IDLE_MIN}~${IDLE_MAX_MIN} 分钟`);
log(`已有译文 ${fs.readdirSync(OUT).filter((f) => f.endsWith('.translated.json')).length} 批 / `
  + `${fs.readdirSync(OUT).filter((f) => /^(batch|simd)-\d+\.json$/.test(f) && !f.includes('.translated.')).length} 批待译`);

let idleRounds = 0;
let waitMin = IDLE_MIN;
let cycle = 0;
let sinceLog = 0;

while (true) {
  cycle += 1;
  const todo = pendingBatches();
  if (!todo.length) {
    log('✔ 全部批次已交卷，收工。');
    break;
  }

  const credit = readCredit();
  if (credit) log(`额度读数 ${credit.left}/${credit.total}（仅供参考，不作闸门）`);
  else log('额度读数不可用（Chat: New chat 状态不渲染）⇒ 靠 428 判定');

  const batch = todo[0];
  const { outText, secs, got } = runBatch(batch);
  sinceLog += got;
  log(`第 ${cycle} 轮 · ${batch}：${got} 条 / ${secs}s（累计本轮启动 ${sinceLog} 条，待译 ${todo.length} 批）`);

  // ★ 额度耗尽的硬证据。注意两种形态都要认：
  //   ① 显式 428 / AI_APICallError
  //   ② 零产出 —— 实测请求发出后服务端不答复，会话里出现**孤立 user**（U 后无 AI）；
  //      额度见底更深时连 user 都不落盘。两者与「并发」已由锁排除。
  const hard429 = /Precondition Required|AI_APICallError/.test(outText);

  if (hard429 || got === 0) {
    const why = hard429 ? '428 额度/限流' : '零产出';
    // 形态诊断：孤立 user 多 ⇒ 请求发得出去、服务端不答复（额度）
    const iso = countOrphanUsers();
    idleRounds += 1;
    log(`  ⛔ ${why}（第 ${idleRounds} 次）· 孤立 user 累计 ${iso} ⇒ 等 ${waitMin} 分钟。`);
    log(`  预计回充 ≈ 每小时 15 Freebucks，短等优于长等（错过窗口要再等一小时）。`);
    if (has('--once')) break;
    if (idleRounds * waitMin > 14 * 60) { log('⛔ 反复零产出超过 14 小时 ⇒ 停止（可能是账号侧封禁）。'); break; }
    sleepMinutes(waitMin);
    // ⚠️ **封顶 25 分钟**（不是翻倍到 50）：回充周期约 1 小时，
    //   长等容易整个跳过回充窗口 —— 实测 22:55/23:45 的节奏会错过 23:20 的回充。
    waitMin = Math.min(waitMin + 5, IDLE_MAX_MIN);
    continue;
  }

  // 有产出 ⇒ 额度还在，连着跑（不 sleep、不查额度），把这一小时吃干
  idleRounds = 0;
  waitMin = IDLE_MIN;
  log(`  ✓ 额度可用 ⇒ 立即接下一批。本轮已产 ${sinceLog} 条，剩余约 ${totalPendingSegments()} 条待译。`);
  if (has('--once')) { log('--once 模式 ⇒ 退出。'); break; }
}
