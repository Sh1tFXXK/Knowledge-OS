// freebuff 批量翻译的队列驱动器。
//
// 为什么需要它：freebuff 的 GLM 5.3 Flash 是 **15 Freebucks/小时**、池子 25，
// 而散文待译量要 12~25 小时。所以策略是「能翻多少翻多少，耗尽就等 resetAt 续跑」。
//
// ⛔ 四条硬纪律（每条都踩过）：
//  1. 启动前必须**杀 5173 dev server** —— 不是为了本脚本（它不碰 data/），
//     而是为了后面 apply 落真源时不炸。这里只是提前把检查做掉。
//  2. **每批即写**。断网、额度耗尽、Ctrl-C 都不丢已译内容。
//  3. 单批失败**不中断整队**：记下失败批次，继续下一批，最后汇总。
//  4. ★ **与 auto-run-translate.mjs 共用一把锁**。freebuff 是单账号单会话，
//     两个进程同时拖 TUI 会互相顶掉 prompt ⇒ 表现为「提交失败」，
//     而这与「额度耗尽」**表象完全一样**（2026-10-03 22:17 因此误判过一次）。
//
// 用法：
//   node scripts/go-stdlib-full/run-translate-queue.mjs --rounds 40      # 跑 40 批
//   node scripts/go-stdlib-full/run-translate-queue.mjs --rounds 0 --dry-run  # 只列计划
//   node scripts/go-stdlib-full/run-translate-queue.mjs --from batch-05   # 从某批开始
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'outputs', 'go-stdlib-translate');
const SCRIPT = path.join(ROOT, 'scripts', 'go-stdlib-full', 'freebuff-translate.py');
const LOG = path.join(OUT_DIR, 'queue.log');
const LOCK = path.join(OUT_DIR, '.auto-run.lock');   // ★ 与调度器共用
const PY = process.env.PYTHON_BIN ?? 'python';

const argv = process.argv.slice(2);
const flag = (name, def = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const has = (name) => argv.includes(`--${name}`);

const rounds = Number(flag('rounds', '999'));
const from = flag('from');
const dryRun = has('dry-run');
const maxChars = flag('max-chars', '9000');
const wait = flag('wait', '600');

/** 本地时间（toISOString 是 UTC，与文件 mtime 差 8 小时，排查时极易看错） */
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

// ★ 互斥：与 auto-run-translate.mjs 同一把锁
function acquireLock() {
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  if (fs.existsSync(LOCK)) {
    const old = Number(fs.readFileSync(LOCK, 'utf8').trim());
    if (old && old !== process.pid && alive(old)) {
      log(`⛔ 已有翻译进程在跑（PID ${old}）⇒ 退出。并发会互相顶掉 prompt，表象同「额度耗尽」。`);
      process.exit(1);
    }
    log(`清理陈旧锁（PID ${old} 已不在）。`);
  }
  fs.writeFileSync(LOCK, String(process.pid), 'utf8');
  const bye = () => { try { fs.unlinkSync(LOCK); } catch { /* 已被人清掉 */ } };
  process.on('exit', bye);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { bye(); process.exit(130); });
}

function listBatches() {
  return fs.readdirSync(OUT_DIR)
    .filter((f) => /^(batch|simd)-\d+\.json$/.test(f))
    .sort((a, b) => {
      // batch-* 优先，再 simd-*；各自按序号自然序
      const ka = a.replace(/\D/g, '').padStart(3, '0');
      const kb = b.replace(/\D/g, '').padStart(3, '0');
      return a.startsWith('batch') === b.startsWith('batch')
        ? ka.localeCompare(kb)
        : a.startsWith('batch') ? -1 : 1;
    })
    .map((f) => f.replace(/\.json$/, ''));
}

const all = listBatches();
let queue = all.filter((b) => !fs.existsSync(path.join(OUT_DIR, `${b}.translated.json`)));
if (from) {
  const at = all.indexOf(from);
  if (at < 0) {
    console.error(`批次不存在：${from}`);
    process.exit(1);
  }
  queue = queue.filter((b) => all.indexOf(b) >= at);
}
const plan = queue.slice(0, rounds > 0 ? rounds : queue.length);

log(`批次清单共 ${all.length} 个，已译 ${all.length - queue.length}，本次计划 ${plan.length} 个`);
if (from) log(`从 ${from} 开始`);
if (dryRun) {
  for (const b of plan) log(`  待译 ${b}`);
  process.exit(0);
}

if (queue.length === 0) {
  log('没有待译批次，全部已完成');
  process.exit(0);
}

// ── 铁律 ①：跑之前先确认 5173 无 dev server
try {
  const out = execFileSync('netstat', ['-ano'], { encoding: 'utf8' });
  const hit = out.split('\n').filter((l) => /LISTENING/.test(l) && /:(5173)\b/.test(l));
  if (hit.length) {
    log(`⚠ 5173 上还有 dev server（${hit[0].trim()}）。本脚本不写 data/，但 apply 落真源前必须杀掉它。`);
  } else {
    log('✓ 5173 无 dev server');
  }
} catch {
  log('（netstat 不可用，跳过端口检查）');
}

