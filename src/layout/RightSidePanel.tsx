import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  questionsForNode,
  QUESTION_DRAG_TYPE,
  handleQuestionDropOnTree,
} from '../knowledge/questionLink';
import ExplanationCard from '../panels/ExplanationCard';
import MarkdownView from '../panels/explanation/MarkdownView';
import SystemConnectionMap from '../panels/SystemConnectionMap';
import ErrorBoundary from '../components/ErrorBoundary';
import { collectKnowledgeReferencesCached } from '../knowledge/nodeReferences';
import { subscribeHotkeyCommands } from '../knowledge/hotkeyCommands';

/** 右侧面板：解释卡 → 问题 → 系统连接图 */
export default function RightSidePanel({
  onResizeStart,
}: {
  onResizeStart: (event: ReactMouseEvent<HTMLDivElement>) => void;
}) {
  const focusNodeId = useGraphStore((s) => s.focusNodeId);
  const questions = useGraphStore((s) => s.questions);
  const nodePool = useGraphStore((s) => s.nodePool);
  const ensureNodeContent = useGraphStore((s) => s.ensureNodeContent);
  const nodeContentVersion = useGraphStore((s) => s.nodeContentVersion);
  // 正文按需：只拉当前焦点节点的 card。
  // 问题列表渲染用的是问题自身的数据（q.text / q.answer）与池里的 label（索引里有），
  // 点开单条问题时才需要节点正文 —— 之前在这里广播 questions.map(q => q.relatedNodeId)
  // 会在首屏瞬间打出两百多个 GET /api/node，把连接池和主线程一起打满，
  // 反而让「索引优先」省下来的首屏时间又还回去。
  useEffect(() => {
    if (focusNodeId) void ensureNodeContent(focusNodeId);
  }, [ensureNodeContent, focusNodeId, nodeContentVersion]);
  const openCard = useGraphStore((s) => s.openCard);
  const answerQuestion = useGraphStore((s) => s.answerQuestion);
  const removeQuestion = useGraphStore((s) => s.removeQuestion);
  const updateQuestion = useGraphStore((s) => s.updateQuestion);
  const addNotification = useGraphStore((s) => s.addNotification);
  const moveQuestionToNode = useGraphStore((s) => s.moveQuestionToNode);
  const addQuestion = useGraphStore((s) => s.addQuestion);
  const setSelectedQuestion = useGraphStore((s) => s.setSelectedQuestion);

  const siblingQuestions = useMemo(
    () => (focusNodeId ? questionsForNode(questions, focusNodeId) : []),
    [questions, focusNodeId],
  );
  const knowledgeReferences = useMemo(
    // 带元数据签名缓存：按需取正文换掉 nodePool 引用时不会重算（只依赖 id/label）
    () => collectKnowledgeReferencesCached(
      nodePool,
      focusNodeId ? new Set([focusNodeId]) : new Set<string>(),
    ),
    [focusNodeId, nodePool],
  );
  const [openQuestionId, setOpenQuestionId] = useState<string | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [draggingQuestionId, setDraggingQuestionId] = useState<string | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [renamingQuestionId, setRenamingQuestionId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');

  useEffect(() => {
    setOpenQuestionId(null);
    setEditingQuestionId(null);
    setAnswerDraft('');
    setRenamingQuestionId(null);
    setTitleDraft('');
  }, [focusNodeId]);

  const startAnswerEdit = (questionId: string, answer: string | undefined) => {
    setOpenQuestionId(questionId);
    setEditingQuestionId(questionId);
    setAnswerDraft(answer ?? '');
  };

  const cancelAnswerEdit = () => {
    setEditingQuestionId(null);
    setAnswerDraft('');
  };

  const toggleQuestion = (questionId: string) => {
    if (editingQuestionId) cancelAnswerEdit();
    setOpenQuestionId((currentId) => (currentId === questionId ? null : questionId));
    // 「当前问题卡」记进 store：环形菜单的问题卡动作与单键直达都以它为锚点
    setSelectedQuestion(questionId);
  };

  const saveAnswer = (questionId: string) => {
    answerQuestion(questionId, answerDraft);
    setEditingQuestionId(null);
    setAnswerDraft('');
    addNotification('答案已保存', 'success');
  };

  const deleteQuestion = (questionId: string, text: string) => {
    if (window.confirm(`确定要删除问题"${text}"吗？`)) {
      if (editingQuestionId === questionId) cancelAnswerEdit();
      removeQuestion(questionId);
      addNotification('问题已删除', 'success');
    }
  };

  const startTitleEdit = (questionId: string, text: string) => {
    if (editingQuestionId) cancelAnswerEdit();
    setRenamingQuestionId(questionId);
    setTitleDraft(text);
  };

  const cancelTitleEdit = () => {
    setRenamingQuestionId(null);
    setTitleDraft('');
  };

  const submitTitleEdit = (questionId: string, currentText: string) => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== currentText) {
      updateQuestion(questionId, trimmed);
      addNotification('问题已重命名', 'success');
    }
    setRenamingQuestionId(null);
    setTitleDraft('');
  };

  /** 为当前焦点知识点新建问题（与目录树「添加问题」同一套写法：prompt 取题干） */
  const createQuestionForFocusNode = () => {
    if (!focusNodeId) return;
    const text = window.prompt('为当前知识点添加问题：');
    if (!text?.trim()) return;
    addQuestion(text.trim(), focusNodeId);
    addNotification('问题已关联到当前知识点', 'success');
  };

  /**
   * 环形快捷菜单「问题卡」分组的命令入口：全部复用本组件既有点击路径
   * （展开/收起、答案编辑、题干重命名、删除），与点击不产生第二套行为。
   * 命令里的 questionId 若不是当前节点的问题卡（焦点已切走），直接忽略。
   */
  useEffect(() => subscribeHotkeyCommands((command) => {
    if (command.id === 'qcard:new-question') {
      createQuestionForFocusNode();
      return;
    }
    // 其余问题卡命令都带 questionId；目录树 / 解释卡的命令与本面板无关
    if (!('questionId' in command)) return;
    const question = siblingQuestions.find((item) => item.id === command.questionId);
    if (!question) return;

    switch (command.id) {
      case 'qcard:toggle-card':
        toggleQuestion(question.id);
        break;
      case 'qcard:edit-answer':
        startAnswerEdit(question.id, question.answer);
        break;
      case 'qcard:edit-title':
        startTitleEdit(question.id, question.text);
        break;
      case 'qcard:delete-question':
        deleteQuestion(question.id, question.text);
        break;
      default:
        break;
    }
  }), [siblingQuestions]);

  return (
    <aside
      className="right-panel"
      id="right-panel"
      onDragOver={(event) => {
        // 不 preventDefault 的话 drop 事件不会触发；问题卡在面板内释放走兜底提示
        if (event.dataTransfer.types.includes(QUESTION_DRAG_TYPE)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes(QUESTION_DRAG_TYPE)) return;
        event.preventDefault();
        if (handleQuestionDropOnTree(event, moveQuestionToNode, addNotification)) {
          event.stopPropagation();
        }
      }}
    >
      <div
        className="right-panel-resize-handle"
        onMouseDown={onResizeStart}
        title="拖动调整右栏宽度"
      />
      <div className="right-panel-body">
        {/* 右侧内容整体隔离：某个节点数据缺字段不应把整个应用一起卸载 */}
        <ErrorBoundary key={`right:${focusNodeId ?? 'none'}`} scope="右栏内容">
        <ExplanationCard />

        {/* ── 问题区（与目录焦点联动） ── */}
        <div className="right-section">
          <div className="right-section-header">
            <div className="right-section-title">
              <span>❓</span>
              <span>问题</span>
              <span className="title-en">(Questions)</span>
            </div>
            <span className="right-section-count">{siblingQuestions.length}</span>
          </div>
          <div className="right-questions-list">
            {siblingQuestions.length === 0 ? (
              <div className="right-questions-empty">暂无问题</div>
            ) : (
              siblingQuestions.map((q) => {
                const isOpen = openQuestionId === q.id;
                const isEditing = editingQuestionId === q.id;
                const isRenaming = renamingQuestionId === q.id;
                return (
                  <article
                    key={q.id}
                    className={`right-question-card${isOpen ? ' is-open' : ''}${draggingQuestionId === q.id ? ' is-dragging' : ''}`}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData(QUESTION_DRAG_TYPE, q.id);
                      event.dataTransfer.setData('text/plain', q.id);
                      setDraggingQuestionId(q.id);
                    }}
                    onDragEnd={() => setDraggingQuestionId(null)}
                  >
                    <div className="right-question-card-head">
                      {isRenaming ? (
                        <input
                          className="right-question-rename-input"
                          value={titleDraft}
                          onChange={(event) => setTitleDraft(event.target.value)}
                          onBlur={() => submitTitleEdit(q.id, q.text)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              submitTitleEdit(q.id, q.text);
                            }
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelTitleEdit();
                            }
                          }}
                          autoFocus
                          aria-label="重命名问题"
                        />
                      ) : (
                        <>
                          <button
                            type="button"
                            className="right-question-card-trigger"
                            aria-expanded={isOpen}
                            onClick={() => toggleQuestion(q.id)}
                            onDoubleClick={() => startTitleEdit(q.id, q.text)}
                            title="单击展开/收起，双击重命名"
                          >
                            <span className="right-question-card-question">{q.text}</span>
                          </button>
                          <button
                            type="button"
                            className="btn-icon-sm right-question-rename"
                            onClick={() => startTitleEdit(q.id, q.text)}
                            title="重命名问题"
                            aria-label="重命名问题"
                          >
                            <Pencil size={13} aria-hidden="true" />
                          </button>
                        </>
                      )}
                      {renamingQuestionId !== q.id && (
                        <button
                          type="button"
                          className="btn-icon-sm right-question-delete"
                          onClick={() => deleteQuestion(q.id, q.text)}
                          title="删除问题"
                          aria-label="删除问题"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    {isOpen && (
                      <div className="right-question-card-answer">
                        {isEditing ? (
                          <div className="right-question-answer-editor">
                            <textarea
                              className="right-question-answer-input"
                              value={answerDraft}
                              onChange={(event) => setAnswerDraft(event.target.value)}
                              onKeyDown={(event) => {
                                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                                  event.preventDefault();
                                  saveAnswer(q.id);
                                }
                                if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelAnswerEdit();
                                }
                              }}
                              placeholder="输入答案..."
                              rows={6}
                              autoFocus
                            />
                            <div className="right-question-answer-actions">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => saveAnswer(q.id)}
                              >
                                <Check size={13} aria-hidden="true" />
                                保存
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={cancelAnswerEdit}
                              >
                                <X size={13} aria-hidden="true" />
                                取消
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="right-question-answer-view">
                            <button
                              type="button"
                              className="btn-icon-sm right-question-answer-edit"
                              onClick={() => startAnswerEdit(q.id, q.answer)}
                              title={q.answer?.trim() ? '编辑答案' : '添加答案'}
                              aria-label={q.answer?.trim() ? '编辑答案' : '添加答案'}
                            >
                              <Pencil size={13} aria-hidden="true" />
                            </button>
                            <div
                              className={`right-question-answer-content${q.answer?.trim() ? '' : ' is-empty'}`}
                            >
                              {q.answer?.trim() ? (
                                <MarkdownView
                                  content={q.answer}
                                  references={knowledgeReferences}
                                  onOpenReference={openCard}
                                />
                              ) : (
                                '暂无答案'
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>

        <SystemConnectionMap />
        </ErrorBoundary>
      </div>
    </aside>
  );
}
