import { MousePointer, Trash2, Plus, Maximize2, Save, Download, Users } from 'lucide-react';
import { ReactFlow, MiniMap, Controls } from '@xyflow/react';
import { PALETTE_ITEMS, PALETTE_CATEGORIES, projectNodeTypes } from './projectShared';

interface ProjectGraphEditorProps {
  [key: string]: any;
}

export function ProjectGraphEditor(props: ProjectGraphEditorProps) {
  const {
    reactFlowWrapper,
    setReactFlowInstance,
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    onNodeClick,
    onPaneClick,
    onDragOver,
    onDrop,
    deleteSelectedNode,
    handleSave,
    handleExport,
    handleAddNode,
    handleAutoLayout,
    handleNodeContextMenu,
    selectedNode,
    showAddMenu,
    setShowAddMenu,
    addMenuRef,
    contextMenu,
    handleContextMenuDelete,
    handleContextMenuDuplicate,
    saving,
  } = props;

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors relative overflow-hidden">
      <div className="absolute left-3 top-3 z-10 flex gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-1 backdrop-blur">
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Select (click nodes)"
          onClick={() => {}}
        >
          <MousePointer size={14} />
        </button>
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Delete selected node (Del)"
          onClick={deleteSelectedNode}
          disabled={!selectedNode}
        >
          <Trash2 size={14} />
        </button>
        <div className="relative" ref={addMenuRef}>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Add node"
            onClick={() => setShowAddMenu(!showAddMenu)}
          >
            <Plus size={14} />
          </button>
          {showAddMenu && (
            <div className="absolute left-0 top-full z-[100] max-h-[300px] min-w-[180px] overflow-y-auto rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
              {PALETTE_CATEGORIES.map((cat) => {
                const items = PALETTE_ITEMS.filter((i) => i.category === cat);
                if (items.length === 0) return null;
                return (
                  <div key={cat}>
                    <div className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-bold uppercase text-[var(--text-3)]">
                      {cat}
                    </div>
                    {items.map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        className="flex w-full cursor-pointer items-center gap-3 px-2.5 py-[5px] text-left text-xs"
                        onClick={() => handleAddNode(item.type, item.label)}
                      >
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg text-[10px]"
                          style={{ background: `${item.color}22`, color: item.color }}
                        >
                          {item.icon}
                        </span>
                        {item.label}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Auto-layout"
          onClick={handleAutoLayout}
        >
          <Maximize2 size={14} />
        </button>
        <div className="flex-1" />
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Save"
          onClick={handleSave}
          disabled={saving}
        >
          <Save size={14} />
        </button>
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Export JSON"
          onClick={handleExport}
        >
          <Download size={14} />
        </button>
      </div>
      <div ref={reactFlowWrapper}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onInit={setReactFlowInstance}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
          onNodeContextMenu={handleNodeContextMenu}
          nodeTypes={projectNodeTypes}
          fitView
          deleteKeyCode={['Backspace', 'Delete']}
          selectionKeyCode="Shift"
          multiSelectionKeyCode="Control"
          snapToGrid
          snapGrid={[20, 20]}
        >
          <Controls showInteractive={false} />
          <MiniMap
            nodeStrokeColor="var(--border-strong)"
            nodeColor="var(--bg-4)"
            maskColor="rgba(0,0,0,0.35)"
            className="rounded-md border border-[var(--border-c)]"
          />
        </ReactFlow>
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          className="fixed z-[1000] min-w-[160px] overflow-hidden rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] shadow-[0_8px_24px_rgba(0,0,0,0.3)]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-xs"
            onClick={handleContextMenuDuplicate}
          >
            <Users size={13} className="mr-2" /> Duplicate (Ctrl+D)
          </button>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-xs text-[var(--red)]"
            onClick={handleContextMenuDelete}
          >
            <Trash2 size={13} className="mr-2" /> Delete
          </button>
        </div>
      )}
    </div>
  );
}
