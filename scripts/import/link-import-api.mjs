import { importWebLink } from './web-link-importer.mjs';
import { importGoDocLink, isGoDocUrl } from './go-doc-importer.mjs';
import { DOCUMENT_KIND, documentKindForFile, importDocument } from './document-importer.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importJavaSource } from './java-source-importer.mjs';
import { createMineruOcrService } from './mineru-ocr.mjs';
import { DOCUMENT_PROFILE_MODE } from './import-standard.mjs';

const MAX_REQUEST_BYTES = 32 * 1024;
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_BYTES = 100 * 1024 * 1024;

/** 保留多少个历史导入任务供前端轮询（running/queued 的任务永远不淘汰） */
const IMPORT_JOB_HISTORY_LIMIT = 12;

class HttpError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function sendJson(response, statusCode, body) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(new Error('请求内容过大'));
        request.destroy();
        return;
      }
      chunks.push(buffer);
    });
    request.on('error', reject);
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求格式无效'));
      }
    });
  });
}

function readBinaryBody(request, maxBytes, maxSizeLabel) {
  const declaredLength = Number(request.headers['content-length'] ?? 0);
  if (declaredLength > maxBytes) {
    throw new HttpError(`${maxSizeLabel}不能超过 ${Math.round(maxBytes / 1024 / 1024)} MB`, 413);
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let exceeded = false;
    request.on('data', (chunk) => {
      if (exceeded) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) {
        exceeded = true;
        chunks.length = 0;
        reject(new HttpError(`${maxSizeLabel}不能超过 ${Math.round(maxBytes / 1024 / 1024)} MB`, 413));
        return;
      }
      chunks.push(buffer);
    });
    request.on('error', reject);
    request.on('end', () => {
      if (!exceeded) resolve(Buffer.concat(chunks));
    });
  });
}

function validateRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('请求格式无效');
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    throw new Error('请输入要导入的网页链接');
  }
  if (typeof body.parentTreeNodeId !== 'string' || !body.parentTreeNodeId.trim()) {
    throw new Error('请选择要挂载的项目目录');
  }
  if (body.translate !== undefined && typeof body.translate !== 'boolean') {
    throw new Error('翻译选项无效');
  }
  return {
    url: body.url.trim(),
    parentTreeNodeId: body.parentTreeNodeId,
    translate: body.translate !== false,
  };
}

export function validateDocumentRequest(request) {
  const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  const fileName = requestUrl.searchParams.get('fileName')?.trim() ?? '';
  const parentTreeNodeId = requestUrl.searchParams.get('parentTreeNodeId')?.trim() ?? '';
  const translateValue = requestUrl.searchParams.get('translate');
  const profileMode = requestUrl.searchParams.get('profileMode') ?? DOCUMENT_PROFILE_MODE.Auto;
  documentKindForFile(fileName);
  if (!parentTreeNodeId) throw new HttpError('请选择要挂载的项目目录');
  if (translateValue !== null && translateValue !== 'true' && translateValue !== 'false') {
    throw new HttpError('翻译选项无效');
  }
  if (!Object.values(DOCUMENT_PROFILE_MODE).includes(profileMode)) {
    throw new HttpError('文档结构选项无效');
  }
  return {
    fileName,
    parentTreeNodeId,
    translate: translateValue !== 'false',
    profileMode,
  };
}

export function validateJavaSourceRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError('Java 源码导入请求格式无效');
  }
  if (typeof body.source !== 'string' || !body.source.trim()) {
    throw new HttpError('请输入 Java 源码路径');
  }
  const source = body.source.trim();
  if (source.length > 2_048) {
    throw new HttpError('Java 源码路径过长');
  }
  if (typeof body.parentTreeNodeId !== 'string' || !body.parentTreeNodeId.trim()) {
    throw new HttpError('请选择要挂载的项目目录');
  }
  if (body.translate !== undefined && typeof body.translate !== 'boolean') {
    throw new HttpError('翻译选项无效');
  }
  return {
    source,
    parentTreeNodeId: body.parentTreeNodeId.trim(),
    translate: body.translate !== false,
  };
}

