import type { NodeIndexEntry } from '../types';
import { useState, useMemo } from 'react';
import { useGraphStore } from '../store/useGraph';
import type { KnowledgeNode } from '../types';
import { useDebouncedValue, useProgressiveRender } from './useProgressiveRender';

type ViewMode = 'table' | 'cards';
type SortBy = 'name' | 'role' | 'created' | 'dimensions';
type SortOrder = 'asc' | 'desc';
type GroupBy = 'none' | 'role' | 'dimension' | 'shared';

/** 池内数据来自外部文件与导入脚本，字段类型不能假设，渲染前统一兜底。 */
function labelOf(node: NodeIndexEntry): string {
  return typeof node?.label === 'string' ? node.label : '';
}

function tagsOf(node: NodeIndexEntry): string[] {
  return Array.isArray(node?.tags) ? node.tags.filter((t): t is string => typeof t === 'string') : [];
}

function dimensionsOf(node: NodeIndexEntry): string[] {
  return Array.isArray(node?.dimensions)
    ? node.dimensions.filter((d): d is string => typeof d === 'string')
    : [];
}

/**
 * 取正文预览：优先首个 tab 的正文；无 tab（或首个 tab 无正文）时退回 rootContent。
 * 读态只渲染 rootContent，故 rootContent-only 卡（含去重后 tabs 清空的卡）也必须能出预览。
 * 缺 content / 空字符串一律安全返回，绝不抛错。
 */
function previewOf(node: NodeIndexEntry): string {
  const tabs = node?.card?.tabs;
  if (Array.isArray(tabs) && tabs.length > 0) {
    const content = tabs[0]?.content;
    if (typeof content === 'string' && content !== '') return content;
  }
  const root = node?.card?.rootContent;
  return typeof root === 'string' ? root : '';
}

