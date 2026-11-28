/**
 * 掌握账本（mastery.json）的读写管线：地形迷雾的唯一新真源。
 *
 * 它记录的是新事实——"你对某节点验证过理解"——不是对节点池/边表的复写，
 * 过得了"读法不得变写法"的纪律。契约与六大数据切片同一条 /api/data：
 * 只读部署（Vercel 静态托管）退回 localStorage，写盘失败同样本地应急。
 */
import { READ_ONLY_DEPLOYMENT } from './deploymentMode';

export const MASTERY_FILE = 'mastery.json';
const MASTERY_STORAGE_KEY = 'knowledge_os_mastery_v1';

export interface MasteryRecord {
  [nodeId: string]: { level: number; checkedAt: string } | undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readLocal(): MasteryRecord | null {
  try {
    const raw = window.localStorage.getItem(MASTERY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as MasteryRecord;
  } catch {
    return null;
  }
}

function writeLocal(record: MasteryRecord): void {
  try {
    window.localStorage.setItem(MASTERY_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // 配额满 / 隐私模式：本地备份失败不影响主流程
  }
}

function sanitize(raw: unknown): MasteryRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: MasteryRecord = {};
  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.level !== 'number' || typeof e.checkedAt !== 'string') continue;
    out[id] = { level: e.level, checkedAt: e.checkedAt };
  }
  return out;
}

/** 读账本：服务端 → 404/失败回落 localStorage → 都没有 = 空账本。 */
export async function loadMastery(): Promise<{ record: MasteryRecord; warning?: string }> {
  if (READ_ONLY_DEPLOYMENT) {
    return { record: readLocal() ?? {} };
  }
  let res: Response;
  try {
    res = await fetch(`/api/data?file=${MASTERY_FILE}`, { cache: 'no-store' });
  } catch (error) {
    return { record: readLocal() ?? {}, warning: `掌握账本请求失败，暂用浏览器本地：${messageOf(error)}` };
  }
  if (res.status === 404) return { record: readLocal() ?? {} };
  if (!res.ok) {
    return { record: readLocal() ?? {}, warning: `掌握账本读取失败（HTTP ${res.status}），暂用浏览器本地` };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch (error) {
    return { record: readLocal() ?? {}, warning: `掌握账本不是合法 JSON：${messageOf(error)}` };
  }
  const clean = sanitize(body);
  if (!clean) {
    return { record: readLocal() ?? {}, warning: 'data/mastery.json 形状不合法，已保留原文件并禁止回写，暂用浏览器本地' };
  }
  return { record: clean };
}

export type MasterySaveResult = 'ok' | 'conflict' | 'failed';

/**
 * 写账本。可写环境下服务端是真源；失败/冲突时本地应急。
 * 服务端形状校验失败的情形由 loadMastery 的禁止回写语义承接（serverWritable=false）。
 */
export async function saveMastery(
  record: MasteryRecord,
  serverWritable: boolean,
): Promise<MasterySaveResult> {
  if (READ_ONLY_DEPLOYMENT || !serverWritable) {
    writeLocal(record);
    return 'ok';
  }
  try {
    const res = await fetch(`/api/data?file=${MASTERY_FILE}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (res.ok) return 'ok';
    writeLocal(record);
    return res.status === 409 ? 'conflict' : 'failed';
  } catch {
    writeLocal(record);
    return 'failed';
  }
}