function installedJdkHomes() {
  const jdksDirectory = path.join(os.homedir(), '.jdks');
  try {
    return fs.readdirSync(jdksDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(jdksDirectory, entry.name))
      .filter((directory) => fs.existsSync(path.join(
        directory,
        'bin',
        process.platform === 'win32' ? 'java.exe' : 'java',
      )))
      .map((directory) => {
        const release = fs.readFileSync(path.join(directory, 'release'), 'utf8');
        const version = release.match(/^JAVA_VERSION="(\d+)/m)?.[1] ?? '0';
        return { directory, featureVersion: Number.parseInt(version, 10) || 0 };
      })
      .filter((entry) => entry.featureVersion >= 17)
      .sort((left, right) => right.featureVersion - left.featureVersion
        || right.directory.localeCompare(left.directory, undefined, { numeric: true }))
      .map((entry) => entry.directory);
  } catch {
    return [];
  }
}

function discoverJavaHome(runtimeEnv) {
  const configured = String(runtimeEnv.KNOWLEDGE_OS_JAVA_HOME ?? '').trim();
  if (configured) return configured;
  const installed = installedJdkHomes();
  if (installed.length > 0) return installed[0];
  return String(runtimeEnv.JAVA_HOME ?? '').trim();
}

function discoverJavaSource(runtimeEnv, javaHome) {
  const configured = String(
    runtimeEnv.KNOWLEDGE_OS_JAVA_SOURCE
    ?? runtimeEnv.KNOWLEDGE_OS_JDK_SOURCE
    ?? '',
  ).trim();
  if (configured) return configured;
  if (!javaHome || !fs.existsSync(path.join(javaHome, 'lib', 'src.zip'))) return '';
  return `${javaHome}!${path.sep}java.base${path.sep}java${path.sep}util`;
}

function javaSourceCapabilities(runtimeEnv) {
  const javaHome = discoverJavaHome(runtimeEnv);
  return {
    available: Boolean(javaHome),
    defaultSource: discoverJavaSource(runtimeEnv, javaHome),
    supportedSources: ['.java', 'directory', '.zip', '.jar', 'JDK src.zip'],
  };
}

export function linkImportApi(projectRoot, runtimeEnv = process.env) {
  let importQueue = Promise.resolve();
  const mineruOcr = createMineruOcrService({ projectRoot, runtimeEnv });

  function enqueueImport(action) {
    const next = importQueue
      .catch(() => undefined)
      .then(action);
    importQueue = next;
    return next;
  }

  // ── 链接导入任务表 ───────────────────────────────────────────────────────
  // ★ 导入**不在请求里跑完**：POST 只登记任务并立刻返回 jobId，实际导入在后台继续，
  //   前端轮询进度。理由：`net` 这种大包（约 300 节点、翻译开时数百条注释）要几分钟，
  //   把请求挂住等于把用户锁在弹窗里 —— 用户明确要求「后台执行，前端不阻塞」。
  //   任务表只存在内存里（dev server / preview 进程），重启即清空；这没问题：
  //   导入本身已经把结果落盘，任务表只是「进度与结果」的临时载体。
  const importJobs = new Map();

  const snapshotJob = (job) => ({
    id: job.id,
    url: job.url,
    kind: job.kind,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    progress: job.progress,
    warnings: job.warnings,
    error: job.error,
    result: job.result,
  });

  /** 淘汰历史任务，但**永不淘汰仍在排队/运行的任务**，否则前端会突然找不到自己的 job */
  function trimImportJobs() {
    const finished = [...importJobs.values()]
      .filter((job) => job.status === 'succeeded' || job.status === 'failed')
      .sort((left, right) => (left.finishedAt < right.finishedAt ? 1 : -1));
    for (const job of finished.slice(IMPORT_JOB_HISTORY_LIMIT)) importJobs.delete(job.id);
  }

  /** 把导入器上报的进度规整成对前端稳定的形状（stage + message + done/total） */
  function normalizeProgress(event) {
    if (!event || typeof event !== 'object') return { stage: 'running', message: '', done: null, total: null };
    return {
      stage: typeof event.stage === 'string' ? event.stage : 'running',
      message: typeof event.message === 'string' ? event.message : '',
      done: Number.isFinite(event.done) ? event.done : null,
      total: Number.isFinite(event.total) ? event.total : null,
    };
  }

  function createImportJob(body) {
    // 任务登记时先看有没有前一个还在跑 —— 不能一律写「排队中」：
    // 队列空闲时那句「前面还有任务在跑」是**假话**，用户会以为系统卡住了。
    const queuedBehind = [...importJobs.values()]
      .some((item) => item.status === 'queued' || item.status === 'running');
    const job = {
      id: crypto.randomUUID(),
      url: body.url,
      kind: isGoDocUrl(body.url) ? 'go-doc' : 'outline',
      status: 'queued',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      progress: {
        stage: 'queued',
        message: queuedBehind ? '已排队，等前一个导入跑完就开始' : '正在准备导入',
        done: null,
        total: null,
      },
      warnings: [],
      error: null,
      result: null,
    };
    importJobs.set(job.id, job);
    trimImportJobs();
    return job;
  }

  async function runImportJob(job, body) {
    const onProgress = (event) => { job.progress = normalizeProgress(event); };
    const onWarning = (message) => { job.warnings.push(String(message)); };
    try {
      const result = await enqueueImport(() => {
        job.status = 'running';
        onProgress({ stage: 'start', message: '正在准备导入' });
        // pkg.go.dev 的文档页走**四层目录**导入（包 → 类别 → 元素 → 成员 / 子包），
        // 其余网页仍走通用扁平大纲导入 —— 两者产物形状不同，故在此分派。
        return job.kind === 'go-doc'
          ? importGoDocLink({ ...body, projectRoot, runtimeEnv, onProgress, onWarning })
          : importWebLink({ ...body, projectRoot, aiEnv: runtimeEnv, onProgress, onWarning });
      });
      job.result = result;
      job.status = 'succeeded';
      job.progress = normalizeProgress({ stage: 'done', message: '导入完成' });
    } catch (error) {
      console.error('[link-import-api] Import job failed', error);
      job.error = error instanceof Error ? error.message : '链接导入失败';
      job.status = 'failed';
      job.progress = normalizeProgress({ stage: 'failed', message: job.error });
    } finally {
      job.finishedAt = new Date().toISOString();
      trimImportJobs();
    }
  }

  const attach = (server) => {
    server.middlewares.use('/api/import-link', async (request, response) => {
      const method = request.method?.toUpperCase();
      if (method === 'OPTIONS') {
        response.statusCode = 204;
        response.setHeader('Allow', 'GET, POST, OPTIONS');
        response.end();
        return;
      }
      if (method === 'GET') {
        // 无 jobId = 列出任务（含正在跑的）。前端用它「挂回」后台任务：
        // 关掉弹窗、甚至刷新页面之后，导入仍在继续，进度能重新接上。
        const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
        const jobId = requestUrl.searchParams.get('jobId')?.trim();
        if (jobId) {
          const job = importJobs.get(jobId);
          if (!job) {
            sendJson(response, 404, { error: '导入任务不存在（可能服务已重启）' });
            return;
          }
          sendJson(response, 200, { job: snapshotJob(job) });
          return;
        }
        const jobs = [...importJobs.values()]
          .sort((left, right) => (left.startedAt < right.startedAt ? 1 : -1))
          .map(snapshotJob);
        sendJson(response, 200, { jobs });
        return;
      }
      if (method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
      }

      try {
        const body = validateRequest(await readJsonBody(request));
        const job = createImportJob(body);
        // 故意不 await：请求立刻返回，导入在后台跑（并发上限由 enqueueImport 串行化保证）。
        void runImportJob(job, body);
        sendJson(response, 202, { ok: true, jobId: job.id, job: snapshotJob(job) });
      } catch (error) {
        console.error('[link-import-api] Import rejected', error);
        sendJson(response, 400, { error: error instanceof Error ? error.message : '链接导入失败' });
      }
    });

    server.middlewares.use('/api/import-document', async (request, response) => {
      const method = request.method?.toUpperCase();
      if (method === 'OPTIONS') {
        response.statusCode = 204;
        response.setHeader('Allow', 'GET, POST, OPTIONS');
        response.end();
        return;
      }
      if (method === 'GET') {
        const ocr = await mineruOcr.capabilities();
        sendJson(response, 200, {
          maxBytes: MAX_DOCUMENT_BYTES,
          maxPdfBytes: MAX_PDF_BYTES,
          extensions: ['.pdf', '.md', '.markdown', '.txt', '.html', '.htm', '.docx'],
          ocr,
          javaSource: javaSourceCapabilities(runtimeEnv),
        });
        return;
      }
      if (method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
      }

      try {
        const metadata = validateDocumentRequest(request);
        const isPdf = documentKindForFile(metadata.fileName) === DOCUMENT_KIND.Pdf;
        const buffer = await readBinaryBody(
          request,
          isPdf ? MAX_PDF_BYTES : MAX_DOCUMENT_BYTES,
          isPdf ? 'PDF 文档' : '文档',
        );
        const abortController = new AbortController();
        const abortImport = () => abortController.abort();
        request.once('aborted', abortImport);
        response.once('close', abortImport);
        try {
          sendJson(response, 200, await enqueueImport(() => importDocument({
            ...metadata,
            buffer,
            projectRoot,
            aiEnv: runtimeEnv,
            ocrExtractor: mineruOcr.extract,
            signal: abortController.signal,
          })));
        } finally {
          request.off('aborted', abortImport);
          response.off('close', abortImport);
        }
      } catch (error) {
        console.error('[document-import-api] Import failed', error);
        const statusCode = error instanceof HttpError ? error.statusCode : 400;
        sendJson(response, statusCode, {
          error: error instanceof Error ? error.message : '文档导入失败',
        });
      }
    });

    server.middlewares.use('/api/import-java-source', async (request, response) => {
      const method = request.method?.toUpperCase();
      if (method === 'OPTIONS') {
        response.statusCode = 204;
        response.setHeader('Allow', 'GET, POST, OPTIONS');
        response.end();
        return;
      }
      if (method === 'GET') {
        sendJson(response, 200, javaSourceCapabilities(runtimeEnv));
        return;
      }
      if (method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
      }

      try {
        const body = validateJavaSourceRequest(await readJsonBody(request));
        const summary = await enqueueImport(() => importJavaSource({
          ...body,
          projectRoot,
          javaHome: discoverJavaHome(runtimeEnv),
          dryRun: false,
          translationEngine: 'google',
          translationConcurrency: 6,
        }));
        sendJson(response, 200, summary);
      } catch (error) {
        console.error('[java-source-import-api] Import failed', error);
        const statusCode = error instanceof HttpError ? error.statusCode : 400;
        sendJson(response, statusCode, {
          error: error instanceof Error ? error.message : 'Java 源码导入失败',
        });
      }
    });
  };

  return {
    name: 'link-import-api',
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