export default function NodeDatabase() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const perspectives = useGraphStore((s) => s.perspectives);
  const openCard = useGraphStore((s) => s.openCard);
  const removeKnowledgeNode = useGraphStore((s) => s.removeKnowledgeNode);
  const updateKnowledgeNodeMeta = useGraphStore((s) => s.updateKnowledgeNodeMeta);
  const addNotification = useGraphStore((s) => s.addNotification);

  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [filterRole, setFilterRole] = useState<string>('all');
  const [filterDimension, setFilterDimension] = useState<string>('all');

  // 收集所有存在的维度（动态从节点中提取）
  const allDimensions = useMemo(() => {
    const dims = new Set<string>();
    Object.values(nodePool).forEach((n) => {
      if (!Array.isArray(n?.dimensions)) return;
      n.dimensions.forEach((d) => {
        if (typeof d === 'string') dims.add(d);
      });
    });
    return [...dims].sort();
  }, [nodePool]);

  // 获取所有节点（node.id 与池键一致，直接引用池内对象，不整池拷贝）
  const nodes = useMemo(() => Object.values(nodePool), [nodePool]);

  // 搜索词防抖：全文匹配所有 tab 内容开销大，避免每次按键都重算
  const debouncedSearch = useDebouncedValue(searchQuery);

  // 搜索和过滤
  const filteredNodes = useMemo(() => {
    let result = nodes;

    // 搜索
    if (debouncedSearch.trim()) {
      const query = debouncedSearch.toLowerCase();
      // 池内数据由外部文件/导入脚本产生，字段类型不能假设。
      // 历史上这里直接 tab.content.toLowerCase()，一条缺 content 的记录就会让整页白屏。
      result = result.filter((node) =>
        (typeof node.label === 'string' && node.label.toLowerCase().includes(query)) ||
        (typeof node.card?.title === 'string' && node.card.title.toLowerCase().includes(query)) ||
        (Array.isArray(node.card?.tabs) && node.card.tabs.some(
          (tab) => typeof tab?.content === 'string' && tab.content.toLowerCase().includes(query),
        ))
      );
    }

    // 角色过滤
    if (filterRole !== 'all') {
      result = result.filter((node) => node.role === filterRole);
    }

    // 维度过滤
    if (filterDimension !== 'all') {
      result = result.filter((node) =>
        Array.isArray(node.dimensions) && node.dimensions.includes(filterDimension)
      );
    }

    return result;
  }, [nodes, debouncedSearch, filterRole, filterDimension]);

  // 排序
  const sortedNodes = useMemo(() => {
    const sorted = [...filteredNodes];
    sorted.sort((a, b) => {
      let compareValue = 0;

      switch (sortBy) {
        case 'name':
          compareValue = labelOf(a).localeCompare(labelOf(b), 'zh-CN');
          break;
        case 'role':
          compareValue = (a.role || '').localeCompare(b.role || '', 'zh-CN');
          break;
        case 'dimensions':
          compareValue = (a.dimensions?.length || 0) - (b.dimensions?.length || 0);
          break;
        default:
          break;
      }

      return sortOrder === 'asc' ? compareValue : -compareValue;
    });

    return sorted;
  }, [filteredNodes, sortBy, sortOrder]);

  // 分组
  const groupedNodes = useMemo(() => {
    if (groupBy === 'none') {
      return { '全部': sortedNodes };
    }

    const groups: Record<string, typeof sortedNodes> = {};

    sortedNodes.forEach((node) => {
      let groupKey = '未分类';

      switch (groupBy) {
        case 'role':
          groupKey = node.role === 'axiom' ? '公理'
            : node.role === 'mechanism' ? '机制'
            : node.role === 'conclusion' ? '结论'
            : node.role === 'subsystem' ? '子系统'
            : '其他';
          break;
        case 'dimension':
          const dims = dimensionsOf(node);
          groupKey = dims.length > 0 ? dims[0] : '无维度';
          break;
        case 'shared':
          groupKey = node.shared ? '共享节点' : '普通节点';
          break;
      }

      if (!groups[groupKey]) {
        groups[groupKey] = [];
      }
      groups[groupKey].push(node);
    });

    return groups;
  }, [sortedNodes, groupBy]);

  // 渐进渲染：滚动接近底部自动扩容；搜索/过滤/排序变化时回到初始量
  const { renderLimit, sentinelRef } = useProgressiveRender(
    [debouncedSearch, filterRole, filterDimension, groupBy, sortBy, sortOrder].join('|'),
    filteredNodes.length,
  );

  // 全局预算内逐组截取：无论怎么分组，实际渲染行数都不超过 renderLimit
  const visibleGroups = useMemo(() => {
    let remaining = renderLimit;
    return Object.entries(groupedNodes).map(([groupName, groupNodes]) => {
      const visible = groupNodes.slice(0, Math.max(remaining, 0));
      remaining -= visible.length;
      return { groupName, visible, total: groupNodes.length };
    });
  }, [groupedNodes, renderLimit]);
  const visibleCount = visibleGroups.reduce((sum, g) => sum + g.visible.length, 0);

  const handleNodeClick = (nodeId: string) => {
    openCard(nodeId);
    addNotification('已定位到节点', 'success');
  };

  const handleDeleteNode = (nodeId: string, label: string) => {
    if (window.confirm(`确定要删除节点"${label}"吗？这将同时删除所有引用。`)) {      removeKnowledgeNode(nodeId);
      addNotification('节点已删除', 'success');
    }
  };

  const toggleSort = (field: SortBy) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  return (
    <div className="node-database">
      {/* 工具栏 */}
      <div className="database-toolbar">
        <div className="toolbar-left">
          <input
            type="text"
            className="input"
            placeholder="搜索节点..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: 200, fontSize: 11 }}
          />

          <select
            className="input"
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            style={{ width: 100, fontSize: 11 }}
          >
            <option value="all">所有角色</option>
            <option value="axiom">公理</option>
            <option value="mechanism">机制</option>
            <option value="conclusion">结论</option>
            <option value="subsystem">子系统</option>
          </select>

          <select
            className="input"
            value={filterDimension}
            onChange={(e) => setFilterDimension(e.target.value)}
            style={{ width: 120, fontSize: 11 }}
          >
            <option value="all">所有维度</option>
            {allDimensions.map((dim) => (
              <option key={dim} value={dim}>{dim}</option>
            ))}
          </select>

          <select
            className="input"
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as GroupBy)}
            style={{ width: 100, fontSize: 11 }}
          >
            <option value="none">不分组</option>
            <option value="role">按角色</option>
            <option value="dimension">按维度</option>
            <option value="shared">按共享</option>
          </select>
        </div>

        <div className="toolbar-right">
          <button
            className={`btn-icon${viewMode === 'table' ? ' active' : ''}`}
            onClick={() => setViewMode('table')}
            title="表格视图"
          >
            ☰
          </button>
          <button
            className={`btn-icon${viewMode === 'cards' ? ' active' : ''}`}
            onClick={() => setViewMode('cards')}
            title="卡片视图"
          >
            ▦
          </button>
          <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
            共 {filteredNodes.length} 个节点
          </span>
        </div>
      </div>

      {/* 内容区域 */}
      <div className="database-content">
        {visibleGroups.map(({ groupName, visible, total }) => (
          <div key={groupName} className="database-group">
            {groupBy !== 'none' && (
              <div className="group-header">
                <span className="group-name">{groupName}</span>
                <span className="group-count">
                  {visible.length === total ? `(${total})` : `(${visible.length}/${total})`}
                </span>
              </div>
            )}

            {viewMode === 'table' ? (
              <table className="database-table">
                <thead>
                  <tr>
                    <th onClick={() => toggleSort('name')} style={{ cursor: 'pointer' }}>
                      名称 {sortBy === 'name' && (sortOrder === 'asc' ? '↑' : '↓')}
                    </th>
                    <th onClick={() => toggleSort('role')} style={{ cursor: 'pointer' }}>
                      角色 {sortBy === 'role' && (sortOrder === 'asc' ? '↑' : '↓')}
                    </th>
                    <th onClick={() => toggleSort('dimensions')} style={{ cursor: 'pointer' }}>
                      维度 {sortBy === 'dimensions' && (sortOrder === 'asc' ? '↑' : '↓')}
                    </th>
                    <th>标签</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((node) => (
                    <tr key={node.id} onClick={() => handleNodeClick(node.id)}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {node.shared && <span title="共享节点">⟳</span>}
                          <span>{labelOf(node)}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`role-badge role-${node.role || 'plain'}`}>
                          {node.role === 'axiom' ? '公理'
                            : node.role === 'mechanism' ? '机制'
                            : node.role === 'conclusion' ? '结论'
                            : node.role === 'subsystem' ? '子系统'
                            : '-'}
                        </span>
                      </td>
                      <td>
                        <div className="dimension-tags">
                          {dimensionsOf(node).length > 0
                            ? dimensionsOf(node).map((dim) => (
                              <span key={dim} className="dimension-tag">{dim}</span>
                            ))
                            : '-'}
                        </div>
                      </td>
                      <td>
                        {tagsOf(node).length ? tagsOf(node).join(', ') : '-'}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          className="btn-icon-sm"
                          onClick={() => handleDeleteNode(node.id, labelOf(node))}
                          title="删除"
                          style={{ color: '#ef4444' }}
                        >
                          🗑
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="database-cards">
                {visible.map((node) => (
                  <div
                    key={node.id}
                    className="node-card"
                    onClick={() => handleNodeClick(node.id)}
                  >
                    <div className="node-card-header">
                      <span className="node-card-title">
                        {node.shared && <span>⟳ </span>}
                        {labelOf(node)}
                      </span>
                      <button
                        className="btn-icon-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteNode(node.id, labelOf(node));
                        }}
                        title="删除"
                        style={{ color: '#ef4444' }}
                      >
                        🗑
                      </button>
                    </div>
                    <div className="node-card-body">
                      <div className="node-card-meta">
                        <span className={`role-badge role-${node.role || 'plain'}`}>
                          {node.role === 'axiom' ? '公理'
                            : node.role === 'mechanism' ? '机制'
                            : node.role === 'conclusion' ? '结论'
                            : node.role === 'subsystem' ? '子系统'
                            : '其他'}
                        </span>
                      </div>
                      {dimensionsOf(node).length > 0 && (
                        <div className="dimension-tags">
                          {dimensionsOf(node).map((dim) => (
                            <span key={dim} className="dimension-tag">{dim}</span>
                          ))}
                        </div>
                      )}
                      {previewOf(node) !== '' && (
                        <div className="node-card-preview">
                          {previewOf(node).substring(0, 100)}
                          {previewOf(node).length > 100 && '...'}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {/* 渐进渲染哨兵：进入视口附近时自动扩容 */}
        <div ref={sentinelRef} style={{ height: 1 }} aria-hidden="true" />
        {visibleCount < filteredNodes.length && (
          <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-tertiary)', padding: '8px 0' }}>
            已显示 {visibleCount} / 共 {filteredNodes.length} 个节点，滚动自动加载
          </div>
        )}
      </div>
    </div>
  );
}
