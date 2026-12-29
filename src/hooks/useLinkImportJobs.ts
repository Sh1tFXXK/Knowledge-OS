import { useCallback, useEffect, useRef } from 'react';
import { useGraphStore } from '../store/useGraph';
import {
  describeLinkImportJob,
  fetchLinkImportJobs,
  isLinkImportJobActive,
  type LinkImportJob,
} from '../knowledge/linkImport';

/** 有任务在跑时的轮询间隔；空闲时不轮询（任务由弹窗提交后主动推入 store 唤醒轮询） */
const ACTIVE_POLL_INTERVAL_MS = 900;

/**
 * 后台链接导入任务的唯一订阅者。
 *
 * 职责有三件，且**只有这里做**（弹窗只读 store、不自己轮询）：
 * 1. 挂载时拉一次任务表 —— 刷新页面后能「挂回」仍在后台跑的导入；
 * 2. 有任务在排队/运行时按 900ms 轮询，把快照写进 store；
 * 3. 任务落地时**只触发一次**副作用：重载数据 → 选中导入的树条目 → 通知。
 *
 * 第 3 点的「只触发一次」靠 `handledRef` 兜底，另外**首次拉取时把所有已结束的任务
 * 预先标记为已处理** —— 否则应用一启动就会把历史任务重新通知一遍、并反复重载数据。
 */
export function useLinkImportJobs(): void {
  const linkImportJobs = useGraphStore((state) => state.linkImportJobs);
  const setLinkImportJobs = useGraphStore((state) => state.setLinkImportJobs);
  const initialize = useGraphStore((state) => state.initialize);
  const selectTreeEntry = useGraphStore((state) => state.selectTreeEntry);
  const setActiveView = useGraphStore((state) => state.setActiveView);
  const addNotification = useGraphStore((state) => state.addNotification);

  const handledRef = useRef<Set<string>>(new Set());
  const isFirstFetchRef = useRef(true);

  const settle = useCallback((job: LinkImportJob) => {
    if (job.status === 'succeeded' && job.result) {
      addNotification(describeLinkImportJob(job), 'success');
      for (const warning of job.warnings.slice(0, 2)) addNotification(warning, 'warning');
      // 先重载数据再选中树条目：新条目要在重启后的树里找得到
      void initialize().then(() => {
        selectTreeEntry(job.result!.treeNodeId);
        setActiveView('index');
      });
      return;
    }
    if (job.status === 'failed') {
      addNotification(describeLinkImportJob(job), 'error');
      for (const warning of job.warnings.slice(0, 2)) addNotification(warning, 'warning');
    }
  }, [addNotification, initialize, selectTreeEntry, setActiveView]);

  const poll = useCallback(async () => {
    try {
      const jobs = await fetchLinkImportJobs();
      if (isFirstFetchRef.current) {
        isFirstFetchRef.current = false;
        // 首次拉取：历史任务只展示、不再「通知 + 重载」
        for (const job of jobs) if (!isLinkImportJobActive(job)) handledRef.current.add(job.id);
      }
      setLinkImportJobs(jobs);
    } catch {
      // 轮询失败（服务重启 / 网络抖动）不打扰用户：下一次轮询会自愈
    }
  }, [setLinkImportJobs]);

  // 挂载即拉一次，好让刷新页面后仍能接上后台任务
  useEffect(() => {
    void poll();
  }, [poll]);

  const hasActiveJob = linkImportJobs.some(isLinkImportJobActive);

  useEffect(() => {
    if (!hasActiveJob) return;
    const timer = window.setInterval(() => { void poll(); }, ACTIVE_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [hasActiveJob, poll]);

  useEffect(() => {
    for (const job of linkImportJobs) {
      if (isLinkImportJobActive(job) || handledRef.current.has(job.id)) continue;
      handledRef.current.add(job.id);
      settle(job);
    }
  }, [linkImportJobs, settle]);
}
