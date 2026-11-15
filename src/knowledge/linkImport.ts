export interface LinkImportRequest {
  url: string;
  parentTreeNodeId: string;
  translate: boolean;
}

export interface LinkImportResult {
  ok: true;
  nodeId: string;
  treeNodeId: string;
  title: string;
  sourceUrl: string;
  sourceHost: string;
  language: string;
  translated: boolean;
  nodeCount: number;
  rootCount: number;
  relationCount: number;
  sectionCount: number;
  questionCount: number;
  categories: string[];
  /**
   * `outline` —— 通用网页导入：文章 → 章节 → 子章节（扁平大纲）
   * `go-doc`  —— pkg.go.dev 文档导入：包 → 类别（常量/变量/函数/类型）→ 元素 → 类型成员，
   *              另有官方直接子包（`group = '子包'`）
   */
  structureMode: 'outline' | 'go-doc';
  markdownPath: string;
  /** ↓ 仅 `structureMode: 'go-doc'` 有 —— 见 scripts/import/go-doc-importer.mjs */
  packagePath?: string;
  packageVersion?: string;
  /** API 元素数（常量 + 变量 + 包级函数 + 类型），不含类型成员与子包 */
  elementCount?: number;
  /** 类型成员数（取值常量 + 变量 + 构造函数与相关函数 + 方法） */
  memberCount?: number;
  subpackageCount?: number;
  /**
   * 是否**并入已有本体**（`false` = 新建了包节点）。
   * 「导入到」的目录就是本包在库里的本体时（目录名 == 包名，或该目录下已有同名条目），
   * 不再造一个 `bufio > bufio` 的同名空壳，而是把四个类别与子包直接挂在已有节点下。
   * 见 scripts/import/go-doc-importer.mjs::resolveMergeTarget。
   */
  merged?: boolean;
  mergedInto?: { treeNodeId: string; nodeId: string; name: string } | null;
}

/** 与 `scripts/import/go-doc-importer.mjs::isGoDocUrl` 同判据，这里只为前端实时提示 */
export const GO_DOC_HOST = 'pkg.go.dev';

export function isGoDocUrl(value: string): boolean {
  try {
    return new URL(value.trim()).hostname.toLowerCase() === GO_DOC_HOST;
  } catch {
    return false;
  }
}

/**
 * 导入任务的进度快照。`stage` 由服务端各导入器上报
 * （read / fetch / parse / translate / build / write / index / done / failed）。
 */
export interface LinkImportJobProgress {
  stage: string;
  message: string;
  /** 仅 `translate` 阶段有：已译条数与总条数 */
  done: number | null;
  total: number | null;
}

export type LinkImportJobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

/**
 * 一次后台导入任务。**导入不在 POST 请求里跑完**：
 * 服务端登记任务后立刻返回，前端靠轮询拿进度与结果 —— 关掉弹窗、刷新页面都不打断导入。
 */
export interface LinkImportJob {
  id: string;
  url: string;
  kind: 'go-doc' | 'outline';
  status: LinkImportJobStatus;
  startedAt: string;
  finishedAt: string | null;
  progress: LinkImportJobProgress;
  warnings: string[];
  error: string | null;
  result: LinkImportResult | null;
}

export function isLinkImportJobActive(job: LinkImportJob): boolean {
  return job.status === 'queued' || job.status === 'running';
}

/** 任务的一句话描述（进度条与通知共用，避免两处文案漂移） */
export function describeLinkImportJob(job: LinkImportJob): string {
  const label = job.kind === 'go-doc' ? 'Go 文档' : '网页';
  // 「排队中」的具体说法由服务端给（只有真的排在别人后面时才说「等前一个跑完」），
  // 这里不要自己编一句话 —— 队列空闲时说「前面还有任务」是假话。
  if (job.status === 'queued') return job.progress.message || `正在准备导入${label}`;
  if (job.status === 'failed') return `导入${label}失败：${job.error ?? '未知原因'}`;
  if (job.status === 'succeeded') {
    const title = job.result?.title ?? job.url;
    if (job.result?.merged && job.result.mergedInto) {
      return `已把${label}「${title}」并入已有本体「${job.result.mergedInto.name}」`;
    }
    return `已导入${label}「${title}」`;
  }
  const { message, done, total } = job.progress;
  if (done !== null && total !== null && total > 0) {
    return `${message || '正在导入'}（${done}/${total}）`;
  }
  return message || `正在导入${label}`;
}

interface LinkImportJobErrorPayload {
  error?: string;
}

/** 启动一次后台导入，立刻拿到任务句柄（不等导入跑完） */
export async function startLinkImport(request: LinkImportRequest): Promise<LinkImportJob> {
  const response = await fetch('/api/import-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  const body = await response.json().catch(() => null) as
    { ok?: true; job?: LinkImportJob } | LinkImportJobErrorPayload | null;
  if (!response.ok || !body || !('job' in body) || !body.job) {
    throw new Error(body && 'error' in body && body.error ? body.error : `链接导入失败（HTTP ${response.status}）`);
  }
  return body.job;
}

/** 列出所有导入任务（含正在跑的）—— 前端据此「挂回」后台任务 */
export async function fetchLinkImportJobs(): Promise<LinkImportJob[]> {
  const response = await fetch('/api/import-link');
  if (!response.ok) throw new Error(`无法获取导入任务（HTTP ${response.status}）`);
  const body = await response.json().catch(() => null) as { jobs?: LinkImportJob[] } | null;
  return body?.jobs ?? [];
}
