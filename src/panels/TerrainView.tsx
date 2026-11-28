import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Map as MapIcon, ScanEye, Eye, EyeOff, Maximize2, Check, X, RotateCcw } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  computeTerrain,
  judgePicks,
  pickQuizTarget,
  truthNeighbors,
  type FogState,
  type TerrainEdge,
  type TerrainNode,
  type TerrainRegion,
} from '../knowledge/terrain';
import { loadConceptBlocks, saveConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import { loadMastery, saveMastery, type MasteryRecord } from '../knowledge/masteryPersistence';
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

export default function TerrainView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const addNotification = useGraphStore((s) => s.addNotification);

  // 域底册：积木画布的结构真源（服务端 concept-blocks.json 优先）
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

  // 掌握账本（迷雾的唯一新真源）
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

  const region = useMemo(
    () => computeTerrain(substrate.blocks, substrate.connections, nodePool, mastery),
    [substrate, nodePool, mastery],
  );

  const fogCounts = useMemo(() => {
    const counts: Record<FogState, number> = { solid: 0, unverified: 0, hollow: 0, neutral: 0 };
    for (const n of region.nodes) counts[n.fog] += 1;
    return counts;
  }, [region]);

  // 视口：滚轮缩放 + 背景拖拽平移；挂载与底册变化时缩放适配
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
      z: Math.max(0.15, z),
    };
    applyView();
  }, [region.width, region.height, applyView]);
  useEffect(() => {
    fitView();
  }, [fitView]);

  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const v = viewRef.current;
    const next = Math.min(2.5, Math.max(0.15, v.z * (e.deltaY < 0 ? 1.12 : 0.89)));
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

  // 焦点与连线降噪
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showAllWires, setShowAllWires] = useState(false);
  const focusId = hoveredId ?? selectedId;
  const activeEdges = useMemo(() => {
    if (showAllWires) return region.edges;
    if (!focusId) return []; // 降噪默认开：无焦点时不铺满屏连线
    return region.edges.filter((e) => e.source === focusId || e.target === focusId);
  }, [region.edges, showAllWires, focusId]);
  const activeEdgeIds = useMemo(() => new Set(activeEdges.map((e) => e.id)), [activeEdges]);

  // 测绘（指认题）
  const [quiz, setQuiz] = useState<{
    target: TerrainNode;
    picked: Set<string>;
    verdict: { pass: boolean; missing: string[]; extra: string[] } | null;
  } | null>(null);
  const startQuiz = useCallback(() => {
    const target = pickQuizTarget(region.nodes, region.edges);
    if (!target) {
      addNotification('这片地形还没有可出题的枢纽块（需要连接数 ≥ 3）', 'warning');
      return;
    }
    setQuiz({ target, picked: new Set(), verdict: null });
  }, [region, addNotification]);
  const labelOf = useCallback(
    (id: string) => region.nodes.find((n) => n.id === id)?.label ?? id,
    [region],
  );
  const submitQuiz = useCallback(() => {
    if (!quiz) return;
    const truth = truthNeighbors(quiz.target.id, region.edges);
    const verdict = judgePicks([...quiz.picked], truth, labelOf);
    setQuiz({ ...quiz, verdict });
    if (verdict.pass && quiz.target.nodeId) {
      const next: MasteryRecord = {
        ...mastery,
        [quiz.target.nodeId]: { level: 1, checkedAt: new Date().toISOString() },
      };
      setMastery(next);
      void saveMastery(next, masteryWritableRef.current).then((result) => {
        if (result === 'ok') {
          addNotification(`测绘通过：「${quiz.target.label}」已标实心`, 'success');
        } else {
          addNotification('测绘通过，但账本写盘失败，已暂存浏览器本地', 'warning');
        }
      });
    } else if (!verdict.pass) {
      addNotification(
        `测绘未通过：漏选 ${verdict.missing.length} 块，多选 ${verdict.extra.length} 块`,
        'error',
      );
    }
  }, [quiz, region, labelOf, mastery, addNotification]);

  const onNodeClick = useCallback(
    (node: TerrainNode) => {
      if (quiz && !quiz.verdict) {
        setQuiz((q) => {
          if (!q) return q;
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

  const quizActive = quiz !== null && quiz.verdict === null;
  const truthSet = useMemo(
    () => (quiz ? truthNeighbors(quiz.target.id, region.edges) : new Set<string>()),
    [quiz, region],
  );

  return (
    <div className="terrain-wrap">
      <div className="terrain-header">
        <div className="terrain-title">
          <MapIcon size={15} />
          <b>Python 核心本体 · 地形</b>
          <span className="terrain-title-note">画布底册投影 · 手摆坐标已退役</span>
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
          <button className="terrain-btn terrain-btn-primary" onClick={startQuiz} disabled={quizActive}>
            <ScanEye size={13} />
            测绘 · 指认题
          </button>
        </div>
      </div>

      {quiz && (
        <div className="terrain-quiz">
          <div className="terrain-quiz-main">
            <span className="terrain-quiz-badge"><ScanEye size={13} /> 测绘中</span>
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
              <button className="terrain-btn terrain-btn-primary" onClick={submitQuiz} disabled={quiz.picked.size === 0}>
                <Check size={13} /> 交卷
              </button>
              <button
                className="terrain-btn"
                onClick={() => setQuiz({ ...quiz, picked: new Set() })}
                disabled={quiz.picked.size === 0}
              >
                <RotateCcw size={13} /> 重选
              </button>
              <button className="terrain-btn" onClick={() => setQuiz(null)}>放弃</button>
            </div>
          )}
        </div>
      )}

      <div
        className={`terrain-canvas${quizActive ? ' is-quiz' : ''}`}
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
            {region.edges.map((edge) => {
              const active = activeEdgeIds.has(edge.id);
              const isTruthPick = quiz?.verdict
                ? truthSet.has(edge.source) && edge.target === quiz.target.id ||
                  truthSet.has(edge.target) && edge.source === quiz.target.id
                : false;
              return (
                <path
                  key={edge.id}
                  className={`terrain-wire${active ? ' is-active' : ''}${isTruthPick ? ' is-truth' : ''}`}
                  d={edgePath(region, edge)}
                />
              );
            })}
          </svg>
          {region.nodes.map((node) => {
            const connected =
              focusId != null &&
              region.edges.some((e) => e.source === focusId && e.target === node.id || e.target === focusId && e.source === node.id);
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
                  quizActive && quiz.picked.has(node.id) ? 'is-picked' : '',
                  quiz?.verdict && truthSet.has(node.id) ? 'is-truth' : '',
                ].filter(Boolean).join(' ')}
                style={{ left: node.x, top: node.y, width: node.width, ['--node-color' as string]: node.color }}
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                onClick={(e) => {
                  e.stopPropagation();
                  onNodeClick(node);
                }}
                title={node.nodeId ? `${node.label}（${node.nodeId}）` : node.label}
              >
                <span className="terrain-node-color" style={{ background: node.color }} />
                <span className="terrain-node-label">{node.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
