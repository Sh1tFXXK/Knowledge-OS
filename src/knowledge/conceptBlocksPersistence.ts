/**
 * 积木画布存档的读写管线。
 *
 * data/concept-blocks.json 是真源（与六大数据切片走同一条 /api/data 契约）；
 * localStorage 降级为只读部署（Vercel 静态托管）的存档，以及可写环境写盘失败时的应急备份。
 * 沿用切片纪律：服务端文件在但形状不合法时不采信、并**禁止回写**（防止把外部数据
 * 用本地空解释覆盖掉），此时画布退回 localStorage 行为。
 */
import { READ_ONLY_DEPLOYMENT } from './deploymentMode';
import {
  CONCEPT_BLOCKS_STORAGE_KEY,
  loadConceptBlocksSaveFromStorage,
  migrateConceptBlocksSave,
  parseConceptBlocksSave,
  type ConceptBlocksDefaults,
  type ConceptBlocksSave,
} from './conceptBlocks';

const CONCEPT_BLOCKS_FILE = 'concept-blocks.json';

export type ConceptBlocksSaveSource = 'server' | 'localStorage' | 'defaults';

export interface ConceptBlocksLoadResult {
  save: ConceptBlocksSave;
  source: ConceptBlocksSaveSource;
  /** 服务端文件缺失时需要一次性上传的载荷（把 localStorage 存档或默认画布立为真源）；其余场景 null */
  importPayload: ConceptBlocksSave | null;
  /** true = 允许 PUT 回写；false = 只读部署或服务端文件形状校验失败 */
  serverWritable: boolean;
  /** 不影响使用但要上报的问题 */
  warning?: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeLocalStorage(save: ConceptBlocksSave): void {
  try {
    window.localStorage.setItem(CONCEPT_BLOCKS_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // 配额满 / 隐私模式：本地备份失败不影响主流程
  }
}

function localFallback(defaults: ConceptBlocksDefaults, warning?: string): ConceptBlocksLoadResult {
  return {
    save: loadConceptBlocksSaveFromStorage(window.localStorage, defaults),
    source: 'localStorage',
    importPayload: null,
    serverWritable: false,
    warning,
  };
}

export async function loadConceptBlocks(defaults: ConceptBlocksDefaults): Promise<ConceptBlocksLoadResult> {
  // 只读部署没有 /api/data 写路径：行为与迁移前完全一致（纯 localStorage）
  if (READ_ONLY_DEPLOYMENT) {
    return {
      save: loadConceptBlocksSaveFromStorage(window.localStorage, defaults),
      source: 'localStorage',
      importPayload: null,
      serverWritable: false,
    };
  }

  let res: Response;
  try {
    res = await fetch(`/api/data?file=${CONCEPT_BLOCKS_FILE}`, { cache: 'no-store' });
  } catch (error) {
    return localFallback(defaults, `积木画布存档请求失败，暂用浏览器本地存档：${messageOf(error)}`);
  }

  if (res.status === 404) {
    // 文件还不存在：本地存档（或默认画布）一次性上传立为真源
    const local = loadConceptBlocksSaveFromStorage(window.localStorage, defaults);
    const hadLocalSave = (() => {
      try {
        return window.localStorage.getItem(CONCEPT_BLOCKS_STORAGE_KEY) != null;
      } catch {
        return false;
      }
    })();
    return {
      save: local,
      source: hadLocalSave ? 'localStorage' : 'defaults',
      importPayload: local,
      serverWritable: true,
    };
  }

  if (!res.ok) {
    return localFallback(defaults, `积木画布存档读取失败（HTTP ${res.status}），暂用浏览器本地存档`);
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch (error) {
    return localFallback(defaults, `积木画布存档不是合法 JSON，暂用浏览器本地存档：${messageOf(error)}`);
  }
  const parsed = parseConceptBlocksSave(body);
  if (!parsed) {
    // 形状不合法：不采信、禁止回写，退回 localStorage（切片纪律）
    return localFallback(defaults, 'data/concept-blocks.json 形状不合法，已保留原文件并禁止回写，暂用浏览器本地存档');
  }
  return {
    save: migrateConceptBlocksSave(parsed, defaults),
    source: 'server',
    importPayload: null,
    serverWritable: true,
  };
}

export type ConceptBlocksSaveResult = 'ok' | 'conflict' | 'failed';

/**
 * 防抖后的保存出口。真源是 data/concept-blocks.json；
 * 写盘失败或外部修改冲突（409）时把载荷落到 localStorage 应急，等用户刷新裁决。
 * @param serverWritable 加载阶段判定的回写许可（服务端文件形状坏 / 只读部署时为 false）
 */
export async function saveConceptBlocks(
  save: ConceptBlocksSave,
  serverWritable: boolean,
): Promise<ConceptBlocksSaveResult> {
  if (READ_ONLY_DEPLOYMENT || !serverWritable) {
    writeLocalStorage(save);
    return 'ok';
  }
  try {
    const res = await fetch(`/api/data?file=${CONCEPT_BLOCKS_FILE}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(save),
    });
    if (res.ok) return 'ok';
    writeLocalStorage(save);
    return res.status === 409 ? 'conflict' : 'failed';
  } catch {
    writeLocalStorage(save);
    return 'failed';
  }
}