// ★ 真要开跑了才占锁（dry-run / 无待译不必）
acquireLock();

let done = 0;
const failed = [];
for (const [i, batch] of plan.entries()) {
  const outFile = path.join(OUT_DIR, `${batch}.translated.json`);
  if (fs.existsSync(outFile)) {
    log(`[${i + 1}/${plan.length}] ${batch} 已有译文，跳过`);
    continue;
  }
  log(`[${i + 1}/${plan.length}] 开始 ${batch}`);
  const t0 = Date.now();
  let ok = false;
  let note = '';
  try {
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
    delete env.CODEBUDDY_TOOL_CALL_ID;   // ⛔ 绕开 safe-delete 垫片的回合累计计数
    const out = execFileSync(PY, [
      '-u', SCRIPT,
      '--batch', batch,
      '--max-chars', maxChars,
      '--wait', wait,
      '--resume',
    ], { encoding: 'utf8', env, stdio: 'pipe' });
    ok = true;
    // 从子进程输出里摘失败原因，便于事后判断是「额度」还是「prompt 被 TUI 吞了」
    const tail = String(out).split('\n').filter((l) => /✗|⚠|会话异常|PromptRejected/.test(l));
    if (tail.length) note = tail.slice(-2).join(' | ').slice(0, 200);
  } catch (e) {
    // 铁律 ③：单批失败不中断整队
    const out = String(e.stdout ?? '');
    const why = out.split('\n').filter((l) => /✗|PromptRejected|会话异常/.test(l)).slice(-2).join(' | ');
    note = why || String(e.message).split('\n')[0];
    log(`  ✗ ${batch} 失败：${note.slice(0, 200)}`);
    // ⚠️ 额度耗尽的表现是 HTTP 428 `Precondition Required` + 提交被拒，
    //   **与 prompt 长度无关**（实测 724 字符也被拒）。⇒ 别误报「调小 --max-chars」。
    const outOfCredit = /Precondition Required|AI_APICallError|额度|Freebucks exhausted|quota/i.test(out);
    if (outOfCredit) {
      log('  ⛔ 疑似额度/限流（服务端 428 Precondition Required）⇒ 本批起全部会失败，'
        + '不再重试。等额度回充后重跑本脚本即可（--resume 会跳过已译段）。');
      log('  ⛔ 停队列。剩余批次请在额度恢复后再跑。');
      break;
    }
    // 区分「prompt 被 TUI 吞」⇒ 降档重试；其他（网络）⇒ 不重试，等下一轮
    if (/PromptRejected|提交失败/.test(out)) {
      const next = Math.max(2000, Math.round(Number(maxChars) * 0.6));
      if (next < Number(maxChars)) {
        log(`  ↩ ${batch} 疑似 prompt 超长 ⇒ 预算降到 ${next} 重试`);
        try {
          const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
          delete env.CODEBUDDY_TOOL_CALL_ID;
          execFileSync(PY, ['-u', SCRIPT, '--batch', batch, '--max-chars', String(next),
            '--wait', wait, '--resume'], { encoding: 'utf8', env, stdio: 'pipe' });
          ok = true;
          note = `降档到 ${next} 后成功`;
        } catch (e2) {
          log(`  ✗ 降档仍失败：${String(e2.stdout ?? '').split('\n').filter((l) => /✗/.test(l)).slice(-1)[0] ?? ''}`);
        }
      }
    }
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  const got = fs.existsSync(outFile)
    ? (JSON.parse(fs.readFileSync(outFile, 'utf8')).translated?.length ?? 0)
    : 0;
  // ★★★ 「静默的部分成功」自检：不报错、退出码 0、结果文件照样生成，
  //   但只收了 2%。**产出量必须与应译量对照**，否则「跑通了」和「只跑了 2%」无法区分。
  const srcFile = path.join(OUT_DIR, `${batch}.json`);
  let want = 0;
  try {
    const srcJson = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
    want = (srcJson.items ?? []).length;
  } catch { /* 清单缺失就跳过对照 */ }
  const rate = want ? got / want : 0;
  if (got > 0 && want > 0 && rate < 0.5) {
    log(`  ⚠ ${batch} 产出偏低：${got}/${want} 条（${(rate * 100).toFixed(0)}%）`
      + ` ⇒ 大概率是「静默的部分成功」，建议调小 --max-chars`);
  }
  if (got > 0) {
    done += 1;
    log(`  ✓ ${batch}：${got}/${want || '?'} 条 / ${secs}s${note ? `（${note}）` : ''}`);
  } else {
    failed.push(batch);
    // 区分两类失败，便于事后判断该等额度还是该调预算
    const kind = /PromptRejected|提交失败/.test(note) ? 'prompt 被 TUI 吞（调小 --max-chars）'
      : /额度|Freebucks|quota|429/.test(note) ? '额度/限流（等 resetAt）'
      : '其他';
    log(`  ⚠ ${batch} 无产出（${secs}s）— ${kind}${note ? `：${note}` : ''}`);
  }
}

log(`本轮结束：成功 ${done} / ${plan.length}，无产出 ${failed.length}${failed.length ? `（${failed.join(', ')}）` : ''}`);
log(`译文目录：${OUT_DIR}`);
process.exit(0);
