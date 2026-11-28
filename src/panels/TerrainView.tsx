import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Map as MapIcon, ScanEye, Eye, EyeOff, Maximize2, Check, X, RotateCcw, Zap, Clock3, HelpCircle } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  buildBranchSubstrate,
  computeTerrain,
  judgePicks,
  pickMaskQuiz,
  pickQuizTarget,
  truthNeighbors,
  CAUSAL_EDGE_TYPES,
  type FogState,
  type TerrainEdge,
  type TerrainNode,
  type TerrainRegion,
  type TreeBranchLite,
} from '../knowledge/terrain';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import { loadMastery, saveMastery, type MasteryRecord } from '../knowledge/masteryPersistence';
import { questionsForNode } from '../knowledge/questionLink';
import type { Question, TreeNode } from '../types';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

interface Substrate {
  blocks: typeof PYTHON_CORE_ONTOLOGY_BLOCKS;
  connections: typeof PYTHON_CORE_ONTOLOGY_CONNECTIONS;
}

const FOG_LEGEND: Array<{ state: FogState; label: string; desc: string }> = [
  { state: 'solid', label: '实心', desc: '有卡且已验证' },
  { state: 'unverified', label: '半知', desc: '有卡但从未验证' },
  { state: 'hollow', label: '空壳', desc: '只有名字' },
  { state: 'neutral', label: '骨架', desc: '未绑池节点的结构块' },
];

/** 树分支候选的规模窗口：太小没地形意义，太大 DOM 撑不住。 */
const BRANCH_MIN_REFS = 30;
const BRANCH_MAX_REFS = 1200;
const MAX_DOMAIN_OPTIONS = 24;

function countRefs(branch: TreeNode): number {
  let n = 0;
  const walk = (node: TreeNode): void => {
    if (node.nodeRef) n += 1;
    for (const child of node.children ?? []) walk(child);
  };
  walk(branch);
  return n;
}

/** 从目录树收集可投影的分支域（含 ref 数），按规模排序。 */
function collectBranchDomains(root: TreeNode): Array<{ branch: TreeNode; refs: number; path: string }> {
  const out: Array<{ branch: TreeNode; refs: number; path: string }> = [];
  const walk = (node: TreeNode, path: string[]): void => {
    const nextPath = [...path, node.name];
    const refs = countRefs(node);
    const childBranches = (node.children ?? []).filter((c) => (c.children?.length ?? 0) > 0).length;
    if (refs >= BRANCH_MIN_REFS && refs <= BRANCH_MAX_REFS && childBranches >= 2) {
      out.push({ branch: node, refs, path: nextPath.slice(1).join(' · ') });
    }
    for (const child of node.children ?? []) walk(child, nextPath);
  };
  walk(root, []);
  out.sort((a, b) => b.refs - a.refs);
  return out.slice(0, MAX_DOMAIN_OPTIONS);
}

