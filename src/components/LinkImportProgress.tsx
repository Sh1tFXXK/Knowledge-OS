import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, LoaderCircle } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import { describeLinkImportJob, isLinkImportJobActive, type LinkImportJob } from '../knowledge/linkImport';

/** 任务结束后进度条继续停留多久（保证用户瞟一眼就知道刚发生了什么） */
const SETTLED_VISIBLE_MS = 7000;

/**
 * 后台导入的全局进度条。
 *
 * 导入在**服务端后台**跑，弹窗只是它的一个视图 —— 所以关掉弹窗后必须有地方能看到
 * 进度，否则用户面对一个几分钟没反馈的界面会以为卡死了。
 *
 * ⛔ 只显示「本次挂载之后才结束」的任务：用 `finishedAt > 挂载时刻` 判定。
 * 否则应用一启动就会把服务器上留着的历史任务当成「刚刚完成」弹出来。
 */
export default function LinkImportProgress() {
  const jobs = useGraphStore((state) => state.linkImportJobs);
  const mountedAtRef = useRef(new Date().toISOString());
  const [now, setNow] = useState(() => Date.now());

  const visible = useMemo<LinkImportJob[]>(() => {
    const mountedAt = mountedAtRef.current;
    return jobs.filter((job) => (
      isLinkImportJobActive(job)
      || (job.finishedAt !== null && job.finishedAt > mountedAt
        && new Date(job.finishedAt).getTime() + SETTLED_VISIBLE_MS > now)
    ));
  }, [jobs, now]);

  const hasSettled = visible.some((job) => !isLinkImportJobActive(job));

  // 只在有「已完成但还在展示期」的任务时走时钟，空闲时不起定时器
  useEffect(() => {
    if (!hasSettled) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasSettled]);

  if (visible.length === 0) return null;

  return (
    <div className="link-import-progress" aria-live="polite">
      {visible.map((job) => {
        const active = isLinkImportJobActive(job);
        const failed = job.status === 'failed';
        const { done, total } = job.progress;
        const ratio = done !== null && total !== null && total > 0 ? Math.min(1, done / total) : null;
        return (
          <div
            key={job.id}
            className={`link-import-progress-card${failed ? ' is-failed' : ''}${active ? ' is-active' : ''}`}
          >
            <span className="link-import-progress-icon" aria-hidden="true">
              {active
                ? <LoaderCircle className="link-import-spinner" size={15} />
                : failed ? <AlertTriangle size={15} /> : <Check size={15} />}
            </span>
            <div className="link-import-progress-copy">
              <span className="link-import-progress-title">
                {job.kind === 'go-doc' ? 'Go 文档导入' : '网页导入'}
                {job.status === 'queued' ? ' · 等待中' : active ? ' · 后台运行中' : failed ? ' · 失败' : ' · 完成'}
              </span>
              <small>{describeLinkImportJob(job)}</small>
              {ratio !== null && (
                <span className="link-import-progress-bar" aria-hidden="true">
                  <span style={{ width: `${Math.round(ratio * 100)}%` }} />
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
