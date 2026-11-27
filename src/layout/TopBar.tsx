import { useState } from 'react';
import { FileUp, Link2, Maximize2, Minimize2, Settings } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import { getTreePathNames } from '../knowledge/treeUtils';
import LinkImportDialog from '../components/LinkImportDialog';
import DocumentImportDialog from '../components/DocumentImportDialog';

const VIEWS = [
  { icon: '🌐', label: '视图', labelEn: 'Universe View', id: 'universe' },
  { icon: 'IX', label: '时态索引', labelEn: 'Temporal Index', id: 'index' },
  { icon: 'M', label: '机制', labelEn: 'Mechanism Lens', id: 'mechanism' },
  { icon: '🧩', label: '积木', labelEn: 'Concept Blocks', id: 'blocks' },
  { icon: 'DB', label: '节点库', labelEn: 'Node Database', id: 'database' },
  { icon: '?', label: '问题库', labelEn: 'Question Database', id: 'questions' },
  { icon: 'ST', label: 'Tag库', labelEn: 'Tag Library', id: 'supertags' },
] as const;

/**
 * @param isIndexFocusMode 索引视图「占满屏」当前状态
 * @param onToggleIndexFocus 切换索引视图占满屏
 *
 * ⛶ 原本挂在时态索引视图内部的头部工具栏。那一行（知识点图表 / 宿主名 / 编辑 /
 * 删除 / 节点计数）按产品决定整行删除，只留 ⛶ 会占掉一整行空白；挪到这里后
 * 它是常驻的顶栏动作，且不占视图内的垂直空间。
 */
export default function TopBar({
  isIndexFocusMode = false,
  onToggleIndexFocus,
}: {
  isIndexFocusMode?: boolean;
  onToggleIndexFocus?: () => void;
} = {}) {
  const [isLinkImportOpen, setIsLinkImportOpen] = useState(false);
  const [isDocumentImportOpen, setIsDocumentImportOpen] = useState(false);
  const activeView = useGraphStore((s) => s.activeView);
  const setActiveView = useGraphStore((s) => s.setActiveView);
  const treeData = useGraphStore((s) => s.treeData);
  const selectedTreeNodeId = useGraphStore((s) => s.selectedTreeNodeId);
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const nodePool = useGraphStore((s) => s.nodePool);

  const breadcrumb = selectedTreeNodeId
    ? getTreePathNames(treeData, selectedTreeNodeId)
    : selectedNodeId && nodePool[selectedNodeId]
      ? [nodePool[selectedNodeId].label]
      : [treeData.name];

  return (
    <>
      <div className="header-logo">
        <div className="header-logo-icon">K</div>
        <div>
          <div className="header-logo-text">Knowledge OS</div>
          <div className="header-logo-version">v3.0 Ultimate</div>
        </div>
      </div>

      <nav className="header-nav">
        {VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className={`header-nav-item${activeView === view.id ? ' active' : ''}`}
            title={view.labelEn}
            onClick={() => setActiveView(view.id)}
          >
            <span className="nav-icon">{view.icon}</span>
            <span className="nav-label">{view.label}</span>
          </button>
        ))}
      </nav>

      <div className="header-breadcrumb" id="header-breadcrumb">
        {breadcrumb.map((item, index) => (
          <span key={`${item}:${index}`}>
            <span className={index === breadcrumb.length - 1 ? 'active' : ''}>{item}</span>
            {index < breadcrumb.length - 1 && <span className="sep">/</span>}
          </span>
        ))}
      </div>

      <div className="header-actions">
        {/* 索引视图「占满屏」：只在时态索引视图下出现，避免在别的视图里给一个无效动作 */}
        {activeView === 'index' && onToggleIndexFocus && (
          <button
            type="button"
            className="btn btn-sm explanation-index-focus-toggle"
            title={isIndexFocusMode ? '恢复目录和详情栏' : '索引视图占满屏幕'}
            aria-label={isIndexFocusMode ? '恢复目录和详情栏' : '索引视图占满屏幕'}
            aria-pressed={isIndexFocusMode}
            onClick={onToggleIndexFocus}
          >
            {isIndexFocusMode
              ? <Minimize2 size={14} aria-hidden="true" />
              : <Maximize2 size={14} aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          className="header-import-action"
          title="导入任意文件"
          onClick={() => setIsDocumentImportOpen(true)}
        >
          <FileUp size={14} />
          <span>文档导入</span>
        </button>
        <button
          type="button"
          className="header-import-action"
          title="从网页链接导入"
          onClick={() => setIsLinkImportOpen(true)}
        >
          <Link2 size={14} />
          <span>链接导入</span>
        </button>
        <button type="button" className="btn-icon" title="设置" onClick={() => {}}>
          <Settings size={15} />
        </button>
        <div className="header-user" title="Visionary">
          V
        </div>
      </div>

      <LinkImportDialog isOpen={isLinkImportOpen} onClose={() => setIsLinkImportOpen(false)} />
      <DocumentImportDialog
        isOpen={isDocumentImportOpen}
        onClose={() => setIsDocumentImportOpen(false)}
      />
    </>
  );
}