function edgePath(region: TerrainRegion, edge: TerrainEdge): string {
  const s = region.nodes.find((n) => n.id === edge.source);
  const t = region.nodes.find((n) => n.id === edge.target);
  if (!s || !t) return '';
  const x1 = s.x + s.width / 2;
  const y1 = s.y + 21;
  const x2 = t.x + t.width / 2;
  const y2 = t.y + 21;
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

type Verdict = { pass: boolean; missing: string[]; extra: string[] } | null;
type QuizState =
  | { kind: 'identify'; target: TerrainNode; picked: Set<string>; verdict: Verdict }
  | { kind: 'mask'; hub: TerrainNode; masked: TerrainNode; candidates: TerrainNode[]; answer: string | null; verdict: Verdict }
  | { kind: 'card'; nodeId: string; questions: Question[]; index: number; revealed: boolean };

export default function TerrainView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const treeData = useGraphStore((s) => s.treeData);
  const knowledgeEdges = useGraphStore((s) => s.knowledgeEdges);
  const evolutionEvents = useGraphStore((s) => s.evolutionEvents);
  const allQuestions = useGraphStore((s) => s.questions);
  const addNotification = useGraphStore((s) => s.addNotification);

  // ── 领域选择 ────────────────────────────────────────────────────────
  const branchDomains = useMemo(() => collectBranchDomains(treeData), [treeData]);
  const [domainId, setDomainId] = useState('canvas');
  const branchByIndex = useMemo(() => new Map(branchDomains.map((d, i) => [`branch:${i}`, d])), [branchDomains]);

  // 画布底册（Python）：服务端 concept-blocks.json 优先
  const [substrate, setSubstrate] = useState<Substrate>({
    blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
    connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
  });
  useEffect(() => {
    let cancelled = false;
    void loadConceptBlocks({
      blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
      connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
    }).then((result) => {
      if (cancelled || result.source === 'defaults') return;
      setSubstrate({ blocks: result.save.blocks, connections: result.save.connections });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── 掌握账本 ────────────────────────────────────────────────────────
  const [mastery, setMastery] = useState<MasteryRecord>({});
  const masteryWritableRef = useRef(true);
  useEffect(() => {
    let cancelled = false;
    void loadMastery().then(({ record, warning }) => {
      if (cancelled) return;
      if (warning) console.warn('[terrain]', warning);
      masteryWritableRef.current = !warning?.includes('禁止回写');
      setMastery(record);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const writeMastery = useCallback(
    (nodeId: string) => {
      setMastery((prev) => {
        const next: MasteryRecord = {
          ...prev,
          [nodeId]: { level: 1, checkedAt: new Date().toISOString() },
        };
        void saveMastery(next, masteryWritableRef.current).then((result) => {
          if (result !== 'ok') {
            addNotification('账本写盘失败，已暂存浏览器本地', 'warning');
          }
        });
        return next;
      });
    },
    [addNotification],
  );

  // ── 投影 ────────────────────────────────────────────────────────────
  const region = useMemo(() => {
    if (domainId === 'canvas') {
      return computeTerrain(substrate.blocks, substrate.connections, nodePool, mastery);
    }
    const picked = branchByIndex.get(domainId);
    if (!picked) return computeTerrain(substrate.blocks, substrate.connections, nodePool, mastery);
    const sub = buildBranchSubstrate(
      picked.branch as unknown as TreeBranchLite,
      knowledgeEdges.map((e) => ({ id: e.id, source: e.source, target: e.target, type: e.type, label: e.label })),
    );
    const causalEdgeIds = new Set(
      knowledgeEdges.filter((e) => e.type && CAUSAL_EDGE_TYPES.has(e.type)).map((e) => e.id),
    );
    return computeTerrain(sub.blocks, sub.connections, nodePool, mastery, {
      lanes: sub.lanes,
      laneOf: sub.laneOf,
      causalEdgeIds,
    });
  }, [domainId, substrate, nodePool, mastery, treeData, knowledgeEdges, branchByIndex]);

  const fogCounts = useMemo(() => {
    const counts: Record<FogState, number> = { solid: 0, unverified: 0, hollow: 0, neutral: 0 };
    for (const n of region.nodes) counts[n.fog] += 1;
    return counts;
  }, [region]);

  // ── 图层：机制路径与时间热力 ────────────────────────────────────────
  const [mechanismLayer, setMechanismLayer] = useState(false);
  const [timeLayer, setTimeLayer] = useState(false);
  const mechanismCount = useMemo(() => region.edges.filter((e) => e.isMechanism).length, [region]);
  const heatByNodeId = useMemo(() => {
    const map = new Map<string, string>();
    for (const event of [...(evolutionEvents ?? [])].sort((a, b) => a.occurredAt - b.occurredAt)) {
      const ids = new Set<string>();
      for (const intro of event.introducedNodes ?? []) ids.add(intro.nodeId);
      for (const change of event.changes ?? []) ids.add(change.targetNodeId);
      for (const id of ids) map.set(id, event.title);
    }
    return map;
  }, [evolutionEvents]);
  const heatCount = useMemo(
    () => region.nodes.filter((n) => n.nodeId && heatByNodeId.has(n.nodeId)).length,
    [region, heatByNodeId],
  );

  // ── 视口 ────────────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef({ x: 0, y: 0, z: 0.6 });
  const applyView = useCallback(() => {
    const { x, y, z } = viewRef.current;
    if (worldRef.current) {
      worldRef.current.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    }
  }, []);
  const fitView = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const z = Math.min(
      (canvas.clientWidth - 32) / region.width,
      (canvas.clientHeight - 32) / region.height,
      1,
    );
    viewRef.current = {
      x: (canvas.clientWidth - region.width * z) / 2,
      y: (canvas.clientHeight - region.height * z) / 2,
      z: Math.max(0.1, z),
    };
    applyView();
  }, [region.width, region.height, applyView]);
  useEffect(() => {
    fitView();
  }, [fitView]);

  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const v = viewRef.current;
    const next = Math.min(2.5, Math.max(0.1, v.z * (e.deltaY < 0 ? 1.12 : 0.89)));
    viewRef.current = { ...v, z: next };
    applyView();
  }, [applyView]);
  const panStartRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const onBackgroundMouseDown = useCallback((e: React.MouseEvent) => {
    panStartRef.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
  }, []);
  useEffect(() => {
    const move = (e: MouseEvent) => {
      const start = panStartRef.current;
      if (!start) return;
      viewRef.current = {
        ...viewRef.current,
        x: start.vx + (e.clientX - start.x),
        y: start.vy + (e.clientY - start.y),
      };
      applyView();
    };
    const up = () => {
      panStartRef.current = null;
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [applyView]);

  // ── 焦点与连线 ──────────────────────────────────────────────────────
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showAllWires, setShowAllWires] = useState(false);
  const focusId = hoveredId ?? selectedId;
  const activeEdges = useMemo(() => {
    if (showAllWires) return region.edges;
    const base = focusId
      ? region.edges.filter((e) => e.source === focusId || e.target === focusId)
      : [];
    if (mechanismLayer) {
      const ids = new Set(base.map((e) => e.id));
      for (const e of region.edges) if (e.isMechanism) ids.add(e.id);
      return region.edges.filter((e) => ids.has(e.id));
    }
    return base;
  }, [region.edges, showAllWires, focusId, mechanismLayer]);
  const activeEdgeIds = useMemo(() => new Set(activeEdges.map((e) => e.id)), [activeEdges]);

  // ── 测绘 ────────────────────────────────────────────────────────────
  const [quiz, setQuiz] = useState<QuizState | null>(null);
  const labelOf = useCallback(
    (id: string) => region.nodes.find((n) => n.id === id)?.label ?? id,
    [region],
  );
  const selectedNode = useMemo(
    () => region.nodes.find((n) => n.id === selectedId) ?? null,
    [region, selectedId],
  );
  const selectedQuestions = useMemo(
    () => (selectedNode?.nodeId ? questionsForNode(allQuestions, selectedNode.nodeId) : []),
    [selectedNode, allQuestions],
  );

  const startIdentify = useCallback(() => {
    const target = pickQuizTarget(region.nodes, region.edges);
    if (!target) {
      addNotification('这片地形还没有可出题的枢纽块（需要连接数 ≥ 3）', 'warning');
      return;
    }
    setQuiz({ kind: 'identify', target, picked: new Set(), verdict: null });
  }, [region, addNotification]);

  const startMask = useCallback(() => {
    const quiz = pickMaskQuiz(region.nodes, region.edges);
    if (!quiz) {
      addNotification('这片地形连不上成题（需要枢纽块有 ≥ 2 个邻居）', 'warning');
      return;
    }
    setQuiz({ kind: 'mask', ...quiz, answer: null, verdict: null });
  }, [region, addNotification]);

  const startCard = useCallback(() => {
    if (!selectedNode?.nodeId || selectedQuestions.length === 0) return;
    setQuiz({ kind: 'card', nodeId: selectedNode.nodeId, questions: selectedQuestions, index: 0, revealed: false });
  }, [selectedNode, selectedQuestions]);

  const onNodeClick = useCallback(
    (node: TerrainNode) => {
      if (quiz?.kind === 'identify' && !quiz.verdict) {
        setQuiz((q) => {
          if (!q || q.kind !== 'identify') return q;
          const picked = new Set(q.picked);
          if (picked.has(node.id)) picked.delete(node.id);
          else picked.add(node.id);
          return { ...q, picked };
        });
        return;
      }
      setSelectedId((prev) => (prev === node.id ? null : node.id));
    },
    [quiz],
  );

  const submitIdentify = useCallback(() => {
    setQuiz((q) => {
      if (!q || q.kind !== 'identify') return q;
      const truth = truthNeighbors(q.target.id, region.edges);
      const verdict = judgePicks([...q.picked], truth, labelOf);
      if (verdict.pass && q.target.nodeId) {
        writeMastery(q.target.nodeId);
        addNotification(`测绘通过：「${q.target.label}」已标实心`, 'success');
      } else if (!verdict.pass) {
        addNotification(`测绘未通过：漏选 ${verdict.missing.length} 块，多选 ${verdict.extra.length} 块`, 'error');
      }
      return { ...q, verdict };
    });
  }, [region, labelOf, writeMastery, addNotification]);

  const answerMask = useCallback(
    (candidateId: string) => {
      setQuiz((q) => {
        if (!q || q.kind !== 'mask') return q;
        const pass = candidateId === q.masked.id;
        if (pass && q.masked.nodeId) {
          writeMastery(q.masked.nodeId);
          addNotification(`遮蔽题通过：「${q.masked.label}」已标实心`, 'success');
        } else if (!pass) {
          addNotification(`遮蔽题未通过：被抽走的是「${q.masked.label}」`, 'error');
        }
        return { ...q, answer: candidateId, verdict: { pass, missing: [], extra: [] } };
      });
    },
    [writeMastery, addNotification],
  );

  const gradeCard = useCallback(
    (remembered: boolean) => {
      setQuiz((q) => {
        if (!q || q.kind !== 'card') return q;
        if (remembered) {
          writeMastery(q.nodeId);
          addNotification('已记入掌握账本', 'success');
        } else {
          addNotification('已标记为待复习，账本不变', 'info');
        }
        const next = q.index + 1;
        if (next >= q.questions.length) return null;
        return { ...q, index: next, revealed: false };
      });
    },
    [writeMastery, addNotification],
  );

  const quizActive = quiz !== null && (quiz.kind !== 'card' || true);
  const truthSet = useMemo(() => {
    if (quiz?.kind === 'identify') return truthNeighbors(quiz.target.id, region.edges);
    if (quiz?.kind === 'mask') return new Set([quiz.masked.id]);
    return new Set<string>();
  }, [quiz, region]);

  const currentCard = quiz?.kind === 'card' ? quiz.questions[quiz.index] : null;

  return (
    <div className="terrain-wrap">
      <div className="terrain-header">
        <div className="terrain-title">
          <MapIcon size={15} />
          <b>地形</b>
          <select
            className="terrain-domain-select"
            value={domainId}
            onChange={(e) => {
              setDomainId(e.target.value);
              setSelectedId(null);
              setQuiz(null);
            }}
          >
            <option value="canvas">Python 核心本体（画布底册）</option>
            {branchDomains.map((d, i) => (
              <option key={`branch:${i}`} value={`branch:${i}`}>
                {d.path}（{d.refs}）
              </option>
            ))}
          </select>
        </div>
        <div className="terrain-legend">
          {FOG_LEGEND.map((item) => (
            <span key={item.state} className="terrain-legend-chip" title={item.desc}>
              <i className={`terrain-dot terrain-dot-${item.state}`} />
              {item.label} {fogCounts[item.state]}
            </span>
          ))}
        </div>
        <div className="terrain-actions">
          <button
            className={`terrain-btn${mechanismLayer ? ' is-on' : ''}`}
            onClick={() => setMechanismLayer((v) => !v)}
            title="高亮因果/过程连线（机制路径层）"
          >
            <Zap size={13} />
            机制 {mechanismCount}
          </button>
          <button
            className={`terrain-btn${timeLayer ? ' is-on' : ''}`}
            onClick={() => setTimeLayer((v) => !v)}
            title="演化事件发热标记（时间层）"
          >
            <Clock3 size={13} />
            时间 {heatCount}
          </button>
          <button
            className="terrain-btn"
            onClick={() => setShowAllWires((v) => !v)}
            title={showAllWires ? '切回只看相邻连线' : '显示全部结构连线'}
          >
            {showAllWires ? <EyeOff size={13} /> : <Eye size={13} />}
            {showAllWires ? '降噪' : '全部连线'}
          </button>
          <button className="terrain-btn" onClick={fitView} title="缩放适配整片地形">
            <Maximize2 size={13} />
            适配
          </button>
          <button className="terrain-btn terrain-btn-primary" onClick={startIdentify} disabled={quizActive}>
            <ScanEye size={13} />
            指认
          </button>
          <button className="terrain-btn terrain-btn-primary" onClick={startMask} disabled={quizActive}>
            <ScanEye size={13} />
            遮蔽
          </button>
          <button
            className="terrain-btn terrain-btn-primary"
            onClick={startCard}
            disabled={quizActive || !selectedNode?.nodeId || selectedQuestions.length === 0}
            title={selectedNode ? `「${selectedNode.label}」绑定问题 ${selectedQuestions.length} 张` : '先选中一块'}
          >
            <HelpCircle size={13} />
            问一问 {selectedNode?.nodeId ? `(${selectedQuestions.length})` : ''}
          </button>
        </div>
      </div>

      {quiz?.kind === 'identify' && (
        <div className="terrain-quiz">
          <div className="terrain-quiz-main">
            <span className="terrain-quiz-badge"><ScanEye size={13} /> 指认题</span>
            <span>
              「<b>{quiz.target.label}</b>」直接与哪些块相连？在地图上点选（已选 {quiz.picked.size}）
            </span>
          </div>
          {quiz.verdict ? (
            <div className="terrain-quiz-verdict">
              {quiz.verdict.pass ? (
                <span className="is-pass"><Check size={14} /> 全对，已记入掌握账本</span>
              ) : (
                <span className="is-fail">
                  <X size={14} />
                  {quiz.verdict.missing.length > 0 && `漏选：${quiz.verdict.missing.join('、')} `}
                  {quiz.verdict.extra.length > 0 && `多选：${quiz.verdict.extra.join('、')}`}
                </span>
              )}
              <button className="terrain-btn" onClick={() => setQuiz(null)}>收卷</button>
            </div>
          ) : (
            <div className="terrain-quiz-actions">
              <button className="terrain-btn terrain-btn-primary" onClick={submitIdentify} disabled={quiz.picked.size === 0}>
                <Check size={13} /> 交卷
              </button>
              <button className="terrain-btn" onClick={() => setQuiz({ ...quiz, picked: new Set() })} disabled={quiz.picked.size === 0}>
                <RotateCcw size={13} /> 重选
              </button>
              <button className="terrain-btn" onClick={() => setQuiz(null)}>放弃</button>
            </div>
          )}
        </div>
      )}

      {quiz?.kind === 'mask' && (
        <div className="terrain-quiz">
          <div className="terrain-quiz-main">
            <span className="terrain-quiz-badge"><ScanEye size={13} /> 遮蔽题</span>
            <span>
              枢纽「<b>{quiz.hub.label}</b>」的一块邻居被抽走了，它是谁？
            </span>
          </div>
          {quiz.verdict ? (
            <div className="terrain-quiz-verdict">
              {quiz.verdict.pass ? (
                <span className="is-pass"><Check size={14} /> 正确：{quiz.masked.label}</span>
              ) : (
                <span className="is-fail"><X size={14} /> 被抽走的是「{quiz.masked.label}」</span>
              )}
              <button className="terrain-btn" onClick={() => setQuiz(null)}>收卷</button>
            </div>
          ) : (
            <div className="terrain-quiz-actions">
              {quiz.candidates.map((c) => (
                <button key={c.id} className="terrain-chip" onClick={() => answerMask(c.id)}>
                  {c.label}
                </button>
              ))}
              <button className="terrain-btn" onClick={() => setQuiz(null)}>放弃</button>
            </div>
          )}
        </div>
      )}

      {quiz?.kind === 'card' && currentCard && (
        <div className="terrain-quiz terrain-quiz-card">
          <div className="terrain-quiz-main">
            <span className="terrain-quiz-badge"><HelpCircle size={13} /> 卡片题 {quiz.index + 1}/{quiz.questions.length}</span>
            <span>{currentCard.text}</span>
          </div>
          {quiz.revealed && (
            <div className="terrain-card-answer">
              {currentCard.answer ?? '（此卡没有文字答案，请到问题库查看完整解析）'}
            </div>
          )}
          <div className="terrain-quiz-actions">
            {!quiz.revealed ? (
              <button className="terrain-btn" onClick={() => setQuiz({ ...quiz, revealed: true })}>
                <Eye size={13} /> 显示答案
              </button>
            ) : (
              <>
                <button className="terrain-btn terrain-btn-primary" onClick={() => gradeCard(true)}>
                  <Check size={13} /> 记得
                </button>
                <button className="terrain-btn" onClick={() => gradeCard(false)}>
                  <X size={13} /> 忘了
                </button>
              </>
            )}
            <button className="terrain-btn" onClick={() => setQuiz(null)}>收卷</button>
          </div>
        </div>
      )}

      <div
        className={`terrain-canvas${quiz?.kind === 'identify' && !quiz.verdict ? ' is-quiz' : ''}`}
        ref={canvasRef}
        onWheel={onWheel}
        onMouseDown={onBackgroundMouseDown}
      >
        <div className="terrain-world" ref={worldRef} style={{ width: region.width, height: region.height }}>
          {region.lanes.map((lane) => (
            <div
              key={lane.zone}
              className="terrain-lane"
              style={{
                left: lane.x,
                width: lane.width,
                height: region.height,
                ['--lane-color' as string]: lane.color,
              }}
            >
              <span className="terrain-lane-label">{lane.label}</span>
            </div>
          ))}
          <svg className="terrain-wires" width={region.width} height={region.height}>
            <defs>
              <marker id="terrain-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="rgba(245,158,11,0.9)" />
              </marker>
            </defs>
            {region.edges.map((edge) => {
              const active = activeEdgeIds.has(edge.id);
              const isTruthPick = quiz && quiz.kind !== 'card' && quiz.verdict
                ? (truthSet.has(edge.source) && edge.target === quizTargetId(quiz)) ||
                  (truthSet.has(edge.target) && edge.source === quizTargetId(quiz))
                : false;
              return (
                <path
                  key={edge.id}
                  className={[
                    'terrain-wire',
                    active ? 'is-active' : '',
                    edge.isMechanism ? 'is-mechanism' : '',
                    isTruthPick ? 'is-truth' : '',
                  ].filter(Boolean).join(' ')}
                  d={edgePath(region, edge)}
                  markerEnd={mechanismLayer && edge.isMechanism ? 'url(#terrain-arrow)' : undefined}
                />
              );
            })}
          </svg>
          {region.nodes.map((node) => {
            const connected =
              focusId != null &&
              region.edges.some((e) => (e.source === focusId && e.target === node.id) || (e.target === focusId && e.source === node.id));
            const isMasked = quiz?.kind === 'mask' && node.id === quiz.masked.id;
            const heatTitle = node.nodeId ? heatByNodeId.get(node.nodeId) : undefined;
            return (
              <div
                key={node.id}
                id={`terrain-${node.id}`}
                className={[
                  'terrain-node',
                  `terrain-node-${node.fog}`,
                  node.fog === 'unverified' ? 'is-foggy' : '',
                  selectedId === node.id ? 'is-selected' : '',
                  hoveredId === node.id ? 'is-hovered' : '',
                  focusId != null && focusId !== node.id && !connected && !showAllWires ? 'is-dimmed' : '',
                  quiz?.kind === 'identify' && !quiz.verdict && quiz.picked.has(node.id) ? 'is-picked' : '',
                  quiz && quiz.kind !== 'card' && quiz.verdict && truthSet.has(node.id) ? 'is-truth' : '',
                  isMasked ? 'is-masked' : '',
                  timeLayer && heatTitle ? 'is-heat' : '',
                ].filter(Boolean).join(' ')}
                style={{ left: node.x, top: node.y, width: node.width, ['--node-color' as string]: node.color }}
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                onClick={(e) => {
                  e.stopPropagation();
                  onNodeClick(node);
                }}
                title={[node.label, node.nodeId, heatTitle ? `演化：${heatTitle}` : null].filter(Boolean).join(' · ')}
              >
                <span className="terrain-node-color" style={{ background: node.color }} />
                <span className="terrain-node-label">{isMasked ? '?' : node.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function quizTargetId(quiz: { kind: string; target?: TerrainNode; masked?: TerrainNode }): string | null {
  if (quiz.kind === 'identify') return quiz.target?.id ?? null;
  if (quiz.kind === 'mask') return quiz.masked?.id ?? null;
  return null;
}
