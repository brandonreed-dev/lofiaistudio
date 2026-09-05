import { MousePointer, Trash2, Plus, Maximize2, Save, Download, Users } from 'lucide-react';
import { ReactFlow, MiniMap, Controls } from '@xyflow/react';
import { PALETTE_ITEMS, PALETTE_CATEGORIES, projectNodeTypes } from './projectShared';

interface ProjectGraphEditorProps { [key: string]: any; }

export function ProjectGraphEditor(props: ProjectGraphEditorProps) {
  const {
    reactFlowWrapper, reactFlowInstance, setReactFlowInstance,
    nodes, edges, onNodesChange, onEdgesChange,
    onConnect, onNodeClick, onPaneClick, onDragOver, onDrop,
    deleteSelectedNode, handleSave, handleExport, handleAddNode, handleAutoLayout,
    handleNodeContextMenu,
    selectedNode, showAddMenu, setShowAddMenu, addMenuRef,
    contextMenu, handleContextMenuDelete, handleContextMenuDuplicate,
    saving,
  } = props;

  return (
    <div className="orch-card" style={{ overflow: 'hidden', position: 'relative' }}>
      <div className="orch-wf-toolbar" style={{ zIndex: 10 }}>
        <button className="orch-icon-btn" title="Select (click nodes)" onClick={() => {}}><MousePointer size={14} /></button>
        <button className="orch-icon-btn" title="Delete selected node (Del)" onClick={deleteSelectedNode} disabled={!selectedNode}><Trash2 size={14} /></button>
        <div style={{ position: 'relative' }} ref={addMenuRef}>
          <button className="orch-icon-btn" title="Add node" onClick={() => setShowAddMenu(!showAddMenu)}><Plus size={14} /></button>
          {showAddMenu && (
            <div style={{
              position: 'absolute', top: '100%', left: 0, zIndex: 100,
              background: 'var(--bg-2)', border: '1px solid var(--border-c)', borderRadius: 6,
              boxShadow: '0 8px 24px rgba(0,0,0,0.3)', minWidth: 180, maxHeight: 300, overflowY: 'auto',
            }}>
              {PALETTE_CATEGORIES.map((cat) => {
                const items = PALETTE_ITEMS.filter((i) => i.category === cat);
                if (items.length === 0) return null;
                return (
                  <div key={cat}>
                    <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase', padding: '6px 10px 2px' }}>{cat}</div>
                    {items.map((item) => (
                      <div key={item.type} className="orch-row" style={{ padding: '5px 10px', fontSize: 12, cursor: 'pointer' }} onClick={() => handleAddNode(item.type, item.label)}>
                        <span className="orch-row-icon" style={{ width: 20, height: 20, background: `${item.color}22`, color: item.color, fontSize: 10, marginRight: 8 }}>{item.icon}</span>
                        {item.label}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <button className="orch-icon-btn" title="Auto-layout" onClick={handleAutoLayout}><Maximize2 size={14} /></button>
        <div style={{ flex: 1 }} />
        <button className="orch-icon-btn" title="Save" onClick={handleSave} disabled={saving}><Save size={14} /></button>
        <button className="orch-icon-btn" title="Export JSON" onClick={handleExport}><Download size={14} /></button>
      </div>
      <div ref={reactFlowWrapper} style={{ height: 'stretch' }}>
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
            style={{ border: '1px solid var(--border-c)', borderRadius: 6 }}
          />
        </ReactFlow>
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div style={{
          position: 'fixed', left: contextMenu.x, top: contextMenu.y, zIndex: 1000,
          background: 'var(--bg-2)', border: '1px solid var(--border-c)', borderRadius: 6,
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)', minWidth: 160, overflow: 'hidden',
        }}>
          <div className="orch-row" style={{ padding: '8px 12px', fontSize: 12, cursor: 'pointer' }} onClick={handleContextMenuDuplicate}>
            <Users size={13} style={{ marginRight: 8 }} /> Duplicate (Ctrl+D)
          </div>
          <div className="orch-row" style={{ padding: '8px 12px', fontSize: 12, cursor: 'pointer', color: 'var(--red)' }} onClick={handleContextMenuDelete}>
            <Trash2 size={13} style={{ marginRight: 8 }} /> Delete
          </div>
        </div>
      )}
    </div>
  );
}