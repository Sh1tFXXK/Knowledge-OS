import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ExternalLink,
  FileText,
  FolderTree,
  Languages,
  Link2,
  LoaderCircle,
  X,
} from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  describeLinkImportJob,
  isGoDocUrl,
  isLinkImportJobActive,
  startLinkImport,
} from '../knowledge/linkImport';
import TreeDestinationPicker, {
  collectTreeDestinations,
  type TreeDestination,
} from './TreeDestinationPicker';

interface LinkImportDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

interface FormSubmitEvent {
  preventDefault: () => void;
}

interface OverlayMouseEvent {
  target: EventTarget;
  currentTarget: EventTarget;
}

function validateUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) ? null : '只支持 http 或 https 网页链接';
  } catch {
    return '请输入完整的网页链接';
  }
}

export default function LinkImportDialog({ isOpen, onClose }: LinkImportDialogProps) {
  const treeData = useGraphStore((state) => state.treeData);
  const selectedTreeNodeId = useGraphStore((state) => state.selectedTreeNodeId);
  const linkImportJobs = useGraphStore((state) => state.linkImportJobs);
  const setLinkImportJobs = useGraphStore((state) => state.setLinkImportJobs);
  const destinations: TreeDestination[] = useMemo(
    () => collectTreeDestinations(treeData),
    [treeData],
  );
  const dialogRef = useRef(null) as { current: HTMLDivElement | null };
  const wasOpenRef = useRef(false) as { current: boolean };
  const [url, setUrl] = useState('');
  const [parentTreeNodeId, setParentTreeNodeId] = useState(treeData.id);
  const [translate, setTranslate] = useState(true);
  const [jobId, setJobId] = useState(null as string | null);
  const [error, setError] = useState(null as string | null);

  /**
   * 导入是**后台任务**：这里只认领一个 jobId，进度与结果都从 store 读。
   * 于是「关掉弹窗」不等于「取消导入」—— 后台照跑，全局进度条接着显示。
   */
  const job = jobId ? linkImportJobs.find((item) => item.id === jobId) ?? null : null;
  const isImporting = job ? isLinkImportJobActive(job) : false;
  const result = job?.status === 'succeeded' ? job.result : null;
  const message = error ?? (job?.status === 'failed' ? job.error : null) ?? null;
  /** pkg.go.dev 链接走四层目录导入（服务端 scripts/import/go-doc-importer.mjs），文案随之切换 */
  const goDocMode = isGoDocUrl(url);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const preferredId = selectedTreeNodeId && destinations.some((item) => item.id === selectedTreeNodeId)
      ? selectedTreeNodeId
      : treeData.id;
    setParentTreeNodeId(preferredId);
    setJobId(null);
    setError(null);
    window.setTimeout(() => {
      const input = dialogRef.current?.querySelector('#link-import-url') as HTMLInputElement | null;
      input?.focus();
    }, 0);
  }, [destinations, isOpen, selectedTreeNodeId, treeData.id]);

  // 导入期间**不禁用** Esc：关掉弹窗不影响后台任务
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const closeFromOverlay = (event: OverlayMouseEvent) => {
    if (event.target === event.currentTarget) onClose();
  };

  const handleSubmit = async (event: FormSubmitEvent) => {
    event.preventDefault();
    const validationError = validateUrl(url);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setJobId(null);
    try {
      // 只等「任务被受理」，不等导入跑完 —— 大包要几分钟，不能把界面挂住
      const started = await startLinkImport({ url: url.trim(), parentTreeNodeId, translate });
      setLinkImportJobs([started, ...linkImportJobs.filter((item) => item.id !== started.id)]);
      setJobId(started.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '链接导入失败');
    }
  };

  return (
    <div className="link-import-overlay" role="presentation" onMouseDown={closeFromOverlay}>
      <div
        ref={dialogRef}
        className="link-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-import-title"
      >
        <header className="link-import-header">
          <div className="link-import-heading">
            <div className="link-import-heading-icon" aria-hidden="true"><Link2 size={18} /></div>
            <div>
              <h2 id="link-import-title">从链接导入</h2>
              <p>
                {goDocMode
                  ? '识别为 Go 官方文档：按官方分类铺四层目录（包 → 常量／变量／函数／类型 → 元素 → 类型成员）。'
                  : '网页正文将按当前项目结构生成知识节点和 Markdown 文档。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="link-import-close"
            title={isImporting ? '关闭（导入将在后台继续）' : '关闭'}
            aria-label="关闭链接导入"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>

        {isImporting && job ? (
          <section className="link-import-running" aria-live="polite">
            <div className="link-import-running-mark" aria-hidden="true">
              <LoaderCircle className="link-import-spinner" size={20} />
            </div>
            <div className="link-import-running-copy">
              <span>已在后台执行，可以关掉这个窗口继续做别的事</span>
              <strong>{describeLinkImportJob(job)}</strong>
              {job.progress.done !== null && job.progress.total !== null && job.progress.total > 0 && (
                <span className="link-import-progress-bar" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.round((job.progress.done / job.progress.total) * 100)}%`,
                    }}
                  />
                </span>
              )}
              <small>
                {job.status === 'queued'
                  ? '前面还有导入任务在跑，轮到它就会自动开始。'
                  : '进度可在顶栏下方随时查看；完成后会自动刷新目录并通知你。'}
              </small>
            </div>
            <div className="link-import-actions">
              <button type="button" className="btn btn-primary" onClick={onClose}>后台运行，关闭窗口</button>
            </div>
          </section>
        ) : result ? (
          <section className="link-import-result" aria-live="polite">
            <div className="link-import-result-mark"><Check size={21} /></div>
            <div className="link-import-result-copy">
              <span>导入完成</span>
              <strong>{result.title}</strong>
              <small>
                {result.structureMode === 'go-doc'
                  ? result.merged && result.mergedInto
                    ? `Go 文档四层目录 · 已并入已有本体「${result.mergedInto.name}」（不覆盖原有卡片）`
                    : `Go 文档四层目录 · ${result.packagePath ?? result.title}${result.packageVersion ? `@${result.packageVersion}` : ''}`
                  : '网页正文 · 扁平大纲'}
              </small>
              <a href={result.sourceUrl} target="_blank" rel="noreferrer">
                {result.sourceHost}<ExternalLink size={12} />
              </a>
            </div>
            <dl className="link-import-result-grid">
              {result.structureMode === 'go-doc' ? (
                <>
                  <div><dt>知识节点</dt><dd>{result.nodeCount}</dd></div>
                  <div><dt>API 元素</dt><dd>{result.elementCount ?? 0}</dd></div>
                  <div><dt>类型成员</dt><dd>{result.memberCount ?? 0}</dd></div>
                  <div><dt>官方子包</dt><dd>{result.subpackageCount ?? 0}</dd></div>
                  <div><dt>语言</dt><dd>{result.translated ? `${result.language} → 中文` : result.language}</dd></div>
                </>
              ) : (
                <>
                  <div><dt>知识节点</dt><dd>{result.nodeCount}</dd></div>
                  <div><dt>语义根</dt><dd>{result.rootCount}</dd></div>
                  <div><dt>关系</dt><dd>{result.relationCount}</dd></div>
                  <div><dt>问题</dt><dd>{result.questionCount}</dd></div>
                  <div><dt>语言</dt><dd>{result.translated ? `${result.language} → 中文` : result.language}</dd></div>
                </>
              )}
            </dl>
            {result.categories.length > 0 && (
              <div className="link-import-categories">
                <span>{result.structureMode === 'go-doc' ? '目录轴' : '分类'}</span>
                <strong>{result.categories.join(' / ')}</strong>
              </div>
            )}
            <div className="link-import-file">
              <FileText size={15} aria-hidden="true" />
              <span>{result.markdownPath}</span>
            </div>
            {job && job.warnings.length > 0 && (
              <div className="link-import-warnings">
                {job.warnings.map((warning) => <span key={warning}>{warning}</span>)}
              </div>
            )}
            <div className="link-import-actions">
              <button type="button" className="btn btn-ghost" onClick={() => {
                setUrl('');
                setJobId(null);
                setError(null);
              }}>
                继续导入
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>查看内容</button>
            </div>
          </section>
        ) : (
          <form className="link-import-form" noValidate onSubmit={handleSubmit}>
            <label className="link-import-field" htmlFor="link-import-url">
              <span><Link2 size={14} aria-hidden="true" />网页链接</span>
              <input
                id="link-import-url"
                className="input"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder={goDocMode ? 'https://pkg.go.dev/net@go1.27.1' : 'https://example.com/article'}
                value={url}
                onChange={(event: { target: { value: string } }) => setUrl(event.target.value)}
              />
            </label>

            {goDocMode && (
              <p className="link-import-godoc-hint">
                <BookOpen size={13} aria-hidden="true" />
                <span>
                  识别为 pkg.go.dev 文档 · 按官方分类铺<strong>四层目录</strong>
                  （包 → 常量／变量／函数／类型 → 元素 → 类型成员），并挂官方直接子包。
                  导入到<strong>本包本体</strong>（目录名与包名相同）时会直接并进那个节点，
                  不新建同名子目录，也不覆盖原有卡片。
                </span>
              </p>
            )}

            <div className="link-import-field">
              <span><FolderTree size={14} aria-hidden="true" />导入到</span>
              <TreeDestinationPicker
                destinations={destinations}
                value={parentTreeNodeId}
                onChange={setParentTreeNodeId}
              />
            </div>

            <label className="link-import-translation">
              <span className="link-import-translation-icon" aria-hidden="true"><Languages size={16} /></span>
              <span className="link-import-translation-copy">
                <strong>翻译为中文</strong>
                <small>{goDocMode ? 'Go 文档注释逐条翻译，大包耗时较长' : '中文网页会直接保留原文'}</small>
              </span>
              <input
                type="checkbox"
                checked={translate}
                onChange={(event: { target: { checked: boolean } }) => setTranslate(event.target.checked)}
              />
              <span className="link-import-switch" aria-hidden="true" />
            </label>

            {message && <div className="link-import-error" role="alert">{message}</div>}

            <div className="link-import-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
              <button type="submit" className="btn btn-primary link-import-submit" disabled={!url.trim()}>
                <Link2 size={15} />
                {goDocMode ? '导入 Go 文档' : '导入链接'}
              </button>
            </div>
            <p className="link-import-background-hint">
              提交后立即转入后台执行，可以关掉窗口继续操作；完成时会自动刷新目录并提示。
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
